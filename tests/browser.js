// Runs a whole made up meet in real Chrome, from the file on disk, with real clicks and key presses.
// Run with: node tests/browser.js [folder for screenshots and PDFs]
// The parts do not depend on each other, so they run at the same time, each in its own Chrome.
// Set CHROME to the browser program if it is not in the usual Mac place. Needs Node 22 or newer, no packages.
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), { pathToFileURL } = require('node:url');
const PARTS = ['setup', 'saves', 'practice', 'mistakes', 'big', 'random:1', 'random:12345', 'random:777'];
if (!process.env.PART) {
  Promise.all(PARTS.map(part => new Promise(done => {
    const c = spawn(process.execPath, [__filename, ...process.argv.slice(2)], { env: { ...process.env, PART: part } }); let text = '';
    for (const o of [c.stdout, c.stderr]) o.on('data', d => { text += d; });
    c.on('close', code => { console.log(text.trimEnd()); done(code); });
  }))).then(codes => { const bad = PARTS.filter((_, i) => codes[i]); console.log(bad.length ? '\nFAILED: ' + bad.join(', ') : '\nAll browser checks passed.'); process.exitCode = bad.length ? 1 : 0; });
  return;
}
const [part, arg] = process.env.PART.split(':');
const out = process.argv[2] && path.resolve(process.argv[2]), index = path.join(__dirname, '..', 'index.html');
let page = pathToFileURL(index).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lanesheet-')), sleep = ms => new Promise(r => setTimeout(r, ms));
if (out) fs.mkdirSync(out, { recursive: true });
const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', '--user-data-dir=' + tmp, 'about:blank'], { stdio: 'ignore' });

(async () => {
  let port; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(tmp, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
  const errors = [], requests = [];
  async function open(url) {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl), wait = new Map(); let id = 0;
    await new Promise(r => { ws.onopen = r; });
    const cdp = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, { ok, no, method }); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = m => { const d = JSON.parse(m.data);
      if (d.id) { const w = wait.get(d.id); d.error ? w.no(new Error(w.method + ': ' + d.error.message)) : w.ok(d.result); }
      else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
      else if (d.method === 'Network.requestWillBeSent') requests.push(d.params.request.url);
      else if (d.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true }); };
    for (const x of ['Runtime', 'Log', 'Network', 'Page', 'DOM']) await cdp(x + '.enable');
    if (process.env.SLOW) await cdp('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW }); // SLOW=6 acts like a computer six times slower
    const js = async code => { const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(code.slice(0, 120) + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const click = async sel => {
      const p = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2, h=document.elementFromPoint(x,y); return {x,y,hit:e.contains(h)||h?.contains(e), off:e.disabled}})()`);
      assert.ok(p, 'missing ' + sel); assert.ok(p.hit && !p.off, 'cannot click ' + sel);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await sleep(40);
    };
    const KEYS = { Enter: [13, '\r'], Tab: [9], Escape: [27], ArrowUp: [38], ArrowDown: [40], Backspace: [8] };
    const press = async k => { const [code, text] = KEYS[k]; await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, text }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code }); await sleep(15); };
    const type = async s => { for (const c of s) await cdp('Input.dispatchKeyEvent', { type: 'char', text: c }); };
    const fill = async (sel, s) => { await click(sel); await js(`document.activeElement.select?.()`); await press('Backspace'); await type(s); };
    const choose = async (sel, v) => { await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(![...e.options].some(o=>o.value===${JSON.stringify(v)})) throw new Error('no option ${v}'); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(40); };
    const upload = async (sel, file) => { const { root } = await cdp('DOM.getDocument'), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: sel }); await cdp('DOM.setFileInputFiles', { nodeId, files: [file] }); await sleep(250); };
    const text = sel => js(`document.querySelector(${JSON.stringify(sel || 'body')})?.innerText ?? ''`);
    const saved = () => js(`LaneCore.checkMeet(JSON.parse(localStorage.getItem('lanesheet.save.' + sessionStorage.getItem('lanesheet.open'))).meet)`); // also proves the saved copy is sound
    const tab = async t => { await click(`nav a[href="#${t}"]`); for (let i = 0; i < 100 && !await js(`!!document.querySelector('nav a[href="#${t}"][aria-current]')`); i++) await sleep(20); };
    const shot = async (name, full = true) => { if (!out) return; const { cssContentSize: s } = await cdp('Page.getLayoutMetrics'); const { data } = await cdp('Page.captureScreenshot', { captureBeyondViewport: full, ...(full ? { clip: { x: 0, y: 0, width: s.width, height: Math.min(s.height, 2400), scale: 1 } } : {}) }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64')); };
    const pdf = async name => { const { data } = await cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: false }), b = Buffer.from(data, 'base64'); if (out) fs.writeFileSync(path.join(out, name + '.pdf'), b); return (b.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length; };
    return { cdp, js, click, press, type, fill, choose, upload, text, saved, tab, shot, pdf, close: () => cdp('Page.close').catch(() => {}) };
  }
  const step = s => console.log('ok  ' + s);

  if (part === 'saves') { // Chrome only offers its private test folder to pages from a server, so this part alone uses one on this computer
    const server = require('node:http').createServer((_, res) => res.setHeader('Content-Type', 'text/html').end(fs.readFileSync(index))); server.unref();
    await new Promise(r => server.listen(0, '127.0.0.1', r)); page = `http://127.0.0.1:${server.address().port}/`;
  }
  let m; const p = await open(page); await sleep(400);
  await p.cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmp });
  const home = async () => { if (await p.js(`!document.querySelector('#home').hidden`)) await p.click('#home'); await sleep(60); };
  const practice = async () => { await home(); await p.click('[data-act=practice]'); };

  if (part === 'setup') {
  /* 1. Set up a meet by hand */
  await p.shot('00-welcome'); await p.click('[data-act=newMeet]'); await p.shot('01-blank');
  await p.fill('#m-name', 'Lantern Cup <b>&'); await p.press('Tab');
  await p.fill('#p-ind-0', '5'); await p.fill('#p-ind-1', '3'); await p.fill('#p-ind-2', '1');
  await p.click('#cp-ind'); await p.click('#cp-ind'); // the click straight after typing must still land
  m = await p.saved(); assert.deepEqual(m.points.ind, [5, 3, 1]); assert.equal(m.name, 'Lantern Cup <b>&'); assert.equal(await p.text('#meetName'), 'Lantern Cup <b>&');
  await p.fill('#p-ind-2', 'x'); await p.press('Tab'); assert.match(await p.text('#err-ind'), /Not saved/); await p.fill('#p-ind-2', '1'); await p.press('Tab');
  step('meet details and points');

  /* 2. Swimmers: by hand and by CSV with bad rows */
  await p.tab('swimmers'); await p.fill('#t-name', 'Pebblebrook Newts'); await p.press('Enter'); await sleep(50);
  await p.fill('#s-name', 'Junie Quillfeather'); await p.press('Tab'); await p.type('8'); await p.choose('form[data-submit=addSwimmer] [name=gender]', 'F'); await p.click('form[data-submit=addSwimmer] button'); 
  assert.equal((await p.saved()).swimmers.length, 1);
  await p.click('form[data-submit=addSwimmer] button'); assert.match(await p.text('#err-swimmer'), /name/);
  const names = ['Tilda', 'Maren', 'Odette', 'Pippa', 'Saskia', 'Wren', 'Isolde', 'Briar'];
  const csv = path.join(tmp, 'list.csv');
  fs.writeFileSync(csv, 'Name,Age,Gender,Team\r\n' + names.map((n, i) => `${n} Mossworth,${7 + i % 2},F,${i % 2 ? 'Pebblebrook Newts' : 'Lanternfen Herons'}`).join('\r\n') + '\r\nBad Agewell,eight,F,Lanternfen Herons\r\nJunie Quillfeather,8,F,Pebblebrook Newts\r\nNo Team,8,F,\r\n');
  await p.upload('[data-change=csv]', csv); await p.shot('02-csv', false);
  const d = await p.text('#dialog'); assert.match(d, /Add 8 swimmers/); assert.match(d, /3 rows have a problem/); assert.match(d, /Lanternfen Herons/); for (const n of [10, 11, 12]) assert.match(d, new RegExp(`\\n?${n}\\t`));
  await p.click('#dlgYes'); assert.equal((await p.saved()).swimmers.length, 9); await p.shot('02-swimmers');
  await p.click('[data-act=sampleCsv]'); await sleep(400); assert.ok(fs.existsSync(path.join(tmp, 'lanesheet-sample.csv')));
  step('swimmers, CSV import and bad rows');

  /* 3. Events, entries, seeding */
  await p.tab('events'); await p.click('form[data-submit=addEvent] button');
  await p.choose('form[data-submit=addEvent] [name=relay]', 'true'); await p.fill('form[data-submit=addEvent] [name=distance]', '100'); await p.click('form[data-submit=addEvent] button'); await p.shot('03-events');
  m = await p.saved(); assert.deepEqual(m.events.map(e => [e.num, e.relay, e.distance]), [[1, false, 25], [2, true, 100]]);
  await p.tab('entries'); const seeds = ['2000', '19.50', '21.00', '', '2250', '23.10', '1875', '24.00', 'nt'];
  const ids = await p.js(`[...document.querySelectorAll('[data-change=seedSwimmer]')].map(i=>i.id)`); assert.equal(ids.length, 9);
  for (let i = 0; i < 9; i++) { if (!seeds[i]) await p.click('#tg-' + ids[i].slice(3)); else { await p.click('#' + ids[i]); await p.type(seeds[i]); await p.press('Enter'); } }
  m = await p.saved(); assert.equal(m.entries.length, 9); assert.equal(m.entries.filter(e => e.seed === null).length, 2); await p.shot('04-entries');
  await p.choose('#pick', m.events[1].id); for (const t of m.teams) { await p.click('#ar-' + t.id); await p.type('12000'); await p.press('Tab'); }
  m = await p.saved(); const rel = m.entries.filter(e => e.letter); assert.deepEqual(rel.map(e => e.seed), [8000, 8000]);
  await p.choose(`#lg-${rel[0].id}-0`, m.swimmers.find(s => s.teamId === rel[0].teamId).id); await p.shot('04-relay');
  await p.tab('heats'); await p.click('#seedAll'); await p.choose('#pick', m.events[0].id); await p.shot('05-heats');
  m = await p.saved(); assert.deepEqual(m.events[0].heats.map(h => h.length), [3, 6]); assert.ok(m.events[1].heats);
  step('events, entries and seeding');

  /* 4. Results by keyboard only */
  await p.tab('results');
  const focus = () => p.js(`document.activeElement.id`), id0 = await focus(); assert.match(id0, /^rs-/, 'the cursor starts in the first lane');
  await p.type('10532'); await p.press('Enter'); assert.equal(await p.js(`document.getElementById('${id0}').value`), '1:05.32');
  const id1 = await focus(); assert.notEqual(id1, id0);
  await p.type('99'); await p.press('Enter'); assert.equal(await focus(), id1, 'a bad time keeps the cursor'); assert.match(await p.text('#ln-' + id1.slice(3)), /Not saved/); await p.shot('06-bad-time', false);
  await p.press('Escape'); await p.type('d'); await p.press('Enter'); await p.type('ns'); await p.press('Enter'); assert.equal(await focus(), 'nextHeat');
  await p.press('Enter'); assert.match(await focus(), /^rs-/); assert.match(await p.text('#main'), /heat 2 of 2/i);
  for (const t of ['2000', '1900', '1900', '18.75', '2100']) { await p.type(t); await p.press('Enter'); }
  await p.type('2200'); await p.js(`dispatchEvent(new Event('pagehide'))`); // closing the page keeps the last typed time
  m = await p.saved(); assert.deepEqual(m.entries.filter(e => e.eventId === m.events[0].id).map(e => String(e.result)).sort(), ['1875', '1900', '1900', '2000', '2100', '2200', '6532', 'DQ', 'NS']);
  assert.match(await p.text('#ranking'), /Every result is in/); await p.shot('06-results');
  assert.deepEqual(await p.js(`[...document.querySelectorAll('#ranking tbody tr')].map(r=>r.cells[0].innerText+'/'+r.cells[6].innerText)`), ['1/5', '2/2', '2/2', '4/', '5/', '6/', '7/', 'DQ/', 'NS/']);
  step('results by keyboard, DQ, NS and a tie');

  /* 5. Seeding again must ask */
  await p.tab('heats'); await p.click('#seedOne'); assert.match(await p.text('#dialog'), /Erase 9 results/); await p.shot('07-reseed', false);
  assert.equal(await focus(), 'dlgNo', 'the safe choice is ready'); await p.press('Enter'); await sleep(50);
  assert.equal((await p.saved()).entries.filter(e => e.result !== null).length, 9, 'Keep results changes nothing');
  await p.click('#seedOne'); await p.press('Escape'); await sleep(50); assert.equal((await p.saved()).entries.filter(e => e.result !== null).length, 9);
  await p.click('#seedOne'); await p.click('#dlgYes'); assert.equal((await p.saved()).entries.filter(e => e.result !== null).length, 0);
  await p.click('#toast [data-act=undo]'); assert.equal((await p.saved()).entries.filter(e => e.result !== null).length, 9);
  step('seeding again asks first, and can be undone');

  /* 6. Reload, export, wipe, import */
  await p.tab('scores'); const scores = await p.text('main table'); assert.match(await p.text(), /not final/); await p.shot('08-scores');
  await p.cdp('Page.reload'); await sleep(500); assert.equal(await p.text('main table'), scores, 'a reload keeps everything');
  await p.tab('meet'); await p.click('[data-act=export]'); await sleep(400); const file = fs.readdirSync(tmp).find(f => /^lanesheet-.*\.json$/.test(f)); assert.ok(file);
  const full = await p.saved(); await home(); await p.shot('01-choose'); await p.click('[data-act=newMeet]'); assert.equal((await p.saved()).entries.length, 0);
  await home(); await p.upload('[data-change=import]', csv); assert.match(await p.text('#dialog'), /not a LaneSheet meet file/); await p.click('#dlgYes');
  await p.upload('[data-change=import]', path.join(tmp, file));
  assert.deepEqual(await p.saved(), full, 'export then import gives the same meet');
  step('reload, export and import');

  /* 7. Autosave failure and a second window */
  const openId = await p.js(`sessionStorage.getItem('lanesheet.open')`);
  await p.js(`Storage.prototype.realSet=Storage.prototype.setItem; Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')}`);
  await p.fill('#m-name', 'Not kept'); await p.press('Tab'); assert.match(await p.text('#alarms'), /Autosave is not working/); assert.equal(await p.text('#saved'), 'NOT SAVED'); await p.shot('09-autosave', false);
  await p.js(`scrollTo(0,9999)`); await sleep(60); assert.equal(Math.round(await p.js(`document.querySelector('.alarm').getBoundingClientRect().top`)), 0, 'the warning stays in view when scrolling'); await p.js(`scrollTo(0,0)`);
  await p.js(`Storage.prototype.setItem=Storage.prototype.realSet`); await p.click('[data-act=retry]'); assert.equal(await p.text('#alarms'), '');
  const q = await open(page); await sleep(400); assert.match(await q.text(), /Which meet do you want to open/); await q.click(`[data-act=openSave][data-id="${openId}"]`); await sleep(60); await q.fill('#m-name', 'Second window'); await q.press('Tab'); await sleep(150);
  await p.fill('#m-name', 'First window'); await p.press('Tab'); assert.match(await p.text('#alarms'), /another window/); assert.equal((await p.saved()).name, 'Second window');
  await p.click('[data-act=useLatest]'); assert.equal(await p.text('#meetName'), 'Second window'); await q.close();
  step('autosave warning and two open windows');

  }
  if (part === 'saves') {
  /* Saves: the start screen, labels, copies, the save folder and meets from the first version */
  // Waits for something to become true, however slow the computer is.
  const until = async (what, f) => { for (let i = 0; i < 200; i++) { try { if (await f()) return; } catch { /* not there yet */ } await sleep(100); } throw new Error('never happened: ' + what); };
  const cards = () => p.js(`[...document.querySelectorAll('.savecard')].map(c => c.innerText)`), files = () => p.js(`(async()=>{const l=[];for await(const h of (await navigator.storage.getDirectory()).values())l.push(h.name);return l.sort()})()`);
  const inFile = n => p.js(`(async()=>{const d=await navigator.storage.getDirectory();return JSON.parse(await(await(await d.getFileHandle(${JSON.stringify(n)})).getFile()).text())})()`);
  const old = await p.js(`(()=>{const m=LaneCore.practiceMeet('2030-01-01');m.name='From before';localStorage.setItem('lanesheet.meet.v1',JSON.stringify({rev:'a',meet:m}).replace('{"rev"','{"rev"'));return m})()`);
  await p.cdp('Page.reload'); await until('the start screen', async () => /Which meet/.test(await p.text())); let c = await cards(); assert.equal(c.length, 1); assert.match(c[0], /From before[\s\S]*Last saved[\s\S]*Save \d{5}-1/); assert.equal(await p.js(`localStorage.getItem('lanesheet.meet.v1')`), null);
  await p.fill('#pcName', 'Pool laptop'); await p.click('[data-act=openSave]'); await sleep(60); assert.deepEqual(await p.saved(), old, 'a meet from the first version opens unchanged');
  await p.fill('#m-label', 'Morning'); await p.press('Tab'); assert.equal(await p.text('#meetName'), 'Morning'); assert.match(await p.text('#saveNo'), /-1$/);
  await p.click('[data-act=copySave]'); await p.fill('#dialog [name=label]', 'Before relays'); await p.click('#dlgYes'); await p.fill('#m-name', 'Changed'); await p.press('Tab');
  // A private folder inside the test browser stands in for the folder window, which a test cannot click.
  await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory()`); await p.click('[data-act=pickFolder]'); await until('two files', async () => (await files()).filter(n => n.endsWith('.json')).length === 2 && (await inFile((await files())[1])).name && /Last file saved/.test(await p.text('#folderBox')));
  let f = await files(); assert.equal(f.length, 2, 'every meet is gathered into the folder'); assert.match(f[0], /^LaneSheet \d{5}-1 Morning \d{4}-\d\d-\d\d \d+\.\d\d [AP]M\.json$/); assert.match(f[1], /-2 Before relays /);
  assert.equal((await inFile(f[0])).name, 'Changed'); assert.equal((await inFile(f[1])).name, 'From before'); assert.equal((await inFile(f[0])).save.pc.name, 'Pool laptop'); await p.shot('14-saves');
  await p.tab('heats'); await p.click('#seedAll'); await p.tab('results'); await p.type('3245'); await p.press('Enter'); await until('the time in the file', async () => (await inFile(f[0])).entries.some(e => e.result === 3245));
  assert.ok((await inFile(f[0])).entries.some(e => e.result === 3245), 'a typed time reaches the folder by itself'); assert.match(await p.text('#folderNote'), /folder/);
  await p.tab('meet'); await p.fill('#m-label', 'Evening: 1/2?'); await p.press('Tab'); await until('the renamed file', async () => { const l = await files(); return l.length === 2 && /Evening/.test(l[0]); }); f = await files(); assert.equal(f.length, 2, 'a new label renames the file'); assert.match(f[0], /Evening 1 2 /);
  await p.js(`window.before = true`); await p.cdp('Page.reload'); await until('the folder again', async () => await p.js(`!window.before`) && /Saving to/.test(await p.text('#folderBox'))); assert.equal(await p.text('#meetName'), 'Evening: 1/2?', 'a reload stays in the meet'); assert.match(await p.text('#folderBox'), /Saving to/, 'the folder is remembered');
  await p.click('#home'); await until('both meets listed', async () => (await cards()).length === 2); c = await cards(); assert.equal(c.length, 2); assert.match(c[0], /Evening/); await p.shot('15-choose');
  await p.click('.savecard:nth-of-type(2) [data-act=labelSave]'); await p.fill('#dialog [name=label]', 'Kept'); await p.click('#dlgYes'); await until('the new label in the folder', async () => { const l = await files(); return l.length === 2 && /-2 Kept /.test(l[1]); });
  await p.click('.savecard:nth-of-type(2) [data-act=dropSave]'); assert.equal(await p.js(`document.activeElement.id`), 'dlgNo'); await p.click('#dlgYes'); await until('one file and one meet', async () => (await files()).length === 1 && (await cards()).length === 1);
  // The browser's own data is wiped: the folder still has the meet, and opening it leaves that file alone.
  await p.js(`Object.keys(localStorage).filter(k=>k.startsWith('lanesheet.save')).forEach(k=>localStorage.removeItem(k))`); const other = await open(page); await until('the meet from the folder', async () => /found in the save folder/.test(await other.text('.savecard')));
  assert.match(await other.text('.savecard'), /found in the save folder/); await other.click('[data-act=openSave]'); await until('a second file', async () => (await files()).length === 2); assert.equal((await other.saved()).entries.filter(e => e.result === 3245).length, 1); f = await files(); assert.equal(f.length, 2);
  // A folder that stops working never stops the browser's own saving.
  await other.js(`FileSystemFileHandle.prototype.createWritable = () => Promise.reject(new Error('gone'))`); await other.fill('#m-name', 'Still kept'); await other.press('Tab'); await until('the folder warning', async () => /cannot reach/.test(await other.text('#folderBox')));
  assert.match(await other.text('#folderBox'), /cannot reach/); assert.equal(await other.text('#folderNote'), 'Folder not connected'); assert.equal((await other.saved()).name, 'Still kept'); await other.shot('16-folder-lost', false);
  await other.js(`localStorage.setItem('lanesheet.save.12345-9', '{broken')`); await other.click('#home'); await until('the damaged save', async () => /damaged/.test(await other.text())); assert.match(await other.text(), /12345-9[\s\S]*damaged/);
  step('start screen, labels, copies, save folder, upgrade from the first version');
  }
  if (part === 'practice') {
  /* 8. The practice meet, start to finish */
  await practice();
  await p.tab('heats'); await p.click('#seedAll'); m = await p.saved(); assert.ok(m.events.every(e => e.heats));
  assert.ok(m.entries.filter(e => e.seed === null).length < m.entries.length / 4, 'most practice swimmers have a seed time');
  // A late entry goes in an open lane without a reseed.
  const small = m.events.find(e => !e.relay && e.heats[0].length < 6 && m.swimmers.some(s => (e.gender === 'X' || s.gender === e.gender) && s.age >= (e.ageMin ?? 0) && s.age <= (e.ageMax ?? 99) && !m.entries.some(x => x.eventId === e.id && x.swimmerId === s.id)));
  await p.tab('entries'); await p.choose('#pick', small.id); await p.click('.enter button[aria-pressed=false]');
  await p.tab('heats'); const late = await p.js(`document.querySelector('[data-change=place]').id`), lane = await p.js(`document.getElementById('${late}').options[1].value`); await p.shot('10-late'); await p.choose('#' + late, lane);
  m = await p.saved(); assert.ok(m.entries.every(e => m.events.some(v => v.heats.some(h => h.some(s => s.entryId === e.id))))); assert.equal(m.events.find(e => e.id === small.id).dirty, false);
  await p.tab('results'); await p.choose('#pick', [...m.events].sort((a, b) => a.num - b.num)[0].id); await p.js(`document.querySelector('.time').focus()`);
  let n = 0, done = false; while (!done) {
    const now = await p.js(`(()=>{const a=document.activeElement; return {time:a.classList.contains('time'), seed:a.closest('.lane')?.querySelector('.seed').innerText.replace('Seed','').trim(), label:a.innerText}})()`);
    if (now.time) { n++; const s = now.seed === 'NT' ? 6000 : await p.js(`LaneCore.parseTime('${now.seed}').hs`); const t = await p.js(`LaneCore.formatTime(${s + (n * 13) % 90 - 40})`); await p.type(n % 17 === 0 ? 'dq' : n % 23 === 0 ? 'ns' : t.replace(/\D/g, '')); }
    else if (/Finished/.test(now.label)) done = true;
    await p.press('Enter'); await sleep(10); assert.ok(n < 300);
  }
  m = await p.saved(); assert.equal(n, m.entries.length, 'one entry typed per lane'); assert.ok(m.entries.every(e => e.result !== null));
  await sleep(100); assert.match(await p.text(), /These scores are final/); await p.shot('11-final-scores');
  const total = await p.js(`LaneCore.teamScores(LaneCore.checkMeet(${JSON.stringify(m)})).reduce((a,t)=>a+t.total,0)`), want = await p.js(`(()=>{const m=${JSON.stringify(m)};return m.events.reduce((a,ev)=>a+LaneCore.rankEvent(m,ev).reduce((x,r)=>x+r.points,0),0)})()`); assert.ok(Math.abs(total - want) < 1e-6);
  step(`practice meet: ${m.events.length} events, ${n} results typed`);

  /* 9. Printing */
  await p.tab('print'); const pages = {};
  for (const k of ['heats', 'results', 'scores', 'labels']) { await p.click('#kd-' + k); await p.shot('12-print-' + k); pages[k] = await p.pdf(k); }
  const sheets = await p.js(`document.querySelectorAll('.sheet').length`); assert.equal(pages.labels, sheets, 'each label sheet is exactly one page'); assert.equal(pages.scores, 1);
  assert.equal(await p.js(`[...document.querySelectorAll('.label')].filter(l=>l.scrollHeight>l.clientHeight+1).length`), 0, 'label text fits');
  await p.choose('#labels', '10'); await p.fill('#skip', '3'); await p.press('Tab'); await sleep(60); pages.big = await p.pdf('labels-10'); assert.equal(pages.big, await p.js(`document.querySelectorAll('.sheet').length`));
  await p.click('#kd-heats'); await p.click('#write'); pages.deck = await p.pdf('heats-deck');
  step('printing, pages: ' + JSON.stringify(pages));

  }
  if (part === 'mistakes') {
  /* 10. Mistakes people really make */
  await practice(); m = await p.saved();
  const ind = m.events.find(e => !e.relay && e.ageMax === 8 && e.gender === 'F'); await p.tab('entries'); await p.choose('#pick', ind.id);
  const who = async () => p.js(`document.querySelector('.enter button[aria-pressed=false]')?.dataset.id`); let w = await who();
  if (!w) { await p.click('.enter button[aria-pressed=true]'); w = await who(); }
  await p.click('#sd-' + w); await p.type('2150'); await p.click('#tg-' + w); // types a time, then presses the button as well
  assert.equal((await p.saved()).entries.find(e => e.eventId === ind.id && e.swimmerId === w)?.seed, 2150, 'the swimmer stays entered');
  await p.click('#tg-' + w); await p.click('#sd-' + w); await p.type('21'); await p.click('#tg-' + w); assert.match(await p.text('#msg-' + w), /Not saved/); assert.equal(await p.js(`document.getElementById('sd-${w}').value`), '21');
  await p.js(`document.getElementById('sd-${w}').value=''`); await p.tab('heats'); await p.click('#seedAll'); await p.tab('results'); await p.choose('#pick', ind.id);
  const first = await p.js(`document.querySelector('.time').id`); await p.click('#' + first); await p.type('99'); await p.click('#nextHeat');
  assert.equal(await p.js(`document.getElementById('${first}')?.value`), '99', 'a bad time is not lost by moving on'); assert.match(await p.text('#toast'), /in red first/);
  await p.press('Escape'); await p.type('500'); await p.click('#nextHeat'); // a warning appears as the button is pressed
  assert.equal((await p.saved()).entries.find(e => 'rs-' + e.id === first).result, 500); assert.equal(await p.js(`!!document.getElementById('${first}')`), false, 'one press moves on');
  step('typing then clicking, bad times and moving on');

  /* 13. Small screens */
  await practice(); await p.tab('heats'); await p.click('#seedAll');
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  for (const t of ['meet', 'swimmers', 'events', 'entries', 'heats', 'results', 'scores', 'print']) { await p.js(`location.hash='${t}'`); await sleep(80); assert.deepEqual(await p.js(`[...document.querySelectorAll('button,input:not([type=file]),select,.who')].filter(e=>e.getClientRects().length&&!e.closest('.scroll')&&e.getBoundingClientRect().right>390).map(e=>e.id||e.innerText)`), [], t + ' runs off a phone screen'); assert.equal(await p.js(`[...document.querySelectorAll('.time')].filter(e=>e.scrollWidth>e.clientWidth).length`), 0, 'whole times show'); await p.shot('13-phone-' + t); }
  step('phone width');
  }
  if (part === 'random') {
  await practice();
  /* 11. Random use: thousands of clicks and typed values, checking the saved meet after each one */
  const monkey = await p.js(`(async () => {
    let r = ${+arg}; const rnd = n => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) % 65521 % n, pick = a => a[rnd(a.length)];
    const typed = ['3245', '10532', 'dq', 'n', '', '99', '32.4', 'abc', '<img src=x>', '1:05.32', '7', '12', '50', 'NT', '-1', '0', 'Zed "Q" O\\'Nim', '1e9', '     '];
    const tabs = ['meet', 'swimmers', 'events', 'entries', 'entries', 'heats', 'results', 'results', 'scores', 'print'];
    const same = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
    let done = 0, results = 0, most = 0, last = '';
    for (let i = 0; i < 2000; i++) {
      const dlg = document.querySelector('#dialog'), root = dlg.open ? dlg : document;
      if (!dlg.open && rnd(12) === 0) { location.hash = pick(tabs); await new Promise(r => setTimeout(r)); continue; }
      const all = [...root.querySelectorAll('button,select,input')].filter(e => !e.disabled && e.type !== 'file' && e.getClientRects().length && !['print', 'export', 'sampleCsv', 'saveDamaged', 'pickFolder'].includes(e.dataset.act)
        && !(['newMeet', 'dropTeam', 'practice', 'home', 'copySave', 'dropSave'].includes(e.dataset.act) && rnd(25)));
      if (!all.length) continue;
      const e = pick(all); last = e.outerHTML.slice(0, 200);
      if (e.tagName === 'SELECT') { e.selectedIndex = rnd(e.options.length); e.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (e.tagName === 'BUTTON') e.click();
      else if (e.type === 'checkbox') e.click();
      else { e.focus(); e.value = e.type === 'date' ? pick(['2030-06-01', '']) : pick(typed); if (e.classList.contains('time') && rnd(2)) e.dispatchEvent(new KeyboardEvent('keydown', { key: pick(['Enter', 'ArrowUp', 'ArrowDown', 'Escape']), bubbles: true, cancelable: true })); else { e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } }
      if (i % 4 === 0) await new Promise(r => setTimeout(r));
      const id = sessionStorage.getItem('lanesheet.open'); if (!id) { done++; continue; }
      const raw = JSON.parse(localStorage.getItem('lanesheet.save.' + id)).meet, ok = LaneCore.checkMeet(raw);
      for (const k of ['teams', 'swimmers', 'entries']) if (same(ok[k]) !== same(raw[k])) throw new Error('step ' + i + ': saved ' + k + ' changed when reopened, after ' + last);
      if (document.querySelector('#alarms').innerText) throw new Error('step ' + i + ': ' + document.querySelector('#alarms').innerText);
      if (document.querySelector('main img')) throw new Error('typed text became page code');
      if (/undefined|NaN|\\[object|null/.test(document.querySelector('#main').innerText)) throw new Error('step ' + i + ' ' + location.hash + ': junk text on screen, after ' + last);
      done++; results = Math.max(results, raw.entries.filter(e => e.result !== null).length); most = Math.max(most, raw.entries.length);
    }
    if (document.querySelector('#dialog').open) document.querySelector('#dialog').close();
    return { done, results, most };
  })()`);
  assert.deepEqual(errors, []); assert.ok(monkey.done > 1500, 'random use stalled: ' + JSON.stringify(monkey)); step('random use: ' + JSON.stringify(monkey));

  }
  if (part === 'big') {
  /* 12. A meet far bigger than a summer league would run */
  const big = await p.js(`(() => {
    const m = LaneCore.newMeet('2030-06-01'), id = c => LaneCore.newId(m, c); m.name = 'Big'; m.lanes = 8;
    for (let t = 0; t < 12; t++) m.teams.push({ id: id('t'), name: 'Team ' + t });
    for (let s = 0; s < 1000; s++) m.swimmers.push({ id: id('s'), name: 'Swimmer ' + s, age: 5 + s % 14, gender: s % 2 ? 'F' : 'M', teamId: m.teams[s % 12].id });
    for (let n = 1; n <= 100; n++) { const v = { id: id('v'), num: n, gender: 'X', ageMin: null, ageMax: null, distance: 50, stroke: 'FR', relay: false, heats: null, dirty: false }; m.events.push(v);
      for (let k = 0; k < 40; k++) m.entries.push({ id: id('e'), eventId: v.id, swimmerId: m.swimmers[(n * 37 + k * 11) % 1000].id, teamId: null, letter: '', legs: [], seed: 3000 + (k * 71) % 900, result: null });
      LaneCore.seedEvent(m, v.id); m.entries.slice(-40).forEach((e, k) => { e.result = 3000 + (k * 53) % 800; }); }
    return JSON.stringify(LaneCore.checkMeet(m)); })()`);
  fs.writeFileSync(path.join(tmp, 'big.json'), big); await p.upload('[data-change=import]', path.join(tmp, 'big.json')); await sleep(300);
  assert.equal((await p.saved()).entries.length, 4000); const ms = {};
  for (const t of ['swimmers', 'events', 'entries', 'heats', 'results', 'scores', 'print']) { ms[t] = await p.js(`(async()=>{const t=performance.now(); location.hash='${t}'; await new Promise(r=>addEventListener('hashchange',r,{once:true})); document.body.offsetHeight; return Math.round(performance.now()-t)})()`); }
  await p.tab('results'); ms.oneTime = await p.js(`(()=>{const i=document.querySelector('.time'); i.value='3333'; const t=performance.now(); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return Math.round(performance.now()-t)})()`);
  assert.ok(Math.max(...Object.values(ms)) < 1000, JSON.stringify(ms)); step(`1000 swimmers, 4000 entries, ${Math.round(big.length / 1024)} KB, milliseconds: ` + JSON.stringify(ms));

  }
  assert.deepEqual(errors, []); assert.deepEqual(requests.filter(u => !/^(file|data|blob):/.test(u) && u.split('#')[0] !== page && !u.endsWith('/favicon.ico')), [], 'no network requests');
  step(part + ': no page errors, no network requests');
})().catch(e => { console.error('FAILED', e); process.exitCode = 1; }).finally(() => { chrome.once('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} process.exit(); }); chrome.kill(); });
