/**
 * The utilities in Text and Markdown, in a real browser against the built
 * site, with the network watched.
 *
 * The word counter is given typed text, a pasted Markdown file and Arabic,
 * and must count words, sentences, paragraphs and both times right. The
 * document editor is used as a person would: typing, the formatting buttons,
 * a list, a table that grows a row, a picture and a paste from a web page.
 * Each save is opened again here: the Word file's XML, the PDF's text and
 * the Markdown in its ZIP must all hold what was written. The draft must
 * still be there after a reload.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { harness, paste } from './harness.mjs';
import { pageTexts } from './pdf-scene.mjs';
import { root } from './static-server.mjs';

const { base, page, check, step, save, end } = await harness('utilities', 4187);
const picture = readFileSync(join(root, 'test', 'fixtures', 'transparent.png'));

/** The document as it stands, pictures shortened, for the log when a check fails. */
const dump = async (label) => {
  const html = await page
    .locator('[aria-label="Document"]')
    .evaluate((el) => el.innerHTML.replace(/data:[^"]{40,}/g, 'data:…'));
  console.log(`     ${label}: ${html.slice(0, 900)}`);
};

// The counts follow typing a moment behind, so each read waits for them.
const counted = async (name) => {
  await page.locator('[data-counting="no"]').waitFor({ timeout: 10000 });
  return (await page.getByTestId(`count-${name}`).innerText()).replace(/[,\s]/g, '');
};

await step('Word counter', async () => {
  await page.goto(`${base}/w/text/count/`, { waitUntil: 'networkidle' });
  const box = page.getByLabel('Your text');
  await box.fill('Hello there. How are you?\n\nI’m fine — thanks!\nBye');
  check(
    'nine words, four sentences, three paragraphs',
    (await counted('words')) === '9' &&
      (await counted('sentences')) === '4' &&
      (await counted('paragraphs')) === '3',
    `${await counted('words')} / ${await counted('sentences')} / ${await counted('paragraphs')}`,
  );
  check(
    'characters with and without spaces',
    (await counted('characters')) === '49' &&
      (await counted('characters-without-spaces')) === '39',
    `${await counted('characters')} / ${await counted('characters-without-spaces')}`,
  );

  await box.fill(Array(476).fill('word').join(' '));
  await page.locator('[data-counting="no"]').waitFor({ timeout: 10000 });
  check(
    'reading time at 238 and speaking time at 150 words a minute',
    (await page.getByTestId('count-reading-time').innerText()) === '2 min' &&
      (await page.getByTestId('count-speaking-time').innerText()) === '3 min 10 s',
  );

  await box.fill('مرحبا بالعالم الجميل');
  check('Arabic words are counted', (await counted('words')) === '3');

  await box.fill('');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await paste(page, [
    {
      name: 'notes.md',
      type: 'text/markdown',
      bytes: Buffer.from('# Notes\n\nOne two three.'),
    },
  ]);
  await page.getByText('Counting notes.md.').waitFor({ timeout: 10000 });
  check('a pasted Markdown file is counted', (await counted('words')) === '4');
});

await step('Writing a document', async () => {
  await page.goto(`${base}/w/text/write/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByLabel('File name').fill('Trip plan');
  const doc = page.getByRole('textbox', { name: 'Document' });
  await doc.click();
  await page.getByRole('button', { name: 'Heading 1', exact: true }).click();
  await page.keyboard.type('Trip plan');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.keyboard.type('Bring ');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.type('water');
  check(
    'the Bold button shows it is on',
    await page
      .getByRole('button', { name: 'Bold', exact: true })
      .and(page.locator('[aria-pressed="true"]'))
      .waitFor({ timeout: 3000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.type(' and ');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type('maps');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type('.');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bulleted list', exact: true }).click();
  await page.keyboard.type('Boots');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Jacket');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  // Into the first heading cell of the new table.
  await page.evaluate(() => {
    const cell = document.querySelector('[aria-label="Document"] th');
    const range = document.createRange();
    range.selectNodeContents(cell);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.keyboard.type('Day');
  await page
    .getByRole('button', { name: 'Add a row', exact: true })
    .waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Add a row', exact: true }).click();
  check('a table grows a row', (await doc.locator('tr').count()) === 4);
  await dump('after the table');

  await page.getByTestId('picture-picker').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: picture,
  });
  await doc.locator('img').waitFor({ timeout: 10000 });
  check('a picture is placed in the document', (await doc.locator('img').count()) === 1);
  await dump('after the picture');

  // A paste from a web page keeps its bold and loses its script.
  await doc.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      'text/html',
      '<p><span style="font-weight:700">Pasted</span> text<script>window.hacked=1</script><img src="https://tracker.example/p.gif"></p>',
    );
    data.setData('text/plain', 'Pasted text');
    document.querySelector('[aria-label="Document"]').dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  const pastedBold = await page.evaluate(() => {
    const walker = document.createTreeWalker(
      document.querySelector('[aria-label="Document"]'),
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.textContent.includes('Pasted'))
        return Number(getComputedStyle(node.parentElement).fontWeight) >= 600;
    return false;
  });
  check(
    'a paste keeps its bold, and no script or outside picture comes with it',
    pastedBold &&
      (await doc.locator('script').count()) === 0 &&
      (await doc.locator('img[src^="http"]').count()) === 0,
  );
  await dump('before saving');
  check(
    'the words are counted under the document',
    /^\d+ words/.test(await page.getByTestId('editor-counts').innerText()),
    await page.getByTestId('editor-counts').innerText(),
  );
});

await step('Saving as Word', async () => {
  const out = await save(page.getByRole('button', { name: 'Save as Word' }));
  check(
    'the file is named for the document (Trip plan.docx)',
    out.name === 'Trip plan.docx',
  );
  const zip = await JSZip.loadAsync(out.bytes);
  const xml = await zip.file('word/document.xml').async('string');
  check('the heading is a Word heading', /Heading1[\s\S]*?Trip plan/.test(xml));
  check(
    'bold and italic are kept',
    /<w:b\/>[\s\S]*?water/.test(xml) && /<w:i\/>[\s\S]*?maps/.test(xml),
  );
  check('the list is a Word list', /<w:numPr>[\s\S]*?Boots/.test(xml));
  check('the table is a Word table', xml.includes('<w:tbl>') && xml.includes('Day'));
  check(
    'the picture is inside',
    Object.keys(zip.files).some((f) => f.startsWith('word/media/')),
  );
});

await step('Saving as PDF', async () => {
  const out = await save(page.getByRole('button', { name: 'Save as PDF' }));
  check('the file is named Trip plan.pdf', out.name === 'Trip plan.pdf');
  const text = (await pageTexts(out.bytes)).join('\n');
  check(
    'the PDF has the heading, the list and the table',
    text.includes('Trip plan') && text.includes('Boots') && text.includes('Day'),
    text.slice(0, 120),
  );
});

await step('Saving as Markdown', async () => {
  const out = await save(page.getByRole('button', { name: 'Save as Markdown' }));
  check(
    'with a picture, Markdown comes as a ZIP (Trip plan.zip)',
    out.name === 'Trip plan.zip',
  );
  const zip = await JSZip.loadAsync(out.bytes);
  const md = await zip.file('Trip plan.md')?.async('string');
  check(
    'the Markdown has the heading, marks, list, table and picture link',
    Boolean(md) &&
      md.includes('# Trip plan') &&
      md.includes('**water**') &&
      md.includes('*maps*') &&
      md.includes('- Boots') &&
      md.includes('| Day |') &&
      /!\[logo\]\(images\/picture-1\.png\)/.test(md),
    md?.slice(0, 200),
  );
  check('the picture is in the images folder', Boolean(zip.file('images/picture-1.png')));
});

await step('The draft is kept on this device', async () => {
  await page.waitForTimeout(800);
  await page.reload({ waitUntil: 'networkidle' });
  const doc = page.getByRole('textbox', { name: 'Document' });
  await doc.getByText('Trip plan').first().waitFor({ timeout: 5000 });
  check(
    'after a reload the document and its name are still there',
    (await doc.locator('h1').innerText()) === 'Trip plan' &&
      (await page.getByLabel('File name').inputValue()) === 'Trip plan' &&
      (await doc.locator('img').count()) === 1,
  );
  await page.getByRole('button', { name: 'Start a new document' }).click();
  await page.getByRole('button', { name: 'Clear it' }).click();
  check('Start a new document clears it', (await doc.innerText()).trim() === '');
});

await end();
