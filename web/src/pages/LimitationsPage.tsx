import React, { useMemo } from "react";
import { fmtNum } from "../data";
import type { DataIndex, ModelResults } from "../types";

const S2_COVERAGE_SUMMARY = [
  { label: "2015", text: "2.9%", pct: 2.9 },
  { label: "2016", text: "40.1%", pct: 40.1 },
  { label: "2017", text: "47.0%", pct: 47.0 },
  { label: "2018", text: "56.1%", pct: 56.1 },
  { label: "2019–2025", text: "91.1%–97.0%", pct: 94.05 },
];

const COMPLETED_ITEMS = [
  "494-lake shapefile and CSV 1-to-1 join (2015-01–2025-12, 65,208 rows; 2019-01–2025-12, 41,496 scored rows).",
  "5 Google Earth Engine sensor extraction scripts covering optical, SAR, precipitation, air temperature, and LST inputs.",
  "Leakage-safe LSTM autoencoder (latent16_hidden48) and leave-one-year-out seasonal baseline.",
  "Exploratory 2023 synthetic anomaly evaluation and 2024–2025 held-out reconstruction check.",
  "21 offline Sep–Nov Sentinel-2 true-color composites for 3 featured lakes (Imja, Thulagi, Tilicho candidate aliases).",
  "Offline-capable interactive web atlas with polygon overlays, synchronized charts, and bundled local data.",
];

const REMAINING_ITEMS = [
  "Exposure mapping: OSM settlements, trekking routes, building footprints, and downstream flood corridors.",
  "Verified hazard and GLOF ground-truth event labels across the lake inventory.",
  "XGBoost risk classifier and SHAP interpretability analysis.",
  "Independent, non-2023 labeled anomaly benchmark with no overlap against early stopping.",
  "Multi-seed training stability check beyond the single run currently reported.",
  "Automated end-to-end ingestion, validation, and CI pipeline.",
];

const RANKING_BASIS_LABELS: Record<string, string> = {
  overall_mean_score: "Overall mean score",
  "2024_2025_mean_score": "2024–2025 mean score",
};

const listStyle: React.CSSProperties = {
  margin: "0.5rem 0 0",
  paddingLeft: "1.2rem",
  display: "grid",
  gap: "0.42rem",
  fontSize: "0.93rem",
};

const cardHeaderStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  marginBottom: "0.5rem",
};

const cardTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: "1.08rem",
  fontWeight: 700,
};

const bodyCopyStyle: React.CSSProperties = {
  margin: "0 0 0.65rem",
  fontSize: "0.93rem",
  color: "var(--ink)",
};

const mutedNoteStyle: React.CSSProperties = {
  margin: "0.5rem 0 0",
  fontSize: "0.86rem",
  color: "var(--ink-muted)",
};

export const LimitationsPage: React.FC<{
  index: DataIndex;
  modelResults: ModelResults;
}> = ({ index, modelResults }) => {
  const stats = useMemo(() => {
    const only2019 = index.lakes.filter((l) => l.lowConfidence && !l.lowConfidence1525).length;
    const only2015 = index.lakes.filter((l) => !l.lowConfidence && l.lowConfidence1525).length;
    const diffCount = only2019 + only2015;

    const lakeById = new Map(index.lakes.map((l) => [l.glId, l]));

    const seasonalSummary = modelResults.syntheticComparisonSummary.find((r) =>
      r.method.toLowerCase().includes("seasonal"),
    );
    const lstmSelectedSummary = modelResults.syntheticComparisonSummary.find((r) =>
      r.method.toLowerCase().includes("selected"),
    );
    const rankAll = modelResults.rankAgreement.find((r) => r.period === "all_common_months");

    const uniqueReviewLakes = new Map<string, boolean>();
    let lowConfRows = 0;
    const lowConfRatios: number[] = [];
    for (const row of modelResults.seasonalReviewSample) {
      if (row.lowConfidence) {
        lowConfRows += 1;
        if (row.areaRatio1925 !== null && !Number.isNaN(row.areaRatio1925)) {
          lowConfRatios.push(row.areaRatio1925);
        }
      }
      uniqueReviewLakes.set(
        row.glId,
        Boolean(uniqueReviewLakes.get(row.glId)) || row.lowConfidence,
      );
    }
    const uniqueReviewTotal = uniqueReviewLakes.size;
    const uniqueReviewLowConf = Array.from(uniqueReviewLakes.values()).filter(Boolean).length;
    const minLowConfRatio = lowConfRatios.length > 0 ? Math.min(...lowConfRatios) : null;
    const maxLowConfRatio = lowConfRatios.length > 0 ? Math.max(...lowConfRatios) : null;

    const featuredAliases = index.featuredIds.map((id) => {
      const lake = lakeById.get(id);
      return lake?.candidateName ? `${lake.candidateName} (${id})` : id;
    });

    return {
      only2019,
      only2015,
      diffCount,
      lakeById,
      seasonalSummary,
      lstmSelectedSummary,
      rankAll,
      lowConfRows,
      uniqueReviewTotal,
      uniqueReviewLowConf,
      minLowConfRatio,
      maxLowConfRatio,
      featuredAliases,
    };
  }, [index, modelResults]);

  const arch = modelResults.selectedArchitecture;
  const seasonalCompositeText = stats.seasonalSummary
    ? fmtNum(stats.seasonalSummary.composite, 4)
    : "Not available";
  const lstmCompositeText = stats.lstmSelectedSummary
    ? fmtNum(stats.lstmSelectedSummary.composite, 4)
    : "Not available";
  const commonLakeMonthsText = stats.rankAll
    ? stats.rankAll.commonLakeMonths.toLocaleString()
    : index.modelHighlights.commonLakeMonths.toLocaleString();

  return (
    <div className="page-container stack-md">
      <header className="page-header">
        <div>
          <h1>Limitations &amp; Next Steps</h1>
          <p className="page-subtitle">
            Scope of this {index.lakeCount}-lake research demo, verified data and model caveats,
            and work required before any hazard or exposure assessment.
          </p>
        </div>
        <span className="badge badge-neutral mono">
          Source commit {index.sourceCommit.slice(0, 12)}
        </span>
      </header>

      <aside className="callout callout-warn" aria-label="Score interpretation disclaimer">
        <strong>Anomaly scores are NOT outburst flood probabilities.</strong> An anomaly score only
        measures how unusual a month&rsquo;s satellite observations look compared with that same
        lake&rsquo;s own history. Scores are uncalibrated relative rankings and can be triggered by
        snow, cloud, ice, shadow, or polygon mismatch. This demo never labels any lake
        &ldquo;safe&rdquo;, &ldquo;dangerous&rdquo;, or &ldquo;high risk&rdquo;.
      </aside>

      <section aria-labelledby="status-heading">
        <h2 id="status-heading" className="visually-hidden">
          Project Completion Status
        </h2>
        <div className="two-col">
          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>Completed (verified in this demo)</h3>
              <span className="badge badge-high">Verified</span>
            </div>
            <ul style={listStyle}>
              {COMPLETED_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>

          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>Work remaining (NOT built yet)</h3>
              <span className="badge badge-lowconf">Not built yet</span>
            </div>
            <ul style={listStyle}>
              {REMAINING_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      <section aria-labelledby="caveats-heading" className="stack-md">
        <h2 id="caveats-heading" className="panel-heading" style={{ fontSize: "0.86rem", margin: 0 }}>
          Evidence-Backed Data, Imagery &amp; Model Caveats
        </h2>

        <div className="two-col">
          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>Low-confidence satellite area estimates</h3>
              <span className="badge badge-lowconf tabular">
                {index.lowConfCount} / {index.lakeCount} ({index.lowConfWindow})
              </span>
            </div>
            <div className="kpi-grid" style={{ marginBottom: "0.75rem" }}>
              <div className="kpi-box">
                <div className="kpi-label">Flagged ({index.lowConfWindow})</div>
                <div className="kpi-value">
                  {index.lowConfCount} / {index.lakeCount}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Flagged (2015–2025)</div>
                <div className="kpi-value">
                  {index.lowConfCount2015} / {index.lakeCount}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Differ between windows</div>
                <div className="kpi-value">{stats.diffCount} lakes</div>
              </div>
            </div>
            <p style={bodyCopyStyle}>
              A lake is flagged low-confidence when its median satellite water area diverges sharply
              from its inventory polygon area. Across the two windows, {stats.diffCount} lakes
              change flag status ({stats.only2019} flagged only in {index.lowConfWindow};{" "}
              {stats.only2015} flagged only in 2015–2025).
            </p>
            <p style={bodyCopyStyle}>
              Why it happens: the extraction zone can extend beyond the mapped polygon, and terrain
              shadow, snow cover, cloud, lake ice, and neighbouring ponds all alter{" "}
              <code className="mono">NDWI &gt; 0</code> pixel counts.
            </p>
            <p style={mutedNoteStyle}>
              Visual check:{" "}
              <a href="#/lake/GL086925E27898N" className="mono">
                GL086925E27898N
              </a>{" "}
              (candidate alias: Imja, confirm on map) in the Sep–Nov 2025 composite shows bright
              white snow cover reducing visible open-water area, and an adjacent southwest pond
              outside the main basin is visible in imagery.
            </p>
          </article>

          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>
                Why <code className="mono">S1_observations</code> and{" "}
                <code className="mono">S2_observations</code> are hidden
              </h3>
              <span className="badge badge-neutral">Batch metadata</span>
            </div>
            <p style={bodyCopyStyle}>
              These two columns are intentionally hidden from per-lake charts and readouts because
              they were counted over lake extraction batches rather than individual lake polygons.
            </p>
            <div className="kpi-grid" style={{ marginBottom: "0.75rem" }}>
              <div className="kpi-box">
                <div className="kpi-label">Distinct S1 counts / month</div>
                <div className="kpi-value">3–5 values</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Distinct S2 counts / month</div>
                <div className="kpi-value">3–4 values</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">S2 &gt; 0 with null NDWI</div>
                <div className="kpi-value">6,073 rows</div>
              </div>
            </div>
            <p style={bodyCopyStyle}>
              Across all {index.lakeCount} lakes in a given month, only 3–5 distinct values appear
              for <code className="mono">S1_observations</code> and 3–4 for{" "}
              <code className="mono">S2_observations</code>. In reality, 6,073 lake-month rows
              report <code className="mono">S2_observations &gt; 0</code> while{" "}
              <code className="mono">S2_NDWI_mean</code> is null.
            </p>
            <p style={mutedNoteStyle}>
              Instead of displaying misleading batch counts, the atlas reports binary availability
              indicators and per-lake feature coverage over {index.dateRange[0]}–
              {index.dateRange[1]} and {index.scoreDateRange[0]}–{index.scoreDateRange[1]}.
            </p>
          </article>

          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>Model &amp; evaluation limits</h3>
              <span className="badge badge-neutral">Exploratory 2023</span>
            </div>
            <div className="kpi-grid" style={{ marginBottom: "0.75rem" }}>
              <div className="kpi-box">
                <div className="kpi-label">Seasonal composite</div>
                <div className="kpi-value">{seasonalCompositeText}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">LSTM ({arch.name})</div>
                <div className="kpi-value">{lstmCompositeText}</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Training seed</div>
                <div className="kpi-value">{arch.seed} (single)</div>
              </div>
            </div>
            <ul style={listStyle}>
              <li>
                <strong>Baseline outperformed LSTM:</strong> On the exploratory 2023 synthetic
                composite ({commonLakeMonthsText} common lake-months scored across{" "}
                {index.scoreDateRange[0]}–{index.scoreDateRange[1]}), the leave-one-year-out
                seasonal baseline scored <strong className="tabular">{seasonalCompositeText}</strong>{" "}
                versus <strong className="tabular">{lstmCompositeText}</strong> for{" "}
                <code className="mono">{arch.name}</code>.
              </li>
              <li>
                <strong>Selection bias in 2023 (best epoch {arch.best_epoch}):</strong>{" "}
                {modelResults.exploratory2023Note}
              </li>
              <li>
                <strong>Single training seed:</strong> Only seed{" "}
                <code className="mono">{arch.seed}</code> was run; variance across random
                initializations is unmeasured.
              </li>
              <li>
                <strong>In-sample 2019–2022 scores:</strong> LSTM scores for 2019–2022 are
                in-sample training reconstructions, not out-of-sample detections.
              </li>
              <li>
                <strong>Retrospective encoding:</strong> Both models encode complete{" "}
                {arch.sequence_length}-month calendar years retrospectively, so this is not
                real-time causal forecasting.
              </li>
            </ul>
          </article>

          <article className="card">
            <div style={cardHeaderStyle}>
              <h3 style={cardTitleStyle}>Lake naming, imagery &amp; basemap caveats</h3>
              <span className="badge badge-neutral">Attribution limits</span>
            </div>
            <ul style={listStyle}>
              <li>
                <strong>No official names in source shapefile:</strong>{" "}
                <code className="mono">glaciers_clipped.dbf</code> contains no lake-name column.
                Featured names ({stats.featuredAliases.join(", ")}) are candidate aliases matched
                by coordinates and Sentinel-2 morphology (<em>confirm on map</em>).
              </li>
              <li>
                <strong>Fixed optical stretch:</strong> All 21 offline annual Sep–Nov Sentinel-2
                composites use fixed true-color reflectance stretch{" "}
                <code className="mono">0–3500</code>, <code className="mono">&gamma; 1.35</code>{" "}
                without snow masking, so seasonal brightness and snow cover remain visible.
              </li>
              <li>
                <strong>Undated online basemaps:</strong> Optional online tile layers (Esri,
                OpenTopoMap, CARTO) come from varied, undocumented acquisition dates and are never
                presented as imagery from a specific year.
              </li>
              <li>
                <strong>Repository documentation lag:</strong> The{" "}
                <code className="mono">README.md</code> on{" "}
                <code className="mono">aviskarrr/multisensor-glof</code> lags behind the actual
                scripts and CSV outputs at commit{" "}
                <code className="mono">{index.sourceCommit}</code>.
              </li>
            </ul>
          </article>
        </div>

        <article className="card">
          <div style={cardHeaderStyle}>
            <h3 style={cardTitleStyle}>Pre-2019 optical data sparsity (Sentinel-2 coverage)</h3>
            <span className="badge badge-neutral tabular">2015–2018 sparse</span>
          </div>
          <p style={bodyCopyStyle}>
            Sentinel-2 optical coverage was heavily incomplete before 2019, which is why anomaly
            scoring starts in <code className="mono">{index.scoreDateRange[0]}</code> rather than{" "}
            <code className="mono">{index.dateRange[0]}</code>.
          </p>
          <div className="kpi-grid">
            {S2_COVERAGE_SUMMARY.map((item) => (
              <div key={item.label} className="kpi-box">
                <div className="kpi-label">{item.label}</div>
                <div className="kpi-value">{item.text}</div>
                <div
                  aria-hidden="true"
                  style={{
                    height: 6,
                    marginTop: "0.4rem",
                    borderRadius: 999,
                    background: "var(--border)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${item.pct}%`,
                      height: "100%",
                      background: item.label === "2019–2025" ? "var(--accent)" : "var(--anomaly)",
                      borderRadius: 999,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p style={mutedNoteStyle}>
            Pre-2019 gaps reflect early Sentinel-2 mission ramp-up and cloud/snow masking; area
            summaries before 2019 are shown for context only and never feed the anomaly score
            comparison window.
          </p>
        </article>
      </section>

      <section aria-labelledby="audit-heading" className="stack-sm">
        <div className="card">
          <div style={cardHeaderStyle}>
            <h2 id="audit-heading" style={cardTitleStyle}>
              Seasonal Review Sample Audit
            </h2>
            <span className="badge badge-lowconf tabular">
              {stats.uniqueReviewLowConf} / {stats.uniqueReviewTotal} unique lakes low-confidence
            </span>
          </div>
          <p style={bodyCopyStyle}>
            Among the top-ranked entries from the leave-one-year-out seasonal baseline (
            {modelResults.seasonalReviewSample.length} ranked rows across{" "}
            {stats.uniqueReviewTotal} unique lakes; {stats.lowConfRows} rows flagged
            low-confidence),{" "}
            <strong>
              {stats.uniqueReviewLowConf} of {stats.uniqueReviewTotal} unique lakes
            </strong>{" "}
            carry a low-confidence area estimate flag in {index.lowConfWindow}.
          </p>
          <div className="callout callout-warn" style={{ marginBottom: "0.9rem" }}>
            <strong>Why flagged lakes must not be ranked as &ldquo;fastest growing&rdquo; or top
            priority:</strong> Several top seasonal scores occur at lakes whose median satellite
            water area is{" "}
            <span className="tabular">
              {fmtNum(stats.minLowConfRatio, 3, "×")} to {fmtNum(stats.maxLowConfRatio, 3, "×")}
            </span>{" "}
            the inventory polygon area (often from adjacent ponds, shadows, snow, or
            extraction-zone mismatch), and imagery verdicts are still unreviewed.
          </div>

          <div className="table-wrapper">
            <table className="atlas-table">
              <caption>
                Top seasonal baseline review sample ({stats.uniqueReviewTotal} unique lakes across{" "}
                {modelResults.seasonalReviewSample.length} ranked rows; shaded rows indicate
                low-confidence area estimates)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Lake ID</th>
                  <th scope="col">Confidence flag</th>
                  <th scope="col">Ranking basis</th>
                  <th scope="col">Peak month</th>
                  <th scope="col">Pattern</th>
                  <th scope="col" className="num">
                    Mean signed area diff
                  </th>
                  <th scope="col" className="num">
                    Area ratio (19–25)
                  </th>
                  <th scope="col">Imagery verdict</th>
                </tr>
              </thead>
              <tbody>
                {modelResults.seasonalReviewSample.map((row) => {
                  const lake = stats.lakeById.get(row.glId);
                  return (
                    <tr
                      key={`${row.glId}-${row.rankingBasis}`}
                      className={row.lowConfidence ? "highlight-row" : undefined}
                    >
                      <th scope="row">
                        <a href={`#/lake/${encodeURIComponent(row.glId)}`} className="mono">
                          {row.glId}
                        </a>
                        {lake?.candidateName && (
                          <div
                            style={{
                              fontSize: "0.78rem",
                              fontWeight: 500,
                              color: "var(--ink-muted)",
                            }}
                          >
                            {lake.verifiedName
                              ? lake.candidateName
                              : `${lake.candidateName} (confirm on map)`}
                          </div>
                        )}
                      </th>
                      <td>
                        {row.lowConfidence ? (
                          <span className="badge badge-lowconf">
                            Low confidence area estimate
                          </span>
                        ) : (
                          <span className="badge badge-neutral">Not flagged</span>
                        )}
                      </td>
                      <td>
                        <span>{RANKING_BASIS_LABELS[row.rankingBasis] ?? row.rankingBasis}</span>
                        <div
                          className="mono"
                          style={{ fontSize: "0.75rem", color: "var(--ink-subtle)" }}
                        >
                          {row.rankingBasis}
                        </div>
                      </td>
                      <td className="mono tabular">{row.peakMonth}</td>
                      <td>{row.pattern}</td>
                      <td className="num">{fmtNum(row.meanSignedAreaDiff, 4)}</td>
                      <td className="num">{fmtNum(row.areaRatio1925, 3, "×")}</td>
                      <td>
                        {row.imageryVerdict ? (
                          row.imageryVerdict
                        ) : (
                          <span style={{ color: "var(--ink-muted)" }}>Not available</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
