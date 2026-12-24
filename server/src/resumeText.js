import { httpError } from './http.js';

/** Extracts text from an uploaded resume, checking the file's real type rather than its name. */
export async function extractText(buffer) {
  let text = '';
  if (buffer.subarray(0, 5).toString() === '%PDF-') {
    const { extractText: pdfText } = await import('unpdf');
    const { text: pages } = await pdfText(new Uint8Array(buffer), { mergePages: false }).catch(() => {
      throw httpError(400, 'This PDF could not be opened. Try exporting it again, or paste the text.');
    });
    text = pages.join('\n');
  } else if (buffer.subarray(0, 2).toString() === 'PK') {
    const { default: mammoth } = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer }).catch(() => {
      throw httpError(400, 'This file is not a Word document. Upload a PDF or .docx file.');
    })).value;
  } else {
    throw httpError(400, 'Upload a PDF or .docx file.');
  }
  text = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 100) throw httpError(400, 'No readable text was found. If the PDF is a scan, paste the text instead.');
  return text;
}
