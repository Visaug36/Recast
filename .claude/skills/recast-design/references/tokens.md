# Recast's tokens, verbatim

The canonical written copy of every design value in `app/globals.css`. This is
v4, "Lilac calm": the system is described in `docs/design/v4-system.md`, which
says why each value is what it is. If any two disagree, `globals.css` is what
ships, and `test/tokens.test.ts` fails until this file matches it.

## Colour

Surfaces, text weights, the purple family (still named `plum` in code so no
component had to change its class names), the ten workspace accents, the
Markdown tile's pair and one derived value. Every colour in the interface is one
of these, except the format tiles, which are each format's own and live in
`components/FormatIcon.tsx`, and the mark, whose two colours are copies of
`plum` and `on-plum` in `lib/mark.ts`.

The purple is Amethyst, mixed in OKLCH at hue 302 and written as sRGB hex so
every supported browser reads it. The neutrals carry a trace of the same hue.

| Token                 | Tailwind                   | Light     | Dark      | Use                                               |
| --------------------- | -------------------------- | --------- | --------- | ------------------------------------------------- |
| `canvas`              | `bg-canvas`                | `#faf8ff` | `#100d14` | Page background, faintly lilac                    |
| `surface`             | `bg-surface`               | `#ffffff` | `#19151f` | Cards, panels, the palette                        |
| `fill`                | `bg-fill`                  | `#f3edfd` | `#241f2c` | Inset wells, the segmented control                |
| `separator`           | `border-separator`         | `#e4deee` | `#2b2634` | Every hairline                                    |
| `control`             | `border-control`           | `#cec6db` | `#403a4a` | Buttons and inputs, one step stronger             |
| `label`               | `text-label`               | `#1a1622` | `#f1eff5` | Primary text, and the Lost block                  |
| `ink`                 | `text-ink`                 | `#3a3543` | `#d3cfd9` | Running prose                                     |
| `secondary`           | `text-secondary`           | `#5d5867` | `#ada8b7` | Supporting text                                   |
| `tertiary`            | `text-tertiary`            | `#6b6674` | `#9e98a7` | Hints, arrows at rest                             |
| `plum`                | `bg-plum`                  | `#793cbb` | `#8953ca` | Main buttons, focus ring, the progress bar        |
| `plum-deep`           | `bg-plum-deep`             | `#672ca3` | `#7743b2` | A main button under the pointer                   |
| `plum-text`           | `text-plum-text`           | `#753db3` | `#d0b5fb` | Purple carrying text                              |
| `plum-edge`           | `border-plum-edge`         | `#cdb8f0` | `#513a70` | Dashed drop zone border, a card under the pointer |
| `plum-wash`           | `bg-plum-wash`             | `#f6f0ff` | `#20162d` | Drop zone, tool icon squares, a converting row    |
| `plum-track`          | `bg-plum-track`            | `#ebe0ff` | `#322248` | The progress bar's groove                         |
| `on-plum`             | `text-on-plum`             | `#fdfbff` | `#fdfbff` | Text on purple                                    |
| `on-plum-soft`        | `text-on-plum-soft`        | `#ece3fc` | `#ece3fc` | Supporting text on purple                         |
| `format-md`           | (SVG `fill`)               | `#1f1d26` | `#f3f1f7` | The Markdown tile's field                         |
| `format-md-ink`       | (SVG `fill`)               | `#ffffff` | `#1f1d26` | The Markdown tile's letterform                    |
| `accent-pdf`          | `text-accent-pdf`          | `#c8332b` | `#f0766d` | The PDF workspace's colour                        |
| `accent-word`         | `text-accent-word`         | `#23509c` | `#7aa5ec` | The Word workspace's colour                       |
| `accent-powerpoint`   | `text-accent-powerpoint`   | `#b8431a` | `#f08a5d` | The PowerPoint workspace's colour                 |
| `accent-data`         | `text-accent-data`         | `#1a6f41` | `#5cc48a` | The Excel and data workspace's colour             |
| `accent-images`       | `text-accent-images`       | `#a3306b` | `#e47bb0` | The Images workspace's colour                     |
| `accent-text`         | `text-accent-text`         | `#44607f` | `#9ab5d6` | The Text and Markdown workspace's colour          |
| `accent-ebooks`       | `text-accent-ebooks`       | `#17666b` | `#5cc4c9` | The eBooks workspace's colour                     |
| `accent-opendocument` | `text-accent-opendocument` | `#35659f` | `#8fb2e0` | The OpenDocument workspace's colour               |
| `accent-qr`           | `text-accent-qr`           | `#3d4a5c` | `#a9b6c8` | The QR Studio workspace's colour                  |
| `accent-media`        | `text-accent-media`        | `#8b5300` | `#e0a84f` | The Media workspace's colour                      |

`format-md` is the only format tile with a theme, and deliberately so. The other
thirteen keep one colour in both, and all fourteen live in
`components/FormatIcon.tsx`; Markdown's field is near-black, which is the
format's identity and is invisible against a dark card, so it inverts rather
than greying into the neighbouring `txt` tile. `components/FormatIcon.test.tsx`
holds that rule.

`on-plum` and `on-plum-soft` are the same in both themes on purpose: they sit on
purple, which is itself a token, so they follow it rather than the page.

### Contrast

Every text colour clears WCAG AA on `canvas`, `surface`, `fill` and `plum-wash`
in its theme. The weakest pairs are `tertiary` on `fill` (4.86:1 light, 5.74:1
dark) and white on the dark theme's `plum` (4.92:1).

### Workspace accents

The ten `accent-*` values are each workspace's own colour. They mark a workspace
and nothing else: its dot on the home page, its format line, the underline of
its active tab. Purple is still the brand: main buttons, the converting row and
the focus ring never take an accent.

### Why `ink` is not called `body`

Tailwind resolves `text-<name>` against both the font-size and the colour
namespaces. With a `--text-body` size **and** a `--color-body`, `text-body`
means whichever one Tailwind reaches first, so the colour is `ink` and the size
keeps `body`.

### The Lost block

It has no tokens of its own. It is `bg-label` with `text-surface`, which makes
it the theme inverted: a dark block in light mode, a light one in dark.

### Derived

```css
--canvas-blur: color-mix(in srgb, var(--canvas) 84%, transparent);
```

The sticky header's glass, derived from `--canvas` so it follows the theme.

## Type

Schibsted Grotesk for the interface, Spline Sans Mono for filenames, format
codes and anything counted. Both self-hosted through `next/font`: **no font CDN
is ever contacted**, which is a privacy requirement, asserted by
`pnpm verify:browser`.

| Token      | Size   | Line | Weight | Tracking | Use                             |
| ---------- | ------ | ---- | ------ | -------- | ------------------------------- |
| `hero`     | 44px   | 1.08 | 800    | -0.025em | The one h1 on the home page     |
| `title`    | 29px   | 1.2  | 700    | -0.02em  | A page's heading                |
| `section`  | 26px   | 1.2  | 700    | -0.02em  | A section below the hero        |
| `heading`  | 19px   | 1.3  | 700    | none     | Subheads                        |
| `wordmark` | 21px   | 1    | 700    | -0.015em | "Recast" in the header          |
| `lead`     | 17px   | 1.6  | 400    | none     | The hero paragraph              |
| `prose`    | 15.5px | 1.65 | 400    | none     | Running prose                   |
| `body`     | 15px   | 20px | 400    | none     | Controls and labels             |
| `small`    | 14.5px | 1.55 | 400    | none     | Captions, caveats, notices      |
| `lost`     | 19px   | 1.4  | 500    | none     | A `lost` warning, and only that |

## Shape

```css
--radius-chip: 8px; /* tool icon squares, the Lost block, the progress bar */
--radius-control: 14px; /* buttons, inputs, the segmented control */
--radius-card: 20px; /* cards, panels, the drop zone, job rows */
```

Pills (format choices, recent tools, the hero label) use `rounded-full`.

## Elevation

```css
--elevation-card: 0 1px 2px rgb(52 28 84 / 0.05), 0 8px 24px rgb(52 28 84 / 0.06);
--elevation-lift: 0 1px 2px rgb(52 28 84 / 0.06), 0 12px 32px rgb(52 28 84 / 0.1);
```

Exposed as `shadow-card` and `shadow-lift`. Both are `none` in dark mode, where
a shadow on near-black is invisible and the hairline does the work.

## Motion

```css
--ease-recast: cubic-bezier(0.32, 0.72, 0, 1); /* 250ms, via .recast-motion */
--ease-settle: cubic-bezier(0.34, 1.56, 0.64, 1); /* a small overshoot */
```

| Class               | What                                                    |
| ------------------- | ------------------------------------------------------- |
| `.recast-motion`    | 250ms on colour, border, opacity and transform          |
| `.recast-lift`      | A card rises 2px and its shadow grows under the pointer |
| `.recast-settle`    | 380ms settle as a download button appears               |
| `.recast-caret`     | 150ms rotation on a notes disclosure                    |
| `.recast-pulse`     | 2.2s ease-in-out, the word "Converting"                 |
| `.recast-sheen`     | 2.4s linear, the highlight crossing the bar             |
| `.recast-row-enter` | 380ms settle as a row appears                           |

Under `prefers-reduced-motion: reduce`, nothing moves: transitions keep colour
and opacity, cards do not lift, the settle is dropped, the row entrance becomes
a linear fade and the travelling sheen is removed. The pulse stays: a
conversion in flight still has to look like one.

## Focus

```css
:focus-visible {
  outline: 2px solid var(--plum);
  outline-offset: 2px;
}
```

The ring follows each element's own corners. Never removed.
