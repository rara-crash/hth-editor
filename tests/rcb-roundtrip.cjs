// RCB-4 compile -> decompile round-trip test.
// Opens index.html in headless Chromium, compiles motions with rcbCompile, decompiles the bytes
// with rcbDecompile, and checks that poses and branches (go) come back unchanged.
//
// Usage: node tests/rcb-roundtrip.cjs   (requires the `playwright` package and a Chromium build)
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const page_url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;

const key = (a, f = 20, extra = {}) => ({ f, a, ...extra });
const P = (x, y, z) => ({ a: x, b: y, c: z });

const CASES = {
  'plain keys': [key(P(10, -20, 0), 30), key(P(-45, 30, 90), 50)],
  'unconditional jump back': [key(P(0, 0, 0)), key(P(30, 30, 30), 20, { go: { to: 0 } })],
  'counted loop (n=3)': [key(P(0, 0, 0)), key(P(30, 30, 30), 20, { go: { to: 0, n: 3 } }), key(P(0, 0, 0))],
  'button branch (Circle)': [key(P(0, 0, 0)), key(P(10, 10, 10), 20, { go: { to: 0, if: ['Circle'] } }), key(P(5, 5, 5))],
  'button branch with not': [key(P(0, 0, 0)), key(P(10, 10, 10), 20, { go: { to: 0, if: ['Up', 'Cross'], not: true } }), key(P(5, 5, 5))],
  'button + count': [key(P(0, 0, 0)), key(P(10, 10, 10), 20, { go: { to: 0, if: ['L1'], n: 5 } }), key(P(5, 5, 5))],
  'forward branch over counted key': [
    key(P(0, 0, 0), 20, { go: { to: 3, if: ['R1'] } }),
    key(P(10, 0, 0)), key(P(20, 0, 0), 20, { go: { to: 1, n: 2 } }), key(P(30, 0, 0)),
  ],
  'timer wait key': [key(P(0, 0, 0)), key({}, 50), key(P(10, 10, 10), 20, { go: { to: 0, if: ['Square'] } }), key(P(0, 0, 0))],
};

(async () => {
const browser = await chromium.launch();
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
await page.goto(page_url);

const results = await page.evaluate(cases => {
  S.info = { frameMs: 10, sets: ['A', 'B', 'C'], joints: ['a', 'b', 'c'].map((name, ics) => ({ name, ics, home: 0, min: -135, max: 135 })) };
  RC.periodMs = 10;
  const icsName = Object.fromEntries(S.info.joints.map(j => [`ICS${j.ics}`, j.name]));
  const norm = keys => keys.map(k => ({
    a: Object.fromEntries(Object.entries(k.a).map(([n, v]) => [icsName[n] || n, v]).sort()),
    go: k.go ? { to: k.go.to, n: k.go.n || 0, if: [...(k.go.if || [])].sort(), not: !!k.go.not } : null,
    f: k.f,
  }));
  const out = {};
  for (const [name, keys] of Object.entries(cases)) {
    const m = { name: 'T', hold: true, release: 'keep', loop: -1, keys };
    const base = slotAddr(1);
    const c = rcbCompile(m, base);
    const d = rcbDecompile(Array.from(c.bytes), base);
    out[name] = { compileErrors: c.errors, warnings: d.warnings, want: norm(keys), got: norm(d.keys) };
  }
  return out;
}, CASES);
await browser.close();

let failed = 0;
for (const [name, r] of Object.entries(results)) {
  const problems = [];
  if (r.compileErrors.length) problems.push('compile errors: ' + r.compileErrors.join(' / '));
  if (r.warnings.length) problems.push('decompile warnings: ' + r.warnings.join(' / '));
  if (JSON.stringify(r.want) !== JSON.stringify(r.got))
    problems.push('mismatch\n    want ' + JSON.stringify(r.want) + '\n    got  ' + JSON.stringify(r.got));
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}`);
  for (const p of problems) console.log('    ' + p);
  if (problems.length) failed++;
}
if (pageErrors.length) { console.log('page errors:', pageErrors); failed++; }
console.log(`\n${Object.keys(results).length - failed}/${Object.keys(results).length} passed`);
process.exit(failed ? 1 : 0);
})();
