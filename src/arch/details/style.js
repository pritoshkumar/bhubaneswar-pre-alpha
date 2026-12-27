// Vocabulary of ordinary Old Town buildings. Everything here is MODELLED: a plausible range, not a survey.
// Sources and what they do and do not support are listed in WORKER_HANDOFF.md.
// Ranges are [min, max] in metres; lists of [item, weight] are drawn with Rng.weighted.

/** name is compared between neighbours so that adjoining houses do not get the same paint. */
const paint = (name, rgb) => ({ name, rgb });

const LIMEWASH = [
  paint('cream', [236, 224, 194]),
  paint('ochre', [222, 184, 112]),
  paint('white', [234, 230, 218]),
  paint('blue', [166, 192, 204]),
  paint('pink', [218, 172, 152]),
  paint('green', [174, 194, 160]),
];
const PAINT = [
  paint('cream', [242, 226, 186]),
  paint('ochre', [232, 186, 98]),
  paint('white', [240, 238, 230]),
  paint('blue', [152, 190, 214]),
  paint('pink', [230, 172, 158]),
  paint('green', [168, 204, 166]),
  paint('peach', [240, 196, 154]),
  paint('lilac', [196, 180, 208]),
  paint('terracotta', [196, 116, 84]),
  paint('grey', [190, 190, 186]),
];
const BARE = [paint('bare', [255, 255, 255]), paint('bare_dark', [228, 222, 214]), paint('bare_red', [255, 236, 224])];

export const TRIMS = [[236, 232, 220], [150, 62, 48], [104, 118, 130], [206, 160, 84], [120, 142, 118]];
export const DOORS = [[96, 62, 42], [62, 98, 92], [70, 96, 134], [126, 60, 46], [118, 92, 62], [88, 112, 78]];
export const SHUTTERS = [[96, 122, 150], [88, 126, 104], [146, 146, 140], [138, 92, 66], [70, 88, 118], [168, 160, 138]];
export const GRILLES = [[70, 72, 74], [222, 220, 210], [92, 66, 50], [72, 98, 112]];
export const CLOTHS = [[58, 104, 150], [176, 84, 52], [92, 128, 82], [206, 172, 92], [150, 146, 136]];
export const TANKS = [[[40, 40, 42], 6], [[228, 228, 222], 2], [[92, 128, 156], 1]];

/**
 * wall      [material, weight] for the main wall face
 * plinth    [material, rgb]
 * window    weighted kinds: casement (timber leaves, iron bars), grille (steel grille, glass), slider (aluminium), hole (no frame yet)
 * chhajja   weighted: each (slab over every opening), band (one slab per storey), none
 */
export const STYLES = {
  plaster_modern: {
    palette: PAINT, wall: [['plaster_paint', 5], ['plaster_stained', 5]], plinth: ['concrete', [255, 255, 255]], plinthH: [0.35, 0.6],
    window: [['grille', 6], ['slider', 2], ['casement', 2]], door: [['panel', 3], ['plank', 1]], parapet: [['solid', 4], ['jali', 3], ['rail', 2]], parapetH: [0.75, 1.0],
    chhajja: [['each', 6], ['band', 3], ['none', 1]], courses: 0.6, verandah: 0.35, pitched: 0, arched: 0.04, twoTone: 0.3, pipes: 0.8,
  },
  plaster_old: {
    palette: LIMEWASH, wall: [['plaster_old', 6], ['plaster_stained', 3]], plinth: ['red_oxide', [235, 225, 220]], plinthH: [0.45, 0.7],
    window: [['casement', 8], ['grille', 2]], door: [['plank', 4], ['panel', 1]], parapet: [['solid', 5], ['jali', 2]], parapetH: [0.5, 0.8],
    chhajja: [['each', 4], ['none', 5], ['band', 1]], courses: 0.75, verandah: 0.65, pitched: 0.3, arched: 0.25, twoTone: 0.15, pipes: 0.4,
  },
  laterite_old: {
    palette: BARE, wall: [['laterite', 8], ['limewash_stone', 3]], plinth: ['laterite', [220, 214, 210]], plinthH: [0.45, 0.75],
    window: [['casement', 1]], door: [['plank', 1]], parapet: [['solid', 1]], parapetH: [0.4, 0.65],
    chhajja: [['none', 5], ['each', 2]], courses: 0.3, verandah: 0.75, pitched: 0.65, arched: 0.12, twoTone: 0.1, pipes: 0.15,
  },
  apartment: {
    palette: PAINT, wall: [['plaster_paint', 7], ['plaster_stained', 4]], plinth: ['concrete', [240, 238, 234]], plinthH: [0.3, 0.5],
    window: [['slider', 5], ['grille', 4]], door: [['gate', 2], ['panel', 1]], parapet: [['solid', 5], ['rail', 2]], parapetH: [0.9, 1.05],
    chhajja: [['each', 5], ['band', 4]], courses: 0.5, verandah: 0, pitched: 0, arched: 0, twoTone: 0.6, pipes: 1,
  },
  commercial: {
    palette: PAINT, wall: [['plaster_stained', 5], ['plaster_paint', 4], ['tile_ceramic', 1]], plinth: ['concrete', [230, 228, 222]], plinthH: [0.15, 0.32],
    window: [['slider', 4], ['grille', 5]], door: [['panel', 2], ['gate', 1]], parapet: [['solid', 6], ['rail', 1]], parapetH: [0.8, 1.05],
    chhajja: [['band', 5], ['each', 3], ['none', 1]], courses: 0.8, verandah: 0.05, pitched: 0, arched: 0, twoTone: 0.35, pipes: 0.9,
  },
  shed: {
    palette: BARE, wall: [['brick', 4], ['tin_sheet', 3], ['plaster_stained', 2]], plinth: ['concrete', [220, 218, 212]], plinthH: [0.08, 0.2],
    window: [['hole', 1]], door: [['plank', 1]], parapet: [['solid', 1]], parapetH: [0.12, 0.2],
    chhajja: [['none', 1]], courses: 0, verandah: 0, pitched: 1, arched: 0, twoTone: 0, pipes: 0,
  },
  rcc_unfinished: {
    palette: BARE, wall: [['brick', 1]], plinth: ['concrete', [225, 222, 216]], plinthH: [0.3, 0.5],
    window: [['hole', 4], ['grille', 1]], door: [['plank', 1]], parapet: [['solid', 1]], parapetH: [0.12, 0.2],
    chhajja: [['each', 1], ['none', 1]], courses: 1, verandah: 0, pitched: 0, arched: 0, twoTone: 0, pipes: 0.2,
  },
};

/**
 * What the ground floor and the bays do.
 * bay       typical bay width
 * ground    door: one entrance, windows elsewhere; shops: shutters in every bay; stair: shops plus a narrow stair door; blind: a door only
 * balcony   chance of balconies where the street leaves room
 */
export const PROGRAMMES = {
  home: { bay: [2.5, 3.3], ground: 'door', balcony: 0.5 },
  shop: { bay: [2.5, 3.2], ground: 'shops', balcony: 0.15 },
  mixed: { bay: [2.5, 3.2], ground: 'stair', balcony: 0.45 },
  apartment: { bay: [2.9, 3.6], ground: 'door', balcony: 0.95 },
  lodge: { bay: [2.8, 3.4], ground: 'door', balcony: 0.75, board: true },
  civic: { bay: [2.8, 3.3], ground: 'door', balcony: 0.1, verandah: 0.6, board: true },
  matha: { bay: [2.3, 2.8], ground: 'door', balcony: 0.2, verandah: 0.95, arcade: true, arched: 0.7, board: true },
  shed: { bay: [3.0, 3.8], ground: 'blind', balcony: 0 },
  plain: { bay: [2.8, 3.4], ground: 'blind', balcony: 0 },
};

const BY_USE = {
  house: 'home', shop: 'shop', mixed: 'mixed', apartment: 'apartment', hotel: 'lodge', school: 'civic', hospital: 'civic', office: 'civic', matha: 'matha', shed: 'shed',
  // A temple that no landmark module claims is never given invented temple forms: plain walls and a closed door.
  temple: 'plain',
};

export function programmeName(use, style) {
  if (use !== 'temple' && style === 'shed') return 'shed';
  if (BY_USE[use]) return BY_USE[use];
  return { commercial: 'mixed', apartment: 'apartment' }[style] ?? 'home';
}

/** Share of shop bays that stand open by day: a small stocked room behind a set-back counter that cannot be entered. 0 closes every shutter. */
export const SHOP_OPEN_SHARE = 0.55;
export const SHOP_NICHE_DEPTH = 1.0; // plan hollows reserve 1.0 m and verify 1.3 m inside the footprint
