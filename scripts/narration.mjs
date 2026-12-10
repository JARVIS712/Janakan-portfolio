// Records the intro narration with ElevenLabs in one take, then works out where each caption's line
// starts and ends in it.
//
//   node scripts/narration.mjs
//   (behind an HTTPS proxy, on Node 22.21 or later: NODE_USE_ENV_PROXY=1 node scripts/narration.mjs)
//
// Reads the captions from src/data/story.json and writes:
//   src/assets/voice/narration.mp3   the recording
//   src/data/narration.json          where each caption's line starts and ends in it, in seconds
// The site plays the narration only while every caption still matches, so run this again after
// editing story.json.
//
// The API key comes from ELEVENLABS_API_KEY, in the environment or in .env (which git ignores).
// In the cloud environment, the network proxy adds the key to requests instead.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

if (existsSync('.env')) process.loadEnvFile('.env');

const VOICE = process.env.ELEVENLABS_VOICE_ID || 'be5BqjdCBGa7uaJYeTl5'; // Girish, Immersive Documentary Narrator
const MODEL = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
const FORMAT = 'mp3_44100_64';
const KEY = process.env.ELEVENLABS_API_KEY || 'added-by-proxy';
const LEAD = 0.06; // seconds kept before a line's first word
const TAIL = 0.3; // seconds kept after its last word, if the next line leaves room

const story = JSON.parse(await readFile('src/data/story.json', 'utf8'));

// One take reads more naturally than eight. A caption that picks up the one before it
// ("…so I started") is spoken without the leading ellipsis.
let text = '';
const ranges = story.map((step) => {
  const line = step.text.replace(/^…\s*/, '').trim();
  if (text) text += ' ';
  const from = text.length;
  text += line;
  return [from, text.length];
});

const res = await fetch(
  `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=${FORMAT}`,
  {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: MODEL }),
  },
);
if (!res.ok) {
  console.error(`ElevenLabs answered ${res.status}: ${await res.text()}`);
  process.exit(1);
}
const { audio_base64, alignment } = await res.json();
const starts = alignment.character_start_times_seconds;
const ends = alignment.character_end_times_seconds;
if (alignment.characters.join('') !== text) {
  console.error('The timings that came back do not match the text that was sent. Nothing was written.');
  process.exit(1);
}

const isWord = (ch) => /[\p{L}\p{N}]/u.test(ch);
const words = ranges.map(([from, to]) => {
  let a = from;
  while (a < to - 1 && !isWord(text[a])) a++;
  let b = to - 1;
  while (b > a && !isWord(text[b])) b--;
  return { a: starts[a], b: ends[b] };
});
const total = ends.at(-1);
const round = (n) => Math.round(n * 1000) / 1000;
const segments = words.map(({ a, b }, i) => {
  const prevEnd = i > 0 ? words[i - 1].b : 0;
  const nextStart = i < words.length - 1 ? words[i + 1].a - 0.02 : total;
  return {
    text: story[i].text,
    start: round(Math.max(0, prevEnd, a - LEAD)),
    end: round(Math.max(b, Math.min(b + TAIL, nextStart))),
  };
});

await mkdir('src/assets/voice', { recursive: true });
await writeFile('src/assets/voice/narration.mp3', Buffer.from(audio_base64, 'base64'));
await writeFile(
  'src/data/narration.json',
  JSON.stringify({ voice: VOICE, model: MODEL, format: FORMAT, segments }, null, 2) + '\n',
);

for (const [i, s] of segments.entries()) {
  const said = (s.end - s.start) * 1000;
  const room = story[i].ms - 350;
  console.log(`${String(Math.round(said)).padStart(5)} ms  ${said > room ? '(step runs longer) ' : ''}${s.text}`);
}
console.log(`Wrote src/assets/voice/narration.mp3 (${total.toFixed(1)} s) and src/data/narration.json`);
