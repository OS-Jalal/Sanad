/** Reads scanned PDFs with tesseract and pdftoppm, when both are installed. */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FileError, LIMITS } from '../core/parse.ts';

const run = promisify(execFile);
const PAGES = 100;
const MINUTES = 10;

export async function findOcr(): Promise<((bytes: Uint8Array) => Promise<string[]>) | undefined> {
  try {
    await run('pdftoppm', ['-v']);
    const { stdout, stderr } = await run('tesseract', ['--list-langs']);
    return /^fas$/m.test(stdout + stderr) ? read : undefined;
  } catch { return undefined; }
}

let busy = false;
async function read(bytes: Uint8Array): Promise<string[]> {
  if (busy) throw new FileError('busy'); // it takes all of a processor for minutes
  busy = true;
  const folder = await mkdtemp(join(tmpdir(), 'sanad-ocr-'));
  try {
    const signal = AbortSignal.timeout(MINUTES * 60_000);
    const source = join(folder, 'in.pdf');
    await writeFile(source, bytes);
    // one page past the limit, to know when there are too many; the size cap stops a huge page from filling memory
    await run('pdftoppm', ['-png', '-scale-to', '3500', '-l', String(PAGES + 1), source, join(folder, 'page')], { signal });
    const images = (await readdir(folder)).filter((f) => f.endsWith('.png')).sort();
    if (images.length > PAGES) throw new FileError('too_long');
    const pages: string[] = [];
    for (const image of images) {
      const { stdout } = await run('tesseract', [join(folder, image), 'stdout', '-l', 'fas+eng'], { signal, maxBuffer: 8 * 1024 * 1024 });
      pages.push(stdout.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{2,}/g, '\n').trim().toWellFormed());
    }
    if (pages.reduce((sum, p) => sum + p.length, 0) > LIMITS.characters) throw new FileError('too_long');
    if (!pages.some((p) => /\p{L}{2}/u.test(p))) throw new FileError('no_text');
    return pages;
  } catch (error) {
    if (error instanceof FileError) throw error;
    throw new FileError((error as Error).name === 'AbortError' ? 'too_long' : 'damaged');
  } finally {
    await rm(folder, { recursive: true, force: true });
    busy = false;
  }
}
