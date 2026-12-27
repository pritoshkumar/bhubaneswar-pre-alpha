// Movement rules shared by every file of this module. Values marked "contract" come from docs/CONTRACT.md section 7.
export const DT = 1 / 60; // contract: fixed step, seconds
export const WALK_SPEED = 1.4; // contract, m/s
export const RUN_SPEED = 3.6; // contract, m/s
export const EYE_HEIGHT = 1.6; // modelled: reviewer's proposed eye height

/** Contract: outside a precinct the stride may shorten only within this distance of the crossing point. */
export const THRESHOLD = 0.45;
/** Deceleration that turns running into walking exactly over THRESHOLD, so the speed limit is continuous at the line. */
export const THRESHOLD_DECEL = (RUN_SPEED ** 2 - WALK_SPEED ** 2) / (2 * THRESHOLD);
/** The precinct owns its boundary line. One micrometre absorbs rounding on slanted walls; it is not a buffer zone. */
export const LINE_EPS = 1e-6;

export const HELD_UP = 4; // seconds a hired driver stands without getting on before the passenger is told
export const BOARD_REACH = 1.2; // metres from the walker's centre to the vehicle body
export const STOPPED = 0.05; // m/s below which nobody gets on or off a moving vehicle by mistake
export const GRAVITY = 9.81;

export const SAVE_SCHEMA = 1;

/** Player-facing texts. The walking rule is a courtesy of this project (F-LAW-003); it must never be worded as law. */
export const HINTS = Object.freeze({
  walk_only: 'Temple precinct. Please walk here, as a courtesy.',
  precinct: 'Vehicles stay outside. Please walk.',
  zone: 'This vehicle is not used on this stretch.',
  road_closed: 'This street is closed to this vehicle. You can walk here.',
  not_a_road: 'No riding here. Stay on the street.',
  end_of_model: 'End of the modelled area.',
  closed_lane: 'Private lane, closed.',
  water: 'The water is too deep.',
  ledge: 'Too high to step here.',
  collision: 'The way is blocked.',
  board: 'Get on',
  board_precinct: 'You can get on again outside the precinct.',
  board_blocked: 'You cannot reach the vehicle from here.',
  leave_no_space: 'No free place to get off here. Move a little further.',
  choose_destination: 'Choose a destination on the map.',
  no_route: 'The driver knows no road to that place.',
  route_blocked: 'The driver cannot get further. You can get off here.',
  arrived: 'You have arrived. You can get off.',
  arrived_short: 'The driver stops here. Your destination is a few steps ahead.',
  waiting: 'The driver is waiting.',
  held_up: 'The driver is waiting for the way to clear.',
  shunting: 'The driver needs a second go at this turn.',
});
