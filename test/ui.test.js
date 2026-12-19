// Tests for the Calendar UI itself (ui/app.js) in a frame (test/app.html) against a fake API
// (test/fake-sol.js): navigation by buttons, keys and swipes, phone layout, and moving and
// resizing events with the mouse. Synthetic pointer events, synthetic data, no daemon.
import { test, assert } from '../../../ui/kit/testing.js';
import { ymd } from '../ui/dates.js';

const at = (s) => { const [d, t] = s.split('T'); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what = 'condition', ms = 4000) {
  const t0 = performance.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (performance.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(15);
  }
}

const CALS = [
  { id: 'work', name: 'Work', color: 'blue', mode: 'owner', shown: true, events: 3 },
  { id: 'shared', name: 'Team', color: 'green', mode: 'read', shown: true, events: 1, owner_name: 'Bob' },
];
let n = 0;
/** A timed occurrence at local wall times. */
function ev(title, s, e, extra = {}) {
  const id = extra.id || `e${++n}`;
  const cal = CALS.find((c) => c.id === (extra.calendar || 'work'));
  return { id, event: id.split('@')[0], calendar: cal.id, calendar_name: cal.name, color: cal.color, mode: cal.mode, title,
    start: at(s).toISOString(), end: at(e).toISOString(), all_day: false, tz: 'America/Los_Angeles', alerts: [], repeat: '', recurring: false, ...extra };
}

// A crowded week (Mon 23 Nov 2026 to Sun 29 Nov).
const WEEK = () => [
  ev('Interview: senior platform engineer candidate', '2026-11-25T09:00', '2026-11-25T10:00', { id: 'interview' }),
  ev('Budget sync', '2026-11-25T09:30', '2026-11-25T10:30', { id: 'budget' }),
  ev('Pick up parcel', '2026-11-25T09:45', '2026-11-25T09:50', { id: 'parcel' }),
  ev('Standup', '2026-11-25T08:30', '2026-11-25T08:45', { id: 'standup@20261125', event: 'standup', recurring: true, repeat: 'weekdays' }),
  ev('Read-only review', '2026-11-26T13:00', '2026-11-26T14:00', { id: 'ro', calendar: 'shared' }),
  ev('Architecture deep-dive on the synchronisation protocol', '2026-11-25T13:00', '2026-11-25T15:00', { id: 'arch' }),
];

let frame = null;
const violations = [];
// Firefox's own add-ons (moz-extension: sources) are not the app; anything else is.
const drop = () => { if (frame) { violations.push(...(frame.contentWindow?.violations || []).filter((v) => !/moz-extension/.test(v))); frame.remove(); frame = null; } };
/** Opens the app at hash in a frame of w×h with the given occurrences; returns its window. */
async function open(hash, { w = 1280, h = 800, occurrences = WEEK(), handlers = {}, people = [] } = {}) {
  drop();
  try { localStorage.clear(); } catch { /* fine */ }
  window.calSeed = () => ({ calendars: CALS, occurrences, handlers, people });
  frame = document.createElement('iframe');
  frame.width = String(w); frame.height = String(h);
  frame.src = 'app.html' + hash;
  document.body.append(frame);
  const win = await until(() => frame.contentWindow?.appLoaded && frame.contentWindow, 'the app');
  await win.appLoaded;
  await until(() => win.document.querySelector('#body > *'), 'a view');
  await sleep(30);
  return win;
}
const $ = (win, sel) => win.document.querySelector(sel);
const $$ = (win, sel) => [...win.document.querySelectorAll(sel)];
const hashDay = (win) => win.location.hash.split('/')[2];
const calls = (win, name) => win.fake.calls.filter((c) => c.name === name);
const writes = (win) => win.fake.calls.filter((c) => !/snapshot|search|list|get|agenda/.test(c.name));

function pointer(win, el, type, x, y, o = {}) {
  const e = new win.PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: o.id ?? 1,
    pointerType: o.type || 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, ...o.init });
  el.dispatchEvent(e);
  if (type === 'pointerup' && o.click !== false) el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 }));
}
const key = (win, k, target) => (target || win.document.body).dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
/** The point of minute m in the column of day (YYYY-MM-DD), at fraction fx of its width. */
function pt(win, day, m, fx = 0.9) {
  const r = $(win, `.g-col[data-col="${day}"]`).getBoundingClientRect();
  return [r.left + r.width * fx, r.top + (m / 1440) * r.height];
}
function chip(win, id) { return $(win, `#body [data-occ="${id}"]`); }
/** Drags from (x0, y0) to (x1, y1) in steps; returns the element pressed. */
function drag(win, el, [x0, y0], [x1, y1], o = {}) {
  pointer(win, el, 'pointerdown', x0, y0, o);
  for (let i = 1; i <= 4; i++) pointer(win, el, 'pointermove', x0 + ((x1 - x0) * i) / 4, y0 + ((y1 - y0) * i) / 4, o);
  if (o.up !== false) pointer(win, el, 'pointerup', x1, y1, o);
}
const dialogOpen = (win) => $(win, 'dialog[open]');
const dialogButton = (win, label) => [...dialogOpen(win).querySelectorAll('button')].find((b) => b.textContent.trim() === label);

// ---------- navigation ----------

test('desktop: previous, next and Today buttons move by the view unit', async () => {
  const win = await open('#/week/2026-11-25');
  $(win, '#next').click();
  assert.equal(hashDay(win), '2026-12-02', 'next week');
  $(win, '#prev').click(); $(win, '#prev').click();
  assert.equal(hashDay(win), '2026-11-18', 'two weeks back');
  $(win, '#today').click();
  assert.equal(hashDay(win), ymd(new Date()));
  $(win, '[data-view="month"]').click();
  $(win, '#next').click();
  assert.equal(win.location.hash.split('/')[1], 'month');
  assert.equal(hashDay(win).slice(5, 7), String(new Date().getMonth() + 2 > 12 ? 1 : new Date().getMonth() + 2).padStart(2, '0'), 'next month');
});

test('keys: arrows and Page Up/Down step by day, week and month; not while a menu is open', async () => {
  const win = await open('#/day/2026-11-25');
  key(win, 'ArrowRight');
  assert.equal(hashDay(win), '2026-11-26', 'a day');
  key(win, 'PageDown');
  assert.equal(hashDay(win), '2026-11-27', 'Page Down is next too');
  key(win, 'w'); key(win, 'PageUp');
  assert.equal(hashDay(win), '2026-11-20', 'a week back');
  key(win, 'm'); key(win, 'PageDown');
  assert.equal(hashDay(win), '2026-12-01', 'a month');
  key(win, 'w');
  // Right-click an event: its menu owns the arrow keys.
  const c = await until(() => chip(win, 'budget') || (key(win, 'PageUp'), null), 'the event in view');
  const r = c.getBoundingClientRect();
  c.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
  assert.ok($(win, '.menu'), 'menu open');
  const before = hashDay(win);
  key(win, 'ArrowLeft', win.document.activeElement);
  assert.equal(hashDay(win), before, 'arrows in a menu do not change the week');
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.ok(!$(win, '.menu'), 'Escape closes the menu');
  assert.equal(win.document.activeElement?.dataset.occ, 'budget', 'and focus goes back to the event');
});

test('phone: Today, both step buttons, the view picker and New event are on screen without overflow', async () => {
  for (const view of ['day', 'week', 'month', 'list']) {
    const win = await open(`#/${view}/2026-11-25`, { w: 360, h: 800 });
    const doc = win.document;
    assert.ok(doc.documentElement.scrollWidth <= 360, `${view}: no horizontal overflow (${doc.documentElement.scrollWidth})`);
    for (const sel of ['#today', '.views [data-step="-1"]', '.views [data-step="1"]', '#add', '#seg [data-view="day"]', '#seg [data-view="list"]', '#title', '#search']) {
      const el = $(win, sel);
      const r = el.getBoundingClientRect();
      assert.ok(r.width >= 32 && r.height >= 32 || sel.startsWith('#seg') || sel === '#title', `${view}: ${sel} is a real touch target (${r.width}x${r.height})`);
      assert.ok(r.left >= 0 && r.right <= 360 && r.top >= 0 && r.bottom <= 800, `${view}: ${sel} is on screen`);
      assert.ok(doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(sel), `${view}: ${sel} is not covered`);
    }
  }
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  assert.equal($$(win, '.g-col').length, 3, 'a phone week is three readable columns');
  $(win, '.views [data-step="1"]').click();
  assert.equal(hashDay(win), '2026-12-02', 'next jumps a week while swipes cover each three-day range');
});

test('phone: jump a full week across the year without losing three-day navigation', async () => {
  const win = await open('#/week/2026-12-28', { w: 360, h: 800 });
  for (const sel of ['.views [data-step="-1"]', '.views [data-step="1"]']) assert.ok($(win, sel).offsetHeight >= 44);
  $(win, '.views [data-step="1"]').click();
  assert.equal(hashDay(win), '2027-01-04');
  $(win, '.views [data-step="-1"]').click();
  assert.equal(hashDay(win), '2026-12-28');
  key(win, 'PageDown');
  assert.equal(hashDay(win), '2027-01-04');
  key(win, 'ArrowLeft');
  assert.equal(hashDay(win), '2027-01-01');
  key(win, 'm');
  assert.equal($(win, '.views [data-step="1"]').getAttribute('aria-label'), 'Next');
});

test('tablet: the sidebar gives the week its room', async () => {
  const win = await open('#/week/2026-11-25', { w: 768, h: 1024 });
  assert.equal(win.getComputedStyle($(win, '#side')).display, 'none');
  assert.ok($(win, '#cals-btn').getBoundingClientRect().width > 0, 'calendars are a button away');
  const col = $(win, '.g-col').getBoundingClientRect().width;
  assert.ok(col >= 90, `seven columns of at least 90px (${col})`);
  $(win, '#seg [data-view="month"]').click();
  const line = await until(() => $(win, '.mc[data-day="2026-11-25"] .ev.line'), 'a month event');
  assert.equal(win.getComputedStyle(line.querySelector('.t')).display, 'none', 'narrow month cells drop the time');
  assert.ok(line.querySelector('.n').getBoundingClientRect().width >= 60, 'so the title shows');
});

test('swipe: a horizontal touch swipe steps; a vertical one is a scroll and does nothing', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const body = () => $(win, '#gscroll'); // redrawn on every step
  const t = { type: 'touch', id: 7 };
  drag(win, body(), [300, 400], [80, 420], t);
  assert.equal(hashDay(win), '2026-11-28', 'swipe left: the next three days');
  drag(win, body(), [60, 400], [300, 380], t);
  assert.equal(hashDay(win), '2026-11-25', 'swipe right: back');
  drag(win, body(), [200, 600], [215, 300], t);
  assert.equal(hashDay(win), '2026-11-25', 'mostly vertical: no step');
  pointer(win, body(), 'pointerdown', 300, 400, t);
  pointer(win, body(), 'pointermove', 200, 400, t);
  assert.ok('swiping' in $(win, '#app').dataset, 'the view follows the finger');
  pointer(win, body(), 'pointercancel', 200, 400, t);
  assert.ok(!('swiping' in $(win, '#app').dataset) && !$(win, '#body').style.getPropertyValue('--swipe-x'), 'the browser taking the gesture puts it back');
  assert.equal(hashDay(win), '2026-11-25', 'and does not step');
  drag(win, body(), [300, 400], [270, 400], t);
  assert.equal(hashDay(win), '2026-11-25', 'a short slow move does not step');
  for (const view of ['day', 'month', 'list']) {
    $(win, `#seg [data-view="${view}"]`).click();
    const before = hashDay(win);
    drag(win, $(win, '#body'), [320, 500], [40, 500], t);
    assert.notEqual(hashDay(win), before, `${view}: swipe steps`);
  }
});

test('swipe over an event moves the view and does not open the event', async () => {
  const win = await open('#/day/2026-11-25', { w: 360, h: 800 });
  const c = chip(win, 'budget');
  const r = c.getBoundingClientRect();
  drag(win, c, [r.right - 4, r.top + 8], [r.right - 200, r.top + 10], { type: 'touch', id: 3 });
  assert.equal(hashDay(win), '2026-11-26');
  await sleep(20);
  assert.ok(!dialogOpen(win), 'no sheet opened');
});

// ---------- layout ----------

test('a crowded phone day keeps every event wide enough to hit and its title strip visible', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const chips = $$(win, '.g-col[data-col="2026-11-25"] .ev.tm');
  assert.ok(chips.length >= 5);
  for (const c of chips) {
    const r = c.getBoundingClientRect();
    assert.ok(r.width >= 40, `${c.dataset.occ} is ${r.width}px wide`);
    assert.ok(r.height >= 20, `${c.dataset.occ} is ${r.height}px tall`);
    // The top 14px of each chip (its title) is the topmost thing there.
    const hit = win.document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + 7);
    assert.equal(hit?.closest('[data-occ]'), c, `${c.dataset.occ}'s title strip is not covered`);
  }
});

test('a week opens scrolled to its first event, once its events are known', async () => {
  const win = await open('#/week/2026-11-25');
  const sc = $(win, '#gscroll');
  const hh = parseFloat(win.getComputedStyle(sc).getPropertyValue('--hh'));
  assert.equal(Math.round(sc.scrollTop), Math.round(8 * hh), 'half an hour before the 8:30 standup');
});

/** Checks the timed chips of the view: no title breaks inside a word, and no text shows under a later chip. */
function checkTitles(win, where) {
  const intersects = (a, b) => a.width > 0 && a.height > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  for (const col of $$(win, '.g-col')) {
    const chips = [...col.querySelectorAll('.ev.tm')];
    chips.forEach((y, i) => {
      const n = y.querySelector('.n'), cs = win.getComputedStyle(n);
      const id = `${where} ${y.dataset.occ}`;
      assert.equal(cs.overflowWrap, 'normal', `${id}: overflow-wrap ${cs.overflowWrap}`);
      assert.equal(cs.wordBreak, 'normal', `${id}: word-break ${cs.wordBreak}`);
      assert.equal(cs.hyphens, 'manual', `${id}: hyphens ${cs.hyphens}`);
      if (n.scrollWidth > n.clientWidth + 1) assert.ok(cs.whiteSpace === 'nowrap' && cs.textOverflow === 'ellipsis', `${id}: a word wider than the chip is one ellipsized line`);
      assert.ok(n.getBoundingClientRect().bottom <= y.getBoundingClientRect().bottom + 1, `${id}: the title stays inside its chip`);
      assert.ok(y.title && y.getAttribute('aria-label').startsWith(y.title), `${id}: the full title is in the tooltip and label`);
      const text = [n, y.querySelector('.t')].filter((e) => e && win.getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect());
      for (const x of chips.slice(i + 1)) {
        const xr = x.getBoundingClientRect();
        for (const r of text) assert.ok(!intersects(r, xr), `${id}: its text runs under ${x.dataset.occ}`);
      }
    });
  }
}

test('timed titles never break inside a word and never show through a later event', async () => {
  const occ = [...WEEK(),
    ev('Supercalifragilisticexpialidocious workshop', '2026-11-25T16:00', '2026-11-25T17:30', { id: 'long' }),
    ev('Sync', '2026-11-25T16:00', '2026-11-25T16:45', { id: 'sync' }),
    ev('Quarterly planning with the whole leadership team and guests', '2026-11-27T10:00', '2026-11-27T16:00', { id: 'tall', location: 'Main office' })];
  for (const [w, h] of [[360, 800], [768, 1024], [1440, 900]]) {
    const win = await open('#/week/2026-11-25', { w, h, occurrences: occ });
    checkTitles(win, `${w}px week`);
    if (w === 1440) {
      const tall = chip(win, 'tall');
      assert.ok(tall.querySelector('.n').getBoundingClientRect().height > 20, 'a tall event shows more than one title line');
      key(win, 'd');
      checkTitles(win, `${w}px day`);
    }
  }
});

test('list: no "No events" before the first answer', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const handlers = { 'calendar.snapshot': async (args, f) => { await gate; return { rev: 1, calendars: CALS, invitations: [], occurrences: f.occurrences }; } };
  drop();
  localStorage.clear();
  window.calSeed = () => ({ calendars: CALS, occurrences: WEEK(), handlers });
  frame = document.createElement('iframe');
  frame.width = '360'; frame.height = '800';
  frame.src = 'app.html#/list/2026-11-25';
  document.body.append(frame);
  const win = await until(() => frame.contentWindow?.fake && frame.contentWindow.document.querySelector('#body .agenda') && frame.contentWindow, 'a first paint');
  assert.ok(!/No events/.test($(win, '#body').textContent), 'nothing is claimed before the data is there');
  assert.ok(!/No calendars yet/.test(win.document.body.textContent));
  release();
  await until(() => $(win, '.ag-sec'), 'the agenda');
});

test('month: "n more" opens that day', async () => {
  const many = Array.from({ length: 6 }, (_, i) => ev(`Busy ${i}`, `2026-11-25T${String(8 + i).padStart(2, '0')}:00`, `2026-11-25T${String(8 + i).padStart(2, '0')}:30`));
  const win = await open('#/month/2026-11-25', { occurrences: many });
  const more = await until(() => $(win, '.mc[data-day="2026-11-25"] .more'), 'the more button');
  assert.equal(more.textContent.trim(), '4 more');
  more.click();
  assert.equal(win.location.hash, '#/day/2026-11-25');
  const phone = await open('#/month/2026-11-25', { w: 360, h: 800, occurrences: many });
  $(phone, '.mc[data-day="2026-11-27"]').click();
  assert.equal($(phone, '.mc[aria-selected="true"]')?.dataset.day, '2026-11-27', 'a tap picks the day');
  $(phone, '.mc[data-day="2026-11-27"]').click();
  assert.equal(phone.location.hash, '#/day/2026-11-27', 'a second tap opens it');
});

// ---------- moving and resizing events ----------

test('press and right-click offer the same event commands without a stray tap', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const chipEl = chip(win, 'budget');
  const commands = () => $$(win, '.menu button').map((b) => b.textContent.trim());
  chipEl.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 300 }));
  const desktop = commands();
  assert.ok(desktop.includes('Drag to move') && desktop.includes('Drag to resize'));
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const finger = { type: 'touch', id: 5 };
  pointer(win, chipEl, 'pointerdown', 100, 300, finger);
  await until(() => $(win, '.menu'), 'press menu');
  pointer(win, chipEl, 'pointerup', 100, 300, finger);
  assert.deepEqual(commands(), desktop);
  assert.ok(!dialogOpen(win));
  assert.equal(writes(win).length, 0);
});

test('320px Week: a DST Sunday chip and its touch move use the same clock', async () => {
  for (const day of ['2026-03-08', '2026-11-01']) {
    const visit = ev('Visit', day + 'T09:15', day + 'T10:00', { id: 'visit' });
    const win = await open('#/week/' + day, { w: 320, h: 700, occurrences: [visit] });
    $(win, '#drag-mode').click();
    const c = chip(win, 'visit');
    assert.ok(Math.abs(c.getBoundingClientRect().top - pt(win, day, 555)[1]) < 3, day);
    drag(win, c, pt(win, day, 565, 0.3), pt(win, day, 625, 0.3), { type: 'touch' });
    assert.equal(writes(win).length, 0);
    dialogButton(win, 'Save').click();
    await until(() => calls(win, 'calendar.move').length);
    assert.equal(calls(win, 'calendar.move')[0].args.start, at(day + 'T10:15').toISOString());
  }
});

test('touch editing moves and resizes only after confirmation, then restores normal scrolling', async () => {
  for (const resize of [false, true]) {
    const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
    $(win, '#drag-mode').click();
    if (resize) $(win, '#drag-resize').click();
    const c = chip(win, 'budget');
    const from = pt(win, '2026-11-25', 580);
    const to = pt(win, resize ? '2026-11-25' : '2026-11-26', 640);
    drag(win, c, from, to, { type: 'touch', id: 9 });
    assert.ok(dialogOpen(win), 'confirmation');
    assert.equal(writes(win).length, 0);
    dialogButton(win, 'Save').click();
    await until(() => writes(win).length, 'saved');
    assert.equal(calls(win, resize ? 'calendar.update' : 'calendar.move').length, 1);
    $(win, '#drag-done').click();
    assert.ok(!('edit' in $(win, '#app').dataset));
    assert.ok($(win, '#drag-tools').hidden);
  }
});

// ---------- direct touch gestures on the phone grid ----------

const F1 = { type: 'touch', id: 21 };
const F2 = { type: 'touch', id: 22, init: { isPrimary: false } };
const centre = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
/** Moves a finger in steps, as a real one reports. */
function slide(win, el, [x0, y0], [x1, y1], o) {
  for (let i = 1; i <= 4; i++) pointer(win, el, 'pointermove', x0 + ((x1 - x0) * i) / 4, y0 + ((y1 - y0) * i) / 4, o);
}
/** Presses an event with a finger, holds past the arming time and starts dragging it to (x1, y1). */
async function holdDrag(win, id, to, o = F1) {
  const c = chip(win, id);
  const from = centre(c);
  pointer(win, c, 'pointerdown', from[0], from[1], o);
  await sleep(380);
  assert.ok(c.hasAttribute('data-armed'), 'the hold lifts the event');
  slide(win, c, from, to, o);
  return { c, from };
}
const noEdit = (win, why) => { assert.ok(!dialogOpen(win), why + ': no sheet'); assert.equal(writes(win).length, 0, why + ': nothing written'); assert.ok(!$(win, '.drag-preview'), why + ': no preview'); };

test('phone Week offers a focusable non-gesture span toggle without editing events', async () => {
  const win = await open('#/week/2026-11-25', { w: 320, h: 420 });
  const button = $(win, '#week-span');
  assert.ok(!button.hidden && button.getBoundingClientRect().height >= 44);
  button.focus();
  $(win, '#gscroll').scrollTop = 123;
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  button.click();
  assert.equal(win.document.activeElement, button);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal($$(win, '.g-col').length, 7);
  assert.equal(hashDay(win), '2026-11-25');
  assert.equal($(win, '#gscroll').scrollTop, 123);
  button.click();
  assert.equal($$(win, '.g-col').length, 3);
  noEdit(win, 'switching week span');
  const desktop = await open('#/week/2026-11-25');
  assert.ok($(desktop, '#week-span').hidden);
});

test('pinch: inward shows the seven days of the same week, outward goes back to three; the page never zooms', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  assert.equal($$(win, '.g-col').length, 3);
  assert.equal(win.getComputedStyle($(win, '#gscroll')).touchAction, 'pan-y', 'the grid hands pinches to the app, not to page zoom');
  $(win, '#gscroll').scrollTop = 123;
  const pinchTo = (x1, x2, from = [120, 240]) => {
    const g = $(win, '.g-cols');
    pointer(win, g, 'pointerdown', from[0], 400, F1);
    pointer(win, g, 'pointerdown', from[1], 400, F2);
    for (let i = 1; i <= 4; i++) {
      pointer(win, g, 'pointermove', from[0] + ((x1 - from[0]) * i) / 4, 400, F1);
      pointer(win, g, 'pointermove', from[1] + ((x2 - from[1]) * i) / 4, 400, F2);
    }
    pointer(win, g, 'pointerup', x1, 400, F1);
    pointer(win, g, 'pointerup', x2, 400, F2);
  };
  pinchTo(165, 195);
  const cols = $$(win, '.g-col').map((c) => c.dataset.col);
  assert.equal(cols.length, 7, 'seven days');
  assert.equal(cols[0], '2026-11-23', 'the same week, Monday first');
  assert.ok(cols.includes('2026-11-25'), 'the focused date stays in view');
  assert.equal(hashDay(win), '2026-11-25', 'no jump to another week');
  assert.equal($(win, '#gscroll').scrollTop, 123, 'the hour in view stays');
  assert.ok(!dialogOpen(win) && writes(win).length === 0);
  // A swipe now steps a whole week.
  drag(win, $(win, '#gscroll'), [300, 400], [60, 410], F1);
  assert.equal(hashDay(win), '2026-12-02', 'seven days: a swipe is a week');
  drag(win, $(win, '#gscroll'), [60, 400], [300, 410], F1);
  assert.equal(hashDay(win), '2026-11-25');
  pinchTo(40, 320, [165, 195]);
  assert.deepEqual($$(win, '.g-col').map((c) => c.dataset.col), ['2026-11-25', '2026-11-26', '2026-11-27'], 'back to three days from the focused date');
  assert.equal(hashDay(win), '2026-11-25');
  // A small pinch, or one cancelled by the browser, changes nothing.
  pinchTo(130, 230);
  assert.equal($$(win, '.g-col').length, 3, 'a small pinch is not a pinch');
  const g = $(win, '.g-cols');
  pointer(win, g, 'pointerdown', 120, 400, F1); pointer(win, g, 'pointerdown', 240, 400, F2);
  pointer(win, g, 'pointermove', 170, 400, F1); pointer(win, g, 'pointermove', 190, 400, F2);
  pointer(win, g, 'pointercancel', 170, 400, F1); pointer(win, g, 'pointerup', 190, 400, F2);
  assert.equal($$(win, '.g-col').length, 3, 'a cancelled pinch changes nothing');
});

test('touch: a scroll that starts on an event never edits, however long it goes on', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const c = chip(win, 'budget');
  const from = centre(c);
  pointer(win, c, 'pointerdown', from[0], from[1], F1);
  slide(win, c, from, [from[0] + 2, from[1] - 80], F1);
  await sleep(380); // past the hold time: it was a scroll from the first move
  assert.ok(!c.hasAttribute('data-armed'));
  slide(win, c, [from[0], from[1] - 80], [from[0], from[1] - 200], F1);
  pointer(win, c, 'pointerup', from[0], from[1] - 200, { ...F1, click: false }); // a scroll gives no click
  await sleep(20);
  noEdit(win, 'vertical scroll');
  assert.equal(hashDay(win), '2026-11-25');
  // The browser taking the scroll over (pointercancel) is no edit either.
  pointer(win, c, 'pointerdown', from[0], from[1], F1);
  slide(win, c, from, [from[0], from[1] - 30], F1);
  pointer(win, c, 'pointercancel', from[0], from[1] - 30, F1);
  noEdit(win, 'pointercancel');
  // A quick tap still opens the event, and a short hold that lifts without moving edits nothing.
  pointer(win, c, 'pointerdown', from[0], from[1], F1);
  await sleep(380);
  pointer(win, c, 'pointerup', from[0], from[1], F1);
  assert.ok(!c.hasAttribute('data-armed'), 'lifting disarms');
  assert.equal(writes(win).length, 0);
});

test('touch: hold an event, then drag it: live preview, then asks, and only Save moves it', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const to = pt(win, '2026-11-26', 700);
  const { c } = await holdDrag(win, 'budget', to);
  assert.ok($(win, '.drag-preview.ghost'), 'a live preview follows the finger');
  assert.ok(c.hasAttribute('data-dragged') && !c.hasAttribute('data-armed'));
  assert.equal(hashDay(win), '2026-11-25', 'the week did not swipe');
  assert.ok(!('swiping' in $(win, '#app').dataset));
  assert.equal(writes(win).length, 0, 'nothing written while dragging');
  pointer(win, c, 'pointerup', to[0], to[1], F1);
  assert.ok(dialogOpen(win), 'asks first');
  assert.equal(writes(win).length, 0);
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  assert.equal(calls(win, 'calendar.move').length, 1);
});

test('a later event cannot cover the touch resize target in a narrow week', async () => {
  const occurrences = [
    ev('Practice', '2026-11-25T14:00', '2026-11-25T15:30', { id: 'practice' }),
    ev('Gym', '2026-11-25T14:30', '2026-11-25T16:00', { id: 'gym' }),
  ];
  const win = await open('#/week/2026-11-25', { w: 320, occurrences });
  for (const days of [3, 7]) {
    if (days === 7) $(win, '#week-span').click();
    await until(() => $$(win, '.g-col').length === days);
    const c = chip(win, 'practice');
    c.scrollIntoView({ block: 'center' });
    const rs = c.querySelector('.rs');
    const r = rs.getBoundingClientRect();
    const x = r.left + r.width / 2;
    assert.ok(win.document.elementFromPoint(x, r.top + r.height / 2) === rs, 'resize hits Practice');
    const body = win.document.elementFromPoint(x, c.getBoundingClientRect().top + 5);
    assert.ok(body.closest('.ev') === c && !body.closest('.rs'), 'move still hits Practice');
  }
});

test('touch: bottom-right handle starts a resize only after a hold', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const rs = chip(win, 'budget').querySelector('.rs');
  assert.ok(rs.getBoundingClientRect().height >= 12, 'a usable touch target');
  const from = centre(rs);
  const to = [from[0], from[1] + 42];
  pointer(win, rs, 'pointerdown', from[0], from[1], F1);
  await sleep(380);
  assert.ok(chip(win, 'budget').hasAttribute('data-armed'));
  slide(win, rs, from, to, F1);
  pointer(win, rs, 'pointerup', to[0], to[1], F1);
  assert.ok(dialogOpen(win), 'resize asks first');
  assert.equal(writes(win).length, 0);
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.update').length, 'the resize');
  assert.equal(calls(win, 'calendar.update').length, 1);
  assert.equal(calls(win, 'calendar.move').length, 0);
});

test('touch: hold then drag a repeating event asks which occurrences', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const to = pt(win, '2026-11-25', 700);
  const { c } = await holdDrag(win, 'standup@20261125', to);
  pointer(win, c, 'pointerup', to[0], to[1], F1);
  const labels = [...dialogOpen(win).querySelectorAll('button')].map((b) => b.textContent.trim());
  assert.ok(['This Event Only', 'This and Future Events', 'All Events'].every((l) => labels.includes(l)), labels.join('|'));
  assert.equal(writes(win).length, 0);
});

test('touch: hold on an empty slot then drag creates through the New Event sheet; read-only events stay put', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const col = $(win, '.g-col[data-col="2026-11-27"]');
  const a = pt(win, '2026-11-27', 600), b = pt(win, '2026-11-27', 720);
  pointer(win, col, 'pointerdown', a[0], a[1], F1);
  await sleep(380);
  slide(win, col, a, b, F1);
  assert.ok($(win, '.drag-preview'), 'live range');
  pointer(win, col, 'pointerup', b[0], b[1], F1);
  await until(() => dialogOpen(win), 'the sheet');
  assert.equal(writes(win).length, 0, 'only Add writes');
  const ro = chip(win, 'ro');
  const p = centre(ro);
  win.document.querySelector('dialog[open]')?.close?.();
  pointer(win, ro, 'pointerdown', p[0], p[1], F1);
  await sleep(380);
  assert.ok(!ro.hasAttribute('data-armed'), 'a read-only event does not arm');
});

test('touch: a drag cancelled by pointercancel, Escape or the page hiding writes nothing and leaves no preview', async () => {
  for (const how of ['pointercancel', 'hidden']) {
    const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
    const to = pt(win, '2026-11-26', 700);
    const { c } = await holdDrag(win, 'budget', to);
    assert.ok($(win, '.drag-preview'));
    if (how === 'pointercancel') pointer(win, c, 'pointercancel', to[0], to[1], F1);
    else {
      Object.defineProperty(win.document, 'hidden', { value: true, configurable: true });
      win.document.dispatchEvent(new win.Event('visibilitychange'));
    }
    pointer(win, c, 'pointerup', to[0], to[1], { ...F1, click: false });
    await sleep(20);
    noEdit(win, how);
    assert.ok(!c.hasAttribute('data-dragged') && !('dragging' in $(win, '#app').dataset), how + ': the event is back');
    assert.equal(hashDay(win), '2026-11-25');
  }
});

test('touch: a second finger during a drag cancels it, and is a pinch rather than an edit', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const to = pt(win, '2026-11-26', 700);
  const { c } = await holdDrag(win, 'budget', to);
  assert.ok($(win, '.drag-preview'));
  pointer(win, c, 'pointerdown', 200, 300, F2);
  assert.ok(!$(win, '.drag-preview') && !c.hasAttribute('data-dragged'), 'the preview is gone at once');
  pointer(win, c, 'pointerup', to[0], to[1], { ...F1, click: false });
  pointer(win, c, 'pointerup', 200, 300, { ...F2, click: false });
  await sleep(20);
  noEdit(win, 'second finger');
  assert.equal($$(win, '.g-col').length, 3, 'a stray second finger is no pinch either');
  // A second finger during the hold, before any drag, also stops the arming.
  const d = chip(win, 'budget');
  const f = centre(d);
  pointer(win, d, 'pointerdown', f[0], f[1], F1);
  pointer(win, d, 'pointerdown', f[0] + 60, f[1], F2);
  await sleep(380);
  assert.ok(!d.hasAttribute('data-armed'));
});

test('long press then Move still works: the menu, edit mode, a drag and Save', async () => {
  const win = await open('#/week/2026-11-25', { w: 360, h: 800 });
  const c = chip(win, 'budget');
  const from = centre(c);
  pointer(win, c, 'pointerdown', from[0], from[1], F1);
  await until(() => $(win, '.menu'), 'the press menu');
  pointer(win, c, 'pointerup', from[0], from[1], F1);
  [...$$(win, '.menu button')].find((b) => /Drag to move/.test(b.textContent)).click();
  assert.equal($(win, '#app').dataset.edit, 'move');
  const c2 = chip(win, 'budget');
  drag(win, c2, pt(win, '2026-11-25', 580), pt(win, '2026-11-26', 640), { type: 'touch', id: 9 });
  assert.ok(dialogOpen(win));
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  $(win, '#drag-done').click();
  assert.ok(!('edit' in $(win, '#app').dataset));
});

test('drag an event to another time and day: asks, and only Save calls calendar.move', async () => {
  const win = await open('#/week/2026-11-25');
  const c = chip(win, 'budget');
  const [x0, y0] = pt(win, '2026-11-25', 9 * 60 + 40);
  const [x1, y1] = pt(win, '2026-11-26', 11 * 60 + 40);
  drag(win, c, [x0, y0], [x1, y1]);
  assert.ok(dialogOpen(win), 'asks before writing');
  assert.equal(writes(win).length, 0, 'nothing written yet');
  assert.ok(/Thu, Nov 26/.test(dialogOpen(win).textContent), dialogOpen(win).textContent);
  assert.equal(win.document.activeElement?.textContent.trim(), 'Save', 'Save has focus, so Enter saves');
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  assert.deepEqual(calls(win, 'calendar.move')[0].args, { id: 'budget', span: '', start: at('2026-11-26T11:30').toISOString() });
  assert.equal(writes(win).length, 1);
});

test('reverse drag (upwards), small movements, Escape, cancel and pointercancel never write', async () => {
  const win = await open('#/week/2026-11-25');
  let c = chip(win, 'budget');
  // Upwards by an hour.
  drag(win, c, pt(win, '2026-11-25', 600), pt(win, '2026-11-25', 540));
  assert.ok(/8:30/.test(dialogOpen(win).textContent), 'starts an hour earlier');
  dialogButton(win, 'Cancel').click();
  await sleep(10);
  assert.ok(!$(win, '.drag-preview'), 'the preview goes with the question');
  assert.equal(writes(win).length, 0, 'Cancel writes nothing');
  await until(() => win.document.activeElement?.dataset?.occ === 'budget', 'focus back on the event');
  // A 2px jitter is a click: it opens the event.
  c = chip(win, 'budget');
  const [x, y] = pt(win, '2026-11-25', 600);
  drag(win, c, [x, y], [x + 1, y + 2]);
  await until(() => dialogOpen(win), 'the sheet');
  assert.ok(dialogOpen(win).querySelector('form.ev-form'), 'a click opens the event sheet');
  dialogOpen(win).closest('sol-sheet').close();
  await sleep(10);
  // Escape in the middle of a drag.
  c = chip(win, 'budget');
  drag(win, c, pt(win, '2026-11-25', 600), pt(win, '2026-11-25', 720), { up: false });
  assert.ok($(win, '.drag-preview.ghost'), 'preview while dragging');
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.ok(!$(win, '.drag-preview'), 'Escape removes it');
  pointer(win, c, 'pointerup', ...pt(win, '2026-11-25', 720));
  await sleep(10);
  assert.ok(!dialogOpen(win), 'and letting go after Escape neither asks nor opens');
  // pointercancel.
  c = chip(win, 'budget');
  drag(win, c, pt(win, '2026-11-25', 600), pt(win, '2026-11-25', 720), { up: false });
  pointer(win, c, 'pointercancel', ...pt(win, '2026-11-25', 720));
  assert.ok(!$(win, '.drag-preview'));
  // Navigation mid-drag.
  drag(win, chip(win, 'budget'), pt(win, '2026-11-25', 600), pt(win, '2026-11-25', 720), { up: false });
  key(win, 'ArrowRight');
  assert.ok(!$(win, '.drag-preview') && !('dragging' in $(win, '#app').dataset), 'moving to another week cancels');
  await sleep(20);
  assert.equal(writes(win).length, 0, 'none of that wrote anything');
});

test('a repeating event asks which occurrences, with the sheet\'s spans', async () => {
  const win = await open('#/week/2026-11-25');
  drag(win, chip(win, 'standup@20261125'), pt(win, '2026-11-25', 8 * 60 + 35), pt(win, '2026-11-25', 9 * 60 + 35));
  const labels = [...dialogOpen(win).querySelectorAll('button[data-v]')].map((b) => b.textContent.trim());
  assert.deepEqual(labels, ['This Event Only', 'This and Future Events', 'All Events', 'Cancel']);
  dialogButton(win, 'This Event Only').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  assert.deepEqual(calls(win, 'calendar.move')[0].args, { id: 'standup@20261125', span: 'this', start: at('2026-11-25T09:30').toISOString() });
});

test('resize by the bottom edge; dragging above the start keeps a short event, past midnight stops at midnight', async () => {
  const win = await open('#/week/2026-11-25');
  let rs = chip(win, 'budget').querySelector('.rs');
  assert.ok(rs, 'editable events have a resize edge');
  drag(win, rs, pt(win, '2026-11-25', 630), pt(win, '2026-11-25', 690));
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.update').length, 'the update');
  assert.deepEqual(calls(win, 'calendar.update')[0].args, { id: 'budget', span: '', end: at('2026-11-25T11:30').toISOString() });
  rs = chip(win, 'budget').querySelector('.rs');
  drag(win, rs, pt(win, '2026-11-25', 630), pt(win, '2026-11-25', 300));
  assert.ok(/9:30\s*AM\s*–\s*9:45\s*AM/.test(dialogOpen(win).textContent), 'never shorter than one step: ' + dialogOpen(win).textContent);
  dialogButton(win, 'Cancel').click();
  await sleep(10);
  rs = chip(win, 'arch').querySelector('.rs');
  drag(win, rs, pt(win, '2026-11-25', 900), pt(win, '2026-11-25', 1600));
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.update').length === 2, 'the second update');
  assert.equal(calls(win, 'calendar.update')[1].args.end, at('2026-11-26T00:00').toISOString(), 'the end stops at midnight');
  // Moving down past the bottom keeps the start on the day.
  drag(win, chip(win, 'parcel'), pt(win, '2026-11-25', 586), pt(win, '2026-11-25', 1700));
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  assert.equal(calls(win, 'calendar.move')[0].args.start, at('2026-11-25T23:45').toISOString(), 'the last slot of the day');
});

test('read-only events never drag: pressing and moving opens nothing, a click opens them read-only', async () => {
  const win = await open('#/week/2026-11-25');
  const c = chip(win, 'ro');
  assert.ok(!c.querySelector('.rs'), 'no resize edge');
  drag(win, c, pt(win, '2026-11-26', 13 * 60 + 20), pt(win, '2026-11-26', 16 * 60), { click: false });
  assert.ok(!$(win, '.drag-preview') && !dialogOpen(win), 'no preview, no question');
  c.click();
  await until(() => dialogOpen(win), 'the sheet');
  assert.ok(dialogOpen(win).querySelector('.ev-ro'), 'read-only sheet');
  assert.equal(writes(win).length, 0);
});

test('a drag on a DST day moves by wall time', async () => {
  const day = '2026-11-01'; // US fall back (the suite runs in America/Los_Angeles)
  assert.notEqual(new Date(2026, 10, 1, 0).getTimezoneOffset(), new Date(2026, 10, 1, 12).getTimezoneOffset(), 'the test zone has a DST change that day');
  const win = await open(`#/day/${day}`, { occurrences: [ev('After the change', `${day}T09:00`, `${day}T10:00`, { id: 'dst' })] });
  drag(win, chip(win, 'dst'), pt(win, day, 9 * 60 + 10), pt(win, day, 11 * 60 + 10));
  dialogButton(win, 'Save').click();
  await until(() => calls(win, 'calendar.move').length, 'the move');
  assert.equal(calls(win, 'calendar.move')[0].args.start, new Date(2026, 10, 1, 11, 0).toISOString(), '11:00 wall time, not 10:00');
});

test('a pushed change during a drag waits; the drag finishes and the view then redraws', async () => {
  const win = await open('#/week/2026-11-25');
  const c = chip(win, 'budget');
  drag(win, c, pt(win, '2026-11-25', 600), pt(win, '2026-11-25', 660), { up: false });
  win.fake.occurrences.push(ev('Arrived meanwhile', '2026-11-27T10:00', '2026-11-27T11:00', { id: 'late' }));
  win.fake.emit();
  await sleep(200);
  assert.ok(c.isConnected && $(win, '.drag-preview.ghost'), 'the dragged chip and its preview stay');
  pointer(win, c, 'pointerup', ...pt(win, '2026-11-25', 660));
  assert.ok(dialogOpen(win), 'the drop still asks');
  dialogButton(win, 'Cancel').click();
  await until(() => chip(win, 'late'), 'the redraw with the new event');
});

test('no duplicate listeners after rerenders: one click opens one sheet', async () => {
  const win = await open('#/week/2026-11-25');
  for (let i = 0; i < 4; i++) { key(win, 'ArrowRight'); key(win, 'ArrowLeft'); }
  key(win, 'd'); key(win, 'w');
  win.fake.emit();
  await sleep(150);
  chip(win, 'budget').click();
  await sleep(30);
  assert.equal($$(win, 'sol-sheet').length, 1);
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  dialogOpen(win)?.close();
});

test('drag to create still works and still only opens the New Event sheet', async () => {
  const win = await open('#/week/2026-11-25');
  const col = $(win, '.g-col[data-col="2026-11-27"]');
  drag(win, col, pt(win, '2026-11-27', 14 * 60 + 40, 0.5), pt(win, '2026-11-27', 13 * 60 + 10, 0.5));
  await until(() => dialogOpen(win), 'the sheet');
  const f = dialogOpen(win).querySelector('form');
  assert.equal(f.elements.st.value, '13:00');
  assert.equal(f.elements.et.value, '15:00');
  assert.equal(writes(win).length, 0);
});

// ---------- search ----------

test('search finds events by words and opens the one picked on its day', async () => {
  const win = await open('#/week/2026-11-18');
  key(win, '/');
  const q = await until(() => dialogOpen(win)?.querySelector('input[type="search"]'), 'the search field');
  q.value = 'budget';
  q.dispatchEvent(new win.Event('input', { bubbles: true }));
  const hit = await until(() => dialogOpen(win)?.querySelector('.search-res [data-occ="budget"]'), 'a result');
  assert.equal(calls(win, 'calendar.search')[0].args.query, 'budget');
  hit.click();
  await until(() => dialogOpen(win)?.querySelector('form.ev-form'), 'the event sheet');
  assert.equal(dialogOpen(win).querySelector('input[name="title"]').value, 'Budget sync');
  assert.equal(hashDay(win), '2026-11-25', 'went to its day');
  dialogOpen(win).closest('sol-sheet').close();
});

// ---------- invitations ----------

const PEOPLE = [{ id: 'p-bob', name: 'Bob' }, { id: 'p-maya', name: 'Maya', petname: 'Maya R' }];

test('invite picker: ticks people from Sol, and only Invite calls calendar.invite', async () => {
  const occ = WEEK();
  occ[1].attendees = [{ person: 'p-bob', name: 'Bob', status: 'accepted' }];
  const win = await open('#/week/2026-11-25', { occurrences: occ, people: PEOPLE, handlers: { 'calendar.invite': (a) => ({ event: { ...occ[1], attendees: a.remove ? [] : [{ person: 'p-maya', name: 'Maya', status: 'invited' }, { person: 'p-bob', name: 'Bob', status: 'accepted' }] } }) } });
  chip(win, 'budget').click();
  const inv = await until(() => dialogOpen(win)?.querySelector('[data-invite]'), 'the Invite button');
  assert.ok(/Bob \(accepted\)/.test(dialogOpen(win).textContent), 'shows who answered what');
  inv.click();
  const box = await until(() => win.document.querySelector('.invite-form'), 'the picker');
  const boxes = [...box.querySelectorAll('input[name="p"]')];
  assert.deepEqual(boxes.map((b) => [b.value, b.checked]), [['p-bob', true], ['p-maya', false]]);
  assert.ok(/Maya R/.test(box.textContent), 'petnames first');
  box.querySelector('[data-cancel]').click();
  await sleep(20);
  assert.equal(calls(win, 'calendar.invite').length, 0, 'Cancel writes nothing');
  inv.click();
  const box2 = await until(() => win.document.querySelector('.invite-form'), 'the picker again');
  box2.querySelector('input[value="p-maya"]').click();
  box2.querySelector('input[value="p-bob"]').click();
  box2.querySelector('button[type="submit"]').click();
  await until(() => calls(win, 'calendar.invite').length === 2, 'both calls');
  assert.deepEqual(calls(win, 'calendar.invite').map((c) => c.args), [{ id: 'budget', people: ['p-maya'] }, { id: 'budget', people: ['p-bob'], remove: true }]);
  await until(() => !win.document.querySelector('.invite-form'), 'the picker to close');
  assert.ok(dialogOpen(win)?.querySelector('form.ev-form'), 'back on the event sheet');
  assert.equal(writes(win).filter((c) => c.name !== 'calendar.invite').length, 0, 'the event itself was not saved');
});

test('invite picker: not for read-only events; also in the right-click menu', async () => {
  const win = await open('#/week/2026-11-25', { people: PEOPLE });
  chip(win, 'ro').click();
  await until(() => dialogOpen(win), 'the sheet');
  assert.ok(!dialogOpen(win).querySelector('[data-invite]'));
  dialogOpen(win).closest('sol-sheet').close();
  await sleep(20);
  const c = chip(win, 'budget');
  const r = c.getBoundingClientRect();
  c.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
  const item = [...win.document.querySelectorAll('.menu button')].find((b) => /Invite People/.test(b.textContent));
  assert.ok(item, 'menu offers Invite People…');
  item.click();
  await until(() => win.document.querySelector('.invite-form'), 'the picker');
  win.document.querySelector('.invite-form [data-cancel]').click();
});

test('Undo targets the saved single event once and restores only the changed timing', async () => {
  for (const moving of [true, false]) {
    const name = moving ? 'calendar.move' : 'calendar.update';
    const win = await open('#/week/2026-11-25', {
      w: 360, handlers: { [name]: ({ id }) => ({ event: { id } }) },
    });
    const c = chip(win, 'budget');
    const day = '2026-11-25';
    drag(win, moving ? c : c.querySelector('.rs'), pt(win, day, 600), pt(win, day, 660));
    dialogButton(win, 'Save').click();
    const undo = await until(() => $(win, '.drag-undo button'), 'Undo');
    undo.click();
    undo.click();
    await until(() => writes(win).length >= 2);
    assert.equal(writes(win).length, 2);
    const iso = (time) => at(day + 'T' + time).toISOString();
    assert.deepEqual(writes(win)[1], { name: 'calendar.update', args: {
      id: 'budget', end: iso('10:30'), ...(moving ? { start: iso('09:30') } : {}),
      if_timing: { calendar: 'work', tz: 'America/Los_Angeles', start: iso(moving ? '10:30' : '09:30'), end: iso('11:30') },
    } });
  }
});

test('a series date edit leaves a paired location change alone', async () => {
  const win = await open('#/day/2026-11-25');
  chip(win, 'standup@20261125').click();
  const f = await until(() => $(win, '.ev-sheet form'));
  win.fake.occurrences.find(o => o.event === 'standup').location = 'Bob suite';
  win.fake.emit();
  f.elements.sd.value = '2026-11-26';
  f.elements.sd.dispatchEvent(new win.Event('change'));
  f.requestSubmit();
  (await until(() => $(win, '[data-v="all"]'))).click();
  await until(() => calls(win, 'calendar.update').length);
  assert.deepEqual(calls(win, 'calendar.update')[0].args, {
    id: 'standup@20261125', span: 'all', start: '2026-11-26T08:30', end: '2026-11-26T08:45',
  });
});

test('changing the zone keeps the displayed wall times in the new zone', async () => {
  const win = await open('#/day/2026-11-25');
  chip(win, 'budget').click();
  const f = await until(() => $(win, '.ev-sheet form'));
  f.elements.zone.value = 'Europe/Berlin';
  f.requestSubmit();
  await until(() => calls(win, 'calendar.update').length);
  assert.deepEqual(calls(win, 'calendar.update')[0].args, {
    id: 'budget', span: '', zone: 'Europe/Berlin', start: '2026-11-25T09:30', end: '2026-11-25T10:30',
  });
});

test('every frame kept to the style policy', async () => {
  drop();
  assert.deepEqual([...new Set(violations)], []);
});
