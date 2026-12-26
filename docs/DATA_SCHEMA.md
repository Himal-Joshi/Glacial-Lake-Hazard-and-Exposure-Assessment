# Data Schema & Provenance

All runtime JSON and GeoJSON files live under `web/public/data/` and are generated reproducibly by `web/scripts/build_data.py --verify`. Never edit them manually.

## Sources

- **Lake inventory shapefile:** `lake_inventory_5districts/glaciers_clipped.{shp,shx,dbf,prj,cpg,qmd}`
  - 494 polygons (`496` parts; `GL086934E27822N` has 1 outer ring + 2 holes), `EPSG:4326` (`.prj` checked dynamically).
  - Basins: Koshi (`355`), Gandaki (`135`), Karnali (`4`).
  - No lake-name column exists in the DBF; candidate names (`Imja`, `Thulagi`, `Tilicho`) are tracked in `FEATURED_LAKES` with `verifiedName: true`.
- **Multi-sensor time series & model outputs:** `aviskarrr/multisensor-glof` branch `main` at commit `6dba6b2117e804793fa529e0fff1ed1d96ac39f4`:
  - `data/processed/master_merged_updated.csv` (`65,208` rows, `2015-01`–`2025-12`, 132 mo/lake)
  - `outputs/experiments/lstm_ae_leakage_safe/lstm_anomaly_scores.csv` (`41,496` rows, `2019-01`–`2025-12`, 84 mo/lake)
  - `outputs/predictions/seasonal_scores.csv` (`41,496` rows, `2019-01`–`2025-12`, 84 mo/lake)
  - `outputs/tables/seasonal_lake_summary.csv` (`494` rows)
  - `data/processed/lstm_leakage_safe_lake_anomaly_summary.csv` (`494` rows)
  - `data/processed/seasonal_baseline_lake_anomaly_summary.csv` (`494` rows)

## Generated Files

| File | Approx. Size | Contents |
| --- | ---: | --- |
| `web/public/data/lakes.geojson` | `503 KB` | RFC 7946 `FeatureCollection` of 494 polygons in `EPSG:4326` (`properties.glId`) |
| `web/public/data/index.json` | `488 KB` | Global metadata + 494 lake summary records (inventory, area ratios, low-confidence flags, Sep–Nov 2019/2025 stats, raw score means, percentile summaries, `≥90th percentile` month counts) |
| `web/public/data/lakes/<GL_ID>.json` | `~17 KB` avg (`8.5 MB` total) | Lazy-loaded per-lake record: `meta`, `dates` (132), `series` (aligned arrays, `null` for missing), `scoreDates` (84), `scores` (aligned arrays), `sepNovAnnual` (2015–2025 with `monthsUsed/3`) |
| `web/public/data/model_results.json` | `41 KB` | Architecture config, exploratory 2023 synthetic ROC-AUC summary, 2023/2024/2025 reconstruction MSE, rank agreement, and `seasonalReviewSample` joined with low-confidence flags |

## Key Derived Rules

- **Low-confidence area estimate:** `ratio = median(S2_water_area_km2, 2019–2025) / inventory Area`. Flagged `true` if `ratio > 2.0`, `ratio < 0.5`, or `null` (**252 / 494** lakes; 2015–2025 count is **241 / 494**).
- **Anomaly percentiles:** Empirical rank of each lake-month relative to each detector's own `2019–2022` reference distribution (from upstream `generate_lake_anomaly_summaries.ipynb`). Map classes follow upstream `export_anomaly_maps.py`: `<45`, `45–50`, `50–55`, `55–60`, `≥60`.
- **High-anomaly month count:** Number of months (out of `84`, `2019–2025`) with anomaly percentile `>= 90`.
- **Removed fields:** `S1_observations` and `S2_observations` are explicitly dropped because they were aggregated over lake extraction batches rather than individual lakes.
