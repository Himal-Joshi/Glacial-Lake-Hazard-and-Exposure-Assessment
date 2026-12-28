import React, { useEffect, useMemo, useState } from "react";
import type { EChartsCoreOption } from "echarts";
import { fmtNum, lakeLabel, lakeShortName, loadLake } from "../data";
import type {
  DataIndex,
  ImageryFrame,
  ImageryManifest,
  LakeDetail,
  LakeFeatureCollection,
  LakeSummary,
} from "../types";
import { PolygonSvgOverlay } from "../components/ImageryFrame";
import { LakeChart } from "../components/LakeChart";

type TabKey = "all-lakes" | "two-lakes" | "two-years" | "models";

type SortKey =
  | "glId"
  | "basin"
  | "elevationM"
  | "invAreaKm2"
  | "medArea1925Km2"
  | "areaRatio1925"
  | "sepNovDeltaKm2"
  | "s2CoveragePct1925"
  | "lstmMeanPct"
  | "seasonalMeanPct"
  | "lstmHighMonths";

type ScatterMetricKey =
  | "lstmMeanPct"
  | "seasonalMeanPct"
  | "invAreaKm2"
  | "medArea1925Km2"
  | "sepNovDeltaKm2"
  | "elevationM"
  | "s2CoveragePct1925"
  | "lstmHighMonths";

const SCATTER_METRICS: { key: ScatterMetricKey; label: string; unit: string; digits: number }[] = [
  { key: "lstmMeanPct", label: "LSTM mean percentile", unit: "pct", digits: 1 },
  { key: "seasonalMeanPct", label: "Seasonal mean percentile", unit: "pct", digits: 1 },
  { key: "invAreaKm2", label: "Inventory area", unit: "km²", digits: 3 },
  { key: "medArea1925Km2", label: "2019–25 median S2 area", unit: "km²", digits: 3 },
  { key: "sepNovDeltaKm2", label: "Sep–Nov 2019→2025 Δ area", unit: "km²", digits: 3 },
  { key: "elevationM", label: "Elevation", unit: "m", digits: 0 },
  { key: "s2CoveragePct1925", label: "S2 coverage (2019–25)", unit: "%", digits: 1 },
  { key: "lstmHighMonths", label: "LSTM ≥90th pct months", unit: "mo", digits: 0 },
];

const DEFAULT_LAKE_A = "GL086925E27898N";
const DEFAULT_LAKE_B = "GL084485E28488N";
const TIMELINE_START = "2019-01";
const TIMELINE_START_YEAR = 2019;
const IMAGERY_YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025];

const COLOR_A = "#0f766e";
const COLOR_B = "#b45309";
const COLOR_VV = "#2b6cb0";
const COLOR_VH = "#6d28d9";

const TABS: { key: TabKey; label: string }[] = [
  { key: "all-lakes", label: "All Lakes (494)" },
  { key: "two-lakes", label: "Two Lakes" },
  { key: "two-years", label: "One Lake: Two Years" },
  { key: "models", label: "LSTM vs Seasonal" },
];

function fmtSigned(val: number | null | undefined, digits = 3, unit = ""): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "Not available";
  const prefix = val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}

function alignSeries(
  targetDates: string[],
  sourceDates: string[],
  values: (number | null)[],
): (number | null)[] {
  const byDate = new Map<string, number | null>();
  for (let i = 0; i < sourceDates.length; i++) {
    byDate.set(sourceDates[i], values[i] ?? null);
  }
  return targetDates.map((d) => byDate.get(d) ?? null);
}

function unionDates(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b])).sort();
}

function sharedBounds(
  a: (number | null)[],
  b: (number | null)[],
  nonNegative = false,
): { min?: number; max?: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const arr of [a, b]) {
    for (const v of arr) {
      if (typeof v === "number" && Number.isFinite(v)) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return {};
  const rawSpan = hi - lo;
  const pad = rawSpan > 0 ? rawSpan * 0.08 : Math.max(Math.abs(lo) * 0.08, 0.05);
  const rawMin = nonNegative && lo >= 0 ? Math.max(0, lo - pad) : lo - pad;
  const rawMax = hi + pad;
  const approxStep = (rawMax - rawMin) / 4 || 0.1;
  const mag = 10 ** Math.floor(Math.log10(approxStep));
  const norm = approxStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const niceMin = Math.floor(rawMin / step) * step;
  const niceMax = Math.ceil(rawMax / step) * step;
  return {
    min: Number((nonNegative && lo >= 0 ? Math.max(0, niceMin) : niceMin).toFixed(6)),
    max: Number(niceMax.toFixed(6)),
  };
}

function makeComparisonChart(
  dates: string[],
  nameA: string,
  valuesA: (number | null)[],
  nameB: string,
  valuesB: (number | null)[],
  yAxisName: string,
  digits: number,
  unit: string,
  nonNegative = false,
): EChartsCoreOption {
  const { min, max } = sharedBounds(valuesA, valuesB, nonNegative);
  return {
    animation: false,
    grid: { left: 60, right: 18, top: 34, bottom: 32 },
    legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
    tooltip: {
      trigger: "axis",
      formatter: (params: unknown) => {
        const items = Array.isArray(params) ? params : [params];
        const first = items[0] as { axisValue?: string; dataIndex?: number } | undefined;
        const dt = first?.axisValue ?? "";
        const i = first?.dataIndex ?? 0;
        return [
          `<strong>${dt}</strong>`,
          `<span style="color:${COLOR_A}">●</span> ${nameA}: ${fmtNum(valuesA[i], digits, unit)}`,
          `<span style="color:${COLOR_B}">■</span> ${nameB}: ${fmtNum(valuesB[i], digits, unit)}`,
        ].join("<br/>");
      },
    },
    xAxis: {
      type: "category",
      data: dates,
      axisLabel: { fontSize: 11, color: "#425466" },
    },
    yAxis: {
      type: "value",
      name: yAxisName,
      min,
      max,
      nameTextStyle: { fontSize: 11, color: "#425466" },
      axisLabel: { fontSize: 11, color: "#425466" },
      splitLine: { lineStyle: { color: "#e5edf2" } },
    },
    series: [
      {
        name: nameA,
        type: "line",
        connectNulls: false,
        showSymbol: false,
        itemStyle: { color: COLOR_A },
        lineStyle: { width: 2, color: COLOR_A, type: "solid" },
        data: valuesA,
      },
      {
        name: nameB,
        type: "line",
        connectNulls: false,
        showSymbol: false,
        itemStyle: { color: COLOR_B },
        lineStyle: { width: 2, color: COLOR_B, type: "dashed" },
        data: valuesB,
      },
    ],
  };
}

function useLakeDetail(glId: string): { detail: LakeDetail | null; error: string | null } {
  const [detail, setDetail] = useState<LakeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setDetail(null);
    setError(null);
    loadLake(glId)
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [glId]);

  return { detail, error };
}

const LakeOptions: React.FC<{ featured: LakeSummary[]; others: LakeSummary[] }> = ({
  featured,
  others,
}) => (
  <>
    <optgroup label="Featured lakes">
      {featured.map((lake) => (
        <option key={lake.glId} value={lake.glId}>
          {lakeLabel(lake)}
        </option>
      ))}
    </optgroup>
    <optgroup label={`All other lakes (${others.length})`}>
      {others.map((lake) => (
        <option key={lake.glId} value={lake.glId}>
          {lakeLabel(lake)}
        </option>
      ))}
    </optgroup>
  </>
);

const SummaryCard: React.FC<{ meta: LakeSummary; accentColor: string; slotLabel: string }> = ({
  meta,
  accentColor,
  slotLabel,
}) => (
  <section className="card stack-sm" style={{ borderTop: `3px solid ${accentColor}` }}>
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
      <div>
        <div className="panel-heading" style={{ marginBottom: "0.15rem" }}>
          {slotLabel}
        </div>
        <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{lakeLabel(meta)}</h2>
      </div>
      {meta.lowConfidence && (
        <span className="badge badge-lowconf">Low confidence area estimate</span>
      )}
    </div>

    <div className="kpi-grid">
      <div className="kpi-box">
        <div className="kpi-label">Basin / Sub-basin</div>
        <div className="kpi-value" style={{ fontSize: "0.9rem" }}>
          {meta.basin} / {meta.subBasin}
        </div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">Elevation</div>
        <div className="kpi-value">{fmtNum(meta.elevationM, 0, "m")}</div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">Inventory area</div>
        <div className="kpi-value">{fmtNum(meta.invAreaKm2, 3, "km²")}</div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">2019–25 median S2 area</div>
        <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
          {meta.medArea1925Km2 === null
            ? "Not available"
            : `${fmtNum(meta.medArea1925Km2, 3, "km²")}`}
        </div>
        <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }} className="tabular">
          Ratio vs inventory:{" "}
          {meta.areaRatio1925 === null ? "Not available" : `${meta.areaRatio1925.toFixed(2)}×`}
        </div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">Sep–Nov 2019→2025 delta</div>
        <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
          {fmtSigned(meta.sepNovDeltaKm2, 3, "km²")}
        </div>
        <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }} className="tabular">
          Months used: {meta.sepNov2019N}/3 → {meta.sepNov2025N}/3
        </div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">S2 coverage (2019–25)</div>
        <div className="kpi-value">{fmtNum(meta.s2CoveragePct1925, 1, "%")}</div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">LSTM mean score</div>
        <div className="kpi-value">{fmtNum(meta.lstmMeanScore, 3)}</div>
      </div>
      <div className="kpi-box">
        <div className="kpi-label">Seasonal mean score</div>
        <div className="kpi-value">{fmtNum(meta.seasonalMeanScore, 3)}</div>
      </div>
    </div>
  </section>
);

const FrameMetaCard: React.FC<{
  title: string;
  frame: ImageryFrame;
  stretch: { min: number; max: number; gamma: number };
  season: string;
}> = ({ title, frame, stretch, season }) => (
  <div className="kpi-box stack-sm">
    <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>{title}</div>
    <div className="imagery-meta tabular" style={{ marginTop: 0 }}>
      <span>Season: {season}</span>
      <span>
        Dates: {frame.firstSceneDate ?? "Not available"} → {frame.lastSceneDate ?? "Not available"}
      </span>
      <span>Scenes: {frame.sceneCount}</span>
      <span>Valid pixels: {frame.validPixelPct.toFixed(1)}%</span>
      <span>
        Fixed stretch: {stretch.min}–{stretch.max} (γ {stretch.gamma})
      </span>
    </div>
  </div>
);

export const ComparePage: React.FC<{
  index: DataIndex;
  geoJson: LakeFeatureCollection;
  imagery: ImageryManifest;
}> = ({ index, geoJson, imagery }) => {
  const [activeTab, setActiveTab] = useState<TabKey>("all-lakes");

  const { featured, others } = useMemo(() => {
    const f = index.lakes.filter((l) => l.isFeatured);
    const o = index.lakes.filter((l) => !l.isFeatured);
    return { featured: f, others: o };
  }, [index.lakes]);

  // All Lakes tab state
  const [allSearch, setAllSearch] = useState("");
  const [allBasin, setAllBasin] = useState("ALL");
  const [allConfFilter, setAllConfFilter] = useState<"ALL" | "HIGH" | "LOW">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("lstmMeanPct");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [scatterX, setScatterX] = useState<ScatterMetricKey>("lstmMeanPct");
  const [scatterY, setScatterY] = useState<ScatterMetricKey>("seasonalMeanPct");
  const [pickedScatterId, setPickedScatterId] = useState<string | null>(DEFAULT_LAKE_A);

  // Tab 1 state
  const [lakeAId, setLakeAId] = useState<string>(DEFAULT_LAKE_A);
  const [lakeBId, setLakeBId] = useState<string>(DEFAULT_LAKE_B);
  const lakeA = useLakeDetail(lakeAId);
  const lakeB = useLakeDetail(lakeBId);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "glId" || key === "basin" ? "asc" : "desc");
    }
  };

  const sortIndicator = (key: SortKey) =>
    sortKey === key ? (sortDir === "asc" ? " ▲" : " ▼") : "";

  const ariaSort = (key: SortKey): "ascending" | "descending" | "none" =>
    sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  const filteredSortedLakes = useMemo(() => {
    const q = allSearch.trim().toLowerCase();
    const list = index.lakes.filter((l) => {
      if (allBasin !== "ALL" && l.basin !== allBasin) return false;
      if (allConfFilter === "HIGH" && l.lowConfidence) return false;
      if (allConfFilter === "LOW" && !l.lowConfidence) return false;
      if (q) {
        const hay = `${l.glId} ${l.candidateName ?? ""} ${l.basin} ${l.subBasin}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const factor = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "glId") return a.glId.localeCompare(b.glId) * factor;
      if (sortKey === "basin") {
        const cmp = `${a.basin}/${a.subBasin}`.localeCompare(`${b.basin}/${b.subBasin}`);
        return cmp !== 0 ? cmp * factor : a.glId.localeCompare(b.glId);
      }
      const va = a[sortKey];
      const vb = b[sortKey];
      if (va === null && vb === null) return a.glId.localeCompare(b.glId);
      if (va === null) return 1;
      if (vb === null) return -1;
      return (va - vb) * factor || a.glId.localeCompare(b.glId);
    });
  }, [index.lakes, allSearch, allBasin, allConfFilter, sortKey, sortDir]);

  const scatterLakes = useMemo(
    () =>
      filteredSortedLakes.filter(
        (l) => l[scatterX] !== null && l[scatterY] !== null,
      ),
    [filteredSortedLakes, scatterX, scatterY],
  );

  const allLakesScatterOption: EChartsCoreOption = useMemo(() => {
    const xMeta = SCATTER_METRICS.find((m) => m.key === scatterX)!;
    const yMeta = SCATTER_METRICS.find((m) => m.key === scatterY)!;
    return {
      animation: false,
      grid: { left: 64, right: 24, top: 24, bottom: 48 },
      tooltip: {
        trigger: "item",
        formatter: (params: unknown) => {
          const p = params as { dataIndex?: number };
          const lake = scatterLakes[p.dataIndex ?? 0];
          if (!lake) return "";
          const xv = lake[scatterX] as number | null;
          const yv = lake[scatterY] as number | null;
          return [
            `<strong>${lakeLabel(lake)}</strong>`,
            `${lake.basin} · ${lake.subBasin} · ${lake.elevationM} m`,
            `${xMeta.label}: <strong>${fmtNum(xv, xMeta.digits, xMeta.unit)}</strong>`,
            `${yMeta.label}: <strong>${fmtNum(yv, yMeta.digits, yMeta.unit)}</strong>`,
            lake.lowConfidence ? "Low-confidence area estimate" : "Area within 2× inventory",
            "<em>Click dot to select for A/B compare</em>",
          ].join("<br/>");
        },
      },
      xAxis: {
        type: "value",
        name: `${xMeta.label} (${xMeta.unit})`,
        nameLocation: "middle",
        nameGap: 30,
        scale: true,
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      yAxis: {
        type: "value",
        name: `${yMeta.label} (${yMeta.unit})`,
        scale: true,
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          type: "scatter",
          cursor: "pointer",
          data: scatterLakes.map((l) => {
            const isA = l.glId === lakeAId;
            const isB = l.glId === lakeBId;
            const isPicked = l.glId === pickedScatterId;
            return {
              value: [l[scatterX] as number, l[scatterY] as number],
              symbolSize: isA || isB ? 13 : isPicked ? 11 : l.isFeatured ? 10 : 7,
              itemStyle: {
                color: l.lowConfidence ? "#b45309" : "#0f766e",
                opacity: isA || isB || isPicked ? 1 : 0.72,
                borderColor: isA
                  ? "#0f1f2e"
                  : isB
                    ? "#7c3a06"
                    : isPicked
                      ? "#14b8a6"
                      : "rgba(255,255,255,0.8)",
                borderWidth: isA || isB || isPicked ? 2.5 : 0.8,
              },
            };
          }),
        },
      ],
    };
  }, [scatterLakes, scatterX, scatterY, lakeAId, lakeBId, pickedScatterId]);

  const pickedScatterLake = useMemo(
    () => (pickedScatterId ? index.lakes.find((l) => l.glId === pickedScatterId) ?? null : null),
    [index.lakes, pickedScatterId],
  );

  // Tab 2 state
  const [twoYearLakeId, setTwoYearLakeId] = useState<string>(DEFAULT_LAKE_A);
  const [yearA, setYearA] = useState<number>(2019);
  const [yearB, setYearB] = useState<number>(2025);
  const [split, setSplit] = useState<number>(50);
  const [showOutline, setShowOutline] = useState<boolean>(true);
  const twoYearLake = useLakeDetail(twoYearLakeId);

  // Tab 3 state
  const [modelLakeId, setModelLakeId] = useState<string>(DEFAULT_LAKE_A);
  const modelLake = useLakeDetail(modelLakeId);

  const metaA = useMemo(() => index.lakes.find((l) => l.glId === lakeAId), [index.lakes, lakeAId]);
  const metaB = useMemo(() => index.lakes.find((l) => l.glId === lakeBId), [index.lakes, lakeBId]);
  const twoYearMeta = useMemo(
    () => index.lakes.find((l) => l.glId === twoYearLakeId),
    [index.lakes, twoYearLakeId],
  );
  const modelMeta = useMemo(
    () => index.lakes.find((l) => l.glId === modelLakeId),
    [index.lakes, modelLakeId],
  );

  const twoYearGeometry = useMemo(
    () => geoJson.features.find((f) => f.properties.glId === twoYearLakeId)?.geometry ?? null,
    [geoJson, twoYearLakeId],
  );

  const twoLakeCharts = useMemo(() => {
    if (!lakeA.detail || !lakeB.detail) return null;
    const a = lakeA.detail;
    const b = lakeB.detail;
    const nameA = lakeShortName(a.meta);
    const nameB = lakeShortName(b.meta);
    const displayA = lakeAId === lakeBId ? `${nameA} (A)` : nameA;
    const displayB = lakeAId === lakeBId ? `${nameB} (B)` : nameB;

    const dates = unionDates(a.dates, b.dates).filter((d) => d >= TIMELINE_START);
    const scoreDates = unionDates(a.scoreDates, b.scoreDates);

    return {
      area: makeComparisonChart(
        dates,
        displayA,
        alignSeries(dates, a.dates, a.series.s2AreaKm2),
        displayB,
        alignSeries(dates, b.dates, b.series.s2AreaKm2),
        "km²",
        3,
        "km²",
        true,
      ),
      ndwi: makeComparisonChart(
        dates,
        displayA,
        alignSeries(dates, a.dates, a.series.s2Ndwi),
        displayB,
        alignSeries(dates, b.dates, b.series.s2Ndwi),
        "NDWI",
        3,
        "",
      ),
      vv: makeComparisonChart(
        dates,
        displayA,
        alignSeries(dates, a.dates, a.series.s1VvMean),
        displayB,
        alignSeries(dates, b.dates, b.series.s1VvMean),
        "dB",
        2,
        "dB",
      ),
      precip: makeComparisonChart(
        dates,
        displayA,
        alignSeries(dates, a.dates, a.series.gpmPrecipMm),
        displayB,
        alignSeries(dates, b.dates, b.series.gpmPrecipMm),
        "mm/mo",
        1,
        "mm",
        true,
      ),
      temp: makeComparisonChart(
        dates,
        displayA,
        alignSeries(dates, a.dates, a.series.era5TempC),
        displayB,
        alignSeries(dates, b.dates, b.series.era5TempC),
        "°C",
        1,
        "°C",
      ),
      lstm: makeComparisonChart(
        scoreDates,
        displayA,
        alignSeries(scoreDates, a.scoreDates, a.scores.lstmScore),
        displayB,
        alignSeries(scoreDates, b.scoreDates, b.scores.lstmScore),
        "LSTM MSE",
        4,
        "",
        true,
      ),
      seasonal: makeComparisonChart(
        scoreDates,
        displayA,
        alignSeries(scoreDates, a.scoreDates, a.scores.seasonalScore),
        displayB,
        alignSeries(scoreDates, b.scoreDates, b.scores.seasonalScore),
        "Seasonal",
        4,
        "",
        true,
      ),
    };
  }, [lakeA.detail, lakeB.detail, lakeAId, lakeBId]);

  const modelCharts = useMemo(() => {
    if (!modelLake.detail) return null;
    const { scoreDates, scores } = modelLake.detail;

    const dualOption: EChartsCoreOption = {
      animation: false,
      grid: { left: 60, right: 60, top: 34, bottom: 32 },
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { axisValue?: string; dataIndex?: number } | undefined;
          const dt = first?.axisValue ?? "";
          const i = first?.dataIndex ?? 0;
          return [
            `<strong>${dt}</strong>`,
            `<span style="color:${COLOR_A}">●</span> LSTM MSE (left axis): ${fmtNum(scores.lstmScore[i], 4)}`,
            `<span style="color:${COLOR_B}">■</span> Seasonal squared z-diff (right axis): ${fmtNum(scores.seasonalScore[i], 4)}`,
          ].join("<br/>");
        },
      },
      xAxis: { type: "category", data: scoreDates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: [
        {
          type: "value",
          name: "LSTM MSE",
          min: 0,
          nameTextStyle: { fontSize: 11, color: COLOR_A },
          axisLabel: { fontSize: 11, color: COLOR_A },
          splitLine: { lineStyle: { color: "#e5edf2" } },
        },
        {
          type: "value",
          name: "Seasonal",
          min: 0,
          nameTextStyle: { fontSize: 11, color: COLOR_B },
          axisLabel: { fontSize: 11, color: COLOR_B },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "LSTM score (left axis)",
          type: "line",
          yAxisIndex: 0,
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: COLOR_A },
          lineStyle: { width: 2, color: COLOR_A },
          data: scores.lstmScore,
        },
        {
          name: "Seasonal score (right axis)",
          type: "line",
          yAxisIndex: 1,
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: COLOR_B },
          lineStyle: { width: 2, color: COLOR_B, type: "dashed" },
          data: scores.seasonalScore,
        },
      ],
    };

    const lstmErrOption: EChartsCoreOption = {
      animation: false,
      grid: { left: 60, right: 18, top: 38, bottom: 32 },
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { axisValue?: string; dataIndex?: number } | undefined;
          const dt = first?.axisValue ?? "";
          const i = first?.dataIndex ?? 0;
          return [
            `<strong>${dt}</strong>`,
            `<span style="color:${COLOR_A}">■</span> NDWI sq. error: ${fmtNum(scores.lstmErrNdwi[i], 4)}`,
            `<span style="color:${COLOR_B}">■</span> Water area sq. error: ${fmtNum(scores.lstmErrArea[i], 4)}`,
            `<span style="color:${COLOR_VV}">■</span> S1 VV sq. error: ${fmtNum(scores.lstmErrVv[i], 4)}`,
            `<span style="color:${COLOR_VH}">■</span> S1 VH sq. error: ${fmtNum(scores.lstmErrVh[i], 4)}`,
          ].join("<br/>");
        },
      },
      xAxis: { type: "category", data: scoreDates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "Sq. error",
        min: 0,
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "NDWI",
          type: "bar",
          stack: "lstm-err",
          itemStyle: { color: COLOR_A },
          data: scores.lstmErrNdwi,
        },
        {
          name: "Water area",
          type: "bar",
          stack: "lstm-err",
          itemStyle: { color: COLOR_B },
          data: scores.lstmErrArea,
        },
        {
          name: "S1 VV",
          type: "bar",
          stack: "lstm-err",
          itemStyle: { color: COLOR_VV },
          data: scores.lstmErrVv,
        },
        {
          name: "S1 VH",
          type: "bar",
          stack: "lstm-err",
          itemStyle: { color: COLOR_VH },
          data: scores.lstmErrVh,
        },
      ],
    };

    const seasonalDiffOption: EChartsCoreOption = {
      animation: false,
      grid: { left: 60, right: 18, top: 38, bottom: 32 },
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { axisValue?: string; dataIndex?: number } | undefined;
          const dt = first?.axisValue ?? "";
          const i = first?.dataIndex ?? 0;
          return [
            `<strong>${dt}</strong>`,
            `<span style="color:${COLOR_A}">■</span> Signed NDWI z-diff: ${fmtSigned(scores.signedNdwiDiff[i], 3)}`,
            `<span style="color:${COLOR_B}">■</span> Signed area z-diff: ${fmtSigned(scores.signedAreaDiff[i], 3)}`,
          ].join("<br/>");
        },
      },
      xAxis: { type: "category", data: scoreDates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "Signed z-diff",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "Signed NDWI diff",
          type: "bar",
          itemStyle: { color: COLOR_A },
          data: scores.signedNdwiDiff,
          markLine: {
            symbol: "none",
            silent: true,
            label: { show: false },
            lineStyle: { color: "#5a6d7e", width: 1, type: "solid" },
            data: [{ yAxis: 0 }],
          },
        },
        {
          name: "Signed area diff",
          type: "bar",
          itemStyle: { color: COLOR_B },
          data: scores.signedAreaDiff,
        },
      ],
    };

    return { dualOption, lstmErrOption, seasonalDiffOption };
  }, [modelLake.detail]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;
    else return;
    e.preventDefault();
    const target = TABS[nextIdx];
    setActiveTab(target.key);
    document.getElementById(`tab-${target.key}`)?.focus();
  };

  // Tab 2 derived imagery & annual table summary
  const lakeImagery = imagery.lakes[twoYearLakeId];
  const frameA = lakeImagery?.frames[String(yearA)];
  const frameB = lakeImagery?.frames[String(yearB)];
  const sepNovRows = (twoYearLake.detail?.sepNovAnnual ?? []).filter(
    (r) => r.year >= TIMELINE_START_YEAR,
  );
  const rowA = sepNovRows.find((r) => r.year === yearA);
  const rowB = sepNovRows.find((r) => r.year === yearB);
  const pairDiffKm2 =
    rowA?.medianAreaKm2 !== null &&
    rowA?.medianAreaKm2 !== undefined &&
    rowB?.medianAreaKm2 !== null &&
    rowB?.medianAreaKm2 !== undefined
      ? rowB.medianAreaKm2 - rowA.medianAreaKm2
      : null;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>Compare Lakes &amp; Years</h1>
          <p className="page-subtitle">
            Side-by-side lake histories on shared axes, Sep–Nov imagery swipe comparisons, and
            per-feature LSTM vs Seasonal diagnostics.
          </p>
        </div>
      </div>

      <div className="tabs-bar" role="tablist" aria-label="Comparison modes">
        {TABS.map((tab, idx) => (
          <button
            key={tab.key}
            id={`tab-${tab.key}`}
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === tab.key}
            aria-controls={`panel-${tab.key}`}
            tabIndex={activeTab === tab.key ? 0 : -1}
            onClick={() => setActiveTab(tab.key)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 0: ALL LAKES OVERVIEW */}
      {activeTab === "all-lakes" && (
        <div
          id="panel-all-lakes"
          role="tabpanel"
          aria-labelledby="tab-all-lakes"
          className="stack-md"
        >
          <section className="card stack-sm">
            <div className="three-col" style={{ alignItems: "end" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="all-lakes-search">Search all {index.lakeCount} lakes</label>
                <input
                  id="all-lakes-search"
                  type="search"
                  value={allSearch}
                  onChange={(e) => setAllSearch(e.target.value)}
                  placeholder="GL_ID, name, basin, or sub-basin"
                  autoComplete="off"
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="all-lakes-basin">Basin</label>
                <select
                  id="all-lakes-basin"
                  value={allBasin}
                  onChange={(e) => setAllBasin(e.target.value)}
                >
                  <option value="ALL">All basins ({index.basins.length})</option>
                  {index.basins.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="all-lakes-conf">Area confidence</label>
                <select
                  id="all-lakes-conf"
                  value={allConfFilter}
                  onChange={(e) => setAllConfFilter(e.target.value as "ALL" | "HIGH" | "LOW")}
                >
                  <option value="ALL">All lakes ({index.lakeCount})</option>
                  <option value="HIGH">
                    Within 2× inventory ({index.lakeCount - index.lowConfCount})
                  </option>
                  <option value="LOW">Low confidence only ({index.lowConfCount})</option>
                </select>
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ fontSize: "0.86rem", color: "var(--ink-muted)" }} className="tabular">
                Showing <strong>{filteredSortedLakes.length}</strong> of {index.lakeCount} lakes ·
                Current Two Lakes pair:{" "}
                <strong className="mono">{metaA ? lakeShortName(metaA) : lakeAId}</strong> vs{" "}
                <strong className="mono">{metaB ? lakeShortName(metaB) : lakeBId}</strong>
              </span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setActiveTab("two-lakes")}
                style={{ minBlockSize: "34px", padding: "0.3rem 0.75rem", fontSize: "0.84rem" }}
              >
                Compare A vs B →
              </button>
            </div>
          </section>

          <section className="card chart-card stack-sm">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: "0.75rem" }}>
              <div>
                <h2 style={{ margin: 0 }}>All-Lakes Scatter Comparison ({scatterLakes.length} plotted)</h2>
                <p className="chart-caption" style={{ margin: "0.15rem 0 0" }}>
                  Teal = area within 2× inventory · Amber = low-confidence area estimate · Dark ring = current Lake A / B.
                </p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                <div className="field" style={{ marginBottom: 0, minWidth: 190 }}>
                  <label htmlFor="scatter-x">X axis</label>
                  <select
                    id="scatter-x"
                    value={scatterX}
                    onChange={(e) => setScatterX(e.target.value as ScatterMetricKey)}
                  >
                    {SCATTER_METRICS.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ marginBottom: 0, minWidth: 190 }}>
                  <label htmlFor="scatter-y">Y axis</label>
                  <select
                    id="scatter-y"
                    value={scatterY}
                    onChange={(e) => setScatterY(e.target.value as ScatterMetricKey)}
                  >
                    {SCATTER_METRICS.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <LakeChart
              option={allLakesScatterOption}
              height={320}
              ariaLabel={`Scatter comparison of ${scatterLakes.length} glacial lakes`}
              onClickIndex={(idx) => {
                const lake = scatterLakes[idx];
                if (lake) setPickedScatterId(lake.glId);
              }}
            />

            {pickedScatterLake && (
              <div className="callout" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", padding: "0.55rem 0.85rem" }}>
                <div style={{ fontSize: "0.86rem" }}>
                  <strong>{lakeLabel(pickedScatterLake)}</strong>{" "}
                  <span style={{ color: "var(--ink-muted)" }}>
                    · {pickedScatterLake.subBasin} · {pickedScatterLake.elevationM} m ·{" "}
                    Inv: {fmtNum(pickedScatterLake.invAreaKm2, 3, "km²")} ·{" "}
                    LSTM: {fmtNum(pickedScatterLake.lstmMeanPct, 1, "pct")} ·{" "}
                    Seasonal: {fmtNum(pickedScatterLake.seasonalMeanPct, 1, "pct")}
                  </span>
                </div>
                <div className="chip-row">
                  <button
                    type="button"
                    className={`chip-btn ${lakeAId === pickedScatterLake.glId ? "active" : ""}`}
                    onClick={() => setLakeAId(pickedScatterLake.glId)}
                  >
                    Set A
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${lakeBId === pickedScatterLake.glId ? "active" : ""}`}
                    onClick={() => setLakeBId(pickedScatterLake.glId)}
                  >
                    Set B
                  </button>
                  <a
                    className="chip-btn"
                    href={`#/lake/${encodeURIComponent(pickedScatterLake.glId)}`}
                    style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                  >
                    Timeline →
                  </a>
                </div>
              </div>
            )}
          </section>

          <section className="card stack-sm" style={{ padding: "0.85rem 1rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                All-Lakes Comparison Table ({filteredSortedLakes.length} lakes)
              </h2>
              <span style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                Click any column header to sort · Scroll horizontally/vertically to inspect all rows
              </span>
            </div>

            <div className="table-wrapper" style={{ maxHeight: 540 }}>
              <table className="atlas-table">
                <thead>
                  <tr>
                    <th scope="col" aria-sort={ariaSort("glId")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("glId")}>
                        Lake{sortIndicator("glId")}
                      </button>
                    </th>
                    <th scope="col" aria-sort={ariaSort("basin")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("basin")}>
                        Basin / Sub-basin{sortIndicator("basin")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("elevationM")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("elevationM")}>
                        Elev. (m){sortIndicator("elevationM")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("invAreaKm2")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("invAreaKm2")}>
                        Inv. km²{sortIndicator("invAreaKm2")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("medArea1925Km2")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("medArea1925Km2")}>
                        S2 med. km²{sortIndicator("medArea1925Km2")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("areaRatio1925")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("areaRatio1925")}>
                        Ratio{sortIndicator("areaRatio1925")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("sepNovDeltaKm2")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("sepNovDeltaKm2")}>
                        Δ area km²{sortIndicator("sepNovDeltaKm2")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("s2CoveragePct1925")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("s2CoveragePct1925")}>
                        S2 cov. %{sortIndicator("s2CoveragePct1925")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("lstmMeanPct")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("lstmMeanPct")}>
                        LSTM pct{sortIndicator("lstmMeanPct")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("seasonalMeanPct")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("seasonalMeanPct")}>
                        Seas. pct{sortIndicator("seasonalMeanPct")}
                      </button>
                    </th>
                    <th scope="col" className="num" aria-sort={ariaSort("lstmHighMonths")}>
                      <button type="button" className="sort-th-btn" onClick={() => toggleSort("lstmHighMonths")}>
                        ≥90th mo{sortIndicator("lstmHighMonths")}
                      </button>
                    </th>
                    <th scope="col">Conf.</th>
                    <th scope="col">Compare</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSortedLakes.map((lake) => {
                    const isA = lake.glId === lakeAId;
                    const isB = lake.glId === lakeBId;
                    return (
                      <tr
                        key={lake.glId}
                        className={isA || isB ? "selected-row" : undefined}
                      >
                        <th scope="row" style={{ whiteSpace: "nowrap" }}>
                          <a href={`#/lake/${encodeURIComponent(lake.glId)}`} className="mono" style={{ color: "var(--accent)", textDecoration: "none", fontWeight: 600 }}>
                            {lake.glId}
                          </a>
                          {lake.candidateName && (
                            <div style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--ink-muted)" }}>
                              {lakeShortName(lake)}
                            </div>
                          )}
                        </th>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {lake.basin}
                          <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                            {lake.subBasin}
                          </div>
                        </td>
                        <td className="num">{lake.elevationM}</td>
                        <td className="num">{fmtNum(lake.invAreaKm2, 3)}</td>
                        <td className="num">{fmtNum(lake.medArea1925Km2, 3)}</td>
                        <td className="num">
                          {lake.areaRatio1925 === null ? "—" : `${lake.areaRatio1925.toFixed(2)}×`}
                        </td>
                        <td className="num">{fmtSigned(lake.sepNovDeltaKm2, 3)}</td>
                        <td className="num">{fmtNum(lake.s2CoveragePct1925, 1)}</td>
                        <td className="num">{fmtNum(lake.lstmMeanPct, 1)}</td>
                        <td className="num">{fmtNum(lake.seasonalMeanPct, 1)}</td>
                        <td className="num tabular">
                          {lake.lstmHighMonths} / {lake.seasonalHighMonths}
                        </td>
                        <td>
                          {lake.lowConfidence ? (
                            <span className="badge badge-lowconf" style={{ fontSize: "0.7rem" }}>
                              Low
                            </span>
                          ) : (
                            <span className="badge badge-high" style={{ fontSize: "0.7rem" }}>
                              OK
                            </span>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: "0.25rem" }}>
                            <button
                              type="button"
                              className={`row-act-btn ${isA ? "active" : ""}`}
                              onClick={() => setLakeAId(lake.glId)}
                              title={`Set ${lake.glId} as Lake A`}
                            >
                              A
                            </button>
                            <button
                              type="button"
                              className={`row-act-btn ${isB ? "active" : ""}`}
                              onClick={() => setLakeBId(lake.glId)}
                              title={`Set ${lake.glId} as Lake B`}
                            >
                              B
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 1: TWO LAKES */}
      {activeTab === "two-lakes" && (
        <div
          id="panel-two-lakes"
          role="tabpanel"
          aria-labelledby="tab-two-lakes"
          className="stack-md"
        >
          <section className="card">
            <div className="two-col">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="compare-lake-a">
                  Lake A <span style={{ color: COLOR_A }}>— solid teal</span>
                </label>
                <select
                  id="compare-lake-a"
                  value={lakeAId}
                  onChange={(e) => setLakeAId(e.target.value)}
                >
                  <LakeOptions featured={featured} others={others} />
                </select>
                {metaA?.lowConfidence && (
                  <div style={{ marginTop: "0.35rem" }}>
                    <span className="badge badge-lowconf">Low confidence area estimate</span>
                  </div>
                )}
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="compare-lake-b">
                  Lake B <span style={{ color: COLOR_B }}>- - dashed amber</span>
                </label>
                <select
                  id="compare-lake-b"
                  value={lakeBId}
                  onChange={(e) => setLakeBId(e.target.value)}
                >
                  <LakeOptions featured={featured} others={others} />
                </select>
                {metaB?.lowConfidence && (
                  <div style={{ marginTop: "0.35rem" }}>
                    <span className="badge badge-lowconf">Low confidence area estimate</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          {(lakeA.error || lakeB.error) && (
            <div className="callout callout-warn" role="alert">
              Could not load selected lakes: {lakeA.error ?? lakeB.error}
            </div>
          )}

          {metaA && metaB && (
            <div className="two-col">
              <SummaryCard meta={metaA} accentColor={COLOR_A} slotLabel="Lake A" />
              <SummaryCard meta={metaB} accentColor={COLOR_B} slotLabel="Lake B" />
            </div>
          )}

          {!twoLakeCharts && !lakeA.error && !lakeB.error && (
            <p className="page-subtitle">Loading monthly series for both lakes…</p>
          )}

          {twoLakeCharts && (
            <>
              <div className="callout">
                All paired charts below share identical Y-axis min/max bounds (combined finite range
                with 8% padding) and blank gaps for missing months. LSTM MSE and Seasonal scores
                remain on separate charts because their raw scales differ.
              </div>

              <div className="charts-grid">
                <section className="card chart-card">
                  <h2>Water area (S2_water_area_km2, km²)</h2>
                  <p className="chart-caption">
                    Monthly Sentinel-2 estimated open-water area (2019–2025), shared Y-axis scale.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.area}
                    height={250}
                    group="compare-two-series"
                    ariaLabel="Comparison of monthly Sentinel-2 estimated water area for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card">
                  <h2>NDWI (S2_NDWI_mean)</h2>
                  <p className="chart-caption">
                    Monthly mean Normalized Difference Water Index (2019–2025), shared Y-axis scale.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.ndwi}
                    height={250}
                    group="compare-two-series"
                    ariaLabel="Comparison of monthly Sentinel-2 NDWI mean for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card">
                  <h2>Sentinel-1 VV mean (dB)</h2>
                  <p className="chart-caption">
                    Monthly radar backscatter intensity (2019–2025), shared Y-axis scale.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.vv}
                    height={250}
                    group="compare-two-series"
                    ariaLabel="Comparison of monthly Sentinel-1 VV mean backscatter for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card">
                  <h2>GPM precipitation (mm/month)</h2>
                  <p className="chart-caption">
                    Monthly precipitation totals (2019–2025), shared Y-axis scale.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.precip}
                    height={250}
                    group="compare-two-series"
                    ariaLabel="Comparison of monthly GPM precipitation for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card">
                  <h2>ERA5 air temperature (°C)</h2>
                  <p className="chart-caption">
                    Monthly mean air temperature (2019–2025), shared Y-axis scale.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.temp}
                    height={250}
                    group="compare-two-series"
                    ariaLabel="Comparison of monthly ERA5 air temperature for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card">
                  <h2>LSTM score (2019–2025)</h2>
                  <p className="chart-caption">
                    Raw reconstruction MSE vs each lake&apos;s own sequence history, shared Y-axis
                    scale. Not flood probability.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.lstm}
                    height={250}
                    group="compare-two-scores"
                    ariaLabel="Comparison of monthly LSTM anomaly scores for Lake A and Lake B"
                  />
                </section>

                <section className="card chart-card" style={{ gridColumn: "1 / -1" }}>
                  <h2>Seasonal score (2019–2025)</h2>
                  <p className="chart-caption">
                    Raw seasonal squared z-difference vs each lake&apos;s own baseline, shared
                    Y-axis scale. Kept separate from LSTM MSE because scales differ.
                  </p>
                  <LakeChart
                    option={twoLakeCharts.seasonal}
                    height={250}
                    group="compare-two-scores"
                    ariaLabel="Comparison of monthly Seasonal anomaly scores for Lake A and Lake B"
                  />
                </section>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: ONE LAKE: TWO YEARS */}
      {activeTab === "two-years" && (
        <div
          id="panel-two-years"
          role="tabpanel"
          aria-labelledby="tab-two-years"
          className="stack-md"
        >
          <section className="card">
            <div className="three-col">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="two-year-lake">Lake</label>
                <select
                  id="two-year-lake"
                  value={twoYearLakeId}
                  onChange={(e) => setTwoYearLakeId(e.target.value)}
                >
                  <LakeOptions featured={featured} others={others} />
                </select>
                {twoYearMeta?.lowConfidence && (
                  <div style={{ marginTop: "0.35rem" }}>
                    <span className="badge badge-lowconf">Low confidence area estimate</span>
                  </div>
                )}
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="two-year-a">Year A (left / base image)</label>
                <select
                  id="two-year-a"
                  value={yearA}
                  onChange={(e) => setYearA(Number(e.target.value))}
                >
                  {IMAGERY_YEARS.map((y) => (
                    <option key={y} value={y}>
                      Sep–Nov {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="two-year-b">Year B (right / overlay image)</label>
                <select
                  id="two-year-b"
                  value={yearB}
                  onChange={(e) => setYearB(Number(e.target.value))}
                >
                  {IMAGERY_YEARS.map((y) => (
                    <option key={y} value={y}>
                      Sep–Nov {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="card stack-sm">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.08rem" }}>
                Sentinel-2 Sep–Nov Swipe Comparison:{" "}
                {twoYearMeta ? lakeLabel(twoYearMeta) : twoYearLakeId}
              </h2>
              {lakeImagery && frameA && frameB && (
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.86rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={showOutline}
                    onChange={(e) => setShowOutline(e.target.checked)}
                  />
                  <span>Inventory outline</span>
                </label>
              )}
            </div>

            {lakeImagery && frameA && frameB ? (
              <>
                <div
                  className="swipe-wrap"
                  style={{ aspectRatio: `${lakeImagery.width} / ${lakeImagery.height}` }}
                >
                  <img
                    src={`./${frameA.url}`}
                    alt={`Sentinel-2 true-color Sep–Nov ${yearA} median composite for ${twoYearMeta ? lakeLabel(twoYearMeta) : twoYearLakeId}`}
                    width={lakeImagery.width}
                    height={lakeImagery.height}
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                  />
                  <div
                    className="swipe-after"
                    style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                  >
                    <img
                      src={`./${frameB.url}`}
                      alt={`Sentinel-2 true-color Sep–Nov ${yearB} median composite for ${twoYearMeta ? lakeLabel(twoYearMeta) : twoYearLakeId}`}
                      width={lakeImagery.width}
                      height={lakeImagery.height}
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  </div>
                  {showOutline && (
                    <PolygonSvgOverlay
                      geometry={twoYearGeometry}
                      bounds={lakeImagery.bounds}
                      width={lakeImagery.width}
                      height={lakeImagery.height}
                    />
                  )}
                  <div
                    className="swipe-divider"
                    style={{ left: `${split}%`, transform: "translateX(-50%)" }}
                    aria-hidden="true"
                  />
                  <span className="swipe-tag left">Sep–Nov {yearA}</span>
                  <span className="swipe-tag right">Sep–Nov {yearB}</span>
                </div>

                <div style={{ maxWidth: 680, width: "100%", marginInline: "auto" }}>
                  <label
                    htmlFor="swipe-slider"
                    style={{ display: "flex", justifyContent: "space-between", fontSize: "0.86rem", fontWeight: 600 }}
                  >
                    <span>Swipe divider position</span>
                    <span className="mono tabular">
                      {split}% ({yearA} | {yearB})
                    </span>
                  </label>
                  <input
                    id="swipe-slider"
                    type="range"
                    className="atlas-slider"
                    min={0}
                    max={100}
                    value={split}
                    onChange={(e) => setSplit(Number(e.target.value))}
                    aria-valuetext={`${split}% Sep–Nov ${yearA} visible on left, ${100 - split}% Sep–Nov ${yearB} visible on right`}
                    style={
                      {
                        "--control-value": split,
                        "--attr-min": 0,
                        "--attr-max": 100,
                      } as React.CSSProperties
                    }
                  />
                </div>

                {twoYearLakeId === DEFAULT_LAKE_A && (yearA === 2025 || yearB === 2025) && (
                  <p className="callout callout-warn" style={{ margin: 0, fontSize: "0.86rem" }}>
                    Snow cover note: In the Sep–Nov 2025 composite for {DEFAULT_LAKE_A} (fixed
                    stretch {lakeImagery.stretch.min}–{lakeImagery.stretch.max}), heavy bright-white
                    snow cover reduces visible open water. Lower apparent water area reflects
                    surface obscuring rather than confirmed physical lake shrinkage.
                  </p>
                )}

                <div className="two-col">
                  <FrameMetaCard
                    title={`Year A: Sep–Nov ${yearA}`}
                    frame={frameA}
                    stretch={lakeImagery.stretch}
                    season={lakeImagery.season}
                  />
                  <FrameMetaCard
                    title={`Year B: Sep–Nov ${yearB}`}
                    frame={frameB}
                    stretch={lakeImagery.stretch}
                    season={lakeImagery.season}
                  />
                </div>
              </>
            ) : (
              <div className="callout" role="status">
                <strong>Offline Sep–Nov imagery: Not available</strong>
                <p style={{ margin: "0.3rem 0 0" }}>
                  Only the 3 featured lakes have exported offline Sentinel-2 Sep–Nov imagery
                  (2019–2025):{" "}
                  {featured.map((l) => lakeShortName(l)).join(", ")}. The Sep–Nov estimated area
                  table below remains available for all 494 lakes.
                </p>
              </div>
            )}
          </section>

          <section className="card stack-sm">
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
              Sep–Nov Annual Median Estimated Area (Change in Estimated Area)
            </h2>
            {twoYearLake.error && (
              <div className="callout callout-warn" role="alert">
                Could not load annual summary for {twoYearLakeId}: {twoYearLake.error}
              </div>
            )}
            {!twoYearLake.detail && !twoYearLake.error && (
              <p className="page-subtitle">Loading annual Sep–Nov estimates…</p>
            )}
            {twoYearLake.detail && (
              <>
                <p className="chart-caption" style={{ margin: 0 }}>
                  Selected comparison ({yearA} → {yearB}) change in estimated area:{" "}
                  <strong className="tabular">{fmtSigned(pairDiffKm2, 3, "km²")}</strong> (
                  {rowA ? `${rowA.monthsUsed}/${rowA.maxMonths}` : "0/3"} mo →{" "}
                  {rowB ? `${rowB.monthsUsed}/${rowB.maxMonths}` : "0/3"} mo). This reports the{" "}
                  <em>change in estimated area</em> from Sentinel-2 NDWI observations and can be
                  affected by cloud gaps, snow, or ice cover rather than confirmed physical change.
                </p>
                <div className="table-wrapper">
                  <table className="atlas-table">
                    <caption>
                      Sep–Nov median estimated water area for {lakeLabel(twoYearLake.detail.meta)}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Year</th>
                        <th scope="col" className="num">
                          Median estimated area (km²)
                        </th>
                        <th scope="col" className="num">
                          Months used
                        </th>
                        <th scope="col" className="num">
                          Change in estimated area vs {yearA} (km²)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sepNovRows.map((row) => {
                        const isSelected = row.year === yearA || row.year === yearB;
                        const diff =
                          rowA?.medianAreaKm2 !== null &&
                          rowA?.medianAreaKm2 !== undefined &&
                          row.medianAreaKm2 !== null
                            ? row.medianAreaKm2 - rowA.medianAreaKm2
                            : null;
                        return (
                          <tr key={row.year} className={isSelected ? "selected-row" : undefined}>
                            <th scope="row" className="tabular">
                              Sep–Nov {row.year}
                              {row.year === yearA ? " (Year A)" : ""}
                              {row.year === yearB ? " (Year B)" : ""}
                            </th>
                            <td className="num">{fmtNum(row.medianAreaKm2, 3)}</td>
                            <td className="num tabular">
                              {row.monthsUsed}/{row.maxMonths}
                            </td>
                            <td className="num">
                              {row.year === yearA
                                ? rowA?.medianAreaKm2 !== null && rowA?.medianAreaKm2 !== undefined
                                  ? "0.000 (baseline)"
                                  : "Not available"
                                : fmtSigned(diff, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: LSTM VS SEASONAL */}
      {activeTab === "models" && (
        <div
          id="panel-models"
          role="tabpanel"
          aria-labelledby="tab-models"
          className="stack-md"
        >
          <section className="card">
            <div className="two-col" style={{ alignItems: "end" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="model-lake">Lake (all 494 lakes available)</label>
                <select
                  id="model-lake"
                  value={modelLakeId}
                  onChange={(e) => setModelLakeId(e.target.value)}
                >
                  <LakeOptions featured={featured} others={others} />
                </select>
              </div>
              {modelMeta && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                  <span className="badge badge-neutral tabular">
                    LSTM mean: {fmtNum(modelMeta.lstmMeanScore, 3)}
                  </span>
                  <span className="badge badge-neutral tabular">
                    Seasonal mean: {fmtNum(modelMeta.seasonalMeanScore, 3)}
                  </span>
                  {modelMeta.lowConfidence && (
                    <span className="badge badge-lowconf">Low confidence area estimate</span>
                  )}
                </div>
              )}
            </div>
          </section>

          <div className="callout callout-warn">
            <strong>Scale &amp; interpretation note:</strong> Raw LSTM reconstruction MSE and
            Seasonal squared z-difference use <strong>different scales</strong> and cannot be
            compared numerically on a single Y-axis. Both measure{" "}
            <strong>unusual behavior relative to the lake&apos;s own history</strong> — NOT flood
            probability.
          </div>

          {modelLake.error && (
            <div className="callout callout-warn" role="alert">
              Could not load model scores for {modelLakeId}: {modelLake.error}
            </div>
          )}

          {!modelCharts && !modelLake.error && (
            <p className="page-subtitle">Loading model diagnostics for {modelLakeId}…</p>
          )}

          {modelCharts && (
            <div className="stack-md">
              <section className="card chart-card">
                <h2>LSTM Score vs Seasonal Score (Dual Separate Axes, 2019–2025)</h2>
                <p className="chart-caption">
                  Left axis (teal solid): LSTM reconstruction MSE. Right axis (amber dashed):
                  Seasonal squared z-difference. Missing months remain blank gaps.
                </p>
                <LakeChart
                  option={modelCharts.dualOption}
                  height={280}
                  group="compare-model-scores"
                  ariaLabel="Dual separate-axis comparison of LSTM reconstruction MSE and Seasonal squared z-difference"
                />
              </section>

              <div className="charts-grid">
                <section className="card chart-card">
                  <h2>LSTM Per-Feature Squared Errors (2019–2025)</h2>
                  <p className="chart-caption">
                    Stacked monthly squared errors across NDWI, water area, Sentinel-1 VV, and
                    Sentinel-1 VH so you can inspect which satellite feature drove each spike.
                  </p>
                  <LakeChart
                    option={modelCharts.lstmErrOption}
                    height={280}
                    group="compare-model-scores"
                    ariaLabel="Stacked bar chart of per-feature LSTM squared errors for NDWI, water area, Sentinel-1 VV, and Sentinel-1 VH"
                  />
                </section>

                <section className="card chart-card">
                  <h2>Seasonal Signed S2 Differences (2019–2025)</h2>
                  <p className="chart-caption">
                    Signed monthly departures relative to each lake&apos;s seasonal baseline for
                    NDWI and estimated water area. Positive values sit above the baseline; negative
                    values sit below.
                  </p>
                  <LakeChart
                    option={modelCharts.seasonalDiffOption}
                    height={280}
                    group="compare-model-scores"
                    ariaLabel="Grouped bar chart of Seasonal signed Sentinel-2 NDWI and water area differences"
                  />
                </section>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
