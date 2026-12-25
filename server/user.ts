/** npm run user -- add <name> [--editor | --admin] | delete <name> | list */
import { createInterface } from 'node:readline/promises';
import { config } from './config.ts';
import { hashPassword } from './password.ts';
import { SqliteStore } from './sqlite.ts';

const [action, name = '', flag] = process.argv.slice(2);
const store = new SqliteStore(config.database);
if (action === 'list') for (const user of store.users()) console.log(`${user.name} (${user.role}${user.active ? '' : ', inactive'})`);
else if (action === 'delete' && name) console.log(store.deleteUser(name) ? 'Deleted.' : 'No such user.');
else if (action === 'add' && name.trim() && name.length <= 60) {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const password = await lines.question('Password (at least 10 characters): ');
  lines.close();
  if (password.length < 10) { console.error('That password is too short.'); process.exitCode = 1; } else {
    store.saveUser(name.trim(), await hashPassword(password), flag === '--admin' ? 'admin' : flag === '--editor' ? 'editor' : 'reader');
    console.log(`Saved ${name.trim()}.`);
  }
} else { console.error('Usage: npm run user -- add <name> [--editor | --admin] | delete <name> | list'); process.exitCode = 1; }
store.close();
