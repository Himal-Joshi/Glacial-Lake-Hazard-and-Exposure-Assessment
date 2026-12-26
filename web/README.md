# Nepal Glacial Lake Atlas — Live Demo Website

Static, offline-ready demonstration website for the final-year major project:
**"A Multi-Sensor Machine Learning Framework for Dynamic Glacial Lake Hazard and Exposure Assessment in Nepal"**.

Built with Vite, React, TypeScript, MapLibre GL, and ECharts. Zero backend, zero database, zero login, zero secret keys.

## Run in one command

From `web/`:

```powershell
npm install
npm run start
```

### Offline defense build (recommended for presentation day)

Build once while online (or after `npm install` is cached), then serve locally with zero internet needed:

```powershell
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/`. Click **Offline Atlas** in the top bar (the app also auto-switches if the browser reports offline or basemap tiles fail to load). All 494 lake polygons, time series, model result tables, and 21 Sentinel-2 Sep–Nov composites (`2019–2025`, 3 featured lakes) load strictly from local `public/` files.

## Data & Imagery Pipeline

Existing research data and `e:/Major/multisensor-glof` are never modified. All generated assets live under `web/public/`.

### 1. Rebuild JSON & GeoJSON from source files

Place the source snapshot from `aviskarrr/multisensor-glof` `main` (`2e2e4f59`) in `web/data_raw/source/` (gitignored) — or pass `--source-dir <path>` — then run:

```powershell
npm run data:build
```

This runs `python scripts/build_data.py --verify`:
- Reads `../lake_inventory_5districts/glaciers_clipped.shp` (`.prj` checked dynamically; converts to EPSG:4326 if non-WGS84 with `pyproj`).
- Joins `master_merged_updated.csv` (2015–2025), `lstm_anomaly_scores.csv` (2019–2025), `seasonal_scores.csv` (2019–2025), and `seasonal_lake_summary.csv` on `(GL_ID, date)`.
- Drops batch-level `S1_observations` and `S2_observations`.
- Preserves missing values as `null` (never interpolated).
- Flags low-confidence area estimates (`2019–2025` median S2 area `> 2×` or `< 0.5×` inventory area): **252 / 494** flagged (and records `2015–2025` count: **241 / 494**).
- Writes `public/data/{index.json, lakes.geojson, model_results.json, lakes/*.json}`.
- Runs 12 deterministic spot checks against the raw CSVs/DBF and fails on mismatch.

### 2. Export & convert Sentinel-2 Sep–Nov imagery (3 featured lakes)

1. Run `web/scripts/export_featured_lake_imagery.js` in Google Earth Engine Code Editor (`code.earthengine.google.com`).
2. Download the Drive folder `glof_demo_imagery/` (21 GeoTIFFs + `featured_lake_imagery_manifest.csv`) into `web/data_raw/imagery/`.
3. Convert to aligned offline RGBA PNGs + `public/imagery/manifest.json`:

```powershell
npm run imagery:convert
```

Requires Python `numpy`, `Pillow`, and `rasterio`. If no imagery is present, an empty manifest is emitted so the UI shows an honest empty state with zero 404 errors.

## Project Notes
- **Pages:** Map (`#/`), Lake Timeline (`#/lake/:glId`), Compare (`#/compare`), How it works (`#/how-it-works`), Limitations (`#/limitations`).
- **Basemaps:** Esri World Imagery, OpenTopoMap, CARTO Positron (online, with attribution; mixed/undocumented dates), plus self-contained **Offline Atlas** fallback (local graticule + 494 polygons + 3 featured 2025 Sep–Nov Sentinel-2 overlays).
- **Single plan:** See [PLAN.md](./PLAN.md).
- **Live defense click path & Q&A:** See [DEMO_SCRIPT.md](./DEMO_SCRIPT.md).
- **Security note:** No secret keys, no telemetry, no remote fonts. Run `npm audit --omit=dev` anytime (`0 vulnerabilities` at scaffold time).
