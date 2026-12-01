import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ChevronDown,
  Crosshair,
  ExternalLink,
  List,
  Map as MapIcon,
  MapPin,
  Navigation,
  RefreshCw,
  ShoppingBag,
  Tag,
} from 'lucide-react';
import { DealFeedCard } from './components/DealFeedCard';
import { DealsMap } from './components/DealsMap';
import { LocationPickerSheet } from './components/LocationPickerSheet';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RunListView } from './components/RunListView';
import { StoreDetailSheet } from './components/StoreDetailSheet';
import type {
  BrandFilter,
  DealsApiResponse,
  GroundingSource,
  NearbyStore,
  PromoFilter,
  RunListItem,
  SodaDeal,
  SortMode,
  StoreWithDeals,
  UserCoords,
} from './types';
import {
  attachDealsToStores,
  buildDirectionsUrl,
  checkAndNotifyGmpQuotaError,
  extractCityStateFromAddresses,
  formatDealBreakdown,
  formatDistance,
  formatMoney,
  formatPerCan,
  getDiscountPercentOff,
  getShortAddress,
  matchesBrandFilter,
  matchesPromoFilter,
} from './utils/dealsMath';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const RUN_LIST_STORAGE_KEY = 'fizzfind_run_list_v1';
const DEALS_CACHE_PREFIX = 'fizzfind_deals_cache_v2_';
const CLIENT_DEALS_TTL_MS = 30 * 60 * 1000; // 30 minutes

const BRAND_FILTERS: { id: BrandFilter; label: string }[] = [
  { id: 'all', label: 'All Brands' },
  { id: 'Coca-Cola', label: 'Coca-Cola' },
  { id: 'Pepsi', label: 'Pepsi' },
  { id: 'Dr Pepper / 7UP', label: 'Dr Pepper / 7UP' },
  { id: 'Zero Sugar', label: 'Zero Sugar' },
  { id: 'Store Brand', label: 'Store Brand' },
];

const PROMO_FILTERS: { id: PromoFilter; label: string }[] = [
  { id: 'all', label: 'All Deals' },
  { id: 'bogo', label: 'BOGO & Free' },
  { id: 'multi_buy', label: 'Multi-Buy' },
  { id: 'single_pack', label: 'Single Pack' },
];

const SORT_MODES: { id: SortMode; label: string }[] = [
  { id: 'best_price', label: 'Lowest Price' },
  { id: 'nearest', label: 'Nearest' },
  { id: 'biggest_savings', label: 'Biggest % Off' },
];

const QUICK_FALLBACK_CITIES: UserCoords[] = [
  { lat: 30.2672, lng: -97.7431, label: 'Austin, TX', source: 'search' },
  { lat: 41.8781, lng: -87.6298, label: 'Chicago, IL', source: 'search' },
  { lat: 37.3382, lng: -121.8863, label: 'San Jose, CA', source: 'search' },
];

type MobileTab = 'deals' | 'map' | 'list';

interface FlattenedDealRow {
  store: StoreWithDeals;
  deal: SodaDeal;
}

function loadRunList(): RunListItem[] {
  try {
    const raw = localStorage.getItem(RUN_LIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  if (!MAPS_API_KEY) {
    return (
      <div className="min-h-dvh bg-[#F8F9FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center">
          <h1 className="text-xl font-display font-bold text-slate-900">Sodi Finder</h1>
          <p className="mt-2 text-sm text-slate-600">
            Google Maps API key is missing. Enable Google Maps Platform in your app configuration
            to locate nearby grocery stores.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[#F8F9FA] text-[#0F172A]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <APIProvider
        apiKey={MAPS_API_KEY}
        libraries={['places', 'marker', 'geometry', 'core']}
        language="en"
        region="US"
      >
        <SodiFinderWorkspace />
      </APIProvider>

      <OfflineIndicator />
    </div>
  );
}

const SodiFinderWorkspace: React.FC = () => {
  const placesLib = useMapsLibrary('places');
  const geometryLib = useMapsLibrary('geometry');

  const [userCoords, setUserCoords] = useState<UserCoords | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'granted' | 'denied'>('idle');
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);
  const [radiusMiles, setRadiusMiles] = useState<number>(5);

  const [nearbyStores, setNearbyStores] = useState<NearbyStore[]>([]);
  const [isLoadingStores, setIsLoadingStores] = useState(false);
  const [storesError, setStoresError] = useState<string | null>(null);

  const [rawDeals, setRawDeals] = useState<Omit<SodaDeal, 'id'>[]>([]);
  const [dealMeta, setDealMeta] = useState<{
    asOfDate: string;
    regionSummary: string;
    sources: GroundingSource[];
    fetchedAt: string;
    groundingLimited?: boolean;
  } | null>(null);
  const [isLoadingDeals, setIsLoadingDeals] = useState(false);
  const [dealsError, setDealsError] = useState<string | null>(null);

  const [brandFilter, setBrandFilter] = useState<BrandFilter>('all');
  const [promoFilter, setPromoFilter] = useState<PromoFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('best_price');
  const [activeTab, setActiveTab] = useState<MobileTab>('deals');

  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [runList, setRunList] = useState<RunListItem[]>(loadRunList);

  const dealsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(RUN_LIST_STORAGE_KEY, JSON.stringify(runList));
    } catch {
      // Ignore storage quota errors
    }
  }, [runList]);

  const requestGPS = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('denied');
      setGpsMessage('GPS is not available in this browser. Search your city or ZIP code below.');
      return;
    }

    setGpsStatus('locating');
    setGpsMessage(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus('granted');
        setUserCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Current Location',
          source: 'gps',
        });
      },
      (err) => {
        setGpsStatus('denied');
        if (err.code === err.PERMISSION_DENIED) {
          setGpsMessage('Location access was denied. Enter your ZIP code or pick a city to view nearby deals.');
        } else {
          setGpsMessage('Could not lock GPS right now. Enter your ZIP code or try again.');
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 7000,
        maximumAge: 180000,
      }
    );
  }, []);

  // Immediately ask for GPS on app open
  useEffect(() => {
    requestGPS();
  }, [requestGPS]);

  // Fetch live weekly soda deals from our server-side Gemini + Google Search endpoint
  const fetchLiveDeals = useCallback(
    async (
      stores: NearbyStore[],
      coords: UserCoords,
      resolvedRegionLabel: string,
      forceRefresh = false
    ) => {
      if (stores.length === 0) return;

      const cacheKey = `${DEALS_CACHE_PREFIX}${resolvedRegionLabel.toLowerCase()}::${stores
        .map((s) => s.name.toLowerCase())
        .slice(0, 8)
        .sort()
        .join('|')}`;

      if (!forceRefresh) {
        try {
          const cachedRaw = localStorage.getItem(cacheKey);
          if (cachedRaw) {
            const parsedCache = JSON.parse(cachedRaw) as {
              expiresAt: number;
              data: DealsApiResponse;
            };
            if (parsedCache.expiresAt > Date.now() && Array.isArray(parsedCache.data?.deals)) {
              setRawDeals(parsedCache.data.deals);
              setDealMeta({
                asOfDate: parsedCache.data.asOfDate,
                regionSummary: parsedCache.data.regionSummary,
                sources: Array.isArray(parsedCache.data.sources) ? parsedCache.data.sources : [],
                fetchedAt: parsedCache.data.fetchedAt,
                groundingLimited: Boolean(parsedCache.data.groundingLimited),
              });
              setDealsError(null);
              return;
            }
          }
        } catch {
          // Ignore malformed cache entries
        }
      }

      dealsAbortRef.current?.abort();
      const controller = new AbortController();
      dealsAbortRef.current = controller;

      setIsLoadingDeals(true);
      setDealsError(null);

      try {
        const res = await fetch('/api/deals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            stores: stores.map((s) => ({
              name: s.name,
              address: s.address,
              distanceMiles: s.distanceMiles,
            })),
            locationLabel: resolvedRegionLabel,
            lat: coords.lat,
            lng: coords.lng,
            forceRefresh,
          }),
        });

        const data = (await res.json()) as DealsApiResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Deal search failed (${res.status})`);
        }

        setRawDeals(Array.isArray(data.deals) ? data.deals : []);
        setDealMeta({
          asOfDate: data.asOfDate,
          regionSummary: data.regionSummary,
          sources: Array.isArray(data.sources) ? data.sources : [],
          fetchedAt: data.fetchedAt,
          groundingLimited: Boolean(data.groundingLimited),
        });

        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({
              expiresAt: Date.now() + CLIENT_DEALS_TTL_MS,
              data,
            })
          );
        } catch {
          // Ignore localStorage quota errors
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDealsError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch current weekly soda deals right now.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingDeals(false);
        }
      }
    },
    []
  );

  // Query real nearby grocery stores via Places API (New) Place.searchNearby
  useEffect(() => {
    if (!userCoords || !placesLib || !geometryLib) return;

    let cancelled = false;
    const radiusMeters = Math.min(Math.round(radiusMiles * 1609.34), 48000);

    const loadNearbyGroceryStores = async () => {
      setIsLoadingStores(true);
      setStoresError(null);
      setRawDeals([]);
      setSelectedStoreId(null);

      try {
        const { Place, SearchNearbyRankPreference } = placesLib;
        const result = await Place.searchNearby({
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'regularOpeningHours',
            'businessStatus',
            'googleMapsURI',
            'rating',
          ],
          locationRestriction: {
            center: { lat: userCoords.lat, lng: userCoords.lng },
            radius: radiusMeters,
          },
          includedPrimaryTypes: ['supermarket', 'grocery_store'],
          maxResultCount: 14,
          rankPreference: SearchNearbyRankPreference.DISTANCE,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        });

        if (cancelled) return;

        const places = result?.places ?? [];
        const userLatLng = new google.maps.LatLng(userCoords.lat, userCoords.lng);

        const mappedStores: NearbyStore[] = places
          .filter((p) => p.location && p.displayName && p.businessStatus !== 'CLOSED_PERMANENTLY')
          .map((p) => {
            const loc = p.location!;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            const meters = geometryLib.spherical.computeDistanceBetween(
              userLatLng,
              new google.maps.LatLng(lat, lng)
            );
            const distanceMiles = Number((meters / 1609.344).toFixed(2));
            const formattedAddress = p.formattedAddress ?? '';

            let isOpenNow: boolean | null = null;
            try {
              if (typeof p.isOpen === 'function') {
                const openResult = p.isOpen();
                if (typeof openResult === 'boolean') {
                  isOpenNow = openResult;
                }
              }
            } catch {
              isOpenNow = null;
            }

            return {
              id: p.id,
              name: p.displayName ?? 'Grocery Store',
              address: formattedAddress,
              shortAddress: getShortAddress(formattedAddress),
              lat,
              lng,
              distanceMiles,
              isOpenNow,
              rating: typeof p.rating === 'number' ? p.rating : null,
              googleMapsURI: p.googleMapsURI ?? '',
            };
          })
          .sort((a, b) => a.distanceMiles - b.distanceMiles);

        setNearbyStores(mappedStores);

        // Extract crisp city/state from real store addresses when GPS label is generic
        const derivedCity = extractCityStateFromAddresses(mappedStores.map((s) => s.address));
        const regionForDeals =
          userCoords.label === 'Current Location' && derivedCity
            ? derivedCity
            : userCoords.label;

        if (userCoords.label === 'Current Location' && derivedCity) {
          setUserCoords((prev) => (prev ? { ...prev, label: derivedCity } : prev));
        }

        if (mappedStores.length > 0) {
          void fetchLiveDeals(mappedStores, userCoords, regionForDeals, false);
        }
      } catch (err) {
        if (cancelled) return;
        checkAndNotifyGmpQuotaError(err);
        setStoresError(
          'Unable to load nearby grocery stores right now. Please check your connection or try another location.'
        );
      } finally {
        if (!cancelled) setIsLoadingStores(false);
      }
    };

    void loadNearbyGroceryStores();

    return () => {
      cancelled = true;
    };
  }, [userCoords?.lat, userCoords?.lng, radiusMiles, placesLib, geometryLib, fetchLiveDeals]);

  // Attach matched live deals to real nearby Google Maps stores
  const storesWithDeals: StoreWithDeals[] = useMemo(
    () => attachDealsToStores(nearbyStores, rawDeals),
    [nearbyStores, rawDeals]
  );

  // Count available deals per promo category (within active brand filter) so BOGO/Multi-Buy counts are visible
  const promoCounts = useMemo(() => {
    const counts: Record<PromoFilter, number> = {
      all: 0,
      bogo: 0,
      multi_buy: 0,
      single_pack: 0,
    };
    for (const store of storesWithDeals) {
      const brandMatched = store.deals.filter((d) => matchesBrandFilter(d, brandFilter));
      brandMatched.slice(0, 3).forEach((deal) => {
        counts.all += 1;
        if (deal.promoType === 'bogo') counts.bogo += 1;
        if (deal.promoType === 'multi_buy') counts.multi_buy += 1;
        if (deal.minQtyRequired === 1) counts.single_pack += 1;
      });
    }
    return counts;
  }, [storesWithDeals, brandFilter]);

  // Build filtered & sorted feed rows
  const rankedDeals: FlattenedDealRow[] = useMemo(() => {
    const rows: FlattenedDealRow[] = [];

    for (const store of storesWithDeals) {
      const matching = store.deals.filter((deal) => {
        if (!matchesBrandFilter(deal, brandFilter)) return false;
        if (!matchesPromoFilter(deal, promoFilter)) return false;
        return true;
      });

      // Keep top 2 matching deals per store so one chain doesn't flood the entire feed
      matching.slice(0, 2).forEach((deal) => {
        rows.push({ store, deal });
      });
    }

    rows.sort((a, b) => {
      if (sortMode === 'nearest') {
        if (Math.abs(a.store.distanceMiles - b.store.distanceMiles) > 0.05) {
          return a.store.distanceMiles - b.store.distanceMiles;
        }
        return a.deal.effectivePricePerPack - b.deal.effectivePricePerPack;
      }
      if (sortMode === 'biggest_savings') {
        const pctDiff = getDiscountPercentOff(b.deal) - getDiscountPercentOff(a.deal);
        if (pctDiff !== 0) return pctDiff;
        return a.deal.effectivePricePerPack - b.deal.effectivePricePerPack;
      }
      if (Math.abs(a.deal.effectivePricePerPack - b.deal.effectivePricePerPack) > 0.01) {
        return a.deal.effectivePricePerPack - b.deal.effectivePricePerPack;
      }
      return a.store.distanceMiles - b.store.distanceMiles;
    });

    return rows;
  }, [storesWithDeals, brandFilter, promoFilter, sortMode]);

  // Filter stores for map markers so map prices reflect the active brand and promo filters
  const mapStores: StoreWithDeals[] = useMemo(() => {
    return storesWithDeals.map((store) => {
      const matching = store.deals.filter((deal) => {
        if (!matchesBrandFilter(deal, brandFilter)) return false;
        if (!matchesPromoFilter(deal, promoFilter)) return false;
        return true;
      });
      return {
        ...store,
        deals: matching.length > 0 ? matching : store.deals,
        bestDeal: matching[0] ?? null,
      };
    });
  }, [storesWithDeals, brandFilter, promoFilter]);

  const topDealRow = rankedDeals[0] ?? null;
  const bestOverallStoreId = topDealRow?.store.id ?? null;

  const selectedStore = useMemo(
    () => storesWithDeals.find((s) => s.id === selectedStoreId) ?? null,
    [storesWithDeals, selectedStoreId]
  );

  const savedDealIds = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const item of runList) {
      map[item.deal.id] = true;
    }
    return map;
  }, [runList]);

  const handleAddToRunList = useCallback(
    (store: StoreWithDeals, deal: SodaDeal, quantity: number) => {
      setRunList((prev) => {
        const existing = prev.find((item) => item.storeId === store.id && item.deal.headline === deal.headline);
        if (existing) {
          return prev.map((item) =>
            item.id === existing.id ? { ...item, quantity } : item
          );
        }
        return [
          {
            id: `${store.id}-${Date.now()}`,
            storeId: store.id,
            storeName: store.name,
            storeAddress: store.address,
            googleMapsURI: buildDirectionsUrl(store),
            distanceMiles: store.distanceMiles,
            deal,
            quantity,
            addedAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    },
    []
  );

  const handleUpdateRunQty = useCallback((id: string, delta: number) => {
    setRunList((prev) =>
      prev
        .map((item) =>
          item.id === id ? { ...item, quantity: Math.max(0, item.quantity + delta) } : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const handleRemoveRunItem = useCallback((id: string) => {
    setRunList((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleRefresh = useCallback(() => {
    if (!userCoords || nearbyStores.length === 0) {
      requestGPS();
      return;
    }
    void fetchLiveDeals(nearbyStores, userCoords, userCoords.label, true);
  }, [userCoords, nearbyStores, fetchLiveDeals, requestGPS]);

  const runListPackCount = useMemo(
    () => runList.reduce((sum, item) => sum + item.quantity, 0),
    [runList]
  );

  return (
    <div className="flex flex-col min-h-dvh lg:h-dvh lg:overflow-hidden">
      {/* Compact Sticky Top Bar (52px mobile, 56px desktop — keeps mobile sticky chrome <= 15%) */}
      <header className="sticky top-0 z-30 h-[52px] lg:h-[56px] px-4 lg:px-6 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        {/* Zone 1: Single Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('deals');
            setSelectedStoreId(null);
          }}
          className="font-display text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
        >
          Sodi <span className="text-red-600">Finder</span>
        </a>

        {/* Zone 2: Location Selector (Mobile & Desktop) + Desktop Nav Links */}
        <div className="flex items-center gap-6 min-w-0">
          <button
            type="button"
            onClick={() => setIsLocationPickerOpen(true)}
            className="min-h-[40px] max-w-[190px] sm:max-w-[260px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors truncate"
          >
            <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {userCoords
                ? `${userCoords.label} · ${radiusMiles} mi`
                : gpsStatus === 'locating'
                  ? 'Locating...'
                  : 'Set location'}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('deals')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab !== 'list' ? 'text-slate-950 font-semibold' : 'hover:text-slate-950'
              }`}
            >
              Nearby Deals
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'list' ? 'text-slate-950 font-semibold' : 'hover:text-slate-950'
              }`}
            >
              Run List{runListPackCount > 0 ? ` (${runListPackCount})` : ''}
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoadingDeals || isLoadingStores}
              className="whitespace-nowrap shrink-0 hover:text-slate-950 transition-colors disabled:opacity-50"
            >
              Refresh Prices
            </button>
          </nav>
        </div>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoadingDeals || isLoadingStores}
            aria-label="Refresh nearby deals"
            className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl text-slate-600 hover:text-slate-950 hover:bg-slate-100 flex items-center justify-center transition-colors disabled:opacity-40"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoadingDeals || isLoadingStores ? 'animate-spin' : ''}`}
            />
          </button>
          <PWAInstallButton />
        </div>
      </header>

      {/* Main Content Area: Responsive Split on Desktop, Tabbed Views on Mobile */}
      <main className="flex-1 flex flex-col lg:flex-row lg:overflow-hidden">
        {/* Left Panel: Deals Feed or Run List */}
        <section
          className={`${
            activeTab === 'map' ? 'hidden lg:flex' : 'flex'
          } flex-col flex-1 lg:flex-none lg:w-[480px] xl:w-[520px] lg:border-r lg:border-slate-200 bg-[#F8F9FA] lg:overflow-y-auto pb-20 lg:pb-6`}
        >
          {activeTab === 'list' ? (
            <RunListView
              items={runList}
              onUpdateQty={handleUpdateRunQty}
              onRemove={handleRemoveRunItem}
              onClearAll={() => setRunList([])}
              onBrowseDeals={() => setActiveTab('deals')}
            />
          ) : !userCoords ? (
            /* Arrival / GPS Resolution State */
            <div className="px-4 py-8 sm:px-6 flex-1 flex flex-col justify-center max-w-md mx-auto w-full">
              {gpsStatus === 'locating' ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                    <Crosshair className="w-6 h-6 animate-pulse" aria-hidden="true" />
                  </div>
                  <h1 className="mt-4 text-xl font-display font-bold text-slate-900">
                    Finding grocery stores near you
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500">
                    Allow location access to compare this week&apos;s 12-pack soda prices nearby.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsLocationPickerOpen(true)}
                    className="mt-5 w-full min-h-[46px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Enter ZIP code or city instead
                  </button>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <h1 className="text-2xl font-display font-extrabold text-slate-900 leading-tight">
                    Best 12-pack soda deals near you
                  </h1>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    {gpsMessage ||
                      'Share your location or enter a ZIP code to compare current weekly soda circulars at nearby grocery stores.'}
                  </p>

                  <div className="mt-5 space-y-2.5">
                    <button
                      type="button"
                      onClick={requestGPS}
                      className="w-full min-h-[48px] px-4 rounded-xl bg-red-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-red-700 active:scale-[0.98] transition-all"
                    >
                      <Crosshair className="w-4 h-4" aria-hidden="true" />
                      <span>Use My Current Location</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsLocationPickerOpen(true)}
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.98] transition-all"
                    >
                      Search by ZIP Code or City
                    </button>
                  </div>

                  <div className="mt-6 pt-5 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-500 mb-2.5">
                      Or jump straight to a sample metro area
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {QUICK_FALLBACK_CITIES.map((city) => (
                        <button
                          key={city.label}
                          type="button"
                          onClick={() => setUserCoords(city)}
                          className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors whitespace-nowrap truncate"
                        >
                          {city.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Active Deals Feed */
            <div className="px-4 py-4 space-y-4">
              {/* #1 Best Deal Hero Card — Single Dominant Focal Anchor */}
              {isLoadingStores || (isLoadingDeals && !topDealRow) ? (
                <div className="rounded-2xl bg-slate-900 text-white p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {isLoadingStores
                        ? `Scanning grocery stores within ${radiusMiles} mi...`
                        : `Checking weekly 12-pack circulars at ${nearbyStores.length} nearby stores...`}
                    </span>
                  </div>
                  <div className="h-9 w-36 bg-slate-800 rounded-lg animate-pulse" />
                  <div className="h-4 w-56 bg-slate-800 rounded animate-pulse" />
                  <div className="h-4 w-40 bg-slate-800 rounded animate-pulse" />
                </div>
              ) : topDealRow ? (
                <div className="rounded-2xl bg-slate-900 text-white p-5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-semibold text-red-400">
                      Best 12-Pack Deal Nearby
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {formatDistance(topDealRow.store.distanceMiles)} away
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-4xl font-display font-extrabold tracking-tight tabular-nums leading-none">
                        {formatMoney(topDealRow.deal.effectivePricePerPack)}
                        <span className="text-sm font-sans font-medium text-slate-400 ml-1.5">
                          / 12-pk
                        </span>
                      </div>
                      <div className="mt-2 text-base font-bold text-white leading-snug">
                        {topDealRow.store.name} — {topDealRow.deal.headline}
                      </div>
                      {formatDealBreakdown(topDealRow.deal) && (
                        <p className="mt-0.5 text-xs font-medium text-slate-200">
                          {formatDealBreakdown(topDealRow.deal)}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-400 truncate">
                        {topDealRow.deal.eligibleBrands.join(', ')}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                        {formatPerCan(topDealRow.deal.effectivePricePerPack)}
                      </div>
                      {getDiscountPercentOff(topDealRow.deal) >= 10 && (
                        <div className="mt-0.5 text-xs font-semibold text-emerald-300 tabular-nums">
                          {getDiscountPercentOff(topDealRow.deal)}% off
                        </div>
                      )}
                      {topDealRow.deal.regularPricePerPack &&
                        topDealRow.deal.regularPricePerPack >
                          topDealRow.deal.effectivePricePerPack + 0.1 && (
                          <div className="mt-0.5 text-xs text-slate-400 line-through tabular-nums">
                            Reg {formatMoney(topDealRow.deal.regularPricePerPack)}
                          </div>
                        )}
                    </div>
                  </div>

                  <div className="mt-3 text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{topDealRow.deal.couponNote}</span>
                    <span aria-hidden="true">·</span>
                    <span>{topDealRow.deal.validThrough}</span>
                  </div>

                  <div className="mt-4 flex items-center gap-2.5">
                    <a
                      href={buildDirectionsUrl(topDealRow.store)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[46px] px-4 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Navigation className="w-4 h-4" aria-hidden="true" />
                      <span>Navigate</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setSelectedStoreId(topDealRow.store.id)}
                      className="min-h-[46px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold active:scale-[0.98] transition-all whitespace-nowrap"
                    >
                      BOGO Math
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Error Notices */}
              {(storesError || dealsError) && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold">{storesError || dealsError}</p>
                      <button
                        type="button"
                        onClick={handleRefresh}
                        className="mt-2 text-xs font-semibold text-red-700 underline underline-offset-2"
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Deal Type Filter Row (All Deals / BOGO & Free / Multi-Buy / Single Pack) */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-200/75 rounded-xl">
                {PROMO_FILTERS.map((pf) => {
                  const active = promoFilter === pf.id;
                  const count = promoCounts[pf.id];
                  return (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => setPromoFilter(pf.id)}
                      className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap truncate ${
                        active
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      {pf.label}
                      {count > 0 && pf.id !== 'all' ? ` (${count})` : ''}
                    </button>
                  );
                })}
              </div>

              {/* Brand Filter Row (Interactive Buttons) */}
              <div className="-mx-4 px-4 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1.5 w-max py-0.5">
                  {BRAND_FILTERS.map((f) => {
                    const active = brandFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setBrandFilter(f.id)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sort Segmented Bar & Result Summary */}
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-xl">
                  {SORT_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSortMode(m.id)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                        sortMode === m.id
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                  {rankedDeals.length} deals · {nearbyStores.length} stores
                </span>
              </div>

              {/* Deal List Skeletons */}
              {(isLoadingStores || isLoadingDeals) && rankedDeals.length === 0 ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5"
                    >
                      <div className="flex justify-between">
                        <div className="h-4 w-40 bg-slate-200 rounded animate-pulse" />
                        <div className="h-6 w-16 bg-slate-200 rounded animate-pulse" />
                      </div>
                      <div className="h-4 w-56 bg-slate-100 rounded animate-pulse" />
                      <div className="h-3 w-48 bg-slate-100 rounded animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : rankedDeals.length === 0 && !dealsError && !storesError ? (
                <div className="p-6 rounded-2xl bg-white border border-slate-200 text-center">
                  <Tag className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                  <h2 className="mt-3 text-base font-bold text-slate-900">
                    No matching 12-pack deals found
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                    {brandFilter !== 'all' || promoFilter !== 'all'
                      ? 'Try switching back to All Deals and All Brands to see every nearby BOGO, multi-buy, and sale promo.'
                      : `Try expanding your search radius beyond ${radiusMiles} miles or refreshing prices.`}
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    {(brandFilter !== 'all' || promoFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBrandFilter('all');
                          setPromoFilter('all');
                          setSortMode('best_price');
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                      >
                        Reset Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsLocationPickerOpen(true)}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                    >
                      Change Area
                    </button>
                  </div>
                </div>
              ) : rankedDeals.length > 0 ? (
                <div className="space-y-3">
                  {rankedDeals.map((row, idx) => (
                    <DealFeedCard
                      key={`${row.store.id}-${row.deal.id}`}
                      rank={idx + 1}
                      store={row.store}
                      deal={row.deal}
                      isSelected={selectedStoreId === row.store.id}
                      onSelect={() => setSelectedStoreId(row.store.id)}
                    />
                  ))}
                </div>
              ) : null}

              {/* Nearby Stores Without Matched Weekly Circulars */}
              {!isLoadingDeals &&
                storesWithDeals.some((s) => s.deals.length === 0) && (
                  <div className="pt-2">
                    <h3 className="text-xs font-semibold text-slate-500 mb-2">
                      {dealsError ? 'Nearby grocery stores' : 'Other nearby grocery stores'}
                    </h3>
                    <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                      {storesWithDeals
                        .filter((s) => s.deals.length === 0)
                        .slice(0, dealsError ? 12 : 5)
                        .map((store) => (
                          <button
                            key={store.id}
                            type="button"
                            onClick={() => setSelectedStoreId(store.id)}
                            className="w-full min-h-[54px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {store.name}
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                {store.shortAddress}
                              </div>
                            </div>
                            <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                              {formatDistance(store.distanceMiles)}
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

              {/* Grounding Sources & Ad Attribution */}
              {dealMeta && (
                <footer className="pt-3 pb-2 border-t border-slate-200/80 text-xs text-slate-500 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span>{dealMeta.asOfDate}</span>
                    <span>
                      {dealMeta.groundingLimited
                        ? 'Estimated local chain pricing (live search rate-limited)'
                        : 'Prices verified via live web circulars'}
                    </span>
                  </div>
                  {dealMeta.sources.length > 0 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {dealMeta.sources.slice(0, 5).map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-red-600 underline underline-offset-2 max-w-[180px]"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  )}
                </footer>
              )}
            </div>
          )}
        </section>

        {/* Right Panel (Desktop always visible, Mobile visible on Map tab): Live Interactive Google Map */}
        <section
          className={`${
            activeTab === 'map'
              ? 'flex flex-1 h-[calc(100dvh-112px)]'
              : 'hidden lg:flex lg:flex-1 lg:h-full'
          } relative flex-col bg-slate-100`}
        >
          {userCoords ? (
            <>
              <DealsMap
                userCoords={userCoords}
                stores={mapStores}
                selectedStoreId={selectedStoreId}
                bestOverallStoreId={bestOverallStoreId}
                onSelectStore={(store) => setSelectedStoreId(store.id)}
                isLoadingDeals={isLoadingDeals}
              />

              {/* Floating Map Summary Strip on Mobile */}
              {topDealRow && !selectedStore && (
                <div className="lg:hidden absolute left-3 right-3 bottom-4 z-10">
                  <button
                    type="button"
                    onClick={() => setSelectedStoreId(topDealRow.store.id)}
                    className="w-full p-3.5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg text-left flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-red-600">
                        Lowest nearby · {formatDistance(topDealRow.store.distanceMiles)}
                      </div>
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {topDealRow.store.name} — {topDealRow.deal.headline}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-display font-extrabold text-red-600 tabular-nums leading-none">
                        {formatMoney(topDealRow.deal.effectivePricePerPack)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 tabular-nums mt-0.5">
                        {formatPerCan(topDealRow.deal.effectivePricePerPack)}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-center">
              <div className="max-w-xs">
                <MapPin className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-700">
                  Waiting for your location
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Enable GPS or choose a ZIP code to map nearby grocery stores and live 12-pack
                  prices.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Fixed Android Mobile Bottom Tab Bar (60px high, thumb-zone ergonomics) */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-3 h-[60px]">
          <button
            type="button"
            onClick={() => setActiveTab('deals')}
            className={`flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'deals' ? 'text-red-600' : 'text-slate-500'
            }`}
          >
            <List className="w-5 h-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Deals</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'map' ? 'text-red-600' : 'text-slate-500'
            }`}
          >
            <MapIcon className="w-5 h-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Map</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'list' ? 'text-red-600' : 'text-slate-500'
            }`}
          >
            <div className="relative">
              <ShoppingBag className="w-5 h-5" aria-hidden="true" />
              {runListPackCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {runListPackCount}
                </span>
              )}
            </div>
            <span className="text-[11px] font-semibold tracking-tight">Run List</span>
          </button>
        </div>
      </nav>

      {/* Location Switcher Bottom Sheet */}
      <LocationPickerSheet
        open={isLocationPickerOpen}
        onClose={() => setIsLocationPickerOpen(false)}
        currentCoords={userCoords}
        radiusMiles={radiusMiles}
        onRadiusChange={setRadiusMiles}
        onSelectCoords={(coords) => {
          setUserCoords(coords);
          setGpsStatus('granted');
        }}
        onRequestGPS={requestGPS}
        isLocatingGPS={gpsStatus === 'locating'}
      />

      {/* Store Detail & BOGO Cost Calculator Bottom Sheet */}
      <StoreDetailSheet
        store={selectedStore}
        sources={dealMeta?.sources ?? []}
        onClose={() => setSelectedStoreId(null)}
        onAddToRunList={handleAddToRunList}
        savedDealIds={savedDealIds}
      />
    </div>
  );
};
