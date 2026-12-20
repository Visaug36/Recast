# Stages

How Recast got here, newest first. One entry per stage: **what shipped**, **what
broke**, **what it taught**. Skimmable in a minute — that is the whole point of
it.

Bugs are **counted here and described elsewhere.** Each one has a full entry in
`.claude/skills/probe/references/known-bugs.md` with its symptom, how it was
detected, the root cause and the test that now pins it. Repeating that here
would be two places to keep true, and the numbers below are the link.

---

## v4 — Lilac calm · 19 Dec

**Shipped.** The look picked from the options board: Amethyst purple mixed in
OKLCH, a lilac page with white round-cornered cards, soft shadows in light
mode, a small settle when a row arrives or a result is ready, a drawn duotone
icon for each of the 34 tools, one heading for every tool screen, and a new
mark (a page whose corner folds into a loop) for the header, favicon and app
icons. On a phone the drop card now comes straight after the heading. Fonts
stay Schibsted Grotesk and Spline Sans Mono. A new `verify:look` check opens
nine screens in light and dark on a laptop and a phone, and writes small
screenshots into the CI log.

**Broke.** One thing, caught by the contrast check: stage 1 gave the shared
button classes a white fill, and where a chosen option layers purple on top
the white could win, leaving white text on white (1.03:1). Fixed, with
`test/button-fills.test.ts`.

**Taught.** A token restyle is safe only where every class has one owner. Two
background utilities on one element leave the winner to stylesheet order, so a
shared class must not paint what its callers paint.

---

## v3 review · 19 Dec

**Shipped.** A full review of everything v3 added, about forty fixes, each with
a test, and two new browser checks: `verify:everywhere` (every page in
Chromium, Firefox and WebKit at three window sizes, each tool's main job in
Firefox and WebKit, and a small cheap Android screen upright and sideways)
and `verify:odd` (empty, damaged, wrong and locked files on every tool, 60
files at once, two million characters, and every tool offline). The v4
design research and options board, in `docs/design/`.

**Broke.** Bugs 31 to 35, all found by reading the code rather than by a
failing check: a script hole in the document editor, print layouts dropping
every annotation, Stop ignored in Media, Google Docs pastes in bold, and
highlights crossing the gutter of two-column papers. The new checks' first
run found no app bug in Firefox, WebKit, the small phone or offline; five of
its checks were themselves wrong and were fixed.

**Taught.** Fifteen green browser checks covered the happy paths well and the
odd ones not at all; the reading found what the checks could not ask.

---

## v3.5 — Word counter and documents · 19 Dec

**Shipped.** Two tools in Text and Markdown. The word counter: words,
characters with and without spaces, sentences, paragraphs, reading and
speaking time, for typed or pasted text or a text file, in any language.
Write a document: headings, bold, italic, underline, strike out, lists,
quotes, tables that grow and shrink, and pictures, saved as Word, PDF or
Markdown, with the draft kept on the device between visits.

**Broke.** A paste from a web page fetched its pictures before dropping them
(bug 30), found by the privacy check. A picture placed inside a table cell or
a list would have been dropped on saving, so the caret now moves to just after
that block first.

**Taught.** Rebuilding the editor's content from a small model makes paste
safe and every export agree with every other.

---

## v3.4 — Media · 19 Dec

**Shipped.** A Media workspace with five tools: Convert a video (MP4, WebM,
MOV, MKV), Video to sound (MP3, M4A, Opus, WAV, with an optional part),
Trim video or audio with a preview, Make a video smaller (fit for WhatsApp,
fit for email, just smaller, or under a size) and Video to GIF. Mediabunny on
WebCodecs; LAME for MP3 as a separate file. `verify:media` records its own
test video in the page and reads every download back.

**Broke.** MP3s came out at 32 kbps (bug 28), found by a unit test. The GIF
step froze the tab (bug 29): a median-cut loop from Stage E that could never
end, found only because the browser check hung.

**Taught.** A media test does not need a media file: the browser can record
one, and Node can write a WAV.

---

## v3.3 — QR Studio · 19 Dec

**Shipped.** A QR Studio workspace: a maker for links, text, Wi-Fi, contact
cards, email, SMS, phone numbers, places and events, with dot and corner
shapes, colours, gradients, a logo and a frame with a caption, saved as PNG,
SVG or PDF; a batch maker from a list into one ZIP; and a reader for the
camera, a picture or a pasted screenshot that never opens anything by itself.

**Broke.** Two corner styles that did not scan, caught by the test that
decodes all 240 offered combinations (bug 27). They are not offered.

**Taught.** A promise about every combination needs a test over every
combination.

---

## v3.1 and v3.2 — Annotate a PDF, Print layouts · 19 Dec

**Shipped.** Annotate a PDF: highlight, underline and strike out across words,
a pen, text boxes, sticky notes and picture stamps, with undo, saved into the
PDF as real annotations or locked into the pages. Print layouts: handouts with
note lines, pages per sheet, booklets in saddle-stitch order, and the folded
sheet (tarheyyi).

**Broke.** On phones, a pen stroke could die before it began (bug 26), found
by `verify:mobile` in CI.

**Taught.** Run the phone check on every new drawing tool: a mouse never
finds what a finger does.

---

## Recast v3 — the plan · 19 Dec

Five features, one stage each, on the `v3` branch and one pull request. Every
stage ends with the unit tests, lint, typecheck, build, the bundle budget and
**every** browser check passing, and a commit. Each new tool gets its own
browser check that drives the real interface in Chromium, reads the download
back, and fails on any request that leaves the origin or carries a body.

| Stage | Feature                                                                                                                                                                                                                     | Built with                                                                                                                                                      | Why that and not something else                                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v3.1  | **Annotate a PDF**: highlight, underline, strike out, pen, text boxes, sticky notes, picture stamps, undo and redo, saved into the PDF as real annotations                                                                  | pdf.js (already here) to draw the pages and find the words; Recast's own editor on top; pdf-lib (already here) to write each annotation with its own appearance | pdf.js's own editor has no underline, strike-out or sticky-note tool, needs its whole viewer on the main thread, and looks like pdf.js rather than Recast. pdf-lib writes every type the PDF standard has.                                   |
| v3.2  | **Print layouts**: handouts (2, 3, 4, 6 or 9 per page, lines for notes optional), pages per sheet, booklets in saddle-stitch order, and the folded sheet (tarheyyi)                                                         | pdf-lib's `embedPages`, already here                                                                                                                            | Imposition is arithmetic on page order and placement; no library does it better than forty lines that are tested.                                                                                                                            |
| v3.3  | **QR Studio**: a maker for nine kinds of code with dot and corner shapes, colours, gradients, a logo and a frame, exported as PNG, SVG and PDF, plus a CSV batch; a reader for the camera, a picture or a pasted screenshot | `qrcode-generator` (MIT) for the matrix; Recast's own drawing; `jsqr` (Apache-2.0) to read                                                                      | `qr-code-styling` (MIT) draws through the DOM, cannot be checked in Node, and bundles the same generator. Drawing the shapes ourselves means every style can be decoded in a unit test, which is the promise: nothing offered fails to scan. |
| v3.4  | **Media**: video or audio to MP3 and other audio, convert between MP4, WebM, MOV and MKV, trim, compress with presets and a target size, video to GIF                                                                       | `mediabunny` (MPL-2.0) on the browser's WebCodecs; LAME for MP3 from `@mediabunny/mp3-encoder`'s worker file; Recast's own GIF writer from Stage E              | ffmpeg.wasm is GPL with most codecs, about 30 MB, and fast only with SharedArrayBuffer, which GitHub Pages cannot enable. WebCodecs uses the device's own encoders.                                                                          |
| v3.5  | **Utilities** in Text: a word counter with reading and speaking time, and a document editor that saves Word, PDF and Markdown                                                                                               | `docx` and `pdfmake`, already here                                                                                                                              | Both writers are already shipped and tested; the editor only has to describe the document to them.                                                                                                                                           |

Two new workspaces, QR Studio and Media, take their own accent and tile, in
the same family as the other eight. Every new page is lazy: the home page
loads none of their code, and the entry chunk stays inside its 200 KB.

---

## The mega check (v2) · 12 Dec

**Shipped.** Paste into every tool, four shortcuts on the installed icon, and
two fixes from trying odd shares: a document and a photo shared together are
now offered to the two tools that take them, each saying how many it takes,
and an empty file is called empty rather than sent to a PDF tool. The browser
check now shares nothing, shares a PDF named with accents and an emoji beside
a photo and a program, and pastes a screenshot.

**Broke.** The two above, both found by trying them. Every earlier stage's
browser check passed unchanged with the service worker in front, which is the
regression check for A to E.

**Taught.** A tool that receives files from outside meets inputs nobody
designed for. Each odd case took one test to find.

---

## Stage F (v2) — Install it, use it offline · 11 Dec

**Shipped.** Recast is a progressive web app. A manifest with three icons
(192, 512 and a maskable 512) makes it installable; a hand-written service
worker keeps every page and the app at install, checking each file against the
hash it was built with, then keeps the conversion engines, and keeps the text
reader and the CJK fonts on first use or on "Keep them now". The footer says
how far along it is. Pages open offline, a folder without its slash is
redirected, and an unknown page is the 404 page. A new version is announced
with a Reload button and never swaps the page by itself. On Android and in
desktop Chrome or Edge, "Share to Recast" and "Open with Recast" land on a new
open page that lists the files and offers the tools that take them; the file
goes to the chosen tool through the hand-off Images to PDF already used, now
shared by every screen. A tenth browser check, `verify:pwa`, installs it,
shares and opens a file, publishes a new version, then shuts the server and
converts, merges, converts a picture and reads text offline. No new
dependency.

**Broke.** In development: a Word file was called unreadable on the open page,
because detection only says "look inside the zip" for it. The open page now
treats that as a document.

**Taught.** Offline is a promise about every file, not most of them. The
install refuses to finish rather than keep one file that does not match its
hash, because a half-kept app fails later, offline, where nothing can be done.

---

## Stage E, a good result at the edges (v2) · 11 Dec

**Shipped.** Every edge case that holds a picture now gives a full one. Big
photos keep their size (48 and 144 megapixels, up to 16,384 × 16,384), held
only by the browser's memory and canvas; animated GIF, PNG and WebP stay
animated when converted, rotated or resized, through Recast's own GIF, APNG
and animated WebP writers; GIF and AVIF are taken; a cut-off or damaged
picture keeps the part that can be read; pictures up to 1 GB are taken; and
sizes like 12.5 are rounded rather than refused. The edge check now judges
the results themselves: every frame, its timing and its colours.

**Broke.** Nothing yet; the browser check runs in CI with this pull request.

**Taught.** Refusing well is not the same as doing well. The first pass at
the edges checked the sentences; this one checks the pictures.

---

## Stage E, at the edges (v2) · 11 Dec

**Shipped.** A ninth browser check, `verify:image-edges`, that runs the image
tools on one pixel, a 16,384-pixel line, 48 and 144 megapixels, the biggest
exact size, sizes typed wrong, damaged, empty and misnamed files, HEIC, GIF and
AVIF, the 100 MB limit, animated WebP and PNG, a CMYK JPEG, all eight EXIF
orientations, see-through pictures, and a batch of sixty with two files of the
same name. Pictures are now opened one at a time when added, in the image tools
and in Images to PDF, so adding sixty photos holds one decoded photo rather
than sixty. Sizes typed in Arabic or Persian digits are read.

**Broke.** Four of the 52 checks on the first run: the pixel limit passed by
rounding, a file called just `.jpg` coming back hidden, an AVIF called HEIC,
and a memory warning that counted a huge photo at the size it is drawn rather
than decoded. Bugs 22 to 25.

**Taught.** The odd inputs found real bugs in a day of ordinary ones passing.
A unit test had pinned one of them as correct.

---

## Stage E (v2) — The image tools · 11 Dec

**Shipped.** Five batch tools in the Images workspace, each at its own page
under `/w/images/`: convert between JPEG, PNG and WebP; resize by a
percentage, to fit a box, or to an exact size, with "Never make an image
bigger" on by default; compress at a chosen quality, optionally to a longest
side, showing the sizes before and after; crop every picture to one shape,
each crop centred on its own picture and movable by drag or arrow keys; and
rotate or flip. Any number of pictures go in, run one at a time in the worker,
and each row has its own outcome, Retry and Remove, with Download all as ZIP.
Photos are read the right way up from their camera turn first. A PNG made into
a JPEG gets white behind its see-through areas, and says so. Camera details are
left out of anything re-drawn, and the row says that too. A picture already
in the asked-for shape, or one that compressing would make bigger, is kept
byte for byte. WebP is only offered where the browser can write it. The home,
workspace, palette and matrix pages pick the five tools up from the
workspaces. No new dependency.

**Broke.** Nothing that shipped. In development: the lint rule refused a ref
written during render and a state set inside an effect, which moved the WebP
check to `useSyncExternalStore`; and the image tools first pulled pdf-lib in
through the shared decoder, which moved `decode` to its own module.

**Taught.** Measure what comes out, not what was asked for. The browser check
opens every download again and reads its colours at known places, so a turn
the wrong way or a crop off-centre fails, where checking the size alone would
pass both.

---

## Stage D (v2) — Read text (OCR) · 11 Dec

**Shipped.** Read text, listed in both the PDF and Images workspaces and
counted once. A photo, a scan or a scanned PDF becomes English text to check,
edit and copy, a searchable PDF (the same pages with the text laid invisibly
over them, so search and selection work in any PDF reader), or a Word
document with a paragraph for each block. A confidence figure shows on every
result, per page when there are several, and a page the reader was unsure of
gets a warning to check it against the original. Pages that already have text
are kept as they are. The engine is Tesseract compiled to WebAssembly, with
the English model, about 6 MB fetched from Recast's own site the first time and
kept for the rest of the visit. Progress shows the download, then the page and
how far through it the reader is. The home page now counts tools and says the
reader is the third thing fetched while you work. Two new dependencies,
tesseract.js-core and the English model.

Shipped with it, the ebook stall fix: a long Markdown book made into a PDF
went quiet for over a minute while the PDF was laid out and was stopped as
stuck. pdfmake now reports each page it lays out, and a loop that stripped
markers forever on one input stops when the text stops shrinking.

**Broke.** Nothing that shipped. In development: the hidden text read back
scrambled ("the The brown fox"), because each word sat on its own box and
words with descenders sat lower; every word on a line now shares the line's
baseline and size. pdf.js then joined words at a gap ("Friday,12"), fixed by
stretching each word with its space to reach the next word. Recast's own PDF
reader had the same gap blind spot and now adds a space where words are
apart. On a page with /Rotate 90 the text layer first lay sideways.

**Taught.** Read the hidden layer back the way a person's PDF reader does,
with pdf.js, not by checking that operators were written. Every bug above
looked fine in the file and wrong in the reader.

---

## Stage C (v2) — The PDF workspace · 11 Dec

**Shipped.** Fourteen PDF tools, each at its own page under `/w/pdf/`:
organize (thumbnails to reorder by drag or Alt and an arrow, turn, remove,
extract, blank pages), merge, split three ways, compress at three levels with
the sizes before and after, PDF to JPG or PNG at a chosen DPI as a ZIP, page
numbers with a header, footer and watermark, crop, sign, fill and flatten
forms, redact, edit or strip the details, add a password, remove a known one,
and compare the text of two PDFs. Redaction removes the words: a marked page is
redrawn as a picture, and a test reads the result's text and bytes to prove
the account number is gone. The home, workspace and matrix pages count the
tools from the workspaces. A PDF large enough to risk an iPhone's tab is
warned about first. One new dependency, qpdf-wasm, for passwords.

**Broke.** Nothing that shipped. In development: thumbnails drew every page
when asked for a few, the iOS warning test used files too small to set it off,
and two screens reset state inside an effect, which the lint rule caught. All
fixed before the pull request.

**Taught.** A redaction test has to check the original first. Proving a word
is absent means nothing until the same check has found it in the file before.

---

## Stage B (v2) — Scan to PDF · 11 Dec

**Shipped.** A scanner in the Images workspace. Photograph a page, or add
photos, and Recast finds the paper's four corners, flattens it square and
cleans it up. Corners it missed are dragged into place, or moved with the
arrow keys (Shift for bigger steps); a corner that would fold the page over
itself does not move. Four looks: Original, Grayscale, Document (black ink on
white, shadows gone) and Enhance (colour kept, shadows lifted), with one button
to give every page the same look. Pages scan one after another into one PDF,
on A4 or Letter, named for the day. Images now has two tools, so its home tile
opens the workspace, and the Matrix page names the photo tools, counted from
the workspaces. No new dependency.

**Broke.** Nothing that shipped. In development: edge finding first missed by
about 3% on rounded corners and accepted pure noise as a page, fixed by
fitting a line to each side and by refusing photos whose light and dark do not
separate cleanly. A test of the new screen also found a Stage A bug: the
joined-button control labelled itself with an id that held a space, so a
screen reader could not find the label of Page size. It now uses `useId`.

**Taught.** Write the browser check's photo as a unit test too. The scene the
browser draws is copied into `detect.test.ts`, so the 2% target was proved in
seconds before CI spent minutes on it.

---

## Stage A (v2) — Images to PDF, and a home with workspaces · 11 Dec

**Shipped.** Recast 2 begins. The home page is a launcher: a "Just convert"
lane that takes any file, and eight workspaces (PDF, Images, Word, PowerPoint,
Data, Text, Ebooks, OpenDocument), each at its own static route and each with
its own accent colour. The queue is shared, batch by default, with Retry,
Remove, Convert all and Download all as ZIP. Ctrl or Cmd with K opens a command
palette over every workspace, tool and pair; the last three tools used are
remembered in localStorage.

The first new tool is **Images to PDF**: JPEG, PNG and WebP everywhere, HEIC
where the browser decodes it (Safari). Photos come from files, a drop or the
camera. Each page can be cropped (free, A4, Letter, square, 4:3, 16:9), turned,
flipped and straightened, and pages are reordered by drag, Alt with the arrow
keys, or buttons. Output is one PDF or one per photo, on A4, Letter or the
photo's own size, with margins and a contain or cover fit. EXIF orientation is
applied, a JPEG nobody edited goes in byte for byte, and photos over 25
megapixels are drawn at 25 with a warning. Recast is now MIT licensed.

**Broke.** Nothing that shipped. In development: the cover layout first
cropped the wrong axis on a portrait photo, caught by the layout tests; the
React Compiler lint refused four effects that set state, which moved those
reads to `useSyncExternalStore`; and pdf.js would not load in the test
runtime, so the round trips read PDFs back with pdf-lib instead.

**Taught.** A real-browser check that only runs where a browser can be
downloaded is not a check. This stage's container could not fetch one, so
`verify:images` and `verify:browser` now run on every pull request in CI, and
the PR says plainly that they did not run locally.

---

## Stage 10 — The promises are checked · 20 Sep

**Shipped.** A harness that opens every conversion's real output and asks
whether the caveat is true. Thirty-eight caveats, split into 54 sentences, each
one written down as claims and matched exactly — 111 claims checked, and three
lists of what could not be. Korean gets its own Noto face, closing the gap of
drawing Chinese and Japanese while refusing the third script. `xlsx → pdf`
turns the page at 12 columns instead of being landscape always, and clips at
18 instead of 12. The three claims at the foot of the home page are cut.

**Broke.** Three promises, found on the first run and left standing.

`docx → rtf` says emphasis survives and it does not — that edge goes through
the block model, which carries no inline runs. Nine other caveats state that
limit correctly; this one states its reverse.

`md → docx` says quotes and code blocks map to Word styles. They get an indent
with italics and the Consolas face, as direct formatting, so there is no style
for a reader to restyle. Its sibling `md → odt` writes real `Quotations` and
`Preformatted Text` styles, which is what makes this a gap rather than an
over-claim.

They are pinned in `BROKEN` rather than corrected, because which of "fix the
words" and "fix the writer" is right differs per case and is not the test's
call.

**Also broke, in the probes rather than the product.** The first draft asked
"does the output contain a bold run" and reported four edges as carrying
emphasis they drop — every writer here bolds a heading or a table header. The
second draft counted an EPUB's own table of contents as a surviving link.

**Taught.** Three things.

A check is only a check if it can fail, and the honest way to say how much is
covered is to count what was not. Twenty-nine of the claims are about something
no fixture contains, thirteen cannot be written as an assertion at all. Rounding
that up to "the caveats are tested" would have been the same class of lie the
harness exists to catch.

Exactness is the mechanism, not pedantry. The failure this is built for is a
sentence that quietly stops being true, so a checker that tolerated rewording
would tolerate precisely the bug. Matching the sentence verbatim is what turns
editing a caveat into a decision somebody has to make.

A sibling is the best evidence that something is a gap rather than a limit.
`md → odt` doing the thing `md → docx` claims is what settles the argument —
the same way declaring the ODS edges settled it in stage 7.

---

## Stage 9 — The approved design · 19 Sep

**Shipped.** `design/Recast.dc.html`, committed first and then implemented.
The ink-plum palette in both themes, Schibsted Grotesk and Spline Sans Mono
self-hosted through `next/font`, ten type tokens, two radii and one curve —
with `test/tokens.test.ts` comparing the written reference against the
stylesheet so the reference cannot drift. The staff mark, drawn once and shared
by the favicon and the header. Fourteen format tiles from a `Record<Format, …>`
table. The home page and `/matrix` rebuilt. Tab titles chosen by rendering tab
chrome at three widths rather than by counting characters.

**Broke.** `FORMAT_SENTENCE` named eight of fourteen formats, and so did the
file picker's `accept` — six formats could not be selected at all, on a page
whose whole architecture is that no component names a format. The registry rule
was written down and the two places breaking it were the two nobody had looked
at since there were eight.

And three claims in the design file were untrue for this product: a Google
Fonts stylesheet link, "network requests: 0", and a version string. Each was
cut or changed rather than copied.

**Then, four times running:** this container started with `git remote` reset to
the pre-rename URL. GitHub redirects it, so nothing failed — a full build went
out at `/Kiln`, `og:url` and all, and the local check that exists to catch a
wrong prefix derived the same wrong prefix from the same wrong source and
passed. The published path now lives in `package.json` and CI fails the build if
the committed value and `GITHUB_REPOSITORY` disagree.

**Taught.** Three things.

A design file is a claim, not a specification. Three of its statements were
about a product that fetches fonts from a CDN and reports zero network
requests; copying them would have made the front page lie. Check a claim before
implementing it, the same way a caveat gets round-tripped before it is written
down.

Two things agreeing is not two things checking each other. The build and the
verifier both read the repository name from the git remote, so a stale remote
made them agree at the wrong answer — which is indistinguishable from passing.
A check is only a check if its input comes from somewhere the thing being
checked did not.

A judgement call needs its ceiling written down, not just its value. The staff
tilt is 12° at the top of the 12–15° range it was asked for, because past 12 the
silhouette becomes an axe. "12" alone reads as a default somebody will helpfully
raise; "12 is the ceiling, and here is what 13 costs" does not — so it is in the
component, the generator, the decision log, the design skill and a failing test.

---

## Stage 8 — Recast, warnings with a severity, and no dead controls · 19 Sep

**Shipped.** Three commits. The rename, on its own, with the published site
verified at its basePath rather than assumed. Then the functional half of the
redesign: every warning classified `lost`, `changed` or `note` where it is
written, `lost` never collapsed, notes behind a disclosure, and the routed
step carried as a field so the sentence stays the sentence somebody wrote.
Progress replaced with the worker's actual state — the PDF reader counts pages,
the workbook reader sheets, the EPUB reader chapters. Then `/matrix`, an About
section and "Report a problem"; a language switcher and a conversion guide cut
rather than shipped dead.

**Broke.** Two bugs, known-bugs #16–#17, plus two found by new checks on their
first run.

#16 was recorded in `OPEN.md` rather than discovered: four warnings gave
instructions about a file the reader never had. Three more had the same shape
once anybody looked.

#17 never ran: adding progress without touching the runner's timeout would have
produced a conversion that reported its way steadily to being killed at sixty
seconds.

Then `verify:browser`'s new link walk found `/matrix` 404ing on a conservative
host, because the export wrote `matrix.html` beside a `matrix/` directory with
no index in it. And the same run found a bug in the check itself: dead links
were counted into the conversion total, so it printed "112/114 pairs converted"
when all 114 had converted.

**Then, after all three had shipped:** the live site was still the pre-rename
build. Run #20 had been green and published nothing — a deploy job skipped on a
stale payload field, and a skipped job does not fail a run. Known-bugs #18–#19.
The workflow now looks the publishing branch up rather than reading it off the
event, stamps the export with its commit, and fails the run unless the deployed
site is serving that commit at the right path.

**Taught.** Three things.

A classification has to live where the fact is known. Deciding severity in the
component by matching words like "dropped" was the smaller change and fails in
the worst direction — the first rephrasing demotes a real loss to a note, and
nothing says so.

A timeout measures the wrong thing the moment something else starts reporting
liveness. Sixty seconds without settling meant "wedged" until progress existed;
then it meant "wedged, or merely long".

And a check written this stage found two bugs in its first two runs, one of them
its own. A new check is worth more than the thing it was written for, and is
itself worth distrusting until it has failed on purpose at least once.

The fourth, learned last and the most expensive: **a workflow reports on its own
execution, so it can only be trusted about the world if something in it goes and
looks.** Four guards in this file assert things about `out/`, and every one of
them passed while the published site was three days old. The only check that
could have caught it is the one that fetches the URL.

---

## Stage 9 — The approved design · 19 Sep

**Shipped.** `design/Recast.dc.html`, and the interface rebuilt to it. Ink-plum,
Schibsted Grotesk and Spline Sans Mono self-hosted through `next/font`; the
staff icon at 16/32/180/512 plus an SVG favicon; fourteen format tiles from one
table keyed on `Format`; home and `/matrix` in both themes and at 390. The three
severity tiers got the design's treatment — the Lost block inverts the theme —
and the converting row got a determinate bar reading the page count the worker
already sends.

**Broke.** Two bugs, known-bugs #20–#21, and three things the design did not
cover that only showed up on screen.

`FORMAT_SENTENCE` named eight formats where the registry declares fourteen. Next
to it, worse: the file picker's `accept` list named the same eight, so somebody
clicking "choose a file" could not select an `.odt`, `.ods`, `.odp`, `.html`,
`.epub` or `.json` at all. The front page said Recast read them and the dialog
would not let you pick one.

Then: a `--text-body` size beside a `--color-body` makes `text-body` ambiguous;
Markdown's near-black tile vanishes on a dark card; and "Converting…" beside the
word "Converting" once the design split the state from the detail.

**Taught.** Look at it. Every one of the three things the design did not cover
was found in a screenshot, and none of them would have failed a test — a tile
the same colour as its card renders perfectly, and a duplicated word is valid
HTML. The tilt is the same lesson from the other side: 16px was legible at every
angle tried, and the thing that decided it was 512px, where the staff stopped
being a staff.

And that a design file is a description of a product, not the product. Its CDN
font link, its `0` network counter, its `v1.4.2` and its `4.1 MB` engine are all
correct in a mockup and would all be untrue here. Taking the values and checking
the claims is the whole job.

---

## Stage 7 — The repo's memory · `f323b27` · 17 Sep

**Shipped.** No product code. `docs/DECISIONS.md`, `docs/STAGES.md` and
`docs/OPEN.md`; an `orient` skill whose whole job is routing a question to one
file; three more skills — `measure-memory`, `interface-copy`, `release-check`.
Then `scripts/check-links.mjs`, in CI.

**Broke.** One broken pointer, found by the checker on its first run — the
`add-converter` worked example names a file you would create, which needed a
mechanism rather than an exception. And one that had been broken for four
stages: `CLAUDE.md` referencing a spike write-up that only exists on
`spike/x2t-wasm`.

**Taught.** Documentation can be wrong about itself the same way a caveat can,
and with the same failure mode: the only reader who would notice is the one who
followed the pointer and did not get what they came for. Also that duplication
in documentation is not a tidiness problem — `CLAUDE.md` repeating `OPEN.md`
meant the copy that goes stale would be the copy always in context.

---

## Stage 6 — Routing, then six formats · `c1e7300` · 16 Sep

**Shipped.** The registry stopped being a list of pairs and became a graph:
44 declared edges, at most two composed into a route, 114 pairs. Six formats —
HTML, EPUB, ODT, ODS, JSON, ODP — taking it from eight to fourteen. Memory
multipliers re-keyed onto edges. The reachability matrix snapshotted.

**Broke.** Four bugs, known-bugs #13–#15 plus the caveat one. Three were
invisible in the output: an ODT whose every list had flattened into loose
paragraphs still read as a plausible document. The fourth was a **caveat that
had been false for three stages** — `md → docx` claiming links map to Word
styles when the block model drops them.

**Taught.** Two things.

Read the _intermediate_, not the result. The list bug was found by printing the
HTML the ODF reader hands on, and would not have been found by reading the
Markdown that came out.

And routing turns a false caveat from a wart into a spreading one — a sentence
written for one edge now appears on every pair routed through it. That is why
`interface-copy` exists.

---

## Stage 5 — Closing out functionality · `c27fad2` · 16 Sep

**Shipped.** A warnings channel through `htmlToBlocks`, so the layer between
readers and writers can say what it lost. List depth through all five writers.
CJK in PDF output as two lazy TTF faces. Per-pair memory multipliers. The two
weakest pairs recalibrated, with their ceiling written down.

**Broke.** Four bugs, known-bugs #9–#12. Two of them — the images warning that
never fired and merged cells flattening silently — turned out to be one missing
return value.

**Taught.** Two open bugs with different symptoms can be one bug. Ask what else
is in the same position before calling either fixed.

---

## Stage 4 — Skills with depth, hooks, a full audit · `eef0938` · 15 Sep

**Shipped.** The three skills restructured into a lean `SKILL.md` plus
`references/` carrying the substance. Committed hooks: typecheck after every
edit, tests and bundle budget at the end of a turn. Every pair audited.

**Broke.** A subagent's scratch probe was committed by accident and pushed
unread — eight tests with no assertions that could never fail. Removed in
`ff6b669`; the rule that came out of it is in `CLAUDE.md`.

**Taught.** Two things that are now standing rules. A blanket `git add` is
unsafe while anything else is writing to the repo. And short skills are thin
skills: the depth has to live somewhere, and `references/` is free until read.

---

## Stage 3 — Correctness, not completeness · `ae6e0bd` · 15 Sep

**Shipped.** Fixes for three ways output was _wrong_ rather than missing:
non-Latin text destroyed in PDF, Markdown punctuation leaking into table cells,
and a memory pre-flight guard for mobile Safari. Plus a warning for `xlsx → pdf`
clipping past 12 columns.

**Broke.** Five bugs, known-bugs #6–#8 and two more found while in there. The
PDF one had a single root cause nobody had stated: base-14 fonts are single-byte
WinAnsi and are never embedded, so everything above U+00FF was mojibake.

**Taught.** Find the root cause, not the symptom. A `.replace()` on the output
is almost always the wrong fix — the `**`-in-table-cells bug was one function
ignoring its caller's argument, and it affected three pairs, one of which nobody
had reported.

---

## Stage 2b — The x2t spike · `spike/x2t-wasm` · 15 Sep

**Shipped.** Nothing, deliberately. A throwaway branch and a 222-line write-up
at `docs/x2t-spike.md` **on that branch**.

**Found.** A 47.8 MB WebAssembly module does instantiate and run in a Web
Worker, so the approach is viable at that size class. office2pdf measured
properly and rejected as a `docx → pdf` replacement. x2t itself unmeasurable
without Docker. And the AGPL-3.0 question, which is the only irreversible part.

**Taught.** A spike's job is to produce numbers or to say plainly which numbers
it could not get. It also turned up two Recast bugs in passing, both fixed later.

---

## Stage 2 — The engines · `352639c`, `6b1d917`, `d1d6a14` · 15 Sep

**Shipped.** Every converter, behind dynamic imports, running in a Web Worker.
Byte-based detection. The registry split so the page carries no engine imports —
about 4 MB that had been built, deployed and never fetched.

**Broke.** Five bugs, known-bugs #1–#5, **found under a green suite of 155
tests**. Speaker notes landed on the wrong slide; two bullets merged into one;
every non-ASCII RTF run gained a stray `?`.

**Taught.** The lesson the whole `probe` skill is built on: a conversion that
completes is not a conversion that worked. The suite asked "did this produce a
non-empty blob of the right type" and never asked "is the output correct".

---

## Stage 1 — The shell · `66577b0`–`c6fe40f` · 14 Sep

**Shipped.** A static Next.js export, the design system, the converter registry
pattern, and GitHub Pages deployment.

**Broke.** Nothing in the product. Three commits went on trying to have the
Pages workflow enable Pages itself before accepting that it cannot.

**Taught.** The architecture that everything since has been an instance of: the
interface reads the registry and nothing else, so a format appears in the picker
the moment it is declared and no component ever names one.
