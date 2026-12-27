// What grows here. Species come from published lists for Bhubaneswar; WHERE each plant stands, its size and its shape are
// MODELLED (the OSM crop maps one single tree in the detail box). Sizes are ordinary garden-tree proportions, not measurements.
//
// height, crown (radius), base (height of the lowest foliage), trunk (radius at breast height): metres at scale 1.
export const SOURCES = Object.freeze({
  BMC: 'https://www.bmc.gov.in/services/plantation-services (planting table names coconut, mango, jack fruit, karanja, neem, bel, ashok; seen as search extract)',
  FANI: 'https://www.orissapost.com/bmc-to-plant-5000-saplings-this-year (city official names karanja and chhatiana, Alstonia scholaris; seen as search extract)',
  AVENUE: 'https://indianjournals.com/article/ije1-52-6-043 (avenue species studied in Bhubaneswar include Ficus religiosa, Polyalthia longifolia, Syzygium cumini; seen as search extract)',
  FLORA: 'https://geoecotrop.be/uploads/publications/pub_453_09.pdf (survey of the city core: Ficus benghalensis dominant; seen as search extract)',
  EKAMRA: 'https://orissapost.com/ekamravan-garden-of-medicinal-plants-with-a-touch-of-heritage (three main trees of Ekamra Van: mango, amla, bel; tulsi and aloe among the herbs; seen as search extract)',
  NONE: 'no source for this place; common plant of coastal Odisha, assumed',
});

const tree = (latin, form, height, crown, base, trunk, card, leaf, source, extra = {}) => ({ latin, form, height, crown, base, trunk, card, leaf, source, big: true, variants: 3, ...extra });
const small = (latin, form, height, crown, card, leaf, source, extra = {}) => ({ latin, form, height, crown, base: 0, trunk: 0, card, leaf, source, big: false, variants: 2, ...extra });

export const SPECIES = Object.freeze({
  neem: tree('Azadirachta indica', 'broad', 10, 3.9, 3.6, 0.22, 'pinnate', [116, 142, 66], 'BMC'),
  karanja: tree('Pongamia pinnata', 'broad', 8, 3.4, 3.0, 0.2, 'broad', [92, 134, 58], 'BMC'),
  mango: tree('Mangifera indica', 'broad', 10, 4.4, 3.0, 0.3, 'lance', [74, 108, 50], 'BMC'),
  jackfruit: tree('Artocarpus heterophyllus', 'broad', 9, 3.0, 2.8, 0.24, 'broad', [70, 104, 48], 'BMC'),
  bel: tree('Aegle marmelos', 'broad', 6.5, 2.1, 2.4, 0.14, 'trifoliate', [124, 150, 74], 'EKAMRA'),
  amla: tree('Phyllanthus emblica', 'broad', 6.5, 2.3, 2.4, 0.13, 'pinnate', [140, 160, 84], 'EKAMRA'),
  jamun: tree('Syzygium cumini', 'broad', 11, 3.9, 3.6, 0.27, 'lance', [80, 116, 56], 'AVENUE'),
  chhatiana: tree('Alstonia scholaris', 'tiered', 11, 2.9, 3.4, 0.2, 'lance', [88, 126, 62], 'FANI'),
  peepal: tree('Ficus religiosa', 'broad', 13, 5.2, 4.0, 0.48, 'heart', [120, 150, 72], 'AVENUE', { platform: true }),
  banyan: tree('Ficus benghalensis', 'banyan', 12, 6.4, 3.8, 0.7, 'broad', [78, 112, 54], 'FLORA', { platform: true }),
  false_ashoka: tree('Monoon longifolium (Polyalthia longifolia)', 'column', 10, 1.0, 1.8, 0.13, 'lance', [70, 116, 52], 'AVENUE'),
  coconut: tree('Cocos nucifera', 'palm', 11, 3.0, 8.4, 0.15, 'frond', [84, 102, 64], 'BMC', { dry: [148, 120, 84] }),
  banana: small('Musa sp.', 'banana', 2.7, 1.3, 'banana', [132, 164, 72], 'NONE', { solid: 0.28 }),
  shrub: small('mixed shrubs', 'thicket', 1.2, 0.65, 'herb', [84, 108, 58], 'NONE', { solid: 0.24, variants: 5 }),
  herb: small('mixed low herbs', 'shrub', 0.45, 0.32, 'herb', [120, 150, 78], 'EKAMRA'),
  aloe: small('Aloe vera', 'tuft', 0.45, 0.3, 'grass', [140, 164, 120], 'EKAMRA'),
  tuft: small('mixed grasses', 'tuft', 0.32, 0.28, 'grass', [144, 144, 88], 'NONE'),
  turf: small('low trodden grass', 'turf', 0.15, 0.85, 'grass', [138, 136, 84], 'NONE', { variants: 3 }),
  reed: small('pond-edge grasses', 'tuft', 1.15, 0.35, 'grass', [128, 146, 74], 'NONE'),
});

/** Which plants a setting may hold, with weights. */
export const MIX = Object.freeze({
  street: [['neem', 5], ['karanja', 5], ['false_ashoka', 4], ['coconut', 2], ['jamun', 1], ['chhatiana', 1], ['peepal', 0.8]],
  // Yards beside houses, open plots, and the places where the large sacred figs stand (owner's note of 2026-12-24, no survey).
  house: [['coconut', 5], ['mango', 3], ['neem', 3], ['jackfruit', 1.5], ['bel', 1], ['false_ashoka', 0.5]],
  open: [['neem', 3], ['mango', 2], ['coconut', 2], ['karanja', 2], ['jamun', 1]],
  shrine: [['peepal', 4], ['banyan', 3], ['neem', 1.5]],
  park: [['neem', 3], ['karanja', 3], ['false_ashoka', 2], ['jamun', 2], ['chhatiana', 2], ['mango', 2], ['amla', 1], ['peepal', 1], ['banyan', 0.6]],
  // Ekamra Van: only its three named trees plus neem, which no source names there.
  medicinal: [['mango', 3], ['amla', 4], ['bel', 4], ['neem', 1.5]],
  bank: [['coconut', 2.5], ['neem', 3], ['karanja', 3], ['banyan', 0.6], ['peepal', 0.8]],
});
