// Generate licensed background music + sound effects with ElevenLabs.
// Usage: node demo/assets.mjs            (needs ELEVENLABS_API_KEY in demo/.env)
// Writes demo/audio/bgm.mp3 and demo/audio/sfx/{click,key,typing,whoosh,swell}.wav
import { writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
try { process.loadEnvFile(path.join(here, '.env')); } catch { /* env may come from the shell */ }
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('Set ELEVENLABS_API_KEY in demo/.env');
const A = (...p) => path.join(here, 'audio', ...p);
mkdirSync(A('sfx'), { recursive: true });
const force = process.argv.includes('--force');

async function call(endpoint, body, attempt = 1) {
  const res = await fetch(`https://api.elevenlabs.io${endpoint}`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 6) {
    const wait = 5000 * 2 ** (attempt - 1); // 5s, 10s, 20s, 40s, 80s
    console.log(`  ${endpoint} ${res.status}, retrying in ${wait / 1000}s …`);
    await new Promise((r) => setTimeout(r, wait));
    return call(endpoint, body, attempt + 1);
  }
  if (!res.ok) throw new Error(`ElevenLabs ${endpoint} ${res.status}: ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}
const toWav = (mp3, wav) => {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', mp3, '-ar', '48000', '-ac', '1', wav]);
  rmSync(mp3);
};

// Long enough to cover the whole demo without an audible loop.
const tl = existsSync(path.join(here, 'raw/timeline.json')) ? JSON.parse(readFileSync(path.join(here, 'raw/timeline.json'), 'utf8')) : null;
const musicMs = Math.min(120000, Math.max(70000, Math.ceil(((tl?.end ?? 70000) + 4000) / 1000) * 1000));

if (force || !existsSync(A('bgm.mp3'))) {
  console.log(`music: ${musicMs / 1000}s …`);
  writeFileSync(A('bgm.mp3'), await call('/v1/music', {
    prompt: 'Modern, optimistic tech product demo background music. Light electronic pop with soft plucked synths, '
      + 'warm pads, gentle four-on-the-floor beat at 108 BPM, clean and minimal, confident and friendly. '
      + 'Instrumental only, no vocals. Steady energy that sits under a voice-over, subtle lift near the end, clean ending.',
    music_length_ms: musicMs,
  }));
}

const sfx = {
  click: ['Crisp soft UI mouse click, single short tick, clean, no reverb', 0.5],
  key: ['Single mechanical keyboard key press, soft thock, close mic, clean', 0.5],
  typing: ['Fast light typing on a quiet laptop keyboard, steady rhythm, close mic, no background noise', 3],
  whoosh: ['Short subtle airy whoosh transition for a UI caption sliding in, soft and clean', 0.7],
  swell: ['Bright uplifting short logo reveal shimmer swell, soft synth chime, modern tech brand', 2.5],
};
for (const [name, [text, seconds]] of Object.entries(sfx)) {
  const wav = A('sfx', `${name}.wav`);
  if (!force && existsSync(wav)) continue;
  console.log(`sfx: ${name} …`);
  const mp3 = A('sfx', `${name}.mp3`);
  writeFileSync(mp3, await call('/v1/sound-generation', { text, duration_seconds: seconds, prompt_influence: 0.6 }));
  toWav(mp3, wav);
}
console.log('assets ready in demo/audio/');
