// Mass Ordinaries – Mac helper.
// Runs the web app's own Excel-sync code in the background (no window), against your Firebase project.
// It syncs at start, after the Mac wakes, every 3 hours, and when you tap "Sync Excel now" in the app.
//   node helper.js            run in the background (launchd starts it at login)
//   node helper.js --once     sync once and exit
//   node helper.js --import seed.json   one-time: load data exported from the old Claude app
const fs = require('fs'), os = require('os'), path = require('path');
const DIR = __dirname, HOME = os.homedir();
const APP_URL = process.env.MO_APP_URL || 'https://nwosucc.github.io/song-selection/index.html';
const KEY = process.env.MO_KEY || path.join(DIR, 'service-account.json');
const args = process.argv.slice(2), once = args.includes('--once');
const log = (...a) => console.log(new Date().toISOString(), ...a);

if (!fs.existsSync(KEY)) { console.error('Missing ' + KEY + '. Download it from Firebase: Project settings > Service accounts > Generate new private key.'); process.exit(1); }
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(KEY)) });
const fsdb = admin.firestore();

async function importSeed(file) {
  const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
  let n = 0, batch = fsdb.batch(), inBatch = 0;
  for (const [p, data] of Object.entries(seed)) {
    batch.set(fsdb.doc(p), data); n++; inBatch++;
    if (inBatch >= 400) { await batch.commit(); batch = fsdb.batch(); inBatch = 0; }
  }
  if (inBatch) await batch.commit();
  log('imported ' + n + ' documents from ' + file);
}

const db = {
  collection: (c) => ({
    onSnapshot: (next, err) => fsdb.collection(c).onSnapshot(
      (s) => next({ docs: s.docs.map((d) => ({ id: d.id, data: () => d.data() })), metadata: { fromCache: false } }), err || (() => {})),
  }),
  doc: (p) => {
    const r = fsdb.doc(p);
    return {
      get: async () => { const s = await r.get(); return { exists: s.exists, data: () => s.data() }; },
      set: (d) => r.set(d), update: (d) => r.update(d), delete: () => r.delete(),
      onSnapshot: (next, err) => r.onSnapshot((s) => next({ exists: s.exists, data: () => s.data() }), err || (() => {})),
    };
  },
};
const P = (p) => p.replace(/^~/, HOME);
const desk = {
  fs: {
    readdir: async (p) => fs.readdirSync(P(p), { withFileTypes: true }).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory(), isSymbolicLink: e.isSymbolicLink() })),
    stat: async (p) => { const s = fs.statSync(P(p)); return { mtimeMs: s.mtimeMs, size: s.size, isFile: s.isFile(), isDirectory: s.isDirectory() }; },
    mkdir: async (p, o) => fs.mkdirSync(P(p), o),
    readFile: async (p, e) => (e ? fs.readFileSync(P(p), e) : new Uint8Array(fs.readFileSync(P(p)))),
    writeFile: async (p, d, e) => fs.writeFileSync(P(p), d, e),
    exists: async (p) => fs.existsSync(P(p)),
    copyFile: async (a, b) => fs.copyFileSync(P(a), P(b)),
  },
  permissions: { state: async () => 'granted', request: async () => ({ 'full-access': 'granted', 'menu-bar': 'granted' }), manage: async () => {} },
  app: { dock: { setIcon: async () => ({}) } }, window: { setOptions: async () => ({}), show: async () => {} },
  tray: { set: async () => true }, shell: { openPath: async () => {}, showItemInFolder: async () => {} }, install: { state: async () => 'installed' },
};

async function appHtml() {
  const cache = path.join(DIR, 'app.html');
  try { const r = await fetch(APP_URL, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); const t = await r.text(); fs.writeFileSync(cache, t); return t; }
  catch (e) { if (fs.existsSync(cache)) { log('using the saved copy of the app (' + e.message + ')'); return fs.readFileSync(cache, 'utf8'); } throw e; }
}

(async () => {
  const i = args.indexOf('--import'); if (i >= 0) { await importSeed(args[i + 1]); process.exit(0); }
  const { JSDOM } = require('jsdom'), ExcelJS = require('exceljs');
  const html = await appHtml();
  const dom = new JSDOM(html.replace(/<script[^>]*src=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://localhost/' });
  const w = dom.window;
  w.ExcelJS = ExcelJS;
  w.claude = { use: async (n) => (n === 'db' ? db : n === 'desktop' ? desk : null) };
  w.HTMLCanvasElement.prototype.getContext = () => ({ beginPath() {}, roundRect() {}, fill() {}, strokeRect() {}, fillRect() {}, fillText() {} });
  w.HTMLCanvasElement.prototype.toDataURL = () => 'data:';
  const js = html.split('<script>').pop().split('</script>')[0];
  w.eval(js);
  // Mirror the app's sync status to this log.
  let last = '';
  setInterval(() => { const t = w.document.getElementById('xlTxt')?.textContent || ''; if (t && t !== last) { last = t; log(t); if (once && /up to date|updated|error|stopped|paused/.test(t)) setTimeout(() => process.exit(/error|stopped/.test(t) ? 1 : 0), 1500); } }, 1000);
  if (!once) setTimeout(() => { log('daily restart to pick up app updates'); process.exit(0); }, 24 * 36e5); // launchd starts it again
  log('Mass Ordinaries helper running. Workbook: ~/Documents/Choir/Songs/Index/library-ordinaries.xlsx');
})().catch((e) => { console.error(e); process.exit(1); });
