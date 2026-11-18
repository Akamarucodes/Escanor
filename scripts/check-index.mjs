import { readFileSync } from 'node:fs';

const html = readFileSync('src/index.html', 'utf8');
const count = (re) => (html.match(re) || []).length;
const checks = [
  ['no inline <style> block', count(/<style[\s>]/g) === 0],
  ['no inline <script> block (only src= scripts)', count(/<script(?![^>]*\bsrc=)[^>]*>/g) === 0],
  ['exactly one <title>', count(/<title>/g) === 1],
  ['no Google Fonts link (the fonts ship in the app)', count(/fonts\.googleapis\.com/g) === 0],
  ['links fonts.css once', count(/href="fonts\.css"/g) === 1],
  ['links styles.css', /href="styles\.css"/.test(html)],
  ['loads main.js as a module', /<script[^>]*type="module"[^>]*src="[^"]*main\.js"/.test(html)],
  ['contains the app root (id="app")', /id="app"/.test(html)],
  ['composer note no longer claims only REA waits for Allow', !html.includes('REA analysis only runs after you click Allow')],
  ['composer note says exactly that Escanor is AI and can make mistakes', /<div class="note">Escanor is AI and can make mistakes<\/div>/.test(html)],
  ['composer note no longer advertises the free Gemini models', !/class="note"[^>]*>[^<]*Gemini/.test(html)],
  ['the rail has no footer block', !html.includes('rail-foot')],
  ['index.html never names a model provider (users may bring their own API key)', !/Gemini/i.test(html)],
  ['map subtitle no longer says Sample data', !html.includes('Sample data.')],
  ['map subtitle no longer claims everything Escanor can do', !html.includes('Everything Escanor knows how to do')],
  ['map subtitle describes saved analyses', html.includes('Analyses Escanor has finished and saved.')],
  ['map legend has no Skills entry', !html.includes('</i>Skills</span>')],
  ['map legend has no Projects, Connections or Tools entries', !/<\/i>(Projects|Connections|Tools)<\/span>/.test(html)],
  ['map legend names saved analyses', html.includes('</i>Saved analyses</span>')],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
