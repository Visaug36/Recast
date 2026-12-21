# Decisions

Why Recast is the way it is, newest first. Git records what changed; this records
why, and — the part that matters most — **what was rejected and why**, so a
future session does not cheerfully re-propose something already ruled out.

An entry belongs here when reversing it would change the product, not just the
code. Bug fixes go in `.claude/skills/probe/references/known-bugs.md`; stage
narrative goes in `STAGES.md`; unresolved questions go in `OPEN.md`.

---

## 2026-12-19 — Recast 4: the "Lilac calm" restyle

### A quieter hero

On 2026-12-20 the owner asked for three things off the home page: the request
counter, the "Recast 4 · everything runs in this tab" label and the "0
uploads" number. The hero is now the heading, the promise, the drop card and
three numbers (formats, pairs, tools).

On 2026-12-21 the About section was cut to two sentences at his request: that
nothing is uploaded and it works offline, and where the full matrix lists the
limits. The text reader's download size is still stated on its own screen.

The same day he asked for the "Recent" row under the drop card to go, as a
whole. It is gone with what fed it: the recent-tools store and every tool's call to
remember itself. Without it the drop card is shorter, and on a laptop the
heading and the numbers are centred beside the card as one block, so there is
no empty band under them.

### The owner picked Lilac calm, with the font closest to option one

**Chosen:** direction C on the options board, Lilac calm: the Amethyst purple,
duotone icons, airy spacing, round corners, expressive motion and the folded
loop mark. His message asked for "a font closer to option number one". The
font list's option one is Schibsted Grotesk with Spline Sans Mono, so v4 keeps
that pair in place of Lilac calm's own Hanken Grotesk and IBM Plex Mono. It is
already self-hosted, so the change costs no bytes and no risk.

**Rejected reading:** direction A (Folio), whose fonts are Fraunces with Source
Sans 3. The directions are lettered A to E, not numbered, and his sentence is
about the font, so the first font pairing is the closer reading. Fonts are one
pair of tokens (`--font-sans`, `--font-mono`), so switching later is a small
change.

### The pinned design is unpinned once, on the owner's request

The design was pinned to `design/Recast.dc.html` so that no design skill could
talk Recast out of its look. A full style overhaul was the owner's own ask, so
the pin moves to `docs/design/v4-system.md` and stays a pin: the same rule now
protects the v4 look.

### Purple is kept for the one thing that matters on a screen

**Chosen:** no solid purple hero. The page is a faintly lilac canvas with white
cards, and purple is the main button, the focus ring, a converting row and the
tool icon squares. **Rejected:** keeping the plum field. It made every screen
loud before anything was dropped, and the research (docs/design/v4-research.md)
found that calm, restrained colour is what reads as trustworthy and premium.

### Tools get their own drawn icons

Each of the 34 tools has a duotone icon drawn for Recast (`components/ToolIcon.tsx`),
on a soft purple square, so a tool is found by shape before its name is read.
Workspaces keep their format tiles, which carry each format's own colour. A
tool without a drawing falls back to its format tile, so a new tool never
shows a blank.

### A new mark: the folded loop

**Chosen:** a page whose corner folds over and whose loop arrow turns it into
another file, drawn once in `lib/mark.ts` and used by the header, the favicon
and the app icons. The staff from v1 to v3 is retired with the plum field it
was drawn for. The separate PWA icon script (make-pwa-icons) is removed: `pnpm icons` now writes
every icon, including the installed-app ones, from the same drawing.

### Colours are mixed in OKLCH and shipped as hex

The palette was mixed in OKLCH so every step is even to the eye, then written as
sRGB hex, because an `oklch()` value is not read by every browser Recast still
supports. Every text colour clears WCAG AA in both themes; the numbers are in
`tokens.md`.

---

## 2026-12-19 — Recast 3, Stage 5: Word counter and documents

### The utilities live in Text and Markdown

Both are about words, and that workspace had no tools of its own. The word
counter and the document editor appear there and in the Ctrl+K palette.

### Words are counted by the browser's own idea of a word

`Intl.Segmenter` knows that Chinese and Japanese have no spaces between
words and that an emoji with a skin tone is one character. Where it is
missing, letters and numbers are counted instead. Reading time is at 238
words a minute (the adult average in Brysbaert's 2019 review), speaking time
at 150.

### The editor is the browser's own, and what it holds is rebuilt

**Chosen:** a `contenteditable` area with the browser's editing commands,
which every browser has and which work with a finger, a keyboard and a
screen reader. What it holds is read into Recast's own small model (headings,
paragraphs, quotes, lists, tables, pictures, and bold, italic, underline,
strike, code and links), and the model is what gets saved. A paste goes
through the same model, so a script, a tracking picture or a page's styles
never reach the document. **Rejected:** TipTap or ProseMirror (MIT, excellent,
and 60 to 100 KB more for a page whose model fits in four hundred lines);
Quill (its tables are a separate module and its look is its own).

### Word and PDF are written in the worker, Markdown in the page

The `docx` and pdfmake writers already live in the conversion worker, so the
document is sent there and the file comes back. Word keeps right-to-left
paragraphs for Arabic and Hebrew. Markdown has nowhere to put a picture, so a
document with pictures is saved as a ZIP: the `.md` file and an `images`
folder it points at.

### The draft stays on this device

The document is kept in the browser's local storage as it is typed, so a
closed tab is not lost work. It never leaves the device. A draft too big for
local storage (large pictures) says so, and asks for the file to be saved.

### Arabic in the PDF is a known gap

The PDF font Recast embeds (Roboto) has no Arabic, and pdfmake cannot join
Arabic letters. A PDF of an Arabic document says which characters it could
not draw and suggests Word or Markdown, which keep them. This is the same
limit as every other PDF Recast writes.

## 2026-12-19 — Recast 3, Stage 4: Media

### Media runs in the page, not in the conversion worker

The codecs already run off the main thread: WebCodecs hands every frame to the
browser's own encoder. What is left for JavaScript is reading and writing the
container, which is light, and the GIF tool needs canvases and the trim tool a
playing preview, both of which live in the page. So Mediabunny is loaded into
the page, on demand, by the five Media tools only. The worker keeps its
one-request-at-a-time queue for documents.

### Copied where it can be, re-encoded only where it must be

Converting a WebM to MKV, or an MP4 to MOV, moves the encoded video as it is:
no quality is lost and it takes seconds. A codec the new container cannot
hold is re-encoded with the first one this browser can write. MP4 and MOV go
one step further: they can hold VP8 or Opus, but many players cannot play
those, so a picture that is not H.264 or H.265 and sound that is not AAC or
MP3 are re-encoded for them. A trim is
copied only when its cut falls within a tenth of a second of a key frame;
otherwise the cut part is re-encoded, so it starts where it was asked to.

### The presets promise a size, and say so when they cannot keep it

"Fit for WhatsApp" is H.264 in MP4, at most 720p, under 16 MB: the size
WhatsApp sends as a video rather than a document. A browser without an H.264
encoder is told so; Recast does not send a VP9 file that some phones will not
play. "Fit for email" is under 19 MB, and "Under a size" takes any number of
megabytes. The bitrate is worked out from the length, and if the encoder
overshoots, the run is repeated once, scaled down. Past that, the page says
the video is too long for that size and suggests trimming it.

### MP3 is Recast's own glue around LAME's unchanged worker

`lib/media/mp3.ts` is adapted from `@mediabunny/mp3-encoder`'s own code and
keeps its MPL-2.0 header. The change: LAME is not inlined as a string, but
fetched from `/recast-worker/lame/` as the package's own worker file, beside
LAME's licence, and only when someone asks for an MP3. See the exception
above.

### GIFs are short and small on purpose

Twenty seconds at most, 320, 480 or 640 pixels wide, 8, 12 or 15 frames a
second, written by the GIF encoder from Stage E. Longer or larger GIFs run to
tens of megabytes; a video file is the better format there.

### Test media is made when the test runs

The browser check records its video in the page with MediaRecorder (a moving
picture and a tone), and the unit tests and the phone check make WAV tones in
Node. No video file lives in the repo, and the test never depends on a codec
the browser cannot write.

## 2026-12-19 — Recast 3: the plan

Naram asked for v3 on 19 Dec and was away while it was built, so these choices
were made without him and are written down for him to overturn.

### The annotator is Recast's own, on pdf.js pictures, saved with pdf-lib

pdf.js has an annotation editor, and it was the first thing looked at. It was
**rejected** because it has no underline, strike-out or sticky-note tool, it
needs pdf.js's whole viewer and its stylesheet on the page (Recast draws pages
in the worker), and its toolbar is pdf.js's, not Recast's. Recast draws each
page in the worker as it already does, puts its own layer over it for touch and
mouse, and writes every mark with pdf-lib as a real PDF annotation with its own
appearance stream, so readers that draw annotations themselves and readers that
only paint appearances both show the same thing.

### QR codes are drawn by Recast, and every style is decoded in a test

`qrcode-generator` (MIT, no dependencies) gives the matrix; Recast turns it into
shapes, then into SVG, PNG and PDF from the same shapes. **Rejected:**
`qr-code-styling` (MIT). It draws through the DOM, so its output can only be
checked in a browser, and its own demo offers combinations that do not scan.
Drawing the shapes ourselves lets a unit test rasterise every combination
offered and decode it with `jsqr` (Apache-2.0), which is also the reader.
A combination that fails is not offered. The reader uses `jsqr` everywhere
rather than `BarcodeDetector`, which Firefox and desktop Safari lack: one
reader means one behaviour to test.

### Media runs on WebCodecs through Mediabunny, not ffmpeg.wasm

`mediabunny` (MPL-2.0) reads and writes MP4, MOV, WebM, MKV, MP3, WAV, Ogg and
more in TypeScript and leaves the codecs to the browser's WebCodecs, so it is
small, fast and needs no SharedArrayBuffer. **Rejected:** ffmpeg.wasm: GPL with
the codecs that matter, about 30 MB, and its fast build needs cross-origin
isolation, which GitHub Pages cannot turn on. Where a browser cannot encode a
codec, the tool says so before it starts rather than failing halfway.

### MP3 uses LAME, which is LGPL, as a separate file: an exception to check

Naram's rule since Stage C is no GPL, LGPL or AGPL code. His v3 request named
`@mediabunny/mp3-encoder` for MP3, which is MPL-2.0 itself but encodes with
LAME, which is **LGPL-2.0**. Browsers have no MP3 encoder of their own, and
every MP3 encoder that runs in a browser is LAME or another LGPL port, so MP3
needs LAME or nothing. It ships as the package's own worker file, unchanged,
served as a separate file beside LAME's licence, and is loaded only when
someone makes an MP3. Recast's own code talks to it by messages and links
nothing of it, which is the separation the LGPL asks for: anyone can replace
the file. **This is the one place v3 bends the licence rule, and it is
Naram's to confirm.** Taking it out is one file and one option: M4A, Opus and
WAV stay.

### New workspaces get an accent each, and the old eight are unchanged

QR Studio is slate (`#3d4a5c`, `#a9b6c8` dark) and Media is ochre (`#8b5300`,
`#e0a84f` dark): darker than the PDF red and the PowerPoint orange so no two
read alike, and over AA on both canvases. The utilities join Text and
Markdown, which had no tools of its own.

---

## 2026-12-11 — Recast 2, Stage F: install it, use it offline

### The service worker is written by hand, not with Workbox

About 300 lines in `lib/pwa/sw-core.ts`, tested in Node against a fake cache
and a fake server, and 38 KB built. What it has to do is small and specific:
keep a list of files, check each against a hash, copy unchanged files across
versions, serve them, and catch one form post. Workbox (MIT) would have meant
a new dependency, its own precache format and a build step to wire into a
static export, for the same job with less control over the one part that
matters, which is what happens when a file is wrong.

**Rejected:** `next-pwa` and `@serwist/next`. Both work from Next's own build
output, and the bulk of what has to work offline is the converter worker and
its engines, which Recast builds separately into `public/`. A list made from
`out/` itself, after the build, cannot miss a file.

### Four groups, kept at different times

The pages and the app (about 3.6 MB) are kept at install, and the install
fails if any is missing or does not match its hash, so a half-kept site never
takes over. The conversion engines (about 9 MB) are kept just after, unless
the browser asks to save data. The text reader (about 9 MB) and the CJK fonts
(about 7 MB) are kept the first time they are used, or on "Keep them now",
because most people use neither and 16 MB on a phone is not nothing. The
footer says which is which, in megabytes.

### Every kept file is checked against its build hash

Each file in `out/` is hashed at build time and the hash goes into `sw.js`.
A response that does not match is fetched again once past the HTTP cache and
then refused. A CDN serving yesterday's file under today's name is exactly how
a site breaks offline with no way to recover, and this stops it at install.
An unchanged file is copied from the last version's cache, so an update
fetches only what changed.

### A shared file stays in the browser

The share target is a form post to `/share/`. The service worker answers it
itself: the files go into the browser's own Cache Storage, and the page is
redirected to `/open/?shared=N`, which takes them out and deletes them. The
post never reaches a server, and the browser check proves it by shutting the
door: the static server logs every request and the check fails on anything
but a read. GitHub Pages would refuse a post anyway, so without the service
worker a share would fail rather than leak.

### "Open with" uses the launch queue, and iOS gets what iOS allows

`file_handlers` and `launchQueue` are Chromium's; Safari has neither, and iOS
gives web apps no share target. So on an iPhone Recast installs and works
offline, and the copy says the rest is Android and Chrome or Edge. Nothing is
faked with a Safari-only fallback.

### Updates wait for a Reload

A new version installs in the background and waits. The page shows "A new
version of Recast is ready." with a Reload button, and only the button swaps
it. Swapping a page under someone with a file half-converted would lose the
file, so the page is never reloaded by itself.

### The offline claim's exception, again

The 2026-09-19 exception (CJK fonts fetched at conversion time) now has a
second half: once fetched, they are kept, and "Keep them now" fetches them
ahead. The home page says Recast keeps a copy of itself, and that the copy is
only of the site.

### The icons are drawn by a script, not exported

(Superseded in v4: `scripts/make-icons.mjs` now draws every icon.) The
make-pwa-icons script drew the 192 and maskable 512 icons from the same
shapes as the existing icon, with its own PNG writer, so no image tool or
dependency is needed. The maskable one fills the square and keeps the mark
inside the safe circle.

---

## 2026-12-11 — Recast 2, Stage E: a good result at the edges

### Every picture that holds a picture comes out as one

The edge cases first showed that the tools refuse or cut short in a sentence.
That was not enough: a picture that can be read should come out whole. So the
fixed 25-megapixel ceiling is gone from the image tools, animations keep moving,
GIF and AVIF are taken, and a damaged file keeps the part that can be read.
What still cannot give a result is a file with no picture in it, a HEIC
outside Safari, and a size typed out of range; each says so in a sentence.

### The output size is held by memory and the canvas, not by a fixed number

A result is as big as was asked, up to what a canvas holds in Chrome, Edge
and desktop Safari (268,435,456 pixels, 32,767 a side) and what this
browser's memory budget can spare (`pixelLimit`: the budget in pixels, less
the source, halved for the canvas and its encoding, never under 4 MP). The
worker then tries the canvas itself and, if the browser refuses it, halves
the pixels and tries again, saying the size it managed. A 48 MP photo is now
48 MP; a phone with a small budget still gets a smaller one, with a warning.
Images to PDF keeps its 25 MP page, which is about print, not memory.

**Rejected:** keeping 25 MP for everything. It made every big photo smaller
on every machine to protect the smallest one.

### Animations are written frame by frame by Recast's own encoders

WebCodecs' `ImageDecoder` hands back every composited frame with its delay.
Canvases write only stills, so Recast writes the animation itself:
`lib/images/gif.ts` (GIF89a, a palette per frame by median cut, LZW),
`lib/images/png.ts` (APNG, deflated with the browser's own
`CompressionStream`) and `lib/images/webp.ts` (an animated WebP muxed from
the still WebPs the canvas writes). All three are Recast's own MIT code and
were checked against a second decoder. A JPEG cannot move, so it keeps the
first frame and the row says why. Where the browser has no `ImageDecoder`
(Safari before 17, older Firefox), the first frame is kept and the row says
Chrome and Edge keep the animation.

**Rejected:** gifenc and similar packages. Adding a dependency was not
needed for about 300 lines of well-specified format, and each one is another
licence and another update to watch.

### GIF and AVIF are taken

Every current browser decodes both. GIF converts to GIF, WebP, PNG or JPEG.
AVIF converts to the others; asked for "the same kind", it becomes JPEG, or
PNG when it has see-through areas, because no browser writes AVIF from a
canvas. This replaces the Stage E edge entry "AVIF is refused".

### A damaged picture keeps what can be read

When the worker cannot decode a file the page could show, the page hands
the worker the picture as its own decoder drew it. Empty rows at the bottom,
where a cut-off file ends, are left off, and the row says the file ends
early or is damaged. A file with no readable picture at all is refused.

### One gigabyte per picture

The image tools took files up to 100 MB. A PNG of a large scan can be bigger
and still fit in memory, so the limit is now 1 GB a picture, checked before
anything is read.

### HEIC stays Safari's

The only HEIC decoders that run in a browser are libheif and libde265, both
LGPL. The licence rule in this file keeps them out, so a HEIC outside Safari
is still refused with Safari as the way round.

---

## 2026-12-11 — Recast 2, Stage E at the edges

### Pictures are opened one at a time

Adding pictures decodes each one to read its size. Done all at once, sixty
12-megapixel photos hold about 2.9 GB for a moment, enough to close a phone's
tab before anything has run. One at a time holds one. It is slower to fill a
long list, by the time it takes to decode each photo, and that is the trade.

### AVIF is refused, as it was meant to be

The tools take JPEG, PNG, WebP and, where the browser reads it, HEIC, and
say so in one sentence. AVIF was never on that list. An AVIF that looked like
HEIC by its first brand is now refused like any other AVIF, rather than taken
under the wrong name.

### The memory estimate counts the decoded photo

A photo is decoded at its full size and then drawn at no more than 25
megapixels, so the estimate is both: its own pixels plus what is drawn, four
bytes each.

---

## 2026-12-11 — Recast 2, Stage E: the image tools

### Image formats still stay out of the converter registry

The Stage A note said image formats would join the registry once there were
image-to-image edges. There are now, and they still stay out. The registry
routes one file to one format with no settings, and every image tool is its
settings: a size, a quality, a crop, a turn. Putting JPEG, PNG and WebP in the
registry would also add them to the "Just convert" lane and the matrix as
pairs with no way to say how. So the tools have their own engine
(`lib/images/edit.ts`), one worker message (`image-edit`) and one runner entry
(`editImage`), on the same single job line as everything else. Photos dropped
on "Just convert" still go to Images to PDF.

**Rejected:** registering the nine image pairs at fixed settings. A
conversion that silently picks a quality and a size is the kind of hidden
loss the warnings exist to prevent.

### One pass per picture: decode, turn, crop, scale, encode

Every tool sends the same request: a target kind, a quality, an optional
resize, an optional edit (turns, flips, crop) and whether to keep the original
when the result is not smaller. The worker decodes once with the camera's turn
applied, draws once on an OffscreenCanvas with one transform, and encodes once.
Five tools share one tested path instead of five.

### Nothing is re-encoded for nothing

A picture whose result would be the same kind, size and shape is handed back
byte for byte, with a note. Compress goes further: if the new file is not
smaller, the original is kept. JPEG to JPEG at a quality would otherwise lose
a generation and gain nothing.

### See-through areas become white in JPEG, and the row says so

JPEG has no transparency. Black is what a canvas gives by default and is
almost never wanted, so see-through pixels are filled white, and a "changed"
warning says which picture it happened to. WebP and PNG keep them.

### Camera details are left out of a re-drawn picture

A canvas writes no EXIF, so time, place and camera are gone from anything
redrawn. That suits a privacy tool, and the row says it happened rather than
leaving it to be discovered. The camera's turn is applied to the pixels first,
so nothing comes out sideways.

### WebP is offered only where the browser can write it

Safari asked for WebP returns PNG without an error. The page asks the browser
once (`toDataURL('image/webp')`) and leaves WebP out of the choices where the
answer is no, with a line saying why. The worker also checks the blob it got
back and refuses with a plain message if the kind is wrong.

### 25 megapixels and 16,384 pixels a side

The same 25 MP ceiling as Images to PDF, so a resize cannot ask the browser
for a canvas it will refuse. A bigger result is held to 25 MP and keeps its
shape, with a warning.

---

## 2026-12-11 — Recast 2, Stage D: reading text

### Tesseract's core is used directly, not tesseract.js

`tesseract.js-core` 7.0.0 (Apache-2.0), the Emscripten build of Tesseract 5.
tesseract.js wraps it with its own worker and, by default, fetches the core
and the language data from a CDN; turning that off means overriding every
path anyway. Recast already has a worker, so it loads the core there with
`locateFile` pointing at our own copy of the `.wasm`, and drives the API
itself (Init, SetImageFile, Recognize, GetJSONText). The SIMD build is used
where the browser validates SIMD, the plain one elsewhere. Both are copied
beside the worker at build time.

**Rejected:** tesseract.js (another worker inside ours, and CDN defaults that
one missed option would turn back on), and any hosted OCR API (the file would
leave the tab).

### English only, from the `best_int` model

`@tesseract.js-data/eng` 1.0.0 (MIT package; the model is Google's tessdata,
Apache-2.0), file `4.0.0_best_int/eng.traineddata.gz`. `best_int` is the
accurate LSTM model quantised to integers: 2.95 MB gzipped against about
12 MB for `best`, and about as accurate on printed text. It is fetched as
gzip and unpacked with the browser's own `DecompressionStream`, so no gzip
library ships. Only English, as the stage asks; right-to-left stays out (see
`OPEN.md`). `OCR_DOWNLOAD_MB` is what the page says the first reading costs,
and a test sums the real files so it cannot drift.

### A page that already has text is kept, not read

A PDF page with selectable text (20 characters or more) is copied unchanged
into a searchable PDF and its own text is used, with a `note` saying so.
Reading it again would replace exact text with a guess. For text and Word,
its text is taken as it is.

### The invisible layer: one baseline per line, each word stretched to the next

The searchable PDF keeps the page as it was and draws the text over it in
render mode 3 (invisible), in Helvetica. Each line uses one size, from
Tesseract's baseline to the top of the line, and one baseline; a line within
half a degree of level is set level. Each word with its trailing space is
scaled horizontally (Tz) to reach the next word's left edge, so readers see
the gap as a space and selection covers the word on the page. The layer
follows `/Rotate` and the page's crop box through `visibleFrame`. A photo
becomes a page with its long side 842 pt (A4's), in its own proportions.

**Rejected:** placing each word on its own box (scrambles reading order) and
a single text run per line (selection and search highlights drift).

### Confidence is shown, and below 70 it is a warning

Tesseract's word confidences, averaged by word count across all pages, show
on every result. Under 70, a `changed` warning names the file and says some
words may be wrong. 70 is where clean prints sit comfortably above and
blurred or low-resolution pages fall below in the tests (a page drawn at 40
DPI reads in the 40s).

### Memory: 200 MB for the reader, warned about first

Measured in Node, Tesseract holds about 180 MB after reading a 2550 by 3300
page. `ocrCaution` adds that to a page canvas and four times the files, and
warns before reading when that passes what the browser looks able to spare,
or what an iPhone tab is assumed to have.

### Recast's PDF reader adds a space where words are apart

`readPdf` (PDF to text and the formats after it) joined words that a PDF
places apart without a space character, as Tesseract-made PDFs and many
others do. It now adds a space when the gap is more than 0.15 of the font
size and neither side already has one.

---

## 2026-12-11 — Recast 2, Stage C: the PDF workspace

### Code stays MIT-compatible; font and data files may carry a font exception

Naram narrowed the licence rule on 2026-12-11. Every library and every line of
code Recast ships, in the page or the worker, must still be MIT-compatible, so
no GPL, LGPL or AGPL code. Fonts and other files that are only data, never run,
may come under the GPL with a font exception or a similar licence, provided
they are served unchanged as separate files beside their licence and listed in
this file with it. Today that is pdf.js's Liberation fonts (below).

**Rejected:** dropping the rule entirely, which would let GPL or AGPL code in
and pull all of Recast off MIT. That settles x2t: CryptPad's ONLYOFFICE core is
AGPL-3.0 code, so it is rejected on licence, and the pairs it would have added
stay honestly unsupported (`docs/x2t-spike.md` on branch `spike/x2t-wasm`).

### Redaction redraws the page as a picture

A black box drawn over text leaves the text in the file, where copy and paste
or any extractor still reads it. Removing exactly the covered glyphs from a
content stream means rewriting text operators, fonts and their encodings, and
a single miss leaks the very thing the person meant to hide. So each page
with a redaction is drawn by pdf.js at 200 DPI with the boxes painted into the
pixels, and replaces the original page; pages without redactions are copied
into a fresh file, which also leaves the old details and outline behind. The
cost, said on the result as a `lost` warning: a redacted page's text can no
longer be selected or searched, and the page is larger. `verify:pdf` and the
unit tests read the result's text and inflated streams and fail if the
removed words are anywhere in them.

**Rejected:** a black rectangle over the text (not redaction), and editing the
content stream (correct only when every font and encoding is handled).

### Passwords use qpdf compiled to WebAssembly

`@neslinesli93/qpdf-wasm` (ISC wrapper; qpdf itself is Apache-2.0). pdf-lib
cannot write encryption, and hand-written PDF encryption is how files end up
"protected" in a way any reader opens. qpdf is the reference implementation:
AES-256 to protect, and `--decrypt` with the user's own password to unlock. It
loads only for those two tools, and its wasm is served from our origin. A
password starting with `@` is refused, because qpdf reads it as a file name.

**Rejected:** writing encryption by hand on top of pdf-lib, and guessing or
cracking passwords, which Unlock does not do.

### pdf.js draws in the worker, with its assets from our origin

Thumbnails, previews, PDF to images and redaction use
pdf.js inside Recast's worker with an OffscreenCanvas factory. Its standard
fonts and its image decoders' wasm are copied beside the worker at build time
with their licence files: the Foxit fonts (BSD-style), the Liberation fonts
(GPL-2.0 with a font exception), and the JBIG2, OpenJPEG and colour wasm
(BSD-style, Apache-2.0 and MIT). QuickJS, which pdf.js uses only for form
scripts, is not copied.

### The Liberation fonts stay, under the font-file rule

Naram chose on 2026-12-11 to keep pdf.js's Liberation fonts. Without them, a
PDF that names Helvetica or Arial but does not embed it draws in a substitute
sans serif, so previews and pictures stop looking like the original. They are
GPL-2.0 with a font exception, which lets documents use them without the
documents falling under the GPL. They are served unchanged as separate files,
beside `LICENSE_LIBERATION`, and are not compiled into Recast's MIT code; they
add about 570 KB to the site and download only when a PDF needs them.

**Rejected:** leaving them out to keep every shipped file MIT-licensed, which
trades the look of a common kind of PDF for a stricter licence line.

### Compression re-encodes pictures, and only safe ones

Text and vector art are already small, so the levels set a picture's longest
side and JPEG quality (2400 at 0.85, 1600 at 0.72, 1100 at 0.55). A picture is
replaced only when the new one is at least 5% smaller. CMYK, masked, indexed and
otherwise unusual pictures are left as they are and counted in a note, because
re-encoding them risks the colours. Flate streams are read with the browser's
own `DecompressionStream`, so no inflate library is added.

### A locked PDF is found with pdf-lib, not qpdf

Every tool loads with `ignoreEncryption` and reads `isEncrypted`, so a locked
file is recognised as locked, whatever its encryption, rather than as broken,
and the screen points to Unlock. qpdf's own check stops at a file it has no
password for.

### The memory warning for PDFs is an estimate per tool

`pdfCaution` multiplies the file size by 4 (6 for compress) and adds 64 MB for
the tools that draw pages, against the same budget as the photo tools: 350 MB
on an iPhone or iPad. It warns and does not stop, as for photos.

### Signatures are pictures, and their fonts are the system's

Draw, type or upload all make a PNG that is placed on the page. Type uses the
system's cursive fonts, so no font is downloaded. This is a picture of a
signature, not a certified digital signature, and the tool says neither more
nor less.

---

## 2026-12-11 — Recast 2, Stage B: Scan to PDF

### Edges, flattening and looks are written by hand; no new dependency

Finding the page is a threshold (Otsu) on a 256 px grey copy, the largest
bright region, its hull pared to four corners, and a straight line fitted to
each side. Flattening is a homography solved by Gaussian elimination with
bilinear sampling. The Document and Enhance looks divide by an estimate of the
paper's brightness in a grid of cells, which is what removes a hand's shadow.
It is under 800 lines in `lib/scan/`, all tested on drawn scenes.

**Rejected:** OpenCV.js. It does all of this, but its WebAssembly build is
several megabytes to serve from our own origin for one screen, and the parts
used here are a small fraction of it. jscanify was rejected for the same
reason: it wraps OpenCV.js.

### A photo whose edges are uncertain gets corners to drag, not a guess

Detection gives up unless the light and dark parts separate cleanly and the
bright region fills at least 85% of its four-sided outline. Then the corners
start 6% in from the photo's edges and the screen says so. A wrong page,
silently flattened, is worse than four corners to place.

### Sources are read at up to 16 megapixels, pages written at up to 12

Phone photos are 12 to 48 MP. Reading a 48 MP photo at full size on a phone
risks the tab, and a flattened page past 12 MP is sharper than any printer
needs. Detection and previews work on a 1400 px copy. When a source is
reduced, the result says so as a `changed` warning.

### Document pages are PNG; the others JPEG

A Document page is nearly all pure white and black ink, which PNG stores small
and sharp; JPEG would blur the strokes. Original, Grayscale and Enhance are
photos, so JPEG at 0.9.

### A4 and Letter only

A scan is a sheet of paper, so the page sizes are the two sheets people print
on. Images to PDF's "the photo's own size" does not apply: a flattened page's
pixel size is the camera's, not the paper's.

### Scanning shares the one job line

Edge finding, previews and the PDF are worker messages queued behind
conversions, like Images to PDF. A preview waits 180 ms after the last corner
move, and an older preview that comes back late is dropped.

### Hint text is darker in light mode and lighter in dark mode

The automated contrast check (`pnpm verify:a11y`) found the `tertiary` text
colour at 3.3:1 in light mode and 3.2:1 in dark mode, under the 4.5:1 that WCAG
AA asks of body text. It is used only for text: the Ctrl K hint, the matrix's
"no" and "—", and quiet notes. It moved from `#8b8497` to `#726c7d` (4.5:1 or
better on every light surface) and from `#6b6577` to `#968fa3` (4.6:1 or better
on every dark one), still a step quieter than `secondary` in both.

---

## 2026-12-11 — Recast 2, Stage A: workspaces and Images to PDF

### Recast is MIT licensed, and every new dependency says its licence here

Copyright (c) 2026 Naram Nadim Awar. A dependency must be MIT-compatible (narrowed
in Stage C: font and data files may carry a font exception; see above).
Added in this stage, as `pnpm licenses` reports them:

| Package                 | Version | Licence      | Why                             |
| ----------------------- | ------- | ------------ | ------------------------------- |
| pdf-lib                 | 1.17.1  | MIT          | Writes the PDF in the worker    |
| pako                    | 1.0.11  | MIT AND Zlib | pdf-lib's deflate               |
| tslib                   | 2.8.1   | 0BSD         | pdf-lib's runtime helpers       |
| @pdf-lib/upng           | 1.0.1   | MIT          | pdf-lib's PNG reader            |
| @pdf-lib/standard-fonts | 1.0.0   | MIT          | pdf-lib's built-in font metrics |

**Rejected:** libheif compiled to WASM, for HEIC everywhere. It is LGPL, and
shipping it as a single bundled blob would put Recast's own licence in
question. HEIC is decoded natively or not at all.

### HEIC opens where the browser decodes it, which today means Safari

A HEIC photo is recognised by its bytes in every browser. Where decoding
fails, the screen says the browser does not decode HEIC and that Safari does,
rather than a generic error. Whether Safari decodes HEIC inside a worker's
`createImageBitmap` is not yet confirmed on a device (see `OPEN.md`).

### Each workspace has an accent; plum stays the brand

The design rule was "plum is the only hue". It is now "plum is the brand hue":
the hero, primary buttons and focus ring stay plum, and each workspace's accent
marks only that workspace's icon, rule and active tab. Light and dark values
are in `globals.css` and `tokens.md`, held equal by the tokens test. The image
tile is raspberry `#a3306b`, distinct from the PDF red.

**Rejected:** one accent for every workspace. Eight identical cards make the
launcher read as a list, and the format tiles already teach that colour means
kind.

### Images stay outside the converter registry for now

The registry describes one file in and one file out, between document formats.
Images to PDF takes many photos and an edit per photo. It has its own engine
(`lib/images/`), worker message and runner entry (`makePdf`), sharing the one
job line so it never runs beside a conversion. Image formats join the registry
when there are image-to-image edges to route. (Stage E revisited this and kept
them out: see "Image formats still stay out of the converter registry".)

### A photo nobody edited goes into the PDF untouched

An unedited JPEG with no EXIF turn, and an unedited PNG, are embedded as their
original bytes: no re-encode, so no generation loss. Anything else is drawn on
an OffscreenCanvas and encoded as JPEG at 0.92, or PNG when it has
transparency.

### 25 megapixels is the most a page is drawn at

A 6000 × 4000 photo prints sharp on A4 several times over, and past that a
phone's tab runs out of memory. Larger photos are drawn at 25 MP and the
result says so as a `changed` warning. `photoCaution` warns before a batch
whose estimate is over the browser's budget, and never blocks.

### Workspaces are static routes, and the home page lists only tools that exist

`/w/<workspace>/` is written at build time for each of the eight, and
`/w/images/to-pdf/` beside them; both work under the GitHub Pages basePath.
Nothing says "coming soon": a workspace lists what its formats can become
today, from the registry.

### The real-browser checks run in CI on every pull request

`verify:images` drives Images to PDF in Chromium and fails on any request
that leaves the origin, is anything but a GET or HEAD, or carries a body.
Next.js checks routes with HEAD before prefetching them, which is a read. With `verify:browser`
it runs in `.github/workflows/browser-checks.yml`.

**Rejected:** routing around the development container's block on browser
downloads. The block is the environment's policy; the checks run where a
browser can be installed.

---

## 2026-09-20 — The promises are checked

### A caveat is split into sentences, and every sentence must be written down

`lib/registry/caveats.test.ts` matches each sentence of each caveat against a
table of claims, **exactly**. No fuzzy match, no fallback, no default. Rewording
a caveat fails the suite until somebody says what the new words promise, which
is the whole mechanism: the failure mode this is built for is a sentence that
quietly stops being true, and a checker that tolerates rewording tolerates
exactly that.

**Rejected:** parsing the English. A parser that infers "links carry over" from
a sentence would also infer it from a sentence that no longer says it, and
would need to be right about grammar nobody is holding still.

**Rejected:** a claim list beside each converter instead of keyed on the
sentence. It would drift from the caveat the moment one was edited, which is
the same bug one layer along.

### Inline claims are anchored to a word, not to a flag

Every writer here bolds a heading or a table header, so "the output contains a
bold run" says nothing about whether the source's emphasis came through. The
first draft of the probes asked exactly that and reported four edges as
carrying emphasis they drop. An emphasis claim now asks whether _the fixture's
emphasised word_ is still emphasised, and a link claim whether _the fixture's
host_ is still linked — which also stops an EPUB's own table of contents
reading as a surviving link.

### What is not checked is reported, in three kinds

A claim about a feature no fixture contains is **not exercised**; a claim that
cannot be written as an assertion is **unverifiable, with a reason**; a claim
about something the target format cannot express holds **by construction**. All
three are snapshotted.

**Rejected:** counting an unexercised claim as passing. This repository has
shipped eight tests with no assertions in one file before, and the lesson was
that a check which cannot fail is worse than no check, because it is believed.

**Rejected:** weakening a caveat until it could be checked. "Rendered with
Recast's own typography" cannot be verified without the renderer it is being
compared to, and the honest thing is to say so where the claim is recorded.

### Three broken promises are pinned rather than corrected

`docx → rtf` says emphasis survives; it does not. `md → docx` says quotes and
code blocks map to Word styles; they get an indent with italics and the Consolas
face, as direct formatting. The suite lists them in `BROKEN` and fails on
anything else, so it is honest about the product rather than green because
nobody looked.

**Rejected:** fixing them in the same change that found them. Whether the words
or the writer is wrong is a different question per case — the first is the
inline-run gap stated backwards, the second is a gap its own sibling `md → odt`
does not have — and deciding it silently is how a caveat becomes a promise
nobody agreed to.

### `xlsx → pdf` turns the page instead of always being landscape

A sheet wider than 12 columns is set landscape, which holds 18; past that the
rest are still cut off, and both the turn and the loss are said in `warnings`.

The 18 is derived, not picked: A4 upright leaves 483pt between the margins, so
twelve columns is a shade over 40pt each, which is about as narrow as a cell of
10pt text can be and still be read. Landscape leaves 730pt, and 730 at the same
40pt is eighteen.

**Rejected:** landscape on every workbook, which is what it did. It made every
three-column sheet a sideways page for the benefit of a wide one that might not
be there, and clipped at twelve anyway — so the orientation cost something on
every conversion and bought nothing on the one it was for.

**Rejected:** a smaller type size, or splitting a sheet across pages. Both trade
a loss you can see for one you cannot: six more columns at 7pt is not six more
columns anybody reads, and a sheet split across pages loses the one thing a
table has, which is that its rows line up.

### Korean gets its own face

`NotoSansKR.ttf`, 2.4 MB, fetched from Recast's own origin only by a document
that contains hangul. It closes the odd gap of drawing Chinese and Japanese
while refusing Korean, and it is the same machinery as the other two rather
than a special case.

**Hangul is asked first, ahead of kana.** The Korean face carries the 11,172
modern syllables and no Han at all, and only one face is embedded per document —
so a Korean document quoting hanja loses the hanja, which is replaced and named.
The other order would lose every syllable of a document written in Korean, which
is worse.

**Rejected:** a pan-CJK face. Three to four times the size, and almost nobody
needs two scripts at once.

---

## 2026-09-19 — Warnings have a severity, and progress has a number

### Severity is set where the warning is written, never read off its wording

`ConversionResult.warnings` is `Warning[]`, not `string[]`. Each one is built
with `lost`, `changed` or `note` from `shared.ts`, at the point of loss. The
component groups on the field and never looks at the sentence.

The line between them is one question — what is different between the document
that went in and the one that came out? Something missing is `lost`; something
present in another shape is `changed`; something that describes how the
conversion works is a `note`. So a stylesheet that no longer applies is
`changed` (every word survived, differently dressed) while an image is `lost`.

**Rejected:** classifying in the component by matching words like "dropped" or
"not carried over". It was the smaller change and it fails in the worst
direction — the first rephrasing silently demotes a real loss to a note, and
nothing tells you. Thirty-odd warning sites was a one-time cost; a classifier
that drifts from its inputs is a permanent one.

**Rejected:** a fourth level. Three tiers map onto three treatments and three
answers to "did I lose anything". A fourth would need a rule nobody could state
in a sentence.

### `lost` never collapses, and notes start closed

Notes sit behind a native `<details>`. `lost` is always visible, always first.

**Rejected:** collapsing everything behind one "N warnings" disclosure, which
is tidier and is the whole bug: silent loss is what the warnings channel exists
to prevent, and a click is close enough to silent.

**Rejected:** a hand-built disclosure. `<details>` is keyboard-operable and
works with no JavaScript; a custom one would have to earn that back.

### The step a warning came from is a field, not a prefix on the sentence

`runRoute` used to write `.odt → .md: An image was not carried over`. It now
sets `warning.step` and leaves the message alone, so the interface can group by
severity first and still say which half lost what — and a warning's text stays
the text somebody wrote, which is what makes it assertable.

### Progress is structured; the words live in the interface

An engine reports `{ phase, unit, done, total }` and `lib/jobs/progress.ts`
turns that into "Reading page 3 of 12". `ConvertFn` gained an optional second
parameter, so the thirty-nine engines with nothing to say did not have to
change at all.

**Rejected:** engines reporting a ready-made sentence. Copy would end up spread
across every engine, and a progress bar would have to re-derive the numbers
from a string.

**Rejected:** reporting every page. A 500-page PDF is 500 structured clones and
500 renders for text nobody can read that fast. The worker throttles to 100 ms
and always sends the frame where the phase, step or unit changes.

### A reporting conversion is not a wedged one

The runner kills a job that has not settled in sixty seconds. Each progress
message now restarts that clock, because the timeout is there for an engine
that has stopped, and a PDF visibly on page 300 has not stopped. Silence after
the last report still ends it.

### `firing` became `converting`

The state name was a kiln's word for it. The interface no longer shows a state
name at all — it shows what the worker is doing.

### Advice is only given to a reader who can take it

Four warnings gave instructions about a file the reader never had. The worst
was `* → epub`'s "Add `#` headings to split it up", shown on eleven routed
pairs where Recast wrote the Markdown itself. All four now state the outcome
and stop.

**Rejected:** keeping the advice and showing it only on the direct pair. The
interface would have to carry a second version of every sentence, and the
version people actually needed would be the one nobody tested.

`lib/registry/composed-copy.test.ts` is the standing check, running real
engines over real fixtures. Three sentences that name Markdown were left
alone deliberately: `Block` has no image kind, so no reader can emit `![]()`,
and those lines can only ever be read by somebody who dropped Markdown. The
reasoning is in a comment at each one, because the next person will otherwise
either "fix" them or trust them without checking.

---

## 2026-09-19 — The approved design

`design/Recast.dc.html` is committed and is the source of truth. The ember-and-
warm-neutral palette and Inter are gone; the identity is an ink-plum, Schibsted
Grotesk and Spline Sans Mono.

### The typefaces are self-hosted, and the design file's CDN link is not copied

The design links Google's stylesheet, because a design file has to render
somewhere. The product loads both faces through `next/font`, which downloads
them at build time and serves them from Recast's own origin.

**Rejected:** the `<link>` from the design file. It would be one line and it
would end the privacy claim — the page is supposed to contact nobody, and
`verify:browser` fails the build on any off-origin request. Every value was
taken from the design; the one thing that was not is the thing that would have
made the design a lie.

### The tab says "Recast — convert documents", and `/matrix` leads with itself

A tab is not a line of prose. Chrome gives a tab about 180px with several open
and around 120px with many, so the first two or three words are all anyone
reads. The title was 42 characters and truncated at every width tested,
including the widest.

Rendered as real tab chrome at 240, 180 and 120px and looked at: `Recast —
convert documents` fits whole at 240 and degrades to "Recast — convert…", which
still says what the product is. `/matrix` takes `title: 'The full matrix'` and
the layout's `%s — Recast` template, so it leads with the page rather than the
product — at 120px "The full ma…" and "Recast — co…" are tellable apart, while
"Recast — the full matrix" and the home page's title are not.

The description and the Open Graph title and description are set from the same
sentence, and every count in them comes from `totals()` rather than being typed.

**Rejected:** a bare "Recast". It reads as a placeholder on a tab somebody
returns to an hour later, and it is the one place the product gets to say what
it does before it is opened.

### `ink`, not `body`, for running-prose colour

Tailwind resolves `text-<name>` against both the font-size and the colour
namespaces, so a `--text-body` size beside a `--color-body` makes `text-body`
mean whichever it reaches first. Caught while writing the tokens, not after.

### `tokens.md` is now checked against `globals.css`

`test/tokens.test.ts` parses both and compares every colour in both themes,
plus the radii and the curve. It also asserts the forced-dark block and the
`prefers-color-scheme` block are identical, which nothing else did.

**Rejected:** trusting the reference. It is the file anybody building a
component reads, so a value that drifts is trusted and wrong — the same failure
as a caveat that stopped being true, one layer down. Verified by changing a hex
digit and watching it fail.

### The staff is tilted 12°, which is the ceiling and not the middle

The tilt was asked for at 12–15°. Rendered at 0, 9, 10, 11, 12, 13 and 15 and
looked at as pixels: the stone stops crowning the shaft between 12 and 13. It is
24 units across on a 7-unit shaft, so past that its lower facet swings clear and
opens a notch on the left — which is the silhouette of an axe, and at 15° that
is plainly what it looks like.

16px did not decide it. The head is a distinct blob above the stroke at every
angle tried, so the deciding evidence was 512px, where the tilt changes what the
object _is_. That costs more than a tilt costing a pixel.

**Rejected:** changing the head's proportions to hold a steeper angle. The
design specifies the geometry with its own 16px argument; the angle was the
thing being asked about, so the angle is what moved.

### The Lost block is the theme inverted

From the design: `bg-label` with `text-surface`, so it is a dark block in light
mode and a light one in dark, set at a type size nothing else on the row uses.
It is the only element in the interface that inverts.

**Rejected:** three shades of grey, which is what the treatment was before the
design arrived. The tiers were real and tested, and looked almost identical —
which is how a row that lost something gets skimmed past.

### Markdown's tile is the one format colour with a theme

Its field is near-black, which is the format's identity and is invisible against
a dark card. It inverts rather than greying, so it stays the black-and-white one
in both themes and does not collide with `txt`, which is already grey. Found by
looking at the dark screenshot, not by reading the palette.

**Rejected:** greying it down until it is legible, which is the obvious repair.
It lands on `txt`, and the tiles exist so a row is identifiable before its label
is read — the fix would have cost the thing the tile is for.

The other thirteen keep one colour in both themes, and
`components/FormatIcon.test.tsx` asserts that Markdown is the only themed tile,
that it inverts in both directions rather than greying, and that neither of its
two values equals another format's. A second themed tile is a decision rather
than a detail, so it has to arrive with its own reason and move that test.

### The network counter counts off-origin requests, not all of them

(Removed on 2026-12-20 with the "Recast 4" label and the "0 uploads" stat, at
the owner's request: the hero keeps the heading, the promise and three
numbers. `verify:browser` still fails on any off-origin request, so the rule
the counter showed is still enforced.)

The design's line reads "network requests since you opened this page: 0". That
number would be false: opening Recast fetches its own scripts and fonts, and
dropping a file fetches the engine for that pair. What is true, and is the
actual promise, is that none of them go anywhere else.

**Rejected:** printing 0 as designed. A counter that is wrong about the one
thing it exists to demonstrate is worse than no counter.

**Rejected:** dropping it. Counting is better than claiming, and this is the
same number `verify:browser` asserts on every commit — put where somebody can
see it without opening a network panel.

### Three things in the design were not built

- **The language switcher**, again. Five languages that do nothing is a worse
  interface than one language honestly.
- **"Conversion guide"**, again. There is no guide; what somebody clicking it
  wants is `/matrix`, which exists.
- **The "Most used" row** — `pdf → docx`, `pdf → md` and so on as links. They
  point at per-pair pages the design sketches and this build does not have, and
  a conversion shortcut with no file to convert has nowhere to go. It would be
  four dead controls in the most prominent position on the page.

Also cut: the footer's **`v1.4.2`**, because Recast has no version to state and
inventing one to fill the space is a small untruth in a product whose whole
claim is that it does not tell them. And the claim row's **"Engine 4.1 MB,
cached"**, because ours is 5.2 MB and a hardcoded figure is exactly the kind of
number this repo has watched go stale.

### The offline claim gained its exception

The design says "Once this page has loaded it needs nothing else." Almost true:
a Chinese or Japanese document fetches a Noto face from Recast's own origin at
conversion time. The claim now says so. A caveat is a promise.

---

## 2026-09-19 — A deploy is only done when the site says so

### `main` is the default branch, and the site publishes from it

Closed from `OPEN.md`, where it sat as "needs repository settings" for two
stages. The rename made it urgent: `/Kiln` and the old feature branch both
stopped being the right answer on the same afternoon.

Two settings changes, both outside this repository: the default branch, and the
`github-pages` environment's deployment branch policy, which GitHub pins to
whatever the default branch was when it created the environment and does not
update afterwards. Missing the second is what made runs #21 and #22 fail.

Published at **https://visaug36.github.io/Recast/**, confirmed by the guard
below reading `build-sha.txt` back off the live site rather than by anyone
trusting a green tick.

### The publishing branch is looked up, not read off the event

The deploy job was gated on `github.event.repository.default_branch`. That
field is a snapshot of the repository as it was when the push event was
created, and it can be behind reality by minutes. It was, once: run #20 pushed
to `main` just before `main` became the default, the condition read false, and
the job was skipped.

`build` now asks the API for the current default branch and hands it to
`deploy` as an output.

**Rejected:** hardcoding `main` in the condition. It is correct today and
becomes a lie the moment anybody renames a branch — the same class of mistake
as the field it replaces, with a longer fuse.

**Rejected:** dropping the condition and letting Pages reject non-default
branches. That is the instant unexplained red X the condition was added to
avoid, and the reason it exists at all.

### The workflow fails if it did not publish, or published something else

`published` runs after `deploy` under `!cancelled()`, so it runs **when deploy
skipped** — the case nothing else notices. It fails the run when the deploy
job did not succeed on the publishing branch, and then asks the deployed site
two questions: is `build-sha.txt` this commit, and does the page reference
`/<repo>/_next/`.

The build stamps the export with `GITHUB_SHA` for exactly that. Without it,
"the deploy succeeded" and "the new build is live" are the same claim taken on
trust — and they are not the same thing, as a stale CDN or a basePath baked for
a different repository name both demonstrate while every workflow-level check
stays green.

**Rejected:** asserting on the workflow's own state alone. A workflow reports
on its own execution, so it can only be trusted about the world if something in
it goes and looks. Every guard here is a `GET` against the published URL.

**Rejected:** settling on the first successful response for the stamp. A CDN
mid-update serves the previous deploy with a 200, so the check waits for the
**right** answer rather than any answer, up to ninety seconds.

### The guard's logic lives in a script, so its failures are testable

`scripts/check-deploy.mjs` is a function the workflow calls, not a block of
YAML. `test/check-deploy.test.ts` runs thirteen cases against a real local
server: each way it must fail, and the two ways it must not.

**Rejected:** proving it by pushing a deliberately broken workflow. That is a
negative control run once, on `main`, that nobody can repeat. These run on
every commit, and the two that matter — deploy skipped, and the live site still
serving the previous commit — reproduce runs #20 and the thing #20 hid.

### The site path is committed, not read off the git remote

**Superseded the echo below, in the same stage.** The documented local command
derived the prefix from `git remote get-url origin` and printed it, on the
reasoning that the stale value lived in a person's git config and so could not
be fixed from here.

That was wrong in one specific way: the repository can say what it is. Four
sessions in a row, this container came up with the remote reset to the
pre-rename URL — and because GitHub redirects it, nothing failed. It built a
whole site at `/Kiln`, including `og:url`, and the check that was supposed to
catch a wrong prefix agreed with it, because both halves derived the same wrong
answer from the same wrong source.

So `homepage` in `package.json` now holds the published URL, `scripts/site-path.mjs`
prints its path, and `pnpm site:path` is what the README and the `release-check`
skill tell you to use. A committed value can go stale too, so the deploy
workflow derives the same path from `GITHUB_REPOSITORY` and fails the build if
the two disagree — verified by running the step with `GITHUB_REPOSITORY` set to
the old name and watching it exit 1.

**Rejected:** asking a person to check the echoed line. It is the fix that
depends on the reader noticing, which is the same class of failure as the
skipped deploy job nobody saw.

### The old entry: the documented local basePath command echoes what it derived

Kept because the reasoning is worth having beside what replaced it. It read the
repository name from the git remote, which a rename does not update, and printed
the prefix so a person could read it against the repository's name.

---

## 2026-09-19 — Five controls: three built, two cut

The design carried a language switcher, a "Conversion guide" nav item, "See the
full matrix", "Report a problem" and an About link. Most had nothing behind
them. A control that looks live and does nothing is worse than no control, so
each was either built or removed.

### Built: the full matrix, at `/matrix`

All 182 ordered pairs, worked out from the registry at build time — 44 direct,
70 routed, 64 refused with their reasons, and four that simply need three hops.
It is a server component, so it ships no JavaScript of its own.

Every number on it is counted, never written down. `lib/registry/matrix.ts`
walks the registry and `matrix.test.ts` asserts the totals against the numbers
in `CLAUDE.md`, so adding an edge either updates both or fails.

**Rejected:** a hand-written table, which is a third copy of the matrix to keep
in step with `table.ts` and the routing snapshot.

**Rejected:** linking to the README's matrix on GitHub instead. It is the same
information a click away on somebody else's site, and it goes stale on its own.

### Built: "Report a problem" and About

"Report a problem" is a link to the repository's issues. About is an in-page
section with what Recast is, what it refuses and why, and a link to the source.
Both are one anchor each, and an anchor a person clicks is not a request the
page makes, so neither costs the privacy promise anything.

### Cut: the language switcher

**Rejected outright.** Five languages that do nothing is a worse interface than
one language honestly. Localisation is a stage — string extraction, a catalogue,
translated warnings and caveats, and somebody who reads each language to check
the output — not a dropdown.

### Cut: the "Conversion guide" nav item

There is no guide, and writing one is its own piece of work. What somebody
clicking it actually wants — what converts to what, and why the rest does not —
is on `/matrix`, which exists. A second nav item pointing at the same answer
would be the dead control this rule is about.

### `trailingSlash: true`, so a route resolves on any static host

Adding `/matrix` exposed an ambiguity that had never mattered with one page.
The export wrote `matrix.html` _and_ a `matrix/` directory holding only RSC
payloads, so whether `/matrix` resolved depended on how a host broke that tie.
GitHub Pages guesses well; a host that looks for `matrix/index.html` and stops
serves a 404 on a link the site itself prints.

`trailingSlash: true` writes `matrix/index.html` and removes the question.
`pnpm verify:browser` found this on its first run, before it could ship.

**Rejected:** relying on GitHub Pages resolving `/matrix` to `matrix.html`. It
does, and this repo has already shipped one green deploy over a broken site;
host-specific behaviour is not where the next one should come from.

### `verify:browser` walks the interface's own links

It collects every `<a href>` on each page, follows the internal ones against the
built export, and checks that each in-page anchor names an element that is
really there. It reads the links off the page rather than from a list kept
beside them, so a route added or removed shows up without anybody remembering.

Its first run found the `/matrix` 404 above. Its second found a bug in itself:
dead links were being added to the conversion-failure counter, so the summary
read "112/114 pairs converted" when all 114 had converted and two links were
dead. The counters are separate now — a number that reads as one thing and
means another is the failure this whole script exists to prevent.

---

## 2026-09-18 — Kiln became Recast

### The product is named Recast

"Kiln" said firing: heat applied to a thing until it hardens. That is not what
this product does. A document arrives and leaves in a new form, and the name now
carries the identity — recasting a spell, which is where the purple and the staff
come from.

The rename is total: repository, package, wordmark, page title, the CSS classes
and custom properties, the worker's build directory, `RecastError`, the ODF
numbering style names, the fixture marker, `README.md`, `CLAUDE.md`, all three
files in `docs/`, and the `kiln-design` skill, which is now `recast-design`.

**Rejected:** renaming the interface and leaving the internals. A half-rename is
a codebase where a grep for the product's name misses most of it, and the
leftover identifiers are exactly what the next reader trips on.

**Rejected:** leaving the history in `docs/` under the old name. The stages and
the decisions are about this product, not a different one that used to exist,
and reading them with two names in play costs more than the accuracy is worth.
Git holds the pre-rename text for anyone who needs it.

### The published site is verified at its basePath, not assumed

Renaming the repository moves a GitHub Pages project site from `/Kiln` to
`/Recast`. The export bakes `basePath` into every asset URL at build time, so a
build carrying the old prefix publishes a page whose every script, stylesheet
and font 404s — while the workflow reports success, because nothing in it ever
asked the site a question.

Three things now close that gap:

- The workflow reads the prefix from `GITHUB_REPOSITORY`, which every trigger
  sets, rather than from the event payload, which not all of them carry. The
  comment claimed this already; the code did not.
- It echoes the prefix, and then greps the built `out/index.html` for it. Same
  shape as the `.nojekyll` guard: assert the artifact, not the intent.
- `pnpm verify:browser` honours `NEXT_PUBLIC_BASE_PATH`, serving the export
  under the same prefix a project site uses and failing on any 404. Running it
  at `/Recast` reproduces the published site before it is published.

**Rejected:** opening the deployed URL as the check. It is the last word, not
the first, and it only exists after a bad deploy has already gone out. Measured
here: serving the `/Recast` build at `/Kiln`, the page still renders the words
"Drop a document" from static HTML while 11 assets are missing and nothing
works. A person confirming the deploy by eye would have called that fine.

---

## 2026-09-17 — The repo's memory

### `docs/` holds the history; `CLAUDE.md` holds the rules and points at it

A fresh session was starting by rediscovering what had already been decided.
Cheap by default, deep on demand — the same shape as the skills. `CLAUDE.md`
gains a pointer table; `DECISIONS.md`, `STAGES.md` and `OPEN.md` carry the rest
and are read only when something needs them.

**Rejected:** putting the history in `CLAUDE.md`. It is read in full at the start
of every session, so every fact added there is paid for by every session that did
not need it.

### No hook enforces the end-of-stage docs update

Reconciling `docs/` is part of the definition of done, kept honest by the rule in
`CLAUDE.md` and the sequence in `release-check`.

**Rejected: a hook.** There is no observable event for "a stage ended" — that is
a judgement, not something the harness can see. `Stop` fires every turn while a
stage spans many, so it would nag on almost all of them and get disabled.
`PreToolUse` on `Bash` fires on every shell command to catch a once-per-stage
event, putting overhead on the hottest tool. Two better-targeted mechanisms
already exist, and a third would trade a rule people follow for a check people
disable.

**What would change it:** a hook event that fires on an explicit "stage
complete" signal rather than on a turn or a tool call.

### `CLAUDE.md`'s issue list was replaced with a pointer, not kept in both places

It duplicated `OPEN.md` from the day `OPEN.md` existed.

**Rejected:** keeping both, the short list for convenience and the long one for
detail. Two copies of an issue list is one copy that goes stale — and the stale
one would be the copy that is always in context.

### A script checks that documentation resolves; the ignore marker is deliberate

`scripts/check-links.mjs`, wired into `release-check` and into CI. `CLAUDE.md`
pointed at `docs/x2t-spike.md` for four stages while that file only existed on
another branch. The same shape as the false caveat: documentation asserting
something untrue about itself, where the only reader who would catch it is one
who did not get what they came for.

A candidate path is only checked when its first segment exists at the repo root,
or when it resolves relative to the file mentioning it.

**Rejected:** checking every path-shaped string. Recast's docs are full of paths
_inside_ a document archive — `word/document.xml`, `META-INF/`, `OEBPS/` — and a
checker that flagged those would need a list of exceptions that goes stale faster
than the thing it is guarding.

**Rejected:** an exception list alone for the one genuine false positive, a file
the docs tell you to _create_. `<!-- check-links: reason -->` sits on the line
instead: invisible when rendered, visible in a diff, which is the right way round
for something that silences a check.

---

## 2026-09-16 — Routing and the six new formats

### The registry declares edges and computes pairs

Fourteen formats is 182 ordered pairs. `table.ts` declares 44 one-step
converters; `routing.ts` composes at most two into a `Route`, giving 114 pairs.
A new format needs a reader to its family's hub and a writer from it, not a row
of the matrix.

**Rejected:** a converter per pair. It is 182 engines, 182 caveats to keep true,
and every shared bug fixed 182 times.

### A hub per family, and at most two hops

Markdown is the hub for text documents, Excel for spreadsheets. Slides have no
hub on purpose — Recast reads a deck as text only, so no deck becomes another deck.

**Rejected:** three or more hops. The loss compounds past usefulness and each
step is a whole file written and parsed again. Four pairs are unreachable as a
result (`json` to `odt`, `rtf`, `html`, `epub`) and that is the accepted cost.

### A routed path crosses a family boundary at most once

A spreadsheet read out as prose is an honest reduction. Re-inflating that prose
into a grid is not — the second step invents the structure the first destroyed.

**Rejected:** routing anything into a spreadsheet. `pdf → md → xlsx` is
technically a path and completely useless. There is no text-to-sheet converter at
all, so the rule is enforced by the graph as well as by `unsupported.ts`.

### Route ranking prefers the hub over better-looking fidelity

`rtf → txt` is `good` and `rtf → md` is `lossy` — one promises only the words,
the other promises headings it had to guess at.

**Rejected:** ranking on fidelity alone, which was the first implementation. It
routed `rtf → pdf` through plain text and arrived with every heading and bullet
flattened: the label that admitted to less won by admitting to less.

### `pdf → docx` and `pptx → docx` are offered; `pptx → pdf` stays refused

The first two were refused for being guesswork while `pdf → md` and `pptx → md`
were offered — the same guesswork, disclosed. Output was read back before
deciding: both produce real, useful documents.

**Rejected:** un-refusing `pptx → pdf` alongside them. The difference is
expectation. Someone asking for that wants printable slides, and a prose PDF is a
worse answer than none.

### ODS shares XLSX's engines rather than copying them

SheetJS reads both and the engines work on rows, so five of ODS's six edges point
at existing modules. Declaring the edges recorded a capability that already
existed.

**Rejected:** leaving them out to keep the edge count down. That would have
offered `xlsx → odt` while refusing `ods → odt` — the sibling drift this
codebase has been bitten by four times.

### `md → html` renders through marked, not the block model

HTML is the one target that can express inline emphasis and links exactly, and
the block model deliberately does not carry inline runs. Going through it would
throw away bold, italics and links the source spells out.

**Rejected:** consistency for its own sake. Every other writer goes through
blocks; this one has a reason not to, and its caveat says so.

### Inline emphasis stops at the hub, and the caveats say so

Every reader carries bold, italics and links into Markdown. Every writer except
HTML drops them. This was discovered as a false caveat, not a missing feature:
`md → docx` had claimed links map to Word styles for three stages.

**Rejected:** carrying inline runs through the block model now. It touches six
writers and is a much larger job than it looks. Recorded as a known limit in
`OPEN.md` and stated on each affected pair.

### Memory multipliers are keyed on the edge, composed per route

A hundred pairs would be a hundred numbers drifting out of step with the
engines beneath them. A route's cost is the larger peak of its two steps, with
the second scaled by how much the first grew the file.

**Rejected:** per-pair measurement, which is what the previous stage did when
there were 25 pairs and would not survive 114.

---

## 2026-09-16 — Closing out functionality

### CJK ships as two lazy faces, in TTF

Japanese and Simplified Chinese as separate files, fetched from Recast's own origin
only when a document contains those scripts.

**Rejected:** a pan-CJK face (three to four times the size, and almost nobody
needs both). **Rejected:** woff2, which halves the download but goes down a
fontkit path pdfkit cannot subset — the same test document came out at 2988 KB
against 14 KB for the TTF. The download happens once a session; the bloat would
happen in every file a person keeps.

### Font coverage is read from the font's own `cmap`, never a table

A generated coverage table would be 27 KB of string per face and free to drift
from the file it describes. The runtime read matches fontTools exactly on both
faces.

### Right-to-left is refused until someone who reads it can check

fontkit can shape Arabic, but nothing in the stack implements the Unicode
bidirectional algorithm.

**Rejected:** shipping it anyway and warning. A bidi bug looks entirely correct
to anyone who does not read the script, which makes it the one failure mode Recast
cannot self-verify.

### Korean was refused rather than given a third font — **reversed in stage 10**

Neither shipped face carried a hangul syllable. Adding a third was a decision
about download size, not an oversight, and it was recorded as one. It was taken
in stage 10; see "Korean gets its own face" below.

### Silent loss is a bug: `htmlToBlocks` gained a warnings channel

Two open bugs — the images warning that never fired, and merged cells becoming a
phantom empty column — turned out to be the same gap: the layer between readers
and writers returned `Block[]` and had nowhere to put a warning.

**Rejected:** reporting a fixed list of tags. The stranded-text check reports the
words that reached no block instead, so it catches whatever a reader starts
emitting next without a list anybody has to remember to extend.

---

## 2026-09-15 — Operating instructions and hooks

### The repo commits its own hooks, calling only its own package scripts

`.claude/settings.json` is committed: typecheck after every edit, tests and
bundle budget when a turn ends.

**Rejected:** anything touching the network, a third-party service or a proxy.
Cloning the repo means running these, so they may only run what the repo already
runs itself.

### Skills are a lean `SKILL.md` plus `references/`

Only the name and description load at startup; the body loads on trigger and
`references/` costs nothing until read. The description **is** the trigger — a
vague one means the skill silently never fires.

**Rejected:** short skills. An earlier instruction to keep every skill brief
produced thin ones that said nothing a reader could act on.

### Never `git add -A` while a subagent is running

A verification subagent writes throwaway probes into the repo while it works, and
a blanket add swept one into a commit — eight tests with no assertions that could
never fail, pushed unread.

---

## 2026-09-15 — Correctness

### A PDF with nothing renderable is refused, not written

Base-14 PDF fonts use single-byte WinAnsi encoding, so anything above U+00FF was
silently mojibake. Text a font cannot draw is now replaced and named in
`warnings`, and a document with nothing left is refused outright.

**Rejected:** rendering it and hoping. Silent mojibake is the bug that check was
written for; never let it be bypassed.

### Fixtures are produced by real writers, in dialects Recast did not write

DOCX comes from the `docx` library, XLSX and ODS from SheetJS, ODT and ODP and
EPUB hand-written in LibreOffice's and real EPUB tooling's shape.

**Rejected:** generating fixtures from Recast's own writers. A reader tested only
against its matching writer proves nothing except that the two agree with each
other.

---

## 2026-09-15 — The x2t spike

### x2t is deferred, not rejected, pending two answers

Nothing under `lib/registry/` was touched. Branch `spike/x2t-wasm`, write-up at
`docs/x2t-spike.md` **on that branch**.

Two things have to land before any integration: a **built size measurement**
(the build needs Docker and ~20 GB; it was not possible in the sandbox) and the
**AGPL-3.0 decision**, which is the only irreversible part. See `OPEN.md`.

**Rejected:** adopting broadly. At this size it cannot replace mammoth or
SheetJS, which cost tens to hundreds of kilobytes.

### office2pdf is not a substitute

Measured properly: 47.8 MB raw, 11.7 MB brotli, sub-second conversion. It is
decisively better than Recast on non-Latin text and decisively worse on tables,
which are commoner, and it breaks `fi` ligatures. It solves exactly one of the
refused pairs.

**Rejected** as a `docx → pdf` replacement. Kept in mind for one narrow purpose.

---

## 2026-09-15 — The engines

### The registry table is split from the engine map

`table.ts` is reached from the page and contains no `import()` at all; every
dynamic import lives in `engines.ts`, which only the worker imports.

**Rejected:** one module. A dynamic `import()` in a module the page reaches makes
the bundler emit a chunk per engine — about 4 MB built, deployed, and never
fetched, because conversions happen in the worker.

### Conversion runs in a Web Worker, one job at a time

**Rejected:** parallelism. Every engine holds the whole document in memory; two
at once doubles the peak on the platform least able to afford it.

### Detection reads magic bytes, not extensions

The page decides only "is this an archive"; the worker opens it and says which
kind. Seven of the fourteen formats are a ZIP underneath.

**Rejected:** identifying archives on the page. It would put a second copy of
JSZip in the page bundle for everyone who drops an Office file.

### RTF, PPTX and ODF are walked by hand

Every maintained RTF parser on npm is a Node binding or a wrapper around a native
converter, and neither runs in a tab. There is no browser-sized OpenDocument or
PPTX library either.

**Rejected:** shipping a document to a server to read it — the one thing Recast
will not do.

### The entry chunk budget is 200 KB gzipped, enforced in CI

Engine size is deliberately **not** counted against it, and is never a reason to
reject a good engine: engines load on demand and only when used.

---

## 2026-09-14 — The shape of the product

### Everything runs client-side; there is no server

This is the product, not a feature of it. People convert contracts, medical
letters and drafts they have not shown anyone. No route handlers, no middleware,
no server actions, no database.

**Rejected:** any library, dependency or code path that puts file contents on the
network, however good its output. A WASM blob or a font from Recast's own origin is
fine; a hosted rendering API is not. This one cannot be walked back.

### The browser-only constraint sets the format list

Pairs whose value is their visual layout need a rendering engine too large to
ship or a server Recast will not have. They are listed with reasons in the
interface.

**Rejected:** hiding them. The constraint that makes Recast private is the same one
that limits it, and a product that advertises the first while hiding the second
is not telling the truth. There is no waitlist and no "coming soon".

### No analytics, telemetry or third-party script — ever

Next.js build telemetry is disabled in the `dev` and `build` scripts. Fonts are
downloaded at build time and served from Recast's own origin, so opening the page
contacts no CDN.

### Static export to GitHub Pages

`output: 'export'`, so Next.js would refuse to build a route handler anyway — the
constraint is enforced by the toolchain, not only by discipline.

### The design is pinned

(Superseded for v4 by "The pinned design is unpinned once, on the owner's
request" above: the pin now points at `docs/design/v4-system.md`.)

`design/Recast.dc.html` was the approved design. The ink-plum palette, Schibsted
Grotesk with Spline Sans Mono, and the 250 ms `cubic-bezier(0.32, 0.72, 0, 1)`
curve are deliberate. If an installed skill or general best practice suggests
otherwise, Recast's design wins.

**Rejected:** the common advice a design skill gives about an overused typeface.
Whatever the two faces are, they were chosen for this product, and the answer
does not change with the fashion. (This entry named Inter until stage 9, which
is when the design arrived and replaced it — a pinned value is only pinned if
the note pinning it is kept true.)
