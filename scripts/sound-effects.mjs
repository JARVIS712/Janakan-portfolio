// Makes the galaxy's click sounds with ElevenLabs' sound effects model, then trims and levels them.
//
//   node scripts/sound-effects.mjs             every sound
//   node scripts/sound-effects.mjs tap close   only these
//   (behind an HTTPS proxy, on Node 22.21 or later: NODE_USE_ENV_PROXY=1 node scripts/sound-effects.mjs)
//
// Writes src/assets/sfx/<name>.mp3, which the home page picks up on its next build.
// Needs ffmpeg (with libmp3lame) on the PATH.
//
// The API key comes from ELEVENLABS_API_KEY, in the environment or in .env (which git ignores).
// In the cloud environment, the network proxy adds the key to requests instead.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';

if (existsSync('.env')) process.loadEnvFile('.env');

const KEY = process.env.ELEVENLABS_API_KEY || 'added-by-proxy';
const MODEL = 'eleven_text_to_sound_v2';
const RATE = 44100;
const OUT = 'src/assets/sfx';

// The narration is about -18.6 LUFS with peaks near -1 dBFS. These sit well under it.
// `peak` levels a sound by its loudest sample (right for a click); `rms` by its average level
// while it sounds (right for a whoosh). Both in dBFS.
const SOUNDS = {
  tap: {
    text: 'A single soft glassy click, like a fingertip tapping a smooth glass button. Clean, short and quiet, a premium app interface sound. No reverb, no music.',
    seconds: 0.5, influence: 0.7, takes: 3, keep: 0.3, peak: -14,
  },
  open: {
    text: 'A soft airy whoosh that glides in and ends in a delicate crystalline shimmer, like flying into a glowing star system in deep space. Calm, elegant interface transition. No music, no voice.',
    seconds: 1.3, influence: 0.6, takes: 2, keep: 1.3, rms: -28,
  },
  close: {
    text: 'A short soft reverse whoosh, airy and smooth, like a glass panel sliding away into space. Subtle, calm interface sound. No music.',
    seconds: 0.7, influence: 0.6, takes: 2, keep: 0.7, rms: -30,
  },
  enter: {
    text: 'A bright airy whoosh that rises and opens out into space, ending in a soft twinkle of tiny glass chimes. Light and calm. No deep bass, no boom, no music, no voice.',
    seconds: 1.5, influence: 0.6, takes: 3, keep: 1.4, rms: -26,
  },
};

const db = (x) => 20 * Math.log10(x);
const fromDb = (d) => 10 ** (d / 20);

async function generate(sound) {
  const res = await fetch(`https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({
      text: sound.text,
      duration_seconds: sound.seconds,
      prompt_influence: sound.influence,
      model_id: MODEL,
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Decodes an mp3 to interleaved stereo float samples, through an ffmpeg filter if given. */
function decode(mp3, filter) {
  const raw = execFileSync('ffmpeg', [
    '-v', 'error', '-i', 'pipe:0', ...(filter ? ['-af', filter] : []), '-f', 'f32le', '-ac', '2', '-ar', String(RATE), 'pipe:1',
  ], { input: mp3, maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

const energy = (samples) => samples.reduce((sum, v) => sum + v * v, 0);

/** Share of a take's energy that phone and laptop speakers can play (200 Hz to 16 kHz). */
function audibleShare(mp3) {
  const all = energy(decode(mp3));
  return all ? energy(decode(mp3, 'highpass=f=200,lowpass=f=16000')) / all : 0;
}

function amplitudes(samples) {
  const amp = new Float32Array(samples.length / 2);
  for (let i = 0; i < amp.length; i++) amp[i] = Math.max(Math.abs(samples[2 * i]), Math.abs(samples[2 * i + 1]));
  return amp;
}

/** How much of a take's energy sits in one short burst: a clean single click scores near 1. */
function clickScore(samples) {
  const amp = amplitudes(samples);
  let peakAt = 0;
  for (let i = 1; i < amp.length; i++) if (amp[i] > amp[peakAt]) peakAt = i;
  let total = 0;
  let burst = 0;
  const from = peakAt - Math.round(0.005 * RATE);
  const to = peakAt + Math.round(0.08 * RATE);
  for (let i = 0; i < amp.length; i++) {
    const e = amp[i] * amp[i];
    total += e;
    if (i >= from && i <= to) burst += e;
  }
  return total ? burst / total : 0;
}

/** Cuts the silence off both ends, fades the edges and sets the level. */
function shape(samples, sound) {
  const amp = amplitudes(samples);
  const peak = amp.reduce((m, a) => Math.max(m, a), 0);
  if (peak < 1e-4) throw new Error('the take is silent');
  const start = Math.max(0, amp.findIndex((a) => a > peak * 0.03) - Math.round(0.002 * RATE));
  let end = amp.length - 1;
  while (end > start && amp[end] < peak * 0.003) end--;
  end = Math.min(amp.length, end + Math.round(0.01 * RATE), start + Math.round(sound.keep * RATE));
  const n = end - start;
  const out = samples.slice(start * 2, end * 2);

  const fadeIn = Math.round(0.003 * RATE);
  const fadeOut = Math.min(n, Math.round(Math.max(0.03, (n / RATE) * 0.25) * RATE));
  for (let i = 0; i < n; i++) {
    let g = i < fadeIn ? i / fadeIn : 1;
    const left = n - i;
    if (left <= fadeOut) g *= Math.sin(((left / fadeOut) * Math.PI) / 2);
    out[2 * i] *= g;
    out[2 * i + 1] *= g;
  }

  const cutAmp = amplitudes(out);
  const cutPeak = cutAmp.reduce((m, a) => Math.max(m, a), 0);
  let gain;
  if (sound.peak !== undefined) {
    gain = fromDb(sound.peak) / cutPeak;
  } else {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < cutAmp.length; i++) {
      if (cutAmp[i] < cutPeak * 0.05) continue;
      sum += (out[2 * i] ** 2 + out[2 * i + 1] ** 2) / 2;
      count++;
    }
    gain = fromDb(sound.rms) / Math.sqrt(sum / count);
  }
  gain = Math.min(gain, fromDb(-3) / cutPeak); // never closer than 3 dB to clipping
  for (let i = 0; i < out.length; i++) out[i] *= gain;

  let mono = true;
  for (let i = 0; i < n && mono; i++) mono = Math.abs(out[2 * i] - out[2 * i + 1]) < 1e-4;
  return { samples: out, seconds: n / RATE, peak: db(cutPeak * gain), mono };
}

function encode(shaped, file) {
  const input = Buffer.from(shaped.samples.buffer, shaped.samples.byteOffset, shaped.samples.byteLength);
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', 'pipe:0',
    '-ac', shaped.mono ? '1' : '2', '-c:a', 'libmp3lame', '-b:a', shaped.mono ? '96k' : '128k', file,
  ], { input });
}

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in SOUNDS));
if (unknown.length) throw new Error(`No sound called ${unknown.join(', ')}. Choose from: ${Object.keys(SOUNDS).join(', ')}`);

await mkdir(OUT, { recursive: true });
for (const [name, sound] of Object.entries(SOUNDS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  const takes = [];
  for (let t = 0; t < sound.takes; t++) takes.push(await generate(sound));
  // A click keeps the take whose energy is most in one short burst. Anything else keeps the take
  // that is most audible on small speakers: the model sometimes answers with a deep rumble.
  const scores = takes.map((mp3) => (sound.peak !== undefined ? clickScore(decode(mp3)) : audibleShare(mp3)));
  const best = scores.indexOf(Math.max(...scores));
  // below 90 Hz is felt more than heard, and would throw the level off
  const shaped = shape(decode(takes[best], 'highpass=f=90'), sound);
  const file = `${OUT}/${name}.mp3`;
  encode(shaped, file);
  console.log(
    `${name}: take ${best + 1} of ${takes.length} (${sound.peak !== undefined ? 'burst' : 'audible'} ${scores.map((s) => s.toFixed(2)).join(' / ')}),`,
    `${shaped.seconds.toFixed(2)} s, peak ${shaped.peak.toFixed(1)} dBFS, ${shaped.mono ? 'mono' : 'stereo'} → ${file}`,
  );
}
