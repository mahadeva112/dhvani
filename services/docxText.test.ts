import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { docxText } from './docxText.ts';

const docx = async (body: string) => {
  const zip = new JSZip();
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: 'arraybuffer' });
};

test('a Word script reads as one line a paragraph, entities decoded', async () => {
  const text = await docxText(
    await docx(
      '<w:p><w:r><w:t>पहली पंक्ति।</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Tom &amp; </w:t></w:r><w:r><w:t>Jerry</w:t></w:r></w:p><w:p></w:p><w:p><w:r><w:t>तीसरी</w:t></w:r></w:p>'
    )
  );
  assert.equal(text, 'पहली पंक्ति।\nTom & Jerry\n\nतीसरी');
});

test('a file that is not Word is refused', async () => {
  const zip = new JSZip();
  zip.file('a.txt', 'x');
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  await assert.rejects(() => docxText(bytes));
});
