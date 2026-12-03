import React from 'react';
import { ChevronRight, Navigation } from 'lucide-react';
import type { SodaDeal, StoreWithDeals } from '../types';
import {
  buildDirectionsUrl,
  formatDealBreakdown,
  formatDistance,
  formatMoney,
  formatPerCan,
  getDiscountPercentOff,
} from '../utils/dealsMath';

interface DealFeedCardProps {
  rank: number;
  store: StoreWithDeals;
  deal: SodaDeal;
  isSelected: boolean;
  onSelect: () => void;
}

export const DealFeedCard: React.FC<DealFeedCardProps> = ({
  rank,
  store,
  deal,
  isSelected,
  onSelect,
}) => {
  const percentOff = getDiscountPercentOff(deal);
  const breakdown = formatDealBreakdown(deal);
  const directionsUrl = buildDirectionsUrl(store);

  return (
    <article
      className={`rounded-2xl bg-white border transition-colors overflow-hidden ${
        isSelected
          ? 'border-slate-900 ring-1 ring-slate-900/10'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="w-full text-left p-3.5 sm:p-4 block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 rounded-2xl"
      >
        {/* Top Row: Store + Distance | Price */}
        <div className="flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 min-w-0">
              <span className="font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                {String(rank).padStart(2, '0')}
              </span>
              <span className="font-semibold text-slate-900 truncate">{store.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {formatDistance(store.distanceMiles)}
              </span>
              {store.isOpenNow !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`whitespace-nowrap ${
                      store.isOpenNow ? 'text-emerald-700 font-medium' : 'text-red-600'
                    }`}
                  >
                    {store.isOpenNow ? 'Open' : 'Closed'}
                  </span>
                </>
              )}
            </div>

            <h3 className="mt-1.5 text-base font-bold text-slate-900 leading-snug">
              {deal.headline}
            </h3>

            {breakdown && (
              <p className="mt-0.5 text-xs font-medium text-slate-700">
                {breakdown}
              </p>
            )}

            <p className="mt-0.5 text-xs text-slate-500 truncate">
              {deal.eligibleBrands.join(', ')}
            </p>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xl font-display font-extrabold text-red-600 tabular-nums leading-none">
              {formatMoney(deal.effectivePricePerPack)}
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
              {formatPerCan(deal.effectivePricePerPack)}
            </div>
            {percentOff >= 10 && (
              <div className="mt-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                {percentOff}% off
              </div>
            )}
          </div>
        </div>

        {/* Clean Unboxed Metadata Row */}
        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <span className="truncate">{deal.couponNote}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{deal.validThrough}</span>
          </div>

          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        </div>
      </button>

      {/* Quick Action Strip for one-handed thumb directions */}
      <div className="px-4 pb-3 -mt-1 flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-400 truncate">{store.shortAddress}</span>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Directions</span>
        </a>
      </div>
    </article>
  );
};
