// Inline src/* into one self-contained editor.html (works from file://).
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const read = (p) => readFile(path.join(root, p), 'utf8');
const ORDER = ['model.js', 'view.js', 'history.js', 'io.js', 'app.js'];

// Modules are concatenated into one scope: drop import lines and `export` keywords.
const strip = (code) => code
  .replace(/^import\s[^;]+;\s*$/gm, '')
  .replace(/^export\s*\{[^}]*\};?\s*$/gm, '')
  .replace(/^export\s+(?=(async\s+)?function|const|let|class)/gm, '');
// Safe to embed inside <script>: escape "</" so a report's </script> can't close it.
const jsString = (s) => JSON.stringify(s).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');

const [shell, css, sample, ...mods] = await Promise.all([
  read('src/index.html'), read('src/app.css'), read('samples/ai-report.html'), ...ORDER.map((f) => read(`src/${f}`)),
]);
const js = mods.map((code, i) => `// ---- ${ORDER[i]} ----\n${strip(code)}`).join('\n');

const html = shell
  .replace(/<!--CSS-->[\s\S]*?<!--\/CSS-->/, () => `<style>\n${css}</style>`)
  .replace(/<!--JS-->[\s\S]*?<!--\/JS-->/, () =>
    `<script>window.__HED_SAMPLE__ = ${jsString(sample)};</script>\n<script type="module">\n${js}</script>`);

await writeFile(path.join(root, 'editor.html'), html);
console.log(`editor.html written (${(html.length / 1024).toFixed(1)} KB)`);
