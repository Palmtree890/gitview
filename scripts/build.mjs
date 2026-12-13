#!/usr/bin/env node
// Builds a fully self-contained GitView for use as a data: URI.
//
//   node scripts/build.mjs
//
// 1. Removes every <!-- build:strip --> ... <!-- /build:strip --> block (analytics, web fonts).
// 2. Inlines every cdnjs.cloudflare.com <script src> and stylesheet <link>, so the page
//    needs nothing but api.github.com (and GitHub's raw/codeload hosts) at runtime.
// 3. Writes dist/gitview.html and dist/gitview.datauri.txt.
// 4. Replaces the text between the DATAURI markers in README.md.
//
// No dependencies: needs Node 18+ (for global fetch).

import { readFile, writeFile, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const file = (p) => new URL(p, root);

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  return res.text();
}

// String.replace with an async replacer. The replacer's return value is used as-is,
// so "$&" and friends inside library code are never interpreted.
async function replaceAsync(str, regex, fn) {
  const jobs = [];
  str.replace(regex, (...args) => { jobs.push(fn(...args)); return ''; });
  const results = await Promise.all(jobs);
  let i = 0;
  return str.replace(regex, () => results[i++]);
}

// Keep inlined code from closing its own tag early.
const safeScript = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const safeStyle = (css) => css.replace(/<\/style/gi, '<\\/style');

let html = await readFile(file('index.html'), 'utf8');

// 1. Strip blocks.
html = html.replace(/[ \t]*<!--\s*build:strip\b[\s\S]*?<!--\s*\/build:strip\s*-->[ \t]*\r?\n?/g, '');

// 2. Inline CDN scripts and stylesheets.
const CDN = 'https:\\/\\/cdnjs\\.cloudflare\\.com\\/[^"]+';
html = await replaceAsync(html, new RegExp(`<script\\s+src="(${CDN})"\\s*>\\s*</script>`, 'g'),
  async (_m, url) => `<script>/* ${url} */\n${safeScript(await fetchText(url))}\n</script>`);
html = await replaceAsync(html, new RegExp(`<link\\s+[^>]*href="(${CDN}\\.css)"[^>]*>`, 'g'),
  async (_m, url) => `<style>/* ${url} */\n${safeStyle(await fetchText(url))}\n</style>`);

// Fail loudly if anything external is still loaded at startup.
const leftovers = html.match(/<(script|link)\b[^>]*(src|href)="https?:\/\/[^"]*"[^>]*>/gi);
if (leftovers) {
  throw new Error(`External resources left in the build:\n${leftovers.join('\n')}`);
}

// 3. Outputs.
const dataUri = 'data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64');
await mkdir(file('dist/'), { recursive: true });
await writeFile(file('dist/gitview.html'), html);
await writeFile(file('dist/gitview.datauri.txt'), dataUri + '\n');

// 4. README.
const START = '<!-- DATAURI:START -->';
const END = '<!-- DATAURI:END -->';
const readme = await readFile(file('README.md'), 'utf8');
const a = readme.indexOf(START);
const b = readme.indexOf(END);
if (a === -1 || b === -1 || b < a) throw new Error(`README.md needs ${START} and ${END} markers`);
const block = `${START}\n\`\`\`url\n${dataUri}\n\`\`\`\n${END}`;
await writeFile(file('README.md'), readme.slice(0, a) + block + readme.slice(b + END.length));

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`dist/gitview.html          ${kb(Buffer.byteLength(html))}`);
console.log(`dist/gitview.datauri.txt   ${kb(dataUri.length)}`);
console.log('README.md data URI updated');
