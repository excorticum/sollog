import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ChevronLeft, Download, Library, Settings2, SwitchCamera, Trash2 } from "lucide-react";
import { deleteEntry, getBlob, listEntries, loadSettings, putEntry, saveSettings, updateTitle, type LogMeta, type Settings } from "@/lib/logbook/db";
import { fileStamp, formatBytes, formatClock, formatCoord, formatDayLabel, formatSol, formatTimecode, pad, solOn, toISODate } from "@/lib/logbook/format";
import { paint, type HudSnapshot } from "@/components/logbook/paint";

type Phase = "idle" | "starting" | "live" | "error";
type Facing = "user" | "environment";
type View = "feed" | "archive" | "player";
type GeoState = { status: HudSnapshot["geoStatus"]; lat: number | null; lon: number | null; alt: number | null; accuracy: number | null; heading: number | null };
type PlayerState = { meta: LogMeta; url: string };
type AndroidSaver = { begin: (name: string, mime: string) => void; chunk: (data: string) => void; end: () => void };

const EMPTY_GEO: GeoState = { status: "idle", lat: null, lon: null, alt: null, accuracy: null, heading: null };

function backingSize(cssW: number, cssH: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = Math.round(Math.max(cssW, 2) * dpr);
  let h = Math.round(Math.max(cssH, 2) * dpr);
  const longest = Math.max(w, h);
  if (longest > 1280) { const s = 1280 / longest; w = Math.round(w * s); h = Math.round(h * s); }
  if (w % 2) w -= 1;
  if (h % 2) h -= 1;
  return { w: Math.max(2, w), h: Math.max(2, h) };
}
function resizeCanvas(canvas: HTMLCanvasElement, cssW: number, cssH: number) {
  const { w, h } = backingSize(cssW, cssH);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}
function cameraMessage(error: unknown) {
  if (!navigator.mediaDevices?.getUserMedia) return "Caméra indisponible. Autorisez la caméra dans les réglages du téléphone.";
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return "Accès refusé. Autorisez la caméra et le micro, puis réessayez.";
  if (name === "NotFoundError") return "Aucune caméra détectée sur cet appareil.";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "La caméra n'a pas démarré. Fermez SOLLOG depuis les applications récentes, rouvrez-le, puis réessayez.";
  return "Impossible d'ouvrir la caméra.";
}
function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
async function openStream(facing: Facing) {
  const attempts: MediaStreamConstraints[] = [
    { audio: true, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } },
    { audio: true, video: { facingMode: facing } },
    { audio: false, video: { facingMode: facing } },
    { audio: true, video: true },
    { audio: false, video: true },
  ];
  let last: unknown = new Error("camera");
  for (let i = 0; i < attempts.length; i += 1) {
    if (i > 0) await wait(700);
    try {
      const stream = await navigator.mediaDevices.getUserMedia(attempts[i]);
      if (!stream.getVideoTracks().length) {
        stopStream(stream);
        last = new DOMException("Pas de piste vidéo", "NotFoundError");
        continue;
      }
      return stream;
    } catch (error) {
      last = error;
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") throw error;
    }
  }
  throw last;
}
function createRecorder(stream: MediaStream, mime: string) {
  if (!mime) return new MediaRecorder(stream);
  try { return new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_200_000, audioBitsPerSecond: 96_000 }); }
  catch { return new MediaRecorder(stream, { mimeType: mime }); }
}
function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
async function saveViaAndroid(saver: AndroidSaver, blob: Blob, name: string) {
  saver.begin(name, blob.type || "video/webm");
  const reader = blob.stream().getReader();
  let pending = new Uint8Array(0);
  const piece = 24 * 1024;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value?.length) continue;
    const merged = new Uint8Array(pending.length + value.length);
    merged.set(pending);
    merged.set(value, pending.length);
    let offset = 0;
    while (merged.length - offset >= piece) {
      saver.chunk(bytesToBase64(merged.subarray(offset, offset + piece)));
      offset += piece;
    }
    pending = merged.subarray(offset);
  }
  if (pending.length) saver.chunk(bytesToBase64(pending));
  saver.end();
}
function downloadBlob(blob: Blob, name: string) {
  const saver = (window as Window & { SOLLOGAndroid?: AndroidSaver }).SOLLOGAndroid;
  if (saver) { void saveViaAndroid(saver, blob, name); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function blankSnap(): HudSnapshot {
  return { now: 0, sweep: 0, recording: false, startedAt: null, sol: 1, logIndex: 1, mission: "SOLLOG", callsign: "OP-01", lat: null, lon: null, alt: null, accuracy: null, heading: null, geoStatus: "idle", cameraLive: false, mirror: true, facing: "user", reducedMotion: false, safeTop: 0, safeBottom: 0 };
}

export function Logbook() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [entries, setEntries] = useState<LogMeta[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [cameraError, setCameraError] = useState("");
  const [facing, setFacing] = useState<Facing>("user");
  const [recording, setRecording] = useState(false);
  const [geo, setGeo] = useState<GeoState>(EMPTY_GEO);
  const [view, setView] = useState<View>("feed");
  const [player, setPlayer] = useState<PlayerState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef("");
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const recordingRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const viewRef = useRef<View>("feed");
  const playerUrlRef = useRef<string | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const snapRef = useRef<HudSnapshot>(blankSnap());
  const activeSettings = settings ?? { callsign: "OP-01", mission: "SOLLOG", epoch: toISODate(new Date()), nextLog: 1 };
  const sol = solOn(activeSettings.epoch);
  const todayKey = toISODate(new Date());
  const recordedToday = entries.filter((entry) => toISODate(new Date(entry.createdAt)) === todayKey).length;
  snapRef.current = { now: Date.now(), sweep: 0, recording, startedAt: startedAtRef.current, sol, logIndex: activeSettings.nextLog, mission: activeSettings.mission, callsign: activeSettings.callsign, lat: geo.lat, lon: geo.lon, alt: geo.alt, accuracy: geo.accuracy, heading: geo.heading, geoStatus: geo.status, cameraLive: phase === "live", mirror: facing === "user", facing, reducedMotion: false, safeTop: 0, safeBottom: 0 };
  viewRef.current = view;
  recordingRef.current = recording;

  useEffect(() => {
    let cancel = false;
    setSettings(loadSettings());
    listEntries().then((rows) => { if (!cancel) setEntries(rows); }).catch(() => { if (!cancel) setBanner("Le journal local est illisible."); });
    return () => { cancel = true; };
  }, []);
  useEffect(() => {
    if (!navigator.geolocation) { setGeo((prev) => ({ ...prev, status: "unsupported" })); return; }
    const id = navigator.geolocation.watchPosition(
      (pos) => setGeo({ status: "fix", lat: pos.coords.latitude, lon: pos.coords.longitude, alt: Number.isFinite(pos.coords.altitude ?? NaN) ? pos.coords.altitude : null, accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null, heading: Number.isFinite(pos.coords.heading ?? NaN) ? pos.coords.heading : null }),
      () => setGeo((prev) => ({ ...prev, status: "denied" })),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 12000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    let alive = true;
    let raf = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (t: number) => {
      if (!alive) return;
      if (viewRef.current === "feed") {
        const parent = canvas.parentElement;
        const cssW = parent?.clientWidth ?? 0;
        const cssH = parent?.clientHeight ?? 0;
        if (cssW > 2 && cssH > 2 && (!recordingRef.current || canvas.width < 2)) resizeCanvas(canvas, cssW, cssH);
        const scale = cssH > 0 ? canvas.height / cssH : 1;
        paint(ctx, canvas.width, canvas.height, videoRef.current, { ...snapRef.current, now: Date.now(), sweep: t, startedAt: startedAtRef.current, recording: recordingRef.current, reducedMotion: reduced, safeTop: (safeRef.current?.offsetHeight ?? 0) * scale, safeBottom: 148 * scale });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); streamRef.current?.getTracks().forEach((track) => track.stop()); void wakeRef.current?.release(); if (playerUrlRef.current) URL.revokeObjectURL(playerUrlRef.current); };
  }, []);
  useEffect(() => { if (!banner) return; const id = window.setTimeout(() => setBanner(null), 3800); return () => window.clearTimeout(id); }, [banner]);

  function releaseCamera() { streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; if (videoRef.current) videoRef.current.srcObject = null; setPhase("idle"); }
  async function attach(stream: MediaStream) { const video = videoRef.current; if (!video) return; video.srcObject = stream; video.muted = true; await video.play(); }
  async function arm(nextFacing = facing) {
    setCameraError(""); setPhase("starting");
    const previous = streamRef.current;
    streamRef.current = null;
    stopStream(previous);
    if (videoRef.current) videoRef.current.srcObject = null;
    if (previous) await wait(500);
    try {
      const stream = await openStream(nextFacing);
      streamRef.current = stream;
      await attach(stream);
      setFacing(nextFacing);
      setPhase("live");
    } catch (error) {
      setPhase("error");
      setCameraError(cameraMessage(error));
    }
  }
  async function flip() {
    if (recording || phase !== "live") return;
    const next: Facing = facing === "user" ? "environment" : "user";
    const previous = streamRef.current;
    streamRef.current = null;
    stopStream(previous);
    if (videoRef.current) videoRef.current.srcObject = null;
    await wait(500);
    try {
      const stream = await openStream(next);
      streamRef.current = stream;
      await attach(stream);
      setFacing(next);
    } catch {
      if (previous) {
        try {
          const again = await openStream(facing);
          streamRef.current = again;
          await attach(again);
        } catch { /* le canal précédent est perdu */ }
      }
      setBanner("Basculement caméra impossible.");
    }
  }
  async function startRecording() {
    const canvas = canvasRef.current; const camera = streamRef.current;
    if (!canvas || !camera || phase !== "live" || recording || busy) return;
    if (typeof MediaRecorder === "undefined") { setBanner("Cet appareil ne sait pas enregistrer la vidéo."); return; }
    const parent = canvas.parentElement;
    if (parent && canvas.width < 2) resizeCanvas(canvas, parent.clientWidth, parent.clientHeight);
    const mime = pickMime(); mimeRef.current = mime || "video/webm";
    const captured = canvas.captureStream(30); canvasStreamRef.current = captured;
    const audio = camera.getAudioTracks()[0]; if (audio) captured.addTrack(audio);
    const recorder = createRecorder(captured, mime); chunksRef.current = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
    recorderRef.current = recorder;
    try { recorder.start(250); } catch { captured.getVideoTracks().forEach((track) => track.stop()); setBanner("Impossible de démarrer la gravure."); return; }
    startedAtRef.current = Date.now(); recordingRef.current = true; setRecording(true);
    try { const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }; wakeRef.current = (await nav.wakeLock?.request("screen")) ?? null; }
    catch { wakeRef.current = null; }
  }
  async function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") { recordingRef.current = false; startedAtRef.current = null; setRecording(false); return; }
    setBusy(true);
    const started = startedAtRef.current ?? Date.now();
    const indexAtTake = activeSettings.nextLog;
    try {
      const blob = await new Promise<Blob>((resolve, reject) => { recorder.onerror = () => reject(new Error("stop")); recorder.onstop = () => resolve(new Blob(chunksRef.current, { type: mimeRef.current || "video/webm" })); recorder.stop(); });
      canvasStreamRef.current?.getVideoTracks().forEach((track) => track.stop());
      const durationMs = Date.now() - started;
      if (blob.size < 800 || durationMs < 400) { setBanner("Séquence trop courte — non archivée."); return; }
      const meta: LogMeta = { id: `log-${started}-${Math.random().toString(36).slice(2, 8)}`, createdAt: started, durationMs, sol, logIndex: indexAtTake, lat: geo.lat, lon: geo.lon, alt: geo.alt, accuracy: geo.accuracy, heading: geo.heading, callsign: activeSettings.callsign, mission: activeSettings.mission, mime: blob.type || "video/webm", bytes: blob.size, title: `LOG ${pad(indexAtTake, 3)}` };
      await putEntry(meta, blob);
      const next = { ...activeSettings, nextLog: indexAtTake + 1 };
      saveSettings(next); setSettings(next); setEntries((prev) => [meta, ...prev]);
      setBanner(`LOG ${pad(indexAtTake, 3)} gravé sur cet appareil.`);
    } catch {
      const blob = new Blob(chunksRef.current, { type: mimeRef.current || "video/webm" });
      if (blob.size > 800) { downloadBlob(blob, `sollog-secours-${fileStamp(started)}.webm`); setBanner("Archive locale impossible. La séquence a été téléchargée."); }
      else setBanner("La séquence n'a pas pu être archivée.");
    } finally {
      chunksRef.current = []; recorderRef.current = null; recordingRef.current = false; startedAtRef.current = null; setRecording(false); setBusy(false);
      void wakeRef.current?.release(); wakeRef.current = null;
    }
  }
  async function openEntry(meta: LogMeta) {
    const blob = await getBlob(meta.id);
    if (!blob) { setBanner("Séquence introuvable."); return; }
    if (playerUrlRef.current) URL.revokeObjectURL(playerUrlRef.current);
    const url = URL.createObjectURL(blob); playerUrlRef.current = url;
    setTitleDraft(meta.title); setConfirmDelete(false); setPlayer({ meta, url }); setView("player");
  }
  async function commitTitle() {
    if (!player) return;
    const title = titleDraft.trim().slice(0, 48) || player.meta.title;
    await updateTitle(player.meta.id, title);
    const next = { ...player.meta, title };
    setPlayer({ ...player, meta: next });
    setEntries((rows) => rows.map((row) => (row.id === next.id ? next : row)));
  }
  async function removeCurrent() {
    if (!player) return;
    await deleteEntry(player.meta.id);
    setEntries((rows) => rows.filter((row) => row.id !== player.meta.id));
    if (playerUrlRef.current) URL.revokeObjectURL(playerUrlRef.current);
    playerUrlRef.current = null; setPlayer(null); setView("archive"); setBanner("Séquence effacée.");
  }
  async function downloadCurrent() {
    if (!player) return;
    const blob = await getBlob(player.meta.id);
    if (!blob) return;
    const ext = player.meta.mime.includes("mp4") ? "mp4" : "webm";
    downloadBlob(blob, `sollog-${pad(player.meta.logIndex, 3)}-${fileStamp(player.meta.createdAt)}.${ext}`);
  }
  function patchSettings(partial: Partial<Settings>) {
    const next = { ...activeSettings, ...partial };
    if (partial.callsign != null) next.callsign = partial.callsign.slice(0, 12);
    if (partial.mission != null) next.mission = partial.mission.slice(0, 16);
    setSettings(next); saveSettings(next);
  }
  const groups = new Map<string, LogMeta[]>();
  for (const entry of entries) {
    const key = toISODate(new Date(entry.createdAt));
    const list = groups.get(key);
    if (list) list.push(entry); else groups.set(key, [entry]);
  }

  return (
    <div className="app-in fixed inset-0 overflow-hidden bg-bg text-ink">
      <div ref={safeRef} className="safe-probe" />
      <video ref={videoRef} className="source-video" playsInline muted autoPlay />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
      {view === "feed" ? (
        <>
          {phase !== "live" ? (
            <div className="pointer-events-none absolute top-24 right-0 bottom-40 left-1/2 z-10 flex items-center justify-center px-3">
              <div className="pointer-events-auto flex flex-col items-center gap-3 text-center">
                <p className="font-mono text-xs tracking-widest text-amber">{phase === "starting" ? "OUVERTURE" : "CANAL EN VEILLE"}</p>
                <p className="font-mono text-sm text-ink">{recordedToday === 0 ? "Aucune séquence aujourd'hui" : `${recordedToday} séquence${recordedToday > 1 ? "s" : ""} aujourd'hui`}</p>
                {cameraError ? <p className="font-mono text-sm text-amber">{cameraError}</p> : null}
                <button type="button" onClick={() => void arm()} disabled={phase === "starting"} className="border border-amber bg-bg px-4 py-3 font-display text-lg font-semibold tracking-widest text-amber disabled:opacity-50">{phase === "error" ? "RÉESSAYER" : "OUVRIR LE CANAL"}</button>
              </div>
            </div>
          ) : null}
          <div className="absolute inset-x-0 bottom-0 z-20">
            <div className="scrim-bottom h-16" />
            <div className="safe-bottom bg-bg px-3 pt-2">
              <div className="mx-auto grid max-w-lg grid-cols-3 items-end">
                <RailButton label="Journal" disabled={recording || busy} onClick={() => { if (!recording) { releaseCamera(); setView("archive"); } }}><Library className="size-5" /></RailButton>
                <div className="flex flex-col items-center gap-1 justify-self-center">
                  <button type="button" aria-label={recording ? "Arrêter" : "Enregistrer"} disabled={phase !== "live" || busy} onClick={() => void (recording ? stopRecording() : startRecording())} className="grid size-20 place-items-center rounded-full border-2 border-line bg-panel disabled:opacity-40">{recording ? <span className="size-7 bg-rec" /> : <span className="size-14 rounded-full bg-rec" />}</button>
                  <span className="font-mono text-xs tracking-widest text-dim">{recording ? "COUPER" : "GRAVER"}</span>
                </div>
                <div className="flex justify-self-end">
                  <RailButton label={facing === "user" ? "Face" : "Terrain"} disabled={phase !== "live" || recording} onClick={() => void flip()}><SwitchCamera className="size-5" /></RailButton>
                  <RailButton label="Réglages" disabled={recording} onClick={() => setSettingsOpen(true)}><Settings2 className="size-5" /></RailButton>
                </div>
              </div>
            </div>
          </div>
          {settingsOpen ? (
            <div className="absolute inset-0 z-30 flex items-end bg-bg/80" onClick={() => setSettingsOpen(false)}>
              <form className="safe-bottom w-full border-t border-line bg-panel px-5 pt-5" onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); setSettingsOpen(false); }}>
                <div className="mb-4 flex items-baseline justify-between"><h2 className="font-display text-2xl font-bold">Réglages de mission</h2><button type="submit" className="font-mono text-sm text-amber">FERMER</button></div>
                <Field label="Indicatif"><input value={activeSettings.callsign} maxLength={12} onChange={(event) => patchSettings({ callsign: event.target.value.toUpperCase() })} className="w-full border border-line bg-bg px-3 py-3 font-mono text-ink" /></Field>
                <Field label="Nom de mission"><input value={activeSettings.mission} maxLength={16} onChange={(event) => patchSettings({ mission: event.target.value.toUpperCase() })} className="w-full border border-line bg-bg px-3 py-3 font-mono text-ink" /></Field>
                <Field label="Date du SOL 1"><input type="date" value={activeSettings.epoch} onChange={(event) => { if (event.target.value) patchSettings({ epoch: event.target.value }); }} className="w-full border border-line bg-bg px-3 py-3 font-mono text-ink" /></Field>
                <p className="mb-4 font-mono text-sm text-dim">Aujourd'hui : SOL {formatSol(sol)}.</p>
              </form>
            </div>
          ) : null}
        </>
      ) : null}
      {view === "archive" ? (
        <section className="absolute inset-0 z-30 flex flex-col bg-bg">
          <header className="safe-top flex items-center justify-between border-b border-line px-4 pb-3">
            <button type="button" onClick={() => setView("feed")} className="flex items-center gap-1 font-mono text-sm text-amber"><ChevronLeft className="size-4" />CANAL</button>
            <h1 className="font-display text-xl font-bold">JOURNAL</h1>
            <span className="font-mono text-xs text-dim">{formatBytes(entries.reduce((sum, entry) => sum + entry.bytes, 0))}</span>
          </header>
          <div className="flex-1 overflow-y-auto">
            {entries.length === 0 ? <p className="px-6 py-16 text-center font-mono text-sm text-dim">Le journal est vide.</p> : [...groups.entries()].map(([key, items]) => (
              <section key={key}>
                <h2 className="sticky top-0 bg-bg px-4 py-2 font-mono text-xs tracking-widest text-phosphor">SOL {formatSol(items[0].sol)} · {formatDayLabel(new Date(items[0].createdAt))}</h2>
                <ul>{items.map((entry) => (
                  <li key={entry.id} className="border-b border-line">
                    <button type="button" onClick={() => void openEntry(entry)} className="flex w-full items-center gap-4 px-4 py-4 text-left">
                      <span className="w-12 font-display text-3xl font-bold text-amber">{pad(entry.logIndex, 3)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-sm">{entry.title} · {formatClock(new Date(entry.createdAt))} · {formatTimecode(entry.durationMs)}</span>
                        <span className="block truncate font-mono text-xs text-dim">{entry.lat != null ? `${formatCoord(entry.lat, "N", "S")}  ${formatCoord(entry.lon, "E", "O")}` : "Sans fix GPS"}</span>
                      </span>
                    </button>
                  </li>
                ))}</ul>
              </section>
            ))}
          </div>
        </section>
      ) : null}
      {view === "player" && player ? (
        <section className="absolute inset-0 z-30 flex flex-col bg-bg">
          <header className="safe-top flex items-center justify-between border-b border-line px-4 pb-3">
            <button type="button" onClick={() => { if (playerUrlRef.current) URL.revokeObjectURL(playerUrlRef.current); playerUrlRef.current = null; setPlayer(null); setView("archive"); }} className="flex items-center gap-1 font-mono text-sm text-amber"><ChevronLeft className="size-4" />JOURNAL</button>
            <p className="font-mono text-xs text-dim">SOL {formatSol(player.meta.sol)} · {formatBytes(player.meta.bytes)}</p>
          </header>
          <video src={player.url} controls playsInline className="player-frame" />
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <label className="mb-3 block">
              <span className="font-mono text-xs tracking-widest text-dim">INTITULÉ</span>
              <input value={titleDraft} maxLength={48} onChange={(event) => setTitleDraft(event.target.value)} onBlur={() => void commitTitle()} className="mt-1 w-full border border-line bg-panel px-3 py-3 font-mono text-ink" />
            </label>
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" onClick={() => void downloadCurrent()} className="flex items-center gap-2 border border-line px-4 py-3 font-mono text-sm"><Download className="size-4" />TÉLÉCHARGER</button>
              {confirmDelete ? <button type="button" onClick={() => void removeCurrent()} className="border border-rec px-4 py-3 font-mono text-sm text-rec">CONFIRMER</button> : <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-2 border border-line px-4 py-3 font-mono text-sm text-dim"><Trash2 className="size-4" />EFFACER</button>}
            </div>
          </div>
        </section>
      ) : null}
      {banner ? <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-40 px-4" role="status"><p className="border border-line bg-panel px-3 py-2 text-center font-mono text-sm text-amber">{banner}</p></div> : null}
    </div>
  );
}

function RailButton({ label, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" {...props} className="flex h-14 min-w-14 flex-col items-center justify-center gap-0.5 px-2 font-mono text-xs tracking-widest text-dim disabled:opacity-40">{children}{label}</button>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="mb-3 block"><span className="mb-1 block font-mono text-xs tracking-widest text-dim">{label}</span>{children}</label>;
}
