import React, { useEffect, useState } from "react";
import {
  loadGeoJson,
  loadImageryManifest,
  loadIndex,
  loadModelResults,
} from "./data";
import type {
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

  const [index, setIndex] = useState<DataIndex | null>(null);
  const [geoJson, setGeoJson] = useState<LakeFeatureCollection | null>(null);
  const [imagery, setImagery] = useState<ImageryManifest | null>(null);
  const [modelResults, setModelResults] = useState<ModelResults | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    document.title = route.key === "lake" && route.lakeId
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

  const handleToggleOffline = () => {
    setOfflineMode((prev) => !prev);
    setAutoOfflineReason(null);
  };

  const handleTileFallback = () => {
    setOfflineMode(true);
    setAutoOfflineReason("Basemap tiles unreachable — switched to Offline Atlas");
  };

  if (error) {
    return (
      <div className="app-shell">
        <TopNav
          route={route.key}
          lastLakeId={lastLakeId}
          offlineMode={offlineMode}
          onToggleOffline={handleToggleOffline}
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
          onToggleOffline={handleToggleOffline}
        />
        <main id="main-content" className="page-container">
          <p className="page-subtitle">Loading glacial lake atlas data (494 lakes)…</p>
        </main>
      </div>
    );
  }

  const activeLakeId = route.lakeId && index.lakes.some((l) => l.glId === route.lakeId)
    ? route.lakeId
    : lastLakeId;

  return (
    <div className="app-shell">
      <TopNav
        route={route.key}
        lastLakeId={activeLakeId}
        offlineMode={offlineMode}
        onToggleOffline={handleToggleOffline}
      />
      <main id="main-content" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {route.key === "map" && (
          <MapPage
            index={index}
            geoJson={geoJson}
            imagery={imagery}
            offlineMode={offlineMode}
            autoOfflineReason={autoOfflineReason}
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
