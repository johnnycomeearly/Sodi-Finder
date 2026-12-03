import type { BrandFilter, NearbyStore, PromoFilter, SodaDeal, StoreWithDeals } from '../types';

export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatPerCan(packPrice: number): string {
  const perCan = packPrice / 12;
  return `$${perCan.toFixed(2)}/can`;
}

export function formatDistance(miles: number): string {
  if (miles < 0.1) return '0.1 mi';
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function getDiscountPercentOff(deal: SodaDeal): number {
  if (deal.regularPricePerPack && deal.regularPricePerPack > deal.effectivePricePerPack + 0.05) {
    return Math.round(
      ((deal.regularPricePerPack - deal.effectivePricePerPack) / deal.regularPricePerPack) * 100
    );
  }
  if (deal.promoType === 'bogo' && deal.buyQty && deal.freeQty) {
    const pct = deal.discountPercent ?? 100;
    const cycle = deal.buyQty + deal.freeQty;
    const paidEquiv = deal.buyQty + deal.freeQty * (1 - pct / 100);
    return Math.round(((cycle - paidEquiv) / cycle) * 100);
  }
  return 0;
}

export function getPromoShortLabel(deal: SodaDeal): string {
  if (deal.promoType === 'bogo' && deal.buyQty && deal.freeQty) {
    const pct = deal.discountPercent ?? 100;
    if (pct >= 100) {
      if (deal.buyQty === 1 && deal.freeQty === 1) return 'BOGO Free';
      return `Buy ${deal.buyQty} Get ${deal.freeQty} Free`;
    }
    return `Buy ${deal.buyQty} Get ${deal.freeQty} ${pct}% Off`;
  }
  if (deal.promoType === 'multi_buy') {
    return `Multi-Buy (${deal.minQtyRequired}+)`;
  }
  if (deal.promoType === 'everyday_low') {
    return 'Everyday Low';
  }
  return 'Sale';
}

export function formatDealBreakdown(deal: SodaDeal): string {
  const parts: string[] = [];

  if (deal.promoType === 'bogo' && deal.buyQty && deal.freeQty) {
    const pct = deal.discountPercent ?? 100;
    const cycle = deal.buyQty + deal.freeQty;
    const calc = calculatePackCheckout(deal, cycle);
    if (pct >= 100) {
      parts.push(`Pay for ${deal.buyQty}, get ${deal.freeQty} free`);
    } else {
      parts.push(`Buy ${deal.buyQty}, get ${deal.freeQty} at ${pct}% off`);
    }
    parts.push(`${formatMoney(calc.totalCost)} for ${cycle} pks`);
  } else if (deal.promoType === 'multi_buy' && deal.minQtyRequired > 1) {
    const total = deal.bundleTotal ?? deal.effectivePricePerPack * deal.minQtyRequired;
    parts.push(`${formatMoney(total)} when you buy ${deal.minQtyRequired}`);
  } else if (deal.minQtyRequired === 1) {
    parts.push('No minimum qty');
  }

  if (deal.mixAndMatch) {
    parts.push('Mix & match');
  }

  return parts.join(' · ');
}

export function getPresetQuantities(deal: SodaDeal): Array<{ qty: number; tag?: string }> {
  if (deal.promoType === 'bogo' && deal.buyQty && deal.freeQty) {
    const cycle = deal.buyQty + deal.freeQty;
    const pct = deal.discountPercent ?? 100;
    const shortTag = pct >= 100 ? (deal.buyQty === 1 && deal.freeQty === 1 ? 'BOGO' : 'Deal') : `${pct}% Off`;
    const candidates = [1, cycle, cycle * 2];
    if (cycle >= 4 && !candidates.includes(deal.buyQty)) {
      candidates.splice(1, 0, deal.buyQty);
    }
    return Array.from(new Set(candidates))
      .filter((q) => q >= 1 && q <= 12)
      .sort((a, b) => a - b)
      .map((qty) => ({
        qty,
        tag: qty === cycle ? shortTag : qty === cycle * 2 ? `2× ${shortTag}` : undefined,
      }));
  }

  if (deal.promoType === 'multi_buy' && deal.minQtyRequired > 1) {
    const m = deal.minQtyRequired;
    const candidates = [1, m, m * 2];
    return Array.from(new Set(candidates))
      .filter((q) => q >= 1 && q <= 12)
      .sort((a, b) => a - b)
      .map((qty) => ({
        qty,
        tag: qty === m ? 'Deal' : qty === m * 2 ? '2× Deal' : undefined,
      }));
  }

  return [{ qty: 1 }, { qty: 2 }, { qty: 3 }, { qty: 4 }];
}

export function calculatePackCheckout(
  deal: SodaDeal,
  quantity: number
): {
  totalCost: number;
  effectivePerPack: number;
  perCan: number;
  meetsMinimum: boolean;
  savings: number | null;
  paidPacks: number;
  freePacks: number;
  discountedPacks: number;
  breakdownText: string;
} {
  const qty = Math.max(1, quantity);
  const regular = deal.regularPricePerPack ?? deal.effectivePricePerPack;

  if (deal.promoType === 'bogo' && deal.buyQty && deal.freeQty) {
    const pct = deal.discountPercent ?? 100;
    const cycle = deal.buyQty + deal.freeQty;
    const fullCycles = Math.floor(qty / cycle);
    const remainder = qty % cycle;
    const fullPricePacks = fullCycles * deal.buyQty + Math.min(remainder, deal.buyQty);
    const promoPacks = qty - fullPricePacks;

    const discountedMultiplier = Math.max(0, 1 - pct / 100);
    const effectivePaidEquivPerCycle = deal.buyQty + deal.freeQty * discountedMultiplier;

    const unitReg =
      deal.bundleTotal && effectivePaidEquivPerCycle > 0
        ? deal.bundleTotal / effectivePaidEquivPerCycle
        : regular > deal.effectivePricePerPack + 0.05
          ? regular
          : (deal.effectivePricePerPack * cycle) / effectivePaidEquivPerCycle;

    const totalCost = Number(
      (fullPricePacks * unitReg + promoPacks * unitReg * discountedMultiplier).toFixed(2)
    );
    const effectivePerPack = totalCost / qty;
    const baseline = unitReg * qty;
    const savings = baseline > totalCost + 0.05 ? Number((baseline - totalCost).toFixed(2)) : null;

    const freePacks = pct >= 100 ? promoPacks : 0;
    const discountedPacks = pct < 100 ? promoPacks : 0;

    let breakdownText = `${fullPricePacks} full price`;
    if (freePacks > 0) {
      breakdownText = `${fullPricePacks} paid + ${freePacks} free`;
    } else if (discountedPacks > 0) {
      breakdownText = `${fullPricePacks} full price + ${discountedPacks} at ${pct}% off`;
    }

    return {
      totalCost,
      effectivePerPack,
      perCan: effectivePerPack / 12,
      meetsMinimum: qty >= deal.minQtyRequired,
      savings,
      paidPacks: fullPricePacks,
      freePacks,
      discountedPacks,
      breakdownText,
    };
  }

  if (deal.promoType === 'multi_buy' && deal.minQtyRequired > 1) {
    const meetsMinimum = qty >= deal.minQtyRequired;
    const unitPrice = meetsMinimum ? deal.effectivePricePerPack : regular;
    const totalCost = Number((unitPrice * qty).toFixed(2));
    const baseline = regular * qty;
    const savings =
      meetsMinimum && baseline > totalCost + 0.05 ? Number((baseline - totalCost).toFixed(2)) : null;

    return {
      totalCost,
      effectivePerPack: unitPrice,
      perCan: unitPrice / 12,
      meetsMinimum,
      savings,
      paidPacks: qty,
      freePacks: 0,
      discountedPacks: 0,
      breakdownText: meetsMinimum
        ? `Multi-buy unlocked (${formatMoney(unitPrice)}/pk)`
        : `Regular price (${formatMoney(regular)}/pk)`,
    };
  }

  const totalCost = Number((deal.effectivePricePerPack * qty).toFixed(2));
  const baseline = regular * qty;
  const savings = baseline > totalCost + 0.05 ? Number((baseline - totalCost).toFixed(2)) : null;

  return {
    totalCost,
    effectivePerPack: deal.effectivePricePerPack,
    perCan: deal.effectivePricePerPack / 12,
    meetsMinimum: qty >= deal.minQtyRequired,
    savings,
    paidPacks: qty,
    freePacks: 0,
    discountedPacks: 0,
    breakdownText: `${qty} × ${formatMoney(deal.effectivePricePerPack)}`,
  };
}

function normalizeForMatch(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’&.]/g, '')
    .replace(
      /\b(supercenter|neighborhood market|marketplace|market|grocery|supermarket|food & drug|foods|store|fresh|pharmacy|express)\b/g,
      ' '
    )
    .replace(/#\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function doesDealMatchStore(storeName: string, chainMatch: string): boolean {
  const s = normalizeForMatch(storeName);
  const c = normalizeForMatch(chainMatch);
  if (!s || !c) return false;
  if (s === c || s.includes(c) || c.includes(s)) return true;

  const sCompact = s.replace(/\s+/g, '');
  const cCompact = c.replace(/\s+/g, '');
  if (sCompact.includes(cCompact) || cCompact.includes(sCompact)) return true;

  const sFirst = s.split(' ')[0];
  const cFirst = c.split(' ')[0];
  return sFirst.length >= 4 && sFirst === cFirst;
}

export function attachDealsToStores(
  stores: NearbyStore[],
  rawDeals: Omit<SodaDeal, 'id'>[]
): StoreWithDeals[] {
  return stores.map((store) => {
    const matchedDeals: SodaDeal[] = rawDeals
      .filter((d) => doesDealMatchStore(store.name, d.chainMatch))
      .map((d, idx) => ({
        ...d,
        id: `${store.id}-deal-${idx}`,
      }))
      .sort((a, b) => a.effectivePricePerPack - b.effectivePricePerPack);

    return {
      ...store,
      deals: matchedDeals,
      bestDeal: matchedDeals[0] ?? null,
    };
  });
}

export function matchesBrandFilter(deal: SodaDeal, filter: BrandFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'Zero Sugar') {
    return (
      deal.isZeroSugarIncluded ||
      deal.eligibleBrands.some((b) => /zero|diet/i.test(b)) ||
      /zero|diet/i.test(deal.headline)
    );
  }
  if (deal.brandGroup === filter) return true;
  if (deal.brandGroup === 'Mixed / Assorted') {
    if (filter === 'Coca-Cola') {
      return deal.eligibleBrands.some((b) => /coke|coca|sprite|fanta/i.test(b));
    }
    if (filter === 'Pepsi') {
      return deal.eligibleBrands.some((b) => /pepsi|dew|starry|mug/i.test(b));
    }
    if (filter === 'Dr Pepper / 7UP') {
      return deal.eligibleBrands.some((b) =>
        /dr pepper|7up|canada dry|a&w|sunkist|squirt/i.test(b)
      );
    }
  }
  return false;
}

export function matchesPromoFilter(deal: SodaDeal, filter: PromoFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'bogo') return deal.promoType === 'bogo';
  if (filter === 'multi_buy') return deal.promoType === 'multi_buy';
  if (filter === 'single_pack') return deal.minQtyRequired === 1;
  return true;
}

function normalizeSodaText(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9+&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SODA_QUERY_EXPANSIONS: Array<{ pattern: RegExp; synonyms: string[] }> = [
  { pattern: /\b(mtn|mt)\s*dew\b/g, synonyms: ['mountain dew', 'mtn dew'] },
  { pattern: /\bmountain\s*dew\b/g, synonyms: ['mountain dew', 'mtn dew'] },
  { pattern: /\bcoke\b/g, synonyms: ['coke', 'coca cola'] },
  { pattern: /\bcoca\s*cola\b/g, synonyms: ['coca cola', 'coke'] },
  { pattern: /\bdr\s*p(epper)?\b/g, synonyms: ['dr pepper'] },
  { pattern: /\b(7\s*up|seven\s*up)\b/g, synonyms: ['7up', '7 up'] },
  { pattern: /\ba\s*&\s*w\b/g, synonyms: ['a&w', 'root beer'] },
  { pattern: /\broot\s*beer\b/g, synonyms: ['root beer', 'a&w', 'barqs', 'mug'] },
  { pattern: /\bginger\s*ale\b/g, synonyms: ['ginger ale', 'canada dry', 'schweppes', 'seagrams', 'vernors'] },
  { pattern: /\borange\b/g, synonyms: ['orange', 'fanta', 'sunkist', 'crush'] },
  { pattern: /\blemon\s*lime\b/g, synonyms: ['lemon lime', 'sprite', '7up', 'starry'] },
  { pattern: /\bcola\b/g, synonyms: ['cola', 'coca cola', 'coke', 'pepsi', 'rc'] },
  { pattern: /\bsugar\s*free\b/g, synonyms: ['zero', 'diet', 'sugar free'] },
];

export function matchesSodaSearch(deal: SodaDeal, rawQuery: string): boolean {
  const query = normalizeSodaText(rawQuery);
  if (!query) return true;

  const baseParts = [
    ...deal.eligibleBrands,
    deal.brandGroup,
    deal.headline,
    deal.couponNote,
  ];

  const baseCorpus = normalizeSodaText(baseParts.join(' '));

  // Enrich corpus with implied flavor/category keywords from listed eligible brands
  const extraTags: string[] = [];
  if (deal.isZeroSugarIncluded || /\b(zero|diet)\b/.test(baseCorpus)) {
    extraTags.push('zero', 'zero sugar', 'diet', 'sugar free');
  }
  if (/\b(coca cola|coke)\b/.test(baseCorpus)) {
    extraTags.push('coke', 'coca cola', 'cola');
  }
  if (/\bpepsi\b/.test(baseCorpus)) {
    extraTags.push('pepsi', 'cola');
  }
  if (/\b(mountain dew|mtn dew)\b/.test(baseCorpus)) {
    extraTags.push('mountain dew', 'mtn dew', 'dew');
  }
  if (/\b(a&w|barqs|mug|root beer)\b/.test(baseCorpus)) {
    extraTags.push('root beer');
  }
  if (/\b(canada dry|schweppes|seagrams|vernors|ginger ale)\b/.test(baseCorpus)) {
    extraTags.push('ginger ale');
  }
  if (/\b(fanta|sunkist|crush)\b/.test(baseCorpus)) {
    extraTags.push('orange');
  }
  if (/\b(sprite|7up|starry)\b/.test(baseCorpus)) {
    extraTags.push('lemon lime');
  }

  const enrichedCorpus = `${baseCorpus} ${extraTags.join(' ')}`;
  const enrichedCompact = enrichedCorpus.replace(/\s+/g, '');

  // Direct phrase match
  if (
    enrichedCorpus.includes(query) ||
    (query.length >= 3 && enrichedCompact.includes(query.replace(/\s+/g, '')))
  ) {
    return true;
  }

  // Check synonym expansions for known soda nicknames & categories
  let remainingQuery = query;
  const requiredAnyOfGroups: string[][] = [];

  for (const rule of SODA_QUERY_EXPANSIONS) {
    if (rule.pattern.test(remainingQuery)) {
      requiredAnyOfGroups.push(rule.synonyms);
      remainingQuery = remainingQuery.replace(rule.pattern, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  const leftoverTokens = remainingQuery
    .split(' ')
    .filter((t) => t.length > 0 && !['soda', 'sodi', 'pop', '12', 'pack', '12pk', 'cans'].includes(t));

  for (const token of leftoverTokens) {
    if (token === 'zero' || token === 'diet') {
      requiredAnyOfGroups.push(['zero', 'diet']);
    } else {
      requiredAnyOfGroups.push([token]);
    }
  }

  if (requiredAnyOfGroups.length === 0) {
    return true;
  }

  return requiredAnyOfGroups.every((group) =>
    group.some(
      (term) =>
        enrichedCorpus.includes(term) ||
        (term.length >= 3 && enrichedCompact.includes(term.replace(/\s+/g, '')))
    )
  );
}

export function extractCityStateFromAddresses(addresses: string[]): string | null {
  for (const addr of addresses) {
    const match = addr.match(/,\s*([^,]+),\s*([A-Z]{2})\s*\d{0,5}/);
    if (match) {
      return `${match[1].trim()}, ${match[2].trim()}`;
    }
  }
  return null;
}

export function getShortAddress(formattedAddress: string): string {
  const parts = formattedAddress.split(',').map((p) => p.trim());
  if (parts.length >= 2) {
    return `${parts[0]}, ${parts[1]}`;
  }
  return formattedAddress;
}

export function buildDirectionsUrl(store: NearbyStore): string {
  if (store.googleMapsURI) {
    return store.googleMapsURI;
  }
  const dest = encodeURIComponent(`${store.name} ${store.address}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&destination_place_id=${encodeURIComponent(store.id)}`;
}

export function checkAndNotifyGmpQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');

  if (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}
