const MONTHS = ["JAN", "FÉV", "MAR", "AVR", "MAI", "JUN", "JUL", "AOÛ", "SEP", "OCT", "NOV", "DÉC"];

export function pad(n: number, width = 2): string {
  return String(Math.max(0, Math.floor(n))).padStart(width, "0");
}
export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function formatSol(n: number): string {
  if (!Number.isFinite(n)) return "000";
  if (n < 0) return `−${pad(Math.abs(n))}`;
  if (n > 999) return String(Math.floor(n));
  return pad(n, 3);
}
export function solOn(epoch: string, now = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(epoch);
  if (!match) return 1;
  const start = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - start.getTime()) / 86_400_000) + 1;
}
export function formatClock(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function formatDateStamp(d: Date): string {
  return `${pad(d.getDate())}·${pad(d.getMonth() + 1)}·${d.getFullYear()}`;
}
export function formatDayLabel(d: Date): string {
  return `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function zoneLabel(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "−";
  const abs = Math.abs(off);
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
export function formatTimecode(ms: number): string {
  const totalFrames = Math.floor(Math.max(0, ms) / (1000 / 30));
  const ff = totalFrames % 30;
  const totalSeconds = Math.floor(totalFrames / 30);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}
export function formatCoord(value: number | null, positive: string, negative: string): string {
  if (value == null || !Number.isFinite(value)) return "——.—————";
  return `${Math.abs(value).toFixed(5)}° ${value >= 0 ? positive : negative}`;
}
export function formatAlt(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${Math.round(value)} m`;
}
export function formatAccuracy(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `± ${Math.round(value)} m`;
}
export function formatHeading(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${pad(Math.round(value) % 360, 3)}°`;
}
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 o";
  if (n < 1024) return `${Math.round(n)} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
}
export function fileStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
