# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Retained history recovery

Export RecoveryField for Sol's local manager preview and checkpoint.
Only private collections may opt in. No grant replay or permission change.
Pin with the companion Sol change. Existing clients read ordinary map ops.
Physical cross-device recovery remains unverified.

## Timed grid on daylight saving Sundays

In Los Angeles, a 09:15 event appeared at 08:15 in March and 10:15 in
November. Timed chips now use the wall clock like drag targets and the
current time line. A 320px synthetic Week test moves the chip to 10:15 on
both dates and verifies that only Save sends the move. Midnight clipping
is covered. The repeated hour still shares a single set of grid labels.

Pin this UI revision with the existing SDK. On Android, check the same move
and resize with both Week spans and compare to the event sheet. Physical
pinch, scroll and interruption checks below remain open. Live pinch preview
is a feature decision.

## Paired scheduling across daylight saving

Series moves in the same zone now shift local dates and times, including the
recurrence IDs of exceptions. Tests cover New York spring and fall transitions,
Berlin display times, a moved occurrence and a cancellation. In calendar-dev,
Bob changed the location while Alice had the form open. Alice's later changes
to the series date and a single occurrence's time preserved Bob's edits and
left neighboring instances alone. Same-field conflicts still use feed ordering.

## Beta 9: fluid touch gestures in Calendar

Done in code, browser-tested in headless Firefox with synthetic touch/pointer sequences (54
browser tests, `make check` green), NOT yet on a phone:

- Phone Week: two-finger horizontal pinch inward shows the 7 days of the focused day's week,
  outward returns to 3 days from the focused date. It applies when a finger lifts (the grid is
  redrawn then), keeps the hour scroll, never changes the focused day, persists in `cal-span`.
  The grid has `touch-action: pan-y` (no page zoom there); other views keep `pan-y pinch-zoom`.
- Direct drag on the grid: a touch resting 300 ms on an editable event (or empty slot) lifts it
  (`data-armed`); the next movement beyond 8 px drags with the live preview, then the usual
  confirmation (recurring asks this/following/all). Movement before the hold is a scroll or
  week swipe and never edits. Second finger, pointercancel, blur, page hidden and Escape
  cancel. The 500 ms press menu (Drag to move/resize) and edit-mode path are unchanged.

A narrow Week also offers a **Show full week** toggle for single-touch and keyboard use.
It uses the pinch span preference and keeps the focused day and scroll position.

Single-event grid moves and resizes now offer Undo for 10 seconds after Save.
Undo checks the calendar, zone and both instants against the current local record.
It leaves other fields alone. Recurring edits still ask for scope and have no Undo.
Chromium touch emulation at 320 CSS px and 150% root text covered both spans,
tap, move, resize and Undo against calendar-dev. Bob reopened the same Family
event with its Europe/Berlin zone. Alice’s stale Undo after Bob’s synced resize
was refused. Concurrent edits still in transit follow normal feed merge rules.

Stacked touch events keep the resize target in the visible part of the chip.
Firefox and Chromium passed 58 tests each, including hit testing both spans
at 320px. In calendar-dev a 7-day resize of one overlapping Soccer practice
occurrence reached Bob and left the next week unchanged. Check the small
visible strip on a real phone, including when several events overlap.

Open:

- [ ] Real phone, portrait and landscape: pinch 3 to 7 and back, hold-drag (Android may fire
  `contextmenu` or take the pan despite `touchmove` preventDefault; if so tune ARM_MS or
  lean on the menu path), swipe, scroll from an event, cancel, recurring confirmation. Then
  decide whether the pinch should apply live instead of on release.
- [ ] Verify direct touch resize on Android: the coarse/narrow layout now has a visible,
  enlarged bottom-right handle while the body still moves the event. Firefox synthetic touch
  confirms hold → resize → Save and no move (55 browser tests); real WebView remains open.

## Verify the interaction pass on a phone

**Physical Android beta 8 (APV):** long-press an event, choose Move, and check the new
time: passed. This verifies the shipped move action on one phone, not pinch-to-seven-days,
direct drag/resize, or recurring-event gestures.

Check Android WebView on a physical phone. Verify horizontal swipes in the timed grid and
month agenda, vertical scrolling, pinch zoom, long press, date picker, and switching between
portrait and landscape. Check the four-arrow control, drag to create and move, Resize, Done,
and cancellation on an interrupted touch. Verify time changes with recurring events.

Desktop Firefox covers command parity and writes after confirmation. Brave touch emulation
at 320, 360 and 768 CSS pixels reached the move, resize and create confirmations.
The same commands opened by long press at 360 and right-click at 1440. Physical touch
and the Android system keyboard remain unverified.

Sol v0.3.0 db3a095 includes 9e93144. Local browser suite passed. Bundled updates dispatch from main to Sol. Workflow lint passed. Hosted dispatch awaits SOL_DISPATCH_TOKEN. No separate app tag.

## Signed Latest bundle checks

Owner pushes to main that touch imported Go sources, module metadata, app.json or ui/ must pass make check before notifying Sol. Manual runs only test the app. Local make check and actionlint passed. Add SOL_DISPATCH_TOKEN to this repo’s protected bundle-dispatch environment secrets (main branch only) for live bundle-changed dispatch (apv022 identity, Contents write on apv022/sol only). Verify the next product push updates Sol’s pin.
