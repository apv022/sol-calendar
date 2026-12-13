// The real Calendar UI (ui/app.js) in this page, on synthetic data through test/fake-sol.js:
// drag to create, clicks, context menus and keys, driven by synthetic pointer, mouse and key
// events, with the actions it calls recorded. Desktop week of Mon 2 March 2026 (the US DST
// change is on Sunday 8 March).
import { test, assert } from '../../../ui/kit/testing.js';
import { fake } from './fake-sol.js';

const at = (d, h) => { const [y, mo, dd] = d.split('-').map(Number); return new Date(y, mo - 1, dd, Math.floor(h), Math.round((h % 1) * 60)).toISOString(); };
const occ = (id, calendar, mode, title, d, h0, h1, extra = {}) => ({
  id, event: id, calendar, calendar_name: calendar, color: calendar === 'team' ? 'green' : 'blue', mode, title,
  all_day: false, start: at(d, h0), end: at(d, h1), tz: 'UTC', alerts: [], repeat: '', recurring: false, location: '', notes: '', status: '', ...extra,
});
const calendars = [
  { id: 'home', name: 'Home', color: 'blue', mode: 'owner', shown: true, events: 2 },
  { id: 'team', name: 'Team', color: 'green', mode: 'read', shown: true, events: 1, owner_name: 'Bob' },
];
const occurrences = [
  occ('a', 'home', 'owner', 'Standup', '2026-03-04', 9, 10),
  occ('b', 'team', 'read', 'Team review', '2026-03-04', 9.5, 11),
];
let rev = 1;
fake.snapshot = () => ({ calendars, invitations: [], invitations_shown: true, occurrences, rev });
fake.answer = (name, args) => (name === 'calendar.add' ? { event: { title: args.title } } : {});

// The page: the app's own markup, then the app itself (which reads its first snapshot).
localStorage.setItem('cal-view', 'week');
localStorage.removeItem('cal-cache');
history.replaceState(null, '', '#/week/2026-03-04');
const page = new DOMParser().parseFromString(await (await fetch('../ui/index.html')).text(), 'text/html');
document.body.prepend(document.importNode(page.getElementById('app'), true));
await import('../ui/app.js');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const col = (d) => $(`.g-col[data-col="${d}"]`);
const chip = (id) => $(`.g-col [data-occ="${id}"]`);
const yAt = (c, min) => { const r = c.getBoundingClientRect(); return r.top + (r.height * min) / 1440; };
const xIn = (c) => { const r = c.getBoundingClientRect(); return r.left + r.width / 2; };
const adds = () => fake.calls.filter(([n]) => n === 'calendar.add');
const sheets = () => document.querySelectorAll('sol-sheet');
const key = (k) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

function pointer(el, type, x, y, extra = {}) {
  el.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
    clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true, ...extra,
  }));
}
/** Presses at minute m0 of a column and moves to m1 in steps; with up, lets go and clicks as a browser would. */
function drag(c, m0, m1, { up = true, extra = {} } = {}) {
  const x = xIn(c);
  pointer(c, 'pointerdown', x, yAt(c, m0), extra);
  for (let i = 1; i <= 4; i++) pointer(c, 'pointermove', x, yAt(c, m0 + ((m1 - m0) * i) / 4), extra);
  if (up) release(c, m1);
}
function release(c, m) {
  const x = xIn(c), y = yAt(c, m);
  pointer(c, 'pointerup', x, y);
  c.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, detail: 1, bubbles: true, cancelable: true }));
}
function form() {
  const s = sheets();
  assert.equal(s.length, 1, `one sheet open, not ${s.length}`);
  const f = s[0].querySelector('form');
  return f && { f, sd: f.elements.sd.value, st: f.elements.st.value, ed: f.elements.ed.value, et: f.elements.et.value };
}
async function closeAll() {
  key('Escape');
  for (const d of document.querySelectorAll('sol-sheet, sol-dialog')) d.close();
  // A dialog's close event (which removes it) comes in a later task: wait until they're gone.
  for (let i = 0; i < 50 && document.querySelector('sol-sheet, sol-dialog'); i++) await tick(10);
  await tick(10);
}
function menuLabels() {
  return [...document.querySelectorAll('.menu [role="menuitem"]')].map((b) => b.textContent.trim());
}
function rightClick(el, x, y) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('contextmenu', { clientX: x ?? r.left + 4, clientY: y ?? r.top + 4, button: 2, bubbles: true, cancelable: true }));
}

test('the app drew the desktop week from the synthetic snapshot', () => {
  assert.ok(!matchMedia('(max-width: 760px)').matches, 'the suite needs a desktop-width window');
  assert.equal(document.querySelectorAll('.g-col').length, 7);
  assert.ok(chip('a') && chip('b'), 'both events drawn');
});

test('dragging down previews a snapped range and opens the New Event sheet prefilled; only Add calls calendar.add', async () => {
  const c = col('2026-03-04');
  drag(c, 9 * 60 + 10, 10 * 60 + 20, { up: false });
  const p = c.querySelector('.drag-preview');
  assert.ok(p, 'a preview while dragging');
  assert.ok(/–/.test(p.textContent), 'the preview shows start and end: ' + p.textContent);
  assert.equal(adds().length, 0);
  release(c, 10 * 60 + 20);
  assert.ok(!$('.drag-preview'), 'the preview is gone');
  const f = form();
  assert.deepEqual([f.sd, f.st, f.ed, f.et], ['2026-03-04', '09:00', '2026-03-04', '10:30']);
  assert.equal(adds().length, 0, 'opening the sheet adds nothing');
  f.f.elements.title.value = 'Planning';
  f.f.requestSubmit();
  await tick(20);
  assert.equal(adds().length, 1);
  const [, args] = adds()[0];
  assert.deepEqual([args.title, args.start, args.end, args.calendar], ['Planning', '2026-03-04T09:00', '2026-03-04T10:30', 'home']);
  await closeAll();
});

test('a reverse drag gives the same kind of range', async () => {
  const c = col('2026-03-05');
  drag(c, 11 * 60 + 50, 10 * 60 + 5);
  const f = form();
  assert.deepEqual([f.st, f.et], ['10:00', '12:00']);
  await closeAll();
  assert.equal(adds().length, 1, 'cancelling the sheet adds nothing');
});

test('a small movement stays a click with the old behaviour', async () => {
  const c = col('2026-03-05');
  const x = xIn(c), y = yAt(c, 15 * 60 + 10);
  pointer(c, 'pointerdown', x, y);
  pointer(c, 'pointermove', x + 2, y + 1);
  assert.ok(!c.querySelector('.drag-preview'), 'no preview for a jitter');
  pointer(c, 'pointerup', x + 2, y + 1);
  c.dispatchEvent(new MouseEvent('click', { clientX: x + 2, clientY: y + 1, detail: 1, bubbles: true, cancelable: true }));
  const f = form();
  assert.deepEqual([f.st, f.et], ['15:00', '16:00'], 'a click makes a one-hour event in its slot, as before');
  await closeAll();
});

test('a drag past the bottom stops at midnight', async () => {
  const c = col('2026-03-04');
  drag(c, 23 * 60 + 10, 25 * 60);
  const f = form();
  assert.deepEqual([f.sd, f.st, f.ed, f.et], ['2026-03-04', '23:00', '2026-03-05', '00:00']);
  await closeAll();
});

test('a drag on a DST day keeps wall-clock times', async () => {
  const c = col('2026-03-08');
  drag(c, 9 * 60 + 10, 10 * 60 + 40);
  const f = form();
  assert.deepEqual([f.sd, f.st, f.ed, f.et], ['2026-03-08', '09:00', '2026-03-08', '11:00']);
  await closeAll();
});

test('overlapping events share the column and a press on an event never starts a drag', async () => {
  const a = chip('a'), b = chip('b');
  assert.equal(getComputedStyle(a).getPropertyValue('--l').trim(), '0');
  assert.equal(getComputedStyle(b).getPropertyValue('--l').trim(), '0.5');
  const x = a.getBoundingClientRect().left + 6, y = a.getBoundingClientRect().top + 6;
  pointer(a, 'pointerdown', x, y);
  pointer(a, 'pointermove', x, y + 60);
  assert.ok(!$('.drag-preview'), 'no preview from an event card');
  pointer(a, 'pointerup', x, y + 60);
  await closeAll();
});

test('read-only events offer Open only; writable ones Edit and Delete', async () => {
  rightClick(chip('b'));
  assert.deepEqual(menuLabels(), ['Open']);
  key('Escape');
  assert.equal(menuLabels().length, 0, 'Escape closes the menu');
  rightClick(chip('a'));
  assert.deepEqual(menuLabels(), ['Edit Event', 'Delete Event…']);
  [...document.querySelectorAll('.menu [role="menuitem"]')].find((m) => m.textContent.includes('Delete')).click();
  await tick(10);
  const dlg = $('sol-dialog');
  assert.ok(dlg && /Standup/.test(dlg.textContent), 'the confirmation names the event');
  dlg.querySelector('[data-v=""]').click();
  await tick(20);
  assert.ok(!fake.calls.some(([n]) => n === 'calendar.delete'), 'Cancel deletes nothing');
  await closeAll();
});

test('right-click on a blank slot creates there; editable fields keep the browser menu', async () => {
  const c = col('2026-03-06');
  rightClick(c, xIn(c), yAt(c, 14 * 60 + 40));
  assert.equal(menuLabels().length, 1);
  assert.ok(/^New Event at/.test(menuLabels()[0]));
  document.querySelector('.menu [role="menuitem"]').click();
  await tick(10);
  const f = form();
  assert.deepEqual([f.sd, f.st, f.et], ['2026-03-06', '14:30', '15:30']);
  const ev = new MouseEvent('contextmenu', { clientX: 10, clientY: 10, bubbles: true, cancelable: true });
  f.f.elements.title.dispatchEvent(ev);
  assert.ok(!ev.defaultPrevented, 'the title field keeps its own menu');
  await closeAll();
});

test('Escape, pointercancel and navigation cancel a drag and create nothing', async () => {
  const c = col('2026-03-04');
  $('#today').focus();
  drag(c, 13 * 60, 14 * 60 + 20, { up: false });
  assert.ok(c.querySelector('.drag-preview'));
  key('Escape');
  assert.ok(!c.querySelector('.drag-preview'), 'Escape removes the preview');
  assert.equal(document.activeElement, $('#today'), 'focus stays where it was');
  release(c, 14 * 60 + 20);
  assert.equal(sheets().length, 0, 'letting go after Escape opens nothing');

  drag(c, 13 * 60, 14 * 60 + 20, { up: false });
  pointer(c, 'pointercancel', xIn(c), yAt(c, 14 * 60));
  assert.ok(!c.querySelector('.drag-preview'), 'pointercancel removes the preview');
  assert.equal(sheets().length, 0);

  drag(c, 13 * 60, 14 * 60 + 20, { up: false });
  $('#next').click();
  assert.ok(!$('.drag-preview'), 'navigating removes the preview');
  pointer(document.body, 'pointerup', 10, 10);
  assert.equal(sheets().length, 0);
  $('#prev').click();
  await tick(20);
  assert.ok(col('2026-03-04'), 'back on the week');
  assert.equal(adds().length, 1);
});

test('focus goes back to the event after its sheet closes, even when the grid was redrawn', async () => {
  rightClick(chip('a'));
  [...document.querySelectorAll('.menu [role="menuitem"]')].find((m) => m.textContent.includes('Edit')).click();
  await tick(10);
  assert.equal(sheets().length, 1);
  rev++; fake.listeners.forEach((f) => f({ type: 'entry' }));
  await tick(150); // the change event's short debounce, then a fresh read that redraws the grid
  for (const d of sheets()) d.close();
  await tick(20);
  assert.equal(document.activeElement?.dataset?.occ, 'a');
});

test('a redraw during a drag waits for the gesture; the drag still opens the right sheet', async () => {
  const c = col('2026-03-05');
  const reads = fake.calls.filter(([n]) => n === 'calendar.snapshot').length;
  drag(c, 8 * 60 + 5, 9 * 60 + 35, { up: false });
  rev++; fake.listeners.forEach((f) => f({ type: 'entry' }));
  await tick(150);
  assert.ok(fake.calls.filter(([n]) => n === 'calendar.snapshot').length > reads, 'fresh data was read');
  assert.ok(c.isConnected && c.querySelector('.drag-preview'), 'the column and preview survive');
  release(c, 9 * 60 + 35);
  const f = form();
  assert.deepEqual([f.st, f.et], ['08:00', '10:00']);
  assert.ok(!c.isConnected, 'the grid redrew once the gesture ended');
  await closeAll();
});
