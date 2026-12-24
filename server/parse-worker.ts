/** Reads one file in its own thread, where a hostile file can be stopped without hurting the server. */
import { parentPort, workerData } from 'node:worker_threads';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FileError, parseFile } from '../core/parse.ts';
import { pdfPages } from '../core/pdf.ts';

const { name, bytes } = workerData as { name: string; bytes: Uint8Array };
try {
  parentPort!.postMessage({ pages: await parseFile(name, bytes, (data) => pdfPages(getDocument, data)) });
} catch (error) {
  parentPort!.postMessage({ error: error instanceof FileError ? error.message : 'damaged' });
}
