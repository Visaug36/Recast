# Testing Recast 3: a guide for testers

Thank you for helping. You do not need to know anything technical. You open
the website, follow the steps, and tick each box that works. When something
does not work, fill in the bug report at the end.

**The website:** https://visaug36.github.io/Recast/

Everything happens inside your browser. Your files are never uploaded, so it
is safe to test with real files, but you can use the example files below if
you prefer.

## What to test on

Please test on **two devices if you can: your phone and a laptop.**

| Device                  | Browsers to try                      |
| ----------------------- | ------------------------------------ |
| iPhone                  | Safari                               |
| Android phone           | Chrome                               |
| Laptop (Windows or Mac) | Chrome, plus Safari (Mac) or Firefox |

You do not need every combination. One phone and one laptop browser is
already very useful. Write down which device and browser you used for each
test.

## Example files you can use

- **A PDF with text:** any PDF of lecture slides or notes, or download a PDF
  from a website (a menu, a manual, a form). Five to twenty pages is ideal.
- **A picture:** a photo from your phone, or a screenshot (on a phone, press
  the screenshot buttons; on a laptop, Windows+Shift+S or Cmd+Shift+4).
- **A short video:** record 10 to 20 seconds with your phone's camera. Or
  download a short video you already have.
- **Some sound:** a voice memo from your phone, or a song file you own.
- **A logo:** any small picture, such as a profile picture.
- **Some text:** copy a few paragraphs from a news article or an email.

---

## The v3 features at a glance

1. **Annotate a PDF**: mark up a PDF with highlights, pen, notes and pictures, and save it.
2. **Print layouts**: arrange a PDF for printing as handouts, booklets or a folded sheet.
3. **QR maker**: make a QR code (link, Wi-Fi, contact and more), styled, and save it.
4. **QR reader**: scan a QR code with the camera or from a picture.
5. **Many QR codes at once**: make one code per line of a list, in a ZIP.
6. **Convert a video**: change a video between MP4, WebM, MOV and MKV.
7. **Video to sound**: take the sound out of a video as MP3 (or other formats).
8. **Trim video or audio**: keep only the part you want.
9. **Make a video smaller**: shrink a video for WhatsApp, email or a size you choose.
10. **Video to GIF**: turn a few seconds of video into a GIF.
11. **Word counter**: count words and see reading and speaking time.
12. **Write a document**: write with headings, lists, tables and pictures, and save as Word, PDF or Markdown.
13. **Works offline and with paste**: the new tools work without internet once installed, and accept pasted files.

---

## 1. Annotate a PDF

Open the website, choose **PDF**, then **Annotate a PDF**.

- [ ] Choose a PDF. **You should see** the first page appear, with tools above it.
- [ ] Choose **Highlight** and drag across some words. **You should see** the
      words turn yellow.
- [ ] Choose **Underline**, then **Strike out**, and drag across other words.
      **You should see** a line under, then through, the words.
- [ ] Choose **Pen** and draw a circle with your finger or mouse. **You should
      see** the line follow your finger, and on a phone the page should not
      scroll while you draw.
- [ ] Choose **Text box**, tap the page, and type a sentence. **You should
      see** your text on the page.
- [ ] Choose **Sticky note**, tap the page, and type a note.
- [ ] Choose **Picture** and pick a photo. **You should see** it on the page.
- [ ] Choose a different colour and a thicker line, and draw again.
- [ ] Press **Undo**, then **Redo**. **You should see** the last mark go away
      and come back.
- [ ] Press the save button (it says how many marks). Open the downloaded PDF
      in another app (Adobe Reader, Preview, your phone's Files app or Chrome).
      **You should see** all your marks, and your notes as note icons.
- [ ] Do it again with **Lock the marks into the pages** ticked. **You should
      see** the marks, but other apps should not let you move or delete them.

**Try on:** phone (with your finger) and laptop.

## 2. Print layouts

Choose **PDF**, then **Print layouts**, and choose a PDF of slides.

- [ ] Choose **Handouts**, 3 per page, with lines for notes. **You should
      see** a small picture of the sheet. Make it and open the PDF: three
      slides a page with lines beside them.
- [ ] Choose **Pages per sheet**, 4. **You should see** four pages on each sheet.
- [ ] Choose **Booklet**. Make it, print it on both sides (flip on the short
      edge), fold the stack in half. **You should see** the pages in the
      right order, like a little book.
- [ ] Choose **Folded sheet (tarheyyi)**. Make it, print it double-sided,
      fold it in half. **You should see** four sides in order: front, inside
      left, inside right, back.

**Try on:** laptop (printing is easiest there). Phone is optional.

## 3. QR maker

Choose **QR Studio**, then **Make a QR code**.

- [ ] Type a website address (for example `example.com`). **You should see**
      a code appear and a line saying it scans.
- [ ] Scan it with your phone's camera app. **You should see** the website
      address.
- [ ] Try **Wi-Fi**: type a network name and password. Scan it with a phone.
      **You should see** the phone offer to join the network.
- [ ] Try **Contact**, **Email**, **Phone** and **Event**, scanning each.
- [ ] Change the **Dots** and **Corners** shapes, pick two colours with **A
      gradient**, add a **logo**, and tick **A frame with a caption**. **You
      should see** it still says it scans. Scan it with a phone to be sure.
- [ ] Pick a very pale colour for the code. **You should see** a message
      saying it will not scan, and the save buttons should not work.
- [ ] Save as **PNG**, **SVG** and **PDF**. Open each one. **You should see**
      the same code.

**Try on:** laptop to make, phone to scan. Also make one on the phone.

## 4. QR reader

Choose **QR Studio**, then **Read a QR code**.

- [ ] Press **Use the camera** and point it at a QR code (make one in test 3,
      on another screen). **You should see** what the code says.
- [ ] Take a screenshot of a QR code, then press **Choose a picture** and pick
      it. **You should see** what the code says.
- [ ] On a laptop: copy a QR code picture and press Ctrl+V (Cmd+V on a Mac).
- [ ] For a link: **You should see** an **Open the link** button. The link
      must **not** open by itself, only when you press the button.
- [ ] For a Wi-Fi code: **You should see** the network name, and the password
      hidden until you press **Show**.

**Try on:** phone (camera) and laptop (picture and paste).

## 5. Many QR codes at once

Choose **QR Studio**, then **QR codes from a list**.

- [ ] Type three website addresses, one per line. Save as a ZIP. Open the ZIP.
      **You should see** one picture per line. Scan a few.

**Try on:** laptop.

## 6. Convert a video

Choose **Media**, then **Convert a video**, and pick your short video.

- [ ] **You should see** the video's length and size, and a preview you can play.
- [ ] Choose **MP4** (or **WebM** if it is already an MP4) and convert.
      **You should see** a progress bar, then a player with the result.
- [ ] Press **Download** and play the file in another app. **You should see**
      the same video with sound.

**Try on:** laptop Chrome first, then your phone, then Safari or Firefox.

## 7. Video to sound

Choose **Media**, then **Video to sound**.

- [ ] Pick your video, choose **MP3**, and make it. Play the download.
      **You should hear** the video's sound.
- [ ] Try **M4A** and **WAV** too.
- [ ] Pick a voice memo or song instead of a video, and make an MP3.
- [ ] Type a start and an end (for example `0:02` and `0:06`) and make it
      again. **You should hear** only that part.

**Try on:** phone and laptop.

## 8. Trim video or audio

Choose **Media**, then **Trim video or audio**.

- [ ] Pick your video. Play the preview, pause where you want to start, and
      press **Start at the preview's time**. Do the same for the end.
- [ ] Press **Play this part**. **You should see** only that part play.
- [ ] Press **Trim** and download. **You should see** a shorter video that
      starts and ends where you chose.

**Try on:** phone and laptop.

## 9. Make a video smaller

Choose **Media**, then **Make a video smaller**.

- [ ] Choose **Fit for WhatsApp** and make it. **You should see** the size
      before and after. Send it to yourself on WhatsApp. **You should see** it
      arrive as a video that plays.
- [ ] Choose **Under a size**, type `5`, and make it. **You should see** a file
      of 5 MB or less.
- [ ] Try a long video (a few minutes) with Under a size `1`. **You should
      see** a message suggesting you trim it first.

**Try on:** laptop Chrome, then your phone.

## 10. Video to GIF

Choose **Media**, then **Video to GIF**.

- [ ] Pick your video, keep the first 3 to 5 seconds, choose a width, and make
      it. **You should see** the GIF moving on the page.
- [ ] Download it and send it in a chat app. **You should see** it play.

**Try on:** laptop and phone.

## 11. Word counter

Choose **Text and Markdown**, then **Word counter**.

- [ ] Paste a few paragraphs. **You should see** the words, characters,
      sentences and paragraphs, and the reading and speaking time, change as
      you type.
- [ ] Type some Arabic. **You should see** the words counted correctly.

**Try on:** phone and laptop.

## 12. Write a document

Choose **Text and Markdown**, then **Write a document**.

- [ ] Type a title and use **Heading 1**. Type some text and make words
      **bold** and _italic_ with the buttons.
- [ ] Make a **Bulleted list** and a **Numbered list**.
- [ ] Add a **Table**, type into it, and press **Add a row**.
- [ ] Add a **Picture**.
- [ ] Copy a paragraph from a website and paste it. **You should see** the
      text, with bold kept but no strange styles.
- [ ] Press **Save as Word** and open it in Word or Google Docs. **You should
      see** everything, including the table and picture.
- [ ] Press **Save as PDF** and open it.
- [ ] Press **Save as Markdown**. With a picture, **you should get** a ZIP
      with the text file and an images folder.
- [ ] Close the tab and open the page again. **You should see** your document
      still there.

**Try on:** laptop first, then phone.

## 13. Offline and paste

- [ ] On your phone, add Recast to the home screen (Safari: Share, then Add
      to Home Screen. Chrome: menu, then Install app). Open it once with
      internet. Then turn on airplane mode and open it again.
- [ ] With airplane mode on, make a QR code, count some words, and make an
      MP3 from a voice memo. **You should see** each one work.
- [ ] On a laptop, open any new tool and press Ctrl+K (Cmd+K on a Mac), then
      type "gif" or "trim". **You should see** the tool in the list.

---

## Things we already know

- **Media on older browsers:** converting video needs a recent browser.
  Chrome and Edge do the most. Safari and Firefox can do most things; when a
  browser cannot, the page says so. Please still report it, with the browser.
- **Fit for WhatsApp** needs a browser that can make H.264 video. If it says
  it cannot, try Chrome on a laptop.
- **Arabic in Save as PDF** (Write a document): the PDF cannot show Arabic
  letters yet and says so. Word and Markdown keep Arabic.
- **The camera** asks for permission the first time. Allow it.

---

## Bug report template

Copy this for each problem you find. A screenshot or a screen recording helps
more than anything else.

```
Feature:            (for example: Video to GIF)
Device and browser: (for example: iPhone 13, Safari)
Steps:              1.
                    2.
                    3.
What happened:
What I expected:
Screenshot or recording: (attach it)
The file I used:    (attach it if it is not private, or describe it)
```
