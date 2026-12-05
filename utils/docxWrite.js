const { writeZip } = require('./zip');

// A simple Word (.docx) document from plain text written by the bid
// assistant: "## " lines become headings, "- " lines bullet points, other
// lines paragraphs. No extra packages; opens in Word, LibreOffice and Google Docs.

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML 1.0 does not allow.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const run = (text, { bold = false, size = 22 } = {}) =>
  `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

const para = (inner, { after = 120, before = 0, indent = 0, hanging = 0, align = '', keepNext = false } = {}) =>
  `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/>${indent ? `<w:ind w:left="${indent}" w:hanging="${hanging}"/>` : ''}${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${inner}</w:p>`;

/** Lines of the assistant's text → Word paragraphs. */
function bodyXml(text) {
  const out = [];
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h = line.match(/^#{1,3}\s+(.*)$/);
    const b = line.match(/^\s*[-•*]\s+(.*)$/);
    const n = line.match(/^\s*(\d+[.)])\s+(.*)$/);
    if (h) out.push(para(run(h[1].replace(/\*\*/g, ''), { bold: true, size: 24 }), { before: 200, after: 80, keepNext: true }));
    else if (b) out.push(para(run('•\t') + run(b[1].replace(/\*\*/g, '')), { indent: 720, hanging: 360, after: 60 }));
    else if (n) out.push(para(run(`${n[1]}\t`) + run(n[2].replace(/\*\*/g, '')), { indent: 720, hanging: 360, after: 80 }));
    else out.push(para(run(line.replace(/\*\*/g, '')), { align: 'both' }));
  }
  return out.join('');
}

/**
 * `title`: document heading; `subtitle`: e.g. the tender name and reference;
 * `text`: the write-up. Returns a Buffer holding the .docx file.
 */
function textToDocx({ title, subtitle = '', company = '', text }) {
  const body = [
    company ? para(run(company, { bold: true, size: 20 }), { align: 'right', after: 240 }) : '',
    para(run(String(title || 'Document').toUpperCase(), { bold: true, size: 32 }), { align: 'center', after: subtitle ? 60 : 240 }),
    subtitle ? para(run(subtitle, { size: 20 }), { align: 'center', after: 240 }) : '',
    bodyXml(text),
  ].join('');
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1304" w:bottom="1304" w:left="1304" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return writeZip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: document },
  ]);
}

module.exports = { textToDocx, bodyXml };
