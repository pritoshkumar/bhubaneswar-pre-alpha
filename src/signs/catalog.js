// Every text a sign may show, with where its spelling comes from. Nothing outside this file and the world data is drawn.
//
// status 'cited'      the Odia word or name is attested at `src`; compounds of cited words are our own wording
//        'candidate'  written by the author of this file, no source found: kept for an Odia reader, NEVER drawn
// The wording of every shop and notice board is modelled. No real business, person, phone number or address appears here.
// "cited" is about spelling only. No Odia reader has reviewed any string yet (see WORKER_HANDOFF.md).

const WIKT = 'https://or.wiktionary.org/wiki/';
export const SOURCES = Object.freeze({
  'ledger': { title: 'workers/independent_landmark_review/reference_ledger.json, facts F-NAME-001..005', url: null, licence: 'project review data; names are facts' },
  'osm': { title: 'OpenStreetMap name / name:or', url: 'https://www.openstreetmap.org/copyright', licence: 'ODbL 1.0, © OpenStreetMap contributors' },
  'wikt-mitha': { title: 'Odia Wiktionary, ମିଠା', url: `${WIKT}ମିଠା`, licence: 'CC BY-SA' },
  'wikt-dokana': { title: 'Odia Wiktionary, ଦୋକାନ ମେଲେଇବା', url: `${WIKT}ଦୋକାନ_ମେଲେଇବା`, licence: 'CC BY-SA' },
  'wikt-luga': { title: 'Odia Wiktionary, ଲୁଗା ଦୋକାନି', url: `${WIKT}ଲୁଗା_ଦୋକାନି`, licence: 'CC BY-SA' },
  'wikt-phula': { title: 'Odia Wiktionary, ଫୁଲ', url: `${WIKT}ଫୁଲ`, licence: 'CC BY-SA' },
  'wikt-basana': { title: 'Odia Wiktionary, ବାସନ ବଦଳ', url: `${WIKT}ବାସନ_ବଦଳ`, licence: 'CC BY-SA' },
  'wikt-daraji': { title: 'Odia Wiktionary, ଦରଜୀ', url: `${WIKT}ଦରଜୀ`, licence: 'CC BY-SA' },
  'wikt-restaurant': { title: 'English Wiktionary, restaurant (Odia translation)', url: 'https://en.wiktionary.org/wiki/restaurant', licence: 'CC BY-SA' },
  'wp-phulbani': { title: 'Odia Wikipedia, Phulbani Odia (table of standard words)', url: 'https://or.wikipedia.org/wiki/ଫୁଲବାଣୀ_ଓଡ଼ିଆ', licence: 'CC BY-SA' },
  'poly-restaurant': { title: 'Polyglot Club, Ordering in a Restaurant (Odia)', url: 'https://polyglotclub.com/wiki/Language/Odia/Vocabulary/Ordering-in-a-Restaurant', licence: 'word cited as a fact' },
  'poly-fruits': { title: 'Polyglot Club, Fruits (Odia)', url: 'https://polyglotclub.com/wiki/Language/Odia/Vocabulary/Fruits', licence: 'word cited as a fact' },
  'ilang': { title: 'iLanguages, Odia vocabulary', url: 'https://ilanguages.org/odia_vocabulary.php', licence: 'word cited as a fact' },
  'wp-om': { title: 'Wikipedia, Om (table of scripts) and Odia script (other symbols)', url: 'https://en.wikipedia.org/wiki/Om', licence: 'CC BY-SA; spelling is a fact' },
  'wp-parasu': { title: 'Odia Wikipedia article title', url: 'https://or.wikipedia.org/wiki/ପର୍ଶୁରାମେଶ୍ୱର_ମନ୍ଦିର', licence: 'CC BY-SA; title is a fact' },
  'wp-vaital': { title: 'Odia Wikipedia article title', url: 'https://or.wikipedia.org/wiki/ବଇତାଳ_ଦେଉଳ', licence: 'CC BY-SA; title is a fact' },
});

const cited = (or, en, ...src) => ({ or, en, status: 'cited', src });
const candidate = (or, en) => ({ or, en, status: 'candidate', src: [] });

/** Generic trades. `poi` = OSM tags that select this trade when a mapped shop stands in the building. */
export const TRADES = Object.freeze({
  tea: { ...cited('ଚା ଦୋକାନ', 'Tea Stall', 'poly-restaurant', 'wikt-dokana'), weight: 5, poi: [] },
  sweets: { ...cited('ମିଠା ଦୋକାନ', 'Sweet Shop', 'wikt-mitha', 'wikt-dokana'), weight: 4, poi: ['shop=confectionery', 'shop=pastry'] },
  medicine: { ...cited('ଔଷଧ ଦୋକାନ', 'Medicine Shop', 'wp-phulbani', 'wikt-dokana'), weight: 3, poi: ['amenity=pharmacy', 'shop=chemist'] },
  cloth: { ...cited('ଲୁଗା ଦୋକାନ', 'Cloth Shop', 'wikt-luga'), weight: 3, poi: ['shop=clothes', 'shop=fabric'] },
  flowers: { ...cited('ଫୁଲ ଦୋକାନ', 'Flower Shop', 'wikt-phula', 'wikt-dokana'), weight: 3, poi: ['shop=florist'] },
  utensils: { ...cited('ବାସନ ଦୋକାନ', 'Utensils', 'wikt-basana', 'wikt-dokana'), weight: 2, poi: ['shop=houseware'] },
  tailor: { ...cited('ଦରଜୀ ଦୋକାନ', 'Tailor', 'wikt-daraji', 'wikt-dokana'), weight: 2, poi: ['shop=tailor', 'craft=tailor'] },
  eatery: { ...cited('ଭୋଜନାଳୟ', 'Restaurant', 'wikt-restaurant'), weight: 3, poi: ['amenity=restaurant', 'amenity=fast_food', 'amenity=cafe'] },
  fruit: { ...cited('ଫଳ ଦୋକାନ', 'Fruit Shop', 'poly-fruits', 'wikt-dokana'), weight: 2, poi: ['shop=greengrocer'] },
  books: { ...cited('ବହି ଦୋକାନ', 'Book Shop', 'ilang', 'wikt-dokana'), weight: 2, poi: ['shop=books', 'shop=stationery'] },
  puja: { ...candidate('ପୂଜା ସାମଗ୍ରୀ', 'Puja Items'), weight: 3, poi: [] },
  cycle: { ...candidate('ସାଇକେଲ ମରାମତି', 'Cycle Repair'), weight: 2, poi: ['shop=bicycle'] },
  // The dictionary sense found for ତେଜରାତି is money lending, so the common "grocery" use needs a reader.
  grocery: { ...candidate('ତେଜରାତି ଦୋକାନ', 'Grocery'), weight: 4, poi: ['shop=convenience', 'shop=supermarket'] },
});

/** Landmark names. `fact` = ledger id of the Odia name. */
export const LANDMARKS = Object.freeze({
  lingaraj: { ...cited('ଲିଙ୍ଗରାଜ ମନ୍ଦିର', 'Lingaraj Temple', 'ledger'), fact: 'F-NAME-001', style: 'enamel_blue' },
  bindusagar: { ...cited('ବିନ୍ଦୁସାଗର', 'Bindusagar', 'ledger'), fact: 'F-NAME-002', style: 'enamel_blue' },
  mukteswar: { ...cited('ମୁକ୍ତେଶ୍ୱର', 'Mukteswar', 'ledger'), fact: 'F-NAME-003', style: 'enamel_blue' },
  siddheswar: { ...cited('ସିଦ୍ଧେଶ୍ୱର', 'Siddheswar', 'ledger'), fact: 'F-NAME-003', style: 'enamel_blue' },
  rajarani: { ...cited('ରାଜାରାଣୀ ମନ୍ଦିର', 'Rajarani Temple', 'ledger'), fact: 'F-NAME-004', style: 'stone_carved' },
  ananta_vasudeva: { ...cited('ଅନନ୍ତ ବାସୁଦେବ ମନ୍ଦିର', 'Ananta Vasudeva Temple', 'ledger'), fact: 'F-NAME-005', style: 'enamel_blue' },
  parasurameswar: { ...cited('ପର୍ଶୁରାମେଶ୍ୱର ମନ୍ଦିର', 'Parasurameswar Temple', 'wp-parasu'), fact: null, style: 'enamel_blue' },
  vaital: { ...cited('ବଇତାଳ ଦେଉଳ', 'Vaital Deula', 'wp-vaital'), fact: null, style: 'enamel_blue' },
});

/** The syllable painted over the main gate of Lingaraj: letter O with candrabindu. */
export const OM = Object.freeze(cited('ଓଁ', '', 'wp-om'));

/** Notices. While the Odia is a candidate the board shows English only. */
export const NOTICES = Object.freeze({
  // The vehicle line rests on Rule 8(g) of the 1959 monument rules (ledger F-LAW-001). "Please walk" is this project's courtesy.
  gate: { ...candidate('ଦୟାକରି ଚାଲି ଚାଲି ଯାଆନ୍ତୁ', 'Please walk'), en2: 'Vehicles stay outside', style: 'notice_white' },
  edge: { ...candidate('ମଡେଲ ଅଞ୍ଚଳର ଶେଷ', 'End of the'), en2: 'modelled area', style: 'barricade' },
});

/** Information boards: short facts from the heritage ledger, in our own English. `basis` = ledger fact ids. */
export const INFO = Object.freeze({
  lingaraj: { lines: ['11th century. Sandstone.', 'The temple faces east.'], basis: ['F-LING-008', 'F-LING-003', 'F-LING-006'] },
  bindusagar: { lines: ['Temple tank with an island shrine,', 'reached by boat in Chandan Yatra.'], basis: ['F-BIND-003', 'F-BIND-008'] },
  mukteswar: { lines: ['10th century. Sandstone.', 'Arched torana. Faces west.'], basis: ['F-MUKT-007', 'F-MUKT-002', 'F-MUKT-003'] },
  rajarani: { lines: ['Red and yellow sandstone.', 'Tower of clustered turrets.'], basis: ['F-RAJA-003', 'F-RAJA-004'] },
  ananta_vasudeva: { lines: ['Built in 1278. Sandstone.', 'Set on a raised platform.'], basis: ['F-AV-001', 'F-AV-003', 'F-AV-005'] },
});

/**
 * Odia names that OSM tags on one part of a road and not on the rest. `ways` = the parts joined to the tagged ones by shared
 * nodes in the pinned crop and carrying the same English name. Nothing is translated; delete an entry to fall back to English.
 */
const SAME_ROAD = [{
  or: 'ରଥ ରୋଡ଼', name: 'Rath Road', tagged: [869971957, 869980131],
  ways: [26754464, 201481860, 364407162, 869971957, 869980131, 869980132, 872816371, 872816372, 879833114, 1371632057, 1371632058],
}];

/** { nameOr, basis } for a street edge, or nameOr null when no Odia name is mapped for that road. */
export function streetOdia(edge) {
  if (edge.nameOr) return { nameOr: edge.nameOr, basis: [`way ${edge.way}`] };
  const road = SAME_ROAD.find((r) => r.name === edge.name && r.ways.includes(edge.way));
  return road ? { nameOr: road.or, basis: [`way ${edge.way}`, ...road.tagged.map((w) => `name:or of way ${w}`)] } : { nameOr: null, basis: [`way ${edge.way}`] };
}

/** The Odia text allowed on a board, or null. */
export const drawableOdia = (entry) => (entry.status === 'cited' ? entry.or : null);
