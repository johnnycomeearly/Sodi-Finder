import React from 'react';
import { Minus, Navigation, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import type { RunListItem } from '../types';
import {
  calculatePackCheckout,
  formatDistance,
  formatMoney,
} from '../utils/dealsMath';

interface RunListViewProps {
  items: RunListItem[];
  onUpdateQty: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onBrowseDeals: () => void;
}

export const RunListView: React.FC<RunListViewProps> = ({
  items,
  onUpdateQty,
  onRemove,
  onClearAll,
  onBrowseDeals,
}) => {
  const totals = items.reduce(
    (acc, item) => {
      const calc = calculatePackCheckout(item.deal, item.quantity);
      acc.packs += item.quantity;
      acc.cans += item.quantity * 12;
      acc.totalCost += calc.totalCost;
      acc.totalSavings += calc.savings ?? 0;
      return acc;
    },
    { packs: 0, cans: 0, totalCost: 0, totalSavings: 0 }
  );

  if (items.length === 0) {
    return (
      <div className="px-4 py-12 text-center">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <ShoppingBag className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900">Your Sodi run list is empty</h2>
        <p className="mt-1.5 text-sm text-slate-500 max-w-xs mx-auto leading-relaxed">
          Tap any nearby grocery deal to compare BOGO checkout math and save packs for your trip.
        </p>
        <button
          type="button"
          onClick={onBrowseDeals}
          className="mt-5 min-h-[46px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 active:scale-[0.98] transition-all"
        >
          Browse Nearby Deals
        </button>
      </div>
    );
  }

  return (
    <div className="px-4 py-4 space-y-4">
      {/* Trip Summary Card */}
      <div className="p-4 rounded-2xl bg-slate-900 text-white">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-300">
            Trip Total · {totals.packs} packs ({totals.cans} cans)
          </span>
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs font-medium text-slate-300 hover:text-white underline underline-offset-2"
          >
            Clear list
          </button>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-4">
          <div className="text-3xl font-display font-extrabold tabular-nums">
            {formatMoney(totals.totalCost)}
          </div>
          {totals.totalSavings > 0 && (
            <div className="text-xs font-semibold text-emerald-400 tabular-nums">
              Save {formatMoney(totals.totalSavings)}
            </div>
          )}
        </div>
      </div>

      {/* Saved Items */}
      <div className="space-y-3">
        {items.map((item) => {
          const calc = calculatePackCheckout(item.deal, item.quantity);
          return (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-white border border-slate-200"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {item.storeName}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {formatDistance(item.distanceMiles)} · {item.deal.headline}
                  </div>
                  <div className="mt-1 text-xs text-slate-600 truncate">
                    {item.deal.eligibleBrands.join(', ')}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-display font-bold text-slate-900 tabular-nums">
                    {formatMoney(calc.totalCost)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {formatMoney(calc.effectivePerPack)}/pk
                  </div>
                </div>
              </div>

              {!calc.meetsMinimum && item.deal.minQtyRequired > 1 && (
                <p className="mt-2 text-xs text-amber-800">
                  Add {item.deal.minQtyRequired - item.quantity} more pack
                  {item.deal.minQtyRequired - item.quantity > 1 ? 's' : ''} to unlock{' '}
                  {item.deal.headline}.
                </p>
              )}

              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateQty(item.id, -1)}
                    aria-label="Decrease quantity"
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 flex items-center justify-center"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-7 text-center font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateQty(item.id, 1)}
                    aria-label="Increase quantity"
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <a
                    href={item.googleMapsURI}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Go</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove ${item.storeName} deal`}
                    className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
