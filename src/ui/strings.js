// Every word the interface says, except the "About this model" page (about.js).
//
// Odia appears only where a source is on record: the ledger entries named here (workers/independent_landmark_review/
// reference_ledger.json) or the `nameOr` fields of the world data. Nothing is transliterated by us.
import { distance } from './format.js';

/** Landmark key -> verified names. `ledger` is the fact id; tests compare the strings with the ledger. */
export const NAMES = Object.freeze({
  lingaraj: { en: 'Lingaraj Temple', or: 'ଲିଙ୍ଗରାଜ ମନ୍ଦିର', ledger: 'F-NAME-001' },
  bindusagar: { en: 'Bindusagar', or: 'ବିନ୍ଦୁସାଗର', ledger: 'F-NAME-002' },
  mukteswar: { en: 'Mukteswar Temple', or: 'ମୁକ୍ତେଶ୍ୱର', ledger: 'F-NAME-003' },
  rajarani: { en: 'Rajarani Temple', or: 'ରାଜାରାଣୀ ମନ୍ଦିର', ledger: 'F-NAME-004' },
  ananta_vasudeva: { en: 'Ananta Vasudeva Temple', or: 'ଅନନ୍ତ ବାସୁଦେବ ମନ୍ଦିର', ledger: 'F-NAME-005' },
  siddheswar: { en: 'Siddheswar Temple', or: 'ସିଦ୍ଧେଶ୍ୱର', ledger: 'F-NAME-003' },
});

/** The five main landmarks, in the order the menus list them. */
export const MAIN_LANDMARKS = Object.freeze(['lingaraj', 'bindusagar', 'ananta_vasudeva', 'mukteswar', 'rajarani']);

/**
 * Street names the map data lacks but the ledger documents, by OSM way id. No Odia: none is verified.
 * `south`: the mapped way turns east at Tirtheswar (z = 173 m) and goes on; the records describe only the stretch along the tank.
 */
export const LEDGER_STREETS = Object.freeze({
  232447079: { en: 'Talabazar Road', ledger: 'F-ROAD-001', south: 172 },
});

/** Odia street names that the map gives on a piece of the same street outside the model. */
export const STREETS_OR = Object.freeze({
  'Rath Road': { or: 'ରଥ ରୋଡ଼', ledger: 'F-NAME-006' },
});

/** Second names under which visitors look for a place, by id in the data. */
export const ALSO_CALLED = Object.freeze({
  'way/489289443': { en: 'Ekamra Van', ledger: 'F-BIND-007' },
});

/**
 * nav.tours under names that mean something to a visitor, in the order of the list. Tours that are not named here are the
 * reviewer's test routes; they stay selectable, in a group of their own.
 */
export const WALKS = Object.freeze({
  'S-1': { en: 'From the waterfront to Lingaraj', note: null },
  'R-01': { en: 'Lingaraj, Ananta Vasudeva, Mukteswar', note: 'Three temples and the steps of the tank between them.' },
  'S-2': { en: 'Mukteswar to Ekamra Van', note: 'It begins and ends like the heritage walk of the city. The order of the temples in between is ours.', ledger: 'F-ROAD-003' },
  'R-07': { en: 'Around Bindusagar', note: null },
  'S-3': { en: 'Old town cycle trail', note: 'After the cycle trail that the city describes, as far as the places are on the map.', ledger: 'F-ROAD-002' },
  'R-03': { en: 'Five landmarks by bicycle', note: null },
  'R-05': { en: 'Mukteswar to Rajarani by motorbike', note: null },
});

export const RIDES = Object.freeze({
  bicycle: { name: 'Bicycle', by: 'by bicycle', the: 'the bicycle' },
  motorbike: { name: 'Motorbike', by: 'by motorbike', the: 'the motorbike' },
  auto: { name: 'Auto-rickshaw', by: 'by auto-rickshaw', the: 'the auto-rickshaw' },
  rickshaw: { name: 'Cycle rickshaw', by: 'by cycle rickshaw', the: 'the cycle rickshaw' },
  foot: { name: 'On foot', by: 'on foot', the: '' },
});

const TURN = Object.freeze({
  left: 'Turn left',
  right: 'Turn right',
  'slight-left': 'Keep left',
  'slight-right': 'Keep right',
  'sharp-left': 'Turn sharp left',
  'sharp-right': 'Turn sharp right',
  uturn: 'Turn around',
  straight: 'Straight on',
});

export const T = Object.freeze({
  title: 'Old Town Bhubaneswar',
  tagline: 'A quiet walk through a model of the old temple town.',

  hud: {
    gait: { idle: 'Standing', walk: 'Walking', run: 'Running' },
    precinct: 'Walking only inside the temple precinct. That is a courtesy rule of this model.',
    precinctTag: 'Walking only',
    getOn: (ride) => `Get on ${ride}`.trim(),
    getOff: 'Get off',
    arrived: 'You have arrived.',
    arrivedShort: 'The driver stops here. The last steps are on foot.',
    waiting: 'The driver is waiting.',
    heldUp: 'The driver is waiting for the way to clear.',
    shunting: 'The driver needs a second go at this turn.',
    goOn: 'Go on',
    goTo: (place) => `Go to ${place}`,
    choose: 'Choose where to go on the map',
    stopHere: 'Ask the driver to stop',
    brake: 'Brake',
    passenger: 'Your driver knows the way.',
    laneNear: (place) => `Lane near ${place}`,
    streetNear: (place) => `Street near ${place}`,
    area: 'Old Town',
    look: 'Click to look around',
    choosePlace: 'Choose a place on the map',
    compass: (point) => `Looking ${point}`,
  },

  guide: {
    in: (dir, metres, units) => (metres < 12 ? `${TURN[dir]} here` : `${TURN[dir]} in ${distance(metres, units)}`),
    arriveIn: (metres, units) => (metres < 12 ? 'You are nearly there' : `Follow the way for ${distance(metres, units)}`),
    then: (dir) => `then ${TURN[dir].toLowerCase()}`,
    remaining: (name, metres, units) => `${name}, ${distance(metres, units)}`,
    stop: (index, total) => `Stop ${index} of ${total}`,
    arrived: (name) => `You have arrived: ${name}`,
    stands: (metres, point) => `It stands ${metres} to the ${point}. No public way on the map leads closer.`,
    spotEnded: (name) => `Route ended: ${name}`,
    spotAway: (metres) => `Your chosen spot is about ${metres} away in a straight line.`,
    nextStop: (name) => `Next: ${name}`,
    tourDone: (name) => `End of the walk: ${name}`,
    dropOff: (name) => `Vehicles stop here. ${name} is a short walk away.`,
    behind: 'The way is behind you',
    toLeft: 'The way is to your left',
    toRight: 'The way is to your right',
    none: (by) => `No public way found from here ${by}.`,
    tryOnFoot: 'It may be possible on foot.',
  },

  map: {
    title: 'Map',
    canvas: 'Map of the old town. Arrow keys move it, plus and minus zoom, Enter chooses the place in the middle.',
    places: 'Places',
    walks: 'Walks',
    legend: 'What the colours mean',
    away: (metres) => `${metres} away`,
    walk: (stops, metres, by) => `${stops} stops, ${metres} ${by}`,
    checks: 'Routes for checking the model',
    beginsAt: (name, metres) => `It begins at ${name}, ${metres} from here. You are guided there first.`,
    leftOut: (names) => `Left out, because the map does not show them, they lie outside the model or no public way leads there: ${names}.`,
    skip: 'Leave out this stop',
    route: (metres, time, by) => `${metres} ${by}, about ${time}`,
    guideMe: 'Guide me there',
    tellDriver: 'Ask the driver to go there',
    follow: 'Follow this walk',
    walkFirst: 'Get off first to follow a walk.',
    stopGuidance: 'Stop guidance',
    noRoute: (by) => `No public way there ${by}.`,
    dropOff: 'Vehicles stop outside. The last part is on foot.',
    endsBefore: (metres) => `The way ends ${metres} before this spot, at the nearest public place.`,
    spotEnds: (metres) => `The mapped route ends ${metres} from this spot.`,
    rideEnds: (metres) => `The ride ends early. The last ${metres} are on foot.`,
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    centre: 'Show where I am',
    back: 'Back to the street',
    pick: 'Choose a place in the list or on the map.',
    staysPut: 'Choosing a place never moves you. You walk or ride there yourself.',
    filter: 'Find a place',
    nothing: 'No place with that name.',
  },

  legend: {
    mainStreet: 'Main street',
    street: 'Street or lane',
    footOnly: 'On foot only',
    privateStreet: 'Private lane, closed',
    path: 'Path or steps',
    water: 'Tank, pond or stream',
    park: 'Park or garden',
    precinct: 'Temple precinct, walking only',
    monument: 'Temple',
    building: 'Other building, closed',
    edge: 'Edge of the modelled area',
    route: 'Your way',
  },

  menu: {
    start: 'Start walking',
    carryOn: 'Carry on',
    resume: 'Back to the street',
    pause: 'Paused',
    stuck: 'I am stuck',
    stuckNote: 'Moves you to the nearest free spot, a step or two away.',
    unstuck: 'You are free again.',
    stillStuck: 'No free spot was found nearby. You can start again from a public place.',
    where: 'Start from',
    restart: 'Start again',
    restartNote: 'This begins a new visit, on foot and with every ride back at its stand. The walk you are on ends; saved walks stay.',
    again: 'Start again from here',
    startRefused: 'It is not possible to start there. Nothing has changed. Please choose another place.',
    settings: 'Settings',
    controls: 'Controls',
    saves: 'Save and load',
    about: 'About this model',
    quit: 'Quit',
    quitDone: 'Your walk is saved. You can close this window now.',
    quitPlain: 'You can close this window now.',
    quitUnsaved: 'The walk could not be saved. Save it to a file before you close this window.',
    back: 'Back',
    preparing: 'Preparing the streets',
    silent: 'This model is silent on purpose.',
  },

  settings: {
    picture: 'Picture',
    reading: 'Reading',
    steering: 'Looking and moving',
    day: 'Day and weather',
    reset: 'Restore the original settings',
    quality: 'Picture quality',
    qualityOptions: { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' },
    fov: 'Field of view',
    fovValue: (v) => `${v}°`,
    headBob: 'Slight movement of the view while walking',
    mouseSpeed: 'Mouse speed',
    invertY: 'Reverse up and down',
    sprint: 'Running',
    sprintOptions: { hold: 'While the key is held', toggle: 'Press once to start and stop' },
    textSize: 'Text size',
    units: 'Units',
    unitsOptions: { metric: 'Metres', imperial: 'Feet and miles' },
    hud: 'Street names and hints',
    hudOptions: { quiet: 'Fade when not needed', always: 'Always visible' },
    motion: 'Moving menus',
    motionOptions: { system: 'As set on this computer', reduced: 'Reduced', full: 'Full' },
    markers: 'Faint marks on the ground along the chosen way',
    hour: 'Time of day',
    weather: 'Weather',
    weatherOptions: { auto: 'Changes by itself', clear: 'Clear', haze: 'Winter haze', heat: 'Hot and dusty', overcast: 'Overcast', rain: 'Rain' },
    dateNote: (date) => `Day in the model: ${date}. It follows the weather you choose, because heat and rain have their seasons.`,
  },

  controls: {
    note: 'Choose a key to change it, then press the new key. Esc always opens the pause menu.',
    press: 'Press a key',
    none: 'not set',
    reset: 'Restore the original keys',
    taken: (key, action) => `${key} was used for "${action}" and has been moved.`,
    refused: (key) => `${key} belongs to the browser or the pause menu. Please choose another key.`,
    change: (action, slot) => `Change key ${slot} for ${action}`,
    mouse: 'Move the mouse to look. Without a captured mouse, hold the left button and drag.',
    pad: 'A gamepad works too: left stick to move, right stick to look, A to get on, B to get off, right shoulder to run, left trigger to brake, Start to pause.',
    groups: { move: 'Moving', look: 'Looking', act: 'Riding', show: 'Map and menus' },
  },

  actions: {
    forward: 'Forward',
    back: 'Back',
    left: 'Left',
    right: 'Right',
    run: 'Run',
    keepGoing: 'Keep walking without holding a key',
    lookLeft: 'Look left',
    lookRight: 'Look right',
    lookUp: 'Look up',
    lookDown: 'Look down',
    use: 'Get on or use',
    leave: 'Get off',
    brake: 'Brake',
    map: 'Map',
    guide: 'Show guidance',
    pause: 'Pause',
    perf: 'Performance figures',
  },

  saves: {
    slot: (n) => `Place ${n}`,
    auto: 'Saved automatically',
    empty: 'Empty',
    save: 'Save here',
    load: 'Load',
    remove: 'Delete',
    export: 'Save to a file',
    import: 'Load from a file',
    saved: 'Saved.',
    loaded: 'Loaded.',
    exported: 'Saved to a file.',
    removed: 'Deleted.',
    imported: (slot) => `The file is now in "${slot}". Choose Load to continue from it.`,
    replace: 'Replace the walk saved here?',
    deleteAsk: 'Delete the walk saved here?',
    yes: 'Yes',
    no: 'No',
    recovered: 'The last save was damaged, so the one before it was used.',
    onFoot: 'Loaded. Your ride has no room there any more, so you are on foot.',
    full: 'All places are in use. Delete one first.',
    errors: {
      empty: 'There is nothing saved here.',
      damaged: 'This save is damaged and was not loaded. Your walk has not changed.',
      newer: 'This save was made by a newer version of the model and cannot be read here.',
      older: 'This save is from a version that can no longer be read.',
      foreign: 'This file is not a save of this model.',
      large: 'This file is too large to be a save.',
      storage: 'This browser did not allow saving. You can save to a file instead.',
      session: 'This save could not be opened. Your walk has not changed.',
    },
  },

  perf: {
    title: 'Performance',
    save: 'Save these figures to a file',
    afresh: 'Count afresh from the next step',
    record: 'Record this walk',
    recording: (time) => `Stop and save the recording (${time})`,
    recordingFull: 'The recording is full: save it',
    none: 'No figures yet.',
  },
});

export const by = (mode) => RIDES[mode]?.by ?? RIDES.foot.by;
