import type { BasemapMode, DataIndex, ImageryManifest } from "../types";

export const APP_CACHE = "glacial-atlas-app-v1";
export const TILE_CACHE = "glacial-atlas-tiles-v1";

export type TileBasemapMode = Exclude<BasemapMode, "offline">;

const STUDY_BBOX: [number, number, number, number] = [82.9, 27.3, 87.2, 29.6];
const OFFLINE_TILE_MIN_ZOOM = 6;
const OFFLINE_TILE_MAX_ZOOM = 10;

export interface OfflineCacheProgress {
  phase: "app" | "data" | "imagery" | "tiles" | "done" | "error";
  label: string;
  done: number;
  total: number;
  bytes: number;
  failed: number;
}

export interface OfflineCacheStatus {
  supported: boolean;
  ready: boolean;
  appCached: number;
  dataCached: number;
  dataTotal: number;
  imageryCached: number;
  imageryTotal: number;
  tilesCached: number;
  cachedTileModes: Record<TileBasemapMode, number>;
  estimatedBytes: number;
}

export function isOfflineCacheSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window;
}

export async function registerServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch {
    // Non-fatal in dev or restricted contexts
  }
}

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z,
  );
}

function tileUrl(mode: TileBasemapMode, z: number, x: number, y: number): string {
  switch (mode) {
    case "satellite":
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    case "terrain":
      return `https://tile.opentopomap.org/${z}/${x}/${y}.png`;
    case "plain":
      return `https://a.basemaps.cartocdn.com/light_all/${z}/${x}/${y}.png`;
  }
}

export function buildStudyTileUrls(
  mode: TileBasemapMode,
  minZoom = OFFLINE_TILE_MIN_ZOOM,
  maxZoom = OFFLINE_TILE_MAX_ZOOM,
): string[] {
  const [west, south, east, north] = STUDY_BBOX;
  const urls: string[] = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const xMin = lonToTileX(west, z);
    const xMax = lonToTileX(east, z);
    const yMin = latToTileY(north, z);
    const yMax = latToTileY(south, z);
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        urls.push(tileUrl(mode, z, x, y));
      }
    }
  }
  return urls;
}

function resolveAbsUrl(relativePath: string): string {
  return new URL(relativePath, window.location.href).href;
}

function collectAppShellUrls(): string[] {
  const urls = new Set<string>([
    resolveAbsUrl("./"),
    resolveAbsUrl("./index.html"),
  ]);
  const origin = window.location.origin;

  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="modulepreload"]').forEach((el) => {
    if (el.href && el.href.startsWith(origin)) urls.add(el.href);
  });
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((el) => {
    if (el.src && el.src.startsWith(origin)) urls.add(el.src);
  });
  try {
    const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    for (const entry of entries) {
      if (
        entry.name.startsWith(origin) &&
        /\.(?:js|mjs|css|woff2?|svg|png)(\?|$)/i.test(entry.name)
      ) {
        urls.add(entry.name);
      }
    }
  } catch {
    // Ignore if Resource Timing API unavailable
  }

  return Array.from(urls);
}

function collectDataUrls(index: DataIndex): string[] {
  const urls = [
    "./data/index.json",
    "./data/lakes.geojson",
    "./data/model_results.json",
    "./imagery/manifest.json",
    ...index.lakes.map((l) => `./data/lakes/${encodeURIComponent(l.glId)}.json`),
  ];
  return urls.map(resolveAbsUrl);
}

function collectImageryUrls(imagery: ImageryManifest): string[] {
  const urls: string[] = [];
  for (const lake of Object.values(imagery.lakes)) {
    for (const frame of Object.values(lake.frames)) {
      urls.push(resolveAbsUrl(`./${frame.url}`));
    }
  }
  return urls;
}

export async function getOfflineCacheStatus(
  index: DataIndex | null,
  imagery: ImageryManifest | null,
): Promise<OfflineCacheStatus> {
  const emptyModes: Record<TileBasemapMode, number> = {
    satellite: 0,
    terrain: 0,
    plain: 0,
  };
  const dataTotal = index ? index.lakes.length + 4 : 0;
  const imageryTotal = imagery
    ? Object.values(imagery.lakes).reduce((acc, l) => acc + Object.keys(l.frames).length, 0)
    : 0;

  if (!isOfflineCacheSupported()) {
    return {
      supported: false,
      ready: false,
      appCached: 0,
      dataCached: 0,
      dataTotal,
      imageryCached: 0,
      imageryTotal,
      tilesCached: 0,
      cachedTileModes: emptyModes,
      estimatedBytes: 0,
    };
  }

  const [appCache, tileCache] = await Promise.all([
    caches.open(APP_CACHE),
    caches.open(TILE_CACHE),
  ]);
  const [appKeys, tileKeys] = await Promise.all([appCache.keys(), tileCache.keys()]);

  let appCached = 0;
  let dataCached = 0;
  let imageryCached = 0;
  for (const req of appKeys) {
    const p = new URL(req.url).pathname;
    if (p.includes("/data/") || p.endsWith("/imagery/manifest.json")) {
      dataCached += 1;
    } else if (p.includes("/imagery/")) {
      imageryCached += 1;
    } else {
      appCached += 1;
    }
  }

  const cachedTileModes: Record<TileBasemapMode, number> = {
    satellite: 0,
    terrain: 0,
    plain: 0,
  };
  for (const req of tileKeys) {
    const host = new URL(req.url).hostname;
    if (host.includes("arcgisonline.com")) cachedTileModes.satellite += 1;
    else if (host.includes("opentopomap.org")) cachedTileModes.terrain += 1;
    else if (host.includes("cartocdn.com")) cachedTileModes.plain += 1;
  }

  let estimatedBytes = 0;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      estimatedBytes = est.usage ?? 0;
    }
  } catch {
    // Optional API
  }

  const ready =
    dataTotal > 0 &&
    dataCached >= dataTotal &&
    imageryCached >= imageryTotal;

  return {
    supported: true,
    ready,
    appCached,
    dataCached,
    dataTotal,
    imageryCached,
    imageryTotal,
    tilesCached: tileKeys.length,
    cachedTileModes,
    estimatedBytes,
  };
}

async function runPool(
  items: string[],
  concurrency: number,
  cache: Cache,
  fetchInit: RequestInit,
  signal: AbortSignal,
  onItemDone: (ok: boolean, bytes: number) => void,
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(concurrency, items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      if (signal.aborted) return;
      const url = items[cursor++];
      try {
        const existing = await cache.match(url);
        if (existing) {
          onItemDone(true, 0);
          continue;
        }
        const res = await fetch(url, { ...fetchInit, signal });
        if (!res.ok) {
          onItemDone(false, 0);
          continue;
        }
        const clone = res.clone();
        const lenHeader = Number(res.headers.get("content-length") ?? 0);
        await cache.put(url, clone);
        onItemDone(true, Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : 0);
      } catch {
        if (signal.aborted) return;
        onItemDone(false, 0);
      }
    }
  });
  await Promise.all(workers);
}

export async function cacheAllForOffline(
  index: DataIndex,
  imagery: ImageryManifest,
  tileBasemap: TileBasemapMode,
  onProgress: (progress: OfflineCacheProgress) => void,
  signal: AbortSignal,
): Promise<{ failed: number; bytes: number }> {
  if (!isOfflineCacheSupported()) {
    throw new Error("Browser Cache Storage is not available in this browser.");
  }

  const [appCache, tileCache] = await Promise.all([
    caches.open(APP_CACHE),
    caches.open(TILE_CACHE),
  ]);

  const appUrls = collectAppShellUrls();
  const dataUrls = collectDataUrls(index);
  const imageryUrls = collectImageryUrls(imagery);
  const tileUrls = buildStudyTileUrls(tileBasemap);

  const total = appUrls.length + dataUrls.length + imageryUrls.length + tileUrls.length;
  let done = 0;
  let failed = 0;
  let bytes = 0;

  const tick = (phase: OfflineCacheProgress["phase"], label: string) => (ok: boolean, addedBytes: number) => {
    done += 1;
    if (!ok) failed += 1;
    bytes += addedBytes;
    onProgress({ phase, label, done, total, bytes, failed });
  };

  onProgress({ phase: "app", label: "Caching app shell & scripts", done, total, bytes, failed });
  await runPool(appUrls, 6, appCache, {}, signal, tick("app", "Caching app shell & scripts"));
  if (signal.aborted) return { failed, bytes };

  onProgress({ phase: "data", label: `Caching all ${index.lakes.length} lake datasets`, done, total, bytes, failed });
  await runPool(dataUrls, 12, appCache, {}, signal, tick("data", `Caching all ${index.lakes.length} lake datasets`));
  if (signal.aborted) return { failed, bytes };

  onProgress({ phase: "imagery", label: "Caching Sentinel-2 imagery", done, total, bytes, failed });
  await runPool(imageryUrls, 6, appCache, {}, signal, tick("imagery", "Caching Sentinel-2 imagery"));
  if (signal.aborted) return { failed, bytes };

  const tileLabel =
    tileBasemap === "satellite"
      ? "Caching Nepal satellite tiles (z6–10)"
      : tileBasemap === "terrain"
        ? "Caching Nepal topo tiles (z6–10)"
        : "Caching Nepal plain tiles (z6–10)";
  onProgress({ phase: "tiles", label: tileLabel, done, total, bytes, failed });
  await runPool(tileUrls, 6, tileCache, { mode: "cors" }, signal, tick("tiles", tileLabel));

  onProgress({
    phase: "done",
    label: failed > 0 ? `Offline cache ready (${failed} skipped)` : "Offline cache ready",
    done,
    total,
    bytes,
    failed,
  });

  return { failed, bytes };
}

export async function clearOfflineCache(): Promise<void> {
  if (!isOfflineCacheSupported()) return;
  await Promise.all([caches.delete(APP_CACHE), caches.delete(TILE_CACHE)]);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
