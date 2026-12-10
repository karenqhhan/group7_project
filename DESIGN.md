# Design notes

**Source:** visual inspiration taken from the Inspo design-system notes for a music marketplace (bandcamp.com, captured 2026-05-18, MIT-licensed extraction by Inspo / Together AI).
**Rule:** adapt, don't copy. No names, logos or assets from the source.

## What we took
- **Tone:** calm and lots of white space. Content (the crew) is the hero, the chrome stays quiet.
- **Type:** Helvetica Neue. h1 32/500, h2 24/500, small labels 12px uppercase, body 16/1.5, buttons 14px.
- **Color:** mostly white and `#222`, with muted, earthy accents.
  - Deep blue `#14449c` for the model tier and links.
  - Parchment `#ede3c2` for screening notes.
  - Rose `#a35e7a` for small markers.
  - Semantic green, yellow and red for status.
- **Spacing:** a 4px base (4 · 8 · 16 · 24 · 40 · 60).
- **Radii:** small (3–4px), plus pills (50px) for badges.
- **Borders:** hairlines, `rgb(34 34 34 / 8%)` subtle, `/32%` for inputs, `#222` strong.

Tokens live in `frontend/src/styles.css` (`:root`).

## Landing page and palette rules (Karen's brief)
- Structure: an index of the crew ecosystem, in this order:
  1. Hero with call to action
  2. Directory stats
  3. Bento grid of most-wanted roles
  4. "How it works" trio
  5. Survey quote
- Palette: `#14449c` blue, the dominant colour, used for surfaces (hero, model badges). `#e4505b` coral, the accent, used sparingly (main buttons only).
  - Muted supports: `#cac59d` sand, `#dca1e6` lilac (tinted), `#a35e7a` plum (small numerals).
- Hierarchy comes from type weight and scale (48/700 hero, 40/300 stats, 12px uppercase labels), not colour.
