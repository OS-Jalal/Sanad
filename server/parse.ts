import { Worker } from 'node:worker_threads';
import { FileError } from '../core/parse.ts';

let busy = 0;
export async function parseInWorker(name: string, bytes: Uint8Array, seconds = 60): Promise<string[]> {
  if (busy >= 2) throw new FileError('busy');
  busy++;
  const worker = new Worker(new URL('./parse-worker.ts', import.meta.url), { workerData: { name, bytes }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<string[]>((resolve, reject) => {
      timer = setTimeout(() => reject(new FileError('too_long')), seconds * 1000);
      worker.once('message', (m: { pages?: string[]; error?: string }) => (m.pages ? resolve(m.pages) : reject(new FileError(m.error))));
      worker.once('error', () => reject(new FileError('damaged')));
      worker.once('exit', () => reject(new FileError('damaged')));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    busy--;
  }
}
