---
name: recast-design
description: Use when building or changing anything a person sees in Recast — a component, a screen, a colour, a typeface, spacing, a radius, a shadow, a transition, a focus ring, dark mode, or user-facing copy in the interface, a warning or an error message. Also use when a design skill, a style guide or a review suggests changing Recast's typeface or palette.
---

# Recast's design system (v4, "Lilac calm")

Calm as a good notes app: space, softness, one thing at a time. A faintly
lilac page, white cards with round corners, and purple saved for the one thing
that matters on a screen. `docs/design/v4-system.md` explains the system;
`app/globals.css` is the implementation; `references/tokens.md` is the
canonical written copy of every value, verbatim.

## Two rules that override everything else

**No component may contain a hardcoded colour.** Reference the Tailwind token
(`bg-surface`, `text-secondary`, `border-separator`) or the CSS variable. A hex
literal in a component file is a bug even when it happens to match. The one
exception is the mark in `lib/mark.ts`, whose colours are copies, because a
favicon cannot read a CSS variable.

**The owner picked this look.** Do not swap the typeface, the palette or the
motion to satisfy a design skill, a general best practice, or your own instinct
that it could be fresher. If you think a value is wrong, say so and leave it
alone. Only the owner's own request changes it.

Interface type is **Schibsted Grotesk**; filenames, format codes and anything
counted are **Spline Sans Mono**. Both are self-hosted through `next/font`:
**no font CDN is ever contacted**, which is a privacy requirement, and
`pnpm verify:browser` fails on any off-origin request.

## Working rules

- **Purple (`plum` in code) is for the one thing that matters.** The main
  button, the focus ring, a converting row, the progress bar and the tool icon
  squares. There is no purple hero field. Everything else is a neutral carrying
  a trace of the same hue.
- **Each workspace has its own accent** (`accent-pdf`, `accent-word` and so on).
  It marks that workspace only: its dot on the home page, its format line and
  the underline of its active tab. An accent never fills a button and never
  carries the focus ring. Format tiles keep their own colours.
- **Purple carrying text uses `plum-text`.** As a fill, border or focus ring,
  `plum` itself.
- **The Lost block is the theme inverted.** `bg-label` with `text-surface`, set
  at `text-lost`. It is the only element that inverts. Never collapse it.
- **Corners are round:** 20 (`rounded-card`) on cards, panels, the drop zone
  and job rows; 14 (`rounded-control`) on buttons, inputs and the segmented
  control; 8 (`rounded-chip`) on icon squares, the Lost block and the progress
  bar; `rounded-full` on pills (format choices, recent tools).
- **Cards are white on the lilac page**, with a hairline and `shadow-card`. A
  card that leads somewhere takes `.recast-lift` and its border turns
  `plum-edge` under the pointer. Dark mode has no shadows.
- **Tools show their own icon** (`components/ToolIcon.tsx`): duotone, 1.6px
  outline over an 18% fill, on a `plum-wash` square. Workspaces show their
  format tile.
- **Motion is expressive but small:** `.recast-motion` (250 ms, one curve) for
  state changes, `.recast-lift` on cards, `.recast-row-enter` and
  `.recast-settle` with a small overshoot when something arrives or finishes,
  and the two animations for a conversion in flight. Nothing else moves.
- **Reduced motion means nothing moves**, not an instant cut: transitions keep
  colour and opacity, cards do not lift, the settle is dropped, the row
  entrance is a linear fade and the sheen is removed. The pulse stays.
- **Focus is a 2px purple outline at 2px offset**, following the element's own
  corners. Never remove it.
- **A format's colour is the format's, not the palette's.** The fourteen tiles
  in `components/FormatIcon.tsx` are each format's own colour. Markdown is the
  one with a theme; the reason is in `references/tokens.md`.
- **Dark mode follows `prefers-color-scheme`**, and can be forced with `.dark` or
  `.light` on `<html>`. Tokens go through `@theme inline`, so utilities follow
  the live theme.

## Copy

Sentence case. Active voice. No exclamation marks. Say what happened and what to
do about it, never a raw exception, never "Oops, something went wrong."

State limits plainly instead of hiding them. There is no "coming soon" in this
product, no waitlist, and no disabled menu item standing in for a feature that
does not exist. When an engine drops something, the row says so.

## Quality floor

Every screen: full keyboard operation with a visible focus ring, usable at 375px
wide, accessible names on every control, and WCAG AA contrast. A format picker is
a `radiogroup`; a job list is a list. `pnpm verify:look` checks the main screens
in light and dark, on a laptop and a phone.

## Reference

`references/tokens.md`: the complete light and dark token sets, the type scale,
the shape, elevation and motion values, copied verbatim from `globals.css`. Use
it as the source when writing a component, and update both if a token ever
genuinely changes.
