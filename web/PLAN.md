# Glacial Lake Atlas — Single Plan & Data Contract

Source of truth for the live defense demo in `web/`. Do not duplicate in a second plan file.

## Locked Decisions
- `e:/Major/multisensor-glof` stays separate and untouched.
- Source CSVs/reports come from `aviskarrr/multisensor-glof` `main` (`2e2e4f590a31e31334bdb09b8480719a25c0f3b0`), joined with `lake_inventory_5districts/glaciers_clipped.*` (EPSG:4326, 494 polygons).
- Low-confidence area flag window: **2019–2025** median `S2_water_area_km2` vs shapefile `Area` (`> 2×` or `< 0.5×`): **252 / 494** flagged. (2015–2025 count `241 / 494` is reported alongside on Limitations.)
- Featured lakes: `GL086925E27898N` (candidate: Imja), `GL084485E28488N` (candidate: Thulagi), `GL083851E28690N` (candidate: Tilicho). Shown as `GL_ID` with `candidateName` labeled *"confirm on map"* until visually confirmed (`verifiedName: false` toggle in `build_data.py`).
- Raw GeoTIFFs live in gitignored `web/data_raw/imagery/glof_demo_imagery/`; browser-ready RGBA PNGs + `manifest.json` live in `web/public/imagery/`.

## Generated Data Contract (`web/public/`)
- `data/lakes.geojson` — 494 `Polygon`/`MultiPolygon` features (EPSG:4326, 5-decimal coords, `properties: { glId }`).
- `data/index.json` — global metadata (`sourceCommit`, `lakeCount`, `lowConfWindow`, `lowConfCount`, `lowConfCount2015`, `featuredIds`, `basins`, `subBasins`, `elevationRange`, `modelHighlights`) + `lakes[]` summary array.
- `data/lakes/<GL_ID>.json` — lazy-loaded per lake: `{ meta, dates (132), series (132 aligned, nulls preserved, no S1/S2_observations), scoreDates (84), scores (84 aligned), sepNovAnnual (2015..2025 with medianAreaKm2 & monthsUsed) }`.
- `data/model_results.json` — verbatim tables from `best_config.json`, `experiment_summary.csv`, `heldout_2024_2025_metrics.csv`, `score_comparison_metrics.csv`, `seasonal_review_table.csv` (joined with `lowConfidence`), and synthetic 2023 exploratory composite summary (`seasonal: 0.8704`, `lstm: 0.8472`).
- `imagery/<GL_ID>/<year>.png` + `imagery/manifest.json` — exact GeoTIFF bounds (`[west, south, east, north]`), pixel size, `sceneCount`, `validPixelPct`, `firstSceneDate`, `lastSceneDate`, cloud/stretch metadata.

## Phases & Acceptance Checks
- [x] Step 1: Inspect shapefile, CSVs, joins, model report; write GEE script.
- [x] Phase A: Audit/pin npm deps, convert 21 GeoTIFFs → PNGs, run `build_data.py --verify` (494 lakes, 0 dropped, ≥10 spot-checks exact).
- [x] Phase B: App shell, scientific atlas CSS theme, Offline Atlas map fallback, Map (`#/`), Lake Detail timeline (`#/lake/:id`), Compare (`#/compare`) vertical slice; verify live in Chrome DevTools.
- [x] Phase C: Complete Map filters/search/measures/legend, 6-chart sync + Sep–Nov `n/3` + Year-vs-Year image swipe slider + LSTM vs Seasonal view, How It Works (`#/how-it-works`), Limitations (`#/limitations`).
- [x] Phase D: Chrome DevTools audit (`1366×768`, `1920×1080`, network offline, 0 console errors, 0 failed requests), `web/README.md`, `web/DEMO_SCRIPT.md`, final evidence report.

## Data Honesty Rules (Non-Negotiable)
1. Never invent/simulate/hand-edit data; missing = `"Not available"`.
2. Anomaly scores = unusual behavior vs a lake's own history; **not** flood probabilities. Never label any lake "safe", "dangerous", or "high risk".
3. Exposure mapping, hazard labels, XGBoost classifier = **Work remaining** only.
4. Low-confidence lakes (`ratio > 2` or `< 0.5`) marked `"Low confidence area estimate"` and excluded from "largest change" rankings/highlights.
5. Missing months stay blank gaps (`connectNulls: false`).
6. Annual change = Sep–Nov median showing `monthsUsed/3` — called "change in estimated area", not proven physical growth.
7. Never display `S1_observations` or `S2_observations` as per-lake counts (excluded from exported JSON).
8. Show seasonal baseline outperforming LSTM plainly (composite `0.870` vs `0.847`, exploratory 2023 synthetic test).
