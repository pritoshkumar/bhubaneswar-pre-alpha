// Numbers as people read them.

const FEET = 3.28084;
const MILE = 1609.344;

const stepRound = (v, step) => Math.round(v / step) * step;

/** Distance for signs and lists: coarse on purpose, so it does not flicker while walking. */
export function distance(metres, units = 'metric') {
  const m = Math.max(0, metres);
  if (units === 'imperial') {
    const ft = m * FEET;
    if (ft < 950) return `${ft < 60 ? stepRound(ft, 10) : stepRound(ft, 50)} ft`;
    return `${(m / MILE).toFixed(1)} mi`;
  }
  if (m < 30) return `${stepRound(m, 5)} m`;
  if (m < 195) return `${stepRound(m, 10)} m`;
  if (m < 975) return `${stepRound(m, 50)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function speed(mps, units = 'metric') {
  const v = Math.abs(mps);
  return units === 'imperial' ? `${Math.round((v * 3600) / MILE)} mph` : `${Math.round(v * 3.6)} km/h`;
}

/** 7.5 -> "07:30". */
export function clock(hour) {
  const min = ((Math.round(hour * 60) % 1440) + 1440) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

export function minutes(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12-23T21:21:27Z" or "2026-12-23" -> "23 December 2026"; anything else is returned as it came. */
export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(iso);
}

/** Local date and time of a save, "24 Dec 2026, 07:30". */
export function stamp(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}, ${clock(d.getHours() + d.getMinutes() / 60)}`;
}

export const count = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** Compass heading in degrees for a contract yaw (yaw 0 looks north and grows counter-clockwise). */
export const headingOf = (yaw) => (((-yaw * 180) / Math.PI) % 360 + 360) % 360;

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const cardinal = (deg) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
