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

type TabKey = "two-lakes" | "two-years" | "models";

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
  const [activeTab, setActiveTab] = useState<TabKey>("two-lakes");

  const { featured, others } = useMemo(() => {
    const f = index.lakes.filter((l) => l.isFeatured);
    const o = index.lakes.filter((l) => !l.isFeatured);
    return { featured: f, others: o };
  }, [index.lakes]);

  // Tab 1 state
  const [lakeAId, setLakeAId] = useState<string>(DEFAULT_LAKE_A);
  const [lakeBId, setLakeBId] = useState<string>(DEFAULT_LAKE_B);
  const lakeA = useLakeDetail(lakeAId);
  const lakeB = useLakeDetail(lakeBId);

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
