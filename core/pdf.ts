/** The part of PDF reading that is the same in Node.js and in the browser. */
import type { getDocument as GetDocument } from 'pdfjs-dist';
import { readPage } from './layout.ts';
import { FileError, LIMITS } from './parse.ts';

export async function pdfPages(getDocument: typeof GetDocument, bytes: Uint8Array): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > LIMITS.pages) throw new FileError('too_long');
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent({ disableNormalization: true });
      pages.push(readPage(items.filter((item) => 'str' in item)));
      page.cleanup();
    }
    return pages;
  } catch (error) {
    if (error instanceof FileError) throw error;
    throw new FileError((error as Error).name === 'PasswordException' ? 'password' : 'damaged');
  } finally {
    await task.destroy();
  }
}
