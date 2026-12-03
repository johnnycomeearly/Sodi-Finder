import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Minus,
  Navigation,
  Plus,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { GroundingSource, SodaDeal, StoreWithDeals } from '../types';
import {
  buildDirectionsUrl,
  calculatePackCheckout,
  formatDealBreakdown,
  formatDistance,
  formatMoney,
  formatPerCan,
  getDiscountPercentOff,
  getPresetQuantities,
} from '../utils/dealsMath';

interface StoreDetailSheetProps {
  store: StoreWithDeals | null;
  sources: GroundingSource[];
  onClose: () => void;
  onAddToRunList: (store: StoreWithDeals, deal: SodaDeal, quantity: number) => void;
  savedDealIds: Record<string, boolean>;
}

export const StoreDetailSheet: React.FC<StoreDetailSheetProps> = ({
  store,
  sources,
  onClose,
  onAddToRunList,
  savedDealIds,
}) => {
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [packQty, setPackQty] = useState<number>(1);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  useEffect(() => {
    if (!store) return;
    const firstDeal = store.deals[0] ?? null;
    setSelectedDealId(firstDeal?.id ?? null);
    setPackQty(firstDeal?.minQtyRequired ?? 1);
    setJustAddedId(null);
  }, [store]);

  if (!store) return null;

  const activeDeal = store.deals.find((d) => d.id === selectedDealId) ?? store.deals[0] ?? null;
  const calc = activeDeal ? calculatePackCheckout(activeDeal, packQty) : null;
  const presets = activeDeal ? getPresetQuantities(activeDeal) : [];
  const directionsUrl = buildDirectionsUrl(store);

  const handleSelectDeal = (deal: SodaDeal) => {
    setSelectedDealId(deal.id);
    setPackQty(deal.minQtyRequired);
  };

  const handleAdd = (deal: SodaDeal) => {
    onAddToRunList(store, deal, packQty);
    setJustAddedId(deal.id);
    setTimeout(() => setJustAddedId(null), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center lg:justify-end bg-slate-950/45 backdrop-blur-xs lg:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full lg:w-[460px] max-h-[88dvh] rounded-t-3xl lg:rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="pt-3 pb-1 flex justify-center lg:hidden shrink-0">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full" />
        </div>

        {/* Store Header */}
        <div className="px-5 pt-2 pb-4 border-b border-slate-100 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="store-sheet-title"
                className="text-xl font-bold text-slate-900 tracking-tight truncate"
              >
                {store.name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatDistance(store.distanceMiles)}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    store.isOpenNow === true
                      ? 'text-emerald-700 font-medium'
                      : store.isOpenNow === false
                        ? 'text-red-600 font-medium'
                        : 'text-slate-500'
                  }
                >
                  {store.isOpenNow === true
                    ? 'Open now'
                    : store.isOpenNow === false
                      ? 'Closed'
                      : 'Hours unavailable'}
                </span>
                {store.rating !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{store.rating.toFixed(1)} rating</span>
                  </>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 truncate">{store.address}</p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close store details"
              className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4 space-y-5">
          {store.deals.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-slate-900">
                No verified 12-pack soda promo matched this week
              </p>
              <p className="mt-1.5 text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                This store didn&apos;t publish an indexed 12-pack circular deal online right now.
                Check in-store signage or try another nearby chain.
              </p>
            </div>
          ) : (
            <>
              {/* Deal Selector List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-500">
                    12-Pack Soda Deals ({store.deals.length})
                  </h3>
                  <span className="text-xs text-slate-400">12 oz cans</span>
                </div>

                {store.deals.map((deal) => {
                  const isSelected = activeDeal?.id === deal.id;
                  const pctOff = getDiscountPercentOff(deal);
                  const breakdown = formatDealBreakdown(deal);

                  return (
                    <button
                      key={deal.id}
                      type="button"
                      onClick={() => handleSelectDeal(deal)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all ${
                        isSelected
                          ? 'bg-red-50/60 border-red-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">
                            {deal.headline}
                          </div>
                          {breakdown && (
                            <div className="mt-0.5 text-xs font-medium text-slate-700">
                              {breakdown}
                            </div>
                          )}
                          <div className="mt-0.5 text-xs text-slate-500 truncate">
                            {deal.eligibleBrands.join(', ')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-display font-extrabold text-red-600 tabular-nums leading-none">
                            {formatMoney(deal.effectivePricePerPack)}
                          </div>
                          <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                            {formatPerCan(deal.effectivePricePerPack)}
                          </div>
                          {pctOff >= 10 && (
                            <div className="mt-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                              {pctOff}% off
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span>{deal.couponNote}</span>
                        <span aria-hidden="true">·</span>
                        <span>{deal.validThrough}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Interactive BOGO & Multi-Buy Checkout Calculator */}
              {activeDeal && calc && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        BOGO &amp; Checkout Calculator
                      </div>
                      <div className="text-[11px] text-slate-500">{calc.breakdownText}</div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPackQty((q) => Math.max(1, q - 1))}
                        aria-label="Decrease 12-pack quantity"
                        className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center active:scale-95 transition-all"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-7 text-center font-mono text-base font-bold text-slate-900 tabular-nums">
                        {packQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPackQty((q) => Math.min(12, q + 1))}
                        aria-label="Increase 12-pack quantity"
                        className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center active:scale-95 transition-all"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Quick-Tap Bundle Presets (e.g. 1 pk, 2 pks BOGO, 4 pks 2× BOGO) */}
                  {presets.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {presets.map((preset) => {
                        const isActive = packQty === preset.qty;
                        return (
                          <button
                            key={preset.qty}
                            type="button"
                            onClick={() => setPackQty(preset.qty)}
                            className={`flex-1 min-w-[72px] min-h-[38px] px-2 py-1 rounded-xl text-xs font-semibold transition-all whitespace-nowrap truncate ${
                              isActive
                                ? 'bg-slate-900 text-white'
                                : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            {preset.qty} {preset.qty === 1 ? 'pk' : 'pks'}
                            {preset.tag ? ` · ${preset.tag}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {!calc.meetsMinimum && activeDeal.minQtyRequired > 1 && (
                    <p className="mt-2.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      Grab {activeDeal.minQtyRequired} packs to unlock{' '}
                      <span className="font-semibold">{activeDeal.headline}</span> (
                      {formatMoney(activeDeal.effectivePricePerPack)}/pk).
                    </p>
                  )}

                  <div className="mt-3.5 pt-3.5 border-t border-slate-200 grid grid-cols-3 gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">Est. Total</div>
                      <div className="text-lg font-display font-bold text-slate-900 tabular-nums">
                        {formatMoney(calc.totalCost)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Per 12-Pack</div>
                      <div className="text-lg font-display font-bold text-slate-900 tabular-nums">
                        {formatMoney(calc.effectivePerPack)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {calc.savings ? 'Est. Savings' : 'Per Can'}
                      </div>
                      <div
                        className={`text-lg font-display font-bold tabular-nums ${
                          calc.savings ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {calc.savings ? formatMoney(calc.savings) : `$${calc.perCan.toFixed(2)}`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Grounding Sources */}
              {sources.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    Weekly ad &amp; pricing sources
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                    {sources.slice(0, 4).map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-red-600 underline underline-offset-2 truncate max-w-[200px]"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Action Footer */}
        <div className="p-4 pb-6 lg:pb-4 border-t border-slate-100 bg-white flex items-center gap-2.5 shrink-0">
          {activeDeal && (
            <button
              type="button"
              onClick={() => handleAdd(activeDeal)}
              className={`flex-1 min-h-[48px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all whitespace-nowrap ${
                justAddedId === activeDeal.id || savedDealIds[activeDeal.id]
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {justAddedId === activeDeal.id ? (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Added ({packQty} pk)</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>Add {packQty} to Run List</span>
                </>
              )}
            </button>
          )}

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${
              activeDeal ? 'px-4' : 'flex-1 px-4'
            } min-h-[48px] rounded-xl text-sm font-semibold bg-red-600 text-white hover:bg-red-700 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap`}
          >
            <Navigation className="w-4 h-4" aria-hidden="true" />
            <span>Directions</span>
          </a>
        </div>
      </div>
    </div>
  );
};
