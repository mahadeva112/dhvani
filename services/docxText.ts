import JSZip from 'jszip';

/** Paragraphs of a Word file's body as lines; tables row by row. */
export const docxText = async (file: Blob | ArrayBuffer): Promise<string> => {
  const zip = await JSZip.loadAsync(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('Not a Word file.');
  const decode = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const lines: string[] = [];
  for (const p of xml.split(/<\/w:p>/)) {
    const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)]
      .map((m) => (m[0].startsWith('<w:tab') ? '\t' : m[0].startsWith('<w:br') ? '\n' : decode(m[1] ?? '')))
      .join('');
    lines.push(text);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

