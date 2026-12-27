// Habits of whole buildings and plots that the facade parts in details/ do not decide. Everything here is MODELLED;
// docs/references/architecture.md says which ranges have a source and which are only plausible.
// Lists of [item, weight] are drawn with Rng.weighted; ranges are metres; colours are sRGB multipliers of the wall texture.

const paint = (kin, rgb) => ({ kin, rgb }); // houses side by side never share the kin of their paints

/** Wall paints with how often they are met. Washed-out tones carry the town, a strong one stands between them now and then. */
const LIME = [
  [paint('pale', [236, 224, 196]), 8], [paint('pale', [232, 228, 216]), 8], [paint('yellow', [218, 186, 128]), 6], [paint('blue', [172, 192, 202]), 5],
  [paint('pink', [214, 178, 160]), 4], [paint('green', [178, 194, 164]), 4], [paint('grey', [200, 194, 182]), 3], [paint('red', [184, 124, 100]), 2],
];
const PAINT = [
  [paint('pale', [240, 226, 190]), 12], [paint('pale', [238, 236, 228]), 11], [paint('pink', [236, 202, 168]), 10], [paint('yellow', [228, 196, 126]), 9],
  [paint('pink', [224, 182, 172]), 8], [paint('green', [182, 204, 174]), 8], [paint('blue', [170, 196, 210]), 8], [paint('grey', [196, 194, 188]), 6],
  [paint('red', [190, 124, 98]), 5], [paint('lilac', [200, 188, 206]), 3], [paint('blue', [104, 160, 162]), 3], [paint('red', [212, 148, 98]), 3],
  [paint('yellow', [214, 184, 98]), 2], [paint('pink', [198, 124, 124]), 2], [paint('green', [138, 168, 108]), 2], [paint('blue', [116, 156, 188]), 2], [paint('red', [160, 88, 74]), 2],
];
const BARE = [[paint('bare', [255, 255, 255]), 3], [paint('bare', [232, 226, 218]), 2], [paint('bare', [255, 240, 230]), 2]];
// The brick texture is fresh from the kiln; walls in the lanes are greyer.
export const BRICKS = [[paint('brick', [210, 224, 230]), 3], [paint('brick', [188, 204, 212]), 2], [paint('brick', [236, 230, 226]), 1]];

/** Finish of the walls towards the street: [material, paints, weight]. */
export const WALLS = {
  plaster_modern: [['plaster_paint', PAINT, 6], ['plaster_stained', PAINT, 3]],
  plaster_old: [['plaster_old', LIME, 4], ['plaster_stained', LIME, 4], ['limewash_stone', LIME, 2]],
  laterite_old: [['laterite', BARE, 3], ['limewash_stone', LIME, 6], ['plaster_old', LIME, 3]],
  apartment: [['plaster_paint', PAINT, 7], ['plaster_stained', PAINT, 3]],
  commercial: [['plaster_paint', PAINT, 6], ['plaster_stained', PAINT, 4]],
  shed: [['brick', BRICKS, 4], ['tin_sheet', BARE, 3], ['plaster_stained', LIME, 2], ['laterite', BARE, 1]],
  rcc_unfinished: [['brick', BRICKS, 7], ['concrete', [[paint('grey', [236, 232, 224]), 1]], 3]],
};
export const strong = (rgb) => Math.max(...rgb) - Math.min(...rgb) > 60;
/** Plaster for a paint: on a strong colour the stains of the weathered texture would read as camouflage. */
export const coat = (mat, rgb) => (mat === 'plaster_stained' && strong(rgb) ? 'plaster_paint' : mat);

/**
 * ground   what a house front does at street level: pinda (open raised veranda), grille (the same behind a steel screen), flush (door in the wall)
 * upper    what the floors above do: gallery (recessed veranda), balcony (projecting slab), plain
 * sides    finish of walls that do not face a street
 * cornice  chance of a projecting roof slab, bars = chance of column bars left for another floor
 * pitched  chance of a sloping roof on a small house of one storey in the oldest lanes
 * soil     dust at the foot, mould at the head of the walls, 0..1
 */
export const HABITS = {
  plaster_modern: { ground: [['grille', 4], ['pinda', 2], ['flush', 4]], upper: [['balcony', 6], ['gallery', 1], ['plain', 3]], sides: [['same', 6], ['lime', 2], ['cement', 4]], cornice: 0.6, bars: 0.4, pitched: 0.12, soil: [0.45, 0.45] },
  plaster_old: { ground: [['pinda', 7], ['flush', 3]], upper: [['gallery', 5], ['balcony', 2], ['plain', 3]], sides: [['same', 5], ['stone', 3], ['lime', 2], ['laterite', 1]], cornice: 0.35, bars: 0.05, pitched: 0.34, soil: [0.65, 0.75] },
  laterite_old: { ground: [['pinda', 8], ['flush', 2]], upper: [['gallery', 5], ['plain', 5]], sides: [['same', 3], ['laterite', 1]], cornice: 0.15, bars: 0, pitched: 0.55, soil: [0.65, 0.6] },
  apartment: { ground: [['flush', 1]], upper: [['balcony', 1]], sides: [['same', 6], ['lime', 2]], cornice: 0.5, bars: 0.05, pitched: 0, soil: [0.3, 0.45] },
  commercial: { ground: [['flush', 1]], upper: [['plain', 6], ['balcony', 3]], sides: [['cement', 5], ['same', 4]], cornice: 0.5, bars: 0.2, pitched: 0, soil: [0.45, 0.5] },
  shed: { ground: [['flush', 1]], upper: [['plain', 1]], sides: [['same', 1]], cornice: 0, bars: 0, pitched: 1, soil: [0.6, 0.3] },
  rcc_unfinished: { ground: [['flush', 6], ['grille', 2]], upper: [['plain', 6], ['balcony', 3]], sides: [['same', 1]], cornice: 0.2, bars: 1, pitched: 0.05, soil: [0.55, 0.3] },
};
export const DUST = [0.84, 0.66, 0.51]; // red earth thrown up by rain
export const MOULD = [0.5, 0.52, 0.48]; // black algae on parapets and under roof edges

/** Finish of a side or rear wall: material and tint. 'same' keeps the front paint. */
export const SIDES = {
  lime: ['plaster_stained', [226, 222, 208]],
  cement: ['concrete', [236, 230, 220]],
  stone: ['limewash_stone', [255, 250, 240]],
  laterite: ['laterite', [255, 255, 255]],
};

/** Floors of verandas with the plinth below them: bare cement is as common as red oxide, and most red floors are worn and dusty. */
export const FLOORS = {
  red: { mat: 'red_oxide', rgb: [236, 244, 240], plinth: ['red_oxide', [204, 224, 222]] },
  worn: { mat: 'terrace', rgb: [236, 186, 168], plinth: ['terrace', [226, 172, 152]] },
  cement: { mat: 'concrete', rgb: [232, 226, 216], plinth: ['concrete', [236, 230, 220]] },
  dusty: { mat: 'terrace', rgb: [250, 240, 226], plinth: ['plaster_stained', [214, 206, 190]] },
  stone: { mat: 'stone_paving', rgb: [246, 238, 226], plinth: ['laterite', [240, 234, 228]] },
  tiles: { mat: 'tile_ceramic', rgb: [206, 194, 176], plinth: ['tile_ceramic', [176, 128, 104]] },
};
export const FLOOR_OF = {
  old: [['red', 2], ['worn', 4], ['cement', 4], ['dusty', 2], ['stone', 2]],
  modern: [['red', 2], ['worn', 2], ['cement', 5], ['tiles', 2]],
};

/**
 * Painted or plastered trim on street fronts, chosen once per house so that next-door fronts differ in more than paint. Modelled.
 * around  what frames windows and doors: band (lintel and jambs), lintel only, or nothing
 * corners chance of a painted strip up both ends of a front, frieze chance of a thin line under the roof; only on rendered walls
 */
export const TRIMWORK = {
  plaster_modern: { around: [['band', 4], ['lintel', 3], ['none', 3]], corners: 0.4, frieze: 0.3 },
  plaster_old: { around: [['band', 5], ['lintel', 3], ['none', 2]], corners: 0.45, frieze: 0.45 },
  laterite_old: { around: [['lintel', 6], ['band', 2], ['none', 2]], corners: 0.2, frieze: 0.2 },
  apartment: { around: [['band', 3], ['lintel', 2], ['none', 5]], corners: 0.5, frieze: 0.2 },
  commercial: { around: [['band', 2], ['lintel', 3], ['none', 5]], corners: 0.4, frieze: 0.25 },
  rcc_unfinished: { around: [['lintel', 1], ['none', 1]], corners: 0, frieze: 0 },
  shed: { around: [['none', 1]], corners: 0, frieze: 0 },
};

/** Window sizes: width, height, sill. */
export const WINDOWS = {
  old: { w: [0.75, 0.95], h: [1.05, 1.3], sill: [0.75, 0.95] },
  modern: { w: [1.1, 1.5], h: [1.15, 1.3], sill: [0.85, 0.95] },
  apartment: { w: [1.4, 1.8], h: [1.2, 1.3], sill: [0.85, 0.95] },
  commercial: { w: [1.5, 2.3], h: [1.3, 1.5], sill: [0.75, 0.9] },
};
/** What stands behind the bars: sky in the glass, a dark room, a drawn or half-drawn curtain, and now and then a room with its lamp on after dusk. */
export const BEHIND = [['sky', 9], ['dark', 4], ['curtain', 4], ['half', 4], ['lit', 1.2]];
export const CURTAINS = [[204, 192, 166], [184, 142, 116], [146, 162, 170], [164, 92, 82], [118, 134, 108], [210, 204, 188], [176, 152, 92]];
/** Paint of timber window leaves and of steel frames on walls away from the street. */
export const FRAMES = [[186, 188, 186], [206, 200, 184], [120, 132, 138], [150, 120, 92]];

/** Sloping roofs. pitch in degrees, t = thickness, eave = overhang. */
export const PITCHED = {
  old: [['tile', 12], ['asbestos', 4], ['tin', 3], ['thatch', 1]],
  modern: [['asbestos', 5], ['tin', 4], ['tile', 1]],
  shed: [['tin', 5], ['asbestos', 5]],
};
export const COVERINGS = {
  tile: { mat: 'roof_tile', rgb: [255, 255, 255], pitch: [24, 30], t: 0.1, eave: 0.45 },
  thatch: { mat: 'thatch', rgb: [255, 255, 255], pitch: [32, 36], t: 0.26, eave: 0.5 },
  asbestos: { mat: 'asbestos_sheet', rgb: [226, 224, 218], pitch: [11, 16], t: 0.03, eave: 0.35 },
  tin: { mat: 'tin_sheet', rgb: [236, 232, 226], pitch: [9, 14], t: 0.02, eave: 0.35 },
};

/** Width of one house along the street and depth of one building on its plot, where a traced outline holds several of them. */
export const PLOTS = { old: { wide: [5, 8.5], deep: [8.5, 13] }, modern: { wide: [6.5, 10.5], deep: [10, 15] } };

/**
 * Walls along the street side of yards. `old` and `new` are weights near Lingaraj and far from it. h lists bands of height: nothing in between,
 * because walls that end at eye level all end at the horizon and look equally high.
 * The low broken laterite wall and the open plot keep a lane from looking fenced by one contractor.
 */
export const PLOT_WALLS = {
  laterite: { old: 5, new: 1.5, h: [[1.15, 1.4], [1.75, 2.05]], t: 0.3 },
  laterite_low: { old: 3, new: 0.7, h: [[0.5, 0.9]], t: 0.32 },
  plaster: { old: 8, new: 9, h: [[1.2, 1.42], [1.78, 2.15]], t: 0.2 },
  jali: { old: 1.5, new: 3.5, h: [[1.4, 1.5], [1.8, 2]], t: 0.2 },
  brick: { old: 2, new: 3, h: [[1.2, 1.42], [1.75, 2]], t: 0.2 },
  hedge: { old: 1, new: 1.5, h: [[0.85, 1.15], [1.25, 1.5]], t: 0.65 },
  fence: { old: 0.8, new: 1.6, h: [[1.1, 1.4]], t: 0.12 },
  open: { old: 2.5, new: 3 },
};
/** What finishes the top of a wall, and what the owner added against climbing. */
export const CROWNS = {
  plaster: [['coping', 7], ['bare', 2], ['glass', 1.5], ['spikes', 0.7]],
  brick: [['edge', 4], ['coping', 3], ['bare', 3], ['glass', 0.8]],
  laterite: [['rough', 5], ['blocks', 3], ['coping', 2]],
};
export const ALGAE = [0.6, 0.68, 0.5]; // green film on the damp foot of a wall
export const SHARDS = [[92, 124, 88], [150, 170, 164], [120, 84, 52]];
/** Bills on walls: paper, heading, picture. No letters, only blocks of faded colour. */
export const BILLS = [
  [[222, 200, 126], [150, 62, 54], [170, 128, 96]], [[178, 198, 206], [70, 88, 136], [150, 130, 118]], [[214, 172, 168], [122, 58, 66], [146, 122, 112]],
  [[216, 212, 200], [72, 96, 82], [168, 140, 112]], [[186, 202, 166], [128, 66, 52], [148, 136, 108]],
];
/** Thin limewash over old wall advertisements. */
export const WASHES = [[226, 220, 202], [196, 206, 208], [222, 204, 164], [210, 186, 172], [204, 212, 192]];
export const LEAVES = [[150, 178, 128], [132, 164, 116], [168, 186, 134], [140, 158, 108]];
/** Tints of whole hedges: fresh, dusty, yellowish, dark. */
export const HEDGES = [[255, 255, 255], [232, 226, 214], [255, 250, 196], [206, 224, 206]];
/** Metres of the hedge for which the bunch of leaves in archetypes.js is drawn. */
export const HEDGE = { h: 1.1, t: 0.65 };

/** Paint of the railings round temples: dull, so that nothing competes with the stone. */
export const RAILINGS = [[72, 78, 82], [98, 104, 98], [112, 98, 86]];

/** Paint of sheet and bar gates. */
export const GATES = [[74, 92, 128], [92, 116, 96], [120, 74, 62], [150, 152, 150], [58, 66, 74], [132, 120, 96], [70, 120, 128], [146, 86, 58]];
