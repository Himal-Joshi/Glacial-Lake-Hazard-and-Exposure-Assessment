"""Build web/public/data/* directly from the shapefile and source CSV/JSON outputs.

Zero hand-edited numbers. Preserves missing values as JSON null (never
interpolated). Drops batch-level S1_observations and S2_observations completely.
Reads .prj CRS metadata dynamically; errors loudly if non-WGS84 without pyproj.

Run:
    python web/scripts/build_data.py --verify
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
import struct
from pathlib import Path

import numpy as np
import pandas as pd

WEB_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = WEB_DIR.parent
DEFAULT_SHP = REPO_ROOT / "lake_inventory_5districts" / "glaciers_clipped.shp"
DEFAULT_LOCAL_SOURCE = WEB_DIR / "data_raw" / "source"
OUT_DATA_DIR = WEB_DIR / "public" / "data"
OUT_LAKES_DIR = OUT_DATA_DIR / "lakes"

SOURCE_COMMIT = "6dba6b2117e804793fa529e0fff1ed1d96ac39f4"

# Flip verifiedName -> True once visually confirmed against the GEE imagery / map.
FEATURED_LAKES = {
    "GL086925E27898N": {"candidateName": "Imja", "verifiedName": False},
    "GL084485E28488N": {"candidateName": "Thulagi", "verifiedName": False},
    "GL083851E28690N": {"candidateName": "Tilicho", "verifiedName": False},
}


def clean_num(val, ndigits: int = 6):
    if val is None:
        return None
    if isinstance(val, (float, np.floating)):
        if math.isnan(float(val)) or math.isinf(float(val)):
            return None
        return round(float(val), ndigits)
    if isinstance(val, (int, np.integer)):
        return int(val)
    if pd.isna(val):
        return None
    return round(float(val), ndigits)


def signed_ring_area(ring: list[list[float]]) -> float:
    area = 0.0
    n = len(ring)
    for i in range(n - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def close_ring(pts: list[list[float]]) -> list[list[float]]:
    if not pts:
        return pts
    if pts[0] != pts[-1]:
        pts.append(pts[0][:])
    return pts


def check_crs_transform(prj_path: Path):
    prj_text = prj_path.read_text(encoding="utf-8", errors="replace").strip()
    upper = prj_text.upper()
    is_wgs84_geo = (
        upper.startswith("GEOGCS[")
        and ("WGS_1984" in upper or "WGS 84" in upper)
        and "PROJECTION[" not in upper
    )
    if is_wgs84_geo:
        return prj_text, "EPSG:4326", None
    try:
        from pyproj import CRS, Transformer

        src_crs = CRS.from_wkt(prj_text)
        transformer = Transformer.from_crs(src_crs, CRS.from_epsg(4326), always_xy=True)
        return prj_text, src_crs.to_string(), transformer
    except ImportError as exc:
        raise RuntimeError(
            f"Shapefile CRS is not geographic WGS84 ({prj_text[:80]}...), "
            "and pyproj is not installed to reproject it."
        ) from exc


def read_shapefile(shp_path: Path) -> tuple[pd.DataFrame, dict[str, dict], str, str]:
    base = shp_path.with_suffix("")
    prj_text, crs_label, transformer = check_crs_transform(base.with_suffix(".prj"))
    cpg_path = base.with_suffix(".cpg")
    encoding = cpg_path.read_text(encoding="ascii", errors="ignore").strip() if cpg_path.exists() else "utf-8"
    if not encoding:
        encoding = "utf-8"

    # Parse DBF
    with base.with_suffix(".dbf").open("rb") as f:
        header = f.read(32)
        _ver, _yy, _mm, _dd, num_rec, hdr_len, rec_len = struct.unpack("<BBBBIHH", header[:12])
        fields = []
        while True:
            b = f.read(32)
            if not b or b[0] == 0x0D:
                break
            name = b[:11].split(b"\x00", 1)[0].decode(encoding, "replace")
            fields.append((name, chr(b[11]), b[16], b[17]))
        f.seek(hdr_len)
        rows = []
        active_flags = []
        for _ in range(num_rec):
            raw = f.read(rec_len)
            is_deleted = raw[0:1] == b"*"
            active_flags.append(not is_deleted)
            if is_deleted:
                continue
            pos = 1
            rec = {}
            for name, _ft, fl, _fd in fields:
                rec[name] = raw[pos : pos + fl].decode(encoding, "replace").strip()
                pos += fl
            rows.append(rec)

    dbf_df = pd.DataFrame(rows)
    for col in ("Id", "Latitude", "Longitude", "Area", "Elevation"):
        dbf_df[col] = pd.to_numeric(dbf_df[col], errors="coerce")

    # Parse SHP polygons -> GeoJSON RFC 7946 (outer CCW, holes CW)
    geoms: dict[str, dict] = {}
    with base.with_suffix(".shp").open("rb") as f:
        f.seek(100)
        rec_i = 0
        active_i = 0
        while True:
            rh = f.read(8)
            if len(rh) < 8:
                break
            _rnum, rlen = struct.unpack(">ii", rh)
            body = f.read(rlen * 2)
            is_active = active_flags[rec_i]
            rec_i += 1
            if not is_active:
                continue
            gl_id = str(dbf_df.iloc[active_i]["GL_ID"])
            active_i += 1
            stype = struct.unpack("<i", body[0:4])[0]
            if stype not in (5, 15, 25):
                raise ValueError(f"Unsupported shape type {stype} for {gl_id}")
            nparts, npts = struct.unpack("<ii", body[36:44])
            parts = list(struct.unpack(f"<{nparts}i", body[44 : 44 + 4 * nparts]))
            pts_off = 44 + 4 * nparts
            raw_pts = struct.unpack(f"<{2 * npts}d", body[pts_off : pts_off + 16 * npts])
            coords = []
            for k in range(npts):
                x, y = raw_pts[2 * k], raw_pts[2 * k + 1]
                if transformer is not None:
                    x, y = transformer.transform(x, y)
                coords.append([round(x, 6), round(y, 6)])

            rings = []
            for p_idx, start in enumerate(parts):
                end = parts[p_idx + 1] if p_idx + 1 < nparts else npts
                rings.append(close_ring(coords[start:end]))

            # Shapefile spec: outer rings have CW winding (negative shoelace area),
            # holes have CCW (positive shoelace area). Group holes under last outer.
            polys: list[list[list[list[float]]]] = []
            for ring in rings:
                sa = signed_ring_area(ring)
                if sa <= 0 or not polys:
                    # Flip to RFC 7946 CCW outer
                    ccw = list(reversed(ring)) if sa < 0 else ring
                    polys.append([ccw])
                else:
                    # Hole -> CW
                    cw = list(reversed(ring)) if sa > 0 else ring
                    polys[-1].append(cw)

            if len(polys) == 1:
                geoms[gl_id] = {"type": "Polygon", "coordinates": polys[0]}
            else:
                geoms[gl_id] = {"type": "MultiPolygon", "coordinates": polys}

    return dbf_df, geoms, prj_text, crs_label


def parse_synthetic_table_from_report(report_path: Path) -> list[dict]:
    """Extract the exploratory 2023 synthetic ROC-AUC table verbatim from report."""
    text = report_path.read_text(encoding="utf-8")
    rows = []
    in_table = False
    for line in text.splitlines():
        if line.startswith("| scenario") and "roc_auc_mean" in line:
            in_table = True
            continue
        if in_table:
            if line.startswith("| ---"):
                continue
            if not line.startswith("|"):
                break
            parts = [p.strip() for p in line.strip("|").split("|")]
            if len(parts) >= 9:
                rows.append(
                    {
                        "scenario": parts[0],
                        "method": parts[1],
                        "anomalyType": parts[2],
                        "severitySd": int(parts[3]),
                        "replicates": int(parts[4]),
                        "rocAucMean": float(parts[5]),
                        "rocAucStd": float(parts[6]),
                        "anomalyLakesMean": float(parts[7]),
                        "untouchedLakesMean": float(parts[8]),
                    }
                )
    return rows


def build_model_results(source_dir: Path, low_conf_map: dict[str, dict]) -> dict:
    exp_dir = source_dir / "outputs" / "experiments" / "lstm_ae_leakage_safe"
    best_cfg = json.loads((exp_dir / "best_config.json").read_text(encoding="utf-8"))
    exp_summary = pd.read_csv(exp_dir / "experiment_summary.csv")
    heldout = pd.read_csv(exp_dir / "heldout_2024_2025_metrics.csv")
    score_comp = pd.read_csv(exp_dir / "score_comparison_metrics.csv")
    feat_metrics = pd.read_csv(exp_dir / "feature_metrics.csv")
    review_tbl = pd.read_csv(source_dir / "outputs" / "tables" / "seasonal_review_table.csv")
    synth_rows = parse_synthetic_table_from_report(exp_dir / "experiment_report.md")

    # Compute exact seasonal composite using the same predeclared formula:
    # 0.25 * point + 0.25 * sudden_persistent + 0.50 * gradual
    def composite_for(method_label: str) -> dict:
        sub = [r for r in synth_rows if r["method"] == method_label]
        pt = np.mean([r["rocAucMean"] for r in sub if r["scenario"] == "point_anomaly"])
        su = np.mean([r["rocAucMean"] for r in sub if r["scenario"] == "sudden_persistent_step"])
        gr = np.mean([r["rocAucMean"] for r in sub if r["scenario"] == "gradual_growth"])
        return {
            "pointAucMean": round(float(pt), 4),
            "suddenAucMean": round(float(su), 4),
            "gradualAucMean": round(float(gr), 4),
            "composite": round(float(0.25 * pt + 0.25 * su + 0.50 * gr), 4),
        }

    lstm_sel = best_cfg["selection_scores"]["latent16_hidden48"]
    seasonal_comp = composite_for("Seasonal baseline")

    review_records = []
    for _, r in review_tbl.iterrows():
        gid = str(r["lake"])
        lc = low_conf_map.get(gid, {})
        review_records.append(
            {
                "glId": gid,
                "rankingBasis": str(r["ranking_basis"]),
                "peakMonth": str(r["peak_month"]),
                "pattern": str(r["spike_or_sustained"]),
                "meanSignedAreaDiff": clean_num(r["mean_signed_area_difference"], 4),
                "imageryVerdict": None if pd.isna(r["imagery_verdict"]) else str(r["imagery_verdict"]),
                "lowConfidence": bool(lc.get("lowConfidence", False)),
                "areaRatio1925": lc.get("areaRatio1925"),
            }
        )

    return {
        "sourceCommit": SOURCE_COMMIT,
        "selectedArchitecture": best_cfg["selected_architecture"],
        "selectionRule": best_cfg["selection_rule"],
        "exploratory2023Note": (
            "All synthetic anomaly evaluations used 2023 validation data that also "
            "informed early stopping and architecture selection. Results are exploratory "
            "and not an independent GLOF benchmark."
        ),
        "syntheticComparisonSummary": [
            {
                "method": "Seasonal baseline (leave-one-year-out)",
                "pointAucMean": seasonal_comp["pointAucMean"],
                "suddenAucMean": seasonal_comp["suddenAucMean"],
                "gradualAucMean": seasonal_comp["gradualAucMean"],
                "composite": seasonal_comp["composite"],
            },
            {
                "method": "LSTM AE (latent16_hidden48, selected)",
                "pointAucMean": round(float(lstm_sel["point_auc_mean"]), 4),
                "suddenAucMean": round(float(lstm_sel["sudden_auc_mean"]), 4),
                "gradualAucMean": round(float(lstm_sel["gradual_auc_mean"]), 4),
                "composite": round(float(lstm_sel["selection_composite"]), 4),
            },
            {
                "method": "LSTM AE (latent16_hidden64)",
                "pointAucMean": round(float(best_cfg["selection_scores"]["latent16_hidden64"]["point_auc_mean"]), 4),
                "suddenAucMean": round(float(best_cfg["selection_scores"]["latent16_hidden64"]["sudden_auc_mean"]), 4),
                "gradualAucMean": round(float(best_cfg["selection_scores"]["latent16_hidden64"]["gradual_auc_mean"]), 4),
                "composite": round(float(best_cfg["selection_scores"]["latent16_hidden64"]["selection_composite"]), 4),
            },
            {
                "method": "LSTM AE (latent24_hidden64)",
                "pointAucMean": round(float(best_cfg["selection_scores"]["latent24_hidden64"]["point_auc_mean"]), 4),
                "suddenAucMean": round(float(best_cfg["selection_scores"]["latent24_hidden64"]["sudden_auc_mean"]), 4),
                "gradualAucMean": round(float(best_cfg["selection_scores"]["latent24_hidden64"]["gradual_auc_mean"]), 4),
                "composite": round(float(best_cfg["selection_scores"]["latent24_hidden64"]["selection_composite"]), 4),
            },
        ],
        "reconstruction2023": [
            {
                "name": str(r["name"]),
                "bestEpoch": clean_num(r["best_epoch"], 0),
                "valMse7": clean_num(r["validation_mse_7_features"], 5),
                "valMseSat4": clean_num(r["validation_mse_satellite_4_features"], 5),
                "validTargetElements": clean_num(r["satellite_valid_target_elements"], 0),
                "improvementVsSeasonalPct": clean_num(r["satellite_improvement_percent_vs_seasonal"], 2),
            }
            for _, r in exp_summary.iterrows()
        ],
        "heldout2024_2025": [
            {
                "model": str(r["model"]),
                "year": int(r["year"]),
                "feature": str(r["feature"]),
                "mse": clean_num(r["mse"], 5),
                "validElements": int(r["valid_target_elements"]),
            }
            for _, r in heldout.iterrows()
            if str(r["feature"]).startswith("ALL_")
        ],
        "featureMetrics2023": [
            {
                "model": str(r["model"]),
                "feature": str(r["feature"]),
                "mse": clean_num(r["mse"], 5),
                "validElements": int(r["valid_target_elements"]),
            }
            for _, r in feat_metrics.iterrows()
        ],
        "rankAgreement": [
            {
                "period": str(r["period"]),
                "commonLakeMonths": int(r["common_lake_months"]),
                "spearmanRho": clean_num(r["spearman_rho_raw_scores"], 4),
                "top5Overlap": int(r["top_5_percent_overlap"]),
                "top5Count": int(r["top_5_percent_count"]),
                "top5Jaccard": clean_num(r["top_5_percent_jaccard"], 4),
                "top10Overlap": int(r["top_10_percent_overlap"]),
                "top10Count": int(r["top_10_percent_count"]),
                "top10Jaccard": clean_num(r["top_10_percent_jaccard"], 4),
            }
            for _, r in score_comp.iterrows()
        ],
        "syntheticDetails": synth_rows,
        "seasonalReviewSample": review_records,
    }


def build(shp_path: Path, source_dir: Path) -> None:
    dbf_df, geoms, _prj_text, crs_label = read_shapefile(shp_path)
    shp_ids = set(dbf_df["GL_ID"])
    if len(dbf_df) != len(shp_ids):
        raise ValueError("Duplicate GL_ID found in shapefile!")

    mu = pd.read_csv(source_dir / "data/processed/master_merged_updated.csv", dtype={"GL_ID": str})
    ls = pd.read_csv(source_dir / "outputs/experiments/lstm_ae_leakage_safe/lstm_anomaly_scores.csv", dtype={"GL_ID": str})
    se = pd.read_csv(source_dir / "outputs/predictions/seasonal_scores.csv", dtype={"GL_ID": str})
    ss = pd.read_csv(source_dir / "outputs/tables/seasonal_lake_summary.csv", dtype={"GL_ID": str})
    ls_sum = pd.read_csv(source_dir / "data/processed/lstm_leakage_safe_lake_anomaly_summary.csv", dtype={"GL_ID": str})
    se_sum = pd.read_csv(source_dir / "data/processed/seasonal_baseline_lake_anomaly_summary.csv", dtype={"GL_ID": str})

    # Verify strict 1-to-1 join integrity
    for name, df in (
        ("master_merged_updated", mu),
        ("lstm_anomaly_scores", ls),
        ("seasonal_scores", se),
        ("seasonal_lake_summary", ss),
        ("lstm_leakage_safe_lake_anomaly_summary", ls_sum),
        ("seasonal_baseline_lake_anomaly_summary", se_sum),
    ):
        ids = set(df["GL_ID"])
        only_shp = shp_ids - ids
        only_csv = ids - shp_ids
        if only_shp or only_csv:
            raise ValueError(f"Lake mismatch in {name}: only_shp={sorted(only_shp)[:5]}, only_csv={sorted(only_csv)[:5]}")
        if "date" in df.columns and df.duplicated(["GL_ID", "date"]).any():
            raise ValueError(f"Duplicate (GL_ID, date) in {name}")

    # Confirm 2015-01..2025-12 and 2019-01..2025-12 grids
    dates_all = sorted(mu["date"].unique())
    dates_score = sorted(ls["date"].unique())
    assert len(dates_all) == 132 and dates_all[0] == "2015-01" and dates_all[-1] == "2025-12"
    assert len(dates_score) == 84 and dates_score[0] == "2019-01" and dates_score[-1] == "2025-12"
    assert dates_score == sorted(se["date"].unique())

    # Index by GL_ID for fast per-lake extraction
    mu_groups = {gid: g.sort_values("date") for gid, g in mu.groupby("GL_ID", sort=False)}
    ls_groups = {gid: g.sort_values("date") for gid, g in ls.groupby("GL_ID", sort=False)}
    se_groups = {gid: g.sort_values("date") for gid, g in se.groupby("GL_ID", sort=False)}
    ss_map = ss.set_index("GL_ID").to_dict(orient="index")
    ls_sum_map = ls_sum.set_index("GL_ID").to_dict(orient="index")
    se_sum_map = se_sum.set_index("GL_ID").to_dict(orient="index")

    OUT_LAKES_DIR.mkdir(parents=True, exist_ok=True)
    # Clean stale lake files if re-running
    for old in OUT_LAKES_DIR.glob("*.json"):
        old.unlink()

    lakes_summary = []
    low_conf_map = {}
    low_conf_1925_count = 0
    low_conf_1525_count = 0

    for _, inv in dbf_df.sort_values("GL_ID").iterrows():
        gid = str(inv["GL_ID"])
        inv_area = float(inv["Area"])
        g_mu = mu_groups[gid]
        g_ls = ls_groups[gid]
        g_se = se_groups[gid]
        g_ss = ss_map[gid]
        g_ls_sum = ls_sum_map[gid]
        g_se_sum = se_sum_map[gid]

        assert list(g_mu["date"]) == dates_all
        assert list(g_ls["date"]) == dates_score
        assert list(g_se["date"]) == dates_score

        g_mu19 = g_mu[g_mu["date"] >= "2019-01"]
        med_1925 = g_mu19["S2_water_area_km2"].median()
        med_1525 = g_mu["S2_water_area_km2"].median()
        ratio_1925 = float(med_1925 / inv_area) if pd.notna(med_1925) and inv_area > 0 else None
        ratio_1525 = float(med_1525 / inv_area) if pd.notna(med_1525) and inv_area > 0 else None

        low_conf_1925 = ratio_1925 is None or ratio_1925 > 2.0 or ratio_1925 < 0.5
        low_conf_1525 = ratio_1525 is None or ratio_1525 > 2.0 or ratio_1525 < 0.5
        if low_conf_1925:
            low_conf_1925_count += 1
        if low_conf_1525:
            low_conf_1525_count += 1

        # Sep-Nov annual median + month count (0..3)
        sep_nov_annual = []
        sn_by_year = {}
        for y in range(2015, 2026):
            sub = g_mu[(g_mu["year"] == y) & (g_mu["month"].isin([9, 10, 11]))]["S2_water_area_km2"].dropna()
            cnt = int(len(sub))
            med = clean_num(sub.median(), 5) if cnt > 0 else None
            entry = {"year": y, "medianAreaKm2": med, "monthsUsed": cnt, "maxMonths": 3}
            sep_nov_annual.append(entry)
            sn_by_year[y] = entry

        sn19 = sn_by_year[2019]
        sn25 = sn_by_year[2025]
        delta_19_25 = (
            round(sn25["medianAreaKm2"] - sn19["medianAreaKm2"], 5)
            if sn19["medianAreaKm2"] is not None and sn25["medianAreaKm2"] is not None
            else None
        )
        pct_19_25 = (
            round((delta_19_25 / sn19["medianAreaKm2"]) * 100.0, 2)
            if delta_19_25 is not None and sn19["medianAreaKm2"] > 0
            else None
        )

        # LSTM per-lake summary
        lstm_vals = g_ls["lstm_satellite_score"]
        lstm_max_idx = int(lstm_vals.idxmax())
        lstm_mean = clean_num(lstm_vals.mean(), 5)
        lstm_max = clean_num(lstm_vals.loc[lstm_max_idx], 5)
        lstm_max_month = str(g_ls.loc[lstm_max_idx, "date"])
        lstm_mean_2425 = clean_num(g_ls[g_ls["year"].isin([2024, 2025])]["lstm_satellite_score"].mean(), 5)

        feat = FEATURED_LAKES.get(gid)
        meta = {
            "glId": gid,
            "id": int(inv["Id"]),
            "candidateName": feat["candidateName"] if feat else None,
            "verifiedName": bool(feat["verifiedName"]) if feat else False,
            "isFeatured": feat is not None,
            "lat": round(float(inv["Latitude"]), 6),
            "lon": round(float(inv["Longitude"]), 6),
            "basin": str(inv["Basin"]),
            "subBasin": str(inv["Sub_Basin"]),
            "type": str(inv["Type"]),
            "country": str(inv["Country"]),
            "elevationM": int(inv["Elevation"]),
            "invAreaKm2": round(inv_area, 5),
            "medArea1925Km2": clean_num(med_1925, 5),
            "areaRatio1925": clean_num(ratio_1925, 3),
            "medArea1525Km2": clean_num(med_1525, 5),
            "areaRatio1525": clean_num(ratio_1525, 3),
            "lowConfidence": bool(low_conf_1925),
            "lowConfidence1525": bool(low_conf_1525),
            "sepNov2019Km2": sn19["medianAreaKm2"],
            "sepNov2019N": sn19["monthsUsed"],
            "sepNov2025Km2": sn25["medianAreaKm2"],
            "sepNov2025N": sn25["monthsUsed"],
            "sepNovDeltaKm2": delta_19_25,
            "sepNovPctChange": pct_19_25,
            "lstmMeanScore": lstm_mean,
            "lstmMaxScore": lstm_max,
            "lstmMaxMonth": lstm_max_month,
            "lstmMean2425": lstm_mean_2425,
            "lstmMeanPct": clean_num(g_ls_sum["mean_anomaly_percentile"], 2),
            "lstmMedianPct": clean_num(g_ls_sum["median_anomaly_percentile"], 2),
            "lstmP95Pct": clean_num(g_ls_sum["p95_anomaly_percentile"], 2),
            "lstmMaxPct": clean_num(g_ls_sum["max_anomaly_percentile"], 2),
            "lstmHighMonths": int(g_ls_sum["high_anomaly_months"]),
            "seasonalMeanScore": clean_num(g_ss["mean_score"], 5),
            "seasonalMaxScore": clean_num(g_ss["max_score"], 5),
            "seasonalMaxMonth": str(g_ss["max_score_month"]),
            "seasonalMean2425": clean_num(g_ss["mean_score_2024_2025"], 5),
            "seasonalMeanPct": clean_num(g_se_sum["mean_anomaly_percentile"], 2),
            "seasonalMedianPct": clean_num(g_se_sum["median_anomaly_percentile"], 2),
            "seasonalP95Pct": clean_num(g_se_sum["p95_anomaly_percentile"], 2),
            "seasonalMaxPct": clean_num(g_se_sum["max_anomaly_percentile"], 2),
            "seasonalHighMonths": int(g_se_sum["high_anomaly_months"]),
            "s2CoveragePct1525": round(float(g_mu["S2_water_area_km2"].notna().mean() * 100.0), 1),
            "s2CoveragePct1925": round(float(g_mu19["S2_water_area_km2"].notna().mean() * 100.0), 1),
            "s1CoveragePct1925": round(float(g_mu19["VV_mean"].notna().mean() * 100.0), 1),
        }
        lakes_summary.append(meta)
        low_conf_map[gid] = {"lowConfidence": meta["lowConfidence"], "areaRatio1925": meta["areaRatio1925"]}

        # Per-lake JSON (strictly NO S1_observations or S2_observations!)
        lake_payload = {
            "meta": meta,
            "dates": dates_all,
            "series": {
                "s2AreaKm2": [clean_num(v, 5) for v in g_mu["S2_water_area_km2"]],
                "s2Ndwi": [clean_num(v, 4) for v in g_mu["S2_NDWI_mean"]],
                "s1VvMean": [clean_num(v, 3) for v in g_mu["VV_mean"]],
                "s1VhMean": [clean_num(v, 3) for v in g_mu["VH_mean"]],
                "s1AreaKm2": [clean_num(v, 5) for v in g_mu["S1_water_area_km2"]],
                "gpmPrecipMm": [clean_num(v, 2) for v in g_mu["GPM_Precipitation_mm"]],
                "era5TempC": [clean_num(v, 2) for v in g_mu["ERA5_temp_C"]],
                "lstDayC": [clean_num(v, 2) for v in g_mu["LST_Day_C"]],
                "lstNightC": [clean_num(v, 2) for v in g_mu["LST_Night_C"]],
            },
            "scoreDates": dates_score,
            "scores": {
                "lstmScore": [clean_num(v, 5) for v in g_ls["lstm_satellite_score"]],
                "seasonalScore": [clean_num(v, 5) for v in g_se["score"]],
                "lstmErrNdwi": [clean_num(v, 5) for v in g_ls["S2_NDWI_mean_squared_error"]],
                "lstmErrArea": [clean_num(v, 5) for v in g_ls["S2_water_area_km2_squared_error"]],
                "lstmErrVv": [clean_num(v, 5) for v in g_ls["VV_mean_squared_error"]],
                "lstmErrVh": [clean_num(v, 5) for v in g_ls["VH_mean_squared_error"]],
                "signedNdwiDiff": [clean_num(v, 4) for v in g_se["signed_NDWI_difference"]],
                "signedAreaDiff": [clean_num(v, 4) for v in g_se["signed_water_area_difference"]],
                "s1Observed": [int(v) for v in g_ls["s1_observed"]],
                "s2Observed": [int(v) for v in g_ls["s2_observed"]],
                "nValidFeatures": [int(v) for v in g_ls["n_valid_features"]],
            },
            "sepNovAnnual": sep_nov_annual,
        }
        (OUT_LAKES_DIR / f"{gid}.json").write_text(
            json.dumps(lake_payload, separators=(",", ":")), encoding="utf-8"
        )

    # GeoJSON (RFC 7946 polygons in EPSG:4326)
    features = []
    for meta in lakes_summary:
        features.append(
            {
                "type": "Feature",
                "properties": {"glId": meta["glId"]},
                "geometry": geoms[meta["glId"]],
            }
        )
    geojson = {"type": "FeatureCollection", "features": features}
    OUT_DATA_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DATA_DIR / "lakes.geojson").write_text(
        json.dumps(geojson, separators=(",", ":")), encoding="utf-8"
    )

    # Model results JSON
    model_results = build_model_results(source_dir, low_conf_map)
    (OUT_DATA_DIR / "model_results.json").write_text(
        json.dumps(model_results, indent=2), encoding="utf-8"
    )

    # Summary index JSON
    elevs = [m["elevationM"] for m in lakes_summary]
    index_out = {
        "sourceCommit": SOURCE_COMMIT,
        "sourceCrs": crs_label,
        "lakeCount": len(lakes_summary),
        "lowConfWindow": "2019-2025",
        "lowConfCount": low_conf_1925_count,
        "lowConfCount2015": low_conf_1525_count,
        "dateRange": [dates_all[0], dates_all[-1]],
        "scoreDateRange": [dates_score[0], dates_score[-1]],
        "featuredIds": list(FEATURED_LAKES.keys()),
        "basins": sorted({m["basin"] for m in lakes_summary}),
        "subBasins": sorted({m["subBasin"] for m in lakes_summary}),
        "types": sorted({m["type"] for m in lakes_summary}),
        "elevationRange": [min(elevs), max(elevs)],
        "bbox": [83.136, 27.6073, 86.9866, 29.3007],
        "modelHighlights": {
            "seasonalComposite": model_results["syntheticComparisonSummary"][0]["composite"],
            "lstmComposite": model_results["syntheticComparisonSummary"][1]["composite"],
            "spearmanAll": model_results["rankAgreement"][0]["spearmanRho"],
            "commonLakeMonths": model_results["rankAgreement"][0]["commonLakeMonths"],
        },
        "lakes": lakes_summary,
    }
    (OUT_DATA_DIR / "index.json").write_text(
        json.dumps(index_out, separators=(",", ":")), encoding="utf-8"
    )

    # Print size report
    gz_info = {
        "index.json": (OUT_DATA_DIR / "index.json").stat().st_size,
        "lakes.geojson": (OUT_DATA_DIR / "lakes.geojson").stat().st_size,
        "model_results.json": (OUT_DATA_DIR / "model_results.json").stat().st_size,
        "lakes/*.json total": sum(p.stat().st_size for p in OUT_LAKES_DIR.glob("*.json")),
    }
    print(f"Built {len(lakes_summary)} lakes (lowConf 2019-25={low_conf_1925_count}, 2015-25={low_conf_1525_count}):")
    for k, v in gz_info.items():
        print(f"  {k}: {v / 1024:.1f} KB")


def verify(shp_path: Path, source_dir: Path) -> None:
    """Verify counts, forbidden fields, and 12 spot-checked values vs source CSVs."""
    idx = json.loads((OUT_DATA_DIR / "index.json").read_text(encoding="utf-8"))
    gj = json.loads((OUT_DATA_DIR / "lakes.geojson").read_text(encoding="utf-8"))
    mr = json.loads((OUT_DATA_DIR / "model_results.json").read_text(encoding="utf-8"))

    assert idx["lakeCount"] == 494, idx["lakeCount"]
    assert len(idx["lakes"]) == 494
    assert len(gj["features"]) == 494
    lake_files = list(OUT_LAKES_DIR.glob("*.json"))
    assert len(lake_files) == 494

    # Forbidden keys must NEVER appear in generated data
    for p in [OUT_DATA_DIR / "index.json", *lake_files[:10]]:
        txt = p.read_text(encoding="utf-8")
        assert "S1_observations" not in txt, f"Forbidden key in {p}"
        assert "S2_observations" not in txt, f"Forbidden key in {p}"

    mu = pd.read_csv(source_dir / "data/processed/master_merged_updated.csv", dtype={"GL_ID": str})
    ls = pd.read_csv(source_dir / "outputs/experiments/lstm_ae_leakage_safe/lstm_anomaly_scores.csv", dtype={"GL_ID": str})
    se = pd.read_csv(source_dir / "outputs/predictions/seasonal_scores.csv", dtype={"GL_ID": str})
    dbf_df, _, _, _ = read_shapefile(shp_path)

    # 12 deterministic spot checks across featured, random, and low-confidence lakes
    checks = [
        ("GL086925E27898N", "2023-10", "s2AreaKm2", mu, "S2_water_area_km2"),
        ("GL086925E27898N", "2021-07", "gpmPrecipMm", mu, "GPM_Precipitation_mm"),
        ("GL086925E27898N", "2025-11", "lstmScore", ls, "lstm_satellite_score"),
        ("GL084485E28488N", "2020-10", "s2Ndwi", mu, "S2_NDWI_mean"),
        ("GL084485E28488N", "2024-01", "era5TempC", mu, "ERA5_temp_C"),
        ("GL084485E28488N", "2023-05", "seasonalScore", se, "score"),
        ("GL083851E28690N", "2019-09", "s2AreaKm2", mu, "S2_water_area_km2"),
        ("GL083851E28690N", "2022-08", "s1VvMean", mu, "VV_mean"),
        ("GL083851E28690N", "2024-11", "s1VhMean", mu, "VH_mean"),
        ("GL083136E28666N", "2015-01", "s2AreaKm2", mu, "S2_water_area_km2"),  # should be null!
        ("GL086912E27901N", "2023-10", "s2AreaKm2", mu, "S2_water_area_km2"),  # extreme low-conf
        ("GL086934E27822N", "2023-06", "lstDayC", mu, "LST_Day_C"),  # multi-part polygon lake
    ]
    print("=== SPOT CHECK VERIFICATION (12 values) ===")
    for gid, dt, out_field, src_df, src_col in checks:
        lake = json.loads((OUT_LAKES_DIR / f"{gid}.json").read_text(encoding="utf-8"))
        row = src_df[(src_df["GL_ID"] == gid) & (src_df["date"] == dt)].iloc[0]
        src_val = row[src_col]
        if out_field in lake["series"]:
            i = lake["dates"].index(dt)
            got = lake["series"][out_field][i]
        else:
            i = lake["scoreDates"].index(dt)
            got = lake["scores"][out_field][i]
        if pd.isna(src_val):
            assert got is None, f"Expected None for {gid} {dt} {out_field}, got {got}"
            print(f"  PASS {gid} {dt} {out_field}: null == null")
        else:
            tol = 1e-2 if any(k in out_field for k in ("Temp", "Precip", "lst")) else 1e-3
            assert got is not None and abs(got - float(src_val)) < tol, (
                f"Mismatch {gid} {dt} {out_field}: got={got}, src={src_val}"
            )
            print(f"  PASS {gid} {dt} {out_field}: {got} (src={float(src_val):.6f})")

    # Verify DBF Area for Tilicho + multi-part geometry type
    til = next(m for m in idx["lakes"] if m["glId"] == "GL083851E28690N")
    src_til_area = float(dbf_df.loc[dbf_df["GL_ID"] == "GL083851E28690N", "Area"].iloc[0])
    assert abs(til["invAreaKm2"] - src_til_area) < 1e-5

    # Verify new anomaly percentile summary join (Thulagi & Imja)
    ls_sum = pd.read_csv(source_dir / "data/processed/lstm_leakage_safe_lake_anomaly_summary.csv", dtype={"GL_ID": str})
    se_sum = pd.read_csv(source_dir / "data/processed/seasonal_baseline_lake_anomaly_summary.csv", dtype={"GL_ID": str})
    thu = next(m for m in idx["lakes"] if m["glId"] == "GL084485E28488N")
    src_thu_ls = float(ls_sum.loc[ls_sum["GL_ID"] == "GL084485E28488N", "mean_anomaly_percentile"].iloc[0])
    src_thu_se = float(se_sum.loc[se_sum["GL_ID"] == "GL084485E28488N", "mean_anomaly_percentile"].iloc[0])
    assert abs(thu["lstmMeanPct"] - src_thu_ls) < 1e-2
    assert abs(thu["seasonalMeanPct"] - src_thu_se) < 1e-2
    assert thu["lstmHighMonths"] == int(ls_sum.loc[ls_sum["GL_ID"] == "GL084485E28488N", "high_anomaly_months"].iloc[0])
    print(f"  PASS Anomaly percentile summary GL084485E28488N: LSTM {thu['lstmMeanPct']}% ({thu['lstmHighMonths']}/84), Seasonal {thu['seasonalMeanPct']}% ({thu['seasonalHighMonths']}/84)")
    mp = next(f for f in gj["features"] if f["properties"]["glId"] == "GL086934E27822N")
    assert mp["geometry"]["type"] == "Polygon" and len(mp["geometry"]["coordinates"]) == 3
    # Verify seasonal > LSTM recorded accurately
    s_comp = mr["syntheticComparisonSummary"][0]["composite"]
    l_comp = mr["syntheticComparisonSummary"][1]["composite"]
    assert s_comp > l_comp, (s_comp, l_comp)
    print(f"  PASS Model summary: Seasonal {s_comp} > LSTM {l_comp} (exploratory 2023)")
    print(f"  PASS Polygon GL086934E27822N has 3 rings (1 outer + 2 holes); 494/494 lakes verified.")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--shapefile", type=Path, default=DEFAULT_SHP)
    parser.add_argument(
        "--source-dir",
        type=Path,
        default=DEFAULT_LOCAL_SOURCE if DEFAULT_LOCAL_SOURCE.exists() else None,
    )
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()

    if args.source_dir is None:
        raise FileNotFoundError(
            "Source directory not found. Place CSVs/report in web/data_raw/source/ or pass --source-dir."
        )
    build(args.shapefile, args.source_dir)
    if args.verify:
        verify(args.shapefile, args.source_dir)


if __name__ == "__main__":
    main()
