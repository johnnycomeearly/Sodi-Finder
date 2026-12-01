import React, { useEffect, useMemo } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import { LocateFixed } from 'lucide-react';
import type { StoreWithDeals, UserCoords } from '../types';
import { formatMoney } from '../utils/dealsMath';

interface DealsMapProps {
  userCoords: UserCoords;
  stores: StoreWithDeals[];
  selectedStoreId: string | null;
  bestOverallStoreId: string | null;
  onSelectStore: (store: StoreWithDeals) => void;
  isLoadingDeals: boolean;
}

const MapCameraController: React.FC<{
  userCoords: UserCoords;
  stores: StoreWithDeals[];
  selectedStoreId: string | null;
}> = ({ userCoords, stores, selectedStoreId }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    if (stores.length === 0) {
      map.panTo({ lat: userCoords.lat, lng: userCoords.lng });
      map.setZoom(13);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: userCoords.lat, lng: userCoords.lng });
    stores.slice(0, 10).forEach((s) => {
      bounds.extend({ lat: s.lat, lng: s.lng });
    });
    map.fitBounds(bounds, { top: 48, right: 36, bottom: 80, left: 36 });
  }, [map, userCoords.lat, userCoords.lng, stores.length]);

  useEffect(() => {
    if (!map || !selectedStoreId) return;
    const target = stores.find((s) => s.id === selectedStoreId);
    if (target) {
      map.panTo({ lat: target.lat, lng: target.lng });
    }
  }, [map, selectedStoreId, stores]);

  return null;
};

const RecenterButton: React.FC<{ userCoords: UserCoords }> = ({ userCoords }) => {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={() => {
        if (!map) return;
        map.panTo({ lat: userCoords.lat, lng: userCoords.lng });
        map.setZoom(13);
      }}
      aria-label="Center map on your location"
      className="absolute right-3 top-3 z-10 min-h-[44px] min-w-[44px] rounded-xl bg-white/95 backdrop-blur-xs border border-slate-200 shadow-sm text-slate-700 hover:text-slate-950 hover:bg-white flex items-center justify-center active:scale-95 transition-all"
    >
      <LocateFixed className="w-5 h-5" />
    </button>
  );
};

export const DealsMap: React.FC<DealsMapProps> = ({
  userCoords,
  stores,
  selectedStoreId,
  bestOverallStoreId,
  onSelectStore,
  isLoadingDeals,
}) => {
  const defaultCenter = useMemo(
    () => ({ lat: userCoords.lat, lng: userCoords.lng }),
    [userCoords.lat, userCoords.lng]
  );

  return (
    <div className="relative w-full h-full min-h-[380px] bg-slate-100">
      <GoogleMap
        defaultCenter={defaultCenter}
        defaultZoom={13}
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        clickableIcons={false}
        className="w-full h-full"
      >
        <MapCameraController
          userCoords={userCoords}
          stores={stores}
          selectedStoreId={selectedStoreId}
        />

        {/* User current location marker */}
        <AdvancedMarker
          position={{ lat: userCoords.lat, lng: userCoords.lng }}
          title="Your location"
          zIndex={100}
        >
          <div className="relative flex items-center justify-center">
            <div className="w-8 h-8 rounded-full bg-blue-500/20" />
            <div className="absolute w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white shadow-sm" />
          </div>
        </AdvancedMarker>

        {/* Nearby grocery store price markers */}
        {stores.map((store) => {
          const isSelected = store.id === selectedStoreId;
          const isBest = store.id === bestOverallStoreId;
          const bestPrice = store.bestDeal?.effectivePricePerPack ?? null;

          return (
            <AdvancedMarker
              key={store.id}
              position={{ lat: store.lat, lng: store.lng }}
              title={store.name}
              zIndex={isSelected ? 90 : isBest ? 70 : bestPrice ? 40 : 10}
              onClick={() => onSelectStore(store)}
            >
              <button
                type="button"
                className={`group relative flex flex-col items-center focus:outline-none transition-transform duration-150 ${
                  isSelected ? 'scale-110' : 'hover:scale-105'
                }`}
              >
                <div
                  className={`px-2.5 py-1.5 rounded-xl font-mono text-xs font-semibold tabular-nums shadow-md border flex items-center gap-1 whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : isBest
                        ? 'bg-red-600 text-white border-red-700'
                        : bestPrice !== null
                          ? 'bg-white text-slate-900 border-slate-300'
                          : 'bg-slate-100 text-slate-600 border-slate-300'
                  }`}
                >
                  {bestPrice !== null ? (
                    <>
                      <span>{formatMoney(bestPrice)}</span>
                    </>
                  ) : isLoadingDeals ? (
                    <span>…</span>
                  ) : (
                    <span className="font-sans text-[11px] font-medium max-w-[84px] truncate">
                      {store.name}
                    </span>
                  )}
                </div>
                <div
                  className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
                    isSelected
                      ? 'bg-slate-900 border-slate-900'
                      : isBest
                        ? 'bg-red-600 border-red-700'
                        : bestPrice !== null
                          ? 'bg-white border-slate-300'
                          : 'bg-slate-100 border-slate-300'
                  }`}
                />
              </button>
            </AdvancedMarker>
          );
        })}

        <RecenterButton userCoords={userCoords} />
      </GoogleMap>
    </div>
  );
};
