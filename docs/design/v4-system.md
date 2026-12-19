# Recast 4 design system: "Lilac calm"

Picked by the owner on 2026-12-19 from the options board
(`docs/design/v4-options.html`), with one change: the fonts are the board's
first pairing, Schibsted Grotesk with Spline Sans Mono. The research behind it
is in `docs/design/v4-research.md`; why each choice won is in
`docs/DECISIONS.md` under "Recast 4".

**Mood:** calm as a good notes app. Space, softness, one thing at a time.

Every value below lives in `app/globals.css` and is copied verbatim into
`.claude/skills/recast-design/references/tokens.md`, which a test keeps in
step. This page says what each value is for.

## 1. Colour

### The purple

Amethyst, mixed in OKLCH at hue 302 and shipped as hex.

| Role                     | Token        | Light     | Dark      |
| ------------------------ | ------------ | --------- | --------- |
| Main button, focus ring  | `plum`       | `#793cbb` | `#8953ca` |
| Main button under cursor | `plum-deep`  | `#672ca3` | `#7743b2` |
| Purple text              | `plum-text`  | `#753db3` | `#d0b5fb` |
| Soft squares, drop zone  | `plum-wash`  | `#f6f0ff` | `#20162d` |
| Dashed border, hover rim | `plum-edge`  | `#cdb8f0` | `#513a70` |
| Progress groove          | `plum-track` | `#ebe0ff` | `#322248` |

**Rule: one purple moment per screen.** The main button is purple. Cards,
headings and the page are not. A screen with three purple things has two too
many.

### The neutrals

Each carries a trace of hue 302, so the greys sit with the purple.

| Role                    | Token       | Light     | Dark      |
| ----------------------- | ----------- | --------- | --------- |
| Page                    | `canvas`    | `#faf8ff` | `#100d14` |
| Cards, panels           | `surface`   | `#ffffff` | `#19151f` |
| Wells, segmented track  | `fill`      | `#f3edfd` | `#241f2c` |
| Hairlines               | `separator` | `#e4deee` | `#2b2634` |
| Button and input rims   | `control`   | `#cec6db` | `#403a4a` |
| Headings, primary text  | `label`     | `#1a1622` | `#f1eff5` |
| Prose                   | `ink`       | `#3a3543` | `#d3cfd9` |
| Supporting text         | `secondary` | `#5d5867` | `#ada8b7` |
| Hints, arrows at rest   | `tertiary`  | `#6b6674` | `#9e98a7` |

All text colours clear WCAG AA (4.5:1) on every surface in their theme.

### Workspace and format colours

Unchanged from v3: each workspace keeps its accent for its dot, its format line
and its tab underline, and each format keeps its own tile colour. They are how a
PDF is told from a Word file at a glance, so they are not restyled.

## 2. Type

Schibsted Grotesk for everything a person reads; Spline Sans Mono for file
names, format codes and anything counted. Both are served from Recast's own
origin. The scale is unchanged from v3 (`hero` 44, `title` 29, `heading` 19,
`lead` 17, `body` 15, `small` 14.5); v4 changes where it sits, not its sizes.

- Headings are `label`, never purple.
- Supporting text is `secondary`.
- Mono is for data, never for decoration, with one exception: the small label
  above the home page heading, which names the version.

## 3. Spacing

Airy. Cards have 20 to 24px of padding, grids have 14px gaps, sections have 56px
between them on a laptop. Targets are at least 44px tall on a phone.

## 4. Shape

| Token             | Radius | Used on                                         |
| ----------------- | ------ | ----------------------------------------------- |
| `rounded-chip`    | 8px    | Tool icon squares, the Lost block, progress bar |
| `rounded-control` | 14px   | Buttons, inputs, the segmented control          |
| `rounded-card`    | 20px   | Cards, panels, the drop zone, job rows          |
| `rounded-full`    | pill   | Format choices, recent tools, the version label |

## 5. Elevation

Light mode only: `shadow-card` (a soft, purple-tinted 8px blur) on every card,
`shadow-lift` on a card under the pointer. Dark mode uses hairlines alone,
because a shadow on near-black cannot be seen.

## 6. Icons

- **Tools:** duotone icons drawn for Recast (`components/ToolIcon.tsx`), 24-unit
  grid, 1.6px round outline over the same shape at 18% opacity, in `plum-text`
  on a `plum-wash` square with 8px corners.
- **Workspaces and formats:** the format tiles (`components/FormatIcon.tsx`).
- **Interface marks** (arrows, camera, close): single-colour outlines, inline.
- **The mark:** a page whose folded corner turns into a loop arrow, drawn once
  in `lib/mark.ts`. On a tab it stands alone; on a home screen it sits on a
  lilac square.

No emoji, no icon font, nothing fetched.

## 7. Motion

Expressive, but small, and never in the way.

| What                    | How                                          |
| ----------------------- | -------------------------------------------- |
| State changes           | 250ms, `cubic-bezier(0.32, 0.72, 0, 1)`      |
| A card under the cursor | Rises 2px, shadow grows (`.recast-lift`)     |
| A row arrives           | 380ms rise with a small overshoot            |
| A result is ready       | The download button settles in (380ms)       |
| A conversion runs       | The word pulses and a sheen crosses the bar  |

With reduced motion turned on, nothing moves: colour still changes, a row
fades in, the conversion still pulses.

## 8. Layout

- **Home:** the promise and the numbers on the left, a white "Just convert"
  card with the drop zone on the right; below, the workspaces as cards in three
  columns, each with its format tile, a short summary and an arrow.
- **Workspace:** the tile and name; a "What to make" card with a segmented
  control for direction; the drop zone and queue; then the workspace's tools as
  cards with their own icons.
- **Tool screens:** the same cards and controls, so every tool feels like the
  same app.
- **Phone:** everything stacks to one column, cards keep their corners and
  padding, nothing scrolls sideways (`pnpm verify:look` checks it).

## 9. What it must never look like

Generic gradients, default component-library styling, emoji icons, a centred
hero with three cards, purple on everything. If a screen starts drifting that
way, take purple away first.
