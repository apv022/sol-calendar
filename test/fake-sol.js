// A fake /sol.js for the UI tests (test/app.html): the real html, raw and render, and an
// in-memory API. The page's parent sets window.calSeed() before loading the frame; it returns
// {calendars, occurrences, people, handlers}. Every call is recorded in window.fake.calls.
export { html, raw, render, esc, SafeHtml } from '../../../sdk/js/sol.js';

const seed = (window.parent && window.parent.calSeed && window.parent.calSeed()) || {};
const fake = {
  calendars: seed.calendars || [],
  occurrences: seed.occurrences || [],
  people: seed.people || [],
  handlers: seed.handlers || {},
  calls: [],
  rev: 1,
  listener: null,
  /** Pushes a feed change, as the daemon's event stream would. */
  emit() { fake.rev++; fake.listener?.({ type: 'entry' }); },
};
window.fake = fake;

const inRange = (o, from, to) => {
  const s = o.all_day ? o.start : o.start.slice(0, 10), e = o.all_day ? o.end : o.end.slice(0, 10);
  // Generous on purpose: the UI filters per day itself.
  return (!to || s <= to) && (!from || e >= from);
};

export async function call(name, args = {}) {
  fake.calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
  if (fake.handlers[name]) return fake.handlers[name](args, fake);
  switch (name) {
    case 'calendar.snapshot':
      return { rev: fake.rev, calendars: fake.calendars, invitations: [], invitations_shown: true,
        occurrences: fake.occurrences.filter((o) => inRange(o, args.from, args.to)) };
    case 'calendar.search': {
      const words = String(args.query || '').toLowerCase().split(/\s+/).filter(Boolean);
      return { events: fake.occurrences.filter((o) => words.every((w) => `${o.title}\n${o.location || ''}\n${o.notes || ''}`.toLowerCase().includes(w))) };
    }
    case 'calendar.add': return { event: { title: args.title } };
    default: return {};
  }
}

export function events(_opts, onEvent) { fake.listener = onEvent; return () => { fake.listener = null; }; }
export async function people() { return fake.people; }
