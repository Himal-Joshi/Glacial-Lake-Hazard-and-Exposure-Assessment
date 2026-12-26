// ============================================================================
// GEE EXPORT: Annual Sep-Nov Sentinel-2 True-Color Composites (2019-2025)
// Featured glacial lakes for offline demo website (fixed extent per lake)
//
// Outputs to Google Drive (folder: glof_demo_imagery/):
//   - 21 GeoTIFFs (3 lakes x 7 years), 4-band uint8 RGBA (R, G, B, Alpha)
//     at native 10 m scale in EPSG:4326, identical extent per lake across years
//     so timeline playback and year-vs-year swipe align pixel-for-pixel.
//   - 1 CSV manifest (featured_lake_imagery_manifest.csv) recording exact
//     bounds, scene count, acquisition dates, and valid-pixel percentage.
//
// Data honesty notes:
//   - No private GEE asset is required: rectangles below come directly from
//     lake_inventory_5districts/glaciers_clipped.shp (EPSG:4326) + ~600 m pad.
//   - Lake names are unverified aliases (DBF has no name field). Confirm each
//     polygon visually in GEE Map preview before using a name on the website.
//   - Visual stretch is fixed across all years (min 0, max 3500, gamma 1.35)
//     so brightness changes are not artifacts of per-year auto-stretching.
//   - Snow/ice (SCL == 11) is NOT masked by default so glaciers and snowfields
//     do not turn into transparent holes in true-color previews.
//   - Alpha == 0 marks pixels with zero cloud-free observations (e.g. cloud,
//     cloud shadow, or cirrus) — shadows from terrain (SCL == 2) are retained.
// ============================================================================

// ---------------------------- 1. SETTINGS -----------------------------------

var YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
var SEASON_START_MONTH = 9;    // Inclusive: September 1
var SEASON_END_MONTH_EXCL = 12; // Exclusive: December 1 (covers Sep, Oct, Nov)

var DRIVE_FOLDER = 'glof_demo_imagery';
var SCALE_METERS = 10;         // Native Sentinel-2 10 m RGB resolution
var CLOUDY_SCENE_MAX = 80;     // Same scene pre-filter as repo gee/sentinel2
var CLOUD_PROB_MAX = 40;       // s2cloudless probability threshold (< 40%)
var MASK_SNOW = false;         // Set true to mask SCL == 11 (snow/ice)

// Fixed true-color stretch across all lakes and years (S2 SR scale 0..10000)
var VIS_PARAMS = {
  bands: ['B4', 'B3', 'B2'],
  min: 0,
  max: 3500,
  gamma: 1.35
};

// Optional map preview (set null to skip adding preview layers)
var PREVIEW_LAKE_ID = 'GL086925E27898N';
var PREVIEW_YEAR = 2023;

// Optional: set to your uploaded inventory asset path to overlay outlines for
// visual name confirmation (leave null if you do not have the asset uploaded).
var INVENTORY_ASSET = null;
// e.g. 'projects/geospatial-506003/assets/lake_inventory_icimod'

// Fixed export extents [west, south, east, north] in EPSG:4326.
// Derived from glaciers_clipped.shp polygon bboxes + ~600 m buffer (aspect
// balanced so glacier front and moraine dam stay visible).
var FEATURED_LAKES = [
  {
    glId: 'GL086925E27898N',
    label: 'Imja (confirm on map)',
    bounds: [86.90577, 27.88821, 86.94215, 27.90915] // ~3579 m x 2327 m
  },
  {
    glId: 'GL084485E28488N',
    label: 'Thulagi (confirm on map)',
    bounds: [84.47211, 28.47372, 84.50104, 28.50362] // ~2831 m x 3323 m
  },
  {
    glId: 'GL083851E28690N',
    label: 'Tilicho (confirm on map)',
    bounds: [83.83317, 28.66790, 83.87222, 28.71365] // ~3813 m x 5084 m
  }
];

// --------------------- 2. CLOUD-MASKING HELPERS -----------------------------

var EMPTY_RGB = ee.Image.constant([0, 0, 0])
  .rename(['B4', 'B3', 'B2'])
  .toFloat()
  .updateMask(ee.Image.constant(0));

function getMaskedS2(region, startDate, endDate) {
  var s2Raw = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(region)
    .filterDate(startDate, endDate)
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', CLOUDY_SCENE_MAX))
    .select(['B4', 'B3', 'B2', 'SCL']);

  var s2CloudProb = ee.ImageCollection('COPERNICUS/S2_CLOUD_PROBABILITY')
    .filterBounds(region)
    .filterDate(startDate, endDate);

  // Inner join on system:index (matches repo Sentinel-2 extraction script)
  var joined = ee.Join.saveFirst('cloud_probability').apply({
    primary: s2Raw,
    secondary: s2CloudProb,
    condition: ee.Filter.equals({
      leftField: 'system:index',
      rightField: 'system:index'
    })
  });

  return ee.ImageCollection(joined).map(function(img) {
    var prob = ee.Image(img.get('cloud_probability')).select('probability');
    var cloudMask = prob.lt(CLOUD_PROB_MAX);

    var scl = img.select('SCL');
    // Mask: 0 (no data), 1 (saturated/defective), 3 (cloud shadow),
    //       8 (cloud med), 9 (cloud high), 10 (thin cirrus).
    // Keep 2 (dark/terrain shadow) so steep valley walls are not wiped out.
    var sclMask = scl.neq(0)
      .and(scl.neq(1))
      .and(scl.neq(3))
      .and(scl.neq(8))
      .and(scl.neq(9))
      .and(scl.neq(10));

    if (MASK_SNOW) {
      sclMask = sclMask.and(scl.neq(11));
    }

    return img.updateMask(cloudMask)
      .updateMask(sclMask)
      .select(['B4', 'B3', 'B2'])
      .toFloat()
      .copyProperties(img, ['system:time_start']);
  });
}

// --------------------- 3. BUILD COMPOSITES & QUEUE EXPORTS ------------------

var manifestFeatures = [];

FEATURED_LAKES.forEach(function(lake) {
  var region = ee.Geometry.Rectangle(lake.bounds, 'EPSG:4326', false);

  YEARS.forEach(function(year) {
    var startDate = ee.Date.fromYMD(year, SEASON_START_MONTH, 1);
    var endDate = ee.Date.fromYMD(year, SEASON_END_MONTH_EXCL, 1);

    var masked = getMaskedS2(region, startDate, endDate);
    var sceneCount = masked.size();

    // Earliest / latest acquisition date across scenes entering the composite
    var dateRange = ee.Dictionary(
      masked.reduceColumns(ee.Reducer.minMax(), ['system:time_start'])
    );
    var firstDate = ee.Algorithms.If(
      sceneCount.gt(0),
      ee.Date(dateRange.get('min')).format('YYYY-MM-dd'),
      null
    );
    var lastDate = ee.Algorithms.If(
      sceneCount.gt(0),
      ee.Date(dateRange.get('max')).format('YYYY-MM-dd'),
      null
    );

    // Dummy masked image prevents .median() failure if a lake-year has 0 scenes
    var dummy = EMPTY_RGB.set('system:time_start', startDate.millis());
    var composite = masked.merge(ee.ImageCollection([dummy])).median();

    // Valid pixel fraction inside the fixed export box
    var validMask = composite.select('B4').mask().rename('valid');
    var validPctDict = validMask.unmask(0).reduceRegion({
      reducer: ee.Reducer.mean(),
      geometry: region,
      scale: SCALE_METERS,
      maxPixels: 1e7,
      bestEffort: false
    });
    var validPct = ee.Algorithms.If(
      validPctDict.get('valid'),
      ee.Number(validPctDict.get('valid')).multiply(100),
      0
    );

    // 4-band uint8 RGBA: dark valid water keeps alpha=255; masked pixels get alpha=0
    var rgb = composite.visualize(VIS_PARAMS).unmask(0);
    var alpha = validMask.unmask(0).multiply(255).toUint8().rename('alpha');
    var exportImg = rgb.addBands(alpha).toUint8();

    var fileBase = lake.glId + '_' + year + '_sep_nov';

    Export.image.toDrive({
      image: exportImg,
      description: fileBase,
      folder: DRIVE_FOLDER,
      fileNamePrefix: fileBase,
      region: region,
      crs: 'EPSG:4326',
      scale: SCALE_METERS,
      maxPixels: 1e8,
      fileFormat: 'GeoTIFF'
    });

    manifestFeatures.push(ee.Feature(null, {
      GL_ID: lake.glId,
      year: year,
      season: 'Sep-Nov',
      file_prefix: fileBase,
      scene_count: sceneCount,
      valid_pixel_pct: validPct,
      first_scene_date: firstDate,
      last_scene_date: lastDate,
      west: lake.bounds[0],
      south: lake.bounds[1],
      east: lake.bounds[2],
      north: lake.bounds[3],
      scale_m: SCALE_METERS,
      cloud_prob_max: CLOUD_PROB_MAX,
      cloudy_scene_max: CLOUDY_SCENE_MAX,
      mask_snow: MASK_SNOW,
      stretch_min: VIS_PARAMS.min,
      stretch_max: VIS_PARAMS.max,
      stretch_gamma: VIS_PARAMS.gamma
    }));

    if (lake.glId === PREVIEW_LAKE_ID && year === PREVIEW_YEAR) {
      Map.centerObject(region, 14);
      Map.addLayer(
        composite,
        VIS_PARAMS,
        lake.glId + ' ' + year + ' Sep-Nov (preview)'
      );
      Map.addLayer(
        ee.Image().paint(ee.FeatureCollection([ee.Feature(region)]), 0, 2),
        {palette: ['#14b8a6']},
        'Export extent: ' + lake.glId
      );
    }
  });
});

// Optional inventory outline overlay to verify lake identity visually
if (INVENTORY_ASSET !== null) {
  var inv = ee.FeatureCollection(INVENTORY_ASSET);
  var featuredIds = FEATURED_LAKES.map(function(l) { return l.glId; });
  var subset = inv.filter(ee.Filter.inList('GL_ID', featuredIds));
  Map.addLayer(
    subset.style({color: '#fbbf24', fillColor: '00000000', width: 2}),
    {},
    'Inventory polygons (confirm names)'
  );
}

// --------------------- 4. EXPORT METADATA MANIFEST --------------------------

var manifest = ee.FeatureCollection(manifestFeatures);
print('Imagery manifest (21 rows expected):', manifest);

Export.table.toDrive({
  collection: manifest,
  description: 'featured_lake_imagery_manifest',
  folder: DRIVE_FOLDER,
  fileNamePrefix: 'featured_lake_imagery_manifest',
  fileFormat: 'CSV',
  selectors: [
    'GL_ID', 'year', 'season', 'file_prefix', 'scene_count',
    'valid_pixel_pct', 'first_scene_date', 'last_scene_date',
    'west', 'south', 'east', 'north', 'scale_m',
    'cloud_prob_max', 'cloudy_scene_max', 'mask_snow',
    'stretch_min', 'stretch_max', 'stretch_gamma'
  ]
});
