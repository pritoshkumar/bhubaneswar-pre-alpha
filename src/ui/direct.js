import { yawTo } from '../game/places.js';
import { EYE_HEIGHT } from '../mobility/constants.js';
import { closestOnSegment, contains } from '../shared/poly.js';

// P402 v3 only. Destination ID, native name, map anchor, walk endpoint, edge, mapped way, surveyed x/z and ground y.
// No caller-supplied coordinates or session.restart's unknown-id fallback.
const snapshot = 'OSM 2026-12-23T21:21:27Z; Overture buildings 2026-12-16.0; Copernicus GLO-30 surface model';
const stands = new Map([
  ["lingaraj", ["Lingaraj Temple", -437.003, 291.492, -363.606445, 319.99087, 1127, 1371632057, -349.338, 313.511, 27.092630375]],
  ["bindusagar", ["Bindusagar", -298.187, -124.907, -186.30888107199894, -61.70035751994367, 184, 232447079, -185.738, -61.459, 22.232000000000003]],
  ["ananta_vasudeva", ["Ananta Vasudeva Temple", -227.682, 48.227, -247.11738, 36.306945, 185, 232447079, -255.057, 30.718, 22.232000000000003]],
  ["mukteswar", ["Mukteswar Temple", 261.544, -186.782, 234.766595, -162.70884, 680, 459232734, 235.14, -162.594, 20.951]],
  ["rajarani", ["Rajarani Temple", 579.349, -273.215, 600.869, -418.744, 195, 232447088, 600.551, -418.405, 22.569]],
  ["node/11612622070", ["Lingaraj viewing platform", -433.637, 218.653, -429.864214632828, 219.44365974455863, 1112, 1329014326, -428.909, 218.74, 27.157]],
  ["chitrakarini", ["Chitrakarini Temple", -456.717, 191.036, -450.081655, 173.27989499999998, 1017, 879833114, -446.08, 166.494, 27.488421624999997]],
  ["way/489289441", ["Devi Padahara Park", -249.28551735350248, 264.45921674517126, -230.1235284655813, 264.2308738637745, 750, 742371721, -228.049, 264.937, 26.598447624999995]],
  ["way/489289443", ["Ekamra Bana", -370.41377300820477, -255.394494260631, -309.70850199918425, -354.21077241603456, 124, 174418753, -311.479, -356.846, 22.47611725]],
  ["way/1329024733", ["Ganga Jamuna Pond", -175.62579083717043, 210.33364602656508, -182.5477949548301, 229.88024639974674, 190, 232447079, -184.542, 233.115, 24.487810250000003]],
  ["kedar_gouri", ["Kedar Gouri Temples", 240.882, -130.913, 245.51346022390882, -153.90565522763777, 182, 232447077, 245.662, -154.506, 20.961000000000002]],
  ["way/489291801", ["Mulla Padia", -896.067079147675, 224.66703204248063, -833.676544859881, 248.637876836159, 800, 869995041, -835.55, 248.799, 28.7898485]],
  ["papanasini", ["Papanasini Tank", -523.317, 170.891, -545.3974047835351, 144.67888575721426, 358, 367555243, -545.967, 144.435, 27.157]],
  ["parasurameswar", ["Parasurameswar Temple", 114.84, -238.088, 111.85315740328997, -227.5934644753216, 681, 459232751, 111.683, -226.997, 23.8755884375]],
  ["sahasralinga", ["Sahasralinga Tank (Devi Padahara)", -283.376, 277.394, -344.00373171314897, 291.5261000701388, 1127, 1371632057, -344.499, 289.492, 26.941969999999998]],
  ["vaital", ["Vaital Deula", -585.79, -157.214, -595.8791953981952, -153.96369820845769, 216, 364407162, -596.469, -153.774, 27.6755011875]],
  ["yameswar", ["Yameswar Temple", -675.547, 72.356, -672.5012300000001, 55.63573, 177, 230925254, -672.171, 53.949, 29.446]],
  ["shrine_7835276904", ["Asta-Shambhu Temple", -187.331, -295.789, -185.89784124236274, -352.20306751904644, 179, 232447071, -185.721, -352.543, 24.978417625000002]],
  ["shrine_6429763985", ["Bakreswara Temple", -672.657, 38.358, -674.501831216278, 49.61542478192015, 176, 230925254, -674.602, 50.227, 29.446]],
  ["shrine_12296103542", ["Bhabani Shankar Temple", -349.177, 135.978, -329.68169529219824, 148.5732679373498, 186, 232447079, -329.161, 148.91, 23.341]],
  ["shrine_6429775085", ["Bharati Matha", -639.963, 53.571, -642.1451999786259, 58.71947425408332, 177, 230925254, -642.387, 59.29, 29.4285775]],
  ["shrine_7835276902", ["Bhimeswar Temple", -174.939, -308.642, -173.43085081106264, -345.7094286620993, 179, 232447071, -173.247, -346.063, 24.731582187500003]],
  ["shrine_7835276911", ["Ganga Jamuna Temple", -186.396, 213.443, -192.67602103290386, 223.63698784097338, 190, 232447079, -193.001, 224.165, 24.4739395]],
  ["shrine_839662022", ["Gauri Shankar Temple", -337.721, 191.005, -339.6131029942882, 191.8504619032351, 907, 872815011, -339.771, 193.016, 24.732559250000005]],
  ["shrine_3287238474", ["Hanuman Mandir", -75.678, -442.929, -75.678, -442.929, 640, 367932805, -75.986, -441.455, 26.4022490625]],
  ["shrine_1329016624", ["Hanuman Temple", -269.515, 65.398, -274.22122512113776, 62.368081010616464, 186, 232447079, -274.743, 62.032, 22.232000000000003]],
  ["shrine_7835276910", ["Kartikeswar Temple", -250.596, 356.863, -252.49807397190781, 363.32163679935735, 12, 26754464, -252.673, 363.916, 25.885304687500003]],
  ["shrine_7835276913", ["Lakheswar Temple", -198.601, 236.425, -193.57658559845038, 228.2741089456903, 190, 232447079, -196.279, 225.881, 24.615020000000005]],
  ["shrine_1329016623", ["Mahakala-Mahakali Temple", -385.936, 373.982, -379.55106504050025, 377.5966817019888, 1129, 1371632058, -380.982, 381.383, 27.195482374999997]],
  ["shrine_6429788385", ["Maitreswara Temple", -521.77, 133.948, -515.2188732759919, 119.5635725262431, 1017, 879833114, -514.962, 118.999, 27.6868865625]],
  ["shrine_6429781885", ["Makareswa", -547.954, 124.327, -543.3906937044691, 126.27849026143436, 358, 367555243, -542.821, 126.522, 27.195406312499998]],
  ["shrine_12296076046", ["Mangaleswara Temple", -543.254, 194.681, -546.656155855372, 201.80027782016086, 746, 489484293, -546.923, 202.36, 27.330530000000003]],
  ["shrine_1329014325", ["Mohini Temple", -417.16, 47.555, -449.75, 3.25, 942, 874516234, -448.138, 2.512, 22.237252625]],
  ["shrine_3287240665", ["Nageshwar Temple", 226.04, -508.159, 225.37503285351812, -499.96916751920503, 718, 478814570, 225.325, -499.351, 28.7990525625]],
  ["shrine_7835276909", ["Suresvara Temple", -351.783, 353.529, -354.7794301891925, 351.49923776989016, 1129, 1371632058, -356.414, 352.807, 27.152279749999998]],
  ["shrine_839662021", ["Tirtheswar Temple", -315.799, 161.165, -324.14027999999996, 156.65814999999998, 187, 232447079, -329.136, 153.432, 23.341]],
  ["shrine_7835276903", ["Uttareswar Temple", -182.023, -300.892, -180.93068103917054, -349.62622365171336, 179, 232447071, -180.755, -349.964, 24.888354187500003]],
]);

const close = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-6;
const matches = (point, x, z) => Array.isArray(point) && point.length === 2 && close(point[0], x) && close(point[1], z);

// Shared by both controls and rechecked at dispatch, even for an already open card.
export function eligibleDestination(world, nav, id) {
  if (!stands.has(id) || world?.meta?.snapshot !== snapshot || !Array.isArray(nav?.destinations)) return null;
  const records = nav.destinations.filter(d => d?.id === id);
  if (records.length !== 1) return null;
  const [dest] = records;
  const [name, ax, az, wx, wz] = stands.get(id);
  if (dest.reached !== true || typeof dest.name !== 'string' || !dest.name.trim() || dest.name !== name) return null;
  return matches(dest.at, ax, az) && matches(dest.walk, wx, wz) ? dest : null;
}

export function directStart(world, session, id) {
  const dest = eligibleDestination(world, session.nav, id);
  if (!dest) return null;
  const [, , , , , edge, way, x, z, y] = stands.get(id);
  const road = world.streets.edges.find(e => e.id === edge);
  if (road?.way !== way || !road.modes.foot || road.bridge ||
      !road.pts.some((b, i) => i && closestOnSegment(x, z, road.pts[i - 1], b).d <= road.width / 2)) return null;
  const ground = world.groundAt(x, z);
  if (!close(ground.y, y) || !['lane', 'carriageway', 'path', 'footpath', 'junction'].includes(ground.kind) ||
      !world.inCoverage(x, z) || world.waterAt(x, z) || !session.policy.access('foot', x, z).ok ||
      world.zonesAt(x, z).some(q => q.kind === 'temple_precinct') ||
      world.query('buildings', x, z, x, z).some(b => contains(b.ring, x, z))) return null;
  return { id, x, y, z, yaw: yawTo([x, z], dest.at) };
}

function clear(collision, { x, y, z, yaw }) {
  const stand = collision.standAt(x, z, y, { radius: 0.6 });
  return stand.ok && close(stand.y, y) && collision.clearance(x, y + EYE_HEIGHT, z, 0.65) >= 0.5 &&
    !collision.segmentBlocked([x, z], [x - 1.5 * Math.sin(yaw), z - 1.5 * Math.cos(yaw)], y + 0.2, y + 1.7);
}

export async function goDirect(world, session, id) {
  const place = directStart(world, session, id);
  const refused = { ok: false };
  if (!place || session.state.player.phase !== 'foot' || !clear(session.collision, place)) return refused;
  const previous = session.save();
  const m = previous.mobility;
  if (m.riding || m.world !== snapshot || previous.world !== snapshot) return refused;
  // Load prepares distant chunks and site colliders. Keep the visit, time and parked rides.
  // This is an in-memory copy only. Never accept a nearest-free substitute.
  const { x, y, z, yaw } = place;
  const player = { x, y, z, yaw, pitch: 0 };
  const result = await session.load({ ...previous, mobility: { ...m, player } });
  const p = session.state.player;
  if (result.ok && !result.notes.length && result.moved === 0 && p.mode === 'foot' && close(p.x, place.x) && close(p.z, place.z) &&
      close(p.y, place.y) && close(p.yaw, place.yaw) && p.pitch === 0 &&
      close(p.eye[1], p.y + EYE_HEIGHT) && clear(session.collision, place)) return result;
  await session.load(previous);
  return refused;
}
