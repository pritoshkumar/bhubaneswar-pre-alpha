// The page "About this model": what is mapped, what is assumed, how old it is, what holds in reality, and whose data it is.
//
// Numbers are counted from the world data, licences come from LICENSES/ledger.json, dates from the data. Statements about
// the real place carry the ids of the reviewer's ledger entries they rest on (`cites`); the tests check that these exist.
import { bbox } from '../shared/poly.js';
import { count, longDate } from './format.js';

const p = (text, cites = []) => ({ type: 'text', text, cites });
const list = (...items) => ({ type: 'list', items: items.filter(Boolean) });

/** 'All heights', '72% of the heights', 'No heights'. */
const part = (n, all, what) => (n === all ? `All ${what}` : n === 0 ? `No ${what}` : `${Math.max(1, Math.min(99, Math.round((100 * n) / all)))}% of the ${what}`);

/** Counts of what the data say about themselves. */
export function tally(world) {
  const { edges } = world.streets;
  const inside = world.buildings.filter((b) => !b.backdrop);
  const open = edges.filter((e) => e.modes.foot);
  const precincts = Object.values(world.landmarks).filter((l) => l.precinct);
  const metres = (e) => e.pts.reduce((d, q, i) => (i ? d + Math.hypot(q[0] - e.pts[i - 1][0], q[1] - e.pts[i - 1][1]) : 0), 0);
  return {
    buildings: inside.length,
    traced: inside.filter((b) => String(b.src).startsWith('overture')).length,
    drawn: inside.filter((b) => b.src === 'osm').length,
    heightsModelled: inside.filter((b) => b.heightSrc === 'modelled').length,
    floorsMapped: inside.filter((b) => b.levelsSrc === 'mapped').length,
    streetMetres: open.reduce((s, e) => s + metres(e), 0),
    widthsModelled: open.filter((e) => e.widthSrc === 'modelled').length,
    open: open.length,
    links: edges.filter((e) => /^modelled link/.test(e.note ?? '')).map((e) => Math.round(metres(e))).sort((a, b) => a - b),
    precincts: precincts.length,
    precinctsMapped: precincts.filter((l) => l.precinct.src === 'mapped').map((l) => l.name),
    trees: world.green.trees.filter((t) => t.src !== 'modelled').length,
    leftOut: world.meta.held?.atStreets ?? 0,
  };
}

/** The words by which the sources of the world data ask to be named, each once. */
const creditsOf = (world, uses = () => true) => [...new Set((world.meta.inputs ?? []).filter(uses).map((i) => i.attribution).filter(Boolean))];

/** The credit line on the map. The map shows no heights, so the source of the terrain is named on this page only. */
export const mapCredit = (world) => creditsOf(world, (i) => !/(^|\/)dem\//.test(i.file)).join('; ');

const release = (licences, id) => /(\d{4}-\d{2}-\d{2})/.exec(licences?.shipped?.find((s) => s.id === id)?.title ?? '')?.[1] ?? null;

/** [{ id, title, blocks }]. licences = content of LICENSES/ledger.json, or null when it could not be read. */
export function aboutSections(world, licences) {
  const n = tally(world);
  const b = bbox(world.meta.coverage);
  const km = (v) => (v / 1000).toFixed(1);
  const streetsDate = longDate(/\d{4}-\d{2}-\d{2}/.exec(world.meta.snapshot ?? '')?.[0] ?? 'unknown date');
  const outlines = release(licences, 'overture');
  const credits = creditsOf(world);

  return [
    {
      id: 'what',
      title: 'What this is',
      blocks: [
        p(`A model of the Old Town of Bhubaneswar in Odisha that you can walk through, about ${km(b.maxX - b.minX)} by ${km(b.maxZ - b.minZ)} kilometres with Lingaraj, Bindusagar, Ananta Vasudeva, Mukteswar and Rajarani in it. The streets run where OpenStreetMap has them. Much of what stands beside them is our assumption, and this page says which part is which.`),
        p('The model is silent on purpose. Nobody in it is a real person.'),
      ],
    },
    {
      id: 'mapped',
      title: 'What comes from maps',
      blocks: [
        list(
          `The course of the streets: ${km(n.streetMetres)} kilometres you can walk, with their names, one-way rules and closures as far as the map has them.`,
          n.traced
            ? `The outlines of ${count(n.buildings)} buildings. ${count(n.traced)} of them were traced by machines from pictures taken from above, so an outline can be a little off, join two houses or miss one.`
            : `The outlines of ${count(n.buildings)} buildings.`,
          n.leftOut ? `${count(n.leftOut)} more traced roofs lie at the edge of a street. They are left out until somebody has checked them, so some lanes look emptier than they are.` : null,
          'Tanks, streams, parks, the line of the wall around Lingaraj and the positions of the temples.',
          n.trees === 1 ? 'One single tree. All others are ours.' : `${count(n.trees)} trees. All others are ours.`,
        ),
      ],
    },
    {
      id: 'modelled',
      title: 'What we assumed',
      blocks: [
        list(
          `Floors, colours and fronts of the houses. ${part(n.heightsModelled, n.buildings, 'building heights')} are estimates.${n.floorsMapped ? ` The map counts the floors of ${count(n.floorsMapped)} of these buildings only.` : ''}`,
          n.traced ? 'Where exactly the houses stand. The traced outlines did not fit the streets of the map, so they were moved by about two metres and cut back where they stood in a street. Which of the two is off is not known.' : null,
          `${part(n.widthsModelled, n.open, 'street widths')} are estimates too, and so is most of the paving.`,
          /surface model/.test(world.terrain.src ?? '')
            ? 'The height of the ground. It is worked out from a satellite model with one point every 30 metres, which also sees roofs and trees, so expect errors of one to three metres. It was smoothed, and courtyards and the banks of tanks were made level.'
            : 'The height of the ground.',
          `The outlines of ${n.precincts - n.precinctsMapped.length} of the ${n.precincts} temple precincts, the exact place of every gate and the height of every wall. Mapped: ${n.precinctsMapped.join(', ') || 'none'}.`,
          n.links.length ? `${n.links.length} links to temple gates, drawn straight over open ground where the mapped street stops ${n.links[0]} to ${n.links.at(-1)} metres before the gate.` : null,
          'Signs, stalls, trees, lamps, people, animals and vehicles, their number and what they do.',
          'Details of the temples, worked out from published dimensions and from looking at public photographs.',
        ),
        p('The height of the great tower of Lingaraj is a good example of how uncertain some figures are: published heights run from 38.7 to about 55 metres. We follow a government record of 45.11 metres.', ['F-LING-001']),
        p('There are no interiors. Every door is closed, because we do not want to make up what is behind it.'),
      ],
    },
    {
      id: 'dates',
      title: 'How old it is',
      blocks: [
        list(
          `Streets and water: OpenStreetMap, state of ${streetsDate}.`,
          outlines ? `Building outlines: Overture Maps, release of ${longDate(outlines)}; the pictures behind them are older.` : null,
          'Appearance: public photographs of 2023 and 2024.',
        ),
        p('The redevelopment of the area around Lingaraj, often called the Ekamra project, was not finished on 31 October 2026; its completion had been asked for by January 2027. A plaza at Ananta Vasudeva and a wide path to Bindusagar were still proposals. They are not built here, and the real streets may look different today.', ['F-STATE-001']),
      ],
    },
    {
      id: 'visiting',
      title: 'The temples in reality',
      blocks: [
        p('These are places of worship, not sights only. Rules and hours change and our sources disagree about them, so please ask at the gate or read the notice there.', ['F-LAW-002']),
        list(
          { text: 'Lingaraj: only Hindus may enter. Other visitors can look into the precinct from a raised platform outside the wall, near the north gate. In the model everybody can walk through the courtyard, and it never asks who you are.', cites: ['F-LING-009', 'F-LING-010'] },
          { text: 'Ananta Vasudeva: we found no official statement on who may enter. Please ask there.', cites: ['F-AV-008'] },
          { text: 'Rajarani: a ticketed monument of the Archaeological Survey of India. Its current notice gives hours and prices.', cites: ['F-RAJA-006'] },
          { text: 'The shrine on the island in Bindusagar is reached by boat. There is no way across, here as there.', cites: ['F-BIND-003'] },
        ),
      ],
    },
    {
      id: 'rules',
      title: 'Walking and riding in the model',
      blocks: [
        p('Inside a temple precinct you can only walk. That is the courtesy of this project towards places of worship. It is our own choice and not a law.', ['F-LAW-003']),
        p('Vehicles stay outside the precincts. This one has a legal background: the rules of 1959 for protected monuments, rule 8 (g), allow vehicles only where parking is reserved or for maintenance.', ['F-LAW-001']),
        p('Two pieces of Rath Road in front of Lingaraj and the lane beside Mukteswar are closed to vehicles because the map marks them so. For Rath Road this mark dates from March 2025, and we do not know the reason.', ['F-ROAD-004', 'F-ROAD-007']),
      ],
    },
    {
      id: 'names',
      title: 'Names',
      blocks: [
        p('Odia names are shown only where a sign at the place, the Odia Wikipedia or the map gives them. Where we found none, the English name stands alone.', ['F-NAME-001', 'F-NAME-002', 'F-NAME-003', 'F-NAME-004', 'F-NAME-005']),
        p('The street between Bindusagar and Ananta Vasudeva has no name on the map. Published descriptions call it Talabazar Road.', ['F-ROAD-001']),
      ],
    },
    {
      id: 'licences',
      title: 'Data and licences',
      blocks: [
        // From the world data itself: complete even when the list of licences is older than the data or cannot be read.
        ...(credits.length ? [p('The sources behind the streets, the buildings and the ground ask to be named in these words:'), list(...credits)] : []),
        ...(licences
          ? [
              ...licences.shipped.map((s) => ({
                type: 'licence',
                title: s.title,
                use: s.use,
                attribution: s.attribution,
                author: s.author,
                licence: s.licence,
                url: /^https:\/\//.test(s.licenceUrl ?? '') ? s.licenceUrl : null,
                obtained: s.obtained,
                changes: s.changes,
              })),
              p(licences.referencesOnly),
            ]
          : [p('The list of licences could not be read. It is in the file LICENSES/LEDGER.md of this program.')]),
      ],
    },
  ];
}
