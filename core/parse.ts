/** Turns an uploaded file into pages of text. */
import { strFromU8, unzipSync } from 'fflate';

export class FileError extends Error {}
export type PdfReader = (bytes: Uint8Array) => Promise<string[]>;
export const LIMITS = { bytes: 25 * 1024 * 1024, pages: 600, characters: 3_000_000 };

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex, dec, name) => {
  if (name) return ENTITIES[name] ?? whole;
  const code = hex ? Number.parseInt(hex, 16) : Number(dec);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

function readDocx(bytes: Uint8Array): string[] {
  let xml: string;
  try {
    const files = unzipSync(bytes, {
      filter: (file) => {
        if (file.name !== 'word/document.xml') return false;
        if (file.originalSize > 60 * 1024 * 1024) throw new FileError('too_long'); // a small file can unpack to gigabytes
        return true;
      },
    });
    if (!files['word/document.xml']) throw new FileError('damaged');
    xml = strFromU8(files['word/document.xml']);
  } catch (error) {
    throw error instanceof FileError ? error : new FileError('damaged');
  }
  let text = '';
  for (const [tag, name, inner] of xml.matchAll(/<w:(t|tab|br|cr|p|lastRenderedPageBreak|delText|instrText)(?:\s[^>]*)?(?:\/>|>)([^<]*)|<\/w:p>/g)) {
    if (tag === '</w:p>' || name === 'cr') text += '\n';
    else if (name === 't') text += decode(inner ?? '');
    else if (name === 'tab') text += ' ';
    else if (name === 'br') text += /w:type="page"/.test(tag) ? '\f' : '\n';
    else if (name === 'lastRenderedPageBreak' && !text.endsWith('\f')) text += '\f';
  }
  return text.split('\f');
}

function readText(bytes: Uint8Array): string[] {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1256').decode(bytes); } // old Persian files
  if (text.includes('\0')) throw new FileError('type');
  return text.replace(/\r\n?/g, '\n').split('\f');
}

export async function parseFile(name: string, bytes: Uint8Array, readPdf: PdfReader): Promise<string[]> {
  if (bytes.length > LIMITS.bytes) throw new FileError('too_big');
  const starts = (signature: string) => strFromU8(bytes.subarray(0, 1024), true).includes(signature);
  const type = name.toLowerCase().split('.').pop();
  let pages: string[];
  if (type === 'pdf' && starts('%PDF-')) pages = await readPdf(bytes);
  else if (type === 'docx' && starts('PK')) pages = readDocx(bytes);
  else if (type === 'txt' || type === 'md') pages = readText(bytes);
  else throw new FileError('type');
  // lone halves of surrogate pairs and control characters break storage and display
  pages = pages.map((p) => p.toWellFormed().replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ''));
  if (pages.length > LIMITS.pages || pages.reduce((sum, p) => sum + p.length, 0) > LIMITS.characters) throw new FileError('too_long');
  if (!pages.some((p) => /\p{L}{2}/u.test(p))) throw new FileError('no_text'); // a scan holds pictures of words
  return pages;
}
