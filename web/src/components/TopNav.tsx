import React from "react";

export type RouteKey = "map" | "lake" | "compare" | "how" | "limitations";

interface TopNavProps {
  route: RouteKey;
  lastLakeId: string;
  offlineMode: boolean;
  onToggleOffline: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  route,
  lastLakeId,
  offlineMode,
  onToggleOffline,
}) => {
  const items: { key: RouteKey; label: string; href: string }[] = [
    { key: "map", label: "Map", href: "#/" },
    { key: "lake", label: "Lake Timeline", href: `#/lake/${encodeURIComponent(lastLakeId)}` },
    { key: "compare", label: "Compare", href: "#/compare" },
    { key: "how", label: "How it works", href: "#/how-it-works" },
    { key: "limitations", label: "Limitations", href: "#/limitations" },
  ];

  return (
    <header className="site-header">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>
      <div className="header-inner">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3L3 19h18L12 3z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M8.2 14.5c2 1.2 5.6 1.2 7.6 0" stroke="currentColor" strokeWidth="2" />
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
          <button
            type="button"
            className="net-toggle"
            aria-pressed={offlineMode}
            onClick={onToggleOffline}
            aria-label={
              offlineMode
                ? "Offline Atlas mode active. Switch to online basemaps"
                : "Online basemaps active. Switch to Offline Atlas mode"
            }
          >
            <span className="net-dot" aria-hidden="true" />
            <span>{offlineMode ? "Offline Atlas" : "Online Maps"}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
