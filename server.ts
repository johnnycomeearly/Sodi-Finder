import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Initialize server-side Gemini client with required AI Studio telemetry header
function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface IncomingStore {
  name: string;
  address?: string;
  distanceMiles?: number;
}

interface CachedDealsEntry {
  expiresAt: number;
  payload: unknown;
}

const dealsCache = new Map<string, CachedDealsEntry>();
const inFlightRequests = new Map<string, Promise<Record<string, unknown>>>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const status = (err as { status?: number })?.status;
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota')
  );
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const status = (err as { status?: number })?.status;
  return (
    isQuotaError(err) ||
    status === 503 ||
    status === 500 ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('503')
  );
}

function isAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const status = (err as { status?: number })?.status;
  return (
    status === 403 ||
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID')
  );
}

async function generateDealsWithFallback(ai: GoogleGenAI, prompt: string): Promise<{
  response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
  groundingLimited: boolean;
}> {
  const attempts: Array<{
    model: string;
    useSearch: boolean;
    thinkingLevel?: ThinkingLevel;
    delayMs: number;
  }> = [
    { model: 'gemini-4-hydrogen', useSearch: true, thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
    { model: 'gemini-3.1-flash-lite', useSearch: true, delayMs: 700 },
    { model: 'gemini-3.1-flash-lite', useSearch: false, delayMs: 400 },
  ];

  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }

    try {
      const config: Record<string, unknown> = {};
      if (attempt.useSearch) {
        config.tools = [{ googleSearch: {} }];
      } else {
        config.responseMimeType = 'application/json';
      }
      if (attempt.thinkingLevel) {
        config.thinkingConfig = { thinkingLevel: attempt.thinkingLevel };
      }

      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: attempt.useSearch
          ? prompt
          : `${prompt}\n\nNote: Live web search is temporarily rate-limited. Provide realistic typical local weekly promotion & everyday pricing for these specific chains in ${new Date().getFullYear()}, and set priceConfidence to "estimated_local" and validThrough to "Typical weekly price" for every entry.`,
        config,
      });

      return { response, groundingLimited: !attempt.useSearch };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }

  throw lastError;
}

function extractJsonBlock(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeStoreChainName(rawName: string): string {
  return rawName
    .replace(/\s+#\d+.*$/i, '')
    .replace(/\s+Supercenter$/i, '')
    .replace(/\s+Neighborhood Market$/i, '')
    .replace(/\s+Marketplace$/i, '')
    .replace(/\s+Grocery$/i, '')
    .trim();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/deals', async (req: Request, res: Response) => {
    try {
      const { stores, locationLabel, lat, lng, forceRefresh, sodaQuery } = req.body as {
        stores?: IncomingStore[];
        locationLabel?: string;
        lat?: number;
        lng?: number;
        forceRefresh?: boolean;
        sodaQuery?: string;
      };

      if (!Array.isArray(stores) || stores.length === 0) {
        return res.status(400).json({ error: 'At least one nearby grocery store is required.' });
      }

      const safeStores = stores
        .filter((s) => typeof s?.name === 'string' && s.name.trim().length > 0)
        .slice(0, 14);

      if (safeStores.length === 0) {
        return res.status(400).json({ error: 'Valid store names are required.' });
      }

      const safeSodaQuery =
        typeof sodaQuery === 'string'
          ? sodaQuery.replace(/[\r\n]+/g, ' ').trim().slice(0, 60)
          : '';

      // Deduplicate chain names so Search Grounding queries stay focused and fast
      const uniqueChainNames = Array.from(
        new Set(safeStores.map((s) => normalizeStoreChainName(s.name)))
      ).slice(0, 10);

      const safeLocation =
        typeof locationLabel === 'string' && locationLabel.trim().length > 0
          ? locationLabel.trim().slice(0, 120)
          : typeof lat === 'number' && typeof lng === 'number'
            ? `${lat.toFixed(2)}, ${lng.toFixed(2)}`
            : 'United States';

      const cacheKey = `v2::${safeLocation.toLowerCase()}::${
        safeSodaQuery ? `soda=${safeSodaQuery.toLowerCase()}::` : ''
      }${uniqueChainNames
        .map((c) => c.toLowerCase())
        .sort()
        .join('|')}`;

      if (!forceRefresh) {
        const cached = dealsCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
        }
      }

      const ai = createGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to look up live weekly soda deals.',
        });
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });

      const targetSodaInstruction = safeSodaQuery
        ? `A shopper in ${safeLocation} is specifically searching for the BEST current deals on 12-pack (12 oz cans) of "${safeSodaQuery}".
Only return deals at the listed stores that explicitly apply to "${safeSodaQuery}" (including brand-family BOGO, Buy X Get Y, Mix & Match, multi-buy, or everyday single-pack deals that cover "${safeSodaQuery}"). Always include "${safeSodaQuery}" in eligibleBrands for every deal returned.`
        : `A shopper in ${safeLocation} is looking for the BEST current deals on 12-pack (12 oz cans) sodas of ANY brand (Coca-Cola, Diet Coke, Coke Zero, Sprite, Fanta, Pepsi, Diet Pepsi, Mountain Dew, Starry, Dr Pepper, 7UP, Canada Dry, A&W, Sunkist, store brands like Kroger Big K, Safeway Signature Select, Walmart Great Value, Target Good & Gather, Aldi Summit, etc.).`;

      const prompt = `Today is ${todayStr}.
${targetSodaInstruction}

Here are the exact nearby grocery store chains found near the user:
${uniqueChainNames.map((name, i) => `${i + 1}. ${name}`).join('\n')}

Use Google Search to check this week's grocery weekly ads, circulars, and current online retail pricing for 12-pack (12 oz) canned ${safeSodaQuery ? `"${safeSodaQuery}"` : 'soda'} at these specific chains in ${safeLocation}.
Pay special attention to BOGO and related multi-pack promotions, including:
- Buy 1 Get 1 Free (BOGO)
- Buy 1 Get 1 50% Off (BOGO 50% Off)
- Buy 2 Get 1 Free / Buy 2 Get 2 Free / Buy 2 Get 3 Free / Buy 3 Get 2 Free
- Multi-Buy bundles (2 for $12, 3 for $14.99, 4 for $18, etc.)
- Mix & Match brand deals, digital coupon drops, and everyday low single-pack prices.

Return ONLY valid JSON inside a \`\`\`json code block with NO extra prose outside the block, following this exact schema:
{
  "asOfDate": "string (e.g., Week of Dec 1, 2026)",
  "regionSummary": "string (short city/state label, e.g., Austin, TX)",
  "deals": [
    {
      "chainMatch": "string (MUST match one of the store names listed above as closely as possible)",
      "brandGroup": "Coca-Cola" | "Pepsi" | "Dr Pepper / 7UP" | "Store Brand" | "Mixed / Assorted",
      "eligibleBrands": ["Coca-Cola", "Sprite", "Fanta"],
      "headline": "string (concise promo headline, e.g., 'Buy 1 Get 1 Free', 'Buy 1 Get 1 50% Off', 'Buy 2 Get 2 Free', 'Buy 2 Get 3 Free', 'Buy 2 Get 1 Free', '3 for $15.99', '$5.49 each')",
      "promoType": "bogo" | "multi_buy" | "single_sale" | "everyday_low",
      "effectivePricePerPack": 4.99,
      "regularPricePerPack": 9.99,
      "minQtyRequired": 4,
      "buyQty": 2,
      "freeQty": 2,
      "discountPercent": 100,
      "bundleTotal": 19.98,
      "mixAndMatch": true,
      "requiresLoyaltyCard": true,
      "requiresDigitalCoupon": false,
      "couponNote": "string (concise 3-7 word note, e.g., 'Club card required · Limit 1', 'Digital coupon in app', 'No card needed')",
      "validThrough": "string (e.g., 'Tue, Dec 8' or 'Current weekly ad' or 'Everyday price')",
      "isZeroSugarIncluded": true,
      "priceConfidence": "weekly_ad" | "retailer_listing" | "estimated_local"
    }
  ]
}

Important accuracy rules:
- Check actual current weekly ads / retail listings via Google Search first.
- Cover as many of the listed nearby chains as have verifiable 12-pack soda promotions or everyday prices (include 1 to 3 best deals per chain, aiming for 10–18 total deals across the nearby stores, with a strong mix of BOGO / Buy X Get Y deals, Multi-Buy bundles, and Single Pack deals).
- Calculate effectivePricePerPack and bundleTotal accurately for EVERY promo format:
  - "Buy 1 Get 1 Free" at $9.99 regular -> buy 1 ($9.99), get 1 free -> 2 packs total -> effectivePricePerPack = 5.00, minQtyRequired = 2, buyQty = 1, freeQty = 1, discountPercent = 100, bundleTotal = 9.99, promoType = "bogo".
  - "Buy 1 Get 1 50% Off" at $8.99 regular -> pay $8.99 + $4.50 = $13.49 for 2 packs -> effectivePricePerPack = 6.75, minQtyRequired = 2, buyQty = 1, freeQty = 1, discountPercent = 50, bundleTotal = 13.49, promoType = "bogo".
  - "Buy 2 Get 1 Free" at $8.99 regular -> pay $17.98 for 3 packs -> effectivePricePerPack = 5.99, minQtyRequired = 3, buyQty = 2, freeQty = 1, discountPercent = 100, bundleTotal = 17.98, promoType = "bogo".
  - "Buy 2 Get 2 Free" at $9.99 regular -> pay $19.98 for 4 packs -> effectivePricePerPack = 5.00, minQtyRequired = 4, buyQty = 2, freeQty = 2, discountPercent = 100, bundleTotal = 19.98, promoType = "bogo".
  - "Buy 2 Get 3 Free" at $10.99 regular -> pay $21.98 for 5 packs -> effectivePricePerPack = 4.40, minQtyRequired = 5, buyQty = 2, freeQty = 3, discountPercent = 100, bundleTotal = 21.98, promoType = "bogo".
  - "3 for $15.99" -> effectivePricePerPack = 5.33, minQtyRequired = 3, bundleTotal = 15.99, promoType = "multi_buy".
  - For Walmart / Aldi / Trader Joe's / Target single-pack everyday prices, mark promoType as "everyday_low" or "single_sale" and minQtyRequired = 1.
- Set mixAndMatch to true whenever shoppers can mix brands or flavors within the promo.
- Only include 12-packs of 12 oz cans (NOT 2-liters, NOT 24-packs, NOT mini cans).
- Mark priceConfidence honestly: "weekly_ad" if found in a current weekly circular, "retailer_listing" if from a current online store price, or "estimated_local" if based on typical local chain pricing when a circular wasn't indexed.
- Return realistic, verified numbers only (typically $3.50–$10.99 per 12-pack).`;

      const executeLookup = async (): Promise<Record<string, unknown>> => {
        const { response, groundingLimited } = await generateDealsWithFallback(ai, prompt);

        const rawText = response.text ?? '';
        const parsed = extractJsonBlock(rawText);

        if (!parsed || !Array.isArray(parsed.deals)) {
          throw new Error('PARSE_FAILED');
        }

        // Sanitize & validate returned deals
        const sanitizedDeals = parsed.deals
          .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
          .map((d) => {
            const effective = Number(d.effectivePricePerPack);
            const regular =
              d.regularPricePerPack != null && Number.isFinite(Number(d.regularPricePerPack))
                ? Number(Number(d.regularPricePerPack).toFixed(2))
                : null;
            const buyQty =
              d.buyQty != null && Number(d.buyQty) > 0 ? Math.round(Number(d.buyQty)) : undefined;
            const freeQty =
              d.freeQty != null && Number(d.freeQty) > 0
                ? Math.round(Number(d.freeQty))
                : undefined;
            const rawDiscountPct = Number(d.discountPercent);
            const discountPercent =
              buyQty && freeQty
                ? Number.isFinite(rawDiscountPct) && rawDiscountPct > 0 && rawDiscountPct <= 100
                  ? Math.round(rawDiscountPct)
                  : /50%\s*off|half\s*off/i.test(String(d.headline ?? ''))
                    ? 50
                    : 100
                : undefined;
            const minQty = Math.max(
              1,
              Math.round(Number(d.minQtyRequired) || (buyQty && freeQty ? buyQty + freeQty : 1))
            );
            const allowedBrandGroups = new Set([
              'Coca-Cola',
              'Pepsi',
              'Dr Pepper / 7UP',
              'Store Brand',
              'Mixed / Assorted',
            ]);
            const allowedPromoTypes = new Set([
              'bogo',
              'multi_buy',
              'single_sale',
              'everyday_low',
            ]);
            const allowedConfidence = new Set([
              'weekly_ad',
              'retailer_listing',
              'estimated_local',
            ]);

            const inferredPromoType =
              buyQty && freeQty
                ? 'bogo'
                : allowedPromoTypes.has(String(d.promoType))
                  ? String(d.promoType)
                  : minQty > 1
                    ? 'multi_buy'
                    : 'single_sale';

            return {
              chainMatch: String(d.chainMatch ?? '').trim(),
              brandGroup: allowedBrandGroups.has(String(d.brandGroup))
                ? String(d.brandGroup)
                : 'Mixed / Assorted',
              eligibleBrands: Array.isArray(d.eligibleBrands)
                ? d.eligibleBrands.map((b) => String(b).trim()).filter(Boolean).slice(0, 6)
                : ['Assorted 12-Pack Sodas'],
              headline: String(d.headline ?? `$${effective.toFixed(2)} each`).trim(),
              promoType: inferredPromoType,
              effectivePricePerPack: Number.isFinite(effective) ? Number(effective.toFixed(2)) : 0,
              regularPricePerPack: regular,
              minQtyRequired: minQty,
              buyQty,
              freeQty,
              discountPercent,
              bundleTotal:
                d.bundleTotal != null && Number(d.bundleTotal) > 0
                  ? Number(Number(d.bundleTotal).toFixed(2))
                  : undefined,
              mixAndMatch:
                typeof d.mixAndMatch === 'boolean'
                  ? d.mixAndMatch
                  : inferredPromoType === 'bogo' || inferredPromoType === 'multi_buy',
              requiresLoyaltyCard: Boolean(d.requiresLoyaltyCard),
              requiresDigitalCoupon: Boolean(d.requiresDigitalCoupon),
              couponNote: String(d.couponNote ?? 'Check store signage').trim(),
              validThrough: groundingLimited
                ? 'Typical local promo'
                : String(d.validThrough ?? 'Current weekly ad').trim(),
              isZeroSugarIncluded: Boolean(d.isZeroSugarIncluded),
              priceConfidence: groundingLimited
                ? 'estimated_local'
                : allowedConfidence.has(String(d.priceConfidence))
                  ? String(d.priceConfidence)
                  : 'retailer_listing',
            };
          })
          .filter(
            (d) =>
              d.chainMatch.length > 0 &&
              d.effectivePricePerPack > 1 &&
              d.effectivePricePerPack < 20
          );

        // Extract real Google Search grounding citations
        const groundingChunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const sourcesMap = new Map<string, { title: string; uri: string }>();
        for (const chunk of groundingChunks) {
          const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
          if (web?.uri && !sourcesMap.has(web.uri)) {
            sourcesMap.set(web.uri, {
              title: web.title?.trim() || new URL(web.uri).hostname,
              uri: web.uri,
            });
          }
        }

        const payload: Record<string, unknown> = {
          asOfDate:
            typeof parsed.asOfDate === 'string' && parsed.asOfDate.trim()
              ? parsed.asOfDate.trim()
              : `Updated ${todayStr}`,
          regionSummary:
            typeof parsed.regionSummary === 'string' && parsed.regionSummary.trim()
              ? parsed.regionSummary.trim()
              : safeLocation,
          deals: sanitizedDeals,
          sources: Array.from(sourcesMap.values()).slice(0, 8),
          fetchedAt: new Date().toISOString(),
          groundingLimited,
          ...(safeSodaQuery ? { sodaQuery: safeSodaQuery } : {}),
        };

        dealsCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          payload,
        });

        return payload;
      };

      // Deduplicate concurrent identical requests so we don't burn API quota
      let pending = !forceRefresh ? inFlightRequests.get(cacheKey) : undefined;
      if (!pending) {
        pending = executeLookup().finally(() => {
          inFlightRequests.delete(cacheKey);
        });
        inFlightRequests.set(cacheKey, pending);
      }

      const payload = await pending;
      return res.json(payload);
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'PARSE_FAILED') {
        return res.status(502).json({
          error: 'Could not parse live weekly deal results. Please tap Try again.',
        });
      }

      if (isQuotaError(err)) {
        console.warn('[/api/deals] Gemini API quota limit reached (429 RESOURCE_EXHAUSTED).');
        return res.status(429).json({
          code: 'QUOTA_EXCEEDED',
          error:
            'Live deal search hit the Gemini API rate limit. Wait a moment and tap Try again, or select a billing-enabled API key in Settings > Secrets for higher quota.',
        });
      }

      if (isAuthError(err)) {
        console.warn('[/api/deals] Gemini API authentication error.');
        return res.status(403).json({
          code: 'AUTH_ERROR',
          error:
            'Your Gemini API key could not be authenticated. Please check your key in Settings > Secrets.',
        });
      }

      console.error('[/api/deals] unexpected error:', err);
      return res.status(500).json({
        error: 'Unable to fetch live weekly soda deals right now. Please tap Try again.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Sodi Finder server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sodi Finder server:', err);
  process.exit(1);
});
