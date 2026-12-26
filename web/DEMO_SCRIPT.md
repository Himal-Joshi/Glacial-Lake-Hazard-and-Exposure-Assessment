# 5-Minute Live Defense Demo Script

**Before presenting:** Start `npm run preview` inside `web/`, open `http://127.0.0.1:4173/` in Chrome (`1366×768` or `1920×1080`, `100%` zoom). Test **Offline Atlas** toggle once if venue Wi-Fi is unreliable.

---

## Five-Minute Click Path

### 0:00–1:00 — Map (Home, `#/`)
- Show all **494 glacial lakes** from `lake_inventory_5districts/glaciers_clipped.shp` (Koshi 355, Gandaki 135, Karnali 4).
- Toggle **Color by measure**: `Est. area` → `Est. Δ area` → `LSTM score` → `Seasonal score`. Point out the amber outline marking the **252 / 494 low-confidence area estimates** (muted grey on `Est. Δ area`).
- Toggle **Hide low-confidence area estimates** on and off to show why we never rank unscreened lakes as "fastest growing".
- Click the **Imja?** chip (`GL086925E27898N`) — map flies to the real polygon + 2025 Sep–Nov Sentinel-2 overlay; side panel shows inventory area (`1.343 km²`), 2019–25 median (`1.364 km²`, ratio `1.02×`), and Sep–Nov sparkline.

### 1:00–2:30 — Lake Timeline (`#/lake/GL086925E27898N`)
- Click **Open full timeline →**.
- Click **Play** (or scrub the slider from `2019` → `2025`). Show the synchronized vertical cursor updating all 6 charts, the live KPI readout, and the real Sep–Nov Sentinel-2 composite with the mapped inventory outline drawn directly over it.
- Pause on **`2025-10`**: point out the bright white snow cover in the Sep–Nov 2025 composite and the dip in estimated water area (`1.98` → `1.63 km²`). Explain that this is why we call it **change in estimated area**, never *proven physical growth or shrinkage*.
- Briefly show an early missing month (`2015-06`) — charts show blank **gaps** (no smoothing across missing data) and KPIs read **`Not available`**.
- Mention the anomaly score panel (bottom-right): separate y-axes because raw scales differ; scores flag unusual behavior vs the lake's own history, **not** flood probability.

### 2:30–3:30 — Compare (`#/compare`)
- **Two Lakes:** `GL086925E27898N` (Imja?) vs `GL084485E28488N` (Thulagi?) — point out **identical shared Y-axes** so scale differences are visually honest.
- **One Lake: Two Years:** Drag the **image swipe slider** between `Sep–Nov 2019` and `Sep–Nov 2025` (with inventory outline toggled on). Point out the pixel-aligned fixed extent and the `monthsUsed / 3` table underneath. (Try `GL083851E28690N` Tilicho? if time allows.)
- **LSTM vs Seasonal:** Show both scores side by side plus per-feature LSTM squared errors and seasonal signed S2 differences.

### 3:30–4:15 — How It Works (`#/how-it-works`)
- Walk the 5-stage SVG pipeline left to right: 5 GEE sensors → `(GL_ID, date)` join → mask & scale → two parallel detectors → anomaly score (`≠ flood probability`).
- Point straight at the **exploratory 2023 synthetic ROC-AUC table**: **Seasonal baseline `0.8704` vs LSTM `latent16_hidden48` `0.8472`** (while LSTM had 25.8% lower reconstruction MSE, `0.429` vs `0.579`). Explain why we keep and report the stronger simple baseline honestly.

### 4:15–5:00 — Limitations & Next Steps (`#/limitations`)
- Show **Completed** vs **Work remaining** (exposure mapping with OSM settlements/routes, GLOF hazard labels, XGBoost classifier & SHAP are **not built yet**).
- Briefly show the **Seasonal Review Audit Table**: **9 / 14** top-ranked lakes have low-confidence area estimates (`>2×` or `<0.5×` inventory).

---

## Short, Honest Answers to Likely Teacher Questions

1. **"Did your LSTM beat a simple baseline?"**
   - No — on our exploratory 2023 synthetic composite, the leave-one-year-out seasonal baseline scored **0.8704** vs **0.8472** for the selected LSTM (`latent16_hidden48`). The LSTM achieved **25.8% lower** 4-feature reconstruction MSE (`0.429` vs `0.579`), so it models seasonal shape well, but lower MSE did not beat the simpler baseline at synthetic anomaly ranking. We also note 2023 informed both early stopping and evaluation, so this is exploratory rather than independent proof.

2. **"Does a high anomaly score mean a lake is about to burst (GLOF)?"**
   - No. It only measures how unusual a lake's satellite observations look compared with its own 2019–2022 behavior. Shadow, fresh snow, partial ice, or neighboring ponds can raise it. We never label any lake "safe", "dangerous", or "high risk".

3. **"Where is the XGBoost classifier and exposure mapping?"**
   - Not built yet. They are listed explicitly under **Work remaining** on the Limitations page. This demo covers the validated multi-sensor data pipeline, anomaly detection experiments, and visual exploration.

4. **"Why are more than half of your lakes flagged 'low confidence'?"**
   - Our automated extraction zone can extend beyond the mapped polygon, and mountain shadow, snow, or neighboring ponds affect `NDWI > 0` pixels. Comparing each lake's 2019–2025 median S2 area against the inventory polygon flags **252 / 494** lakes (outside `0.5×`–`2×`), so we flag them explicitly and exclude them from growth rankings.

5. **"Why don't you show Sentinel-1/2 observation counts per lake?"**
   - In the GEE export scripts, `S1_observations` and `S2_observations` were computed over **batches** of lakes, not per lake (only 3–5 distinct values per month across 494 lakes; 6,073 rows had `S2_observations > 0` with null NDWI). Showing them as per-lake counts would be misleading, so they are dropped from the demo data.

6. **"Are the names Imja, Thulagi, and Tilicho officially in the shapefile?"**
   - No — `glaciers_clipped.dbf` has no name column. Those three IDs match the expected coordinates, basins, areas, and Sentinel-2 morphology, so we show the `GL_ID` alongside the candidate name marked *"confirm on map"*. All other 491 lakes are labeled strictly by `GL_ID`.

7. **"Can this run if the classroom Wi-Fi drops?"**
   - Yes. `npm run build && npm run preview` serves everything locally, including all 494 polygons, 494 JSON series, 21 Sentinel-2 PNGs, and an **Offline Atlas** fallback style with zero external requests.
