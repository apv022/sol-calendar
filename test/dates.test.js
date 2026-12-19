// Tests for ui/dates.js: the date arithmetic and the grid layouts the views draw from.
import { test, assert } from '../../../ui/kit/testing.js';
import {
  ymd, parseYMD, addDays, addMonths, startOfWeek, monthGrid, viewRange, step, onDay, inAllDayRow, layoutDay, layoutAllDay,
  agendaDays, dayLabel, timeLabel, wallIn, hhmm, alertLabel, repeatLabel, daysBetween,
  gridSpan, COMPACT_DAYS, SNAP_MIN, isDragMove, minuteAtY, dragSpan, atMinute, minLength, occActions,
} from '../ui/dates.js';

const D = (s) => parseYMD(s);
const at = (s) => { const [d, t] = s.split('T'); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };
const timed = (id, s, e) => ({ id, all_day: false, start: at(s).toISOString(), end: at(e).toISOString() });
const allDay = (id, s, e) => ({ id, all_day: true, start: s, end: e });

test('dates and months', () => {
  assert.equal(ymd(D('2026-11-22')), '2026-11-22');
  assert.equal(parseYMD('2026-02-30'), null);
  assert.equal(parseYMD('nope'), null);
  assert.equal(ymd(addDays(D('2026-12-31'), 1)), '2027-01-01');
  assert.equal(ymd(addMonths(D('2026-01-31'), 1)), '2026-02-28');
  assert.equal(ymd(addMonths(D('2028-01-31'), 1)), '2028-02-29');
  assert.equal(ymd(startOfWeek(D('2026-11-22'), 1)), '2026-11-16');
  assert.equal(ymd(startOfWeek(D('2026-11-22'), 0)), '2026-11-22');
  assert.equal(daysBetween(D('2026-03-01'), D('2026-04-01')), 31, 'across a DST change');
});

test('month grid is whole weeks around the month', () => {
  const g = monthGrid(2026, 10, 1); // November 2026
  assert.equal(g.length % 7, 0);
  assert.equal(ymd(g[0]), '2026-10-26');
  assert.equal(ymd(g[g.length - 1]), '2026-12-06');
  assert.equal(monthGrid(2027, 1, 1).length, 28, 'Feb 2027 starts on a Monday and fills four weeks');
});

test('view ranges and steps', () => {
  const d = D('2026-11-22');
  assert.equal(ymd(viewRange('week', d).from), '2026-11-16');
  assert.equal(ymd(viewRange('week', d).to), '2026-11-23');
  assert.equal(ymd(viewRange('day', d).to), '2026-11-23');
  assert.equal(ymd(viewRange('month', d).from), '2026-10-26');
  assert.equal(ymd(step('month', D('2026-01-31'), 1)), '2026-02-01');
  assert.equal(ymd(step('week', d, -1)), '2026-11-15');
});

test('which days an occurrence touches', () => {
  const trip = allDay('t', '2026-11-20', '2026-11-23');
  assert.ok(onDay(trip, D('2026-11-20')) && onDay(trip, D('2026-11-22')));
  assert.ok(!onDay(trip, D('2026-11-23')), 'all-day end is exclusive');
  const late = timed('l', '2026-11-20T22:00', '2026-11-21T01:00');
  assert.ok(onDay(late, D('2026-11-20')) && onDay(late, D('2026-11-21')));
  const toMidnight = timed('m', '2026-11-20T22:00', '2026-11-21T00:00');
  assert.ok(!onDay(toMidnight, D('2026-11-21')), 'ending at midnight does not touch the next day');
  assert.ok(inAllDayRow(trip) && !inAllDayRow(late) && inAllDayRow(timed('x', '2026-11-20T09:00', '2026-11-21T09:00')));
});

test('day layout splits overlapping events and widens into free columns', () => {
  const day = D('2026-11-20');
  const l = layoutDay([
    timed('a', '2026-11-20T09:00', '2026-11-20T10:00'),
    timed('b', '2026-11-20T09:30', '2026-11-20T11:00'),
    timed('c', '2026-11-20T10:00', '2026-11-20T10:30'),
    timed('d', '2026-11-20T14:00', '2026-11-20T15:00'),
  ], day);
  const by = Object.fromEntries(l.map((x) => [x.o.id, x]));
  assert.equal(by.a.top, 540);
  assert.equal(by.a.height, 60);
  assert.equal(by.a.width, 0.5);
  assert.equal(by.b.left, 0.5);
  assert.equal(by.c.left, 0, 'c takes the column a freed');
  assert.equal(by.d.width, 1, 'a lone event is full width');
  const short = layoutDay([timed('s', '2026-11-20T09:00', '2026-11-20T09:05')], day)[0];
  assert.equal(short.height, 20, 'short events stay tappable');
  const night = layoutDay([timed('n', '2026-11-19T23:00', '2026-11-20T02:00')], day)[0];
  assert.equal(night.top, 0);
  assert.equal(night.height, 120, 'clipped to the day');
});

test('all-day row lanes', () => {
  const from = D('2026-11-16');
  const r = layoutAllDay([allDay('a', '2026-11-15', '2026-11-18'), allDay('b', '2026-11-17', '2026-11-19'), allDay('c', '2026-11-20', '2026-11-30')], from, 7);
  const by = Object.fromEntries(r.items.map((x) => [x.o.id, x]));
  assert.deepEqual([by.a.c0, by.a.c1, by.a.lane], [1, 3, 1]);
  assert.deepEqual([by.b.c0, by.b.c1, by.b.lane], [2, 4, 2]);
  assert.deepEqual([by.c.c0, by.c.c1, by.c.lane], [5, 8, 1]);
  assert.equal(r.lanes, 2);
});

test('agenda groups by day', () => {
  const g = agendaDays([allDay('a', '2026-11-20', '2026-11-22'), timed('b', '2026-11-21T09:00', '2026-11-21T10:00')], D('2026-11-19'), D('2026-11-25'));
  assert.deepEqual(g.map((x) => [ymd(x.day), x.items.map((o) => o.id).join('')]), [['2026-11-20', 'a'], ['2026-11-21', 'ab']]);
});

test('words', () => {
  const today = D('2026-11-22');
  assert.equal(dayLabel(today, today), 'Today');
  assert.equal(dayLabel(D('2026-11-23'), today), 'Tomorrow');
  assert.equal(timeLabel(allDay('a', '2026-11-22', '2026-11-23')), 'all-day');
  assert.ok(timeLabel(timed('l', '2026-11-20T22:00', '2026-11-21T01:00'), D('2026-11-21')).startsWith('until'));
  assert.equal(alertLabel(10), '10 minutes before');
  assert.equal(alertLabel(180), '3 hours before');
  assert.equal(repeatLabel('weekdays'), 'Every Weekday');
  assert.equal(repeatLabel('custom'), 'Custom');
  assert.equal(hhmm(9 * 60 + 47, 15), '09:45');
});

test('wall time in a zone', () => {
  const t = new Date(Date.UTC(2026, 10, 24, 17, 30));
  assert.deepEqual(wallIn(t, 'UTC'), { date: '2026-11-24', time: '17:30' });
  assert.deepEqual(wallIn(t, 'Asia/Tokyo'), { date: '2026-11-25', time: '02:30' });
  assert.deepEqual(wallIn(new Date(Date.UTC(2026, 6, 1, 16, 0)), 'America/Los_Angeles'), { date: '2026-07-01', time: '09:00' });
});

test('a phone week is a few days from the chosen one; a desktop week is the whole week', () => {
  const d = D('2026-11-22'); // a Sunday
  assert.deepEqual([ymd(gridSpan('week', d).from), gridSpan('week', d).days], ['2026-11-16', 7]);
  assert.deepEqual([ymd(gridSpan('week', d, 1, true).from), gridSpan('week', d, 1, true).days], ['2026-11-22', COMPACT_DAYS]);
  assert.deepEqual([ymd(gridSpan('day', d, 1, true).from), gridSpan('day', d, 1, true).days], ['2026-11-22', 1]);
  const r = viewRange('week', d, 1, true);
  assert.equal(ymd(r.from), '2026-11-22');
  assert.equal(ymd(r.to), '2026-11-25', 'the narrow week reads the days it shows, across the week boundary');
  assert.equal(ymd(step('week', d, 1, true)), '2026-11-25');
  assert.equal(ymd(step('week', d, -1, true)), '2026-11-19');
  assert.equal(ymd(step('week', d, 1)), '2026-11-29', 'desktop still steps a week');
  assert.equal(ymd(viewRange('month', d, 1, true).from), '2026-10-26', 'other views ignore compact');
});

test('drag spans snap to slots and work in either direction', () => {
  assert.equal(SNAP_MIN, 30, 'the same slots a click in the grid uses');
  assert.deepEqual(dragSpan(9 * 60 + 10, 10 * 60 + 40), { start: 540, end: 660 }, 'down to 9:00, through the 10:30 slot');
  assert.deepEqual(dragSpan(10 * 60 + 40, 9 * 60 + 10), { start: 540, end: 660 }, 'reverse drag gives the same range');
  assert.deepEqual(dragSpan(9 * 60 + 5, 9 * 60 + 20), { start: 540, end: 570 }, 'inside one slot is one slot');
  assert.deepEqual(dragSpan(600, 600, 15), { start: 600, end: 615 }, 'another increment');
  assert.equal(minuteAtY(240, 1152), 300);
});

test('a small movement is a click, not a drag', () => {
  assert.ok(!isDragMove(0, 0));
  assert.ok(!isDragMove(3, 2), 'jitter under the slop');
  assert.ok(isDragMove(0, 6));
  assert.ok(isDragMove(-5, -5), 'upwards counts too');
});

test('drags stop at the day boundary', () => {
  const day = D('2026-11-20');
  const down = dragSpan(23 * 60, 26 * 60);
  assert.deepEqual(down, { start: 1380, end: 1440 }, 'past the bottom ends at midnight');
  assert.equal(ymd(atMinute(day, down.end)), '2026-11-21');
  assert.equal(atMinute(day, down.end).getHours(), 0);
  assert.deepEqual(dragSpan(60, -90), { start: 0, end: 90 }, 'past the top starts at midnight');
  assert.equal(+atMinute(day, 0), +day);
});

test('drag times are wall times on DST days', () => {
  for (const s of ['2026-03-08', '2026-03-29', '2026-11-01', '2026-10-25']) { // US and EU changes
    const day = D(s);
    const { start, end } = dragSpan(9 * 60, 10 * 60 + 59);
    const a = atMinute(day, start), b = atMinute(day, end);
    assert.deepEqual([ymd(a), a.getHours(), a.getMinutes()], [s, 9, 0], s + ' start');
    assert.deepEqual([ymd(b), b.getHours(), b.getMinutes()], [s, 11, 0], s + ' end');
    const late = atMinute(day, 23 * 60 + 30);
    assert.deepEqual([ymd(late), late.getHours(), late.getMinutes()], [s, 23, 30], s + ' late slot stays on the day');
  }
});

test('short events are drawn tall enough to hit, and overlaps still split', () => {
  assert.equal(minLength(48), 30);
  assert.equal(minLength(44), 33);
  assert.equal(minLength(200), 20, 'never under the old minimum');
  const day = D('2026-11-20');
  const l = layoutDay([
    timed('a', '2026-11-20T09:00', '2026-11-20T09:05'),
    timed('b', '2026-11-20T09:10', '2026-11-20T09:15'),
    timed('c', '2026-11-20T09:40', '2026-11-20T10:00'),
  ], day, minLength(48));
  const by = Object.fromEntries(l.map((x) => [x.o.id, x]));
  assert.equal(by.a.height, 30);
  assert.ok(by.a.width === 0.5 && by.b.left === 0.5, 'drawn heights that overlap share the row instead of covering each other');
  assert.equal(by.c.left, 0, 'c starts after a\'s drawn end and takes its column');
});

test('context menus offer only what the event allows', () => {
  assert.deepEqual(occActions({ mode: 'owner' }), ['edit', 'delete']);
  assert.deepEqual(occActions({ mode: 'write' }), ['edit', 'delete'], 'co-authors edit like the sheet lets them');
  assert.deepEqual(occActions({ mode: 'read' }), ['open'], 'read-only calendars open, never edit or delete');
  assert.deepEqual(occActions({ mode: 'invite' }), ['open', 'accepted', 'tentative', 'declined']);
});

test('a short event drawn taller does not squeeze the next one into half a column', () => {
  const day = D('2026-11-20');
  const l = layoutDay([timed('standup', '2026-11-20T09:30', '2026-11-20T09:45'), timed('plan', '2026-11-20T10:00', '2026-11-20T16:00')], day, minLength(44));
  const by = Object.fromEntries(l.map((x) => [x.o.id, x]));
  assert.equal(by.plan.width, 1, 'the six-hour event keeps the whole column');
  assert.equal(by.standup.width, 1);
  assert.equal(by.standup.top + by.standup.height, 600, 'the short one stops where the next starts');
  assert.ok(by.standup.height >= 15, 'and stays at least as tall as it really is');
});

test('narrow columns stack later events over earlier ones instead of slicing them thin', () => {
  const day = D('2026-11-20');
  const occs = [
    timed('interview', '2026-11-20T09:00', '2026-11-20T10:00'),
    timed('budget', '2026-11-20T09:30', '2026-11-20T10:30'),
    timed('parcel', '2026-11-20T09:45', '2026-11-20T09:50'),
  ];
  const cols = Object.fromEntries(layoutDay(occs, day, 33).map((x) => [x.o.id, x]));
  assert.equal(cols.interview.width, 1 / 3, 'side by side by default (desktop day view)');
  const st = Object.fromEntries(layoutDay(occs, day, 33, 28).map((x) => [x.o.id, x]));
  assert.equal(st.interview.width, 1, 'the first event keeps the full width');
  assert.equal(st.budget.left, 0);
  assert.equal(st.budget.indent, 1, 'a later start is indented over it');
  assert.ok(st.budget.width >= 0.5 && st.parcel.width >= 0.5, `no slice under half a column: ${st.budget.width} ${st.parcel.width}`);
  assert.equal(st.parcel.left, 0.5, 'starting within a title strip of the last one: beside it');
  const same = layoutDay([timed('a', '2026-11-20T09:00', '2026-11-20T10:00'), timed('b', '2026-11-20T09:00', '2026-11-20T10:00')], day, 33, 28);
  assert.deepEqual(same.map((x) => x.width), [0.5, 0.5], 'equal starts still share the row');
});

test('timed chips align with wall-clock drag slots on both DST Sundays', () => {
  for (const day of ['2026-03-08', '2026-11-01']) {
    const event = timed('visit', day + 'T09:15', day + 'T10:00');
    for (const stack of [0, 30]) {
      const [chip] = layoutDay([event], D(day), 20, stack);
      assert.equal(chip.top, 555, day);
      assert.equal(chip.height, 45);
      assert.equal(atMinute(D(day), chip.top).toISOString(), event.start);
    }
    const night = timed('night', day + 'T23:15', ymd(addDays(D(day), 1)) + 'T00:15');
    const [chip] = layoutDay([night], D(day));
    assert.equal(chip.top, 1395);
    assert.equal(chip.height, 45);
  }
});
