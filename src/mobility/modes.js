// The mode machine, without physics: phase + event -> phase. Anything not in the table leaves the phase unchanged,
// so a stray key press can never put the player into a mode that skips getting on or getting off.
//
//   foot --board--> boarding --seated--> riding --leave--> stopping --stopped--> alighting --standing--> foot
//                                           ^-----------------refused-------------'
export const PHASES = Object.freeze(['foot', 'boarding', 'riding', 'stopping', 'alighting']);

const TABLE = {
  foot: { board: 'boarding' },
  boarding: { seated: 'riding' },
  riding: { leave: 'stopping' },
  stopping: { stopped: 'alighting', refused: 'riding' },
  alighting: { standing: 'foot' },
};

export const nextPhase = (phase, event) => TABLE[phase]?.[event] ?? phase;

/** Contract mode for a phase: a person still walking up to the vehicle is on foot, one still climbing off is not. */
export const modeOf = (phase, role) => (phase === 'foot' || phase === 'boarding' ? 'foot' : role);
