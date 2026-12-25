/**
 * Makes the key pair for the nightly backups, on the owner's own computer: npm run backup:keys.
 * The private half goes into a file that only this user can read; it is never shown or sent.
 */
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateX25519Identity, identityToRecipient } from 'age-encryption';

/** Writes the private key to `file` (never over an existing one) and returns the public key. */
export async function makeKeys(file: string, now = new Date()): Promise<string> {
  const identity = await generateX25519Identity();
  const recipient = await identityToRecipient(identity);
  // the format of age-keygen, so the `age` program reads it too
  const text = `# created: ${now.toISOString()}\n# public key: ${recipient}\n${identity}\n`;
  writeFileSync(file, text, { mode: 0o600, flag: 'wx' });
  return recipient;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = resolve(process.argv[2] ?? join(homedir(), 'study-sprout-backup-key.txt'));
  try {
    const publicKey = await makeKeys(file);
    console.log(`
1. The PRIVATE key is in ${file}
   Put a copy in your password manager now. Without it no backup can ever be opened.
   Never send it to anyone and never add it to the repository or to GitHub.

2. The PUBLIC key is the next line. Add it on GitHub as the variable BACKUP_PUBLIC_KEY:

${publicKey}
`);
  } catch (error) {
    if ((error as { code?: string }).code !== 'EEXIST') throw error;
    console.error(`${file} exists already. It may open your backups, so it was left alone. To make a new pair, name another file: npm run backup:keys -- <file>`);
    process.exitCode = 1;
  }
}
