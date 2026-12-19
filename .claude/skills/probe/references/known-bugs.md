# Bugs found so far

Every bug Recast has had, how it was **detected**, what the **root cause** turned
out to be, and the **test** that now pins it.

Three of the twelve were one bug fixed in one implementation and left standing
in its twin. That is why the checklist opens with the sibling-path rule.

Read the shapes, not the details. Nothing here was found by a crash: every one
produced output that looked entirely plausible, and most of them shipped green.

---

## The stage-2 audit: five bugs under a green suite

The suite had 155 passing tests. Every one asked "did this produce a non-empty
blob of the right type". None asked "is the output correct". Five bugs were
sitting underneath.

### 1. The job queue died on the first throw

**Symptom** One bad file ended the session. Every job queued behind it was
skipped in silence — no error, no failed row, nothing.

**Detected** By reading `runner.ts` while looking for something else. No test
covered it, and no user report would have described it correctly.

**Root cause** `queue = queue.then(...)`. A throw in any turn leaves the chain
permanently rejected, and every `.then()` after it is skipped rather than run.

**Fix** A `.catch()` on the chain that reports the failure per job. It should
never fire, which is exactly why it must not be left to chance.

**Pinned by** `runner.test.ts` → "keeps draining the queue instead of dying
silently", which stubs the store to throw on one job and asserts the next one
still reaches `done`.

**Shape to remember** Promise chains used as queues fail closed and silently.

---

### 2. Speaker notes attached to the wrong slide

**Symptom** A deck where only slide 5 had notes put them on slide 1.

**Detected** By building an **asymmetric** fixture on purpose. The existing
fixture had notes on every slide, so pairing by number and pairing by
relationship gave identical output.

**Root cause** PowerPoint numbers notes independently of slides: slide 5's notes
are stored as `notesSlide1.xml` if it is the only slide with notes. The reader
paired `slideN.xml` with `notesSlideN.xml`.

**Fix** Resolve through `ppt/slides/_rels/slideN.xml.rels`, which names the notes
part the slide actually points at.

**Pinned by** `converters.test.ts` → "attaches notes to the slide that owns them,
not the one with the same number".

**Shape to remember** Two independently-numbered sequences in one container. The
wrong pairing reads perfectly plausibly wherever it lands. A symmetric fixture
cannot catch it.

---

### 3. RTF dropped a character into every non-ASCII run

**Symptom** `€100` read back as `€?100`. One stray `?` per escaped character.

**Detected** By putting a euro sign in a fixture and reading the result, rather
than checking it was non-empty.

**Root cause** `\uN` is followed by fallback characters for readers that cannot
do Unicode, and those must be **consumed**. How many is set by `\ucN`, which the
reader ignored entirely.

**Fix** Honour `\ucN`, defaulting to 1, and skip that many characters after each
`\u` — including an escaped `\'3f`, which is one character, not four.

**Pinned by** `helpers.test.ts` → "consumes the fallback character after \\u",
plus cases for `\uc0` and `\uc2`.

**Shape to remember** A format's escape syntax with a **count** controlled by a
separate directive elsewhere in the document.

---

### 4. RTF could not write emoji

**Symptom** 😀 was emitted as `\u128512?`, which no reader accepts.

**Detected** By round-tripping the writer's own output back through the reader —
the writer alone looked fine.

**Root cause** RTF's `\u` carries a **signed 16-bit** value. An astral character
does not fit in one escape, and values above 32767 must be written negative.

**Fix** Split astral characters into their surrogate pair and write each half,
negative where it exceeds 32767, as Word does.

**Pinned by** `helpers.test.ts` → "splits astral characters into the surrogate
pair RTF expects" and "round-trips an astral character back through the reader".

**Shape to remember** Round-trip your own writer through your own reader. A
writer test that only inspects the output cannot see this.

---

### 5. Nested lists collapsed, and numbering stopped after them

**Symptom** Two bullets arrived as one reading `outer• inner`. Separately, items
**after** a nested list silently lost their numbering.

**Detected** By feeding in the HTML Word actually emits,
`<li>outer<ul><li>inner</li></ul></li>`, rather than the tidy HTML a test author
would write.

**Root cause** Two regexes. The non-greedy `<li>…</li>` match stopped at the
inner `</li>`, swallowing the nested list into the parent item. And ordered-list
marking matched `<ol>…</ol>`, which ends at the **first** closing tag — so
everything after a nested list fell outside the match.

**Fix** Split items at a nested list before parsing, and walk the tags with a
stack rather than matching a pair.

**Pinned by** `helpers.test.ts` → five cases under "HTML lists", including
sibling lists in both orders and a stray closing tag.

**Shape to remember** Regexes over nestable markup. `.*?` finds the first close,
not the matching one. If the input can nest, a regex cannot parse it.

---

## The correctness pass: three reported, two more found

### 6. Non-Latin text was destroyed in PDF output

**Symptom** `Καλημέρα` rendered as `9£±;³·;Ã-<`. Greek, Cyrillic, CJK, Arabic,
Hebrew and emoji all destroyed. The conversion reported success and the user
downloaded a PDF of nonsense.

**Detected** Reported by a human comparing Recast's output against another
converter's. Confirmed by rendering a page of scripts and reading the text layer
back.

**Root cause** pdfmake was driven by the **base-14 Helvetica**, which is never
embedded — every PDF reader is assumed to have it — and is addressed through a
single-byte encoding roughly the size of Latin-1. Code points above U+00FF had no
glyph to reach, so their UTF-16 units were written as Latin-1 bytes.

**Fix** pdfmake's bundled Roboto, embedded: Latin, Greek, Cyrillic, 927 code
points. The coverage table in `_pdf.ts` was read **out of the font**, not guessed
from the Unicode blocks it looks like it covers. What it cannot draw is replaced
with `U+FFFD`, named in `warnings`, and refused outright if nothing in the
document is renderable.

**Pinned by** `converters.test.ts` → "scripts in PDF output", five cases. The
before and after renders are in `docs/pdf-scripts/`.

**Shape to remember** A font that is _referenced_ rather than _embedded_ carries
an encoding assumption with it. Also: the guard walks the whole content tree, not
each engine's text, so no converter can forget to call it — and it scans only
`content`, because counting the Latin letters in pdfmake's own style names once
stopped a page of Japanese from ever looking unrenderable.

---

### 7. Markdown punctuation leaked into table cells

**Symptom** `**Metric**` in the cells of every PDF, RTF and plain-text conversion
of a Word table — while the paragraphs beside them came out clean.

**Detected** Reported. Confirmed in one read of `_docx.ts`.

**Root cause** `tableRows()` called `inlineToMarkdown` **whatever formatter the
caller had chosen**. Cells were the one path that skipped the caller's argument.

**Fix** `tableRows(html, render)` — take the same formatter the surrounding
blocks use.

**Probing it turned up a second bug**: emphasis nested inside emphasis was
mangled everywhere, not only in cells. `**outer *inner* outer**` became
`*outer inner outer*`, because `\*\*([^*]+)\*\*` cannot match content containing
an asterisk. The stripper now repeats to a fixed point and refuses space-padded
matches, so nesting unwraps while `a * b * c` and `5*6 = 30` keep their asterisks.

**Pinned by** `helpers.test.ts` → "inline markers" and "table cells take the
caller's formatter", which asserts **both** directions: plain for the writers
that set whole blocks, Markdown for the engines that asked for it.

**Shape to remember** A function that ignores its own parameter. Grep for the
option name and check every branch actually reads it.

---

### 8. Wide tables lost columns in silence

**Symptom** A table past 12 columns was clipped with no word, in `md → pdf` and
`docx → pdf`. `xlsx → pdf` had always said.

**Detected** By reading the three PDF engines side by side after fixing something
else — one of them warned and two did not.

**Root cause** `blocksToPdfContent` returned only content, so it had nowhere to
put a warning. `xlsx-to-pdf` called `pdfTable` directly and checked for itself.

**Fix** `blocksToPdfContent` returns `{ content, warnings }`, and all three share
one `clippedWarning()` so the sentences cannot drift.

**Pinned by** `helpers.test.ts` → "tables too wide for the page";
`converters.test.ts` → "wide tables", covering all three pairs.

**Shape to remember** When one caller of a shared helper does the right thing and
another does not, the helper is the wrong shape.

---

### 9. Images vanished, and the warning for it never fired

**Symptom** A Word document of only pictures converted to an **empty file**
reported as done. A document with pictures and text lost the pictures with no
warning.

**Detected** By running the "document that is only images" case from the
checklist, which nothing had ever exercised.

**Root cause** `summariseDocxWarnings` looked for a mammoth **message** mentioning
an image. mammoth inlines a picture as a data URI and says nothing, so the branch
was dead code from the day it was written. Every writer downstream then stripped
the `<img>` tag.

**Fix** Count `<img` in the HTML mammoth produced. And refuse a conversion whose
text is empty, rather than handing back a blank file.

**Pinned by** `converters.test.ts` → "pictures in a Word document".

**Shape to remember** A warning keyed off someone else's diagnostic message is a
warning that may never fire. Assert the warning appears, not just that the
conversion succeeds — and check that "no output" is refused rather than shipped.

---

### 10. Merged cells flattened with no warning

**Symptom** A Word cell with `columnSpan: 2` became `| Spans two |  |`: a
phantom empty cell, no warning.

**Root cause** `tableRows` read each `<td>` as one cell and ignored `colspan`
and `rowspan` entirely — but the deeper cause was that `htmlToBlocks` had
**nowhere to put a warning**. It returned `Block[]`. Any loss in the layer
between the readers and the writers was unreportable by construction.

**Fix** `htmlToBlocks` returns `{ blocks, warnings }`. Merged cells are counted
and named; the three `docx → *` engines merge those warnings into their own.

**Pinned by** `helpers.test.ts` → "what the block layer admits to losing".

**Shape to remember** When two different bugs are both "it lost something and
said nothing", the bug is the missing channel, not either symptom. #9 and this
one were the same gap eight weeks apart.

---

### 11. Nested lists collapsed — again, in the other reader

**Symptom** `1. one` / `    1. one-a` / `2. two` in **Markdown** came back as two
items, the first reading `"one 1. one-a"` with the raw marker inside it.

**Detected** By an audit that fed the same document to both readers and compared
the block lists.

**Root cause** Exactly #5, in the sibling path. marked leaves a nested list
inside `item.text`, and `parseMarkdown` took that whole. #5 was fixed in the HTML
reader two stages earlier and nobody looked at the Markdown one.

**Fix** Walk the item's own tokens, recurse into the nested list, carry a depth.

**Pinned by** `helpers.test.ts` → "nested lists in Markdown", and "the two
readers record the same depths", which asserts both paths produce the identical
block list rather than testing each alone.

**Shape to remember** This is the reason section 0 of the checklist exists. Two
implementations of one idea drift, and fixing one hides the other.

---

### 12. Text in an unrecognised element vanished

**Symptom** `<div>`, `<figure>/<figcaption>`, a definition list, an `<h7>` —
every word inside produced zero blocks and no warning.

**Detected** By probing the block layer with tags mammoth does not usually emit,
while adding the warnings channel for #10.

**Root cause** `htmlToBlocks` matched a fixed list of block tags. Anything else
was simply never visited.

**Fix** Record which spans the pattern consumed, and report the words in the
gaps. Deliberately general rather than a list of tags to extend: it catches
whatever a reader starts emitting next.

**Pinned by** `helpers.test.ts` → "reports text stranded in an element it does
not read", with the inverse case so wrapper tags are not false positives.

**Shape to remember** A pattern that matches what it knows is a pattern that
silently drops what it does not. Ask what falls between the matches.

---

### 13. `\b` matched inside a hyphenated XML name

**Symptom** An ODT converted with every list flattened into loose paragraphs and
every table nested three deep. Nothing threw; the file opened.

**Detected** By printing the intermediate HTML the ODF reader hands to
`htmlToBlocks`, rather than reading the Markdown that came out. The Markdown
looked like a document with no lists in it, which is a plausible document.

**Root cause** OpenDocument element names share prefixes: `text:list` and
`text:list-item`, `table:table` and `table:table-row`. A hyphen is a word
boundary, so `/<text:list\b/` matches `<text:list-item>` — and every list item
was rewritten as a fresh `<ul>`. The same pattern counted one `<text:note>` three
times, because `<text:note-citation>` and `<text:note-body>` matched it too.

**Fix** `const END = '(?=[\\s/>])'` on every element-name pattern in the file,
and the replacements reordered so the more specific name is consumed first.
Either alone fixes the lists; both are kept, because the next name to collide
will not be one anybody remembered to reorder.

**Pinned by** `helpers.test.ts` → "tells a list from a list item, and a table
from its rows", plus the sibling assertion against `parseMarkdown`. Reverting
both fixes fails four tests.

**Shape to remember** `\b` is the wrong boundary for any name that can be
extended with `-` or `:`. It fails silently and the output stays plausible.

---

### 14. Emphasis opened and never closed

**Symptom** In an ODT, `<strong>` was emitted for a bold run and `</strong>`
never was, so everything after the first bold word was bold to the end.

**Detected** Same probe, same intermediate output. Reading the Markdown would
not have shown it — `inlineToMarkdown` tolerates the unbalanced tag.

**Root cause** Opening tags were rewritten in one pass and closing tags in
another. A closing `</text:span>` carries no style name, so by the second pass
the only record of what had been opened was gone.

**Fix** One pass with a stack: the closer pushed when the opener is seen.

**Pinned by** `helpers.test.ts` → "closes emphasis where the span it opened
ends", which counts the tags rather than looking for them.

**Shape to remember** If a decision is made when reading the opening tag, the
closing tag has to be handled in the same pass. Two passes over paired tags is
almost always a bug.

---

### 15. A caveat that was not true

**Symptom** None visible. `md → docx` told the user "Headings, lists, **links**,
quotes and code blocks map to Word styles". Links did not survive, and had not
for three stages.

**Detected** By round-tripping Markdown out through every writer and back, and
grepping the result for the URL — a check nobody had run because the pair
produces a perfectly good Word file.

**Root cause** `parseMarkdown` calls `stripInline`, so inline runs are gone
before any writer sees them. The block model does not carry them, deliberately.
The copy was written from what the pair _ought_ to do.

**Fix** The copy, on all seven writers that go through the block model. HTML is
the exception and now says so.

**Pinned by** Nothing yet, and that is worth being honest about: a false caveat
is not something a test can catch without a model of what each pair carries.
`converters.test.ts` → "is the one target that keeps inline emphasis and links"
pins the exception, which is the half that could regress silently.

**Shape to remember** Routing merges caveats, so a false one is now repeated on
every pair that passes through it. Check a claim by round-tripping before
writing it down.

---

## The warnings stage: advice for a reader who does not exist

### 16. Four warnings addressed somebody who never saw the file they named

**Symptom** Converting a spreadsheet or a deck to EPUB answered _"There were no
top-level headings, so the whole document became a single chapter. Add `#`
headings to split it up."_ The reader dropped an `.xlsx`. They have no Markdown
and no headings to add, and the only thing that wrote any was Recast.

**Detected** Recorded in `OPEN.md` during the routing stage rather than found
by a test, because nothing about it is detectable from one edge — the sentence
is perfectly correct for `md → epub`, which is the only pair its author was
looking at.

**Root cause** Not a wrong sentence; a sentence whose **reader changed** when
routing landed. Eleven pairs reach EPUB through Markdown and two reach a deck
that way, and on every one of them the intermediate is Recast's own work. Three
more had the same shape: `_slides.ts` told the reader to "split those headings
up", and `md → docx` and `md → odt` both reported dropping "raw HTML in the
Markdown" to people who had handed over a PDF.

**Test** `lib/registry/composed-copy.test.ts`, which runs real engines over
real fixtures and asserts a routed pair gives no advice about a file Recast
wrote and never names Markdown to somebody who did not hand any over. Verified
by restoring the old sentence and watching two tests fail.

**The shape to watch for** Every sentence in a `md → *` writer is read by
people who never wrote Markdown. Before shipping one, list the routed pairs it
will appear on and read it as somebody arriving from each.

### 17. A progress message could have killed a long conversion

**Symptom** None yet — caught while wiring progress up, before it shipped.

**Root cause** The runner kills a job that has not settled within sixty
seconds, which is right for a wedged engine and wrong for a 400-page PDF that
is visibly on page 300. Adding progress without touching the timeout would have
introduced a conversion that reports its way steadily to being killed.

**Test** `lib/jobs/runner.test.ts` advances four full timeouts, reporting once
per timeout, and asserts the job is still converting — then asserts that
silence after the last report still ends it.

**The shape to watch for** A timeout measures the wrong thing the moment
something else starts reporting liveness. Ask what the clock is actually for.

---

## The deploy that reported success and published nothing

### 18. A skipped job does not fail a run

**Symptom** Workflow run #20 was green. The live site stayed three days old at
the pre-rename URL. Nothing in the run said anything was wrong.

**Detected** By somebody opening the site. Every automated signal said the run
had succeeded, because by its own lights it had.

**Root cause** Two things, and only both together.

The deploy job is gated on
`github.ref_name == github.event.repository.default_branch`. The right-hand
side is a **snapshot taken when the push event was created**, not the
repository's current state. Run #20 pushed the rename to `main` at 08:27, a few
minutes before `main` became the default branch; the payload still named the
old branch, the condition read false, and the job was skipped.

And a skipped job's conclusion is `skipped`, which does not fail a run. So the
whole thing went green with no deployment record created at all — the
deployments API jumps straight from 16 September to run #21.

Runs #21 and #22 were a different failure that looked like the same one: by
then the condition was true, the job ran, and the `github-pages` environment
rejected it because its branch policy still named the deleted default branch.
Two causes, three runs, one symptom.

**Test** `test/check-deploy.test.ts`, thirteen cases against a real server:
deploy skipped on the publishing branch, deploy errored, no page URL, the live
site serving the previous commit, a missing stamp, a page built for a different
basePath, Pages publishing at the wrong path, and a build whose outputs are
empty. Plus the two cases that must **not** fail: a non-default branch skipping
deliberately, and a CDN that catches up while the check is waiting.

**The shape to watch for** Anything derived from an event payload is a
photograph, not a window. And a job that "does nothing" is not the same as a
job that succeeded — a workflow reports on its own execution, so it can only be
trusted about the world if something in it goes and looks.

### 19. The local basePath derivation went stale the same way

**Symptom** `pnpm verify:browser` printed `Assets served at /Kiln` and passed,
in a repository called Recast.

**Detected** By reading the output of a run that passed. It passed because the
build and the check agreed with each other — both wrong, consistently.

**Root cause** The documented local command derives the prefix from the git
remote. A rename does not update a remote, and GitHub redirects the old URL, so
a stale remote keeps working and quietly hands over the previous name. The CI
derivation from `GITHUB_REPOSITORY` was right the whole time; only the local
one was wrong, which is why nothing caught it.

**Test** None that can be automated — the flaw is in a person's git config, not
in the repo. The command now echoes the prefix it derived and the docs say to
read it against the repository's name, which is the honest fix.

**The shape to watch for** Two things derived from the same stale source agree
with each other perfectly. Agreement is not evidence when both sides read the
same field.

---

## The design stage: what the interface claimed it could do

### 20. The file picker would not let you choose six of the fourteen formats

**Symptom** Clicking "choose a file" and picking an `.odt` was impossible — the
dialog greyed it out. Same for `.ods`, `.odp`, `.html`, `.epub` and `.json`.
Dragging one in worked fine, which is why nobody hit it.

**Detected** By grepping for components naming a format, while fixing the
adjacent `FORMAT_SENTENCE` bug. Not by a test and not by a report.

**Root cause** A hand-written `accept` attribute,
`.pdf,.docx,.pptx,.xlsx,.csv,.tsv,.md,.markdown,.txt,.text,.rtf`, frozen at
eight formats while the registry grew to fourteen. The same shape as the
sentence beside it, and worse: the sentence described the product wrongly, the
attribute blocked the action.

**Test** `acceptAttribute()` derives it from `FORMATS` and the alias map, so a
new format appears in the dialog when it is declared.

**The shape to watch for** "No component hardcodes a format" is a rule about
attributes too, not only about visible text. A list that is right when written
and never asserted is a list that is wrong later.

### 21. A colour token and a size token with the same name

**Symptom** None yet — caught before it shipped.

**Root cause** Tailwind resolves `text-<name>` against both the font-size and
the colour namespaces. `--text-body: 15px` beside `--color-body: #35303f` makes
`text-body` mean whichever one it reaches first, and the loser fails silently
with the utility still applied.

**Test** None directly; the colour is named `ink` so the collision cannot
happen. `test/tokens.test.ts` would catch the drift it caused.

**The shape to watch for** A design system with two namespaces and one word.
Name the thing that is less likely to be typed.

---

## The image tools at the edges

Found by `scripts/verify-image-edges.mjs`, which feeds the five image tools
the pictures that break image code. 48 of its 52 checks passed on the first
run; these are the four that did not, plus one found by reading.

### 22. The 25-megapixel limit was passed by rounding

**Symptom** An 8000 × 6000 photo came out at 5774 × 4330, which is 25,001,420
pixels, while the page said it was held to 25 megapixels.

**Root cause** `targetSize` scaled both sides to the limit and rounded each to
the nearest pixel. Two round-ups together pass it by a row.

**Test** `lib/images/edges.test.ts` checks five large sizes come out at or
under the limit; the browser check measures the 8000 × 6000 download.

**The shape to watch for** A limit applied before rounding is not a limit.
Check it on the numbers that are actually written.

### 23. A file called just ".jpg" came back as a hidden file

**Symptom** Converting a file named `.jpg` to WebP downloaded `.jpg.webp`,
which macOS and Linux hide.

**Root cause** `outputName` only treated a dot after the first character as
the start of an extension, so `.jpg` had no extension and kept it as its stem.
The old unit test asserted `.png.png`, pinning the bug.

**Test** `outputName('.jpg', 'png')` is `image.png`, in `tools.test.ts` and
`edges.test.ts`; the browser check looks for `image.webp` in the ZIP.

**The shape to watch for** A test that writes down what the code does, rather
than what a person needs, protects the bug.

### 24. An AVIF was called a HEIC photo

**Symptom** An AVIF whose first brand is the generic `mif1` was taken as
HEIC. In Chrome it then converted under a note calling it a HEIC photo.

**Root cause** `sniffImage` read only the first brand. `mif1` and `msf1` are
shared by HEIC and AVIF; the compatible brands after them say which.

**Test** `edges.test.ts` builds `ftyp` boxes for both; the browser check
refuses a real AVIF patched to start with `mif1`.

**The shape to watch for** A container format names its contents further in
than its first four letters.

### 25. The memory warning counted a huge photo at the size it is drawn

**Symptom** None seen, because desktop Chrome has room. A 400-megapixel photo
was estimated at 200 MB when decoding it takes 1.6 GB, so a phone would get
no warning before its tab closed.

**Root cause** `photoCaution` capped each photo at the 25 megapixels the
engine draws, but the engine decodes the whole photo first and then scales.

**Test** `capacity.test.ts` warns for a 20000 × 20000 photo on a desktop
budget; the old sum passed it.

**The shape to watch for** Count the biggest thing that is ever in memory,
not the size of what comes out.

---

## Recast 3

### 26. A finger's first touch ended the stroke on phones

**Symptom** In Annotate a PDF, the phone check's pen stroke drew nothing and
the page reported a script error, on both the iPhone and the Pixel.

**Detected** By `verify:mobile` in CI, on its first run with the annotator.

**Root cause** `setPointerCapture` throws for a pointer the browser is not
tracking, and the stroke began after it. Real fingers are tracked; a pointer
the browser lost track of, or a synthetic one, is not.

**Fix** Capture is tried and its failure ignored; the stroke works without it.

**Pinned by** `verify:mobile` → "a finger draws with the pen".

**Shape to remember** A nice-to-have call placed before the essential one
can take the essential one down with it.

### 27. Two QR corner styles looked right and did not scan

**Symptom** A square outer corner with a round centre, and dots with square
centres, drew a clean code that jsQR could not find.

**Detected** By the unit test that decodes every offered combination, before
anything shipped.

**Root cause** The finder pattern's ratio of dark to light, 1:1:3:1:1, is what
readers look for. Some outer and inner shapes together moved it too far.

**Fix** Each outer corner offers only the centres that keep the ratio, and
alignment patterns are always drawn solid.

**Pinned by** `qr.test.ts` → the 240 offered combinations, each decoded.

**Shape to remember** "Every style scans" is a claim about a product of
options, so the test has to walk the product, not a sample.

### 28. MP3s came out at 32 kbps whatever was chosen

**Symptom** An MP3 asked for at 128 kbps was written at 32.

**Detected** By the unit test that reads every frame header of the MP3 back.

**Root cause** `new Quality(128000)` is not a bitrate in Mediabunny 1.66; a
bitrate is `new Quality({ bitrate })`. The number was read as something else
and the encoder fell to its floor.

**Fix** Every Quality is built from `{ bitrate }`.

**Pinned by** `media.test.ts` → "writes an MP3 with LAME in its own worker".

**Shape to remember** A constructor that accepts a bare number for several
meanings will quietly pick one. Read the output, not the argument.

### 29. A GIF could freeze the tab for good

**Symptom** Video to GIF never finished, and the whole tab stopped answering.
Since Stage E the same could happen to any picture saved as a GIF.

**Detected** By `verify:media` in CI, whose GIF step hung until the step's
time limit; the run had no other way to say where.

**Root cause** Median cut splits the heaviest box of colours at the point
where half its pixels are on each side. When the box's most used colour
sorted last, the count only reached half at the very end, so one side held
every colour and the other none. The empty side was dropped, the same box was
picked again, and the loop never ended.

**Fix** The cut always leaves at least one colour on each side.

**Pinned by** `writers.test.ts` → "finishes when the heaviest colour of a box
sorts last", which hangs with the fix taken out.

**Shape to remember** A loop that ends when a list grows must prove that
every pass grows it.

### 30. A paste into the document editor fetched its pictures

**Symptom** Pasting from a web page into Write a document made a request to
that page's server for any picture in it, though the picture was then dropped.

**Detected** By `verify:utilities`'s privacy check, which pastes HTML with an
outside picture and watches the network.

**Root cause** The pasted HTML was put into an element of the live page to be
read, and a picture in the live page starts loading at once, shown or not.

**Fix** Pasted, opened and restored HTML is parsed with `DOMParser`, whose
document never loads anything.

**Pinned by** `verify:utilities` → "no request left the site".

**Shape to remember** `innerHTML` on a live document is not "just parsing".

---

## The v3 review

Found by reading the code, then pinned by a test that fails without the fix.
The full list is in `docs/V3-REVIEW.md`; these are the ones with a shape worth
remembering.

### 31. A picture's address carried a script into the editor

**Symptom** `<img src='data:image/png;base64,AAAA" onerror="…'>` pasted or
opened in Write a document came out as a real `onerror` attribute.

**Root cause** The address was checked by its start only, then written back
into HTML unescaped.

**Fix** The whole address must be base64 after the prefix, and every
attribute written is escaped.

**Pinned by** `lib/text/text.test.ts` → "keeps a picture whose address carries
markup out".

**Shape to remember** A prefix check is not validation when the value is
written back into markup.

### 32. Print layouts dropped every annotation

**Symptom** Highlights, ink, notes and filled form fields vanished from
handouts, booklets and the folded sheet, with no warning.

**Root cause** pdf-lib's `embedPage` copies a page's content and resources,
not its `/Annots`.

**Fix** Each visible, printable annotation's normal appearance is painted into
its page before embedding (`lib/pdf/printable.ts`).

**Pinned by** `lib/pdf/impose.test.ts` → "draws a text box written by Annotate
into a handout sheet".

**Shape to remember** "Copy the page" in a PDF library rarely means
everything a reader shows on it.

### 33. Stop did nothing while a file was opening

**Symptom** In Media, Stop pressed early, or between the two tries of Make
smaller, was ignored and the whole encode ran.

**Root cause** `addEventListener('abort')` on a signal that has already
fired never runs.

**Fix** The signal is checked when work starts, before each run and between
tries.

**Pinned by** `lib/media/media.test.ts` → "stops before it starts when Stop
was already pressed".

**Shape to remember** An abort listener is not a check; an aborted signal
does not fire again.

### 34. Google Docs pastes came out all bold

**Root cause** Google wraps every copy in `<b style="font-weight:normal">`; a
`<b>` set bold and no style could clear it.

**Pinned by** `lib/text/text.test.ts` → "does not make a Google Docs paste
bold".

### 35. Two-column papers were highlighted across the gutter

**Root cause** Words were ordered by row across the whole page.

**Pinned by** `lib/pdf/annotate.test.ts` → "reads a two-column page column by
column".

---

## Two tests that passed for the wrong reason

Worth recording separately, because a test that passes against broken code is
worse than no test.

1. A test asserting that a killed worker settles a pending detection advanced the
   clock past **both** the kill and the detection's own 15-second timeout. It
   passed with the fix reverted. Rewritten to start the detection one second
   before the kill.
2. An earlier version of the same test used the `error` path, where the detection
   settles through its own listener regardless. Also passed with the fix
   reverted.

**Always revert the fix and watch the new test fail.** Both of these looked
correct and neither was.
