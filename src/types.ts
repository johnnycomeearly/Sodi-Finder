export type BrandGroup =
  | 'Coca-Cola'
  | 'Pepsi'
  | 'Dr Pepper / 7UP'
  | 'Store Brand'
  | 'Mixed / Assorted';

export type BrandFilter =
  | 'all'
  | 'Coca-Cola'
  | 'Pepsi'
  | 'Dr Pepper / 7UP'
  | 'Zero Sugar'
  | 'Store Brand';

export type PromoFilter = 'all' | 'bogo' | 'multi_buy' | 'single_pack';

export type SortMode = 'best_price' | 'nearest' | 'biggest_savings';

export interface UserCoords {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'search';
}

export interface NearbyStore {
  id: string;
  name: string;
  address: string;
  shortAddress: string;
  lat: number;
  lng: number;
  distanceMiles: number;
  isOpenNow: boolean | null;
  rating: number | null;
  googleMapsURI: string;
}

export interface SodaDeal {
  id: string;
  chainMatch: string;
  brandGroup: BrandGroup;
  eligibleBrands: string[];
  headline: string;
  promoType: 'bogo' | 'multi_buy' | 'single_sale' | 'everyday_low';
  effectivePricePerPack: number;
  regularPricePerPack: number | null;
  minQtyRequired: number;
  buyQty?: number;
  freeQty?: number;
  discountPercent?: number; // 100 for Free (B1G1 Free, B2G2 Free), 50 for 50% Off (B1G1 50% Off)
  bundleTotal?: number;
  mixAndMatch?: boolean;
  requiresLoyaltyCard: boolean;
  requiresDigitalCoupon: boolean;
  couponNote: string;
  validThrough: string;
  isZeroSugarIncluded: boolean;
  priceConfidence: 'weekly_ad' | 'retailer_listing' | 'estimated_local';
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface StoreWithDeals extends NearbyStore {
  deals: SodaDeal[];
  bestDeal: SodaDeal | null;
}

export interface DealsApiResponse {
  asOfDate: string;
  regionSummary: string;
  deals: Omit<SodaDeal, 'id'>[];
  sources: GroundingSource[];
  fetchedAt: string;
  cached?: boolean;
  groundingLimited?: boolean;
  sodaQuery?: string;
}

export interface RunListItem {
  id: string;
  storeId: string;
  storeName: string;
  storeAddress: string;
  googleMapsURI: string;
  distanceMiles: number;
  deal: SodaDeal;
  quantity: number;
  addedAt: string;
}
