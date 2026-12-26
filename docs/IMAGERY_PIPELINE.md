# Satellite Imagery Pipeline

The demo bundles **21 real Sentinel-2 true-color composites** (3 featured lakes × 7 years, `2019–2025`, September–November median) so timeline playback and year-vs-year swipe comparisons work fully offline.

## 1. Google Earth Engine Export

Script: [`web/scripts/export_featured_lake_imagery.js`](../web/scripts/export_featured_lake_imagery.js)

- **Collection:** `COPERNICUS/S2_SR_HARMONIZED` joined with `COPERNICUS/S2_CLOUD_PROBABILITY` on `system:index`.
- **Season window:** `YYYY-09-01` (inclusive) to `YYYY-12-01` (exclusive) for `2019..2025`.
- **Cloud mask:** `CLOUDY_PIXEL_PERCENTAGE < 80` scene pre-filter; pixel-level `probability < 40`; `SCL` excludes `0` (no data), `1` (defective), `3` (cloud shadow), `8`/`9` (cloud med/high), and `10` (cirrus). Terrain shadow (`SCL == 2`) and snow/ice (`SCL == 11`) are retained so valley walls and glaciers do not turn into transparent holes.
- **Fixed reflectance stretch:** `B4/B3/B2`, `min = 0`, `max = 3500`, `gamma = 1.35` across every lake and year (avoids per-year auto-stretch artifacts).
- **Output format:** 4-band `uint8` RGBA GeoTIFF (`alpha = 0` marks cloud/nodata pixels; dark valid pixels keep `alpha = 255`) at native `10 m` scale in `EPSG:4326`, plus `featured_lake_imagery_manifest.csv`.

### Fixed Export Extents (`EPSG:4326`)

| `GL_ID` | Candidate Name | Grid (px) | Bounds `[west, south, east, north]` |
| --- | --- | ---: | --- |
| `GL086925E27898N` | Imja (confirm on map) | `406 × 234` | `[86.9057155, 27.8881980, 86.9421871, 27.9092186]` |
| `GL084485E28488N` | Thulagi (confirm on map) | `323 × 333` | `[84.4720896, 28.4737199, 84.5011052, 28.5036338]` |
| `GL083851E28690N` | Tilicho (confirm on map) | `436 × 510` | `[83.8331179, 28.6678458, 83.8722845, 28.7136599]` |

## 2. Local Conversion to Offline PNGs

Place the downloaded Google Drive folder `glof_demo_imagery/` under `web/data_raw/imagery/` (gitignored), then run:

```powershell
cd web
npm run imagery:convert
```

[`web/scripts/convert_imagery.py`](../web/scripts/convert_imagery.py):
- Validates `EPSG:4326` CRS and identical pixel dimensions/bounds across all years for each lake.
- Writes optimized RGBA PNGs (`4.8 MB` total across 21 frames) to `web/public/imagery/<GL_ID>/<year>.png`.
- Emits `web/public/imagery/manifest.json` with exact GeoTIFF bounds, scene counts, acquisition date ranges, valid-pixel %, and stretch parameters.
- Writes an empty manifest (`frameCount: 0`) if raw GeoTIFFs are absent so the UI displays an honest empty state with zero 404 requests.

## Visual Interpretation Caveat

Heavy seasonal snow appears bright white under the fixed `0–3500` stretch (for example, `GL086925E27898N` Sep–Nov 2025), which reduces visible open water and explains temporary dips in satellite-estimated water area.
