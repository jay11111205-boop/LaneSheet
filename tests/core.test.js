// Run with: node --test
// Loads the core script straight out of index.html, so the tests check the code that ships.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const C = new Function(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1] + '\nreturn LaneCore;')();

// A small meet with one event. results[i] belongs to swimmer i; teams are dealt in turn.
function meetWith(results, { points = [5, 3, 1], teams = 2, relay = false } = {}) {
  const m = C.newMeet('2030-06-01'); m.points = { ind: points, relay: points };
  for (let i = 0; i < teams; i++) m.teams.push({ id: C.newId(m, 't'), name: 'Team ' + (i + 1) });
  const ev = { id: C.newId(m, 'v'), num: 1, gender: 'X', ageMin: null, ageMax: null, distance: 50, stroke: 'FR', relay, heats: null, dirty: false };
  m.events.push(ev);
  results.forEach((result, i) => {
    const s = { id: C.newId(m, 's'), name: 'Swimmer ' + i, age: 10, gender: 'F', teamId: m.teams[i % teams].id };
    m.swimmers.push(s);
    m.entries.push({ id: C.newId(m, 'e'), eventId: ev.id, swimmerId: relay ? null : s.id, teamId: relay ? s.teamId : null, letter: relay ? String.fromCharCode(65 + i) : '', legs: relay ? [s.id, null, null, null] : [], seed: 3000 + i, result: null });
  });
  C.seedEvent(m, ev.id);
  m.entries.forEach((e, i) => { e.result = results[i]; });
  return { m, ev };
}

test('times: accepted forms become whole hundredths', () => {
  const ok = { '32.45': 3245, '1:05.32': 6532, '10532': 6532, '3245': 3245, '945': 945, '9.45': 945, '05.32': 532, ' 32.45 ': 3245, '32,45': 3245, '1.05.32': 6532, '12:34.56': 75456, '123456': 75456, '75.32': 7532, '59.99': 5999, '1:00.00': 6000, '10000': 6000, '0.29': 29, '1:09.07': 6907 };
  for (const [raw, hs] of Object.entries(ok)) { assert.deepEqual(C.parseTime(raw), { hs }, raw); assert.ok(Number.isInteger(hs)); }
});
test('times: bad forms are refused with a message', () => {
  for (const raw of ['', '3', '32', '1:05', '32.4', '1:5.32', '1:75.32', '7532', '17532', '0.00', '000', '1234567', 'abc', '-32.45', '32.456', '1:05:32', '3 2.45', '1e4', 'NT', '٣٢٤٥'])
    assert.equal(typeof C.parseTime(raw).error, 'string', JSON.stringify(raw));
});
test('times: every hundredth up to 20 minutes survives a round trip, typed with or without punctuation', () => {
  for (let hs = 1; hs < 120000; hs++) {
    const s = C.formatTime(hs);
    assert.equal(C.parseTime(s).hs, hs);
    if (hs >= 100) assert.equal(C.parseTime(s.replace(/\D/g, '')).hs, hs);
  }
});
test('seeds and results', () => {
  assert.deepEqual(C.parseSeed(''), { value: null }); assert.deepEqual(C.parseSeed('nt'), { value: null }); assert.ok(C.parseSeed('DQ').error);
  assert.equal(C.formatSeed(null), 'NT');
  for (const s of ['DQ', 'dq', 'd']) assert.deepEqual(C.parseResult(s), { value: 'DQ' });
  for (const s of ['NS', 'ns', 'n']) assert.deepEqual(C.parseResult(s), { value: 'NS' });
  assert.deepEqual(C.parseResult(' '), { value: null }); assert.ok(C.parseResult('NT').error);
});
test('odd times warn, normal times do not', () => {
  assert.equal(C.oddTime(3245, 3300, 50), ''); assert.ok(C.oddTime(532, null, 50)); assert.ok(C.oddTime(1900, 3300, 50)); assert.ok(C.oddTime(6532, 3300, 50)); assert.equal(C.oddTime('DQ', 3300, 50), '');
});

for (const lanes of [6, 8]) for (let n = 1; n <= 25; n++) test(`seeding: ${n} entries in ${lanes} lanes`, () => {
  // Scrambled order; every seventh entry has no time.
  const entries = Array.from({ length: n }, (_, i) => ({ id: 'e' + i, seed: i % 7 === 6 ? null : 3000 + (i * 37) % 101 }));
  const heats = C.seedHeats(entries, lanes), seed = id => entries.find(e => e.id === id).seed ?? Infinity;
  assert.equal(heats.length, Math.ceil(n / lanes), 'uses as few heats as possible');
  assert.deepEqual(heats.flat().map(s => s.entryId).sort(), entries.map(e => e.id).sort(), 'everyone swims once');
  const order = lanes === 8 ? [4, 5, 3, 6, 2, 7, 1, 8] : [3, 4, 2, 5, 1, 6];
  heats.forEach((h, i) => {
    assert.ok(h.length <= lanes); if (n >= 3) assert.ok(h.length >= 3, `heat ${i + 1} has ${h.length}`);
    const bySpeed = order.slice(0, h.length).map(l => { const s = h.find(s => s.lane === l); assert.ok(s, `lane ${l} used`); return seed(s.entryId); });
    for (let k = 1; k < bySpeed.length; k++) assert.ok(bySpeed[k - 1] <= bySpeed[k], 'faster seeds get the middle lanes');
    if (i) assert.ok(Math.max(...h.map(s => seed(s.entryId))) <= Math.min(...heats[i - 1].map(s => seed(s.entryId))), 'later heats are faster');
  });
  if (n > lanes + 2) assert.equal(heats.at(-1).length, lanes, 'the fastest heat is full');
});
test('seeding: known small cases', () => {
  assert.deepEqual(C.heatSizes(0, 8), []); assert.deepEqual(C.heatSizes(9, 8), [3, 6]); assert.deepEqual(C.heatSizes(10, 8), [3, 7]); assert.deepEqual(C.heatSizes(17, 8), [3, 6, 8]); assert.deepEqual(C.heatSizes(7, 6), [3, 4]); assert.deepEqual(C.heatSizes(13, 6), [3, 4, 6]);
});
test('seeding again refuses to drop results unless told to', () => {
  const { m, ev } = meetWith([3000, null, null]);
  assert.throws(() => C.seedEvent(m, ev.id), /already has results/); assert.equal(m.entries[0].result, 3000);
  C.seedEvent(m, ev.id, true); assert.equal(m.entries[0].result, null);
});
test('removing an entry opens its lane and marks the heats as changed', () => {
  const { m, ev } = meetWith([null, null, null, null]);
  C.removeEntries(m, e => e === m.entries[0]); assert.equal(ev.heats.flat().length, 3); assert.equal(ev.dirty, true); C.checkMeet(m);
  C.removeEntries(m, () => true); assert.equal(ev.heats, null);
});

test('ties share the place, split the points, and the next place is skipped', () => {
  const r = (t, p) => C.rankTimes(t, p).map(x => [x.place, x.points]);
  assert.deepEqual(r([3000, 3000, 3100], [5, 3, 1]), [[1, 4], [1, 4], [3, 1]]);
  assert.deepEqual(r([3000, 3100, 3100, 3200], [5, 3, 1]), [[1, 5], [2, 2], [2, 2], [4, 0]]);
  assert.deepEqual(r([3000, 3000, 3000], [5, 3, 1]), [[1, 3], [1, 3], [1, 3]]);
  assert.deepEqual(r([1, 2, 3, 3], [5, 3, 1]), [[1, 5], [2, 3], [3, .5], [3, .5]]);
  assert.deepEqual(r([3001, 3000], [5, 3]), [[2, 3], [1, 5]]);
  assert.deepEqual(r([], [5]), []);
});
test('ranking runs across heats, with DQ and NS last and scoring nothing', () => {
  const { m, ev } = meetWith([3400, 'DQ', 3100, 'NS', 3000, 3300, null, 3200, 3500, 3600]);
  assert.equal(ev.heats.length, 2);
  const rows = C.rankEvent(m, ev);
  assert.deepEqual(rows.map(r => r.entry.result), [3000, 3100, 3200, 3300, 3400, 3500, 3600, 'DQ', 'NS', null]);
  assert.deepEqual(rows.map(r => r.place), [1, 2, 3, 4, 5, 6, 7, null, null, null]);
  assert.deepEqual(rows.map(r => r.points), [5, 3, 1, 0, 0, 0, 0, 0, 0, 0]);
});
test('team scores: totals, tied teams and three way splits', () => {
  assert.deepEqual(C.teamScores(meetWith([3000, 3100, 3200]).m).map(t => [t.name, t.total, t.place]), [['Team 1', 6, 1], ['Team 2', 3, 2]]);
  assert.deepEqual(C.teamScores(meetWith([3000, 3000]).m).map(t => [t.total, t.place]), [[4, 1], [4, 1]]);
  const thirds = C.teamScores(meetWith([3000, 3000, 3000], { points: [5, 3, 2], teams: 3 }).m);
  assert.deepEqual(thirds.map(t => [C.formatPoints(t.total), t.place]), [['3.33', 1], ['3.33', 1], ['3.33', 1]]);
  assert.deepEqual(C.teamScores(meetWith(['DQ', 'NS']).m).map(t => t.total), [0, 0]);
  const relay = C.teamScores(meetWith([3000, 3100], { relay: true, points: [8, 4] }).m)[0];
  assert.deepEqual([relay.relay, relay.ind, relay.total], [8, 0, 8]);
});

test('CSV: good rows, new teams, quoted commas, BOM and other separators', () => {
  const m = C.newMeet(), r = C.readSwimmersCsv('\uFEFF' + C.CSV_SAMPLE, m);
  assert.equal(r.good.length, 4); assert.equal(r.bad.length, 0); assert.deepEqual(r.newTeams, ['Pebblebrook Newts', 'Lanternfen Herons']); assert.equal(r.good[2].name, 'Mossworth, Tilda');
  C.addCsvSwimmers(m, r.good); assert.equal(m.teams.length, 2); C.checkMeet(m);
  assert.equal(C.readSwimmersCsv(C.CSV_SAMPLE, m).bad.length, 4, 'a second import adds nobody twice');
  assert.equal(C.readSwimmersCsv('team;sex;age;name\nA;girl;9;Bo', C.newMeet()).good[0].gender, 'F');
});
test('CSV: each bad row is named with its row number and reason', () => {
  const r = C.readSwimmersCsv('Name,Age,Gender,Team\nA,8,F,T\n,8,F,T\nB,eight,F,T\nC,8.5,F,T\n\nD,8,?,T\nE,8,F,\na,8,F,t\nF,8,F,T,extra\nG,,,\n"H,8,F,T', C.newMeet());
  assert.equal(r.good.length, 1); assert.deepEqual(r.bad.map(b => b.line), [3, 4, 5, 7, 8, 9, 10, 11, 12]);
  assert.match(r.bad[5].problems[0], /already in this file on row 2/); assert.equal(r.bad[7].problems.length, 3); assert.match(r.bad[8].problems[0], /quote/);
  assert.match(C.readSwimmersCsv('Name,Age\nA,8', C.newMeet()).fatal, /Gender, Team/); assert.ok(C.readSwimmersCsv('', C.newMeet()).fatal); assert.ok(C.readSwimmersCsv('Name,Age,Gender,Team', C.newMeet()).fatal);
});

test('meet file: a full meet survives export and import', () => {
  const m = C.practiceMeet('2030-06-01');
  m.events.forEach(e => C.seedEvent(m, e.id));
  m.entries.forEach((e, i) => { e.result = i % 11 === 0 ? 'DQ' : i % 13 === 0 ? 'NS' : (e.seed ?? 5000) + i; });
  const back = C.checkMeet(JSON.parse(JSON.stringify(m)));
  assert.deepEqual(back, m); assert.ok(m.entries.length > 40);
  const nt = m.entries.filter(e => e.seed === null).length; assert.ok(nt > 0 && nt < m.entries.length / 4, 'a few swimmers have no time, most do');
  assert.equal(new Set(m.swimmers.map(s => s.name + s.teamId)).size, m.swimmers.length);
});
test('meet file: damaged files are refused', () => {
  const broken = f => { const m = meetWith([3000, 3100, 3200]).m; f(m); return () => C.checkMeet(JSON.parse(JSON.stringify(m))); };
  assert.doesNotThrow(broken(() => {}));
  for (const f of [m => { m.format = 'x'; }, m => { m.version = 2; }, m => { m.lanes = 7; }, m => { m.swimmers[0].teamId = 't99'; }, m => { m.entries[0].result = 30.5; }, m => { m.entries[0].seed = '3000'; },
    m => { m.events[0].heats[0][0].entryId = 'e99'; }, m => { m.events[0].heats[0][0].lane = m.events[0].heats[0][1].lane; }, m => { m.events[0].heats = null; }, m => { m.teams[1].id = m.teams[0].id; },
    m => { m.teams[0].id = 't1" onclick="x'; }, m => { delete m.entries; }, m => { m.course = 'constructor'; }, m => { m.entries[1].swimmerId = m.entries[0].swimmerId; }]) assert.throws(broken(f), Error, String(f));
  for (const x of [null, [], 'hi', 5]) assert.throws(() => C.checkMeet(x), /not a LaneSheet/);
});
test('moving or deleting a swimmer takes them off the relay', () => {
  const { m } = meetWith([null], { relay: true }); m.swimmers[0].teamId = m.teams[1].id; C.fixLegs(m);
  assert.deepEqual(m.entries[0].legs, [null, null, null, null]); C.checkMeet(m);
});
test('saves: file names suit Mac and Windows, and details from files are cleaned', () => {
  const info = C.checkInfo({ id: '48271-3', label: ' Heat: 1/2? <am> ', created: new Date(2030, 5, 15, 9, 5).toISOString(), pc: { number: '48271', name: 'Desk' }, junk: 1 });
  assert.equal(C.saveFileName(info, { name: 'x' }), 'LaneSheet 48271-3 Heat 1 2 am 2030-06-15 9.05 AM.json');
  assert.match(C.saveFileName({ ...info, label: '' }, { name: '' }), /Untitled meet/); assert.equal('junk' in info, false);
  for (const x of [null, 5, [], {}, { id: '../../x', created: 'soon', pc: 'no', label: 7 }]) { const i = C.checkInfo(x); assert.deepEqual([i.id, i.label, i.created, i.pc.number], ['', '', '', '']); }
  assert.equal(C.systemName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0', 0), 'Windows PC, Edge');
  assert.equal(C.systemName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 0), 'Mac, Safari');
});
test('the page has no outside links or resources', () => {
  assert.doesNotMatch(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, ''), /https?:\/\/|\bfetch\(|XMLHttpRequest|<link[^>]+stylesheet|<script[^>]+src/);
});
