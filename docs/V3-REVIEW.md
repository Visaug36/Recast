# The v3 review

A full review of everything v3 added, done on 19 December 2026 before the v4
restyle: the code read for bugs, edge cases, security, accessibility,
performance and dead code; every check run; and new checks written for what
had not been checked at all. Every fix has a test that fails without it.

## What was tested

| What                                   | How                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Unit tests, lint, types, format, build | `pnpm test`, `lint`, `typecheck`, `format:check`, `build`, `check:bundle`, `check:links`                                             |
| Every existing browser check           | all fifteen `verify:*` scripts, in CI                                                                                                |
| Every page in three desktop engines    | `verify:everywhere`: Chromium, Firefox and WebKit, each at 800 × 600, 1280 × 800 and 1920 × 1080                                     |
| Each v3 tool in Firefox and WebKit     | `verify:everywhere`: QR made and read back, words counted, a document saved, a booklet, a pen mark, a sound trimmed, a conversion    |
| Phones                                 | `verify:mobile` (iPhone 15 on WebKit, Pixel 7 on Chromium) and `verify:everywhere`'s small Android: 360 × 640, CPU slowed 4×         |
| Rotation, tap size, zoom               | every page fitting upright and sideways, every button at least 24 px a side, pinch-to-zoom allowed                                   |
| Offline                                | `verify:pwa`, and `verify:odd`: install, shut the server, open every page and do each v3 tool's job with no network                  |
| Odd input                              | `verify:odd`: empty, damaged, wrong-kind and password-locked files on every tool that takes a file                                   |
| Many files, long text                  | `verify:odd`: 60 pictures to one PDF, 55 PDFs merged, 60 pictures into the QR reader, two million characters counted, a 300 KB paste |
| Privacy                                | every browser check fails if a request leaves the site or carries a body                                                             |

## What was found and fixed

Most serious first. Each has a test named in the commit that fixed it.

### Security

1. **The document editor could run a script.** A picture whose address began
   like a real one (`data:image/png;base64,`) but carried markup after it was
   written back into the page unescaped, so a pasted or opened file could run
   code on Recast's own address. The whole address is now checked and every
   address is escaped.
2. **Text dragged in from another page fetched its pictures.** A drop went
   straight into the editor, remote pictures and all, which broke the rule
   that nothing leaves the device. Drops now go through the same cleaning as a
   paste.
3. **QR reader links.** The address shown is now the browser's own reading of
   it (hidden right-to-left characters can no longer disguise it), a link
   with `name@` in front of its real host is called out, service codes such
   as `*#06#` are never offered as a call, a malformed `mailto:` no longer
   crashes the reader, and saved contact and event names are cleaned.
4. **Huge pictures in the QR reader.** A 30 000-pixel picture was decoded
   whole; it is now decoded scaled down, and files over 100 MB are refused.

### Things that silently went wrong

5. **Print layouts dropped every annotation.** Highlights, ink, notes, text
   boxes and filled form fields vanished from handouts, booklets and the
   folded sheet. They are now painted into the page first.
6. **Two-column papers.** A highlight dragged down one column took words from
   the other and spanned the gutter. Pages are now read column by column.
7. **Google Docs pastes came out all bold.** Paragraphs inside quotes and
   table cells ran together; pictures in lists, headings and cells were
   dropped. All three fixed.
8. **Markdown export** wrote `**a*****b***` for neighbouring styles, turned a
   paragraph starting `- ` into a list, broke tables with `|` in code and
   swapped backticks in code for a look-alike. All four fixed.
9. **QR batch** cut `Hello, world` at the comma, cut Wi-Fi lines at the
   semicolons, gave two files the same name, and stopped silently when one
   row failed. Fixed, with a Stop button and a 1,000-code limit.
10. **All-day events** in a QR code ended a day early. Fixed; an end before
    the start is refused.
11. **Media Stop** was ignored while a file was opening and between the two
    tries of "Make smaller", and leaving the page did not stop the work.
    An end before the start made a 0.1-second file instead of saying so.
    "Just smaller" could make the file bigger. All fixed.
12. **Media in Safari and Firefox.** Convert was turned away whenever the
    browser lacked any part of WebCodecs, though a copy needs none. Each tool
    now asks only for what it needs.
13. **The word counter** ran `<p>One</p><p>Two</p>` into one word and counted
    a Windows line end as two characters. Both fixed.

### Phones and memory

14. iPhones refuse a canvas over 16.7 million pixels, so a PDF page at 600 DPI
    drew blank. Pages now render under that limit on iOS.
15. A second finger while drawing joined the stroke in a zigzag; it now ends
    the gesture. A cancelled move is put back.
16. Out of memory in Media now says so instead of "the file may be damaged",
    and the first "Make smaller" try is let go before the second.
17. Leaking memory: the picture waiting to be placed, pdf.js pages after a
    failed render, and GIF frames read back from the graphics card.

### Accessibility and smaller things

18. Arrow keys in the tool and colour pickers also moved the chosen mark, and
    arrowing onto Picture opened a file chooser.
19. Media: the status no longer reads every percent aloud, range errors are
    announced and tied to their fields, and focus moves to Stop.
20. Opening another PDF in Annotate now asks before unsaved marks are lost.
21. Pictures keep their shape when resized at the page edge; marks keep their
    shape when moved against it.
22. Typing speed in the word counter on long text, odd sizes for H.264,
    trimmed FLAC becoming an MP4, a booklet offered for a one-page PDF, and
    dead code removed.

## Only a real phone can check these

Emulation runs the real Safari and Chrome engines with a phone's screen and
touch, but not the phone itself. These need a friend with a phone:

**iPhone (Safari)**

- [ ] **Camera:** QR reader, Scan to PDF and Images to PDF open the back
      camera straight away, and a code is read from the live camera.
- [ ] **Install:** Share → Add to Home Screen gives the plum icon; it opens
      in airplane mode and every tool works.
- [ ] **Big files:** a 100-page PDF in Annotate and Print, a 30-photo batch
      in Images to PDF, and a 5-minute video in Make smaller. The tab should
      warn before, not crash during.
- [ ] **HEIC photos** from the camera roll in Images to PDF.
- [ ] **Media in Safari 17 or 18** (an older iPhone): Convert, Make smaller
      and Video to GIF either work or say clearly what this Safari lacks.
- [ ] **Keyboard:** in the document editor, the QR maker and the Media times,
      the field being typed in stays visible above the keyboard.
- [ ] **Pinch and drag:** pinch-zoom a page in Annotate with the Scroll tool,
      then draw with one finger; a second finger must not draw.
- [ ] **Downloads:** each saved file opens from the Files app.

**Android (Chrome), ideally a cheap one**

- [ ] **Share to Recast and Open with Recast** after installing.
- [ ] **Camera** for the QR reader and Scan to PDF.
- [ ] **Speed:** Video to GIF on a 10-second clip, and Read text on a photo,
      finish without the phone freezing.
- [ ] **Rotation:** turn the phone in the middle of Annotate and Media.
- [ ] **Keyboard** covering inputs, as above.

The full step-by-step guide for testers is still `docs/V3-TESTING.md`.
