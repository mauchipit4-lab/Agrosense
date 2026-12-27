// Ask by speaking. The recording becomes text that the farmer checks before sending. It is not saved anywhere.
export const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && window.OfflineAudioContext);
const MOST_SECONDS = 30, RATE = 16000;

/* Every phone records in its own format, so the sound is turned into a small mono WAV */
async function toWav(blob) {
  const Any = window.AudioContext || window.webkitAudioContext, ctx = new Any();
  let sound;
  try { sound = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
  const length = Math.min(sound.duration, MOST_SECONDS + 1), out = new OfflineAudioContext(1, Math.max(1, Math.ceil(length * RATE)), RATE), src = out.createBufferSource();
  src.buffer = sound; src.connect(out.destination); src.start();
  const x = (await out.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + x.length * 2));
  const word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); word(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, "data"); v.setUint32(40, x.length * 2, true);
  let loud = 0;
  x.forEach((s, i) => { loud = Math.max(loud, Math.abs(s)); v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true); });
  if (length < .4 || loud < .01) throw new Error("silent");
  return new Blob([v]);
}
const base64 = (blob) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(",")[1]); f.onerror = no; f.readAsDataURL(blob); });

/* Starts at once. Returns { stop(): Promise of base64 WAV, cancel() }. onLimit is called after 30 seconds. */
export async function record(onLimit) {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  const rec = new MediaRecorder(mic), parts = [], timer = setTimeout(() => onLimit(), MOST_SECONDS * 1000);
  const done = new Promise((ok) => { rec.onstop = ok; });
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const end = async () => { clearTimeout(timer); if (rec.state !== "inactive") { rec.stop(); await done; } mic.getTracks().forEach((x) => x.stop()); };
  rec.start();
  return { cancel: end, async stop() { await end(); return base64(await toWav(new Blob(parts, { type: rec.mimeType }))); } };
}
