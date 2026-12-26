"""Convert downloaded GEE RGBA GeoTIFFs into offline-ready PNGs + manifest.json.

Reads raw GeoTIFFs and featured_lake_imagery_manifest.csv from
web/data_raw/imagery/ (checking nested glof_demo_imagery/ automatically) and
writes exact-extent RGBA PNGs plus web/public/imagery/manifest.json.
If no GeoTIFFs are present, emits an empty manifest so the UI shows an honest
empty state with zero 404 requests.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
from PIL import Image
import rasterio

WEB_DIR = Path(__file__).resolve().parents[1]
RAW_IMAGERY_DIR = WEB_DIR / "data_raw" / "imagery"
OUT_IMAGERY_DIR = WEB_DIR / "public" / "imagery"


def find_manifest_and_tiffs() -> tuple[Path | None, dict[str, Path]]:
    if not RAW_IMAGERY_DIR.exists():
        return None, {}
    manifests = list(RAW_IMAGERY_DIR.rglob("featured_lake_imagery_manifest.csv"))
    manifest_path = manifests[0] if manifests else None
    tiffs = {p.stem: p for p in RAW_IMAGERY_DIR.rglob("*.tif")}
    tiffs.update({p.stem: p for p in RAW_IMAGERY_DIR.rglob("*.tiff")})
    return manifest_path, tiffs


def main() -> None:
    OUT_IMAGERY_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path, tiffs = find_manifest_and_tiffs()

    if not manifest_path or not tiffs:
        out = {
            "generatedFrom": "none",
            "frameCount": 0,
            "lakes": {},
        }
        (OUT_IMAGERY_DIR / "manifest.json").write_text(
            json.dumps(out, indent=2), encoding="utf-8"
        )
        print("No GEE imagery found — wrote empty manifest.json.")
        return

    lakes_out: dict[str, dict] = {}
    frame_count = 0

    with manifest_path.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))

    # Sanity-check alignment within each lake across all years
    lake_grids: dict[str, tuple] = {}

    for row in rows:
        gl_id = row["GL_ID"].strip()
        year = int(row["year"])
        prefix = row["file_prefix"].strip()
        tif_path = tiffs.get(prefix)
        if tif_path is None:
            print(f"WARN: missing GeoTIFF for {prefix}")
            continue

        with rasterio.open(tif_path) as src:
            if src.count < 3:
                raise ValueError(f"{tif_path.name}: expected 3 or 4 bands, got {src.count}")
            if str(src.crs) != "EPSG:4326":
                raise ValueError(f"{tif_path.name}: expected EPSG:4326, got {src.crs}")

            arr = src.read()  # (bands, height, width)
            if src.count >= 4:
                rgba = np.transpose(arr[:4], (1, 2, 0)).astype(np.uint8)
            else:
                rgb = np.transpose(arr[:3], (1, 2, 0)).astype(np.uint8)
                alpha = np.full((src.height, src.width, 1), 255, dtype=np.uint8)
                rgba = np.concatenate([rgb, alpha], axis=2)

            bounds = [
                round(src.bounds.left, 7),
                round(src.bounds.bottom, 7),
                round(src.bounds.right, 7),
                round(src.bounds.top, 7),
            ]
            grid_key = (src.width, src.height, tuple(bounds))
            if gl_id in lake_grids and lake_grids[gl_id] != grid_key:
                raise ValueError(
                    f"Grid mismatch for {gl_id} year {year}: {grid_key} != {lake_grids[gl_id]}"
                )
            lake_grids[gl_id] = grid_key

            valid_pixel_pct = round(float((rgba[:, :, 3] > 0).mean() * 100.0), 2)
            out_dir = OUT_IMAGERY_DIR / gl_id
            out_dir.mkdir(parents=True, exist_ok=True)
            out_png = out_dir / f"{year}.png"
            Image.fromarray(rgba, mode="RGBA").save(out_png, optimize=True)

        lake_entry = lakes_out.setdefault(
            gl_id,
            {
                "glId": gl_id,
                "bounds": bounds,  # [west, south, east, north] in EPSG:4326
                "width": src.width,
                "height": src.height,
                "scaleM": float(row.get("scale_m") or 10),
                "season": row.get("season", "Sep-Nov"),
                "stretch": {
                    "min": float(row.get("stretch_min") or 0),
                    "max": float(row.get("stretch_max") or 3500),
                    "gamma": float(row.get("stretch_gamma") or 1.35),
                },
                "cloudProbMax": float(row.get("cloud_prob_max") or 40),
                "maskSnow": row.get("mask_snow", "false").lower() == "true",
                "frames": {},
            },
        )
        lake_entry["frames"][str(year)] = {
            "year": year,
            "url": f"imagery/{gl_id}/{year}.png",
            "sceneCount": int(float(row["scene_count"])) if row.get("scene_count") else 0,
            "validPixelPct": valid_pixel_pct,
            "firstSceneDate": row.get("first_scene_date") or None,
            "lastSceneDate": row.get("last_scene_date") or None,
            "sizeBytes": out_png.stat().st_size,
        }
        frame_count += 1

    out = {
        "generatedFrom": manifest_path.name,
        "sensor": "COPERNICUS/S2_SR_HARMONIZED (true color B4/B3/B2, Sep-Nov median)",
        "frameCount": frame_count,
        "lakes": lakes_out,
    }
    (OUT_IMAGERY_DIR / "manifest.json").write_text(
        json.dumps(out, indent=2), encoding="utf-8"
    )
    total_kb = sum(p.stat().st_size for p in OUT_IMAGERY_DIR.rglob("*.png")) / 1024
    print(f"Converted {frame_count} GeoTIFF frames across {len(lakes_out)} lakes ({total_kb:.1f} KB total PNG).")
    for gid, info in lakes_out.items():
        years = sorted(info["frames"].keys())
        print(f"  {gid}: {info['width']}x{info['height']} px, bounds={info['bounds']}, years={years[0]}..{years[-1]}")


if __name__ == "__main__":
    main()
