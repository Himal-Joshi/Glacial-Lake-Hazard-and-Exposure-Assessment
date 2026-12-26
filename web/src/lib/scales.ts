import type { StyleSpecification } from "maplibre-gl";
import type { BasemapMode, LakeSummary, MapMeasure } from "../types";

export interface MeasureMeta {
  key: MapMeasure;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  ramp: string[];
  stops: number[];
  diverging?: boolean;
  stepped?: boolean;
  tickLabels?: string[];
  excludeLowConfNote?: boolean;
}

// Color-blind-safe Viridis/Cividis-inspired sequential & Blue-Neutral-Amber diverging ramps.
// Percentile classes (<45, 45–50, 50–55, 55–60, >=60) match upstream export_anomaly_maps.py.
export const MEASURE_META: Record<MapMeasure, MeasureMeta> = {
  area: {
    key: "area",
    label: "Estimated water area (2019–25 median)",
    shortLabel: "Est. area",
    unit: "km²",
    description: "Median monthly Sentinel-2 NDWI>0 water area across 2019–2025.",
    ramp: ["#1e3a5f", "#276e85", "#43a39b", "#96cc78", "#e8cf4f"],
    stops: [0.005, 0.02, 0.08, 0.35, 1.5],
  },
  delta: {
    key: "delta",
    label: "Change in est. area (Sep–Nov 2019 → 2025)",
    shortLabel: "Est. Δ area",
    unit: "km²",
    description:
      "Difference between 2025 and 2019 Sep–Nov median estimated area (not proven physical growth). Low-confidence lakes are muted.",
    ramp: ["#2b6cb0", "#8fb8de", "#e2e8f0", "#e69f4c", "#b45309"],
    stops: [-0.08, -0.02, 0, 0.04, 0.15],
    diverging: true,
    excludeLowConfNote: true,
  },
  lstmPct: {
    key: "lstmPct",
    label: "LSTM anomaly percentile (2019–25 mean)",
    shortLabel: "LSTM percentile",
    unit: "percentile",
    description:
      "Mean rank vs LSTM 2019–2022 training reference (upstream summary classes; model-specific relative rank — NOT flood probability).",
    ramp: ["#1e3a5f", "#2a7b88", "#5ab49e", "#e6c24b", "#b45309"],
    stops: [45, 50, 55, 60],
    stepped: true,
    tickLabels: ["<45", "45–50", "50–55", "55–60", "≥60"],
  },
  seasonalPct: {
    key: "seasonalPct",
    label: "Seasonal anomaly percentile (2019–25 mean)",
    shortLabel: "Seasonal percentile",
    unit: "percentile",
    description:
      "Mean rank vs seasonal 2019–2022 reference (upstream summary classes; model-specific relative rank — NOT flood probability).",
    ramp: ["#1e3a5f", "#2a7b88", "#5ab49e", "#e6c24b", "#b45309"],
    stops: [45, 50, 55, 60],
    stepped: true,
    tickLabels: ["<45", "45–50", "50–55", "55–60", "≥60"],
  },
  lstm: {
    key: "lstm",
    label: "LSTM AE raw score (2019–25 mean)",
    shortLabel: "LSTM raw",
    unit: "recon. MSE",
    description:
      "Unusual behavior vs each lake's own history (retrospective satellite reconstruction error; NOT flood probability).",
    ramp: ["#1e3a5f", "#2a7b88", "#5ab49e", "#e6c24b", "#d97706"],
    stops: [0.15, 0.3, 0.5, 0.85, 1.4],
  },
  seasonal: {
    key: "seasonal",
    label: "Seasonal baseline raw score (2019–25 mean)",
    shortLabel: "Seasonal raw",
    unit: "sq. z-diff",
    description:
      "Leave-one-year-out deviation from monthly 2019–2022 seasonal expectation (NOT flood probability; raw scale differs from LSTM).",
    ramp: ["#1e3a5f", "#2a7b88", "#5ab49e", "#e6c24b", "#d97706"],
    stops: [0.25, 0.5, 0.9, 1.5, 2.5],
  },
};

export function getMeasureValue(lake: LakeSummary, measure: MapMeasure): number | null {
  switch (measure) {
    case "area":
      return lake.medArea1925Km2;
    case "delta":
      return lake.sepNovDeltaKm2;
    case "lstmPct":
      return lake.lstmMeanPct;
    case "seasonalPct":
      return lake.seasonalMeanPct;
    case "lstm":
      return lake.lstmMeanScore;
    case "seasonal":
      return lake.seasonalMeanScore;
  }
}

export function buildColorExpression(measure: MapMeasure): unknown[] {
  const m = MEASURE_META[measure];
  if (m.stepped) {
    return [
      "case",
      ["!", ["has", "val"]],
      "#cbd5e1",
      [
        "step",
        ["get", "val"],
        m.ramp[0],
        m.stops[0], m.ramp[1],
        m.stops[1], m.ramp[2],
        m.stops[2], m.ramp[3],
        m.stops[3], m.ramp[4],
      ],
    ];
  }
  if (measure === "delta") {
    return [
      "case",
      ["==", ["get", "lowConfidence"], true],
      "#94a3b8",
      ["!", ["has", "val"]],
      "#cbd5e1",
      [
        "interpolate",
        ["linear"],
        ["get", "val"],
        m.stops[0], m.ramp[0],
        m.stops[1], m.ramp[1],
        m.stops[2], m.ramp[2],
        m.stops[3], m.ramp[3],
        m.stops[4], m.ramp[4],
      ],
    ];
  }
  return [
    "case",
    ["!", ["has", "val"]],
    "#cbd5e1",
    [
      "interpolate",
      ["linear"],
      ["get", "val"],
      m.stops[0], m.ramp[0],
      m.stops[1], m.ramp[1],
      m.stops[2], m.ramp[2],
      m.stops[3], m.ramp[3],
      m.stops[4], m.ramp[4],
    ],
  ];
}

// Local self-contained graticule GeoJSON for Offline Atlas mode (zero network requests).
export function buildGraticuleGeoJson() {
  const features: Array<{
    type: "Feature";
    properties: { label: string; kind: string };
    geometry: { type: "LineString"; coordinates: [number, number][] };
  }> = [];

  for (let lon = 82; lon <= 88; lon += 0.5) {
    features.push({
      type: "Feature",
      properties: { label: `${lon.toFixed(1)}°E`, kind: lon % 1 === 0 ? "major" : "minor" },
      geometry: { type: "LineString", coordinates: [[lon, 26.5], [lon, 30.2]] },
    });
  }
  for (let lat = 26.5; lat <= 30.0; lat += 0.5) {
    features.push({
      type: "Feature",
      properties: { label: `${lat.toFixed(1)}°N`, kind: lat % 1 === 0 ? "major" : "minor" },
      geometry: { type: "LineString", coordinates: [[82, lat], [88, lat]] },
    });
  }
  return { type: "FeatureCollection" as const, features };
}

export function buildBasemapStyle(mode: BasemapMode): StyleSpecification {
  if (mode === "offline") {
    return {
      version: 8,
      name: "Offline Scientific Atlas",
      sources: {},
      layers: [
        {
          id: "offline-bg",
          type: "background",
          paint: { "background-color": "#e9f0f4" },
        },
      ],
    };
  }

  const tileConfigs: Record<
    Exclude<BasemapMode, "offline">,
    { tiles: string[]; attribution: string; maxzoom: number }
  > = {
    satellite: {
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      attribution:
        "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, USDA, USGS, AeroGRID, IGN, GIS User Community (date varies, not year-matched)",
      maxzoom: 18,
    },
    terrain: {
      tiles: ["https://tile.opentopomap.org/{z}/{x}/{y}.png"],
      attribution:
        "Map data © OpenStreetMap contributors, SRTM | Style © OpenTopoMap (CC-BY-SA)",
      maxzoom: 17,
    },
    plain: {
      tiles: ["https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png"],
      attribution: "© OpenStreetMap contributors © CARTO",
      maxzoom: 19,
    },
  };

  const cfg = tileConfigs[mode];
  return {
    version: 8,
    sources: {
      basemap: {
        type: "raster",
        tiles: cfg.tiles,
        tileSize: 256,
        attribution: cfg.attribution,
        maxzoom: cfg.maxzoom,
      },
    },
    layers: [
      {
        id: "basemap-bg",
        type: "background",
        paint: { "background-color": "#d9e3ea" },
      },
      {
        id: "basemap-raster",
        type: "raster",
        source: "basemap",
        minzoom: 0,
        maxzoom: 22,
      },
    ],
  };
}
