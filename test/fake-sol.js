// A stand-in for /sol.js in the browser suite (test/index.html maps it here): the real html,
// raw and render, with call, events and people answered from synthetic data and recorded.
export { html, raw, render, esc } from '/sdk/js/sol.js';

export const fake = {
  calls: [],
  listeners: [],
  snapshot: () => ({ calendars: [], invitations: [], occurrences: [], rev: 1 }),
  answer: () => ({}),
};

export async function call(name, args) {
  fake.calls.push([name, args]);
  return name === 'calendar.snapshot' ? fake.snapshot(args) : fake.answer(name, args);
}

export function events(_opts, onEvent) {
  fake.listeners.push(onEvent);
  return () => {};
}

export const people = async () => [];
