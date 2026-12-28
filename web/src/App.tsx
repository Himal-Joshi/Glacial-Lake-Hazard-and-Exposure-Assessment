import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  loadGeoJson,
  loadImageryManifest,
  loadIndex,
  loadModelResults,
} from "./data";
import {
  cacheAllForOffline,
  clearOfflineCache,
  formatBytes,
  getOfflineCacheStatus,
  isOfflineCacheSupported,
  type OfflineCacheProgress,
  type OfflineCacheStatus,
  type TileBasemapMode,
} from "./lib/offlineCache";
import type {
  BasemapMode,
  DataIndex,
  ImageryManifest,
  LakeFeatureCollection,
  ModelResults,
} from "./types";
import { TopNav, type RouteKey } from "./components/TopNav";
import { MapPage } from "./pages/MapPage";
import { LakeDetailPage } from "./pages/LakeDetailPage";
import { ComparePage } from "./pages/ComparePage";
import { HowItWorksPage } from "./pages/HowItWorksPage";
import { LimitationsPage } from "./pages/LimitationsPage";

interface ParsedRoute {
  key: RouteKey;
  lakeId?: string;
}

const DEFAULT_LAKE = "GL086925E27898N";

function parseHash(): ParsedRoute {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  if (raw.startsWith("/lake/")) {
    const id = decodeURIComponent(raw.slice(6).split("?")[0] || DEFAULT_LAKE);
    return { key: "lake", lakeId: id };
  }
  if (raw.startsWith("/compare")) return { key: "compare" };
  if (raw.startsWith("/how-it-works")) return { key: "how" };
  if (raw.startsWith("/limitations")) return { key: "limitations" };
  return { key: "map" };
}

const TITLES: Record<RouteKey, string> = {
  map: "Map | Nepal Glacial Lake Atlas",
  lake: "Lake Timeline | Nepal Glacial Lake Atlas",
  compare: "Compare Lakes & Years | Nepal Glacial Lake Atlas",
  how: "How It Works | Nepal Glacial Lake Atlas",
  limitations: "Limitations & Next Steps | Nepal Glacial Lake Atlas",
};

export const App: React.FC = () => {
  const [route, setRoute] = useState<ParsedRoute>(parseHash);
  const [lastLakeId, setLastLakeId] = useState<string>(DEFAULT_LAKE);
  const [offlineMode, setOfflineMode] = useState<boolean>(() => !navigator.onLine);
  const [autoOfflineReason, setAutoOfflineReason] = useState<string | null>(
    () => (!navigator.onLine ? "Browser offline — showing Offline Atlas" : null),
  );
  const [activeBasemap, setActiveBasemap] = useState<BasemapMode>(() =>
    navigator.onLine ? "satellite" : "offline",
  );

  const [index, setIndex] = useState<DataIndex | null>(null);
  const [geoJson, setGeoJson] = useState<LakeFeatureCollection | null>(null);
  const [imagery, setImagery] = useState<ImageryManifest | null>(null);
  const [modelResults, setModelResults] = useState<ModelResults | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [cacheStatus, setCacheStatus] = useState<OfflineCacheStatus | null>(null);
  const [cacheProgress, setCacheProgress] = useState<OfflineCacheProgress | null>(null);
  const [isCaching, setIsCaching] = useState<boolean>(false);
  const cacheAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setRoute(next);
      if (next.lakeId) setLastLakeId(next.lakeId);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.title =
      route.key === "lake" && route.lakeId
        ? `${route.lakeId} Timeline | Nepal Glacial Lake Atlas`
        : TITLES[route.key];
  }, [route]);

  useEffect(() => {
    const onOffline = () => {
      setOfflineMode(true);
      setAutoOfflineReason("Network disconnected — switched to Offline Atlas");
    };
    const onOnline = () => {
      setAutoOfflineReason(null);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([loadIndex(), loadGeoJson(), loadImageryManifest(), loadModelResults()])
      .then(([idx, gj, im, mr]) => {
        if (!active) return;
        setIndex(idx);
        setGeoJson(gj);
        setImagery(im);
        setModelResults(mr);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshCacheStatus = useCallback(async () => {
    if (!index || !imagery) return;
    const st = await getOfflineCacheStatus(index, imagery);
    setCacheStatus(st);
  }, [index, imagery]);

  useEffect(() => {
    refreshCacheStatus();
  }, [refreshCacheStatus]);

  useEffect(() => {
    return () => {
      cacheAbortRef.current?.abort();
    };
  }, []);

  const startOfflineCache = useCallback(async () => {
    if (!index || !imagery || isCaching || !isOfflineCacheSupported()) {
      setOfflineMode(true);
      return;
    }
    const tileMode: TileBasemapMode = activeBasemap === "offline" ? "satellite" : activeBasemap;
    const controller = new AbortController();
    cacheAbortRef.current = controller;
    setIsCaching(true);
    setAutoOfflineReason(null);
    try {
      const result = await cacheAllForOffline(
        index,
        imagery,
        tileMode,
        (prog) => setCacheProgress(prog),
        controller.signal,
      );
      if (controller.signal.aborted) {
        setCacheProgress(null);
        return;
      }
      await refreshCacheStatus();
      setOfflineMode(true);
      setActiveBasemap(tileMode);
      setAutoOfflineReason(
        result.failed > 0
          ? `Offline cache ready (${result.failed} skipped) — using cached ${tileMode} maps`
          : `All resources cached in browser (${formatBytes(result.bytes)}) — Offline Atlas active`,
      );
      window.setTimeout(() => {
        setCacheProgress((curr) => (curr?.phase === "done" ? null : curr));
      }, 4500);
    } catch (err) {
      setCacheProgress({
        phase: "error",
        label: err instanceof Error ? err.message : "Failed to cache resources",
        done: 0,
        total: 0,
        bytes: 0,
        failed: 1,
      });
      setOfflineMode(true);
    } finally {
      setIsCaching(false);
      cacheAbortRef.current = null;
    }
  }, [index, imagery, isCaching, activeBasemap, refreshCacheStatus]);

  const handleToggleOffline = () => {
    if (isCaching) return;
    if (offlineMode) {
      setOfflineMode(false);
      setAutoOfflineReason(null);
      return;
    }
    // When clicking Offline Maps while online, cache every resource first so offline mode actually works.
    if (navigator.onLine && index && imagery && isOfflineCacheSupported() && !cacheStatus?.ready) {
      void startOfflineCache();
      return;
    }
    setOfflineMode(true);
    setAutoOfflineReason(
      cacheStatus?.ready
        ? "Offline Atlas active — serving all data, imagery & tiles from browser cache"
        : null,
    );
  };

  const handleCancelCaching = () => {
    cacheAbortRef.current?.abort();
    setIsCaching(false);
    setCacheProgress(null);
  };

  const handleClearCache = async () => {
    if (!window.confirm("Clear all cached offline datasets, imagery, and map tiles from this browser?")) {
      return;
    }
    await clearOfflineCache();
    await refreshCacheStatus();
    setCacheProgress(null);
    setAutoOfflineReason("Browser offline cache cleared");
    window.setTimeout(() => setAutoOfflineReason(null), 3000);
  };

  const handleTileFallback = () => {
    setOfflineMode(true);
    setAutoOfflineReason("Basemap tiles unreachable — switched to Offline Atlas");
  };

  const pct =
    cacheProgress && cacheProgress.total > 0
      ? Math.min(100, Math.round((cacheProgress.done / cacheProgress.total) * 100))
      : 0;

  const progressBanner = cacheProgress && (
    <div
      className={`cache-progress-banner ${cacheProgress.phase === "error" ? "is-error" : ""} ${cacheProgress.phase === "done" ? "is-done" : ""}`}
      role="status"
      aria-live="polite"
    >
      <div className="cache-progress-row">
        <span className="cache-progress-label">{cacheProgress.label}</span>
        <span className="mono tabular cache-progress-stats">
          {cacheProgress.total > 0 ? `${cacheProgress.done}/${cacheProgress.total} (${pct}%)` : ""}
          {cacheProgress.bytes > 0 ? ` · ${formatBytes(cacheProgress.bytes)}` : ""}
        </span>
        {isCaching ? (
          <button type="button" className="chip-btn" onClick={handleCancelCaching}>
            Cancel
          </button>
        ) : (
          <button type="button" className="chip-btn" onClick={() => setCacheProgress(null)}>
            Dismiss
          </button>
        )}
      </div>
      {cacheProgress.total > 0 && (
        <div className="cache-progress-track" aria-hidden="true">
          <div className="cache-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );

  if (error) {
    return (
      <div className="app-shell">
        <TopNav
          route={route.key}
          lastLakeId={lastLakeId}
          offlineMode={offlineMode}
          cacheStatus={cacheStatus}
          isCaching={isCaching}
          onToggleOffline={handleToggleOffline}
          onClearCache={handleClearCache}
        />
        <main id="main-content" className="page-container">
          <div className="callout callout-warn" role="alert">
            <strong>Failed to load atlas data:</strong> {error}. Run{" "}
            <code className="mono">python web/scripts/build_data.py --verify</code> to regenerate{" "}
            <code className="mono">web/public/data/</code>.
          </div>
        </main>
      </div>
    );
  }

  if (!index || !geoJson || !imagery || !modelResults) {
    return (
      <div className="app-shell">
        <TopNav
          route={route.key}
          lastLakeId={lastLakeId}
          offlineMode={offlineMode}
          cacheStatus={cacheStatus}
          isCaching={isCaching}
          onToggleOffline={handleToggleOffline}
          onClearCache={handleClearCache}
        />
        <main id="main-content" className="page-container">
          <p className="page-subtitle">Loading glacial lake atlas data (494 lakes)…</p>
        </main>
      </div>
    );
  }

  const activeLakeId =
    route.lakeId && index.lakes.some((l) => l.glId === route.lakeId)
      ? route.lakeId
      : lastLakeId;

  return (
    <div className="app-shell">
      <TopNav
        route={route.key}
        lastLakeId={activeLakeId}
        offlineMode={offlineMode}
        cacheStatus={cacheStatus}
        isCaching={isCaching}
        onToggleOffline={handleToggleOffline}
        onClearCache={handleClearCache}
      />
      {progressBanner}
      <main id="main-content" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {route.key === "map" && (
          <MapPage
            index={index}
            geoJson={geoJson}
            imagery={imagery}
            offlineMode={offlineMode}
            autoOfflineReason={autoOfflineReason}
            basemap={activeBasemap}
            cachedTileModes={cacheStatus?.cachedTileModes ?? null}
            onBasemapChange={setActiveBasemap}
            onTileFallback={handleTileFallback}
            onSelectLakeForNav={(id) => setLastLakeId(id)}
          />
        )}
        {route.key === "lake" && (
          <LakeDetailPage
            glId={activeLakeId}
            index={index}
            geoJson={geoJson}
            imagery={imagery}
            onPickLake={(id) => {
              setLastLakeId(id);
              window.location.hash = `#/lake/${encodeURIComponent(id)}`;
            }}
          />
        )}
        {route.key === "compare" && (
          <ComparePage index={index} geoJson={geoJson} imagery={imagery} />
        )}
        {route.key === "how" && (
          <HowItWorksPage index={index} modelResults={modelResults} />
        )}
        {route.key === "limitations" && (
          <LimitationsPage index={index} modelResults={modelResults} />
        )}
      </main>
    </div>
  );
};
