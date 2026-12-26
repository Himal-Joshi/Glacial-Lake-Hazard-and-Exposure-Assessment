# Contributing to Nepal Glacial Lake Atlas

Thank you for helping keep this demo accurate, minimal, and reliable for live presentation.

## Scope & Boundaries

- **Do not modify the separate research repository (`multisensor-glof`)** from pull requests here. This repo only builds the static presentation site under `web/`.
- **Do not commit** `web/data_raw/`, `web/node_modules/`, `web/dist/`, secrets, or third-party basemap tile caches.
- **Do not hand-edit** generated JSON files under `web/public/data/` or PNGs under `web/public/imagery/`. Update the source inputs or Python converter scripts and regenerate instead.

## Data Honesty Rules (Required for All PRs)

1. Never invent, simulate, or interpolate missing observations — represent missing values as `null` / `"Not available"` and keep chart gaps disconnected (`connectNulls: false`).
2. Never present anomaly scores or percentiles as flood (GLOF) probabilities. Never label any lake `"safe"`, `"dangerous"`, or `"high risk"`.
3. Keep exposure mapping, hazard labels, and the XGBoost classifier clearly marked as **Work remaining** until implemented and validated.
4. Keep the low-confidence area estimate flag (`> 2×` or `< 0.5×` inventory area) visible and exclude flagged lakes from growth/change rankings.
5. Never show batch-level `S1_observations` or `S2_observations` as per-lake counts.
6. Only assign human-readable lake names when verified; otherwise display `GL_ID` (with candidate names labeled *"confirm on map"*).
7. Report baseline vs model comparisons plainly (including where the simpler seasonal baseline scores higher).

## Local Development & Verification

```powershell
# 1. Regenerate & verify data (if source files in web/data_raw/source/ changed)
python web/scripts/build_data.py --verify

# 2. Convert GEE GeoTIFF imagery (if web/data_raw/imagery/ changed)
python web/scripts/convert_imagery.py

# 3. Install & run
cd web
npm install
npm run start
```

Before opening a pull request, run:

```powershell
cd web
npm run build
npm audit --omit=dev
```

Also verify in a real browser that:
- Console has `0` errors and `0` unexpected 404s.
- **Offline Atlas** mode works cleanly with no external tile requests.
- Layout reads clearly at `1366×768` and `1920×1080`.

## Pull Request Style

- Use conventional commit prefixes (`feat:`, `fix:`, `docs:`, `chore:`).
- Keep changes small and focused — avoid adding new runtime dependencies or backend services when static files or browser APIs suffice.
- Include brief verification output (build exit status, `build_data.py --verify` output, or screenshots for UI edits).
