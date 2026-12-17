// Calendar UI. It only calls actions (sol.call) and listens to events; calendars and events live
// in feeds the app folds. A view asks calendar.snapshot for its range in the browser's zone and
// paints at once from the last answer it has (cached per range and in localStorage), then
// refreshes when an event says a feed changed: no polling. Every API value reaches the DOM through
// html`` (escaped); there are no inline styles (CSP): positions are data-var-* custom properties,
// colours are data-color attributes app.css maps to tokens.
import { call, events, people as listPeople, html, raw, render } from '/sol.js';
import { toast, showMenu } from '/kit/kit.js';
import {
  ymd, parseYMD, startOfDay, addDays, sameDay, startOfWeek, monthGrid, viewRange, step, occTimes, onDay, inAllDayRow,
  minutesOf, layoutDay, layoutAllDay, agendaDays, fmtTime, fmtHour, fmtWeekday, fmtDayLong, fmtDayShort, viewTitle, dayLabel, timeLabel,
  ALERTS, ALERTS_ALL_DAY, REPEATS, repeatLabel, alertLabel, deviceZone, wallIn, zoneList, hhmm, daysBetween,
  gridSpan, isDragMove, minuteAtY, dragSpan, atMinute, minLength, occActions,
} from '/dates.js';

const $ = (id) => document.getElementById(id);
const $app = $('app');
const phoneQ = matchMedia('(max-width: 760px)');
const WEEK_START = 1;
const ZONE = deviceZone();
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* optional */ } },
};
const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink', 'brown', 'gray'];
const VIEWS = ['day', 'week', 'month', 'list'];

const state = {
  view: store.get('cal-view', phoneQ.matches ? 'list' : 'week'),
  day: startOfDay(new Date()),
  span: store.get('cal-span', '3') === '7' ? 7 : 3,
  calendars: [], invitations: [], invitationsShown: true, occ: [], rev: -1, key: '',
};
if (!VIEWS.includes(state.view)) state.view = 'week';
const cache = new Map(); // range key → snapshot

const fail = (e) => toast(e?.message || String(e), { kind: 'error' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const calOf = (id) => state.calendars.find((c) => c.id === id);
const writable = () => state.calendars.filter((c) => c.mode !== 'read');
const occOf = (id) => state.occ.find((o) => o.id === id) || state.invitations.find((o) => o.id === id);
const today = () => startOfDay(new Date());
// Phones get a narrow week (a few days from the chosen one) instead of seven unreadable columns.
// A pinch on the grid widens it to the whole week (span 7) and back (span 3).
const compact = () => phoneQ.matches && state.span !== 7;
const curRange = () => viewRange(state.view, state.day, WEEK_START, compact());

// ---------- data ----------

const rangeKey = (r) => ymd(r.from) + '|' + ymd(r.to);

function adopt(snap) {
  state.calendars = snap.calendars || [];
  state.invitations = snap.invitations || [];
  state.invitationsShown = snap.invitations_shown !== false;
  state.occ = snap.occurrences || [];
  state.rev = snap.rev;
}

let asking = null, again = false;
/** Reads the snapshot of the current view's range; calls that arrive meanwhile share one more read. */
async function refresh() {
  if (asking) { again = true; return asking; }
  asking = (async () => {
    const r = curRange();
    const key = rangeKey(r);
    try {
      const snap = await call('calendar.snapshot', { from: ymd(r.from), to: ymd(r.to), zone: ZONE });
      cache.set(key, snap);
      if (cache.size > 12) cache.delete(cache.keys().next().value);
      if (key === rangeKey(curRange()) && (!state.live || snap.rev !== state.rev || key !== state.key)) {
        adopt(snap); state.key = key; state.live = true; draw();
        store.set('cal-cache', JSON.stringify({ key, snap }));
      }
    } catch (e) { fail(e); }
  })();
  await asking;
  asking = null;
  if (again) { again = false; await refresh(); }
}

/** Paints the current range from what is cached at once, then asks for fresh data. */
function show() {
  const key = rangeKey(curRange());
  const c = cache.get(key);
  if (c) { adopt(c); state.key = key; } else { state.occ = []; state.key = ''; }
  draw();
  refresh();
}

/** Runs a write action, then refreshes (dropping other cached ranges, which it may have changed). */
async function act(name, args) {
  try {
    const r = await call(name, args);
    cache.clear(); state.rev = -1;
    await refresh();
    return r;
  } catch (e) { fail(e); cache.clear(); state.rev = -1; await refresh(); return null; }
}

// ---------- drawing ----------

function draw() {
  // A drag in the grid keeps its column: fresh data waits until the gesture ends (endDrag draws).
  if (drag?.moving) { drawLate = true; return; }
  if (drag) endDrag();
  $app.dataset.view = state.view;
  // Phones have room for a short title only: "Nov 2026", or the day.
  $('title').textContent = !phoneQ.matches ? viewTitle(state.view, state.day, WEEK_START)
    : state.view === 'day' ? fmtDayShort(state.day) : new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(state.day);
  for (const b of $('seg').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
  for (const b of document.querySelectorAll('.views [data-step]')) {
    const dir = b.dataset.step === '1' ? 'Next' : 'Previous';
    b.setAttribute('aria-label', state.view === 'week' ? dir + ' week' : dir);
  }
  const spanButton = $('week-span');
  spanButton.hidden = !phoneQ.matches || state.view !== 'week';
  spanButton.setAttribute('aria-pressed', String(state.span === 7));
  $('today').setAttribute('aria-current', String(sameDay(state.day, today())));
  drawSide();
  if (state.view === 'month') drawMonth();
  else if (state.view === 'list') drawList();
  else drawGrid();
}

const visibleOcc = () => state.occ;

function calRow(c, group) {
  return html`<div class="crow" data-item data-cal="${c.id}" data-color="${c.color}">
    <button class="cchk" type="button" role="checkbox" aria-checked="${String(c.shown !== false)}" data-toggle="${c.id}" aria-label="Show ${c.name}"><sol-icon name="check"></sol-icon></button>
    <span class="cname">${c.name}</span>
    ${group === 'shared' && c.owner_name ? html`<span class="cmeta">${c.owner_name}</span>` : ''}
    ${c.shared && c.mode === 'owner' ? html`<span class="cmeta" title="Shared"><sol-icon name="people"></sol-icon></span>` : ''}
    ${c.id === 'invitations' ? '' : html`<button class="ghost icon-btn cmore" type="button" data-calmenu="${c.id}" aria-label="${c.name}: more"><sol-icon name="more"></sol-icon></button>`}
  </div>`;
}

function calendarsView() {
  const mine = state.calendars.filter((c) => c.mode === 'owner');
  const shared = state.calendars.filter((c) => c.mode !== 'owner');
  const inv = state.invitations.length ? [{ id: 'invitations', name: 'Invitations', color: 'gray', shown: state.invitationsShown, mode: 'invite' }] : [];
  return html`
    <h2 class="group-title">My Calendars</h2>
    <div class="list cals">${mine.length ? mine.map((c) => calRow(c, 'mine')) : state.live ? html`<div class="crow muted">No calendars yet</div>` : ''}</div>
    ${shared.length ? html`<h2 class="group-title">Shared with Me</h2><div class="list cals">${shared.map((c) => calRow(c, 'shared'))}</div>` : ''}
    ${inv.length ? html`<h2 class="group-title">Invitations</h2><div class="list cals">${inv.map((c) => calRow(c, 'inv'))}</div>` : ''}`;
}

function miniView() {
  const d = state.day;
  const grid = monthGrid(d.getFullYear(), d.getMonth(), WEEK_START);
  const t = today();
  const busy = new Set();
  for (const o of state.occ) for (const g of grid) if (onDay(o, g)) busy.add(ymd(g));
  return html`<div class="mini-head"><span>${new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(d)}</span>
    <span><button class="ghost icon-btn" type="button" data-mini="-1" aria-label="Previous month"><sol-icon name="back"></sol-icon></button><button class="ghost icon-btn" type="button" data-mini="1" aria-label="Next month"><sol-icon name="chevron"></sol-icon></button></span></div>
    <div class="mini-grid">${grid.slice(0, 7).map((g) => html`<span class="mini-wd">${fmtWeekday(g, 'narrow')}</span>`)}
    ${grid.map((g) => html`<button type="button" class="mini-d" data-goto="${ymd(g)}" ${g.getMonth() !== d.getMonth() ? raw('data-out') : ''} ${sameDay(g, t) ? raw('data-today') : ''} ${sameDay(g, d) ? raw('aria-selected="true"') : ''} ${busy.has(ymd(g)) ? raw('data-busy') : ''}>${g.getDate()}</button>`)}</div>`;
}

function drawSide() {
  render($('cals'), calendarsView());
  render($('mini'), miniView());
}

/** The opening tag of an event button; vars become data-var-* (custom properties, see sol.js render). */
function evChip(o, extra = '', vars = {}) {
  const v = Object.entries(vars).map(([k, x]) => html` data-var-${raw(k)}="${x}"`);
  // The whole title is always in the label and the tooltip, however much of it the chip shows.
  const label = o.all_day ? o.title : `${o.title}, ${timeLabel(o)}${o.location ? `, ${o.location}` : ''}`;
  return html`<button type="button" class="ev ${raw(extra)}" data-occ="${o.id}" data-color="${o.color}" title="${o.title}" aria-label="${label}"${v} ${o.status === 'invited' || o.status === 'tentative' ? raw('data-pending') : ''}>`;
}

// Month: up to three events a day and "n more" (desktop); dots and the chosen day's agenda (phone).
function drawMonth() {
  const d = state.day;
  const grid = monthGrid(d.getFullYear(), d.getMonth(), WEEK_START);
  const t = today();
  const occ = visibleOcc();
  const phone = phoneQ.matches;
  const cells = grid.map((g) => {
    const items = occ.filter((o) => onDay(o, g)).sort((a, b) => (b.all_day - a.all_day) || (occTimes(a).start - occTimes(b).start));
    const shown = items.slice(0, items.length > 3 ? 2 : 3);
    return html`<div class="mc" role="gridcell" data-day="${ymd(g)}" ${g.getMonth() !== d.getMonth() ? raw('data-out') : ''} ${sameDay(g, t) ? raw('data-today') : ''} ${phone && sameDay(g, d) ? raw('aria-selected="true"') : ''}>
      <span class="dn">${g.getDate()}</span>
      ${phone ? html`<span class="dots">${items.slice(0, 3).map((o) => html`<i data-color="${o.color}"></i>`)}</span>`
    : html`${shown.map((o) => html`${evChip(o, o.all_day ? 'bar' : 'line')}${o.all_day ? '' : html`<span class="t">${fmtTime(occTimes(o).start)}</span>`}<span class="n">${o.title}</span></button>`)}
        ${items.length > shown.length ? html`<button type="button" class="more" data-goday="${ymd(g)}">${items.length - shown.length} more</button>` : ''}`}
    </div>`;
  });
  const weeks = grid.length / 7;
  render($('body'), html`<div class="month" data-var-weeks="${weeks}">
    <div class="mh">${grid.slice(0, 7).map((g) => html`<span>${fmtWeekday(g, phone ? 'narrow' : 'short')}</span>`)}</div>
    <div class="mg" role="grid">${cells}</div>
    ${phone ? html`<div class="mday">${dayAgenda(d)}</div>` : ''}
  </div>`);
}

function agendaRow(o, day) {
  return html`${evChip(o, 'row')}<span class="bar-c"></span><span class="r-main"><span class="r-title">${o.title}</span>${o.location ? html`<span class="r-sub">${o.location}</span>` : ''}</span><span class="r-time">${timeLabel(o, day)}</span></button>`;
}

function dayAgenda(d) {
  const items = visibleOcc().filter((o) => onDay(o, d)).sort((a, b) => (b.all_day - a.all_day) || (occTimes(a).start - occTimes(b).start));
  return html`<h2 class="ag-day">${dayLabel(d, today())}</h2>${items.length ? html`<div class="list ag">${items.map((o) => agendaRow(o, d))}</div>` : state.key ? html`<p class="muted ag-none">No events</p>` : ''}`;
}

function drawList() {
  const r = viewRange('list', state.day, WEEK_START);
  const days = agendaDays(visibleOcc(), r.from, r.to);
  const t = today();
  render($('body'), html`<div class="agenda">${days.length ? days.map(({ day, items }) => html`<section class="ag-sec" data-day="${ymd(day)}">
      <h2 class="ag-day ${sameDay(day, t) ? 'is-today' : ''}">${dayLabel(day, t)}</h2>
      <div class="list ag">${items.sort((a, b) => (b.all_day - a.all_day) || (occTimes(a).start - occTimes(b).start)).map((o) => agendaRow(o, day))}</div></section>`)
    : state.key ? html`<div class="empty"><h3>No events</h3><p>Nothing in the next six weeks. Tap + to add one.</p></div>` : ''}</div>`);
}

// Day and week: a time grid with an all-day row, hour lines and a now line.
let scrolledFor = '';
function drawGrid() {
  const { from, days: n } = gridSpan(state.view, state.day, WEEK_START, compact());
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));
  const t = today();
  const occ = visibleOcc();
  const top = occ.filter(inAllDayRow);
  const timed = occ.filter((o) => !inAllDayRow(o));
  const ad = layoutAllDay(top, from, n);
  const now = new Date();
  const phone = phoneQ.matches;
  // Short events are drawn at least about 24px tall so they stay tappable; in narrow columns a
  // later event stacks over an earlier one once a title strip (about 20px) of it shows.
  const hh = parseFloat(getComputedStyle($app).getPropertyValue('--hh')) || 48;
  const minLen = minLength(hh);
  const stack = stacking(n) ? minLength(hh, 20) : 0;
  render($('body'), html`<div class="grid" data-var-days="${n}" data-var-lanes="${Math.max(ad.lanes, 1)}">
    <div class="g-head"><button type="button" id="drag-mode" class="plain" aria-label="Drag events" title="Drag to create, move or resize" aria-pressed="${!!$app.dataset.edit}"><svg class="ico" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/></svg></button>${days.map((d) => html`<button type="button" class="g-day" data-goday="${ymd(d)}" ${sameDay(d, t) ? raw('data-today') : ''}><span class="wd">${fmtWeekday(d, phone && n > 3 ? 'narrow' : 'short')}</span><span class="dn">${d.getDate()}</span></button>`)}</div>
    <div class="g-allday"><span class="g-gut">all-day</span><div class="g-adg">${days.map((d, i) => html`<span class="g-adc" data-var-c="${i + 1}" data-slot-day="${ymd(d)}"></span>`)}
      ${ad.items.map((x) => html`${evChip(x.o, 'ad', { c0: x.c0, c1: x.c1, lane: x.lane })}<span class="n">${x.o.title}</span></button>`)}</div></div>
    <div class="g-scroll" id="gscroll"><div class="g-body">
      <div class="g-hours">${Array.from({ length: 24 }, (_, h) => html`<span class="g-h" data-var-h="${h}">${h ? fmtHour(h) : ''}</span>`)}</div>
      <div class="g-cols">${days.map((d) => html`<div class="g-col" data-col="${ymd(d)}" ${sameDay(d, t) ? raw('data-today') : ''}>
        ${layoutDay(timed.filter((o) => onDay(o, d)), d, minLen, stack).map((x) => html`${evChip(x.o, 'tm' + (x.height < 45 ? ' short' : ''), { t: x.top, len: x.height, l: x.left, w: x.width, in: x.indent, vis: x.vis })}<span class="n">${x.o.title}</span><span class="t">${fmtTime(occTimes(x.o).start)}${x.o.location ? html` · ${x.o.location}` : ''}</span>${canResize(x.o, d) ? html`<span class="rs" aria-hidden="true"></span>` : ''}</button>`)}
        ${sameDay(d, t) ? html`<div class="now" data-var-t="${minutesOf(now)}"></div>` : ''}</div>`)}</div>
    </div></div></div>`);
  fitTitles(hh);
  const sc = $('gscroll');
  const key = state.view + ymd(from);
  if (scrolledFor !== key) {
    // Until the range's events are known this is only a first guess: scroll again when they are.
    if (state.key) scrolledFor = key;
    const hh = parseFloat(getComputedStyle(sc).getPropertyValue('--hh')) || 48;
    const first = timed.filter((o) => days.some((d) => onDay(o, d))).map((o) => minutesOf(occTimes(o).start)).sort((a, b) => a - b)[0];
    const at = Math.min(days.some((d) => sameDay(d, t)) ? minutesOf(now) - 120 : 24 * 60, (first ?? 8 * 60) - 30);
    sc.scrollTop = Math.max(0, Math.min(at, 17 * 60) * hh / 60);
  }
}

/**
 * Fits each timed chip's text to the part of it no later event covers: titles wrap only between
 * words, up to three lines, and are cut with an ellipsis; a word wider than the chip makes the
 * title one ellipsized line; the time and place line goes first when space is short. Reads all
 * chips, then writes, so the browser lays out once.
 */
function fitTitles(hh) {
  const chips = [...$('body').querySelectorAll('.ev.tm')];
  for (const c of chips) { c.dataset.fit = 'measure'; delete c.dataset.notime; }
  const plan = chips.map((c) => {
    const n = c.querySelector('.n');
    const cs = getComputedStyle(n);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
    const pad = parseFloat(getComputedStyle(c).paddingTop) * 2;
    const visible = Math.max(lh, (parseFloat(c.style.getPropertyValue('--vis')) || 0) * hh / 60 - 2 - pad);
    const room = Math.max(1, Math.floor((visible + 1) / lh));
    const natural = Math.max(1, Math.round(n.scrollHeight / lh));
    const tooWide = n.scrollWidth > n.clientWidth + 1;
    if (c.classList.contains('short')) return { c, lines: 1, notime: tooWide || c.clientWidth < 110 };
    const lines = tooWide ? 1 : Math.min(3, room, natural);
    return { c, lines, notime: tooWide || lines < natural || room - lines < 1 };
  });
  for (const { c, lines, notime } of plan) {
    c.dataset.fit = lines > 1 ? 'lines' : 'one';
    c.style.setProperty('--lines', String(lines));
    if (notime) c.dataset.notime = '';
  }
}

/** Whether n day columns are narrow enough (under about 15rem each) to stack overlapping events. */
let stacked = null;
function stacking(n) {
  const w = ($('body').clientWidth || innerWidth) - parseFloat(getComputedStyle($app).getPropertyValue('--gut')) * 16;
  return (stacked = w / n < 240);
}
// A window resize that changes whether columns stack redraws the grid (no other resize matters).
addEventListener('resize', () => {
  if (state.view !== 'day' && state.view !== 'week') return;
  const was = stacked;
  if (stacking(gridSpan(state.view, state.day, WEEK_START, compact()).days) !== was) draw();
});

// The now line moves once a minute: a clock, not a data poll.
(function tick() {
  const n = new Date();
  setTimeout(() => {
    const line = document.querySelector('.now');
    if (line) line.style.setProperty('--t', String(minutesOf(new Date())));
    if (!sameDay(n, new Date())) draw();
    tick();
  }, 60000 - (n.getSeconds() * 1000 + n.getMilliseconds()) + 50);
})();

// ---------- navigation ----------

function go(day, view = state.view) {
  setEdit(null);
  state.day = startOfDay(day);
  if (view !== state.view) { state.view = view; store.set('cal-view', view); }
  history.replaceState(null, '', `#/${state.view}/${ymd(state.day)}`);
  show();
}

/** Deep links: #/<view>[/<YYYY-MM-DD>[/open/<occurrence id>]]. */
function fromHash() {
  setEdit(null);
  const [, view, day, verb, id] = location.hash.split('/');
  if (VIEWS.includes(view)) state.view = view;
  const d = parseYMD(day);
  if (d) state.day = d;
  return verb === 'open' && id ? decodeURIComponent(id) : verb === 'new' ? 'new' : '';
}

const stepBy = (dir) => go(step(state.view, state.day, dir, compact()));
const jumpWeek = (dir) => go(addDays(state.day, 7 * dir));
$('prev').addEventListener('click', () => stepBy(-1));
$('next').addEventListener('click', () => stepBy(1));
$('seg').closest('.views').addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) (state.view === 'week' ? jumpWeek : stepBy)(Number(b.dataset.step)); });
$('today').addEventListener('click', () => go(today()));
$('seg').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) go(state.day, b.dataset.view); });
$('goto').addEventListener('change', (e) => { const d = parseYMD(e.target.value); if (d) go(d); });
function pickDate() { const g = $('goto'); g.value = ymd(state.day); try { g.showPicker(); } catch { g.focus(); } }
$('goto').closest('label').addEventListener('click', (e) => { if (e.target.id !== 'goto') { e.preventDefault(); pickDate(); } });
// The title is the date picker too: on a phone it is the only one, to leave room in the bar.
$('title').addEventListener('click', pickDate);
$('search').addEventListener('click', () => searchSheet());

$('side').addEventListener('click', onSideClick);
async function onSideClick(e) {
  const g = e.target.closest('[data-goto]');
  if (g) { go(parseYMD(g.dataset.goto)); return; }
  const m = e.target.closest('[data-mini]');
  if (m) { const d = new Date(state.day.getFullYear(), state.day.getMonth() + Number(m.dataset.mini), 1); go(d); return; }
  const tg = e.target.closest('[data-toggle]');
  if (tg) { const shown = tg.getAttribute('aria-checked') !== 'true'; tg.setAttribute('aria-checked', String(shown)); await act('calendar.update_calendar', { calendar: tg.dataset.toggle, shown }); return; }
  const cm = e.target.closest('[data-calmenu]');
  if (cm) { calMenu(cm, calOf(cm.dataset.calmenu)); }
}

$('body').addEventListener('click', (e) => {
  const ev = e.target.closest('[data-occ]');
  if (ev) { openEvent(ev.dataset.occ, ev); return; }
  const gd = e.target.closest('[data-goday]');
  if (gd) { go(parseYMD(gd.dataset.goday), 'day'); return; }
  const mc = e.target.closest('.mc');
  if (mc) {
    const d = parseYMD(mc.dataset.day);
    if (phoneQ.matches) {
      if (sameDay(d, state.day)) go(d, 'day');
      else { const moved = rangeKey(viewRange('month', d, WEEK_START)) !== state.key; state.day = d; if (moved) show(); else draw(); }
      return;
    }
    if (e.detail >= 2) newEvent(atHour(d, 9)); else { state.day = d; drawSide(); }
    return;
  }
  const col = e.target.closest('.g-col');
  if (col) { newEvent(slotAt(col, e.clientY)); return; }
  const adc = e.target.closest('[data-slot-day]');
  if (adc) newEvent(parseYMD(adc.dataset.slotDay), true);
});

const atHour = (d, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
/** The start of the grid slot under clientY in a day column. */
function slotAt(col, y) {
  const r = col.getBoundingClientRect();
  const m = minuteAtY(y - r.top, r.height);
  return atMinute(parseYMD(col.dataset.col), dragSpan(m, m).start);
}

// ---------- gestures in the day and week grids ----------
// Pressing on empty grid space and dragging previews a range snapped to the grid's slots; letting
// go opens the usual New Event sheet prefilled, and only its Add calls calendar.add. Pressing on
// an event you may edit and dragging moves it to another time or another day in view; its bottom
// edge changes its end. Letting go asks first (a repeating event asks which occurrences, with the
// sheet's this/following/all) and only Save calls calendar.move or calendar.update. A press that
// barely moves stays a click. Escape, pointercancel, lost capture, blur and navigation cancel.
// A phone opts into dragging before the first touch. The hour gutter stays scrollable.
// Resize uses the whole event so even a short event has a usable handle.
let drag = null, drawLate = false, swallowClick = false, swallowUntilUp = false;
/** Minutes moving and resizing an event snap to. */
const MOVE_SNAP = 15;
const snapBy = (m, n) => Math.round(m / n) * n;

/** Whether the chip of o in the column of day may be dragged to move it: editable, timed and starting that day. */
function canMove(o, day) {
  return !!o && occActions(o).includes('edit') && !inAllDayRow(o) && sameDay(occTimes(o).start, day);
}
/** And to resize it by its bottom edge: it also ends that day (or at the next midnight). */
function canResize(o, day) {
  if (!canMove(o, day)) return false;
  const end = occTimes(o).end;
  return sameDay(end, day) || +end === +addDays(startOfDay(day), 1);
}

function endDrag() {
  const d = drag;
  if (!d) return;
  drag = null;
  d.preview?.remove();
  d.chip?.removeAttribute('data-dragged');
  delete $app.dataset.dragging;
  removeEventListener('keydown', onDragKey, true);
  if (d.moving) swallowUntilUp = true; // the button may still be down: its click must not create
  try { if (d.cap.hasPointerCapture(d.id)) d.cap.releasePointerCapture(d.id); } catch { /* gone */ }
  if (drawLate) { drawLate = false; draw(); }
}
function setEdit(mode) {
  endDrag();
  cancelSwipe();
  if (mode) $app.dataset.edit = mode;
  else delete $app.dataset.edit;
  $('drag-tools').hidden = !mode;
  $('drag-mode')?.setAttribute('aria-pressed', String(!!mode));
  $('drag-move').setAttribute('aria-pressed', String(mode === 'move'));
  $('drag-resize').setAttribute('aria-pressed', String(mode === 'resize'));
}
$('body').addEventListener('click', (e) => {
  if (!e.target.closest('#drag-mode')) return;
  if ($app.dataset.edit) setEdit(null);
  else { setEdit('move'); $('drag-move').focus(); }
});
$('drag-move').addEventListener('click', () => setEdit('move'));
$('drag-resize').addEventListener('click', () => setEdit('resize'));
$('drag-done').addEventListener('click', () => { setEdit(null); $('drag-mode').focus(); });
function onDragKey(e) {
  if (e.key !== 'Escape') return;
  e.preventDefault(); e.stopPropagation();
  endDrag();
}
function dragTo(x, y) {
  const d = drag;
  const r = d.col.getBoundingClientRect();
  if (d.kind === 'create') {
    d.span = dragSpan(d.a, minuteAtY(y - r.top, r.height));
    const { start, end } = d.span;
    d.preview.style.setProperty('--t', String(start));
    d.preview.style.setProperty('--len', String(end - start));
    d.preview.textContent = `${fmtTime(atMinute(d.day, start))} – ${fmtTime(atMinute(d.day, end))}`;
    return;
  }
  const { start, end } = occTimes(d.o);
  const s0 = minutesOf(start);
  const e0 = sameDay(end, d.day) ? minutesOf(end) : 24 * 60;
  const dm = snapBy(minuteAtY(y - r.top, r.height) - d.a, MOVE_SNAP);
  let col = d.col, s = s0, e = e0;
  if (d.kind === 'move') {
    // The column under the pointer (all columns are as wide as the first), clamped to the view.
    const cols = [...$('body').querySelectorAll('.g-col')];
    const f = cols[0].getBoundingClientRect();
    col = cols[Math.max(0, Math.min(cols.length - 1, Math.floor((x - f.left) / f.width)))] || d.col;
    s = Math.max(0, Math.min(24 * 60 - MOVE_SNAP, s0 + dm));
    e = Math.min(24 * 60, s + Math.max(MOVE_SNAP, Math.round((end - start) / 6e4)));
  } else {
    e = Math.max(s0 + MOVE_SNAP, Math.min(24 * 60, e0 + dm));
  }
  const day = parseYMD(col.dataset.col);
  d.to = d.kind === 'move' ? { start: atMinute(day, s) } : { end: atMinute(day, e) };
  d.changed = d.kind === 'move' ? s !== s0 || !sameDay(day, d.day) : e !== e0;
  if (d.preview.parentNode !== col) col.append(d.preview);
  d.preview.style.setProperty('--t', String(s));
  d.preview.style.setProperty('--len', String(e - s));
  d.preview.textContent = `${fmtTime(atMinute(day, s))} – ${fmtTime(atMinute(day, e))}`;
}

/** The drag a press at t (a pointer event or alike) would start in edit mode (or '' for the default), or null. */
function dragFor(t, edit) {
  const chip = t.target.closest('.ev.tm[data-occ]');
  const col = t.target.closest('.g-col');
  if (!col) return null;
  const r = col.getBoundingClientRect();
  const base = { id: t.pointerId, col, day: parseYMD(col.dataset.col), x: t.clientX, y: t.clientY, a: minuteAtY(t.clientY - r.top, r.height), moving: false, preview: null, back: document.activeElement };
  if (chip) {
    const o = occOf(chip.dataset.occ);
    const kind = edit || (t.target.closest('.rs') ? 'resize' : 'move');
    if (!(kind === 'resize' ? canResize(o, base.day) : canMove(o, base.day))) return null; // read-only: a click opens it
    return { ...base, kind, o, chip, cap: chip, back: chip };
  }
  if (edit === 'resize' || t.target !== col || !writable().length) return null; // empty space only
  return { ...base, kind: 'create', cap: col };
}

$('body').addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && !$app.dataset.edit && e.target.closest('.grid') && state.view === 'week' && phoneQ.matches) {
    if (e.isPrimary) touches.clear(); // the first finger of a gesture: any other entry is stale (its element was redrawn)
    touches.set(e.pointerId, e.clientX);
    if (touches.size === 2) { // a second finger: never an edit or a swipe, a pinch
      endDrag(); cancelSwipe(); swallowUntilUp = false;
      const [a, b] = [...touches.values()];
      pinch = { base: Math.abs(a - b), want: 0 };
      return;
    }
    if (touches.size > 2) return;
  }
  endDrag();
  swallowUntilUp = false;
  held = false;
  const edit = $app.dataset.edit;
  if (e.pointerType === 'touch' && (!edit || !e.target.closest('.g-col'))) {
    startSwipe(e);
    // A hold on something editable arms a direct drag (see armDrag).
    if (swipe && !edit && e.isPrimary && e.button === 0 && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) swipe.cand = dragFor(e, '');
    if (swipe?.cand) { const s = swipe; s.arm = setTimeout(() => armDrag(s), ARM_MS); }
    return;
  }
  if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  drag = dragFor(e, edit);
});
$('body').addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, e.clientX);
    if (pinch) { movePinch(); e.preventDefault(); return; }
  }
  if (swipe && e.pointerId === swipe.id) { moveSwipe(e); if (!drag) return; }
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.col.isConnected) { endDrag(); return; }
  if (!drag.moving) {
    if (!isDragMove(e.clientX - drag.x, e.clientY - drag.y)) return;
    drag.moving = true;
    try { drag.cap.setPointerCapture(drag.id); } catch { /* still works without */ }
    getSelection()?.removeAllRanges();
    $app.dataset.dragging = drag.kind;
    drag.preview = document.createElement('div');
    drag.preview.className = drag.kind === 'create' ? 'drag-preview' : 'drag-preview ghost';
    if (drag.o) { drag.preview.dataset.color = drag.o.color; drag.chip.dataset.dragged = ''; }
    drag.preview.setAttribute('aria-hidden', 'true');
    drag.col.append(drag.preview);
    addEventListener('keydown', onDragKey, true);
  }
  e.preventDefault();
  dragTo(e.clientX, e.clientY);
});
$('body').addEventListener('pointerup', (e) => {
  if (touches.delete(e.pointerId) && pinch) { endPinch(true); return; }
  if (swipe && e.pointerId === swipe.id) { endSwipe(e); return; }
  if (swallowUntilUp) { swallowUntilUp = false; swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); }
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  if (!d.moving) { drag = null; return; } // a click: the click handler does what it always did
  dragTo(e.clientX, e.clientY);
  const ghost = d.kind === 'create' ? null : d.preview;
  if (ghost && d.changed) d.preview = null; // stays on screen while asking
  endDrag();
  swallowUntilUp = false; swallowClick = true; setTimeout(() => { swallowClick = false; }, 0);
  if (d.kind === 'create') newEvent(atMinute(d.day, d.span.start), false, atMinute(d.day, d.span.end), d.back);
  else if (d.changed) saveDrag(d, ghost);
});
$('body').addEventListener('pointercancel', (e) => {
  if (touches.delete(e.pointerId) && pinch) endPinch(false);
  if (swipe && e.pointerId === swipe.id) cancelSwipe();
  if (drag && e.pointerId === drag.id) { endDrag(); swallowUntilUp = false; }
});
$('body').addEventListener('lostpointercapture', (e) => { if (drag?.moving && e.pointerId === drag.id && e.target === drag.cap) endDrag(); });
$('body').addEventListener('click', (e) => { if (swallowClick || (held && e.detail !== 0)) { held = false; swallowClick = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Anything that takes the page away mid-gesture drops it: nothing is written, nothing is left half drawn.
function interrupt() { endDrag(); cancelSwipe(); touches.clear(); pinch = null; }
addEventListener('blur', interrupt);
document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
// Once a drag or pinch owns the touch the page must not also scroll or zoom. Only then: a plain
// one-finger touch is left to the browser's scrolling. (Pointer events cannot cancel a pan.)
addEventListener('touchmove', (e) => { if (e.cancelable && (drag?.moving || swipe?.armed || pinch)) e.preventDefault(); }, { passive: false });

// ---------- pinch (two fingers on the phone week) ----------
// Fingers moving together (inward) show all seven days of the week of the focused day; moving
// apart goes back to the three days from it. The change lands when a finger lifts, so the
// fingers' own elements are not replaced mid-gesture.
const touches = new Map(); // pointer id → x, the touches on the grid
let pinch = null;
function movePinch() {
  const [a, b] = [...touches.values()];
  if (pinch.base < 30) return;
  const ratio = Math.abs(a - b) / pinch.base;
  if (ratio <= 0.75) pinch.want = 7;
  else if (ratio >= 1.33) pinch.want = 3;
  else if (ratio > 0.9 && ratio < 1.1) pinch.want = 0;
}
function endPinch(apply) {
  const want = pinch.want;
  pinch = null;
  touches.clear(); // the finger still down may be on an element the redraw replaces
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); // a finger lifting is not a tap
  if (apply && want && want !== state.span) setSpan(want);
}
$('week-span').addEventListener('click', () => {
  if (phoneQ.matches && state.view === 'week' && !$app.dataset.edit && !drag && !pinch) setSpan(state.span === 7 ? 3 : 7);
});
function setSpan(n) {
  const top = $('gscroll')?.scrollTop || 0;
  state.span = n;
  store.set('cal-span', String(n));
  scrolledFor = state.view + ymd(gridSpan(state.view, state.day, WEEK_START, compact()).from); // keep the hour in view
  go(state.day);
  if ($('gscroll')) $('gscroll').scrollTop = top;
}

/** Asks before a dropped move or resize is written; only Save (or a span) calls the action. */
async function saveDrag(d, ghost) {
  const o = d.o;
  const { start, end } = occTimes(o);
  const ns = d.to.start || start;
  const ne = d.to.end || new Date(+ns + (end - start));
  const when = `${fmtDayShort(ns)}, ${fmtTime(ns)} – ${fmtTime(ne)}`;
  const verb = d.kind === 'move' ? 'Move' : 'Change';
  const v = o.recurring
    ? await choose(`${verb} a repeating event`, `“${o.title}” to ${when}`, [['this', 'This Event Only', 'primary'], ['following', 'This and Future Events'], ['all', 'All Events']], d.back)
    : await choose(`${verb} “${o.title}”?`, when, [['save', 'Save', 'primary']], d.back);
  ghost?.remove();
  if (!v) return;
  const id = o.recurring ? o.id : o.event;
  const span = o.recurring ? v : '';
  const moving = d.kind === 'move';
  const result = moving
    ? await act('calendar.move', { id, span, start: ns.toISOString() })
    : await act('calendar.update', { id, span, end: ne.toISOString() });
  if (!result) return;
  document.querySelector('.drag-undo')?.remove();
  // A series edit can split a series or create an override. Restoring times alone
  // would not restore its recurrence structure.
  if (o.recurring || result.event?.id !== id) return;
  const { calendar, tz } = o;
  const if_timing = { calendar, tz, start: ns.toISOString(), end: ne.toISOString() };
  const notice = toast(moving ? 'Event moved' : 'Event resized', { ms: 10000 });
  notice.classList.add('drag-undo');
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.textContent = 'Undo';
  undo.addEventListener('click', async () => {
    notice.remove();
    const args = { id, end: end.toISOString(), if_timing };
    if (moving) args.start = start.toISOString();
    if (await act('calendar.update', args)) toast('Time restored');
  }, { once: true });
  notice.append(undo);
}

// ---------- swipe (touch) ----------
// A horizontal swipe anywhere in the view moves by the view's unit (day, narrow week, week,
// month); the content follows the finger. The body only claims horizontal pans (touch-action:
// pan-y in app.css), so vertical scrolling stays the browser's and cancels the swipe.
let swipe = null, held = false;
/** Pixels a swipe must travel to count, or less when fast. */
const SWIPE_MIN = 60;
function startSwipe(e) {
  cancelSwipe();
  if (!e.isPrimary || e.target.closest('input, textarea, select, [contenteditable]')) return;
  swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, dx: 0, dir: '' };
  // Some WebViews never send contextmenu for buttons. Share the swipe
  // lifetime so a scroll, second finger, redraw or navigation can't open one.
  swipe.timer = setTimeout(() => {
    if (e.target.isConnected && !document.querySelector('dialog[open]')) openCommands(e);
  }, 500);
}
/** How long a finger rests on an editable event or an empty slot before a drag may start, and how far it may then wander. */
const ARM_MS = 300, ARM_SLOP = 8;
/** The hold is long enough: the next real movement drags (the menu still opens at 500 ms if the finger stays put). */
function armDrag(s) {
  if (swipe !== s || s.dir || !s.cand.col.isConnected || document.querySelector('dialog[open]')) return;
  s.armed = true;
  s.mark = s.cand.chip || s.cand.col;
  s.mark.setAttribute('data-armed', '');
  try { navigator.vibrate?.(8); } catch { /* optional */ }
}
function moveSwipe(e) {
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (swipe.armed) {
    if (Math.hypot(dx, dy) <= ARM_SLOP) return;
    const d = swipe.cand;
    cancelSwipe();
    drag = d; // the drag takes over from this very move
    return;
  }
  if (!swipe.dir) {
    if (Math.hypot(dx, dy) < 10) return;
    clearTimeout(swipe.timer); clearTimeout(swipe.arm);
    swipe.dir = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
    if (swipe.dir === 'v') { swipe = null; return; } // a scroll: never fight it
    $app.dataset.swiping = '';
  }
  swipe.dx = dx;
  $('body').style.setProperty('--swipe-x', `${dx}px`);
}
function cancelSwipe() {
  clearTimeout(swipe?.timer); clearTimeout(swipe?.arm);
  swipe?.mark?.removeAttribute('data-armed');
  swipe = null;
  delete $app.dataset.swiping;
  $('body').style.removeProperty('--swipe-x');
}
function endSwipe(e) {
  const s = swipe;
  cancelSwipe();
  if (s.dir !== 'h') return;
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); // not a tap on what is under the finger
  const dx = e.clientX - s.x;
  const fast = Math.abs(dx) > 30 && Math.abs(dx) / Math.max(1, e.timeStamp - s.t) > 0.5;
  if (Math.abs(dx) >= Math.min(SWIPE_MIN, $('body').clientWidth / 4) || fast) stepBy(dx < 0 ? 1 : -1);
}

// ---------- context menus ----------
// Right-click (or the context-menu key) on an event offers what its sheet allows; on a blank slot,
// a new event there. Editable fields and anything else keep the browser's own menu.
function occMenu(o, el) {
  const label = { open: 'Open', edit: 'Edit Event', delete: 'Delete Event…', accepted: 'Accept', tentative: 'Maybe', declined: 'Decline' };
  const run = {
    open: () => eventSheet(o, false, el), edit: () => eventSheet(o, false, el), delete: () => deleteOcc(o, el),
    accepted: () => respond(o, 'accepted'), tentative: () => respond(o, 'tentative'), declined: () => respond(o, 'declined'),
  };
  const items = [];
  const col = el.closest('.g-col');
  const day = col && parseYMD(col.dataset.col);
  for (const k of occActions(o)) {
    if (k === 'delete' && day && canMove(o, day)) {
      items.push({ label: 'Drag to move', onSelect: () => setEdit('move') });
      if (canResize(o, day)) items.push({ label: 'Drag to resize', onSelect: () => setEdit('resize') });
    }
    if (k === 'delete' || (k === 'accepted' && items.length)) items.push({ separator: true });
    if (k === 'delete' && o.mode === 'owner') items.splice(items.length - 1, 0, { label: 'Invite People…', icon: 'people', onSelect: () => invitePicker(o, el) });
    items.push({ label: label[k], icon: k === 'delete' ? 'trash' : k === 'edit' ? 'edit' : undefined, danger: k === 'delete', onSelect: run[k] });
  }
  return items;
}
function menuAt(e) {
  const ev = e.target.closest('[data-occ]');
  if (ev) { const o = occOf(ev.dataset.occ); return o ? occMenu(o, ev) : null; }
  if (!writable().length) return null;
  const col = e.target.closest('.g-col');
  if (col) {
    const at = slotAt(col, e.clientY);
    return [{ label: `New Event at ${fmtTime(at)}`, icon: 'plus', onSelect: () => newEvent(at) },
      { label: 'Drag to create', onSelect: () => setEdit('move') }];
  }
  const adc = e.target.closest('[data-slot-day]');
  if (adc) { const d = parseYMD(adc.dataset.slotDay); return [{ label: 'New All-Day Event', icon: 'plus', onSelect: () => newEvent(d, true) }]; }
  const mc = e.target.closest('.mc');
  if (mc) { const d = parseYMD(mc.dataset.day); return [{ label: `New Event on ${fmtDayShort(d)}`, icon: 'plus', onSelect: () => newEvent(atHour(d, 9)) }]; }
  return null;
}
$('body').addEventListener('contextmenu', (e) => {
  if (drag?.moving || (held && e.pointerType === 'touch') || ($app.dataset.edit && e.pointerType === 'touch' && e.target.closest('.g-col'))) {
    e.preventDefault();
    return;
  }
  openCommands(e);
});
function openCommands(e) {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  const items = menuAt(e);
  if (!items) return;
  if (swipe) held = true;
  cancelSwipe();
  e.preventDefault();
  endDrag(); swallowUntilUp = false;
  // The context-menu key gives no pointer position: open under the focused element instead.
  const key = e.clientX === 0 && e.clientY === 0;
  // Focus the event first, so closing the menu (Escape, or a pick) returns focus to it.
  const btn = e.target.closest('button');
  btn?.focus({ preventScroll: true });
  showMenu(items, key ? { anchor: btn || e.target } : { x: e.clientX, y: e.clientY });
}

$('add').addEventListener('click', () => {
  const n = new Date();
  const base = sameDay(state.day, today()) ? new Date(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours() + 1) : atHour(state.day, 9);
  newEvent(base);
});
$('cals-btn').addEventListener('click', () => {
  const d = dialog('Calendars', html`<div class="sheet-cals">${calendarsView()}</div>
    <div class="dlg-actions"><button type="button" class="plain" data-sheet="add"><sol-icon name="plus"></sol-icon>Add Calendar</button><button type="button" class="plain" data-sheet="file"><sol-icon name="more"></sol-icon>Import / Export</button></div>`, true);
  d.box.addEventListener('click', async (e) => {
    const s = e.target.closest('[data-sheet]');
    if (s?.dataset.sheet === 'add') { d.close(); addCalendar(); return; }
    if (s?.dataset.sheet === 'file') { d.close(); fileMenu(null); return; }
    await onSideClick(e);
    if (e.target.closest('[data-toggle]')) render(d.box.querySelector('.sheet-cals'), calendarsView());
    if (e.target.closest('[data-calmenu]')) d.close();
  });
});
$('add-cal').addEventListener('click', () => addCalendar());
$('file-menu').addEventListener('click', (e) => fileMenu(e.currentTarget));

document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  // An open sheet, dialog, menu or popover owns the keyboard (its arrows move through its items).
  if (typing || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open], .menu, .popover')) return;
  if (e.key === 'Escape' && $app.dataset.edit) { setEdit(null); return; }
  const k = { d: 'day', w: 'week', m: 'month', l: 'list' }[e.key];
  if (k) { e.preventDefault(); go(state.day, k); }
  if (e.key === 't') go(today());
  // Arrows step by the visible range. Page keys always jump a full week in Week.
  const dir = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1 }[e.key];
  if (dir) {
    e.preventDefault();
    if (state.view === 'week' && e.key.startsWith('Page')) jumpWeek(dir);
    else stepBy(dir);
  }
  if (e.key === 'n') { e.preventDefault(); $('add').click(); }
  if (e.key === '/') { e.preventDefault(); searchSheet(); }
});
// The narrow week reads another range, so a resize across the phone width reads again (same view).
phoneQ.addEventListener('change', () => { setEdit(null); show(); });

// ---------- dialogs ----------

/** Puts focus back on el, or on the redrawn chip of the same event when el was replaced. */
function restoreFocus(el) {
  if (!el || el === document.body) return;
  if (!el.isConnected && el.dataset?.occ) el = $('body').querySelector(`[data-occ="${CSS.escape(el.dataset.occ)}"]`);
  if (el?.isConnected && !document.querySelector('dialog[open]')) el.focus({ preventScroll: true });
}

function dialog(heading, content, sheet = false, back = document.activeElement) {
  const el = document.createElement(sheet ? 'sol-sheet' : 'sol-dialog');
  el.setAttribute('heading', heading);
  const box = document.createElement('div');
  box.className = 'dbox';
  el.append(box);
  document.body.append(el);
  render(box, content);
  el.addEventListener('close', () => { el.remove(); setTimeout(() => restoreFocus(back), 0); });
  el.show();
  return { el, box, close: () => el.close() };
}

/** Asks for one of several answers; resolves to its value, or null when dismissed. */
function choose(title, body, options, back) {
  return new Promise((resolve) => {
    let done = false;
    const d = dialog(title, html`${body ? html`<p>${body}</p>` : ''}<div class="dlg-actions stack">${options.map(([v, label, kind]) => html`<button type="button" class="${kind || ''}" data-v="${v}" ${/primary/.test(kind || '') ? raw('autofocus') : ''}>${label}</button>`)}<button type="button" data-v="">Cancel</button></div>`, false, back ?? document.activeElement);
    const finish = (v) => { if (!done) { done = true; resolve(v); } d.close(); };
    d.box.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) finish(b.dataset.v || null); });
    d.el.addEventListener('close', () => finish(null));
  });
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function pickFile(accept, onText) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = accept;
  input.addEventListener('change', async () => { const f = input.files[0]; if (f) onText(await f.text(), f.name); });
  input.click();
}

const ICS = '.ics,text/calendar';
async function exportICS(cal) {
  try {
    const r = await call('calendar.export', cal ? { calendar: cal.id } : {});
    download(r.filename, r.ics);
    toast('Exported ' + plural(r.events, 'event'));
  } catch (e) { fail(e); }
}
function importICS(cal) {
  pickFile(ICS, async (text, name) => {
    const args = { ics: text };
    if (cal) args.calendar = cal.id;
    else if (!/X-SOL-CALENDAR/.test(text) && !/X-WR-CALNAME/.test(text)) args.name = name.replace(/\.ics$/i, '');
    const r = await act('calendar.import', args);
    if (r) toast(`Imported ${plural(r.added, 'new event')}${r.updated ? `, ${r.updated} updated` : ''}${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}`);
  });
}

// Subscription files only help a desktop calendar app on this computer; the Android shell has the
// phone's calendars instead.
const CAN_SUBSCRIBE = !window.SolAndroid;

async function subscribeSheet() {
  let r;
  try { r = await call('calendar.subscription', {}); } catch (e) { fail(e); return; }
  const rows = (r.files || []).map((f) => html`<div class="sub-row"><div class="sub-name">${f.name}<code class="sub-url">${f.url}</code></div>
    <button type="button" class="plain" data-copy="${f.url}">Copy link</button><button type="button" class="plain" data-copy="${f.path}">Copy path</button></div>`);
  const d = dialog('Subscribe from another app', html`<p>Thunderbird, GNOME Calendar and Evolution can subscribe to these read-only files on this computer. They update whenever a calendar changes.</p>${rows}`, true);
  d.box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast('Could not copy; select the text instead'); }
  });
}

// Inside the Android app the shell can mirror Sol calendars into the phone's calendar apps
// (android/README.md, "Calendar sync"); it asks for the calendar permission when turned on.
const CAN_PHONE_SYNC = typeof window.SolAndroid?.calendarSync === 'function';
const phoneSyncOn = () => { try { return !!window.SolAndroid.calendarSyncEnabled(); } catch { return false; } };
function togglePhoneSync() {
  const on = !phoneSyncOn();
  addEventListener('sol-calendar-sync', (e) => {
    toast(e.detail?.on ? 'Your calendars now show in the phone’s calendar apps' : (on ? 'Calendar permission was not given' : 'Removed from the phone’s calendar apps'));
  }, { once: true });
  window.SolAndroid.calendarSync(on);
}

function fileMenu(anchor) {
  const items = [
    { label: 'Import .ics…', icon: 'upload', onSelect: () => importICS(null) },
    { label: 'Export all calendars', icon: 'download', onSelect: () => exportICS(null) },
  ];
  if (CAN_SUBSCRIBE) items.push({ label: 'Subscribe from another app…', icon: 'link', onSelect: subscribeSheet });
  const syncLabel = () => (phoneSyncOn() ? 'Stop showing in phone’s calendar apps' : 'Show in phone’s calendar apps');
  if (CAN_PHONE_SYNC) items.push({ label: syncLabel(), icon: 'phone', onSelect: togglePhoneSync });
  const opts = [['import', 'Import .ics…'], ['export', 'Export all calendars']];
  if (CAN_SUBSCRIBE) opts.push(['subscribe', 'Subscribe from another app…']);
  if (CAN_PHONE_SYNC) opts.push(['phone', syncLabel()]);
  if (anchor) showMenu(items, { anchor });
  else choose('Import or export', 'iCalendar (.ics) files work with every calendar app.', opts).then((v) => { if (v === 'import') importICS(null); if (v === 'export') exportICS(null); if (v === 'subscribe') subscribeSheet(); if (v === 'phone') togglePhoneSync(); });
}

function calMenu(anchor, c) {
  if (!c) return;
  const owner = c.mode === 'owner';
  const items = [
    c.mode !== 'read' && { label: 'Edit calendar', icon: 'edit', onSelect: () => editCalendar(c) },
    owner && { label: 'Share calendar', icon: 'people', onSelect: () => shareDialog(c) },
    c.mode !== 'read' && { label: 'Import .ics into it…', icon: 'upload', onSelect: () => importICS(c) },
    { label: 'Export .ics', icon: 'download', onSelect: () => exportICS(c) },
    { separator: true },
    { label: owner ? 'Delete calendar' : 'Leave calendar', icon: 'trash', danger: true, onSelect: () => deleteCalendar(c) },
  ].filter(Boolean);
  if (phoneQ.matches) {
    choose(c.name, '', items.filter((i) => !i.separator).map((i, n) => [String(n), i.label, i.danger ? 'danger' : ''])).then((v) => { if (v !== null) items.filter((i) => !i.separator)[Number(v)].onSelect(); });
  } else showMenu(items, { anchor });
}

function calendarForm(c) {
  const color = c?.color || 'blue';
  return html`<form class="form" autocomplete="off">
    <label class="field"><span>Name</span><input name="name" required maxlength="200" value="${c?.name || ''}" placeholder="Calendar name"></label>
    <div class="swatches" role="radiogroup" aria-label="Color">${COLORS.map((k) => html`<label class="sw" data-color="${k}"><input type="radio" name="color" value="${k}" ${k === color ? raw('checked') : ''} aria-label="${k}"><span></span></label>`)}</div>
    <div class="dlg-actions"><button type="button" data-cancel>Cancel</button><button class="primary" type="submit">${c ? 'Save' : 'Add'}</button></div></form>`;
}

function calendarDialog(c) {
  return new Promise((resolve) => {
    const d = dialog(c ? 'Edit Calendar' : 'New Calendar', calendarForm(c));
    const f = d.box.querySelector('form');
    setTimeout(() => f.elements.name.focus(), 50);
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } d.close(); };
    f.addEventListener('submit', (e) => { e.preventDefault(); const name = f.elements.name.value.trim(); if (name) finish({ name, color: f.elements.color.value }); });
    d.box.querySelector('[data-cancel]').addEventListener('click', () => finish(null));
    d.el.addEventListener('close', () => finish(null));
  });
}

async function addCalendar() {
  const v = await calendarDialog(null);
  if (v) { const r = await act('calendar.create_calendar', v); if (r) toast('Added ' + r.calendar.name); }
}
async function editCalendar(c) {
  const v = await calendarDialog(c);
  if (v) await act('calendar.update_calendar', { calendar: c.id, ...v });
}
async function deleteCalendar(c) {
  const owner = c.mode === 'owner';
  const v = await choose(owner ? `Delete “${c.name}”?` : `Leave “${c.name}”?`,
    owner ? `Its ${plural(c.events, 'event')} are deleted on every device${c.shared ? ' and for everyone it is shared with' : ''}.` : 'The owner keeps it; you can be invited again.',
    [['yes', owner ? 'Delete Calendar' : 'Leave Calendar', 'danger primary']]);
  if (v) { const r = await act('calendar.delete_calendar', { calendar: c.id }); if (r) toast((owner ? 'Deleted ' : 'Left ') + c.name); }
}

async function shareDialog(c) {
  let ppl = [];
  try { ppl = await listPeople(); } catch (e) { fail(e); return; }
  const mode = (p) => (c.members || []).find((m) => m.person === p.id)?.mode || 'none';
  const body = ppl.length ? html`<p class="muted">People you share this calendar with see its events. “Can edit” lets them add and change events.</p>
    <div class="list">${ppl.map((p) => html`<div class="prow" data-item><sol-avatar name="${p.petname || p.name}"></sol-avatar><span class="pname">${p.petname || p.name}</span>
      <select data-share="${p.id}" aria-label="Access for ${p.petname || p.name}"><option value="none" ${mode(p) === 'none' ? raw('selected') : ''}>Not shared</option><option value="read" ${mode(p) === 'read' ? raw('selected') : ''}>Can view</option><option value="write" ${mode(p) === 'write' ? raw('selected') : ''}>Can edit</option></select></div>`)}</div>`
    : html`<div class="empty"><sol-icon name="people"></sol-icon><h3>No one to share with yet</h3><p>Add a person in Sol, then share calendars with them here.</p></div>`;
  const d = dialog('Share “' + c.name + '”', body);
  d.box.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-share]');
    if (!s) return;
    const r = await act('calendar.share', { calendar: c.id, person: s.dataset.share, mode: s.value });
    if (r) { toast(s.value === 'none' ? 'Stopped sharing' : 'Shared'); c = calOf(c.id) || c; }
  });
}

// ---------- search ----------
// calendar.search finds events (a repeating one once) by words in the title, location or notes.
// Picking one goes to its day and opens it there.
let searchQ = '';
function searchSheet() {
  if (document.querySelector('dialog[open]')) return;
  const d = dialog('Search', html`<div class="search">
    <input type="search" name="q" placeholder="Title, place or notes" aria-label="Search events" autocomplete="off" enterkeyhint="search" value="${searchQ}">
    <div class="search-res" aria-live="polite"></div></div>`, true);
  d.el.classList.add('search-sheet');
  const q = d.box.querySelector('input'), res = d.box.querySelector('.search-res');
  let t = 0, seq = 0;
  const run = async () => {
    const text = q.value.trim(), n = ++seq;
    searchQ = q.value;
    if (!text) { render(res, html``); return; }
    let r;
    try { r = await call('calendar.search', { query: text, zone: ZONE }); } catch (e) { fail(e); return; }
    if (n !== seq) return; // a later query already answered
    const evs = r.events || [];
    render(res, evs.length ? html`<div class="list ag">${evs.map((o) => html`${evChip(o, 'row')}<span class="bar-c"></span><span class="r-main"><span class="r-title">${o.title}</span><span class="r-sub">${fmtDayShort(occTimes(o).start)}${o.recurring ? html` · ${repeatLabel(o.repeat)}` : ''}${o.location ? html` · ${o.location}` : ''}</span></span><span class="r-time">${timeLabel(o)}</span></button>`)}</div>`
      : html`<p class="muted ag-none">No events match “${text}”</p>`);
    res.found = evs;
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); run(); } });
  res.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-occ]');
    const o = b && (res.found || []).find((x) => x.id === b.dataset.occ);
    if (!o) return;
    d.close();
    const day = startOfDay(occTimes(o).start);
    go(day, state.view === 'list' ? 'day' : state.view);
    await refresh();
    const hit = state.occ.find((x) => x.event === o.event && onDay(x, day)) || state.occ.find((x) => x.event === o.event);
    if (hit) eventSheet(hit, false, $('body').querySelector(`[data-occ="${CSS.escape(hit.id)}"]`) || $('search'));
  });
  setTimeout(() => { q.focus(); q.select(); if (q.value.trim()) run(); }, 60);
}

// ---------- the event sheet ----------

function newEvent(at, allDay = false, until = null, back = document.activeElement) {
  const cals = writable().filter((c) => c.shown !== false);
  const cal = cals[0] || writable()[0];
  const end = allDay ? addDays(at, 1) : until && until > at ? until : new Date(+at + 3600e3);
  const o = { id: '', title: '', all_day: allDay, start: allDay ? ymd(at) : at.toISOString(), end: allDay ? ymd(end) : end.toISOString(), tz: ZONE, calendar: cal?.id || '', alerts: [], repeat: '', location: '', notes: '', mode: cal ? cal.mode : 'owner' };
  eventSheet(o, true, back);
}

async function openEvent(id, back) {
  const o = occOf(id);
  if (o) eventSheet(o, false, back);
}

async function respond(o, response) {
  const res = await act('calendar.respond', { invite: o.invite, response });
  if (res) toast(res.status === 'accepted' ? 'Accepted' : res.status === 'declined' ? 'Declined' : 'Answered maybe');
}

/** Deletes an occurrence after the usual confirmation (repeating ones ask which). before runs once confirmed. */
async function deleteOcc(o, back, before = () => {}) {
  let span = 'all';
  if (o.recurring) {
    span = await choose('Delete a repeating event', `“${o.title}”`, [['this', 'Delete This Event Only', 'danger primary'], ['following', 'Delete All Future Events', 'danger'], ['all', 'Delete All Events', 'danger']], back);
    if (!span) return;
  } else if (!(await choose(`Delete “${o.title}”?`, 'It is deleted on every device.', [['yes', 'Delete Event', 'danger primary']], back))) return;
  before();
  const r = await act('calendar.delete', { id: o.recurring ? o.id : o.event, span });
  if (r) toast('Deleted');
}

function opts(list, cur) {
  return list.map(([v, label]) => html`<option value="${v}" ${String(v) === String(cur) ? raw('selected') : ''}>${label}</option>`);
}

function eventForm(o, isNew) {
  const ro = o.mode === 'read' || o.mode === 'invite';
  const zone = o.tz || ZONE;
  const { start, end } = occTimes(o);
  const s = o.all_day ? { date: o.start, time: '09:00' } : wallIn(start, zone);
  const lastDay = o.all_day ? ymd(addDays(end, -1)) : '';
  const e = o.all_day ? { date: lastDay, time: '10:00' } : wallIn(end, zone);
  const alerts = o.all_day ? ALERTS_ALL_DAY : ALERTS;
  const a1 = o.alerts[0] ?? '', a2 = o.alerts[1] ?? '';
  const alertOpts = (cur) => [['', 'None'], ...alerts, ...(cur !== '' && !alerts.some(([v]) => v === cur) ? [[cur, alertLabel(cur, o.all_day)]] : [])];
  const repeats = o.repeat === 'custom' ? [...REPEATS, ['custom', 'Custom (' + (o.rrule || '') + ')']] : REPEATS;
  const cals = writable();
  if (ro) {
    const { start: st, end: en } = occTimes(o);
    const when = o.all_day ? (daysBetween(st, en) > 1 ? `${fmtDayLong(st)} – ${fmtDayLong(addDays(en, -1))}` : fmtDayLong(st)) : `${fmtDayLong(st)}, ${fmtTime(st)} – ${fmtTime(en)}`;
    return html`<div class="ev-ro" data-color="${o.color}">
      <h3 class="ro-title">${o.title}</h3>
      <p class="ro-when">${when}${o.recurring ? html`<br><span class="muted">${repeatLabel(o.repeat)}</span>` : ''}</p>
      ${o.location ? html`<p class="ro-line"><sol-icon name="pin"></sol-icon>${o.location}</p>` : ''}
      <p class="ro-line"><span class="dot" data-color="${o.color}"></span>${o.calendar_name}${o.from_name ? html` · from ${o.from_name}` : ''}</p>
      ${o.alerts.length ? html`<p class="ro-line"><sol-icon name="bell"></sol-icon>${o.alerts.map((m) => alertLabel(m, o.all_day)).join(', ')}</p>` : ''}
      ${o.notes ? html`<p class="ro-notes">${o.notes}</p>` : ''}
      ${o.mode === 'invite' ? html`<div class="rsvp segmented" role="group" aria-label="Your answer">${[['accepted', 'Accept'], ['tentative', 'Maybe'], ['declined', 'Decline']].map(([v, l]) => html`<button type="button" data-rsvp="${v}" aria-pressed="${String(o.status === v)}">${l}</button>`)}</div>` : html`<p class="muted">This calendar is shared with you read-only.</p>`}
    </div>`;
  }
  return html`<form class="form ev-form" autocomplete="off" data-allday="${String(!!o.all_day)}">
    <div class="list grp">
      <input class="big" name="title" placeholder="Title" aria-label="Title" maxlength="1000" value="${o.title}" required>
      <input name="location" placeholder="Location" aria-label="Location" value="${o.location || ''}">
    </div>
    <div class="list grp">
      <label class="frow"><span>All-day</span><input type="checkbox" role="switch" name="all_day" ${o.all_day ? raw('checked') : ''}></label>
      <div class="frow"><span>Starts</span><span class="dt"><input type="date" name="sd" value="${s.date}" required aria-label="Start date"><input type="time" name="st" value="${s.time}" class="timed" aria-label="Start time" step="300"></span></div>
      <div class="frow"><span>Ends</span><span class="dt"><input type="date" name="ed" value="${e.date}" required aria-label="End date"><input type="time" name="et" value="${e.time}" class="timed" aria-label="End time" step="300"></span></div>
      <label class="frow timed"><span>Time Zone</span><select name="zone">${opts(zoneList(zone, ZONE).map((z) => [z, z.replace(/_/g, ' ')]), zone)}</select></label>
    </div>
    <div class="list grp">
      <label class="frow"><span>Repeat</span><select name="repeat">${opts(repeats, o.repeat || '')}</select></label>
      <label class="frow"><span>Calendar</span><select name="calendar">${opts(cals.map((c) => [c.id, c.name]), o.calendar)}</select></label>
    </div>
    <div class="list grp">
      <label class="frow"><span>Alert</span><select name="a1">${opts(alertOpts(a1), a1)}</select></label>
      <label class="frow"><span>Second Alert</span><select name="a2">${opts(alertOpts(a2), a2)}</select></label>
    </div>
    <div class="list grp"><textarea name="notes" rows="3" placeholder="Notes" aria-label="Notes" maxlength="20000">${o.notes || ''}</textarea></div>
    ${o.attendees?.length || (!isNew && o.mode === 'owner') ? html`<div class="list grp"><div class="frow"><span>Invitees</span><span class="invitees">${inviteesView(o)}</span></div></div>` : ''}
    <div class="dlg-actions">${isNew ? '' : html`<button type="button" class="danger" data-delete>Delete Event</button>`}<span class="grow"></span><button type="button" data-cancel>Cancel</button><button class="primary" type="submit">${isNew ? 'Add' : 'Done'}</button></div>
  </form>`;
}

/** Who is invited and their answers, with Invite… for the owner of an existing event. */
function inviteesView(o) {
  const who = (o.attendees || []).map((a) => `${a.name || 'Someone'} (${a.status})`).join(', ');
  return html`${who ? html`<span class="muted">${who}</span>` : ''}${o.id && o.mode === 'owner' ? html`<button type="button" class="plain" data-invite>${who ? 'Change…' : 'Invite…'}</button>` : ''}`;
}

/**
 * Picks the people invited to an event: everyone in Sol's people list, ticked when invited. Only
 * Invite writes: calendar.invite for those added, and with remove for those taken off. Resolves
 * to the event as the last action returned it, or null when nothing changed.
 */
async function invitePicker(o, back) {
  let ppl = [];
  try { ppl = await listPeople(); } catch (e) { fail(e); return null; }
  const had = new Set((o.attendees || []).map((a) => a.person));
  const status = Object.fromEntries((o.attendees || []).map((a) => [a.person, a.status]));
  const name = (p) => p.petname || p.name;
  return new Promise((resolve) => {
    const body = ppl.length ? html`<form class="form invite-form"><p class="muted">They get the event in their calendar and can answer.</p>
      <div class="list">${ppl.map((p) => html`<label class="prow" data-item><input type="checkbox" name="p" value="${p.id}" ${had.has(p.id) ? raw('checked') : ''}><sol-avatar name="${name(p)}"></sol-avatar><span class="pname">${name(p)}</span>${status[p.id] ? html`<span class="muted">${status[p.id]}</span>` : ''}</label>`)}</div>
      <div class="dlg-actions"><button type="button" data-cancel>Cancel</button><button class="primary" type="submit">Invite</button></div></form>`
      : html`<div class="empty"><sol-icon name="people"></sol-icon><h3>No one to invite yet</h3><p>Add a person in Sol, then invite them here.</p></div>`;
    const d = dialog(`Invite to “${o.title}”`, body, false, back);
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } d.close(); };
    d.el.addEventListener('close', () => finish(null));
    const f = d.box.querySelector('form');
    if (!f) return;
    d.box.querySelector('[data-cancel]').addEventListener('click', () => finish(null));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const now = new Set([...f.querySelectorAll('input[name="p"]:checked')].map((i) => i.value));
      const add = [...now].filter((id) => !had.has(id)), drop = [...had].filter((id) => !now.has(id));
      if (!add.length && !drop.length) { finish(null); return; }
      let r = null;
      if (add.length) r = await act('calendar.invite', { id: o.event, people: add });
      if (drop.length && (r || !add.length)) r = await act('calendar.invite', { id: o.event, people: drop, remove: true });
      if (r) toast(add.length && drop.length ? 'Invitations changed' : add.length ? `Invited ${add.length === 1 ? '1 person' : `${add.length} people`}` : 'Invitation taken back');
      finish(r?.event || null);
    });
  });
}

/** The arguments the form says, for calendar.add or calendar.update. */
function formArgs(f) {
  const allDay = f.elements.all_day.checked;
  const sd = f.elements.sd.value, ed = f.elements.ed.value || sd;
  const a = {
    title: f.elements.title.value.trim(), location: f.elements.location.value.trim(), notes: f.elements.notes.value,
    all_day: allDay, alerts: [f.elements.a1.value, f.elements.a2.value].filter((v) => v !== '').map(Number),
  };
  if (allDay) {
    a.start = sd;
    const end = parseYMD(ed) && parseYMD(ed) >= parseYMD(sd) ? parseYMD(ed) : parseYMD(sd);
    a.end = ymd(addDays(end, 1));
  } else {
    a.zone = f.elements.zone.value;
    a.start = `${sd}T${f.elements.st.value || '09:00'}`;
    a.end = `${ed}T${f.elements.et.value || f.elements.st.value || '10:00'}`;
  }
  if (f.elements.repeat.value !== 'custom') a.repeat = f.elements.repeat.value;
  return a;
}

function eventSheet(o, isNew, back = document.activeElement) {
  const heading = isNew ? 'New Event' : o.mode === 'invite' ? 'Invitation' : o.mode === 'read' ? 'Event' : 'Edit Event';
  const d = dialog(heading, eventForm(o, isNew), true, back);
  d.el.classList.add('ev-sheet');
  const f = d.box.querySelector('form');
  d.box.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-rsvp]');
    if (r) { d.close(); await respond(o, r.dataset.rsvp); }
  });
  if (!f) return;
  const initial = formArgs(f);
  if (isNew) setTimeout(() => f.elements.title.focus(), 60);
  const syncAllDay = () => { f.dataset.allday = String(f.elements.all_day.checked); };
  f.elements.all_day.addEventListener('change', syncAllDay);
  // Moving the start keeps the length, like every calendar.
  let lastStart = { d: f.elements.sd.value, t: f.elements.st.value };
  const shift = () => {
    const was = new Date(`${lastStart.d}T${lastStart.t || '00:00'}`), now = new Date(`${f.elements.sd.value}T${f.elements.st.value || '00:00'}`);
    const end = new Date(`${f.elements.ed.value}T${f.elements.et.value || '00:00'}`);
    if (!isNaN(was) && !isNaN(now) && !isNaN(end)) {
      const ne = new Date(+end + (now - was));
      f.elements.ed.value = ymd(ne); f.elements.et.value = hhmm(minutesOf(ne));
    }
    lastStart = { d: f.elements.sd.value, t: f.elements.st.value };
  };
  f.elements.sd.addEventListener('change', shift);
  f.elements.st.addEventListener('change', shift);
  d.box.querySelector('[data-cancel]').addEventListener('click', () => d.close());
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = formArgs(f);
    if (!a.title) { f.elements.title.focus(); return; }
    const cal = f.elements.calendar.value;
    if (isNew) {
      d.close();
      const r = await act('calendar.add', { ...a, calendar: cal });
      if (r) toast('Added ' + r.event.title);
      return;
    }
    // A paired editor can change the event while this sheet is open.
    // Compare against the original controls, including normalized alert values.
    // A new zone reinterprets both wall times. A new start with no end
    // would ask the action to preserve duration even if the user reset the end.
    const newZone = a.zone !== initial.zone;
    const newStart = a.start !== initial.start;
    for (const key of Object.keys(a)) {
      if ((key === 'start' && newZone) || (key === 'end' && (newZone || newStart))) continue;
      if (JSON.stringify(a[key]) === JSON.stringify(initial[key])) delete a[key];
    }
    if (!Object.keys(a).length && cal === o.calendar) { d.close(); return; }
    let span = '';
    if (o.recurring) {
      span = await choose('This is a repeating event', 'Change only this event, or this and every later one, or all of them?', [['this', 'Save for This Event Only', 'primary'], ['following', 'Save for Future Events'], ['all', 'Save for All Events']]);
      if (!span) return;
    }
    d.close();
    const id = o.recurring ? o.id : o.event;
    if (cal !== o.calendar) {
      if (o.recurring && span !== 'all') { toast('Only all events of a repeating event can move to another calendar', { kind: 'error' }); return; }
      if (!(await act('calendar.move', { id: o.event, calendar: cal, span: 'all' }))) return;
    }
    if (Object.keys(a).length) await act('calendar.update', { ...a, id, span });
  });
  d.box.querySelector('[data-delete]')?.addEventListener('click', (e) => deleteOcc(o, e.currentTarget, () => d.close()));
  // Inviting is its own action with its own Invite button; the sheet's Done is unaffected.
  d.box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-invite]');
    if (!b) return;
    const ev = await invitePicker(o, b);
    if (ev) { o.attendees = ev.attendees || []; render(d.box.querySelector('.invitees'), inviteesView(o)); }
  });
}

// ---------- start ----------

try {
  const c = JSON.parse(store.get('cal-cache', 'null'));
  if (c && c.snap) cache.set(c.key, c.snap);
} catch { /* optional */ }
const opening = fromHash();
show();

// Pushed changes: any feed entry or feed change means another read of the snapshot.
let evT = 0;
const onChange = () => { clearTimeout(evT); evT = setTimeout(() => { cache.clear(); state.rev = -1; refresh(); }, 60); };
events({}, (ev) => { if (ev.type === 'entry' || ev.type === 'feed') onChange(); }, () => { /* reconnects by itself */ });

/** Opens what the deep link names, as soon as it is known (from the cache, or after the first read). */
function openLinked() {
  if (opening === 'new') { $('add').click(); return true; }
  if (opening && occOf(opening)) { openEvent(opening); return true; }
  return !opening;
}
const linked = openLinked();
await refresh();
if (!linked) openLinked();
