// Eight wavelengths in, linear sRGB out. Three wavelengths make a low sun far too red; eight are within about 1 % of a fine spectrum.
//
// Solar irradiance (ASTM G173 extraterrestrial, W/m2/nm) and ozone cross sections (m2) every 10 nm from 380 to 730 nm, as used by
// E. Bruneton, "Precomputed atmospheric scattering" (2017 implementation). Colour matching: the multi-lobe fit of Wyman, Sloan and
// Shirley, "Simple analytic approximations to the CIE XYZ color matching functions", JCGT 2(2), 2013.
const FIRST = 380;
const STEP = 10;
const SOLAR = [
  1.01249, 1.14716, 1.72765, 1.73054, 1.6887, 1.61253, 1.91198, 2.03474, 2.02042, 2.02212, 1.93377, 1.95809, 1.91686, 1.8298, 1.8685, 1.8931, 1.85149, 1.8504, 1.8341, 1.8345, 1.8147, 1.78158, 1.7533, 1.6965, 1.68194,
  1.64654, 1.6048, 1.52143, 1.55622, 1.5113, 1.474, 1.4482, 1.41018, 1.36775, 1.34188, 1.31429,
];
const OZONE = [
  2.818e-28, 6.636e-28, 1.527e-27, 2.763e-27, 5.52e-27, 8.451e-27, 1.582e-26, 2.316e-26, 3.669e-26, 4.924e-26, 7.752e-26, 9.016e-26, 1.48e-25, 1.602e-25, 2.139e-25, 2.755e-25, 3.091e-25, 3.5e-25, 4.266e-25, 4.672e-25,
  4.398e-25, 4.701e-25, 5.019e-25, 4.305e-25, 3.74e-25, 3.215e-25, 2.662e-25, 2.238e-25, 1.852e-25, 1.473e-25, 1.209e-25, 9.423e-26, 7.455e-26, 6.566e-26, 5.105e-26, 4.15e-26,
];

export const NODES = Object.freeze([400, 440, 475, 510, 545, 580, 615, 660]); // nm
export const K = NODES.length;

const lobe = (x, mu, s1, s2) => Math.exp(-0.5 * ((x - mu) / (x < mu ? s1 : s2)) ** 2);
const cie = (l) => [
  1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8),
];
const XYZ_TO_RGB = [
  [3.2406, -1.5372, -0.4986],
  [-0.9689, 1.8758, 0.0415],
  [0.0557, -0.204, 1.057],
];

const table = (values, l) => {
  const x = Math.min(values.length - 1.000001, Math.max(0, (l - FIRST) / STEP));
  const i = Math.floor(x);
  return values[i] + (values[i + 1] - values[i]) * (x - i);
};
export const solarIrradiance = (l) => table(SOLAR, l);

/** Ozone absorption per metre in the densest layer (300 Dobson units spread over a tent of 15 km half width). */
export const ozoneAbsorption = (l) => table(OZONE, l) * ((300 * 2.687e20) / 15000);
export const rayleighScattering = (l) => 1.24062e-6 * (l / 1000) ** -4;

/** Weight of node k at wavelength l: linear between nodes, constant outside. */
function hat(k, l) {
  const c = NODES[k];
  if (l <= c) return k === 0 ? 1 : Math.max(0, 1 - (c - l) / (c - NODES[k - 1]));
  return k === K - 1 ? 1 : Math.max(0, 1 - (l - c) / (NODES[k + 1] - c));
}

/**
 * TO_RGB[c * K + k]: linear sRGB of sunlight whose spectrum was multiplied by a transmittance given at the nodes. Unattenuated
 * sunlight has luminance 1.
 */
export const TO_RGB = (() => {
  const m = new Float64Array(3 * K);
  let y = 0;
  for (let l = 380; l <= 730; l += 1) {
    const xyz = cie(l);
    const s = solarIrradiance(l);
    y += xyz[1] * s;
    for (let k = 0; k < K; k++) {
      const h = hat(k, l) * s;
      if (h > 0) for (let c = 0; c < 3; c++) m[c * K + k] += (XYZ_TO_RGB[c][0] * xyz[0] + XYZ_TO_RGB[c][1] * xyz[1] + XYZ_TO_RGB[c][2] * xyz[2]) * h;
    }
  }
  return m.map((v) => v / y);
})();

/** Spectrum at the nodes -> linear sRGB. Writes three numbers at out[o]. */
export function spectrumToRgb(s, out, o = 0) {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let k = 0; k < K; k++) {
    r += TO_RGB[k] * s[k];
    g += TO_RGB[K + k] * s[k];
    b += TO_RGB[2 * K + k] * s[k];
  }
  // Very deep reds lie outside sRGB; a slightly negative blue would subtract light later on.
  out[o] = r > 0 ? r : 0;
  out[o + 1] = g > 0 ? g : 0;
  out[o + 2] = b > 0 ? b : 0;
}

/** Reference with 1 nm steps for tests: transmittance(l) -> linear sRGB. */
export function fineRgb(transmittance) {
  const rgb = [0, 0, 0];
  let y = 0;
  for (let l = 380; l <= 730; l += 1) {
    const xyz = cie(l);
    const s = solarIrradiance(l);
    y += xyz[1] * s;
    const t = transmittance(l) * s;
    for (let c = 0; c < 3; c++) rgb[c] += (XYZ_TO_RGB[c][0] * xyz[0] + XYZ_TO_RGB[c][1] * xyz[1] + XYZ_TO_RGB[c][2] * xyz[2]) * t;
  }
  return rgb.map((v) => v / y);
}

/** Correlated colour temperature of a linear sRGB colour (McCamy 1992), for tests and the inspection images. */
export function colourTemperature([r, g, b]) {
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const s = X + Y + Z;
  const n = (X / s - 0.332) / (0.1858 - Y / s);
  return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
}

export const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
