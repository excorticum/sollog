import {
  formatAccuracy, formatAlt, formatClock, formatCoord, formatDateStamp,
  formatHeading, formatSol, formatTimecode, pad, zoneLabel,
} from "@/lib/logbook/format";

const INK = "#d7e7c8";
const AMBER = "#f0a202";
const PHOS = "#b7f27a";
const DIM = "#7d9174";
const REC = "#ff3b30";
const BG = "#050806";

export type HudSnapshot = {
  now: number; sweep: number; recording: boolean; startedAt: number | null;
  sol: number; logIndex: number; mission: string; callsign: string;
  lat: number | null; lon: number | null; alt: number | null; accuracy: number | null; heading: number | null;
  geoStatus: "idle" | "wait" | "fix" | "denied" | "unsupported";
  cameraLive: boolean; mirror: boolean; facing: "user" | "environment";
  reducedMotion: boolean; safeTop: number; safeBottom: number;
};

let scanPattern: CanvasPattern | null = null;
function pattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (scanPattern) return scanPattern;
  const tile = document.createElement("canvas");
  tile.width = 4; tile.height = 4;
  const g = tile.getContext("2d");
  if (!g) return null;
  g.fillStyle = "rgba(0,0,0,0.28)";
  g.fillRect(0, 0, 4, 1);
  scanPattern = ctx.createPattern(tile, "repeat");
  return scanPattern;
}
function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}
type Pen = { ctx: CanvasRenderingContext2D; x: number; y: number; maxW: number };
function line(pen: Pen, text: string, color: string, size: number, gap: number): void {
  const { ctx } = pen;
  ctx.font = `${size}px "Share Tech Mono", ui-monospace, monospace`;
  const shown = fit(ctx, text, pen.maxW);
  ctx.fillStyle = "rgba(0,0,0,0.82)";
  ctx.fillText(shown, pen.x + 1, pen.y + 1);
  ctx.fillStyle = color;
  ctx.fillText(shown, pen.x, pen.y);
  pen.y += size + gap;
}
function displayLine(pen: Pen, text: string, color: string, size: number, gap: number): void {
  const { ctx } = pen;
  ctx.font = `700 ${size}px Rajdhani, "Share Tech Mono", sans-serif`;
  const shown = fit(ctx, text, pen.maxW);
  ctx.fillStyle = "rgba(0,0,0,0.82)";
  ctx.fillText(shown, pen.x + 1, pen.y + 1);
  ctx.fillStyle = color;
  ctx.fillText(shown, pen.x, pen.y);
  pen.y += size + gap;
}
function rule(pen: Pen, u: number): void {
  pen.ctx.strokeStyle = "rgba(183,242,122,0.38)";
  pen.ctx.lineWidth = Math.max(1, u);
  pen.ctx.beginPath();
  pen.ctx.moveTo(pen.x, pen.y + 2);
  pen.ctx.lineTo(pen.x + pen.maxW * 0.78, pen.y + 2);
  pen.ctx.stroke();
  pen.y += 10 * u + 6;
}
function cover(vw: number, vh: number, cw: number, ch: number) {
  const scale = Math.max(cw / vw, ch / vh);
  const dw = vw * scale, dh = vh * scale;
  return { dx: (cw - dw) / 2, dy: (ch - dh) / 2, dw, dh };
}
function geoWord(status: HudSnapshot["geoStatus"]): string {
  if (status === "fix") return "FIX GPS";
  if (status === "wait") return "ACQUISITION";
  if (status === "denied") return "GPS REFUSÉ";
  if (status === "unsupported") return "GPS ABSENT";
  return "GPS EN ATTENTE";
}

export function paint(ctx: CanvasRenderingContext2D, w: number, h: number, video: HTMLVideoElement | null, hud: HudSnapshot): void {
  if (w < 2 || h < 2) return;
  const available = h - hud.safeTop - hud.safeBottom;
  const u = Math.max(0.55, Math.min(h / 844, w / 390, available / 470));
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  const letterSpacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  letterSpacing.letterSpacing = "0px";
  const live = Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && hud.cameraLive);
  if (live && video) {
    const rect = cover(video.videoWidth, video.videoHeight, w, h);
    ctx.save();
    if (hud.mirror) {
      ctx.translate(rect.dx + rect.dw, rect.dy);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, rect.dw, rect.dh);
    } else ctx.drawImage(video, rect.dx, rect.dy, rect.dw, rect.dh);
    ctx.restore();
  } else {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(183,242,122,0.07)";
    ctx.lineWidth = 1;
    const gap = Math.max(22, Math.round(h / 28));
    for (let x = 0; x <= w; x += gap) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += gap) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke(); }
  }
  const vignette = ctx.createRadialGradient(w * 0.58, h * 0.42, w * 0.15, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  const shade = ctx.createLinearGradient(0, 0, w * 0.48, 0);
  shade.addColorStop(0, "rgba(5,8,6,0.72)");
  shade.addColorStop(1, "rgba(5,8,6,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w * 0.48, h);
  const scan = pattern(ctx);
  if (scan) { ctx.fillStyle = scan; ctx.fillRect(0, 0, w, h); }
  const arm = 28 * u, inset = 12 * u;
  ctx.strokeStyle = hud.recording ? AMBER : "rgba(183,242,122,0.8)";
  ctx.lineWidth = Math.max(1.5, 2 * u);
  const corners: Array<[number, number, number, number]> = [[inset, inset, 1, 1], [w - inset, inset, -1, 1], [inset, h - inset, 1, -1], [w - inset, h - inset, -1, -1]];
  for (const [x, y, sx, sy] of corners) { ctx.beginPath(); ctx.moveTo(x, y + sy * arm); ctx.lineTo(x, y); ctx.lineTo(x + sx * arm, y); ctx.stroke(); }
  if (hud.recording) {
    ctx.strokeStyle = "rgba(255,59,48,0.9)";
    ctx.lineWidth = Math.max(2, 3 * u);
    ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, w - ctx.lineWidth * 2, h - ctx.lineWidth * 2);
  }
  const elapsed = hud.recording && hud.startedAt != null ? Math.max(0, hud.now - hud.startedAt) : 0;
  const nowDate = new Date(hud.now);
  const pen: Pen = { ctx, x: 18 * u, y: hud.safeTop + 18 * u, maxW: Math.min(w * 0.46, 250 * u) };
  letterSpacing.letterSpacing = `${Math.round(1.6 * u)}px`;
  line(pen, hud.mission || "SOLLOG", AMBER, Math.round(13 * u), 2 * u);
  letterSpacing.letterSpacing = "0px";
  line(pen, hud.callsign || "OP-01", DIM, Math.round(13 * u), 8 * u);
  line(pen, "SOL", DIM, Math.round(11 * u), 1 * u);
  displayLine(pen, formatSol(hud.sol), PHOS, Math.round(54 * u), 6 * u);
  line(pen, formatDateStamp(nowDate), INK, Math.round(15 * u), 2 * u);
  line(pen, formatClock(nowDate), INK, Math.round(20 * u), 1 * u);
  line(pen, zoneLabel(nowDate), DIM, Math.round(12 * u), 4 * u);
  rule(pen, u);
  line(pen, hud.recording ? "GRAVURE" : "PRÊT", hud.recording ? REC : DIM, Math.round(11 * u), 1 * u);
  line(pen, `INDEX  ${pad(hud.logIndex, 3)}`, INK, Math.round(16 * u), 3 * u);
  line(pen, `T+ ${formatTimecode(elapsed)}`, AMBER, Math.round(18 * u), 4 * u);
  rule(pen, u);
  line(pen, formatCoord(hud.lat, "N", "S"), PHOS, Math.round(14 * u), 3 * u);
  line(pen, formatCoord(hud.lon, "E", "O"), PHOS, Math.round(14 * u), 3 * u);
  line(pen, `ALT  ${formatAlt(hud.alt)}`, INK, Math.round(14 * u), 2 * u);
  line(pen, formatAccuracy(hud.accuracy), DIM, Math.round(13 * u), 2 * u);
  line(pen, `CAP  ${formatHeading(hud.heading)}`, DIM, Math.round(13 * u), 3 * u);
  line(pen, geoWord(hud.geoStatus), hud.geoStatus === "fix" ? PHOS : AMBER, Math.round(12 * u), 0);
  const blink = hud.recording && !hud.reducedMotion ? Math.floor(hud.now / 520) % 2 === 0 : true;
  const rx = w - 18 * u, ry = hud.safeTop + 16 * u;
  ctx.textAlign = "right";
  ctx.font = `${Math.round(16 * u)}px "Share Tech Mono", ui-monospace, monospace`;
  const recLabel = hud.recording ? "REC" : "STBY";
  const labelW = ctx.measureText(recLabel).width;
  ctx.beginPath();
  ctx.arc(rx - labelW - 12 * u, ry + 8 * u, 5 * u, 0, Math.PI * 2);
  ctx.fillStyle = hud.recording ? (blink ? REC : "rgba(255,59,48,0.25)") : DIM;
  ctx.fill();
  ctx.fillStyle = hud.recording ? REC : INK;
  ctx.fillText(recLabel, rx, ry);
  ctx.font = `${Math.round(12 * u)}px "Share Tech Mono", ui-monospace, monospace`;
  ctx.fillStyle = DIM;
  ctx.fillText(hud.facing === "user" ? "FACE" : "TERRAIN", rx, ry + 22 * u);
  ctx.textAlign = "left";
}
