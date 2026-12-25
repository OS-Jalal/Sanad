/** npm run backup -- <file> | npm run restore -- <file> */
import { resolve } from 'node:path';
import { backup, restore } from './backup.ts';
import { config } from './config.ts';

const [action, file] = process.argv.slice(2);
try {
  if (action === 'backup' && file) {
    backup(config.database, resolve(file));
    console.log(`Saved to ${resolve(file)}. It holds every document and password hash: keep it private.`);
  } else if (action === 'restore' && file) {
    const kept = restore(resolve(file), config.database);
    console.log(`Restored.${kept ? ` The database it replaced is now ${kept}.` : ''}`);
  } else throw new Error('Usage: npm run backup -- <file> | npm run restore -- <file>');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
