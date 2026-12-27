// Ananta Vasudeva: four units on one high moulded platform, facing the tank. The ledger gives the order of the units,
// the material and the platform; no source gives usable sizes (F-AV-004), so every dimension here is modelled.
import { flight, prism, trs } from '../deps.js';
import { addPidha, addPlatform, frameSolids } from '../kit/index.js';
import { addAnantaRekha } from './rekha_profile.js';
import { link, northSide, rect } from '../kit/site.js';

export const PLAN = {
  height: 17, // modelled by proportion, ground to pot; the record's 12 m is marked approximate and unclear
  platform: 1.6,
  deck: { x: 6, z0: -17.3, z1: 17.3 },
  tower: { z: 12.4, side: 8.2 },
  porch: { z: 3.7, width: 8.4, depth: 8, height: 10.2 },
  dance: { z: -4.35, width: 7.4, depth: 7, height: 6.2 },
  offering: { z: -12.1, width: 7.8, depth: 7.6, height: 7.8 },
};
const STONE = 'sandstone_dark';
const TINT = [255, 244, 226];
const { deck, tower, porch, dance, offering } = PLAN;
const RISE = PLAN.platform / 5;

// Doors and windows: the drawing and the colliders use the same ones.
const both = (k) => [1, 3].map((side) => ({ side, ...k }));
const PORCH = { width: porch.width, depth: porch.depth, windows: both({ w: 1.4, h: 1.3, y: 1.5, type: 'baluster', n: 5 }) };
const DANCE = { width: dance.width, depth: dance.depth, doors: both({ w: 1.1, h: 2 }) };
const OFFERING = { width: offering.width, depth: offering.depth, doors: [{ side: 2, w: 1.3, h: 2.2 }] };

export function draw(b, detail, p) {
  const soot = { side: northSide(p?.axisDeg ?? 300), k: 0.62 }; // kitchen smoke has blackened the north wall: F-AV-007
  const common = { detail, material: STONE, tint: TINT, soot };
  addPlatform(b, { ring: rect(-deck.x, deck.z0, deck.x, deck.z1), height: PLAN.platform, mouldings: 5, detail, material: STONE, tint: TINT, seed: 1278 });
  b.at(trs(0, PLAN.platform, 0), () => {
    b.at(trs(0, 0, tower.z), () => addAnantaRekha(b, {
      ...common, side: tower.side, height: PLAN.height - PLAN.platform, badaRatio: 0.31,
      curve: [0.10, 0.31, 3.8], crownScale: 0.78, seed: 1279, blind: [2], flag: 1.6,


    }));
    b.at(trs(0, 0, porch.z), () => addPidha(b, {
      ...common, ...PORCH, height: porch.height, ratha: 5, bada: 'pancha', badaRatio: 0.42, tiers: [6, 5], seed: 1280, blind: [0, 2],
    }));
    b.at(trs(0, 0, dance.z), () => addPidha(b, {
      ...common, ...DANCE, height: dance.height, badaRatio: 0.70, tiers: [5], finial: 'kalasa', top: 0.48, mundis: false, foot: 'plain', band: STONE, seed: 1281, blind: [0, 2],
    }));
    b.at(trs(0, 0, offering.z), () => addPidha(b, {
      ...common, ...OFFERING, height: offering.height, badaRatio: 0.46, tiers: [4, 3], mundis: false, foot: 'plain', band: STONE, seed: 1282, blind: [0],
    }));
    const gap = (front, back, y1) => link(b, { w: 4.4, z0: front.z + front.depth / 2 - 0.3, z1: back.z - (back.depth ?? back.side) / 2 + 0.3, y0: 0, y1, material: STONE, tint: TINT });
    gap(porch, tower, 4);
    gap(dance, porch, 3);
    gap(offering, dance, 3);
  });
  b.use(STONE, TINT);
  steps(b);
}

const steps = (mesh) => flight({ from: [0, deck.z0 - 5 * 0.3], dir: [0, 1], width: 2.6, y0: 0, rise: RISE, run: 0.3, n: 5, tag: 'ananta_vasudeva:step', mesh });

export function solids() {
  const block = (z0, z1, w, y1) => prism(rect(-w / 2, z0, w / 2, z1), -0.5, y1, 'ananta_vasudeva:temple');
  const unit = (u, y1) => {
    const d = (u.depth ?? u.side) + 0.3;
    return block(u.z - d / 2, u.z + d / 2, (u.width ?? u.side) + 0.3, y1 + PLAN.platform);
  };
  return [
    prism(rect(-deck.x, deck.z0, deck.x, deck.z1), -0.5, PLAN.platform, 'ananta_vasudeva:platform', true),
    unit(tower, 13), unit(porch, 8), unit(dance, 6), unit(offering, 6.4),
    block(offering.z, tower.z, 4.4, PLAN.platform + 3), // the links between the units
    ...[[PORCH, porch], [DANCE, dance], [OFFERING, offering]].flatMap(([hall, { z }]) => frameSolids(hall, { y: PLAN.platform, z }, 'ananta_vasudeva:temple')),
    ...steps(),
  ];
}
