// The 57 navigation stars and Polaris: [right ascension, declination (degrees), apparent magnitude, warmth of the colour -1..1].
// Source: Wikipedia, "List of stars for navigation" (after the Nautical Almanac), CC BY-SA 4.0, read on 24 December 2026; positions are
// rounded to whole degrees there. The warmth is a rough guess from the spectral class.
export const BRIGHT_STARS = Object.freeze([
  [2, 29, 2.06, 0], // Alpheratz
  [6, -42, 2.37, 0.6], // Ankaa
  [10, 56, 2.25, 0.6], // Schedar
  [11, -18, 2.04, 0.6], // Diphda
  [24, -57, 0.5, -0.5], // Achernar
  [32, 23, 2, 0.6], // Hamal
  [44, -40, 3.2, 0], // Acamar
  [45, 4, 2.5, 1], // Menkar
  [51, 50, 1.82, 0], // Mirfak
  [69, 16, 0.85, 1], // Aldebaran
  [78, -8, 0.12, -0.4], // Rigel
  [79, 46, 0.71, 0.4], // Capella
  [81, 6, 1.64, -0.6], // Bellatrix
  [81, 29, 1.68, 0], // Elnath
  [84, -1, 1.7, -0.6], // Alnilam
  [89, 7, 0.58, 1.2], // Betelgeuse
  [96, -53, -0.72, 0], // Canopus
  [101, -17, -1.47, -0.3], // Sirius
  [104, -29, 1.51, -0.6], // Adhara
  [115, 5, 0.34, 0], // Procyon
  [116, 28, 1.15, 0.6], // Pollux
  [126, -59, 2.4, 0.7], // Avior
  [137, -43, 2.23, 1], // Suhail
  [138, -70, 1.7, 0], // Miaplacidus
  [142, -9, 2, 0.9], // Alphard
  [152, 12, 1.35, 0], // Regulus
  [166, 62, 1.87, 0.6], // Dubhe
  [177, 15, 2.14, 0], // Denebola
  [184, -17, 2.8, 0], // Gienah
  [186, -63, 1.4, 0], // Acrux
  [188, -57, 1.63, 1.1], // Gacrux
  [193, 56, 1.76, 0], // Alioth
  [201, -11, 1.04, -0.6], // Spica
  [207, 49, 1.85, 0], // Alkaid
  [211, -60, 0.6, 0], // Hadar
  [211, -36, 2.06, 0.6], // Menkent
  [214, 19, -0.04, 0.8], // Arcturus
  [220, -61, -0.01, 0], // Rigil Kentaurus
  [222, -16, 3.28, 0], // Zubenelgenubi
  [223, 74, 2.08, 0.9], // Kochab
  [233, 27, 2.24, 0], // Alphecca
  [247, -26, 1.09, 1.2], // Antares
  [252, -69, 1.92, 0.9], // Atria
  [257, -16, 2.43, 0], // Sabik
  [263, -37, 1.62, 0], // Shaula
  [264, 13, 2.1, 0], // Rasalhague
  [269, 51, 2.23, 1], // Eltanin
  [276, -34, 1.8, 0], // Kaus Australis
  [279, 39, 0.03, -0.3], // Vega
  [284, -26, 2.06, 0], // Nunki
  [297, 9, 0.77, 0], // Altair
  [306, -57, 1.91, 0], // Peacock
  [310, 45, 1.25, 0], // Deneb
  [326, 10, 2.4, 0.9], // Enif
  [332, -47, 1.74, 0], // Al Na'ir
  [344, -30, 1.16, 0], // Fomalhaut
  [346, 15, 2.49, 0], // Markab
  [41, 89, 2.01, 0], // Polaris
]);
