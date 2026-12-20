# Testing Recast 4: a guide for testers

Thank you for helping. Recast 4 is a new look. Nothing new was added and nothing
was taken away, so what we need from you is a careful look at every screen, on
a phone and on a laptop, plus a quick check that each tool still does its job.

You do not need to know anything technical. Open the website, follow the steps
and tick each box that is right. When something looks wrong or does not work,
take a screenshot and fill in the report at the end.

**The website:** https://visaug36.github.io/Recast/

Your files are never uploaded, so it is safe to test with real files.

## What to test on

| Device                  | Browser                              |
| ----------------------- | ------------------------------------ |
| iPhone                  | Safari                               |
| Android phone           | Chrome                               |
| Laptop (Windows or Mac) | Chrome, plus Safari (Mac) or Firefox |

One phone and one laptop is already very useful. Write down which you used.

## Light and dark

Recast follows your device's light or dark setting. Please look at every screen
in **both**:

- **iPhone:** Settings > Display & Brightness > Light or Dark.
- **Android:** Settings > Display > Dark theme.
- **Windows:** Settings > Personalisation > Colours > Choose your mode.
- **Mac:** System Settings > Appearance > Light or Dark.

After switching, reload the page.

## What "right" looks like

On every screen, check these. They are the same everywhere, so after the first
few screens it gets quick.

- [ ] The page is a very light lilac (light mode) or near-black (dark mode), with
      white or dark cards on it. The cards have round corners.
- [ ] Purple is used sparingly: mainly the main button on the screen. Headings
      are dark (light mode) or white (dark mode), never purple.
- [ ] All text is easy to read. Nothing is grey on grey or purple on purple.
- [ ] Nothing is cut off, overlapping or pushed off the right edge. On a phone
      you never have to scroll sideways.
- [ ] Buttons are big enough to tap easily on a phone.
- [ ] Each tool has its own small purple icon in a soft square.
- [ ] Moving the mouse over a card (laptop) makes it rise slightly. Nothing
      jumps or flickers.

---

## 1. The home page

- [ ] The top bar shows the new logo (a purple page with a curved arrow) and
      the word Recast.
- [ ] **Laptop:** the heading and the numbers are on the left; a white card
      with "Just convert" and the drop area is on the right.
- [ ] **Phone:** the heading comes first, then straight away the "Just convert"
      card, then the numbers. You can see the purple Choose files button
      without scrolling far.
- [ ] Below, the workspaces are cards: three across on a laptop, one per row on
      a phone. Each has a coloured format tile, a name, a short line and an
      arrow.
- [ ] The About box near the bottom is a soft lilac panel.
- [ ] Tap **Choose files**, pick any document, and check it appears in a list
      with a format to convert to. Convert it and download it.
- [ ] On a phone, tap **Take a photo**: the camera opens.

## 2. The search box (Ctrl+K)

- [ ] Laptop: press Ctrl+K (Cmd+K on a Mac). Phone: tap the magnifying glass.
- [ ] A panel opens with round corners. Type "pdf": the results show tool icons.
- [ ] Use the arrow keys (laptop) or tap a result: it opens that tool.

## 3. The workspaces

Open each from the home page. On each one:

- [ ] The format tile and name are at the top.
- [ ] The "From ..." and "To ..." switch looks like two pills on a soft track,
      with the chosen one white (light) or dark with a rim (dark).
- [ ] The format choices are small rounded pills; the chosen one is purple.
- [ ] The drop area is a soft lilac box with a dashed purple border.
- [ ] Below, the workspace's tools are cards with their own icons.

| Workspace         | Looks right | Converted one file |
| ----------------- | ----------- | ------------------ |
| PDF               | [ ]         | [ ]                |
| Images            | [ ]         | (tools only)       |
| QR Studio         | [ ]         | (tools only)       |
| Media             | [ ]         | (tools only)       |
| Word              | [ ]         | [ ]                |
| PowerPoint        | [ ]         | [ ]                |
| Excel and data    | [ ]         | [ ]                |
| Text and Markdown | [ ]         | [ ]                |
| eBooks            | [ ]         | [ ]                |
| OpenDocument      | [ ]         | [ ]                |

## 4. Every tool

Every tool screen now starts the same way: the tool's icon in a soft purple
square, its name, and one line under it. Open each tool, check the screen looks
right, and do the one quick thing in the last column.

### PDF

| Tool                       | Looks right | Quick check                              |
| -------------------------- | ----------- | ---------------------------------------- |
| Annotate a PDF             | [ ]         | Add a highlight, save, open the file     |
| Print layouts              | [ ]         | Make a 2-up handout                      |
| Organize pages             | [ ]         | Move a page, save                        |
| Merge PDFs                 | [ ]         | Merge two PDFs                           |
| Split a PDF                | [ ]         | Split into single pages                  |
| Compress a PDF             | [ ]         | Compress, see the new size               |
| PDF to images              | [ ]         | Save page 1 as a picture                 |
| Page numbers and watermark | [ ]         | Add page numbers                         |
| Crop pages                 | [ ]         | Crop a margin                            |
| Sign a PDF                 | [ ]         | Draw a signature and place it            |
| Fill a form                | [ ]         | Fill one field (needs a PDF with a form) |
| Redact a PDF               | [ ]         | Black out a word                         |
| Document details           | [ ]         | Change the title                         |
| Add a password             | [ ]         | Add one, then open the file with it      |
| Remove a password          | [ ]         | Remove it again                          |
| Compare PDFs               | [ ]         | Compare two versions                     |

### Images

| Tool            | Looks right | Quick check                     |
| --------------- | ----------- | ------------------------------- |
| Images to PDF   | [ ]         | Two photos into one PDF         |
| Scan to PDF     | [ ]         | Photo of a page, flattened      |
| Read text (OCR) | [ ]         | Read the text from a screenshot |
| Convert images  | [ ]         | A photo to PNG                  |
| Resize images   | [ ]         | Make a photo smaller            |
| Compress images | [ ]         | Compress a photo                |
| Crop images     | [ ]         | Crop a photo                    |
| Rotate images   | [ ]         | Rotate a photo                  |

On these screens the choices (like page size or square and free) should be
white pills on a soft track, not solid purple, except a picked page shape in
Images to PDF, which is purple.

### QR Studio, Media and Text

| Tool                 | Looks right | Quick check                      |
| -------------------- | ----------- | -------------------------------- |
| Make a QR code       | [ ]         | Make one for a link, scan it     |
| Read a QR code       | [ ]         | Read one with the camera         |
| QR codes from a list | [ ]         | Three lines, download the ZIP    |
| Convert a video      | [ ]         | A short clip to MP4              |
| Video to sound       | [ ]         | A clip to MP3                    |
| Trim video or audio  | [ ]         | Keep 5 seconds                   |
| Make a video smaller | [ ]         | Shrink a clip                    |
| Video to GIF         | [ ]         | 3 seconds to a GIF               |
| Word counter         | [ ]         | Paste text, see the counts       |
| Write a document     | [ ]         | Write a heading and save as Word |

## 5. When a file finishes

- [ ] Convert any document. While it runs, its row is a soft lilac card with a
      moving bar. When it is done, the purple Download button appears with a
      small gentle bounce.
- [ ] If you have "reduce motion" turned on (iPhone: Settings > Accessibility >
      Motion; Android: Settings > Accessibility > Remove animations), nothing
      bounces or rises, but everything still works.

## 6. The new app icon

- [ ] The browser tab shows the new purple page-with-arrow icon.
- [ ] **Phone:** add Recast to your home screen (iPhone: Share > Add to Home
      Screen; Android: menu > Install app). The icon is the purple page on a
      light lilac square, and it is not cut off at the edges.
- [ ] Open it from the home screen, turn on airplane mode, and check that it
      still opens and a tool still works.

## 7. Keyboard (laptop)

- [ ] Press Tab repeatedly on the home page. Every button and link shows a clear
      purple ring that follows its round corners.

---

## Reporting a problem

For each problem, please write down:

1. **Device and browser** (for example "iPhone 13, Safari" or "Windows laptop,
   Chrome").
2. **Light or dark mode.**
3. **Which screen** (the name at the top of the page).
4. **What you expected and what you saw.**
5. **A screenshot.**

Send it to the person who asked you to test, or open an issue at
https://github.com/Visaug36/Recast/issues.
