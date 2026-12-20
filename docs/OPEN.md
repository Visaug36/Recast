# Open

Everything outstanding, with why it is open and who owns it.

**When something closes it moves to `DECISIONS.md`, it is not deleted.** A
resolved question is a decision, and the reasoning that closed it is exactly what
a future session needs in order not to reopen it.

---

## Yours

Things nothing in this repo can do. The default branch flip and the
`github-pages` branch policy are both done — see `DECISIONS.md` for what they
cost and what now guards against a repeat.

### The v4 look on real phones

`docs/V4-TESTING.md` walks a tester through every screen in light and dark on a
phone and a laptop, and the new app icon on a home screen. The screens were
checked in Chromium emulation (`verify:look`) and the three desktop engines;
how they look on a real iPhone and Android phone is still for a person to see.

### The v3 review's real-phone list

`docs/V3-REVIEW.md` ends with what only a real iPhone and a real Android phone
can check: the camera opening, installing, big files against real memory,
HEIC, Media in Safari 17 and 18, the keyboard covering a field, and two-finger
gestures in Annotate. Everything else was checked in emulation and three
desktop engines.

### Test the iOS memory threshold on a real phone

`lib/files/capacity.ts` assumes **350 MB** for a WebKit mobile tab and says so in
the code. It is a guess, marked as a guess, and the warning copy tells the user
it is an estimate rather than a measurement. Safari exposes neither
`performance.memory` nor `navigator.deviceMemory`, so this cannot be measured
from inside the browser — only by converting a large file on a device and seeing
whether the tab survives.

It matters because iOS does not throw when a tab runs out of memory; it kills the
tab. There is no error to catch and nothing to report, which is why the check is
a pre-flight rather than a recovery.

### Redact and sign a long PDF on a phone

`verify:mobile` organizes and redacts a three-page PDF as an iPhone and a
Pixel, and checks a big PDF is warned about. A real phone would show how long
a 100-page PDF takes to draw, and whether the 80 MB warning comes early
enough.

### Read a real photo and a long scan on a phone

`verify:ocr` reads a drawn page on desktop Chromium and `verify:mobile` reads
one on an iPhone (WebKit) and a Pixel. A real photo of a page on a desk, and a
30-page scan on an iPhone, would show how long it takes there and whether the
200 MB estimate warns early enough.

### Try a HEIC photo in Safari on a phone

Images to PDF decodes HEIC with the browser's own decoder, in the worker. It
should work in Safari, but whether `createImageBitmap` in a worker accepts
HEIC there has not been tried on a device. If it fails, the photo gets a plain
notice and the rest of the batch still makes its PDF.

### Run the image tools on a batch of phone photos

`verify:image-tools` checks kinds, sizes and colours in desktop Chromium, and
`verify:mobile` compresses a batch and moves a crop as an iPhone (WebKit) and
a Pixel. A real batch of thirty 12-megapixel photos on an iPhone would show
how long it takes, and whether Safari's own downscaling looks soft next to
Chrome's. Safari cannot write WebP, so it should not be offered there.

### Make a PDF from a dozen phone photos on an iPhone

`photoCaution` estimates a batch's memory from the largest photo and the pages
already written, against the same 350 MB guess as above. A real batch of
12-megapixel photos on an iPhone would show whether the warning comes early
enough.

### Scan a page with the camera on an iPhone and an Android phone

Scan to PDF asks for the back camera with `capture="environment"`. CI now runs
both photo tools as an iPhone 15 on WebKit and a Pixel 7 on Chromium
(`pnpm verify:mobile`): the pages fit the screen, both camera buttons ask for
the back camera, a touch drag moves a corner, both PDFs read back, and a batch
too big for an iOS tab is warned about. What emulation cannot show is the phone
itself: whether the camera app opens straight away, how a real 48 MP photo
fares against the 16 MP read limit, and how a drag feels under a thumb.

### Install Recast on a real phone and share a file to it

`verify:pwa` installs, shares, opens with and goes offline in desktop
Chromium, with the share sheet's post made by hand. A real Android phone would
show whether Recast appears in the share sheet and in "Open with" after
installing, and an iPhone whether Add to Home Screen gives the plum icon and
opens offline in airplane mode.

---

## Deferred, with reasons

Open because of a decision, not an oversight. Each one names what would have to
change.

### Reading text is English only, and printed text only

The reader loads one model, English. Other Latin-script languages read with
accents missing or wrong, and handwriting reads poorly, which the confidence
figure and its warning usually show. More languages would be a model each,
1 to 4 MB, fetched on choice; right-to-left scripts would also need the bidi
work below before a searchable PDF could hold them.

**What would change it:** someone asking for a language, then a language
picker and that model's licence checked.

### A searchable PDF's text is Western European letters only

The hidden layer uses Helvetica, a standard PDF font, so a character outside
its set is left out of the layer (the text output keeps it). With English
only, that is rare: curly quotes and dashes are in the set.

### PDF text tools take Western European letters only

Page numbers, headers, footers, text watermarks and filled form answers use the
PDF's built-in fonts, which cover Western European letters (WinAnsi). Other
scripts are refused with a sentence, not drawn as boxes. Embedding a font per
script, as conversion already does for CJK, would lift this.

### Compare reads text only

Compare diffs the text line by line. Moved pictures, changed layout and
formatting do not show. A visual compare would draw both and diff the pixels.

### Compression leaves some pictures alone

CMYK, masked, indexed and unusual pictures are kept as they are and counted in
a note, because re-encoding them risks the colours.

### Very long PDFs draw every thumbnail at once

Organize draws each page's thumbnail in turn without a window, so a PDF of
several hundred pages takes a while and holds every thumbnail in memory.

### pdf.js's CMaps are not shipped

PDFs whose fonts need an external CMap (some older Chinese, Japanese and
Korean files) may draw those characters wrongly in thumbnails, previews,
images and redacted pages. The CMaps are about 1.7 MB; they can be copied
beside the fonts when a file shows the need.

### Signatures are pictures, not certified signatures

A placed signature is an image. Certifying a PDF needs a certificate and a
signing key, which is not something a browser tool should hold.

### Scan to PDF needs the paper lighter than what it sits on

Edge finding looks for the largest bright region, so white paper on a white
desk, or a dark page, gets corners to drag rather than found ones. Edges
traced from gradients would cover more cases, at the cost of more code and more
false pages. Worth doing if people often drag corners.

### Right-to-left has no PDF path

Arabic and Hebrew are reported, not rendered, and Read text does not read
them (Stage D is English only). fontkit can shape Arabic, but nothing in the
stack implements the Unicode bidirectional algorithm.

**Why it stays open:** a bidi bug looks entirely correct to anyone who does not
read the script. This is the one failure mode Recast cannot self-verify.

**What would change it:** a UAX #9 implementation _and_ someone who reads the
script to check the output. The second is the binding constraint.

### Merged table cells flatten, and the layout does not survive

A cell spanning two columns becomes one cell in a plain grid. The text survives
and a warning names it — the silent part was fixed in stage 5 — but the structure
does not.

**Why it stays open:** every writer Recast has writes a plain grid. Carrying spans
would mean a span model through five writers.

### The block model carries no inline runs

Every reader carries bold, italics and links into Markdown; every writer except
HTML drops them. Each affected pair's caveat says so.

**Why it stays open:** it touches six writers and is a much larger job than it
looks. `_md.ts` says so at the point where it strips them.

**What would change it:** a run model in `Block`, and then six writers taught to
honour it. Not a casual fix, and the caveats are currently honest.

### Four pairs need three hops and so do not exist

`json` to `odt`, `rtf`, `html` and `epub`. Two steps is the rule.

**Why it stays open:** not a defect. Recorded so nobody rediscovers it as one.
ODS has no such gap because it shares its text-side edges with XLSX; JSON's
reader is genuinely its own, so it has a single edge into the text family.

### `pdf → md` and `rtf → md` infer structure, and there is a ceiling

Heading levels are ranked by size; PDF paragraphs split where the line gap
exceeds about twice the type size. Both are real improvements on the fixed ratios
they replaced.

**Why it stays open:** what neither can do is tell a pull quote set large from a
heading, or two short paragraphs at normal leading from one wrapped paragraph.
Both also assume ordinary body text is the commonest size in the document, so a
page that is mostly headings reads its own body size wrong. The caveats say so;
do not claim more.

---

## Noticed, not yet decided

Small, real, and waiting for the right stage rather than for a decision.

### Per-pair pages are sketched in the design and do not exist

`design/Recast.dc.html` has a `/pdf-to-markdown` screen: one page per pair, with
what survives, what does not, and a drop zone scoped to it. That is 114 pages,
and the four "Most used" links on the home screen point at them — which is why
those links were cut rather than built.

**Why it stays open:** it is a stage, not a detail. The content is already in
the registry, so the pages would be generated rather than written, but routing,
titles, the sitemap and what a pair page says when a pair is refused are all
decisions nobody has made.

**What would change it:** your call on whether the matrix is enough. It answers
the same question in one page.

### Twenty-nine caveat claims have no fixture to act on

`lib/registry/caveats.test.ts` checks 111 claims against real output and
reports what it cannot reach. Twenty-nine are about a feature no fixture has —
a chart, an image, cell formatting, a formula in an `.ods`. Each is a fixture
away from being checked, and the list is snapshotted so it can only shrink
deliberately.

**Why it stays open:** not a defect, and not urgent. It is the honest measure of
how much of the promise surface is actually covered, and it is written down
instead of being rounded up to "the caveats are tested".

**What would change it:** richer fixtures. A workbook with a chart and a merged
cell, a deck with an image and a speaker note, a Markdown file with a raw HTML
block.

### Three promises are broken, and pinned rather than corrected

`docx → rtf` claims emphasis survives, and it does not. `md → docx` claims
quotes and code blocks map to Word styles, and they get direct formatting
instead. Both are listed in `BROKEN` in `lib/registry/caveats.test.ts`, so the
suite is honest rather than green.

**Why it stays open:** the first is the inline-run gap, and the sentence should
be corrected rather than the writer. The second is a real gap — `md → odt`
writes the real OpenDocument styles, so the Word writer is the odd one out —
and that is a change to the writer.

**What would change it:** yours to say which way each goes. The evidence is in
the comment beside each line.
