export interface LakeSummary {
  glId: string;
  id: number;
  candidateName: string | null;
  verifiedName: boolean;
  isFeatured: boolean;
  lat: number;
  lon: number;
  basin: string;
  subBasin: string;
  type: string;
  country: string;
  elevationM: number;
  invAreaKm2: number;
  medArea1925Km2: number | null;
  areaRatio1925: number | null;
  medArea1525Km2: number | null;
  areaRatio1525: number | null;
  lowConfidence: boolean;
  lowConfidence1525: boolean;
  sepNov2019Km2: number | null;
  sepNov2019N: number;
  sepNov2025Km2: number | null;
  sepNov2025N: number;
  sepNovDeltaKm2: number | null;
  sepNovPctChange: number | null;
  lstmMeanScore: number | null;
  lstmMaxScore: number | null;
  lstmMaxMonth: string;
  lstmMean2425: number | null;
  lstmMeanPct: number | null;
  lstmMedianPct: number | null;
  lstmP95Pct: number | null;
  lstmMaxPct: number | null;
  lstmHighMonths: number;
  seasonalMeanScore: number | null;
  seasonalMaxScore: number | null;
  seasonalMaxMonth: string;
  seasonalMean2425: number | null;
  seasonalMeanPct: number | null;
  seasonalMedianPct: number | null;
  seasonalP95Pct: number | null;
  seasonalMaxPct: number | null;
  seasonalHighMonths: number;
  s2CoveragePct1525: number;
  s2CoveragePct1925: number;
  s1CoveragePct1925: number;
}

export interface DataIndex {
  sourceCommit: string;
  sourceCrs: string;
  lakeCount: number;
  lowConfWindow: string;
  lowConfCount: number;
  lowConfCount2015: number;
  dateRange: [string, string];
  scoreDateRange: [string, string];
  featuredIds: string[];
  basins: string[];
  subBasins: string[];
  types: string[];
  elevationRange: [number, number];
  bbox: [number, number, number, number];
  modelHighlights: {
    seasonalComposite: number;
    lstmComposite: number;
    spearmanAll: number;
    commonLakeMonths: number;
  };
  lakes: LakeSummary[];
}

export interface SepNovPoint {
  year: number;
  medianAreaKm2: number | null;
  monthsUsed: number;
  maxMonths: number;
}

export interface LakeDetail {
  meta: LakeSummary;
  dates: string[];
  series: {
    s2AreaKm2: (number | null)[];
    s2Ndwi: (number | null)[];
    s1VvMean: (number | null)[];
    s1VhMean: (number | null)[];
    s1AreaKm2: (number | null)[];
    gpmPrecipMm: (number | null)[];
    era5TempC: (number | null)[];
    lstDayC: (number | null)[];
    lstNightC: (number | null)[];
  };
  scoreDates: string[];
  scores: {
    lstmScore: (number | null)[];
    seasonalScore: (number | null)[];
    lstmErrNdwi: (number | null)[];
    lstmErrArea: (number | null)[];
    lstmErrVv: (number | null)[];
    lstmErrVh: (number | null)[];
    signedNdwiDiff: (number | null)[];
    signedAreaDiff: (number | null)[];
    s1Observed: number[];
    s2Observed: number[];
    nValidFeatures: number[];
  };
  sepNovAnnual: SepNovPoint[];
}

export interface LakeFeatureCollection {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: { glId: string };
    geometry:
      | { type: "Polygon"; coordinates: number[][][] }
      | { type: "MultiPolygon"; coordinates: number[][][][] };
  }[];
}

export interface ImageryFrame {
  year: number;
  url: string;
  sceneCount: number;
  validPixelPct: number;
  firstSceneDate: string | null;
  lastSceneDate: string | null;
  sizeBytes: number;
}

export interface LakeImagery {
  glId: string;
  bounds: [number, number, number, number]; // [west, south, east, north]
  width: number;
  height: number;
  scaleM: number;
  season: string;
  stretch: { min: number; max: number; gamma: number };
  cloudProbMax: number;
  maskSnow: boolean;
  frames: Record<string, ImageryFrame>;
}

export interface ImageryManifest {
  generatedFrom: string;
  sensor?: string;
  frameCount: number;
  lakes: Record<string, LakeImagery>;
}

export interface ModelResults {
  sourceCommit: string;
  selectedArchitecture: {
    name: string;
    latent_size: number;
    hidden_size: number;
    sequence_length: number;
    input_features: number;
    output_features: number;
    lstm_layers: number;
    dropout: number;
    dropout_location: string;
    optimizer: string;
    learning_rate: number;
    batch_size: number;
    max_epochs: number;
    early_stopping_patience: number;
    gradient_clip_norm: number;
    seed: number;
    best_epoch: number;
    validation_mse_7_features: number;
    validation_mse_satellite_4_features: number;
  };
  selectionRule: string;
  exploratory2023Note: string;
  syntheticComparisonSummary: {
    method: string;
    pointAucMean: number;
    suddenAucMean: number;
    gradualAucMean: number;
    composite: number;
  }[];
  reconstruction2023: {
    name: string;
    bestEpoch: number | null;
    valMse7: number | null;
    valMseSat4: number | null;
    validTargetElements: number | null;
    improvementVsSeasonalPct: number | null;
  }[];
  heldout2024_2025: {
    model: string;
    year: number;
    feature: string;
    mse: number | null;
    validElements: number;
  }[];
  featureMetrics2023: {
    model: string;
    feature: string;
    mse: number | null;
    validElements: number;
  }[];
  rankAgreement: {
    period: string;
    commonLakeMonths: number;
    spearmanRho: number | null;
    top5Overlap: number;
    top5Count: number;
    top5Jaccard: number | null;
    top10Overlap: number;
    top10Count: number;
    top10Jaccard: number | null;
  }[];
  syntheticDetails: {
    scenario: string;
    method: string;
    anomalyType: string;
    severitySd: number;
    replicates: number;
    rocAucMean: number;
    rocAucStd: number;
    anomalyLakesMean: number;
    untouchedLakesMean: number;
  }[];
  seasonalReviewSample: {
    glId: string;
    rankingBasis: string;
    peakMonth: string;
    pattern: string;
    meanSignedAreaDiff: number | null;
    imageryVerdict: string | null;
    lowConfidence: boolean;
    areaRatio1925: number | null;
  }[];
}

export type MapMeasure = "area" | "delta" | "lstmPct" | "seasonalPct" | "lstm" | "seasonal";
export type BasemapMode = "satellite" | "terrain" | "plain" | "offline";
