import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { EChartsCoreOption } from "echarts";

maplibregl.config.WORKER_URL = workerUrl;
import {
  LAKE_TYPE_LABELS,
  fmtNum,
  lakeLabel,
  lakeShortName,
  loadLake,
} from "../data";
import {
  MEASURE_META,
  buildBasemapStyle,
  buildColorExpression,
  buildGraticuleGeoJson,
  getMeasureValue,
} from "../lib/scales";
import type {
  BasemapMode,
  DataIndex,
  ImageryManifest,
  LakeDetail,
  LakeFeatureCollection,
  LakeSummary,
  MapMeasure,
} from "../types";
import type { TileBasemapMode } from "../lib/offlineCache";
import { LakeChart } from "../components/LakeChart";

interface MapPageProps {
  index: DataIndex;
  geoJson: LakeFeatureCollection;
  imagery: ImageryManifest;
  offlineMode: boolean;
  autoOfflineReason: string | null;
  basemap: BasemapMode;
  cachedTileModes: Record<TileBasemapMode, number> | null;
  onBasemapChange: (mode: BasemapMode) => void;
  onTileFallback: () => void;
  onSelectLakeForNav: (glId: string) => void;
}

const NEPAL_BOUNDS: [[number, number], [number, number]] = [
  [82.9, 27.3],
  [87.2, 29.6],
];

// Keep colored bubbles visible on zoomed-in maps whenever a lake's polygon
// would be smaller than ~22 px across at latitude ~28°N (m/px ≈ 138220 / 2^z).
// Larger lakes drop their dot cleanly once their polygon is big enough to read.
function buildZoomedDotThresholdExpr(
  selectedId: string | null,
  smallVal: number,
  selectedVal: number,
): maplibregl.ExpressionSpecification {
  const sel = selectedId ?? "";
  const stopExpr = (maxAreaKm2: number) => [
    "case",
    ["<", ["get", "areaKm2"], maxAreaKm2],
    ["case", ["==", ["get", "glId"], sel], selectedVal, smallVal],
    0,
  ];
  return [
    "step",
    ["zoom"],
    stopExpr(20),
    11, stopExpr(2.2),
    12, stopExpr(0.55),
    13, stopExpr(0.14),
    14, stopExpr(0.035),
    15, stopExpr(0.009),
    16, 0,
  ] as unknown as maplibregl.ExpressionSpecification;
}

export const MapPage: React.FC<MapPageProps> = ({
  index,
  geoJson,
  imagery,
  offlineMode,
  autoOfflineReason,
  basemap,
  cachedTileModes,
  onBasemapChange,
  onTileFallback,
  onSelectLakeForNav,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const prevBasemapRef = useRef<BasemapMode | null>(null);
  const offlineModeRef = useRef(offlineMode);
  offlineModeRef.current = offlineMode;

  const [measure, setMeasure] = useState<MapMeasure>("lstmPct");
  const [clusterMode, setClusterMode] = useState<boolean>(true);
  const [search, setSearch] = useState("");
  const [basinFilter, setBasinFilter] = useState("ALL");
  const [subBasinFilter, setSubBasinFilter] = useState("ALL");
  const [minElev, setMinElev] = useState(index.elevationRange[0]);
  const [maxElev, setMaxElev] = useState(index.elevationRange[1]);
  const [hideLowConf, setHideLowConf] = useState(false);
  const [showS2Preview, setShowS2Preview] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<LakeDetail | null>(null);

  const isModeCached = (mode: BasemapMode) =>
    mode === "offline" || (cachedTileModes ? cachedTileModes[mode] > 0 : false);

  const effectiveBasemap: BasemapMode = (() => {
    if (!offlineMode) return basemap;
    if (basemap !== "offline" && isModeCached(basemap)) return basemap;
    if (cachedTileModes) {
      for (const candidate of ["satellite", "terrain", "plain"] as TileBasemapMode[]) {
        if (cachedTileModes[candidate] > 0) return candidate;
      }
    }
    return "offline";
  })();

  const lakeMap = useMemo(() => {
    const m = new Map<string, LakeSummary>();
    for (const l of index.lakes) m.set(l.glId, l);
    return m;
  }, [index.lakes]);

  const filteredLakes = useMemo(() => {
    return index.lakes.filter((l) => {
      if (basinFilter !== "ALL" && l.basin !== basinFilter) return false;
      if (subBasinFilter !== "ALL" && l.subBasin !== subBasinFilter) return false;
      if (l.elevationM < minElev || l.elevationM > maxElev) return false;
      if (hideLowConf && l.lowConfidence) return false;
      return true;
    });
  }, [index.lakes, basinFilter, subBasinFilter, minElev, maxElev, hideLowConf]);

  const filteredIds = useMemo(() => new Set(filteredLakes.map((l) => l.glId)), [filteredLakes]);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return index.lakes
      .filter(
        (l) =>
          l.glId.toLowerCase().includes(q) ||
          (l.candidateName && l.candidateName.toLowerCase().includes(q)) ||
          l.subBasin.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [index.lakes, search]);

  const enrichedGeoJson = useMemo(() => {
    const features = geoJson.features
      .filter((f) => filteredIds.has(f.properties.glId))
      .map((f) => {
        const l = lakeMap.get(f.properties.glId)!;
        const val = getMeasureValue(l, measure);
        const props: Record<string, string | number | boolean> = {
          glId: l.glId,
          lowConfidence: l.lowConfidence,
          isFeatured: l.isFeatured,
        };
        if (val !== null) props.val = val;
        return { ...f, properties: props };
      });
    return { type: "FeatureCollection" as const, features };
  }, [geoJson, filteredIds, lakeMap, measure]);

  const pointsGeoJson = useMemo(() => {
    return {
      type: "FeatureCollection" as const,
      features: filteredLakes.map((l) => {
        const val = getMeasureValue(l, measure);
        const props: Record<string, string | number | boolean> = {
          glId: l.glId,
          lowConfidence: l.lowConfidence,
          isFeatured: l.isFeatured,
          areaKm2: l.invAreaKm2,
        };
        if (val !== null) props.val = val;
        return {
          type: "Feature" as const,
          properties: props,
          geometry: { type: "Point" as const, coordinates: [l.lon, l.lat] },
        };
      }),
    };
  }, [filteredLakes, measure]);

  // Helper to attach/refresh custom atlas layers after style load
  const attachDataLayers = useRef<(map: maplibregl.Map) => void>(() => {});
  attachDataLayers.current = (map: maplibregl.Map) => {
    // 1. Graticule (especially crisp in Offline Atlas mode)
    if (!map.getSource("graticule")) {
      map.addSource("graticule", {
        type: "geojson",
        data: buildGraticuleGeoJson(),
      });
      map.addLayer({
        id: "graticule-lines",
        type: "line",
        source: "graticule",
        paint: {
          "line-color": effectiveBasemap === "offline" ? "#b7c8d6" : "rgba(255,255,255,0.18)",
          "line-width": ["case", ["==", ["get", "kind"], "major"], 1.1, 0.5],
        },
        layout: {
          visibility: effectiveBasemap === "offline" ? "visible" : "none",
        },
      });
    }

    // 2. Optional 2025 Sep-Nov S2 real imagery overlays for the 3 featured lakes
    for (const gid of Object.keys(imagery.lakes)) {
      const info = imagery.lakes[gid];
      const frame = info.frames["2025"] ?? info.frames["2024"] ?? info.frames["2023"];
      if (!frame) continue;
      const [w, s, e, n] = info.bounds;
      const srcId = `s2-img-${gid}`;
      if (!map.getSource(srcId)) {
        map.addSource(srcId, {
          type: "image",
          url: `./${frame.url}`,
          coordinates: [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
          ],
        });
        map.addLayer({
          id: `s2-layer-${gid}`,
          type: "raster",
          source: srcId,
          minzoom: 9.5,
          layout: { visibility: showS2Preview ? "visible" : "none" },
          paint: { "raster-opacity": 0.96 },
        });
      }
    }

    // 3. Real lake polygons (visible when zoomed in)
    if (!map.getSource("lakes-polys")) {
      map.addSource("lakes-polys", {
        type: "geojson",
        data: enrichedGeoJson as unknown as GeoJSON.FeatureCollection,
      });
      map.addLayer({
        id: "lakes-poly-fill",
        type: "fill",
        source: "lakes-polys",
        minzoom: 9.5,
        paint: {
          "fill-color": buildColorExpression(measure) as maplibregl.ExpressionSpecification,
          "fill-opacity": showS2Preview ? 0.42 : 0.72,
        },
      });
      map.addLayer({
        id: "lakes-poly-outline",
        type: "line",
        source: "lakes-polys",
        minzoom: 9.5,
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            "#14b8a6",
            ["==", ["get", "lowConfidence"], true],
            "#b45309",
            "#0f1f2e",
          ],
          "line-width": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            3.2,
            ["==", ["get", "lowConfidence"], true],
            1.6,
            1.1,
          ],
        },
      });
    }

    // 4. Zoomed-out overview points (either clustered counts or all 494 colored lakes)
    if (!map.getSource("lakes-pts-raw")) {
      map.addSource("lakes-pts-raw", {
        type: "geojson",
        data: pointsGeoJson as unknown as GeoJSON.FeatureCollection,
      });
      map.addLayer({
        id: "lakes-overview-dots",
        type: "circle",
        source: "lakes-pts-raw",
        maxzoom: 9.6,
        layout: { visibility: clusterMode ? "none" : "visible" },
        paint: {
          "circle-color": buildColorExpression(measure) as maplibregl.ExpressionSpecification,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["get", "areaKm2"],
            0.005, 4.2,
            0.1, 6.5,
            1.0, 9.5,
            3.5, 12.5,
          ],
          "circle-opacity": 0.92,
          "circle-stroke-color": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            "#14b8a6",
            ["==", ["get", "lowConfidence"], true],
            "#0f1f2e",
            "rgba(15,31,46,0.65)",
          ],
          "circle-stroke-width": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            3,
            ["==", ["get", "lowConfidence"], true],
            1.4,
            0.8,
          ],
        },
      });
      // Keep colored bubbles visible for smaller lakes when zoomed in past z=9.5
      // so tiny lakes (<~22 px polygon) remain visible and clickable at every zoom.
      map.addLayer({
        id: "lakes-zoomed-dots",
        type: "circle",
        source: "lakes-pts-raw",
        minzoom: 9.5,
        paint: {
          "circle-color": buildColorExpression(measure) as maplibregl.ExpressionSpecification,
          "circle-radius": buildZoomedDotThresholdExpr(selectedId, 5.8, 8.8),
          "circle-opacity": buildZoomedDotThresholdExpr(selectedId, 0.92, 1),
          "circle-stroke-opacity": buildZoomedDotThresholdExpr(selectedId, 1, 1),
          "circle-stroke-color": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            "#14b8a6",
            ["==", ["get", "lowConfidence"], true],
            "#b45309",
            "#0f1f2e",
          ],
          "circle-stroke-width": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            2.6,
            ["==", ["get", "lowConfidence"], true],
            1.5,
            1.0,
          ],
        },
      });
    }

    if (!map.getSource("lakes-pts")) {
      map.addSource("lakes-pts", {
        type: "geojson",
        data: pointsGeoJson as unknown as GeoJSON.FeatureCollection,
        cluster: true,
        clusterMaxZoom: 9,
        clusterRadius: 34,
      });
      map.addLayer({
        id: "lakes-clusters",
        type: "circle",
        source: "lakes-pts",
        maxzoom: 9.6,
        layout: { visibility: clusterMode ? "visible" : "none" },
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#0f1f2e",
          "circle-opacity": 0.86,
          "circle-stroke-color": "#14b8a6",
          "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 15, 15, 20, 60, 26],
        },
      });
      map.addLayer({
        id: "lakes-cluster-count",
        type: "symbol",
        source: "lakes-pts",
        maxzoom: 9.6,
        layout: {
          visibility: clusterMode ? "visible" : "none",
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 12,
        },
        paint: {
          "text-color": "#ffffff",
        },
      });
      map.addLayer({
        id: "lakes-unclustered",
        type: "circle",
        source: "lakes-pts",
        maxzoom: 9.6,
        layout: { visibility: clusterMode ? "visible" : "none" },
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": buildColorExpression(measure) as maplibregl.ExpressionSpecification,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["get", "areaKm2"],
            0.005, 5,
            0.1, 7.5,
            1.0, 11,
            3.5, 14,
          ],
          "circle-stroke-color": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            "#14b8a6",
            ["==", ["get", "lowConfidence"], true],
            "#b45309",
            "#0f1f2e",
          ],
          "circle-stroke-width": [
            "case",
            ["==", ["get", "glId"], selectedId ?? ""],
            3,
            1.4,
          ],
        },
      });
    }

    styleReadyRef.current = true;
  };

  // Initialize MapLibre once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      style: buildBasemapStyle(effectiveBasemap),
      bounds: NEPAL_BOUNDS,
      fitBoundsOptions: { padding: { top: 40, bottom: 50, left: 340, right: 40 } },
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    prevBasemapRef.current = effectiveBasemap;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

    let tileErrors = 0;
    map.on("error", (evt) => {
      if (!offlineModeRef.current && effectiveBasemap !== "offline" && evt.error) {
        const msg = String(evt.error.message || "");
        if (/fetch|network|tile|failed/i.test(msg)) {
          tileErrors += 1;
          if (tileErrors >= 3) onTileFallback();
        }
      }
    });

    map.on("style.load", () => {
      attachDataLayers.current(map);
    });

    map.on("click", "lakes-clusters", async (e: maplibregl.MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const clusterId = feature.properties?.cluster_id;
      const src = map.getSource("lakes-pts") as maplibregl.GeoJSONSource | undefined;
      if (!src || clusterId === undefined) return;
      const zoom = await src.getClusterExpansionZoom(clusterId);
      map.easeTo({
        center: feature.geometry.coordinates as [number, number],
        zoom: zoom + 0.5,
      });
    });

    const onSelectFeature = (e: maplibregl.MapLayerMouseEvent) => {
      const gid = e.features?.[0]?.properties?.glId;
      if (typeof gid === "string") {
        setSelectedId(gid);
        onSelectLakeForNav(gid);
      }
    };
    map.on("click", "lakes-overview-dots", onSelectFeature);
    map.on("click", "lakes-zoomed-dots", onSelectFeature);
    map.on("click", "lakes-unclustered", onSelectFeature);
    map.on("click", "lakes-poly-fill", onSelectFeature);

    for (const layerId of ["lakes-clusters", "lakes-overview-dots", "lakes-zoomed-dots", "lakes-unclustered", "lakes-poly-fill"]) {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    return () => {
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch basemap style cleanly (skip redundant initial mount call)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevBasemapRef.current === effectiveBasemap) return;
    prevBasemapRef.current = effectiveBasemap;
    styleReadyRef.current = false;
    map.setStyle(buildBasemapStyle(effectiveBasemap));
  }, [effectiveBasemap]);

  // Sync filtered data, color measure, selection highlight, and S2 overlay visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const polySrc = map.getSource("lakes-polys") as maplibregl.GeoJSONSource | undefined;
    const ptsSrc = map.getSource("lakes-pts") as maplibregl.GeoJSONSource | undefined;
    const rawPtsSrc = map.getSource("lakes-pts-raw") as maplibregl.GeoJSONSource | undefined;
    if (polySrc) polySrc.setData(enrichedGeoJson as unknown as GeoJSON.FeatureCollection);
    if (ptsSrc) ptsSrc.setData(pointsGeoJson as unknown as GeoJSON.FeatureCollection);
    if (rawPtsSrc) rawPtsSrc.setData(pointsGeoJson as unknown as GeoJSON.FeatureCollection);

    const colorExpr = buildColorExpression(measure) as maplibregl.ExpressionSpecification;
    if (map.getLayer("lakes-overview-dots")) {
      map.setLayoutProperty("lakes-overview-dots", "visibility", clusterMode ? "none" : "visible");
      map.setPaintProperty("lakes-overview-dots", "circle-color", colorExpr);
      map.setPaintProperty("lakes-overview-dots", "circle-stroke-color", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        "#14b8a6",
        ["==", ["get", "lowConfidence"], true],
        "#0f1f2e",
        "rgba(15,31,46,0.65)",
      ]);
      map.setPaintProperty("lakes-overview-dots", "circle-stroke-width", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        3,
        ["==", ["get", "lowConfidence"], true],
        1.4,
        0.8,
      ]);
    }
    if (map.getLayer("lakes-zoomed-dots")) {
      map.setPaintProperty("lakes-zoomed-dots", "circle-color", colorExpr);
      map.setPaintProperty("lakes-zoomed-dots", "circle-radius", buildZoomedDotThresholdExpr(selectedId, 5.8, 8.8));
      map.setPaintProperty("lakes-zoomed-dots", "circle-opacity", buildZoomedDotThresholdExpr(selectedId, 0.92, 1));
      map.setPaintProperty("lakes-zoomed-dots", "circle-stroke-opacity", buildZoomedDotThresholdExpr(selectedId, 1, 1));
      map.setPaintProperty("lakes-zoomed-dots", "circle-stroke-color", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        "#14b8a6",
        ["==", ["get", "lowConfidence"], true],
        "#b45309",
        "#0f1f2e",
      ]);
      map.setPaintProperty("lakes-zoomed-dots", "circle-stroke-width", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        2.6,
        ["==", ["get", "lowConfidence"], true],
        1.5,
        1.0,
      ]);
    }
    for (const cid of ["lakes-clusters", "lakes-cluster-count", "lakes-unclustered"]) {
      if (map.getLayer(cid)) {
        map.setLayoutProperty(cid, "visibility", clusterMode ? "visible" : "none");
      }
    }
    if (map.getLayer("lakes-poly-fill")) {
      map.setPaintProperty("lakes-poly-fill", "fill-color", colorExpr);
      map.setPaintProperty("lakes-poly-fill", "fill-opacity", showS2Preview ? 0.36 : 0.72);
    }
    if (map.getLayer("lakes-unclustered")) {
      map.setPaintProperty("lakes-unclustered", "circle-color", colorExpr);
      map.setPaintProperty("lakes-unclustered", "circle-stroke-color", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        "#14b8a6",
        ["==", ["get", "lowConfidence"], true],
        "#b45309",
        "#0f1f2e",
      ]);
      map.setPaintProperty("lakes-unclustered", "circle-stroke-width", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        3,
        1.4,
      ]);
    }
    if (map.getLayer("lakes-poly-outline")) {
      map.setPaintProperty("lakes-poly-outline", "line-color", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        "#14b8a6",
        ["==", ["get", "lowConfidence"], true],
        "#b45309",
        "#0f1f2e",
      ]);
      map.setPaintProperty("lakes-poly-outline", "line-width", [
        "case",
        ["==", ["get", "glId"], selectedId ?? ""],
        3.2,
        ["==", ["get", "lowConfidence"], true],
        1.6,
        1.1,
      ]);
    }
    for (const gid of Object.keys(imagery.lakes)) {
      const lid = `s2-layer-${gid}`;
      if (map.getLayer(lid)) {
        map.setLayoutProperty(lid, "visibility", showS2Preview ? "visible" : "none");
      }
    }
  }, [enrichedGeoJson, pointsGeoJson, measure, clusterMode, selectedId, showS2Preview, imagery.lakes]);

  // Lazy-load selected lake details for side-panel sparkline
  useEffect(() => {
    if (!selectedId) {
      setSelectedDetail(null);
      return;
    }
    let active = true;
    loadLake(selectedId)
      .then((d) => {
        if (active) setSelectedDetail(d);
      })
      .catch(() => {
        if (active) setSelectedDetail(null);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const jumpToLake = (glId: string) => {
    const lake = lakeMap.get(glId);
    if (!lake) return;
    setSelectedId(glId);
    onSelectLakeForNav(glId);
    setSearch("");
    mapRef.current?.flyTo({
      center: [lake.lon, lake.lat],
      zoom: 13.3,
      duration: 700,
    });
  };

  const resetView = () => {
    mapRef.current?.fitBounds(NEPAL_BOUNDS, {
      padding: { top: 40, bottom: 50, left: 340, right: 40 },
      duration: 500,
    });
  };

  const selectedLake = selectedId ? lakeMap.get(selectedId) ?? null : null;
  const meta = MEASURE_META[measure];

  const sparkOption: EChartsCoreOption | null = useMemo(() => {
    if (!selectedDetail) return null;
    const pts = selectedDetail.sepNovAnnual;
    return {
      animation: false,
      grid: { left: 46, right: 12, top: 18, bottom: 26 },
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? params : [params];
          const p = arr[0] as { dataIndex?: number } | undefined;
          const idx = p?.dataIndex ?? 0;
          const row = pts[idx];
          if (!row) return "";
          return `Sep–Nov ${row.year}<br/>Median: ${fmtNum(row.medianAreaKm2, 3, "km²")}<br/>Months used: ${row.monthsUsed}/3`;
        },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => String(p.year).slice(2)),
        axisLabel: { fontSize: 11, color: "#425466" },
      },
      yAxis: {
        type: "value",
        name: "km²",
        nameTextStyle: { fontSize: 10, color: "#425466" },
        axisLabel: { fontSize: 10, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "Sep–Nov median",
          type: "line",
          connectNulls: false,
          symbolSize: 6,
          itemStyle: { color: "#0f766e" },
          lineStyle: { width: 2, color: "#0f766e" },
          data: pts.map((p) => p.medianAreaKm2),
        },
      ],
    };
  }, [selectedDetail]);

  const gradientCss = meta.stepped
    ? `linear-gradient(to right, ${meta.ramp[0]} 0% 20%, ${meta.ramp[1]} 20% 40%, ${meta.ramp[2]} 40% 60%, ${meta.ramp[3]} 60% 80%, ${meta.ramp[4]} 80% 100%)`
    : `linear-gradient(to right, ${meta.ramp.join(", ")})`;

  const subBasinOptions = useMemo(() => {
    const relevant =
      basinFilter === "ALL"
        ? index.lakes
        : index.lakes.filter((l) => l.basin === basinFilter);
    return Array.from(new Set(relevant.map((l) => l.subBasin))).sort();
  }, [index.lakes, basinFilter]);

  return (
    <div className="map-workspace">
      <div
        ref={mapContainerRef}
        className="map-canvas"
        role="application"
        aria-label="Interactive map of 494 glacial lakes in Nepal"
      />

      {autoOfflineReason && (
        <div className="offline-banner" role="status">
          {autoOfflineReason}
        </div>
      )}

      {/* Left floating control panel */}
      <aside className="map-panel-left" aria-label="Map controls and filters">
        <div className="stack-sm">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h1 style={{ margin: 0, fontSize: "1.05rem" }}>Study Area</h1>
            <button type="button" className="chip-btn" onClick={resetView}>
              Reset view
            </button>
          </div>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--ink-muted)" }} className="tabular">
            Showing <strong>{filteredLakes.length}</strong> of {index.lakeCount} lakes ·{" "}
            {index.lowConfCount} low-conf. (2019–25)
          </p>

          <div>
            <p className="panel-heading">Featured lakes</p>
            <div className="chip-row">
              {index.featuredIds.map((gid) => {
                const l = lakeMap.get(gid);
                if (!l) return null;
                return (
                  <button
                    key={gid}
                    type="button"
                    className={`chip-btn ${selectedId === gid ? "active" : ""}`}
                    onClick={() => jumpToLake(gid)}
                  >
                    {lakeShortName(l)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="lake-search">Search GL_ID or lake</label>
            <input
              id="lake-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. GL086925 or Imja"
              autoComplete="off"
            />
            {searchMatches.length > 0 && (
              <ul className="search-results" aria-label="Search matches">
                {searchMatches.map((m) => (
                  <li key={m.glId}>
                    <button type="button" onClick={() => jumpToLake(m.glId)}>
                      <strong className="mono">{m.glId}</strong>
                      {m.candidateName ? ` · ${lakeShortName(m)}` : ""}
                      <span style={{ color: "var(--ink-subtle)" }}>
                        {" "}
                        ({m.subBasin}, {m.elevationM} m)
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="panel-heading">Color by measure</p>
            <div className="seg-group" role="group" aria-label="Map color measure">
              {(["area", "delta", "lstmPct", "seasonalPct", "lstm", "seasonal"] as MapMeasure[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`seg-btn ${measure === k ? "active" : ""}`}
                  aria-pressed={measure === k}
                  onClick={() => setMeasure(k)}
                >
                  {MEASURE_META[k].shortLabel}
                </button>
              ))}
            </div>
            <p style={{ margin: "0.35rem 0 0", fontSize: "0.78rem", color: "var(--ink-muted)" }}>
              {meta.description}
            </p>
          </div>

          <div>
            <p className="panel-heading">Basemap</p>
            <div className="seg-group four" role="group" aria-label="Basemap layer">
              {(["satellite", "terrain", "plain", "offline"] as BasemapMode[]).map((b) => {
                const disabled = offlineMode && !isModeCached(b);
                const cachedHint =
                  offlineMode && b !== "offline" && isModeCached(b)
                    ? " (cached in browser)"
                    : "";
                return (
                  <button
                    key={b}
                    type="button"
                    disabled={disabled}
                    title={disabled ? "Not cached yet for offline use" : `${b}${cachedHint}`}
                    className={`seg-btn ${effectiveBasemap === b ? "active" : ""}`}
                    aria-pressed={effectiveBasemap === b}
                    onClick={() => onBasemapChange(b)}
                    style={{ fontSize: "0.74rem", paddingInline: "0.2rem" }}
                  >
                    {b === "satellite"
                      ? "Sat"
                      : b === "terrain"
                        ? "Topo"
                        : b === "plain"
                          ? "Plain"
                          : "Off"}
                  </button>
                );
              })}
            </div>
            {imagery.frameCount > 0 && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.45rem",
                  marginTop: "0.4rem",
                  fontSize: "0.8rem",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={showS2Preview}
                  onChange={(e) => setShowS2Preview(e.target.checked)}
                />
                <span>Overlay 2025 Sep–Nov S2 images (3 featured)</span>
              </label>
            )}
          </div>

          <div className="two-col" style={{ gap: "0.45rem" }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="basin-select">Basin</label>
              <select
                id="basin-select"
                value={basinFilter}
                onChange={(e) => {
                  setBasinFilter(e.target.value);
                  setSubBasinFilter("ALL");
                }}
              >
                <option value="ALL">All (3)</option>
                {index.basins.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="subbasin-select">Sub-basin</label>
              <select
                id="subbasin-select"
                value={subBasinFilter}
                onChange={(e) => setSubBasinFilter(e.target.value)}
              >
                <option value="ALL">All ({subBasinOptions.length})</option>
                {subBasinOptions.map((sb) => (
                  <option key={sb} value={sb}>
                    {sb}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="min-elev" className="tabular">
              Elevation: {minElev}–{maxElev} m
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem" }}>
              <input
                id="min-elev"
                type="range"
                className="atlas-slider"
                min={index.elevationRange[0]}
                max={index.elevationRange[1]}
                step={1}
                value={minElev}
                aria-label="Minimum elevation in meters"
                onChange={(e) => setMinElev(Math.min(Number(e.target.value), maxElev - 50))}
                style={
                  {
                    "--control-value": minElev,
                    "--attr-min": index.elevationRange[0],
                    "--attr-max": index.elevationRange[1],
                  } as React.CSSProperties
                }
              />
              <input
                id="max-elev"
                type="range"
                className="atlas-slider"
                min={index.elevationRange[0]}
                max={index.elevationRange[1]}
                step={1}
                value={maxElev}
                aria-label="Maximum elevation in meters"
                onChange={(e) => setMaxElev(Math.max(Number(e.target.value), minElev + 50))}
                style={
                  {
                    "--control-value": maxElev,
                    "--attr-min": index.elevationRange[0],
                    "--attr-max": index.elevationRange[1],
                  } as React.CSSProperties
                }
              />
            </div>
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.45rem",
              fontSize: "0.82rem",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={hideLowConf}
              onChange={(e) => setHideLowConf(e.target.checked)}
            />
            <span>Hide low-confidence area estimates ({index.lowConfCount})</span>
          </label>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.45rem",
              fontSize: "0.82rem",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={clusterMode}
              onChange={(e) => setClusterMode(e.target.checked)}
            />
            <span>Cluster nearby lakes when zoomed out</span>
          </label>
        </div>
      </aside>

      {/* Legend */}
      <div className="map-legend" aria-label="Map legend">
        <div style={{ fontSize: "0.8rem", fontWeight: 700 }}>
          {meta.label} <span style={{ color: "var(--ink-subtle)" }}>({meta.unit})</span>
        </div>
        <div className="map-legend-bar" style={{ background: gradientCss }} />
        <div className="map-legend-ticks tabular">
          {meta.tickLabels ? (
            meta.tickLabels.map((lbl) => <span key={lbl}>{lbl}</span>)
          ) : (
            <>
              <span>{meta.stops[0]}</span>
              <span>{meta.stops[2]}</span>
              <span>{meta.stops[4]}+</span>
            </>
          )}
        </div>
        <div style={{ fontSize: "0.74rem", color: "var(--ink-muted)", marginTop: "0.25rem" }}>
          {clusterMode
            ? "Zoom in or uncheck clustering to view all 494 colors · "
            : ""}
          {meta.stepped
            ? "Dark ring (overview) / amber outline (zoomed in) = low-confidence area estimate (>2× or <0.5× inventory)"
            : "Amber outline = low-confidence area estimate (>2× or <0.5× inventory)"}
          {measure === "delta" ? " · muted grey fill" : ""}
        </div>
      </div>

      {/* Right lake inspector side panel */}
      {selectedLake && (
        <aside className="map-panel-right" aria-label={`Selected lake ${selectedLake.glId}`}>
          <div className="stack-sm">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.08rem" }}>{lakeLabel(selectedLake)}</h2>
                <p style={{ margin: "0.15rem 0 0", fontSize: "0.82rem", color: "var(--ink-muted)" }}>
                  {selectedLake.basin} · {selectedLake.subBasin} · {selectedLake.elevationM} m
                </p>
              </div>
              <button
                type="button"
                className="chip-btn"
                aria-label="Close lake panel"
                onClick={() => setSelectedId(null)}
              >
                ×
              </button>
            </div>

            <div className="chip-row">
              {selectedLake.lowConfidence ? (
                <span className="badge badge-lowconf">Low confidence area estimate</span>
              ) : (
                <span className="badge badge-high">Area within 2× inventory</span>
              )}
              <span className="badge badge-neutral">
                {LAKE_TYPE_LABELS[selectedLake.type] ?? selectedLake.type}
              </span>
            </div>

            <div className="kpi-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <div className="kpi-box">
                <div className="kpi-label">Inventory area</div>
                <div className="kpi-value">{fmtNum(selectedLake.invAreaKm2, 3, "km²")}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Median S2 (2019–25)</div>
                <div className="kpi-value">{fmtNum(selectedLake.medArea1925Km2, 3, "km²")}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Obs / inv ratio</div>
                <div className="kpi-value">{fmtNum(selectedLake.areaRatio1925, 2, "×")}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">S2 coverage (19–25)</div>
                <div className="kpi-value">{fmtNum(selectedLake.s2CoveragePct1925, 1, "%")}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">LSTM mean percentile (raw)</div>
                <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
                  {fmtNum(selectedLake.lstmMeanPct, 1, "%")} ({fmtNum(selectedLake.lstmMeanScore, 3)})
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Seasonal mean percentile (raw)</div>
                <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
                  {fmtNum(selectedLake.seasonalMeanPct, 1, "%")} ({fmtNum(selectedLake.seasonalMeanScore, 3)})
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">LSTM ≥90th percentile mo</div>
                <div className="kpi-value">{selectedLake.lstmHighMonths} / 84</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Seasonal ≥90th percentile mo</div>
                <div className="kpi-value">{selectedLake.seasonalHighMonths} / 84</div>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--ink-muted)" }}>
              Scores measure unusual behavior vs this lake's own history — <strong>not</strong> flood probability.
            </p>

            {sparkOption && (
              <div>
                <p className="panel-heading">Sep–Nov median est. area (km²)</p>
                <LakeChart
                  option={sparkOption}
                  height={165}
                  ariaLabel={`Sep-Nov annual median estimated area chart for ${selectedLake.glId}`}
                />
              </div>
            )}

            <a
              className="btn btn-primary"
              href={`#/lake/${encodeURIComponent(selectedLake.glId)}`}
            >
              Open full timeline →
            </a>
          </div>
        </aside>
      )}
    </div>
  );
};
