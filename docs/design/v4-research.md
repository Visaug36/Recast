# Recast v4: design research

What makes a small, private, fast utility feel premium and human-made, and
what that means for Recast. Written before any option was drawn; the options
board (`v4-options.html`) is built from it.

The brief: Recast must look like a polished product worth showing in a
portfolio, must not look AI-generated or template-like, and must keep purple
as its brand colour. Everything already true of Recast still holds: no
backend, nothing uploaded, every asset from Recast's own origin, MIT-
compatible licences, the entry bundle budget, offline after install.

---

## 1. Trust: why someone hands a tool their private files

**Findings**

- People judge a site's look in about **50 milliseconds**, and that first
  judgement rarely changes with more time (Lindgaard et al., 2006, via
  NN/g). Visual appeal also shapes how usable a site is *remembered* to be.
- NN/g's four trust factors are **design quality**, **upfront disclosure**,
  **comprehensive, correct and current content**, and **connection to the
  rest of the web**. Login walls and forms that ask for details before giving
  value lower trust.
- Fogg's prominence-interpretation theory: what stands out is what gets
  judged. A loud element (an animated banner) costs credibility; a calm,
  specific statement earns it.

**What it means for Recast**

- Recast's whole promise ("your files never leave this device") is a trust
  claim. It should be **stated once, plainly and specifically, where the
  file is dropped**, not as a badge or a shield icon. Specific beats generic:
  "Converted in this tab. Nothing is uploaded." reads truer than "Secure and
  private".
- **Show the proof that already exists**: the offline status in the footer,
  "works with no internet" once installed, the MIT licence and the source on
  GitHub. That is NN/g's "connected to the rest of the web" for an
  open-source tool.
- No sign-up, no cookie banner, no newsletter box. Recast already has none;
  the restyle must not add decorative clutter that reads like it.
- Typos, broken links and inconsistent spacing are trust signals too. A
  design system with tokens is how this stays consistent across 45 pages.

## 2. The aesthetic-usability effect, and its trap

**Findings**

- Kurosu and Kashimura (Hitachi, 1995): 252 people rated 26 ATM layouts.
  How easy people *thought* a layout was matched its beauty more closely
  than how easy it actually was. Tractinsky (2000) replicated it.
- The trap: beauty hides usability problems in testing, because people
  forgive a pretty interface.

**What it means for Recast**

- A better-looking Recast will be *felt* to be easier, which is worth
  having. But every screen must still pass the existing behaviour checks
  unchanged, and the v4 testing guide should ask testers to do tasks, not
  rate looks.

## 3. Calm, fast, satisfying: speed and feedback

**Findings**

- Nielsen's three limits: **0.1 s** feels instant, **1 s** keeps the flow of
  thought, **10 s** is the limit of attention.
- The Doherty threshold: work stays engaging when the system answers in
  under about **400 ms**.
- Motion for UI feedback works best short: roughly 100 to 300 ms, shorter for
  small things and for things the person caused, longer only for large
  movements across the screen.
- Raycast's redesign was guided by three words, **fast, simple and
  delightful**: bigger targets for what matters, an action bar that teaches
  keyboard shortcuts, one icon set with shared stroke and corner rules.

**What it means for Recast**

- Every press needs an answer within 100 ms, even when the work takes
  seconds: the button changes, a progress line starts. Recast already has a
  progress bar; v4 should make the *first frame* of feedback instant and
  consistent across all 45 tools.
- Motion has three jobs only: **feedback** (pressed, done), **orientation**
  (where a panel came from) and **continuity** (a file card becoming a
  result card). Nothing moves for decoration. `prefers-reduced-motion` turns
  all of it into simple fades.
- The satisfying moment in a converter is **the result arriving**. That is
  where a small, well-made micro-interaction belongs: the file card settling
  into a "ready" state with the download as the one obvious next step.

## 4. Cognitive load: one obvious next step

**Findings**

- NN/g on first impressions: give the current task visual emphasis, avoid
  calls to action of equal weight, limit a page to about four colours and two
  typefaces.
- Hick's law: decision time grows with the number of choices.

**What it means for Recast**

- Recast has ten workspaces and 45 tools. The home page must not present
  them as a wall of equal cards. **The drop zone is the hero**; workspaces are
  a quieter index below, grouped and scannable.
- On a tool page there is one primary button. Everything else is secondary
  or tertiary in weight.
- The ten workspace accents (red for PDF, blue for Word...) stay, but are
  used only on small format marks, never on large fields, so purple stays
  the one brand colour.

## 5. Purple: which purples read as premium

**Findings**

- Purple was the rarest and most expensive dye for three thousand years
  (Tyrian purple from murex snails), so its link with luxury and rank is old
  and broad.
- A 2025 review of 128 years of colour-emotion research (Jonauskaite and
  Mohr) finds purple tied to an unusually varied set of feelings, which fits
  "creative". Rigorous evidence on colour and behaviour is still thin, so
  these are associations, not laws.
- The other side: a bright, mid-lightness violet with high chroma, especially
  in a gradient to blue or pink, has become the default look of AI-built
  sites (Tailwind's `indigo-500`/`violet-500` is often named). Designers now
  read it as "template".

**What it means for Recast**

- Premium purples are **deep and slightly warm** (plum, aubergine, mulberry)
  or **cool but desaturated** (iris, lavender grey), used with restraint
  against warm neutrals. Cheap purples are saturated mid-tones used
  everywhere, often in gradients.
- Recast's current `#5b1d8e` plum is already on the right side. v4 keeps a
  deep purple as the brand, uses it on **one** thing per screen (the primary
  action or the hero field), and builds the rest from purple-tinted neutrals.
- No purple-to-blue or purple-to-pink gradients. If a field needs depth, a
  tiny lightness shift within the same hue is enough.

## 6. Colour systems that behave

**Findings**

- Stripe moved its palette into a perceptually uniform space (CIELAB), so
  every hue's steps have the same lightness. Their rule of thumb: two colours
  **five steps apart** pass for small text, **four apart** for icons and
  large text.
- Linear rebuilt its themes in **LCH** and cut each theme from 98 variables
  to **three**: base, accent and contrast. Text and icons got darker in light
  mode and lighter in dark mode for more contrast.

**What it means for Recast**

- v4 tokens are defined in **OKLCH** (supported by every browser Recast
  targets), with a neutral scale tinted towards the brand hue and an accent
  scale, each 12 steps of even lightness. Light and dark come from the same
  scales, not two hand-picked sets.
- Contrast is a rule, not a check after the fact: text tokens are chosen
  five steps from their background and tested in `test/tokens.test.ts`, as
  today.

## 7. Typography

**Findings**

- Linear uses a display cut for headings and the text cut for body (Inter
  Display and Inter). iA Writer's whole product is the idea that type *is*
  the interface: one excellent face, generous size, nothing competing.
- The fonts most associated with template sites are Inter and the default
  system stack with no character; a distinct but quiet face does more for
  "made by a person" than any decoration.

**What it means for Recast**

- Two families at most: one sans for interface and text, plus either a
  mono for file names and sizes (Recast's numbers deserve tabular figures) or
  a serif for display only.
- All candidates are **SIL Open Font License** (compatible with MIT and
  self-hostable): Schibsted Grotesk and Spline Sans Mono (today's), Instrument
  Sans, Hanken Grotesk, Geist and Geist Mono, IBM Plex Mono, Fraunces, Source
  Sans 3, JetBrains Mono.
- A type scale with few steps (12, 14, 16, 20, 28, 40 on desktop) and
  sentence case everywhere, as now.
- Fonts stay self-hosted through `next/font/local`, subsetted, preloaded only
  where used, and counted against the bundle budget (fonts are CSS assets,
  not the JS budget, but they cost the first paint on a slow phone).

## 8. Icons

**Findings**

- Raycast's set works because one rule set (stroke width, corner radius) is
  applied to every icon.
- Emoji icons and mixed icon sets are among the clearest "template" tells.

**What it means for Recast**

- One set, one stroke, one corner rule. Candidates, all MIT or ISC: **Lucide**
  (ISC, outline, 1.5 to 2 px), **Phosphor** (MIT, six weights including
  duotone), **Tabler** (MIT, outline). Or Recast's own small set of
  geometric file glyphs, which would be the most distinctive.
- Only the icons used are bundled (each is an inline SVG component), so the
  set adds bytes per icon, not per library.

## 9. Spacing, density and corners

**Findings**

- Linear tested every layout from condensed to spacious. Raycast added an
  optional compact mode. Tools people keep open all day trend compact;
  tools people visit for one job trend airy.

**What it means for Recast**

- Recast is a visit-for-one-job tool, often on a phone: the default should
  be **comfortable**, not compact, with 44 px minimum touch targets on
  phones (24 px is the WCAG floor; 44 is Apple's guideline).
- A 4 px base grid, spacing tokens 4, 8, 12, 16, 24, 32, 48, 64.
- One corner radius family with three sizes (small for chips, medium for
  controls, large for cards). The choice of radius is one of the strongest
  personality signals, so it is on the options board.

## 10. Dark and light

- Both modes from one token set (section 6), following the system setting,
  as now. Dark mode is not inverted light mode: surfaces get lighter as they
  come forward, and the brand purple gets lighter and less saturated so it
  does not glow.

## 11. Students on cheap phones

**Findings**

- Alex Russell's *Performance Inequality Gap* (2024) sets the baseline at a
  phone of about $350 (Galaxy A51 class) on a 7 Mbps, 94 ms connection, and
  shows the gap between iPhones and budget Androids *widening* for
  JavaScript-heavy pages. A three-second first load leaves about 365 KB of
  JavaScript.

**What it means for Recast**

- The restyle must cost almost no JavaScript: it is CSS variables, fonts and
  SVG. No animation library, no component framework, no runtime theming
  library. Motion is CSS transitions; anything that needs JS (a spring) is
  optional.
- No blur-heavy glass on large areas (backdrop blur is expensive on cheap
  GPUs); a solid surface with a hairline does the same job.
- What a student keeps open in a tab: something that is **ready the moment
  the tab is clicked** (no splash, no re-layout), that remembers the last
  tool, and that works offline in a lecture hall. Recast does the last two
  already; v4 makes the "recent tools" row prominent on the home page.

## 12. References, and what each does well

| Product      | What it does well                                                         | Take for Recast                                    |
| ------------ | ------------------------------------------------------------------------- | -------------------------------------------------- |
| Linear       | Three-variable themes in LCH; display and text cuts; ruthless alignment   | OKLCH tokens; alignment to one grid                |
| Raycast      | Fast, simple, delightful; one icon rule set; shortcuts taught in place    | Teach Ctrl+K and paste in place; one icon set      |
| Things       | Calm: lots of space, few colours, motion that explains where things went  | Airy default; motion only for continuity           |
| iA Writer    | Type is the interface; nothing competes with the text                     | Let type carry hierarchy, not boxes                |
| Stripe       | Perceptual colour scales with contrast rules; precise, quiet docs         | Contrast by steps; precise copy                    |
| Vercel       | Monochrome with one accent; mono for technical facts                      | Mono for file names, sizes, formats                |
| Notion       | Neutral warmth; content first; small, consistent icons                    | Warm neutrals around the purple                    |
| Figma        | Tool chrome that recedes so the work stands out                           | Tool pages: the file is the hero, chrome recedes   |
| Arc          | Personality through colour and motion, used with confidence               | One confident brand moment per screen, not ten     |
| Apple apps   | Platform conventions: 44 pt targets, system behaviours, reduced motion    | Touch sizes; respect reduced motion                |
| Squoosh      | An open-source, in-browser converter that feels like a product            | The result view: before and after, size saved      |
| Excalidraw   | Open-source tool with a hand-made identity, not a template                | A distinctive mark beats a polished generic one    |

## 13. How to not look AI-generated

The patterns designers now read as "made by a model", gathered from the
articles listed below, and what Recast does instead:

| Tell                                                       | Instead                                                          |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| Centred hero, big headline, two buttons, three cards       | The drop zone is the hero; tools are an index, not a card grid   |
| Purple-to-blue gradients everywhere                        | Flat colour; one purple moment per screen                        |
| Default shadcn look: grey borders, `rounded-lg`, Inter     | A chosen face, a chosen radius, purple-tinted neutrals           |
| Emoji as icons                                             | One SVG icon set with one stroke rule                            |
| Soft shadows on every card                                 | Hairlines and surface steps; shadow only on what floats          |
| Generic copy ("Seamless", "Powerful")                      | Recast's own plain, specific copy (already a rule in CLAUDE.md)  |
| Even, "exhaled" spacing with no rhythm                     | A grid with deliberate tight and loose groupings                 |
| Decorative motion on load                                  | Motion only as feedback and continuity                           |

What makes it read as human-made is **specific decisions** that a default
would not make: a typeface with character, a corner radius chosen on
purpose, an index laid out like a reference book, details such as format
marks and file-size facts in a mono face, and copy with a voice.

---

## Sources

- Lindgaard et al. via NN/g, *First impressions and human automaticity*:
  https://nngroup.com/articles/first-impressions-human-automaticity/
- NN/g, *Trustworthy design* (four factors):
  https://nngroup.com/articles/trustworthy-design/
- *Aesthetic-usability effect*, Laws of UX:
  https://lawsofux.com/aesthetic-usability-effect/
- Kurosu and Kashimura, CHI 97: https://chi1997.acm.org/proceedings/paper/nt.html
- Tractinsky (2000), *What is beautiful is usable*:
  https://mycourses.aalto.fi/pluginfile.php/1645430/mod_folder/content/0/Tractinsky%20%282000%29.pdf
- *Doherty threshold*, Laws of UX: https://lawsofux.com/doherty-threshold/
- NN/g, *The 3 response time limits*:
  https://www.nngroup.com/videos/3-response-time-limits-interaction-design/
- NN/g, *Animation duration*: https://nngroup.com/articles/animation-duration
- Psychology Today, *What is it about purple* (2025):
  https://www.psychologytoday.com/us/blog/defining-memories/202509/what-is-it-about-purple
- Linear, *How we redesigned the Linear UI*:
  https://linear.app/blog/how-we-redesigned-the-linear-ui
- Stripe, *Designing accessible color systems*:
  https://stripe.com/blog/accessible-color-systems
- Raycast, *A fresh look and feel*: https://raycast.com/blog/a-fresh-look-and-feel
- Alex Russell, *The Performance Inequality Gap, 2024*:
  https://infrequently.org/page/2/
- *AI design isn't ugly, it's fluent, and that's the problem*:
  https://uxdesign.cc/ai-design-isnt-ugly-it-s-fluent-and-that-s-the-problem-131b2f4eb78c
- *Why every AI-built website looks the same*:
  https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p
- Fonts: each family's licence is the SIL Open Font License 1.1, as listed in
  its Fontsource package.
- Icons: Lucide (ISC), Phosphor (MIT), Tabler (MIT), per each project's
  licence file.
