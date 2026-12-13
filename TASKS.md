# TASKS.md

Open work for this repo. Canonical with AGENTS.md: read both first. Work on the default branch,
keep this list current in the same commit as the work, and delete a task when it is done.
Report on finishing: final SHA, checks run with counts, remaining risks, manual phone steps,
and anything Sol (Codex) must pin or provide.

## Verify the interaction pass on a phone

Done and tested in a desktop browser only (test/ui.test.js drives the real UI with synthetic
pointer, touch and key events at 360x800, 768x1024 and 1280x800): phone three-day week, previous/
next/Today and the view picker always on screen, horizontal swipe to step (vertical scroll left to
the browser via touch-action: pan-y), month overflow opening the day, no horizontal overflow at
360x800, drag to create, drag to move and resize (mouse and pen only), right-click menus, search.
Still to check on an Android phone: swiping between weeks and months feels right and never fights
vertical scrolling in the day grid, month agenda and list; long-press on an event opens its menu;
tap targets; the date picker opened from the title.

## Run Sol's kit checks here

Sol's ui/kit tests (theme tokens only, no inline styles) run on this app only when Sol bundles it, so a raw colour reached Sol before this repo noticed (2a08e0d). Mirror those checks in this repo's test suite.
