// Material vocabulary shared by every geometry author. Ids are stable: append only, never reorder.
//
// bucket  which shader the renderer uses: 'solid' (texture array), 'foliage' (alpha tested, wind), 'glass', 'water',
//         'lamp' (emissive at night), 'sign' (atlas page named by MeshData.texture)
// tile    metres covered by one repeat of the texture. Geometry UVs are ALWAYS in metres; the shader divides by `tile`.
// color   mean sRGB colour of the baked texture (tests/integration/material_colours.test.mjs compares them), used by the CPU inspector and the far LOD
// rough   mean roughness;  metal: metalness
// loose   true: no courses, joints or rows, so the renderer may shift the picture from place to place and no stain comes back in step
// tint    true: the texture is neutral and the author's vertex colour or instance tint carries the full colour (paint, cloth, skin, hair)

const def = (name, bucket, tile, color, rough, extra = {}) => ({ name, bucket, tile, color, rough, metal: 0, tint: false, loose: false, ...extra });

const list = [
  // 0..9 temple and building stone
  def('sandstone_dark', 'solid', 3.0, [112, 98, 84], 0.92), // weathered, lichen-darkened temple sandstone (Lingaraj, Ananta Vasudeva)
  def('sandstone_red', 'solid', 3.0, [147, 123, 106], 0.9), // dull red and yellow sandstone (Rajarani, Mukteswar)
  def('sandstone_carved', 'solid', 1.5, [125, 109, 93], 0.92), // dense horizontal carved courses for temple walls and towers
  def('sandstone_plain', 'solid', 2.4, [147, 132, 114], 0.9), // plain ashlar
  def('laterite', 'solid', 2.4, [120, 86, 69], 0.96), // pitted red-brown laterite blocks: compound walls, plinths, tank sides
  def('stone_paving', 'solid', 2.4, [150, 141, 128], 0.85), // large slabs: plazas, temple courts
  def('stone_wet', 'solid', 2.4, [82, 84, 70], 0.55), // algae-stained steps at the water line
  def('limewash_stone', 'solid', 3.0, [206, 200, 186], 0.9), // stone or brick under many coats of limewash
  def('granite', 'solid', 2.0, [124, 121, 116], 0.6),
  def('rubble', 'solid', 2.4, [128, 116, 102], 0.96),
  // 10..19 walls
  def('plaster_paint', 'solid', 3.0, [247, 244, 240], 0.85, { tint: true, loose: true }), // sound painted plaster
  def('plaster_stained', 'solid', 4.0, [235, 231, 222], 0.9, { tint: true, loose: true }), // painted plaster with rain streaks and black mould
  def('plaster_old', 'solid', 4.0, [220, 212, 196], 0.94, { tint: true, loose: true }), // peeling lime plaster with patches of base coat
  def('brick', 'solid', 2.0, [154, 110, 92], 0.93),
  def('concrete', 'solid', 3.0, [158, 156, 150], 0.88, { loose: true }), // slabs, beams, chhajjas, water tanks
  def('mud_wall', 'solid', 3.0, [147, 118, 91], 0.97, { loose: true }),
  def('tile_ceramic', 'solid', 1.2, [245, 244, 241], 0.25, { tint: true }), // glazed wall tiles on shop fronts and plinths
  def('terrace', 'solid', 3.0, [146, 136, 123], 0.92), // flat roof finish, ruled into squares
  def('red_oxide', 'solid', 2.0, [136, 68, 55], 0.45), // polished red cement floors and pindas (raised verandas)
  def('stone_marble', 'solid', 1.8, [222, 220, 214], 0.3),
  // 20..29 ground
  def('asphalt', 'solid', 4.0, [84, 83, 82], 0.93, { loose: true }),
  def('asphalt_worn', 'solid', 6.0, [109, 102, 93], 0.95, { loose: true }), // patched, dusty, edge-broken
  def('concrete_road', 'solid', 4.0, [146, 138, 126], 0.9, { loose: true }), // cement-concrete lane
  def('paver_block', 'solid', 1.2, [140, 130, 118], 0.88), // interlocking concrete blocks
  def('earth', 'solid', 5.0, [120, 104, 90], 0.98, { loose: true }), // trodden red-brown soil
  def('dust_verge', 'solid', 5.0, [140, 123, 107], 0.98, { loose: true }), // sandy verge with litter-size debris
  def('grass', 'solid', 4.0, [104, 109, 69], 0.97, { loose: true }),
  def('garden_soil', 'solid', 3.0, [95, 79, 64], 0.98, { loose: true }),
  def('drain', 'solid', 2.0, [70, 68, 62], 0.7), // open drain bed
  def('road_paint', 'solid', 2.0, [216, 212, 204], 0.8, { tint: true }),
  // 30..39 roofs, metal, wood
  def('roof_tile', 'solid', 1.6, [124, 85, 67], 0.93), // half-round country tiles
  def('thatch', 'solid', 2.0, [138, 121, 94], 1.0),
  def('tin_sheet', 'solid', 1.6, [160, 164, 166], 0.5, { metal: 0.6 }), // corrugated galvanised sheet
  def('asbestos_sheet', 'solid', 1.8, [150, 148, 142], 0.92),
  def('wood_old', 'solid', 1.6, [96, 70, 50], 0.86),
  def('wood_paint', 'solid', 1.6, [233, 230, 225], 0.65, { tint: true }), // painted doors, shutters, frames
  def('metal_paint', 'solid', 1.6, [247, 245, 242], 0.5, { metal: 0.2, tint: true }), // grilles, gates, vehicle bodies
  def('shutter', 'solid', 1.0, [233, 230, 225], 0.5, { metal: 0.3, tint: true }), // rolling shutter slats
  def('metal_rust', 'solid', 1.6, [118, 78, 56], 0.9, { metal: 0.3 }),
  def('brass', 'solid', 1.0, [190, 146, 70], 0.35, { metal: 0.9 }),
  // 40..49 soft and small things
  def('cloth', 'solid', 1.2, [245, 243, 239], 0.95, { tint: true }), // awnings, saris, tarpaulin, flags
  def('plastic', 'solid', 1.0, [246, 245, 242], 0.45, { tint: true }), // tanks, buckets, chairs
  def('rubber', 'solid', 1.0, [34, 34, 35], 0.9),
  def('skin', 'solid', 1.0, [246, 240, 236], 0.7, { tint: true }),
  def('hair', 'solid', 1.0, [229, 227, 224], 0.6, { tint: true }),
  def('bark', 'solid', 1.5, [108, 97, 84], 0.96),
  def('flat', 'solid', 1.0, [255, 255, 255], 0.8, { tint: true }), // no texture, only tint
  def('glass_dark', 'solid', 2.0, [46, 54, 58], 0.12), // opaque stand-in for window glass seen from outside
  def('leaf_ground', 'solid', 3.0, [114, 95, 74], 0.98, { loose: true }), // leaf litter
  def('flower', 'solid', 0.6, [234, 229, 219], 0.9, { tint: true }), // garlands, baskets of marigold
  // 50.. special buckets
  def('foliage', 'foliage', 1.0, [84, 104, 52], 0.85, { tint: true }), // MeshData.texture names the leaf card
  def('glass_clear', 'glass', 1.0, [180, 200, 205], 0.05),
  def('water', 'water', 8.0, [58, 78, 64], 0.08),
  def('lamp', 'lamp', 1.0, [255, 236, 200], 0.6, { tint: true }), // dark by day, emissive after dusk
  def('sign', 'sign', 1.0, [240, 236, 224], 0.6), // MeshData.texture = 'sign:<page>'
  // 55.. later additions
  def('bark_palm', 'solid', 1.5, [120, 111, 98], 0.95), // ringed stems of coconut and palmyra
];

export const MATERIALS = Object.freeze(list.map((m, id) => Object.freeze({ id, ...m })));

const byName = new Map(MATERIALS.map((m) => [m.name, m]));

/** Material id for a name; throws on an unknown name so that typos surface in tests, not as grey walls. */
export function matId(name) {
  const m = byName.get(name);
  if (!m) throw new Error(`unknown material "${name}"`);
  return m.id;
}

export const material = (nameOrId) => (typeof nameOrId === 'number' ? MATERIALS[nameOrId] : MATERIALS[matId(nameOrId)]);
