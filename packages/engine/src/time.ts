// Week minutes and solar times. Pure: Intl only, no clock reads, no I/O (AD-2).
export const DAY = 1440;
export const HORIZON = 7 * DAY; // Sunday 00:00 .. next Sunday 00:00, business-local
export const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

export interface Solar { sunsetZenithDeg: number; nightfallDepressionDeg: number }
export interface Place { lat: number; lon: number; tz: string }

/**
 * Local time (minutes after local midnight of that date) when the sun passes `zenithDeg` in the evening.
 * NOAA general solar position equations (https://gml.noaa.gov/grad/solcalc/solareqns.PDF), as in the spike;
 * checked against Hebcal havdalah times for Tel Aviv within 1 minute.
 */
export function sunDownLocalMinutes(dateUtcMidnight: Date, loc: Place, zenithDeg: number): number {
  const rad = Math.PI / 180;
  const start = Date.UTC(dateUtcMidnight.getUTCFullYear(), 0, 1);
  const n = Math.round((dateUtcMidnight.getTime() - start) / 864e5) + 1;
  const g = (2 * Math.PI / 365) * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(zenithDeg * rad) / (Math.cos(loc.lat * rad) * Math.cos(decl)) - Math.tan(loc.lat * rad) * Math.tan(decl)) / rad;
  const utcMin = 720 - 4 * (loc.lon - ha) - eq;
  const off = Intl.DateTimeFormat('en', { timeZone: loc.tz, timeZoneName: 'shortOffset' }).formatToParts(dateUtcMidnight).find((p) => p.type === 'timeZoneName')!.value; // "GMT+2"
  const [hh = '0', mm = '0'] = off.replace('GMT', '').split(':');
  const offMin = Number(hh || 0) * 60 + Math.sign(Number(hh || 0)) * Number(mm || 0);
  return Math.round(utcMin + offMin);
}
export const sunsetLocalMinutes = (d: Date, loc: Place, solar: Solar) => sunDownLocalMinutes(d, loc, solar.sunsetZenithDeg);
export const nightfallLocalMinutes = (d: Date, loc: Place, solar: Solar) => sunDownLocalMinutes(d, loc, 90 + solar.nightfallDepressionDeg);
