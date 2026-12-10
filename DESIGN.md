# Design notes (CrewCall)

**Source:** visual inspiration from the Inspo design-system notes for a travel-search site (hopper.com, captured 2026-05-18, MIT-licensed extraction by Inspo / Together AI).
**Rule:** adapt, don't copy. No names, logos, images or other assets from the source.

## What we took
- **Tone:** clean, airy and precise. White surfaces, with the crew and roles doing the visual work. Macrostructure is an "ecosystem index": hero with CTA, then a grid for discovery, then a feature trio.
- **Type:** Proxima Nova (falls back to Montserrat, Helvetica Neue, Arial). Hierarchy comes from weight and scale, not colour.
- **Capitalization:** Title Case for every heading, field label, tab and button ("Project Title", "Hours Per Shoot Day", "Post & Find Crew"). Short words (a, an, the, and, or, of, to, in, on, for) stay lowercase unless they come first or last. Hints and body text stay in sentence case.
- **Forms:** long forms are split into sections ("Project Details", "Shoot Details", "Crew Positions") shown as pale-blue bands, so they never read like field labels.
  - Hero h1 62/800; section h3-style headings 32/800; card titles 20/700; body 16/1.5; buttons 15–17/700.
- **Color:** muted, cool, almost monochrome.
  - Ink `#223152` (navy) for text and the primary buttons.
  - Accent `#b9d4ee` (pale sky) for the featured tile, tier badge and step numbers, and `#e7f1fa` as a very light tint for the hero fade, the quote and notes.
  - Support `#4c9cd4` (focus rings, small dots) and `#6793a7` (eyebrow, citations), used sparingly.
  - Muted `#b0bacd` and hairline `#e6e9ef` for borders.
  - Semantic green, orange and red for status only.
- **Spacing:** 4px base. Section rhythm 8 · 16 · 24 · 48 · 68.
- **Radii:** 8px inputs, 12px cards and tiles, 50px pills for buttons, nav and badges.
- **Container:** max width 1124px. Sticky, slightly translucent nav.

Tokens live in `frontend/src/styles.css` (`:root`).

## Landing page order
1. Hero with call to action (light sky fade, navy headline, navy pill CTA)
2. Directory stats in three outlined cards
3. Grid of the most-wanted roles (one large featured tile)
4. "How it works" trio
5. Survey quote (exact wording)
