import type {
  DataIndex,
  ImageryManifest,
  LakeDetail,
  LakeFeatureCollection,
  LakeSummary,
  ModelResults,
} from "./types";

let indexPromise: Promise<DataIndex> | null = null;
let geoJsonPromise: Promise<LakeFeatureCollection> | null = null;
let modelResultsPromise: Promise<ModelResults> | null = null;
let imageryPromise: Promise<ImageryManifest> | null = null;
const lakeCache = new Map<string, Promise<LakeDetail>>();

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`./${path}`);
  if (!res.ok) throw new Error(`Failed to load ${path} (${res.status})`);
  return (await res.json()) as T;
}

export function loadIndex(): Promise<DataIndex> {
  if (!indexPromise) indexPromise = fetchJson<DataIndex>("data/index.json");
  return indexPromise;
}

export function loadGeoJson(): Promise<LakeFeatureCollection> {
  if (!geoJsonPromise) {
    geoJsonPromise = fetchJson<LakeFeatureCollection>("data/lakes.geojson");
  }
  return geoJsonPromise;
}

export function loadModelResults(): Promise<ModelResults> {
  if (!modelResultsPromise) {
    modelResultsPromise = fetchJson<ModelResults>("data/model_results.json");
  }
  return modelResultsPromise;
}

export function loadImageryManifest(): Promise<ImageryManifest> {
  if (!imageryPromise) {
    imageryPromise = fetchJson<ImageryManifest>("imagery/manifest.json").catch(() => ({
      generatedFrom: "none",
      frameCount: 0,
      lakes: {},
    }));
  }
  return imageryPromise;
}

export function loadLake(glId: string): Promise<LakeDetail> {
  const existing = lakeCache.get(glId);
  if (existing) return existing;
  const p = fetchJson<LakeDetail>(`data/lakes/${encodeURIComponent(glId)}.json`);
  lakeCache.set(glId, p);
  return p;
}

export function fmtNum(val: number | null | undefined, digits = 2, unit = ""): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "Not available";
  return `${val.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}

export function lakeLabel(lake: Pick<LakeSummary, "glId" | "candidateName" | "verifiedName">): string {
  if (!lake.candidateName) return lake.glId;
  return lake.verifiedName
    ? `${lake.candidateName} (${lake.glId})`
    : `${lake.glId} · ${lake.candidateName} (confirm on map)`;
}

export function lakeShortName(lake: Pick<LakeSummary, "glId" | "candidateName" | "verifiedName">): string {
  if (!lake.candidateName) return lake.glId;
  return lake.verifiedName ? lake.candidateName : `${lake.candidateName}?`;
}

export const LAKE_TYPE_LABELS: Record<string, string> = {
  "M(e)": "Moraine-dammed, end-moraine",
  "M(l)": "Moraine-dammed, lateral-moraine",
  "M(o)": "Moraine-dammed, other",
  "I(s)": "Ice-dammed, supraglacial",
  "E(o)": "Glacial erosion, other",
  "E(c)": "Glacial erosion, cirque",
  O: "Other / unclassified",
};
