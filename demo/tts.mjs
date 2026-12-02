// Narration → demo/audio/vo/<id>.wav + durations.json
// Usage: node demo/tts.mjs [say|azure|elevenlabs]
//   say        macOS built-in voice (placeholder, offline)
//   azure      Azure AI Speech neural TTS   — env AZURE_SPEECH_KEY, AZURE_SPEECH_REGION
//   elevenlabs ElevenLabs multilingual TTS  — env ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
try { process.loadEnvFile(path.join(here, '.env')); } catch { /* env may come from the shell */ }
const out = path.join(here, 'audio/vo');
const { voice, segments } = JSON.parse(readFileSync(path.join(here, 'narration.json'), 'utf8'));
const provider = process.argv[2] || 'say';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
const toWav = (src, dst) => ffmpeg('-i', src, '-ar', '48000', '-ac', '1', '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse', dst);
const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const esc = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

const providers = {
  async say(text, tmp) {
    execFileSync('say', ['-v', voice.say, '-r', '200', '-o', `${tmp}.aiff`, text]);
    return `${tmp}.aiff`;
  },
  async azure(text, tmp) {
    const { AZURE_SPEECH_KEY: key, AZURE_SPEECH_REGION: region } = process.env;
    if (!key || !region) throw new Error('Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION');
    const ssml = `<speak version="1.0" xml:lang="zh-TW" xmlns:mstts="http://www.w3.org/2001/mstts">
      <voice name="${voice.azure}"><prosody rate="+6%">${esc(text)}</prosody></voice></speak>`;
    const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'riff-48khz-16bit-mono-pcm', 'User-Agent': 'html-report-editor-demo' },
      body: ssml,
    });
    if (!res.ok) throw new Error(`Azure TTS ${res.status}: ${await res.text()}`);
    writeFileSync(`${tmp}.wav`, Buffer.from(await res.arrayBuffer()));
    return `${tmp}.wav`;
  },
  async elevenlabs(text, tmp) {
    const key = process.env.ELEVENLABS_API_KEY;
    const id = process.env.ELEVENLABS_VOICE_ID || voice.elevenlabs;
    if (!key || !id) throw new Error('Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID');
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      // Model + settings come from narration.json so they match what was tuned in the ElevenLabs web UI.
      body: JSON.stringify({ text, model_id: voice.elevenlabs_model || 'eleven_v4',
        voice_settings: voice.elevenlabs_settings || { stability: 0.5, similarity_boost: 0.75 } }),
    });
    if (!res.ok) throw new Error(`ElevenLabs TTS ${res.status}: ${await res.text()}`);
    writeFileSync(`${tmp}.mp3`, Buffer.from(await res.arrayBuffer()));
    return `${tmp}.mp3`;
  },
};

if (!providers[provider]) throw new Error(`unknown provider ${provider}`);
const durations = {};
for (const s of segments) {
  const tmp = path.join(out, `_${s.id}`);
  const raw = await providers[provider](s.vo, tmp);
  const wav = path.join(out, `${s.id}.wav`);
  toWav(raw, wav);
  rmSync(raw);
  durations[s.id] = Math.round(duration(wav) * 1000);
  console.log(`${s.id.padEnd(8)} ${durations[s.id]}ms  ${s.vo}`);
}
writeFileSync(path.join(out, 'durations.json'), JSON.stringify({ provider, durations }, null, 2));
