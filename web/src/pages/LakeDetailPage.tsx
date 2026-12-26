import React, { useEffect, useMemo, useState } from "react";
import type { EChartsCoreOption } from "echarts";
import { LAKE_TYPE_LABELS, fmtNum, lakeLabel, lakeShortName, loadLake } from "../data";
import type {
  DataIndex,
  ImageryManifest,
  LakeDetail,
  LakeFeatureCollection,
} from "../types";
import { ImageryFrame } from "../components/ImageryFrame";
import { LakeChart } from "../components/LakeChart";

const TIMELINE_START = "2019-01";
const TIMELINE_START_YEAR = 2019;
const DEFAULT_DATE = "2023-10";

function sliceLakeFrom2019(detail: LakeDetail): LakeDetail {
  const startIdx = detail.dates.findIndex((dt) => dt >= TIMELINE_START);
  const from = startIdx >= 0 ? startIdx : detail.dates.length;
  return {
    ...detail,
    dates: detail.dates.slice(from),
    series: {
      s2AreaKm2: detail.series.s2AreaKm2.slice(from),
      s2Ndwi: detail.series.s2Ndwi.slice(from),
      s1VvMean: detail.series.s1VvMean.slice(from),
      s1VhMean: detail.series.s1VhMean.slice(from),
      s1AreaKm2: detail.series.s1AreaKm2.slice(from),
      gpmPrecipMm: detail.series.gpmPrecipMm.slice(from),
      era5TempC: detail.series.era5TempC.slice(from),
      lstDayC: detail.series.lstDayC.slice(from),
      lstNightC: detail.series.lstNightC.slice(from),
    },
    sepNovAnnual: detail.sepNovAnnual.filter((r) => r.year >= TIMELINE_START_YEAR),
  };
}

interface LakeDetailPageProps {
  glId: string;
  index: DataIndex;
  geoJson: LakeFeatureCollection;
  imagery: ImageryManifest;
  onPickLake: (glId: string) => void;
}

export const LakeDetailPage: React.FC<LakeDetailPageProps> = ({
  glId,
  index,
  geoJson,
  imagery,
  onPickLake,
}) => {
  const [detail, setDetail] = useState<LakeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [monthIdx, setMonthIdx] = useState<number>(57); // 2023-10 default (within 2019–2025)
  const [playing, setPlaying] = useState(false);
  const [showOutline, setShowOutline] = useState(true);

  useEffect(() => {
    let active = true;
    setError(null);
    setPlaying(false);
    loadLake(glId)
      .then((d) => {
        if (!active) return;
        const trimmed = sliceLakeFrom2019(d);
        const defaultIdx = trimmed.dates.indexOf(DEFAULT_DATE);
        setDetail(trimmed);
        setMonthIdx(defaultIdx >= 0 ? defaultIdx : Math.max(0, trimmed.dates.length - 1));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [glId]);

  useEffect(() => {
    if (!playing || !detail) return;
    const id = window.setInterval(() => {
      setMonthIdx((prev) => {
        if (prev >= detail.dates.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [playing, detail]);

  const geometry = useMemo(() => {
    return geoJson.features.find((f) => f.properties.glId === glId)?.geometry ?? null;
  }, [geoJson, glId]);

  const currentDate = detail?.dates[monthIdx] ?? "2023-10";
  const currentYear = Number(currentDate.slice(0, 4));
  const scoreIdx = detail ? detail.scoreDates.indexOf(currentDate) : -1;

  const charts = useMemo(() => {
    if (!detail) return null;
    const { dates, series, scoreDates, scores, sepNovAnnual, meta } = detail;

    const baseGrid = { left: 56, right: 18, top: 28, bottom: 32 };
    const cursorLine = {
      symbol: "none",
      silent: true,
      lineStyle: { color: "#b45309", width: 2, type: "dashed" as const },
      label: { show: false },
      data: [{ xAxis: currentDate }],
    };

    const scoreCursor =
      scoreIdx >= 0
        ? {
            symbol: "none",
            silent: true,
            lineStyle: { color: "#b45309", width: 2, type: "dashed" as const },
            label: { show: false },
            data: [{ xAxis: currentDate }],
          }
        : undefined;

    // 1. Water area + inventory reference + Sep-Nov annual median
    const sepNovMap = new Map<string, { val: number | null; n: number }>();
    for (const p of sepNovAnnual) {
      sepNovMap.set(`${p.year}-10`, { val: p.medianAreaKm2, n: p.monthsUsed });
    }
    const areaOption: EChartsCoreOption = {
      animation: false,
      grid: baseGrid,
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { axisValue?: string; dataIndex?: number } | undefined;
          const dt = first?.axisValue ?? "";
          const i = first?.dataIndex ?? 0;
          const sn = sepNovMap.get(dt);
          return [
            `<strong>${dt}</strong>`,
            `Est. S2 area: ${fmtNum(series.s2AreaKm2[i], 3, "km²")}`,
            `Inventory ref: ${fmtNum(meta.invAreaKm2, 3, "km²")}`,
            sn ? `Sep–Nov median: ${fmtNum(sn.val, 3, "km²")} (${sn.n}/3 mo)` : "",
          ]
            .filter(Boolean)
            .join("<br/>");
        },
      },
      xAxis: { type: "category", data: dates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "km²",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "S2 est. area",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#0f766e" },
          lineStyle: { width: 2, color: "#0f766e" },
          data: series.s2AreaKm2,
          markLine: {
            symbol: "none",
            silent: true,
            data: [
              {
                yAxis: meta.invAreaKm2,
                lineStyle: { color: "#425466", type: "dotted", width: 1.5 },
                label: {
                  formatter: `Inv ${meta.invAreaKm2.toFixed(2)} km²`,
                  position: "insideEndTop",
                  fontSize: 10,
                  color: "#425466",
                },
              },
              { xAxis: currentDate, lineStyle: { color: "#b45309", width: 2, type: "dashed" }, label: { show: false } },
            ],
          },
        },
        {
          name: "Sep–Nov median",
          type: "scatter",
          symbolSize: 8,
          itemStyle: { color: "#b45309" },
          data: dates.map((dt) => sepNovMap.get(dt)?.val ?? null),
        },
      ],
    };

    // 2. NDWI
    const ndwiOption: EChartsCoreOption = {
      animation: false,
      grid: baseGrid,
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: dates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "NDWI",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "S2 NDWI mean",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#1e5f74" },
          lineStyle: { width: 2, color: "#1e5f74" },
          data: series.s2Ndwi,
          markLine: cursorLine,
        },
      ],
    };

    // 3. Sentinel-1 VV/VH
    const s1Option: EChartsCoreOption = {
      animation: false,
      grid: baseGrid,
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: dates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "dB",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "VV mean (dB)",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#2b6cb0" },
          lineStyle: { width: 1.8, color: "#2b6cb0" },
          data: series.s1VvMean,
          markLine: cursorLine,
        },
        {
          name: "VH mean (dB)",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#5a6d7e" },
          lineStyle: { width: 1.8, color: "#5a6d7e" },
          data: series.s1VhMean,
        },
      ],
    };

    // 4. Precipitation
    const precipOption: EChartsCoreOption = {
      animation: false,
      grid: baseGrid,
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: dates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "mm",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "GPM precip (mm/mo)",
          type: "bar",
          itemStyle: { color: "#3b82a6" },
          data: series.gpmPrecipMm,
          markLine: cursorLine,
        },
      ],
    };

    // 5. Temperatures
    const tempOption: EChartsCoreOption = {
      animation: false,
      grid: baseGrid,
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: dates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: {
        type: "value",
        name: "°C",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "ERA5 air (°C)",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#0f766e" },
          lineStyle: { width: 1.8 },
          data: series.era5TempC,
          markLine: cursorLine,
        },
        {
          name: "LST Day (°C)",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#c2610c" },
          lineStyle: { width: 1.5, type: "dashed" },
          data: series.lstDayC,
        },
        {
          name: "LST Night (°C)",
          type: "line",
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#1e3a5f" },
          lineStyle: { width: 1.5, type: "dotted" },
          data: series.lstNightC,
        },
      ],
    };

    // 6. Both anomaly scores (separate y-axes — raw scales are NOT equivalent!)
    const scoreOption: EChartsCoreOption = {
      animation: false,
      grid: { left: 56, right: 56, top: 32, bottom: 32 },
      legend: { top: 0, textStyle: { fontSize: 11, color: "#425466" } },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: scoreDates, axisLabel: { fontSize: 11, color: "#425466" } },
      yAxis: [
        {
          type: "value",
          name: "LSTM MSE",
          nameTextStyle: { fontSize: 10, color: "#0f766e" },
          axisLabel: { fontSize: 10, color: "#0f766e" },
          splitLine: { lineStyle: { color: "#e5edf2" } },
        },
        {
          type: "value",
          name: "Seasonal",
          nameTextStyle: { fontSize: 10, color: "#b45309" },
          axisLabel: { fontSize: 10, color: "#b45309" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "LSTM score (2019–25)",
          type: "line",
          yAxisIndex: 0,
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#0f766e" },
          lineStyle: { width: 2 },
          data: scores.lstmScore,
          markLine: scoreCursor,
        },
        {
          name: "Seasonal score (2019–25)",
          type: "line",
          yAxisIndex: 1,
          connectNulls: false,
          showSymbol: false,
          itemStyle: { color: "#b45309" },
          lineStyle: { width: 1.8 },
          data: scores.seasonalScore,
        },
      ],
    };

    // Sep-Nov annual bar/line summary showing n/3 months
    const sepNovOption: EChartsCoreOption = {
      animation: false,
      grid: { left: 56, right: 18, top: 24, bottom: 36 },
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const p = items[0] as { dataIndex?: number } | undefined;
          const row = sepNovAnnual[p?.dataIndex ?? 0];
          if (!row) return "";
          return `Sep–Nov ${row.year}<br/>Median est. area: ${fmtNum(row.medianAreaKm2, 4, "km²")}<br/>Months used: ${row.monthsUsed} / 3`;
        },
      },
      xAxis: {
        type: "category",
        data: sepNovAnnual.map((r) => `${r.year}\n(${r.monthsUsed}/3)`),
        axisLabel: { fontSize: 10.5, color: "#425466", lineHeight: 14 },
      },
      yAxis: {
        type: "value",
        name: "km²",
        nameTextStyle: { fontSize: 11, color: "#425466" },
        axisLabel: { fontSize: 11, color: "#425466" },
        splitLine: { lineStyle: { color: "#e5edf2" } },
      },
      series: [
        {
          name: "Sep–Nov median",
          type: "bar",
          data: sepNovAnnual.map((r) => ({
            value: r.medianAreaKm2,
            itemStyle: {
              color: r.year === currentYear ? "#b45309" : r.year >= 2019 ? "#0f766e" : "#8aa2b5",
            },
          })),
        },
      ],
    };

    return { areaOption, ndwiOption, s1Option, precipOption, tempOption, scoreOption, sepNovOption };
  }, [detail, currentDate, currentYear, scoreIdx]);

  if (error) {
    return (
      <div className="page-container">
        <div className="callout callout-warn" role="alert">
          Could not load lake {glId}: {error}
        </div>
      </div>
    );
  }

  if (!detail || !charts) {
    return (
      <div className="page-container">
        <p className="page-subtitle">Loading time series for {glId}…</p>
      </div>
    );
  }

  const { meta, series, scores } = detail;
  const maxIdx = detail.dates.length - 1;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <a href="#/" style={{ fontSize: "0.86rem", color: "var(--accent)", fontWeight: 600 }}>
            ← Back to map
          </a>
          <h1 style={{ marginTop: "0.2rem" }}>{lakeLabel(meta)}</h1>
          <p className="page-subtitle tabular">
            {meta.basin} · {meta.subBasin} · {meta.elevationM} m ·{" "}
            {LAKE_TYPE_LABELS[meta.type] ?? meta.type} · Inventory area:{" "}
            <strong>{fmtNum(meta.invAreaKm2, 3, "km²")}</strong>
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
          {meta.lowConfidence ? (
            <span className="badge badge-lowconf">
              Low confidence area estimate ({fmtNum(meta.areaRatio1925, 2, "×")} inv.)
            </span>
          ) : (
            <span className="badge badge-high">
              Area ratio {fmtNum(meta.areaRatio1925, 2, "×")} inventory
            </span>
          )}
          <div className="chip-row" aria-label="Jump to featured lake">
            {index.featuredIds.map((fid) => {
              const l = index.lakes.find((x) => x.glId === fid)!;
              return (
                <button
                  key={fid}
                  type="button"
                  className={`chip-btn ${fid === glId ? "active" : ""}`}
                  onClick={() => onPickLake(fid)}
                >
                  {lakeShortName(l)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top row: imagery + current month KPI readout */}
      <div className="detail-top-grid">
        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem", gap: "0.5rem" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
              Sentinel-2 Sep–Nov Imagery ({currentYear})
            </h2>
            <label style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={showOutline}
                onChange={(e) => setShowOutline(e.target.checked)}
              />
              <span>Inventory outline</span>
            </label>
          </div>
          <ImageryFrame
            lakeImagery={imagery.lakes[glId]}
            year={currentYear}
            geometry={geometry}
            showOutline={showOutline}
            glId={glId}
            label={lakeLabel(meta)}
          />
          {glId === "GL086925E27898N" && currentYear === 2025 && (
            <p className="callout callout-warn" style={{ marginTop: "0.6rem", fontSize: "0.82rem" }}>
              Note: Heavy snow cover appears bright white in the Sep–Nov 2025 composite (fixed
              stretch 0–3500), which reduces visible open water and illustrates why single-year
              estimated area drops do not prove physical shrinkage.
            </p>
          )}
        </section>

        <section className="card stack-sm">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
              Selected month: <span className="mono tabular">{currentDate}</span>
            </h2>
            <span className="badge badge-neutral">
              {scoreIdx >= 0 ? "Scored window (2019–25)" : "Not in scored window"}
            </span>
          </div>

          <div className="kpi-grid">
            <div className="kpi-box">
              <div className="kpi-label">Est. S2 water area</div>
              <div className="kpi-value">{fmtNum(series.s2AreaKm2[monthIdx], 4, "km²")}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">S2 NDWI mean</div>
              <div className="kpi-value">{fmtNum(series.s2Ndwi[monthIdx], 3)}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">S1 VV / VH mean</div>
              <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
                {series.s1VvMean[monthIdx] === null || series.s1VhMean[monthIdx] === null
                  ? "Not available"
                  : `${series.s1VvMean[monthIdx]!.toFixed(1)} / ${series.s1VhMean[monthIdx]!.toFixed(1)} dB`}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">GPM precipitation</div>
              <div className="kpi-value">{fmtNum(series.gpmPrecipMm[monthIdx], 1, "mm")}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">ERA5 air temp</div>
              <div className="kpi-value">{fmtNum(series.era5TempC[monthIdx], 1, "°C")}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">MODIS LST Day / Night</div>
              <div className="kpi-value" style={{ fontSize: "0.95rem" }}>
                {`${series.lstDayC[monthIdx] !== null ? series.lstDayC[monthIdx]!.toFixed(1) : "N/A"} / ${series.lstNightC[monthIdx] !== null ? series.lstNightC[monthIdx]!.toFixed(1) : "N/A"} °C`}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">LSTM score (MSE)</div>
              <div className="kpi-value">
                {scoreIdx >= 0 ? fmtNum(scores.lstmScore[scoreIdx], 4) : "Not available"}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Seasonal score</div>
              <div className="kpi-value">
                {scoreIdx >= 0 ? fmtNum(scores.seasonalScore[scoreIdx], 4) : "Not available"}
              </div>
            </div>
          </div>

          <div className="callout" style={{ fontSize: "0.84rem" }}>
            Anomaly scores measure <strong>unusual behavior compared with this lake's own history</strong>{" "}
            — they are <strong>not</strong> flood probabilities. Raw LSTM and seasonal scores use
            different scales and are plotted on separate axes. Observation batch counts are hidden
            because they were aggregated over lake batches.
          </div>

          <div>
            <h3 style={{ margin: "0 0 0.2rem", fontSize: "0.95rem" }}>
              Change in estimated area: annual Sep–Nov median (months used shown)
            </h3>
            <LakeChart
              option={charts.sepNovOption}
              height={165}
              ariaLabel={`Annual Sep-Nov median estimated area bar chart for ${glId}`}
              onClickIndex={(i) => {
                const yr = detail.sepNovAnnual[i]?.year;
                const idx = detail.dates.indexOf(`${yr}-10`);
                if (idx >= 0) setMonthIdx(idx);
              }}
            />
          </div>
        </section>
      </div>

      {/* Sticky timeline slider */}
      <section className="timeline-bar" aria-label="Timeline playback controls">
        <div className="timeline-row">
          <button
            type="button"
            className="btn btn-primary"
            style={{ minWidth: 96 }}
            onClick={() => {
              if (monthIdx >= maxIdx) setMonthIdx(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>

          <div className="timeline-track-wrap">
            <label htmlFor="timeline-slider" className="visually-hidden">
              Select month between January 2019 and December 2025
            </label>
            <input
              id="timeline-slider"
              type="range"
              className="atlas-slider"
              min={0}
              max={maxIdx}
              step={1}
              value={monthIdx}
              aria-valuetext={`${currentDate}, ${scoreIdx >= 0 ? "scored window" : "not in scored window"}`}
              onChange={(e) => {
                setPlaying(false);
                setMonthIdx(Number(e.target.value));
              }}
              style={
                {
                  "--control-value": monthIdx,
                  "--attr-min": 0,
                  "--attr-max": maxIdx,
                } as React.CSSProperties
              }
            />
            <div className="timeline-ticks tabular">
              {[2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    const target = detail.dates.indexOf(`${y}-10`);
                    if (target >= 0) setMonthIdx(target);
                  }}
                  style={{
                    border: 0,
                    background: "transparent",
                    padding: "2px 4px",
                    font: "inherit",
                    fontSize: "0.78rem",
                    fontWeight: y === currentYear ? 700 : 500,
                    color: y === currentYear ? "var(--accent)" : "var(--ink-subtle)",
                    cursor: "pointer",
                  }}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>

          <span className="mono tabular" style={{ fontWeight: 700, minWidth: 74, textAlign: "right" }}>
            {currentDate}
          </span>
        </div>
      </section>

      {/* 6 synchronized charts (gaps stay blank — connectNulls: false) */}
      <div className="charts-grid">
        <section className="card chart-card">
          <h2>1. Estimated water area (km²)</h2>
          <p className="chart-caption">Missing months remain blank gaps. Dotted line = mapped inventory area.</p>
          <LakeChart
            option={charts.areaOption}
            group="lake-detail"
            ariaLabel={`Monthly estimated water area chart for ${glId}`}
            onClickIndex={(i) => setMonthIdx(i)}
          />
        </section>

        <section className="card chart-card">
          <h2>2. Sentinel-2 NDWI mean</h2>
          <p className="chart-caption">Unitless normalized difference water index (B3 − B8) / (B3 + B8).</p>
          <LakeChart
            option={charts.ndwiOption}
            group="lake-detail"
            ariaLabel={`Monthly NDWI chart for ${glId}`}
            onClickIndex={(i) => setMonthIdx(i)}
          />
        </section>

        <section className="card chart-card">
          <h2>3. Sentinel-1 SAR backscatter (dB)</h2>
          <p className="chart-caption">Monthly median VV and VH mean backscatter over the lake extraction zone.</p>
          <LakeChart
            option={charts.s1Option}
            group="lake-detail"
            ariaLabel={`Monthly Sentinel-1 VV and VH backscatter chart for ${glId}`}
            onClickIndex={(i) => setMonthIdx(i)}
          />
        </section>

        <section className="card chart-card">
          <h2>4. GPM IMERG precipitation (mm/month)</h2>
          <p className="chart-caption">Monthly accumulated precipitation over a 5 km buffer around the lake.</p>
          <LakeChart
            option={charts.precipOption}
            group="lake-detail"
            ariaLabel={`Monthly precipitation chart for ${glId}`}
            onClickIndex={(i) => setMonthIdx(i)}
          />
        </section>

        <section className="card chart-card">
          <h2>5. Temperature: ERA5 &amp; MODIS LST (°C)</h2>
          <p className="chart-caption">ERA5 air temperature at centroid; MODIS 8-day Day/Night LST over 5 km buffer.</p>
          <LakeChart
            option={charts.tempOption}
            group="lake-detail"
            ariaLabel={`Monthly temperature chart for ${glId}`}
            onClickIndex={(i) => setMonthIdx(i)}
          />
        </section>

        <section className="card chart-card">
          <h2>6. Anomaly scores: LSTM vs Seasonal (2019–2025)</h2>
          <p className="chart-caption">Separate y-axes (raw magnitudes differ). Unusual behavior ≠ flood probability.</p>
          <LakeChart
            option={charts.scoreOption}
            ariaLabel={`Anomaly score comparison chart for ${glId}`}
            onClickIndex={(i) => {
              const dt = detail.scoreDates[i];
              const idx = detail.dates.indexOf(dt);
              if (idx >= 0) setMonthIdx(idx);
            }}
          />
        </section>
      </div>
    </div>
  );
};
