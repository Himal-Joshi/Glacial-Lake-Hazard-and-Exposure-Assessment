# Nepal Glacial Lake Atlas — Live Demo Website

Interactive, offline-ready demonstration website for the final-year major project:

**"A Multi-Sensor Machine Learning Framework for Dynamic Glacial Lake Hazard and Exposure Assessment in Nepal"**

Built to run reliably on one laptop during a live defense, using only real outputs from the project's multi-sensor dataset and experiments. No backend, database, login, or secret keys.

> **Important interpretation note:** Anomaly scores and percentiles measure *unusual satellite behavior compared with a lake's own history*. They are **not** outburst flood (GLOF) probabilities. No lake in this demo is labeled "safe", "dangerous", or "high risk".

---

## Architecture

```mermaid
flowchart LR
  subgraph SRC["1. Upstream Sources (Read-Only)"]
    S1["GEE 5 Sensors<br/>S2 · S1 · GPM · ERA5 · LST"]
    S2["Shapefile Inventory<br/>494 lakes · EPSG:4326"]
    S3["Model Outputs<br/>LSTM AE + Seasonal CSVs"]
    S4["GEE Sep–Nov Exports<br/>21 RGBA GeoTIFFs"]
  end

  subgraph PIPE["2. Python Build Pipeline"]
    P1["build_data.py --verify<br/>join · flag · spot checks"]
    P2["convert_imagery.py<br/>GeoTIFF to RGBA PNG"]
  end

  subgraph PUB["3. Static Assets (web/public/)"]
    A1["lakes.geojson + index.json<br/>+ 494 lake JSONs"]
    A2["model_results.json"]
    A3["imagery/*.png<br/>+ manifest.json"]
  end

  subgraph APP["4. Client-Only Web App"]
    U1["MapLibre GL Map<br/>Online / Offline Atlas"]
    U2["ECharts Timeline<br/>& Compare + Swipe"]
    U3["How It Works<br/>& Limitations"]
  end

  subgraph HOST["5. Delivery"]
    H1["GitHub Pages<br/>deploy-pages.yml"]
    H2["Local Offline Preview<br/>npm run preview"]
  end

  S1 --> S3
  S2 --> P1
  S3 --> P1
  S4 --> P2
  P1 --> A1
  P1 --> A2
  P2 --> A3
  A1 --> U1
  A1 --> U2
  A2 --> U3
  A3 --> U1
  A3 --> U2
  U1 --> H1
  U2 --> H1
  U3 --> H1
  U1 --> H2
  U2 --> H2
  U3 --> H2
```

---

## What's Inside

| Page | Route | What it shows |
| --- | --- | --- |
| **Map** | `#/` | All **494 glacial lakes** (`lake_inventory_5districts/glaciers_clipped.shp`), clustered zoomed out and polygons zoomed in. Search, basin/sub-basin/elevation filters, color-blind-safe measures, low-confidence filter, attributed basemaps, and a self-contained **Offline Atlas** fallback. |
| **Lake Timeline** | `#/lake/:glId` | Play/Pause timeline slider (`2015-01`–`2025-12`), synchronized cursor across 6 ECharts (missing months remain blank gaps), mapped inventory outline drawn over annual Sep–Nov Sentinel-2 composites (`2019–2025`, 3 featured lakes), and Sep–Nov median area bars showing `monthsUsed/3`. |
| **Compare** | `#/compare` | Side-by-side comparison of two lakes on shared Y-axis scales; one lake across two years with a pixel-aligned **image swipe slider**; and LSTM vs Seasonal score diagnostics (per-feature squared errors and signed S2 differences). |
| **How it works** | `#/how-it-works` | 5-stage visual pipeline, `latent16_hidden48` LSTM autoencoder architecture summary, reconstruction MSE tables, rank agreement (Spearman ρ = `0.5376`), and exploratory 2023 synthetic ROC-AUC comparison. |
| **Limitations** | `#/limitations` | Completed work vs **Work remaining**, why scores are not flood probabilities, low-confidence area stats, why batch-level observation counts are hidden, pre-2019 optical sparsity, and the seasonal review audit table. |

---

## Key Verified Results

- **Study inventory:** 494 glacial lakes across Koshi (355), Gandaki (135), and Karnali (4) — joined 1-to-1 on `(GL_ID, date)` with the multi-sensor source snapshot (`aviskarrr/multisensor-glof` `main`, commit `6dba6b21`), including lake-level anomaly percentile summaries (`<45`, `45–50`, `50–55`, `55–60`, `≥60` classes) and `≥90th percentile` month counts.
- **Low-confidence area estimates:** **252 / 494** lakes (51.0%) differ by `> 2×` or `< 0.5×` from inventory area using 2019–2025 median Sentinel-2 water area (**241 / 494** over 2015–2025). Flagged explicitly and excluded from change rankings.
- **Model comparison (exploratory 2023 synthetic tests):** Leave-one-year-out **seasonal baseline scored higher overall** than the selected leakage-safe LSTM autoencoder (`latent16_hidden48`) — composite ROC-AUC **0.8704** vs **0.8472** (while LSTM achieved lower 4-feature reconstruction MSE: `0.42918` vs `0.57855`). Because 2023 data also guided early stopping and selection, these tests are exploratory.
- **Featured offline Sentinel-2 imagery:** 21 fixed-extent Sep–Nov true-color composites (`2019–2025`, 10 m, 97.8%–100.0% valid pixels) for `GL086925E27898N` (Imja*), `GL084485E28488N` (Thulagi*), and `GL083851E28690N` (Tilicho*).  
  *\*`glaciers_clipped.dbf` has no lake-name column; candidate names are matched by coordinates and Sentinel-2 morphology and labeled "confirm on map".*
- **Work remaining (not built yet):** OSM exposure mapping (settlements, trekking routes, buildings), hazard/GLOF ground-truth labels, XGBoost risk classifier & SHAP interpretability, independent non-2023 benchmark, multi-seed stability run, and automated ingestion/CI.

---

## Quick Start

Requires Node.js `>= 20.19` (or `>= 22.12`).

```powershell
cd web
npm install
npm run start
```

### Offline defense build (recommended for presentation day)

```powershell
cd web
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/`. Click **Offline Atlas** in the top bar (it also auto-switches if the browser loses connectivity or basemap tiles fail).

For the full 5-minute presentation click path and Q&A notes, see [web/DEMO_SCRIPT.md](web/DEMO_SCRIPT.md).  
For data rebuild and Google Earth Engine imagery conversion steps, see [web/README.md](web/README.md).

---

## Repository Structure

```text
.
├── lake_inventory_5districts/   # 494-lake study-area shapefile (EPSG:4326)
└── web/                         # Static Vite + React + TypeScript demo app
    ├── public/
    │   ├── data/                # Prebuilt index.json, lakes.geojson, model_results.json, 494 lake JSONs
    │   └── imagery/             # 21 offline Sep–Nov Sentinel-2 PNGs + manifest.json
    ├── scripts/
    │   ├── build_data.py        # Shapefile + CSV -> JSON/GeoJSON converter + 12 spot checks
    │   ├── convert_imagery.py   # GEE GeoTIFF -> RGBA PNG + exact-bounds manifest.json
    │   └── export_featured_lake_imagery.js  # Google Earth Engine Code Editor export script
    ├── src/                     # React pages, MapLibre map, ECharts visualizations, CSS theme
    ├── PLAN.md                  # Single unified plan & data contract
    ├── DEMO_SCRIPT.md           # 5-minute live defense script & honest Q&A
    └── README.md                # Web app setup & pipeline instructions
```

Raw downloaded source CSVs and GeoTIFFs (`web/data_raw/`), `web/node_modules/`, and `web/dist/` are excluded via `.gitignore`.
The upstream research repository (`multisensor-glof`) is kept separate and unmodified.

## Tech Stack

- **Frontend:** Vite 8, React 19, TypeScript 5.9, MapLibre GL 6, ECharts 6
- **Data scripts:** Python 3.12 (`pandas`, `numpy`, `rasterio`, `Pillow`)
- **Imagery source:** `COPERNICUS/S2_SR_HARMONIZED` + `COPERNICUS/S2_CLOUD_PROBABILITY` via Google Earth Engine

## Documentation & Governance

- [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md) — Generated JSON/GeoJSON contract, provenance (`6dba6b21`), and derived rules
- [docs/IMAGERY_PIPELINE.md](docs/IMAGERY_PIPELINE.md) — GEE export settings, fixed extents, and PNG conversion
- [CONTRIBUTING.md](CONTRIBUTING.md) — Data honesty rules, verification checks, and PR guidelines
- [SECURITY.md](SECURITY.md) — Threat surface, dependency policy, and vulnerability reporting
- [LICENSE](LICENSE) — MIT License
