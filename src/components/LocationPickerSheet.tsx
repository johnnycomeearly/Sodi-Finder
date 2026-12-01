import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, MapPin, Search, X } from 'lucide-react';
import type { UserCoords } from '../types';
import { checkAndNotifyGmpQuotaError } from '../utils/dealsMath';

interface LocationPickerSheetProps {
  open: boolean;
  onClose: () => void;
  currentCoords: UserCoords | null;
  radiusMiles: number;
  onRadiusChange: (miles: number) => void;
  onSelectCoords: (coords: UserCoords) => void;
  onRequestGPS: () => void;
  isLocatingGPS: boolean;
}

const RADIUS_OPTIONS = [3, 5, 10];

export const LocationPickerSheet: React.FC<LocationPickerSheetProps> = ({
  open,
  onClose,
  currentCoords,
  radiusMiles,
  onRadiusChange,
  onSelectCoords,
  onRequestGPS,
  isLocatingGPS,
}) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    } else {
      setQuery('');
      setSuggestions([]);
      setSearchError(null);
      sessionTokenRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open || !placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setIsSearching(true);
        setSearchError(null);
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedPrimaryTypes: ['locality', 'postal_code', 'sublocality', 'street_address', 'neighborhood'],
          region: 'us',
        });
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          checkAndNotifyGmpQuotaError(err);
          setSearchError('Could not load location suggestions. Try again.');
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, placesLib, query]);

  const handlePickSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;
    try {
      setIsSearching(true);
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ['location', 'displayName', 'formattedAddress'],
      });
      sessionTokenRef.current = null;

      if (place.location) {
        const lat = typeof place.location.lat === 'function' ? place.location.lat() : Number(place.location.lat);
        const lng = typeof place.location.lng === 'function' ? place.location.lng() : Number(place.location.lng);
        const label =
          place.displayName ||
          prediction.mainText?.text ||
          place.formattedAddress ||
          'Selected area';
        onSelectCoords({
          lat,
          lng,
          label,
          source: 'search',
        });
        onClose();
      }
    } catch (err) {
      checkAndNotifyGmpQuotaError(err);
      setSearchError('Unable to select that location. Please try another.');
    } finally {
      setIsSearching(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-picker-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 pb-8 sm:pb-6 shadow-xl border border-slate-200 max-h-[85dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden shrink-0" />
        <div className="flex items-center justify-between gap-4 mb-4 shrink-0">
          <div>
            <h2 id="location-picker-title" className="text-lg font-bold text-slate-900">
              Shopping Location
            </h2>
            <p className="text-xs text-slate-500">
              {currentCoords ? `Currently near ${currentCoords.label}` : 'Set your area to find nearby stores'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location picker"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onRequestGPS();
            onClose();
          }}
          disabled={isLocatingGPS}
          className="w-full min-h-[48px] px-4 py-3 mb-4 rounded-xl bg-red-600 text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-red-700 active:scale-[0.98] transition-all disabled:opacity-60 shrink-0"
        >
          <Crosshair className="w-4 h-4" aria-hidden="true" />
          <span>{isLocatingGPS ? 'Finding GPS...' : 'Use My Current GPS Location'}</span>
        </button>

        <div className="mb-4 shrink-0">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-slate-600">Search radius</span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">Within {radiusMiles} miles</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
            {RADIUS_OPTIONS.map((miles) => (
              <button
                key={miles}
                type="button"
                onClick={() => onRadiusChange(miles)}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  radiusMiles === miles
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {miles} miles
              </button>
            ))}
          </div>
        </div>

        <div className="relative shrink-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Or enter a ZIP code, city, or street..."
            className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-red-500 focus:bg-white transition-colors"
          />
        </div>

        <div className="mt-3 overflow-y-auto flex-1 min-h-[120px]">
          {searchError && <p className="text-xs text-red-600 py-2 px-1">{searchError}</p>}

          {isSearching && (
            <p className="text-xs text-slate-500 py-3 px-1">Searching places...</p>
          )}

          {!isSearching && suggestions.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {suggestions.map((suggestion, index) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                return (
                  <li key={pred.placeId ?? index}>
                    <button
                      type="button"
                      onClick={() => handlePickSuggestion(suggestion)}
                      className="w-full min-h-[52px] py-2.5 px-2 text-left flex items-center gap-3 hover:bg-slate-50 rounded-xl transition-colors"
                    >
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {pred.mainText?.text ?? pred.text?.text}
                        </div>
                        {pred.secondaryText?.text && (
                          <div className="text-xs text-slate-500 truncate">
                            {pred.secondaryText.text}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!isSearching && query.trim().length >= 2 && suggestions.length === 0 && !searchError && (
            <p className="text-xs text-slate-500 py-4 text-center">
              No matching locations found. Try a ZIP code or city name.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
