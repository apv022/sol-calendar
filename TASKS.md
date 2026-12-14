# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Beta 9: fluid touch gestures in Calendar

- [ ] On phone, Week starts with three visible days. Pinch inward horizontally on the grid
  to show all seven days, and pinch outward to return to the closer view, with no extra
  button. Keep the focused date in view and do not jump to a different week. Treat vertical
  scaling of the hours as a separate gesture concern, not a substitute for the seven-day
  view. Do not zoom the whole page. Preserve single-finger scrolling and week swipes.
- [ ] Make event move/resize and drag-to-create work directly on the grid without requiring
  a move-mode button. Show a live preview, keep taps and incidental scrolls from editing
  events, cancel cleanly if interrupted, and preserve the recurring-event confirmation.
  Keep keyboard and accessible menu alternatives without cluttering the default toolbar.
- [ ] Test overlapping gestures and the actual Android APK on a real phone, in portrait and
  landscape. Test a week swipe, pinch, scroll starting on an event, move/resize, and cancel.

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
