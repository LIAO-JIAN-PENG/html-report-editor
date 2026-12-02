// Mix narration + sound effects + ducked background music onto the demo video.
// Usage: node demo/mix.mjs [--offset ms]
// Inputs:
//   demo/raw/timeline.json          (from record.mjs)
//   demo/audio/vo/<segment>.wav     (from tts.mjs)
//   demo/audio/sfx/{click,key,typing,whoosh,swell}.wav   licensed SFX; missing ones are synthesized
//   demo/audio/bgm.(wav|mp3|m4a)    licensed music; if missing, a synthesized placeholder pad is used
// Output: demo/html-report-editor-demo.mp4  (H.264 + AAC, loudness -14 LUFS)
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const A = (...p) => path.join(here, 'audio', ...p);
const offsetArg = process.argv.indexOf('--offset');
const OFFSET = offsetArg > 0 ? Number(process.argv[offsetArg + 1]) : 0; // shift audio vs video (ms)
const tl = JSON.parse(readFileSync(path.join(here, 'raw/timeline.json'), 'utf8'));
const total = tl.end / 1000;
const ff = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });

// ---------- placeholder sound design (used only when a licensed file is absent) ----------
mkdirSync(A('sfx'), { recursive: true });
const synth = {
  click: ['-f', 'lavfi', '-i', "aevalsrc='0.55*sin(2*PI*2300*t)*exp(-t*190)+0.25*(random(0)*2-1)*exp(-t*420)':d=0.09:s=48000"],
  key: ['-f', 'lavfi', '-i', "aevalsrc='0.65*sin(2*PI*820*t)*exp(-t*110)+0.3*(random(0)*2-1)*exp(-t*260)':d=0.12:s=48000"],
  typing: ['-f', 'lavfi', '-i', "aevalsrc='lt(mod(t,0.083),0.01)*(random(0)*2-1)*0.22*(0.6+0.4*sin(2*PI*3.1*t))':d=2:s=48000"],
  whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=d=0.55:c=pink:a=0.35:r=48000', '-af', 'bandpass=f=1400:w=1600,afade=t=in:d=0.22,afade=t=out:st=0.22:d=0.33'],
  swell: ['-f', 'lavfi', '-i', "aevalsrc='0.12*(sin(2*PI*261.63*t)+sin(2*PI*329.63*t)+sin(2*PI*392*t)+0.6*sin(2*PI*523.25*t))*min(t/0.9,1)*exp(-max(t-0.9,0)*1.6)':d=2.6:s=48000"],
};
const sfxFile = (name) => {
  const f = A('sfx', `${name}.wav`);
  if (!existsSync(f)) ff([...synth[name], '-ac', '1', f]);
  return f;
};
const bgmFile = ['wav', 'mp3', 'm4a'].map((e) => A(`bgm.${e}`)).find(existsSync) || (() => {
  const f = A('bgm-placeholder.wav');
  if (!existsSync(f)) {
    // C – Am – F – G soft pad, 2s per chord, loops cleanly every 8s
    const chord = (a, b, c, from) => `(between(mod(t,8),${from},${from + 2})*(sin(2*PI*${a}*t)+sin(2*PI*${b}*t)+sin(2*PI*${c}*t)))`;
    const expr = `0.07*(${chord(261.63, 329.63, 392, 0)}+${chord(220, 261.63, 329.63, 2)}+${chord(174.61, 220, 261.63, 4)}+${chord(196, 246.94, 293.66, 6)})*(0.75+0.25*sin(2*PI*0.5*t))`;
    ff(['-f', 'lavfi', '-i', `aevalsrc='${expr}':d=8:s=48000`, '-af', 'lowpass=f=1800,aecho=0.6:0.5:120:0.3', '-ac', '2', f]);
  }
  console.log('bgm: using synthesized placeholder (put licensed music at demo/audio/bgm.mp3)');
  return f;
})();

// ---------- build the ffmpeg graph ----------
const inputs = ['-i', tl.video];
const add = (file, loop = false) => { inputs.push(...(loop ? ['-stream_loop', '-1'] : []), '-i', file); return inputs.filter((x) => x === '-i').length - 1; };
const ms = (t) => Math.max(0, Math.round(t + OFFSET));
const graph = [];
const vo = [];
const fx = [];

// Every voice clip is gain-matched to the same loudness, so the voice/music
// balance does not depend on which TTS voice was used.
const VO_TARGET = -16; // LUFS
const integrated = (f) => {
  const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = [...res.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  return m ? Number(m[1]) : VO_TARGET;
};
for (const s of tl.segments) {
  const f = A('vo', `${s.id}.wav`);
  if (!existsSync(f)) continue;
  const i = add(f);
  const gain = (VO_TARGET - integrated(f)).toFixed(2);
  graph.push(`[${i}:a]aresample=48000,aformat=channel_layouts=mono,volume=${gain}dB,adelay=${ms(s.voAt)}:all=1[v${i}]`);
  vo.push(`[v${i}]`);
}
const level = { click: 0.55, key: 0.6, typing: 0.35, whoosh: 0.28, swell: 0.7 };
for (const [n, c] of tl.sfx.entries()) {
  const loop = c.type === 'typing';
  const i = add(sfxFile(c.type), loop);
  const trim = loop ? `atrim=0:${(c.dur / 1000).toFixed(3)},afade=t=out:st=${Math.max(0, c.dur / 1000 - 0.08).toFixed(3)}:d=0.08,` : '';
  graph.push(`[${i}:a]aresample=48000,aformat=channel_layouts=mono,${trim}volume=${level[c.type]},adelay=${ms(c.t)}:all=1[f${n}]`);
  fx.push(`[f${n}]`);
}
const b = add(bgmFile, true);

graph.push(`${vo.join('')}amix=inputs=${vo.length}:normalize=0,highpass=f=80,acompressor=threshold=0.12:ratio=3:attack=5:release=120,asplit=2[vo][vokey]`);
graph.push(`${fx.join('')}amix=inputs=${fx.length}:normalize=0[fx]`);
graph.push(`[${b}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${total},volume=0.3,afade=t=in:d=1.5,afade=t=out:st=${(total - 3).toFixed(2)}:d=3[bgmraw]`);
graph.push('[bgmraw][vokey]sidechaincompress=threshold=0.015:ratio=10:attack=15:release=450:makeup=1[bgm]');
graph.push(`[vo][fx][bgm]amix=inputs=3:normalize=0,atrim=0:${total},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[mix]`);

const out = path.join(here, 'html-report-editor-demo.mp4');
ff([...inputs, '-filter_complex', graph.join(';'), '-map', '0:v', '-map', '[mix]',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow',
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', out]);
console.log(`wrote ${out}`);
