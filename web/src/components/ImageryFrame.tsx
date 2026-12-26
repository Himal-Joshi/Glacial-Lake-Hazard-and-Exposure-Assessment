import React from "react";
import type { ImageryFrame as ImageryFrameData, LakeFeatureCollection, LakeImagery } from "../types";

interface PolygonOverlayProps {
  geometry: LakeFeatureCollection["features"][number]["geometry"] | null;
  bounds: [number, number, number, number];
  width: number;
  height: number;
  stroke?: string;
}

export function projectPolygonPath(
  geometry: LakeFeatureCollection["features"][number]["geometry"],
  bounds: [number, number, number, number],
  width: number,
  height: number,
): string {
  const [west, south, east, north] = bounds;
  const px = (lon: number) => ((lon - west) / (east - west)) * width;
  const py = (lat: number) => ((north - lat) / (north - south)) * height;

  const ringToPath = (ring: number[][]) =>
    ring
      .map((pt, i) => `${i === 0 ? "M" : "L"}${px(pt[0]).toFixed(2)},${py(pt[1]).toFixed(2)}`)
      .join(" ") + " Z";

  if (geometry.type === "Polygon") {
    return geometry.coordinates.map(ringToPath).join(" ");
  }
  return geometry.coordinates
    .flatMap((poly) => poly.map(ringToPath))
    .join(" ");
}

export const PolygonSvgOverlay: React.FC<PolygonOverlayProps> = ({
  geometry,
  bounds,
  width,
  height,
  stroke = "#14b8a6",
}) => {
  if (!geometry) return null;
  const d = projectPolygonPath(geometry, bounds, width, height);
  return (
    <svg
      className="imagery-overlay-svg"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <path
        d={d}
        fill="rgba(20, 184, 166, 0.08)"
        stroke="#0f1f2e"
        strokeWidth={Math.max(2.2, width * 0.008)}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={Math.max(1.4, width * 0.0045)}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

interface ImageryFrameProps {
  lakeImagery: LakeImagery | undefined;
  year: number;
  geometry: LakeFeatureCollection["features"][number]["geometry"] | null;
  showOutline: boolean;
  glId: string;
  label: string;
}

export const ImageryFrame: React.FC<ImageryFrameProps> = ({
  lakeImagery,
  year,
  geometry,
  showOutline,
  glId,
  label,
}) => {
  const frame: ImageryFrameData | undefined = lakeImagery?.frames[String(year)];

  if (!lakeImagery || !frame) {
    return (
      <div
        className="callout"
        style={{
          minHeight: 220,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: "0.4rem",
        }}
      >
        <strong>Sentinel-2 Sep–Nov imagery: Not available</strong>
        <span>
          {year < 2019
            ? `Annual fixed-extent imagery composites were exported for 2019–2025 only (selected year: ${year}).`
            : `No offline Sep–Nov imagery has been exported for ${glId} (${year}). Export via web/scripts/export_featured_lake_imagery.js and run npm run imagery:convert.`}
        </span>
      </div>
    );
  }

  return (
    <div>
      <div
        className="imagery-stage"
        style={{ aspectRatio: `${lakeImagery.width} / ${lakeImagery.height}` }}
      >
        <img
          src={`./${frame.url}`}
          alt={`Sentinel-2 true-color Sep–Nov ${frame.year} median composite for ${label}`}
          width={lakeImagery.width}
          height={lakeImagery.height}
        />
        {showOutline && (
          <PolygonSvgOverlay
            geometry={geometry}
            bounds={lakeImagery.bounds}
            width={lakeImagery.width}
            height={lakeImagery.height}
          />
        )}
      </div>
      <div className="imagery-meta tabular">
        <span>
          <strong>Sep–Nov {frame.year}</strong>
        </span>
        <span>
          Dates: {frame.firstSceneDate ?? "Not available"} → {frame.lastSceneDate ?? "Not available"}
        </span>
        <span>Scenes in composite: {frame.sceneCount}</span>
        <span>Valid pixels: {frame.validPixelPct.toFixed(1)}%</span>
        <span>
          Fixed stretch: {lakeImagery.stretch.min}–{lakeImagery.stretch.max} (γ{" "}
          {lakeImagery.stretch.gamma})
        </span>
      </div>
    </div>
  );
};
