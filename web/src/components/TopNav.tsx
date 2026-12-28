import React from "react";
import type { OfflineCacheStatus } from "../lib/offlineCache";
import { formatBytes } from "../lib/offlineCache";

export type RouteKey = "map" | "lake" | "compare" | "how" | "limitations";

interface TopNavProps {
  route: RouteKey;
  lastLakeId: string;
  offlineMode: boolean;
  cacheStatus: OfflineCacheStatus | null;
  isCaching: boolean;
  onToggleOffline: () => void;
  onClearCache: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  route,
  lastLakeId,
  offlineMode,
  cacheStatus,
  isCaching,
  onToggleOffline,
  onClearCache,
}) => {
  const items: { key: RouteKey; label: string; href: string }[] = [
    { key: "map", label: "Map", href: "#/" },
    { key: "lake", label: "Lake Timeline", href: `#/lake/${encodeURIComponent(lastLakeId)}` },
    { key: "compare", label: "Compare", href: "#/compare" },
    { key: "how", label: "How it works", href: "#/how-it-works" },
    { key: "limitations", label: "Limitations", href: "#/limitations" },
  ];

  const isCached = Boolean(cacheStatus?.ready);
  const cachedTileNote =
    cacheStatus && cacheStatus.tilesCached > 0
      ? ` + ${cacheStatus.tilesCached} tiles`
      : "";
  const cacheTitle = isCached
    ? `Offline cache ready (${cacheStatus?.dataCached}/${cacheStatus?.dataTotal} datasets, ${cacheStatus?.imageryCached}/${cacheStatus?.imageryTotal} images${cachedTileNote}, ${formatBytes(cacheStatus?.estimatedBytes ?? 0)})`
    : "Click while online to download all lake data, imagery, and study-area map tiles into browser cache";

  return (
    <header className="site-header">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>
      <div className="header-inner">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M3.5 14.5C3 10.6 6.2 7.2 10.4 6.1C14.8 5 19.6 6.3 20.8 9.8C22 13.1 19.5 17.5 15.2 18.8C10.9 20.1 4.1 18.4 3.5 14.5Z"
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
              <path
                d="M6.2 13.9C5.9 11.3 8 9 11.1 8.4C14.3 7.7 17.8 8.7 18.5 11.1C19.2 13.4 17.2 16 14 16.8C10.9 17.6 6.6 16.5 6.2 13.9Z"
                stroke="#cbd5e1"
                strokeWidth="1.15"
              />
              <path
                d="M8.8 13.3C8.6 11.8 10 10.6 11.8 10.2C13.8 9.8 15.7 10.5 16.1 11.8C16.5 13.1 15.2 14.6 13.3 15C11.4 15.4 9 14.7 8.8 13.3Z"
                fill="#2da39a"
              />
            </svg>
          </span>
          <span>Nepal Glacial Lake Atlas</span>
        </a>

        <nav className="site-nav" aria-label="Primary">
          <ul>
            {items.map((item) => (
              <li key={item.key}>
                <a
                  href={item.href}
                  aria-current={route === item.key ? "page" : undefined}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="header-actions">
          {isCached && !isCaching && (
            <button
              type="button"
              className="cache-clear-btn"
              onClick={onClearCache}
              title={`Clear browser offline cache (${formatBytes(cacheStatus?.estimatedBytes ?? 0)})`}
            >
              Cached ✓{cacheStatus?.estimatedBytes ? ` · ${formatBytes(cacheStatus.estimatedBytes)}` : ""}
            </button>
          )}
          <button
            type="button"
            className="net-toggle"
            aria-pressed={offlineMode}
            disabled={isCaching}
            onClick={onToggleOffline}
            title={cacheTitle}
            aria-label={
              isCaching
                ? "Caching resources for offline use"
                : offlineMode
                  ? "Offline Atlas mode active. Switch to online maps"
                  : isCached
                    ? "Online maps active (offline cache ready). Switch to Offline Atlas mode"
                    : "Online maps active. Click to cache all resources and switch to Offline Atlas mode"
            }
          >
            <span className={`net-dot ${isCaching ? "pulsing" : ""}`} aria-hidden="true" />
            <span>
              {isCaching
                ? "Caching…"
                : offlineMode
                  ? "Offline Atlas"
                  : "Offline Maps"}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
