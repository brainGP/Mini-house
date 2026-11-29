export const POWERS = ['MIN', 'LOW', 'HIGH', 'MAX'];
export const RATES = ['250KBPS', '1MBPS', '2MBPS'];
export function validConfig(c) {
  return c && Number.isInteger(c.channel) && c.channel >= 0 && c.channel <= 125 && POWERS.includes(c.power) && RATES.includes(c.dataRate);
}
export function validRecord(r) {
  return r && Number.isFinite(r.averageMv) && r.averageMv >= 0 && r.averageMv <= 3300 && typeof r.id === 'string' && Number.isFinite(Date.parse(r.at)) && (r.source === 'manual' || r.source === 'device') && (!r.config || validConfig(r.config));
}
export function compareMeasurements(before, after, slope = -22) {
  if (!before || !after) return null;
  return { voltageMv: after.averageMv - before.averageMv, relativeDb: (after.averageMv - before.averageMv) / slope, voltagePercent: before.averageMv === 0 ? null : (after.averageMv - before.averageMv) / before.averageMv * 100 };
}
export function chartRows(rows, baseline, slope = -22) {
  return rows.filter(validRecord).slice(-120).map((r, index) => ({ ...r, index: index + 1, time: new Date(r.at).toLocaleTimeString('mn-MN'), relativeDb: baseline == null ? null : (r.averageMv - baseline) / slope }));
}
