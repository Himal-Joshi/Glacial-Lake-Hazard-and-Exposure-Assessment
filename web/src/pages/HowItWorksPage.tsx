import React, { useMemo } from "react";
import type * as echarts from "echarts";
import { LakeChart } from "../components/LakeChart";
import type { DataIndex, ModelResults } from "../types";

function monthsInclusive([start, end]: [string, string]): number {
  const [sy, sm] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  return (ey - sy) * 12 + (em - sm) + 1;
}

function yearOf(ym: string): string {
  return ym.slice(0, 4);
}

function formatMethodShort(method: string, selectedName: string): string {
  if (method.toLowerCase().includes("seasonal")) return "Seasonal baseline";
  if (method.includes(selectedName)) return `LSTM ${selectedName} (selected)`;
  const m = method.match(/latent(\d+)_hidden(\d+)/);
  return m ? `LSTM latent${m[1]}_hidden${m[2]}` : method;
}

function formatModelLabel(name: string): string {
  if (name === "seasonal_naive_satellite_only") {
    return "Seasonal naive (satellite, 4 features)";
  }
  return name;
}

function formatPeriodLabel(
  period: string,
  scoreDateRange: [string, string],
): string {
  if (period === "all_common_months") {
    return `All common months (${yearOf(scoreDateRange[0])}–${yearOf(scoreDateRange[1])})`;
  }
  const match = period.match(/^year_(\d{4})$/);
  return match ? match[1] : period;
}

function formatPctDelta(pct: number | null): string {
  if (pct === null) return "—";
  if (pct === 0) return "Baseline";
  return pct > 0 ? `${pct.toFixed(2)}% lower` : `${Math.abs(pct).toFixed(2)}% higher`;
}

function formatFixed(val: number | null, digits: number): string {
  return val === null ? "—" : val.toFixed(digits);
}

interface HeldoutPivotRow {
  year: number;
  model: string;
  isSeasonal: boolean;
  mse7: number | null;
  valid7: number | null;
  mseSat4: number | null;
  validSat4: number | null;
  vsSeasonalPct: number | null;
}

export const HowItWorksPage: React.FC<{
  index: DataIndex;
  modelResults: ModelResults;
}> = ({ index, modelResults }) => {
  const arch = modelResults.selectedArchitecture;
  const totalMonths = monthsInclusive(index.dateRange);
  const totalRows = index.lakeCount * totalMonths;
  const scoreStartYear = Number(yearOf(index.scoreDateRange[0]));
  const scoreEndYear = Number(yearOf(index.scoreDateRange[1]));
  const scoreRows = index.modelHighlights.commonLakeMonths;
  const trainWindowsPerLake = 4 * 12 - arch.sequence_length + 1;
  const trainWindowsTotal = index.lakeCount * trainWindowsPerLake;

  const targetFeatures = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const row of modelResults.featureMetrics2023) {
      if (row.model === arch.name && !seen.has(row.feature)) {
        seen.add(row.feature);
        list.push(row.feature);
      }
    }
    return list;
  }, [modelResults.featureMetrics2023, arch.name]);

  const syntheticSummary = modelResults.syntheticComparisonSummary;
  const seasonalSynth = syntheticSummary.find((r) =>
    r.method.toLowerCase().includes("seasonal"),
  );
  const selectedSynth = syntheticSummary.find((r) =>
    r.method.includes(arch.name),
  );

  const reconRows = modelResults.reconstruction2023;
  const selectedRecon = reconRows.find((r) => r.name === arch.name);
  const seasonalRecon = reconRows.find((r) =>
    r.name.toLowerCase().includes("seasonal"),
  );

  const heldoutRows = useMemo<HeldoutPivotRow[]>(() => {
    const grouped = new Map<string, HeldoutPivotRow>();
    const seasonalByYear = new Map<number, number>();

    for (const entry of modelResults.heldout2024_2025) {
      const isSeasonal = entry.model.toLowerCase().includes("seasonal");
      if (
        isSeasonal &&
        entry.feature === "ALL_4_SATELLITE_FEATURES" &&
        entry.mse !== null
      ) {
        seasonalByYear.set(entry.year, entry.mse);
      }
      const key = `${entry.year}::${entry.model}`;
      let row = grouped.get(key);
      if (!row) {
        row = {
          year: entry.year,
          model: entry.model,
          isSeasonal,
          mse7: null,
          valid7: null,
          mseSat4: null,
          validSat4: null,
          vsSeasonalPct: null,
        };
        grouped.set(key, row);
      }
      if (entry.feature === "ALL_7_FEATURES") {
        row.mse7 = entry.mse;
        row.valid7 = entry.validElements;
      } else if (entry.feature === "ALL_4_SATELLITE_FEATURES") {
        row.mseSat4 = entry.mse;
        row.validSat4 = entry.validElements;
      }
    }

    const out = Array.from(grouped.values()).sort((a, b) => a.year - b.year);
    for (const row of out) {
      const base = seasonalByYear.get(row.year);
      if (row.isSeasonal) {
        row.vsSeasonalPct = 0;
      } else if (base && row.mseSat4 !== null) {
        row.vsSeasonalPct = ((base - row.mseSat4) / base) * 100;
      }
    }
    return out;
  }, [modelResults.heldout2024_2025]);

  const syntheticChartOption = useMemo<echarts.EChartsCoreOption>(() => {
    const nonSelectedColors = ["#14b8a6", "#64748b", "#94a3b8"];
    let nonSelectedIdx = 0;

    const categories = [
      "Point Anomaly",
      "Sudden Persistent",
      "Gradual Growth",
      "Composite\n(0.25 / 0.25 / 0.50)",
    ];

    const series: echarts.BarSeriesOption[] = syntheticSummary.map((row) => {
      const isSeasonal = row.method.toLowerCase().includes("seasonal");
      const isSelected = row.method.includes(arch.name);

      let color: string;
      if (isSeasonal) {
        color = "#b45309";
      } else if (isSelected) {
        color = "#0f766e";
      } else {
        color =
          nonSelectedColors[nonSelectedIdx % nonSelectedColors.length];
        nonSelectedIdx += 1;
      }

      return {
        name: formatMethodShort(row.method, arch.name),
        type: "bar",
        barMaxWidth: 42,
        barGap: "14%",
        data: [
          row.pointAucMean,
          row.suddenAucMean,
          row.gradualAucMean,
          row.composite,
        ],
        itemStyle: {
          color,
          borderRadius: [3, 3, 0, 0],
          borderColor: isSelected ? "#0f1f2e" : undefined,
          borderWidth: isSelected ? 1.5 : 0,
          decal: isSeasonal
            ? {
                dashArrayX: [1, 0],
                dashArrayY: [2, 4],
                rotation: Math.PI / 4,
                color: "rgba(255, 255, 255, 0.28)",
              }
            : undefined,
        },
        label: {
          show: true,
          position: "top",
          distance: 5,
          color: "#0f1f2e",
          fontSize: 10.5,
          fontWeight: isSeasonal || isSelected ? 700 : 500,
          formatter: (params) => Number(params.value).toFixed(3),
        },
      };
    });

    return {
      animation: false,
      grid: { top: 56, right: 20, bottom: 56, left: 60 },
      legend: {
        top: 6,
        itemWidth: 14,
        itemHeight: 11,
        textStyle: { color: "#0f1f2e", fontSize: 12 },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (value: unknown) =>
          typeof value === "number" ? value.toFixed(4) : String(value ?? ""),
      },
      xAxis: {
        type: "category",
        data: categories,
        axisLine: { lineStyle: { color: "#a9b8c6" } },
        axisTick: { show: false },
        axisLabel: {
          color: "#0f1f2e",
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 16,
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 1.0,
        interval: 0.2,
        name: "Mean ROC-AUC",
        nameLocation: "middle",
        nameGap: 42,
        nameTextStyle: { color: "#425466", fontSize: 12, fontWeight: 600 },
        splitLine: { lineStyle: { color: "#e2e8f0" } },
        axisLabel: {
          color: "#425466",
          fontSize: 11.5,
          formatter: (val: number) => val.toFixed(1),
        },
      },
      series,
    };
  }, [syntheticSummary, arch.name]);

  const chartAriaLabel =
    seasonalSynth && selectedSynth
      ? `Grouped bar chart comparing exploratory 2023 synthetic ROC-AUC across anomaly types. Seasonal baseline composite is ${seasonalSynth.composite.toFixed(4)}, higher than selected LSTM ${arch.name} composite ${selectedSynth.composite.toFixed(4)}.`
      : "Grouped bar chart comparing exploratory 2023 synthetic ROC-AUC across anomaly types.";

  return (
    <div className="page-container stack-md">
      <header className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1>How It Works</h1>
          <p className="page-subtitle">
            End-to-end satellite fusion, sequence autoencoder architecture, and
            model comparison against a simpler seasonal baseline across{" "}
            {index.lakeCount} Himalayan glacial lakes.
          </p>
        </div>
        <span className="badge badge-neutral mono">
          Source {index.sourceCommit.slice(0, 7)}
        </span>
      </header>

      {/* Section 1: Visual inline SVG pipeline */}
      <section className="card stack-sm" aria-labelledby="pipeline-heading">
        <h2 id="pipeline-heading" style={{ margin: 0, fontSize: "1.15rem" }}>
          End-to-End Pipeline
        </h2>
        <p className="chart-caption" style={{ marginBottom: "0.25rem" }}>
          Monthly Earth observation records are merged per lake, masked where
          unobserved, and scored offline by two independent anomaly detectors.
        </p>

        <div style={{ overflowX: "auto" }}>
          <svg
            viewBox="0 0 1000 180"
            role="img"
            aria-labelledby="pipeline-svg-title"
            style={{
              width: "100%",
              minWidth: "720px",
              height: "auto",
              display: "block",
            }}
          >
            <title id="pipeline-svg-title">
              Five-stage pipeline: 5 GEE sensors joined on GL_ID and date (
              {index.lakeCount} lakes times {totalMonths} months equals{" "}
              {totalRows.toLocaleString("en-US")} rows), masked and scaled for{" "}
              {scoreStartYear} to {scoreEndYear} (
              {scoreRows.toLocaleString("en-US")} rows), scored by two detectors
              (LSTM autoencoder {arch.name} versus leave-one-year-out seasonal
              baseline), producing an anomaly score noting unusual behavior is
              not flood probability.
            </title>

            <defs>
              <marker
                id="atlas-arrow"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#0f766e" />
              </marker>
            </defs>

            {/* Stage 1 */}
            <g transform="translate(20, 14)">
              <rect
                width="176"
                height="152"
                rx="8"
                fill="#ebf3f7"
                stroke="#0f766e"
                strokeWidth="1.5"
              />
              <rect x="14" y="10" width="148" height="4" rx="2" fill="#0f766e" />
              <text
                x="88"
                y="31"
                textAnchor="middle"
                fill="#0f766e"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                STAGE 1
              </text>
              <text
                x="88"
                y="54"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="14"
                fontWeight="700"
              >
                5 GEE Sensors
              </text>
              <text
                x="88"
                y="82"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
              >
                S2 SR · S1 GRD
              </text>
              <text
                x="88"
                y="102"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
              >
                GPM IMERG · ERA5-Land
              </text>
              <text
                x="88"
                y="122"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
              >
                MODIS LST
              </text>
            </g>

            {/* Arrow 1 -> 2 */}
            <line
              x1="196"
              y1="90"
              x2="213"
              y2="90"
              stroke="#0f766e"
              strokeWidth="2.2"
              markerEnd="url(#atlas-arrow)"
            />

            {/* Stage 2 */}
            <g transform="translate(216, 14)">
              <rect
                width="176"
                height="152"
                rx="8"
                fill="#ebf3f7"
                stroke="#0f766e"
                strokeWidth="1.5"
              />
              <rect x="14" y="10" width="148" height="4" rx="2" fill="#0f766e" />
              <text
                x="88"
                y="31"
                textAnchor="middle"
                fill="#0f766e"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                STAGE 2
              </text>
              <text
                x="88"
                y="54"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="13.5"
                fontWeight="700"
              >
                Join on (GL_ID, date)
              </text>
              <text
                x="88"
                y="82"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
              >
                {index.lakeCount} lakes × {totalMonths} mo
              </text>
              <text
                x="88"
                y="102"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
                fontWeight="700"
              >
                = {totalRows.toLocaleString("en-US")} rows
              </text>
              <text
                x="88"
                y="122"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11"
              >
                {index.dateRange[0]} to {index.dateRange[1]}
              </text>
            </g>

            {/* Arrow 2 -> 3 */}
            <line
              x1="392"
              y1="90"
              x2="409"
              y2="90"
              stroke="#0f766e"
              strokeWidth="2.2"
              markerEnd="url(#atlas-arrow)"
            />

            {/* Stage 3 */}
            <g transform="translate(412, 14)">
              <rect
                width="176"
                height="152"
                rx="8"
                fill="#ebf3f7"
                stroke="#0f766e"
                strokeWidth="1.5"
              />
              <rect x="14" y="10" width="148" height="4" rx="2" fill="#0f766e" />
              <text
                x="88"
                y="31"
                textAnchor="middle"
                fill="#0f766e"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                STAGE 3
              </text>
              <text
                x="88"
                y="54"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="14"
                fontWeight="700"
              >
                Mask &amp; Scale
              </text>
              <text
                x="88"
                y="82"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
                fontWeight="700"
              >
                {scoreStartYear}–{scoreEndYear}
              </text>
              <text
                x="88"
                y="102"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11.5"
              >
                {scoreRows.toLocaleString("en-US")} rows
              </text>
              <text
                x="88"
                y="122"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="11"
              >
                missing = masked sentinel
              </text>
            </g>

            {/* Arrow 3 -> 4 */}
            <line
              x1="588"
              y1="90"
              x2="605"
              y2="90"
              stroke="#0f766e"
              strokeWidth="2.2"
              markerEnd="url(#atlas-arrow)"
            />

            {/* Stage 4 */}
            <g transform="translate(608, 14)">
              <rect
                width="176"
                height="152"
                rx="8"
                fill="#0f1f2e"
                stroke="#14b8a6"
                strokeWidth="1.5"
              />
              <rect x="14" y="10" width="148" height="4" rx="2" fill="#14b8a6" />
              <text
                x="88"
                y="31"
                textAnchor="middle"
                fill="#14b8a6"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                STAGE 4
              </text>
              <text
                x="88"
                y="54"
                textAnchor="middle"
                fill="#ebf3f7"
                fontSize="14"
                fontWeight="700"
              >
                Two Detectors
              </text>
              <text
                x="88"
                y="80"
                textAnchor="middle"
                fill="#14b8a6"
                fontSize="11"
                fontWeight="700"
              >
                LSTM AE {arch.name}
              </text>
              <text
                x="88"
                y="101"
                textAnchor="middle"
                fill="#ebf3f7"
                fontSize="11"
              >
                vs Leave-one-year-out
              </text>
              <text
                x="88"
                y="119"
                textAnchor="middle"
                fill="#ebf3f7"
                fontSize="11"
              >
                Seasonal Baseline
              </text>
            </g>

            {/* Arrow 4 -> 5 */}
            <line
              x1="784"
              y1="90"
              x2="801"
              y2="90"
              stroke="#0f766e"
              strokeWidth="2.2"
              markerEnd="url(#atlas-arrow)"
            />

            {/* Stage 5 */}
            <g transform="translate(804, 14)">
              <rect
                width="176"
                height="152"
                rx="8"
                fill="#ebf3f7"
                stroke="#b45309"
                strokeWidth="1.8"
              />
              <rect x="14" y="10" width="148" height="4" rx="2" fill="#b45309" />
              <text
                x="88"
                y="31"
                textAnchor="middle"
                fill="#b45309"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                STAGE 5
              </text>
              <text
                x="88"
                y="54"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="14"
                fontWeight="700"
              >
                Anomaly Score
              </text>
              <text
                x="88"
                y="84"
                textAnchor="middle"
                fill="#b45309"
                fontSize="11.5"
                fontWeight="700"
              >
                Unusual behavior ≠
              </text>
              <text
                x="88"
                y="104"
                textAnchor="middle"
                fill="#b45309"
                fontSize="11.5"
                fontWeight="700"
              >
                flood probability
              </text>
              <text
                x="88"
                y="128"
                textAnchor="middle"
                fill="#0f1f2e"
                fontSize="10.5"
              >
                rank for visual review
              </text>
            </g>
          </svg>
        </div>
      </section>

      {/* Section 2: Architecture summary card */}
      <section className="card stack-sm" aria-labelledby="arch-heading">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
          }}
        >
          <h2 id="arch-heading" style={{ margin: 0, fontSize: "1.15rem" }}>
            Selected LSTM Autoencoder Architecture
          </h2>
          <span className="badge badge-high mono">{arch.name}</span>
        </div>

        <div className="kpi-grid">
          <div className="kpi-box">
            <div className="kpi-label">Model Name</div>
            <div className="kpi-value mono">{arch.name}</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-label">Sequence Length</div>
            <div className="kpi-value">{arch.sequence_length} months</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-label">Input → Output Features</div>
            <div className="kpi-value">
              {arch.input_features} → {arch.output_features}
            </div>
          </div>
          <div className="kpi-box">
            <div className="kpi-label">Best Epoch</div>
            <div className="kpi-value">
              {arch.best_epoch} / {arch.max_epochs}
            </div>
          </div>
        </div>

        <p style={{ margin: "0.25rem 0 0", fontSize: "0.94rem" }}>
          <strong>Layer flow:</strong>{" "}
          <span className="mono" style={{ fontSize: "0.86rem" }}>
            Encoder LSTM(hidden={arch.hidden_size}, {arch.lstm_layers} layer) →
            Linear(latent={arch.latent_size}) → Dropout(p={arch.dropout}) →
            Decoder LSTM(hidden={arch.hidden_size}, {arch.lstm_layers} layer) →
            Linear({arch.output_features} outputs)
          </span>
          .{" "}
          <span style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
            Dropout location: {arch.dropout_location}.
          </span>
        </p>

        <div className="two-col" style={{ marginTop: "0.25rem" }}>
          <div className="kpi-box">
            <div className="kpi-label">Input Channels ({arch.input_features})</div>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.88rem" }}>
              {arch.output_features} standardized features (
              <span className="mono" style={{ fontSize: "0.82rem" }}>
                {targetFeatures.join(", ")}
              </span>
              ) plus 2 binary observation masks (
              <span className="mono" style={{ fontSize: "0.82rem" }}>
                s1_observed
              </span>
              ,{" "}
              <span className="mono" style={{ fontSize: "0.82rem" }}>
                s2_observed
              </span>
              ).
            </p>
          </div>

          <div className="kpi-box">
            <div className="kpi-label">Training Settings</div>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.88rem" }}>
              {arch.optimizer} (
              <span className="mono">lr={arch.learning_rate}</span>), batch size{" "}
              <span className="tabular">{arch.batch_size}</span>, max epochs{" "}
              <span className="tabular">{arch.max_epochs}</span>, early-stopping
              patience{" "}
              <span className="tabular">{arch.early_stopping_patience}</span>,
              grad clip{" "}
              <span className="tabular">
                {arch.gradient_clip_norm.toFixed(1)}
              </span>
              , seed <span className="tabular">{arch.seed}</span>, best epoch{" "}
              <span className="tabular">{arch.best_epoch}</span>.
            </p>
          </div>
        </div>

        <p style={{ margin: "0.2rem 0 0", fontSize: "0.9rem" }}>
          <strong>Data split:</strong>{" "}
          <span className="tabular">
            {trainWindowsTotal.toLocaleString("en-US")}
          </span>{" "}
          rolling {arch.sequence_length}-month windows ({index.lakeCount} lakes
          × {trainWindowsPerLake} windows, 2019–2022 train), and{" "}
          <span className="tabular">
            {index.lakeCount.toLocaleString("en-US")}
          </span>{" "}
          annual windows (2023 validation and model selection).{" "}
          <span style={{ color: "var(--ink-muted)" }}>
            Scoring is <strong>retrospective</strong> (full-year sequence
            reconstructed offline), <strong>not a real-time forecast</strong>.
          </span>
        </p>
      </section>

      {/* Section 3: Honest callout + ECharts comparison */}
      <section className="card stack-md" aria-labelledby="comparison-heading">
        <div>
          <h2 id="comparison-heading" style={{ margin: 0, fontSize: "1.15rem" }}>
            Exploratory 2023 Model Comparison
          </h2>
          <p className="chart-caption" style={{ marginBottom: 0 }}>
            Selection rule: {modelResults.selectionRule}.
          </p>
        </div>

        <div className="callout callout-warn" role="note">
          <strong>Key takeaway:</strong>{" "}
          {seasonalSynth && selectedSynth ? (
            <>
              The simpler <strong>seasonal baseline</strong> scored higher than
              the selected LSTM ({arch.name}) overall — composite ROC-AUC{" "}
              <strong className="tabular">
                {seasonalSynth.composite.toFixed(4)}
              </strong>{" "}
              vs{" "}
              <strong className="tabular">
                {selectedSynth.composite.toFixed(4)}
              </strong>
              .
            </>
          ) : (
            <>
              The simpler seasonal baseline outperformed the selected LSTM
              overall on composite ROC-AUC.
            </>
          )}{" "}
          These 2023 synthetic tests are <strong>exploratory</strong> because
          2023 validation data also guided early stopping and model selection.{" "}
          {modelResults.exploratory2023Note}
        </div>

        <LakeChart
          option={syntheticChartOption}
          height={320}
          ariaLabel={chartAriaLabel}
        />

        {/* Table 1: Exploratory 2023 synthetic ROC-AUC summary */}
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Table 1: Exploratory 2023 synthetic ROC-AUC summary"
        >
          <table className="atlas-table">
            <caption>
              Table 1. Exploratory 2023 synthetic ROC-AUC summary (mean across
              replicates; higher = better synthetic ranking)
            </caption>
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col" className="num">
                  Point Anomaly
                </th>
                <th scope="col" className="num">
                  Sudden Persistent
                </th>
                <th scope="col" className="num">
                  Gradual Growth
                </th>
                <th scope="col" className="num">
                  Composite
                </th>
              </tr>
            </thead>
            <tbody>
              {syntheticSummary.map((row) => {
                const isSeasonal = row.method.toLowerCase().includes("seasonal");
                const isSelected = row.method.includes(arch.name);
                const rowClass = isSeasonal
                  ? "highlight-row"
                  : isSelected
                    ? "selected-row"
                    : undefined;
                return (
                  <tr key={row.method} className={rowClass}>
                    <th scope="row" style={{ fontWeight: isSeasonal || isSelected ? 700 : 500 }}>
                      {row.method}{" "}
                      {isSeasonal && (
                        <span className="badge badge-lowconf">
                          Higher overall
                        </span>
                      )}
                      {isSelected && (
                        <span className="badge badge-high">Selected LSTM</span>
                      )}
                    </th>
                    <td className="num">{row.pointAucMean.toFixed(4)}</td>
                    <td className="num">{row.suddenAucMean.toFixed(4)}</td>
                    <td className="num">{row.gradualAucMean.toFixed(4)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {row.composite.toFixed(4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Reconstruction & agreement tables */}
      <section className="card stack-md" aria-labelledby="tables-heading">
        <div>
          <h2 id="tables-heading" style={{ margin: 0, fontSize: "1.15rem" }}>
            Reconstruction Error &amp; Cross-Detector Agreement
          </h2>
          <p className="chart-caption" style={{ marginBottom: 0 }}>
            {selectedRecon &&
            seasonalRecon &&
            selectedRecon.valMseSat4 !== null &&
            seasonalRecon.valMseSat4 !== null &&
            selectedRecon.improvementVsSeasonalPct !== null ? (
              <>
                On the 4 common satellite features in 2023, {arch.name} achieved
                lower MSE than seasonal naive (
                <strong className="tabular">
                  {selectedRecon.valMseSat4.toFixed(5)}
                </strong>{" "}
                vs{" "}
                <strong className="tabular">
                  {seasonalRecon.valMseSat4.toFixed(5)}
                </strong>
                ,{" "}
                <strong className="tabular">
                  {selectedRecon.improvementVsSeasonalPct.toFixed(2)}%
                </strong>{" "}
                lower). Lower reconstruction error did not automatically beat
                the simpler baseline on synthetic anomaly ranking because
                smoother reconstruction reduces baseline noise without
                necessarily amplifying subtle multi-month shifts relative to
                untouched lakes.
              </>
            ) : (
              <>
                Lower reconstruction error did not automatically beat the
                simpler baseline on synthetic anomaly ranking.
              </>
            )}
          </p>
        </div>

        {/* Table 2: 2023 reconstruction MSE */}
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Table 2: 2023 reconstruction MSE on common 4 satellite features"
        >
          <table className="atlas-table">
            <caption>
              Table 2. 2023 reconstruction MSE on the 4 common satellite
              features (and all 7 features for LSTM models; lower = tighter fit)
            </caption>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col" className="num">
                  Best Epoch
                </th>
                <th scope="col" className="num">
                  Val MSE (7 features)
                </th>
                <th scope="col" className="num">
                  Val MSE (4 sat features)
                </th>
                <th scope="col" className="num">
                  Valid Elements
                </th>
                <th scope="col" className="num">
                  vs Seasonal Naive
                </th>
              </tr>
            </thead>
            <tbody>
              {reconRows.map((row) => {
                const isSeasonal = row.name.toLowerCase().includes("seasonal");
                const isSelected = row.name === arch.name;
                const rowClass = isSeasonal
                  ? "highlight-row"
                  : isSelected
                    ? "selected-row"
                    : undefined;
                return (
                  <tr key={row.name} className={rowClass}>
                    <th scope="row" style={{ fontWeight: isSeasonal || isSelected ? 700 : 500 }}>
                      <span className={isSeasonal ? undefined : "mono"}>
                        {formatModelLabel(row.name)}
                      </span>{" "}
                      {isSelected && (
                        <span className="badge badge-high">Selected</span>
                      )}
                      {isSeasonal && (
                        <span className="badge badge-lowconf">Baseline</span>
                      )}
                    </th>
                    <td className="num">
                      {row.bestEpoch === null ? "—" : Math.round(row.bestEpoch)}
                    </td>
                    <td className="num">{formatFixed(row.valMse7, 5)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {formatFixed(row.valMseSat4, 5)}
                    </td>
                    <td className="num">
                      {row.validTargetElements === null
                        ? "—"
                        : row.validTargetElements.toLocaleString("en-US")}
                    </td>
                    <td className="num">
                      {formatPctDelta(row.improvementVsSeasonalPct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Table 3: Post-selection 2024-2025 reconstruction check */}
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Table 3: Post-selection 2024 to 2025 unlabeled reconstruction check"
        >
          <table className="atlas-table">
            <caption>
              Table 3. Post-selection 2024–2025 reconstruction check —{" "}
              <em>
                unlabeled reconstruction check, not an anomaly-detection
                benchmark
              </em>
            </caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Model</th>
                <th scope="col" className="num">
                  MSE (7 features)
                </th>
                <th scope="col" className="num">
                  Valid (7f)
                </th>
                <th scope="col" className="num">
                  MSE (4 sat features)
                </th>
                <th scope="col" className="num">
                  Valid (4 sat)
                </th>
                <th scope="col" className="num">
                  vs Seasonal (4 sat)
                </th>
              </tr>
            </thead>
            <tbody>
              {heldoutRows.map((row) => {
                const isSelected = row.model === arch.name;
                const rowClass = row.isSeasonal
                  ? "highlight-row"
                  : isSelected
                    ? "selected-row"
                    : undefined;
                return (
                  <tr
                    key={`${row.year}-${row.model}`}
                    className={rowClass}
                  >
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      {row.year}
                    </td>
                    <th scope="row" style={{ fontWeight: row.isSeasonal || isSelected ? 700 : 500 }}>
                      <span className={row.isSeasonal ? undefined : "mono"}>
                        {row.model}
                      </span>{" "}
                      {isSelected && (
                        <span className="badge badge-high">Selected</span>
                      )}
                    </th>
                    <td className="num">{formatFixed(row.mse7, 5)}</td>
                    <td className="num">
                      {row.valid7 === null
                        ? "—"
                        : row.valid7.toLocaleString("en-US")}
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {formatFixed(row.mseSat4, 5)}
                    </td>
                    <td className="num">
                      {row.validSat4 === null
                        ? "—"
                        : row.validSat4.toLocaleString("en-US")}
                    </td>
                    <td className="num">
                      {formatPctDelta(row.vsSeasonalPct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="chart-caption" style={{ marginTop: "-0.35rem" }}>
          Reconstruction MSE rises in 2025 for every model, including seasonal
          naive, reflecting year-to-year distribution shift rather than a label
          benchmark.
        </p>

        {/* Table 4: LSTM vs Seasonal rank agreement */}
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Table 4: LSTM versus seasonal baseline rank agreement"
        >
          <table className="atlas-table">
            <caption>
              Table 4. LSTM ({arch.name}) vs Seasonal baseline rank agreement
              (partial agreement shows the two detectors flag different lakes
              and months)
            </caption>
            <thead>
              <tr>
                <th scope="col">Period</th>
                <th scope="col" className="num">
                  Common Lake-Months
                </th>
                <th scope="col" className="num">
                  Spearman ρ
                </th>
                <th scope="col" className="num">
                  Top-5% Overlap
                </th>
                <th scope="col" className="num">
                  Top-5% Jaccard
                </th>
                <th scope="col" className="num">
                  Top-10% Overlap
                </th>
                <th scope="col" className="num">
                  Top-10% Jaccard
                </th>
              </tr>
            </thead>
            <tbody>
              {modelResults.rankAgreement.map((row) => {
                const isAll = row.period === "all_common_months";
                return (
                  <tr
                    key={row.period}
                    className={isAll ? "selected-row" : undefined}
                  >
                    <th scope="row" style={{ fontWeight: isAll ? 700 : 500 }}>
                      {formatPeriodLabel(row.period, index.scoreDateRange)}
                    </th>
                    <td className="num">
                      {row.commonLakeMonths.toLocaleString("en-US")}
                    </td>
                    <td className="num" style={{ fontWeight: isAll ? 700 : 500 }}>
                      {formatFixed(row.spearmanRho, 4)}
                    </td>
                    <td className="num">
                      {row.top5Overlap.toLocaleString("en-US")} /{" "}
                      {row.top5Count.toLocaleString("en-US")}
                    </td>
                    <td className="num">{formatFixed(row.top5Jaccard, 4)}</td>
                    <td className="num">
                      {row.top10Overlap.toLocaleString("en-US")} /{" "}
                      {row.top10Count.toLocaleString("en-US")}
                    </td>
                    <td className="num">{formatFixed(row.top10Jaccard, 4)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
