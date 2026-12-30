# Calendar

Calendars of events with time zones, repeats, alerts, sharing and invitations. Spec:
[design/apps/CALENDAR.md](https://github.com/apv022/sol/blob/main/design/apps/CALENDAR.md). Manifest: [app.json](app.json).

Choose **Week** to see where a recurring meeting overlaps the rest of your plans. Switch to **List** on a phone to read upcoming events in order. A timed event follows its own time zone through daylight saving changes.

<p align="center">
<a href="docs/tour/sol-calendar-dark.webp"><img src="docs/tour/sol-calendar-dark.webp" alt="Week view with recurring standups and evening plans" width="75%"></a>
<a href="docs/tour/sol-phone-calendar-dark.webp"><img src="docs/tour/sol-phone-calendar-dark.webp" alt="Calendar agenda on a phone" width="21%"></a>
</p>

*Bundled with [Sol 0.3.42](https://github.com/apv022/sol/releases/tag/v0.3.42). Desktop and phone-width browser views use synthetic data and a local build with loopback app connections.*

## Module integration

- Entry point: `calendar.New(api, calendar.Config{...})`, then `Run(ctx)` or `Start(ctx)` + `Handler()`.
  `SOL_APP_DATA` holds only per-device state: `fired.json` (alerts already delivered), `hidden.json`
  (calendars hidden on this device), `left.json` (shared calendars you left), `asked.json` and
  `told.json` (invitation notices already posted).
- Data is not files: each calendar is a feed (`cal.<id>`) of CRDT map ops, one LWW register per
  event field, so edits from two devices merge field by field. A write share makes the other
  person a co-author whose feed the owner folds in (only with the grant) and relays. Invitations
  travel in `inv.<person>` (event snapshots) and `rsvp.<organiser>` (answers).
- Times: a timed event is an instant plus its IANA zone; repeats expand in that zone's wall time
  (`rrule.go`, `times.go`), so 09:00 stays 09:00 across DST. All-day events are dates.
- Repeats: `daily`, `weekdays`, `weekly`, `biweekly`, `monthly`, `yearly` or an RRULE (FREQ,
  INTERVAL, BYDAY with ordinals, BYMONTHDAY, BYMONTH, COUNT, UNTIL, WKST). Edits and deletes of one
  occurrence take `span`: `this`, `following` or `all`.
- Alerts post an Inbox notice from one timer for the earliest unfired alert (no polling).
- Export and import (RFC 5545): `sol do calendar.export --calendar Work > work.ics`,
  `sol do calendar.import --ics "$(cat work.ics)"`. Import matches events by UID, so importing a
  file twice changes nothing. Exports carry a VTIMEZONE for every zone they use (exact offset
  changes from the first event's year; a decade past now for repeating events).
- Invitations: the event sheet's Invite… (and the right-click menu) picks people from Sol's people
  list and calls `calendar.invite`; only its Invite button writes.
- Everything the UI does is an action: `sol do --help calendar`.

## Try the UI without a daemon

```sh
go run ./cmd/calendar-dev   # Alice http://127.0.0.1:8791/, Bob http://127.0.0.1:8792/
```

Alice shares "Family" with Bob for editing, and Bob invites Alice to a party. Add `?theme=dark` to
force dark mode; `#/week/2026-11-24` opens a view on a day; `-crowded` adds a busy week of
overlapping events for layout checks.

In Week, the previous and next buttons and Page Up/Down jump seven days. On a phone,
swipe horizontally or use Left/Right to step through the week three days at a time.
Scroll vertically to change the visible hours. Tap the title to choose a date, or use Today.

In Day or Week, tap the four-arrow icon beside the dates. Drag on empty space to create
an event or drag an editable event to move it. Choose Resize and drag the event to adjust
its end. Scroll using the hour labels. Tap Done to return to normal navigation.
With a mouse or pen, drag directly or use the bottom edge to resize.

Right-click or press and hold an event for its available commands. Pressing empty grid space
offers a new event. Dropping shows a confirmation or event editor before anything is saved.
Repeating events ask which occurrences to change. Escape cancels a drag.

Use `t` for today, `d` `w` `m` `l` for views, `n` for a new event and `/` for search.

## Tests

```sh
go test -race ./                # merge, DST, spans, .ics round trip, alerts, sharing, invites, actions
make browser-test   # ui/dates.js (grids, layouts, words) and the UI itself against test/fake-sol.js
```
Extracted from [Sol](https://github.com/apv022/sol/tree/22f7656/apps/calendar). Run make check and make browser-test here. Sol selects the bundled revision in its go.mod.
