// Board looks. All of them are modelled: no source fixes the colours of any particular board in Old Town.
// The two exceptions in kind, not in colour: the ledger records an enamel monument board at Lingaraj (IMG-LING-SIGN) and a
// carved stone name sign at Rajarani (F-RAJA-008, photographed 2010).
//
// bg, fg, fg2: board, Odia text, English text (sRGB). wear: what ageing the atlas bakes in, 0..1.
const style = (bg, fg, fg2, border, wear) => Object.freeze({ bg, fg, fg2, border, wear: Object.freeze({ bleach: 0, streaks: 0, rust: 0, brush: 0, ...wear }) });

export const STYLES = Object.freeze({
  tin_yellow: style([238, 186, 32], [122, 14, 18], [28, 40, 96], [122, 14, 18], { bleach: 0.25, streaks: 0.5, rust: 0.7, brush: 0.5 }),
  tin_blue: style([22, 62, 128], [250, 246, 232], [250, 222, 96], [250, 246, 232], { bleach: 0.2, streaks: 0.5, rust: 0.6, brush: 0.4 }),
  flex_white: style([244, 242, 236], [168, 16, 28], [22, 52, 122], null, { bleach: 0.3, streaks: 0.35 }),
  flex_red: style([158, 18, 26], [255, 240, 150], [255, 255, 255], null, { bleach: 0.2, streaks: 0.3 }),
  wall_painted: style([226, 218, 196], [24, 72, 58], [120, 24, 20], null, { bleach: 0.15, streaks: 0.8, brush: 0.8 }),
  enamel_blue: style([18, 46, 112], [248, 248, 244], [248, 248, 244], [248, 248, 244], { bleach: 0.05, streaks: 0.2, rust: 0.25 }),
  stone_carved: style([186, 168, 138], [60, 30, 22], [60, 30, 22], null, { streaks: 0.6, brush: 0.3 }),
  street_blue: style([20, 58, 120], [250, 250, 248], [250, 250, 248], [250, 250, 248], { bleach: 0.15, streaks: 0.3, rust: 0.2 }),
  notice_white: style([240, 240, 234], [24, 28, 44], [24, 28, 44], [150, 24, 26], { bleach: 0.05, streaks: 0.3, rust: 0.3 }),
  barricade: style([236, 180, 24], [26, 24, 22], [26, 24, 22], [26, 24, 22], { bleach: 0.1, streaks: 0.4, rust: 0.4 }),
});

export const SHOP_STYLES = Object.freeze([['tin_yellow', 4], ['tin_blue', 3], ['flex_white', 4], ['flex_red', 3], ['wall_painted', 2]]);
