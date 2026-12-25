/** Encrypts a file for the owner's public key: BACKUP_PUBLIC_KEY=age1… node deploy/seal.ts <in> <out.age> */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Decrypter, Encrypter } from 'age-encryption';

export async function seal(plain: Uint8Array, publicKey: string): Promise<Uint8Array> {
  const key = publicKey.trim();
  if (/^AGE-SECRET-KEY-/i.test(key)) throw new Error('BACKUP_PUBLIC_KEY holds the PRIVATE key. Delete the variable, make a new pair (npm run backup:keys) and use the line that starts with age1.');
  if (!key.startsWith('age1')) throw new Error('BACKUP_PUBLIC_KEY must be the public key, one line that starts with age1.');
  const e = new Encrypter();
  e.addRecipient(key);
  return e.encrypt(new Uint8Array(gzipSync(plain)));
}

export async function unseal(sealed: Uint8Array, keyFile: string): Promise<Uint8Array> {
  const identity = keyFile.split('\n').map((l) => l.trim()).find((l) => l.startsWith('AGE-SECRET-KEY-'));
  if (identity === undefined) throw new Error('That key file has no private key in it (a line that starts with AGE-SECRET-KEY-).');
  const d = new Decrypter();
  d.addIdentity(identity);
  try {
    return new Uint8Array(gunzipSync(await d.decrypt(sealed)));
  } catch (error) {
    throw new Error('The backup could not be opened: another key made it, or the file is damaged.', { cause: error });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) throw new Error('usage: BACKUP_PUBLIC_KEY=age1… node deploy/seal.ts <in> <out.age>');
  writeFileSync(to, await seal(readFileSync(from), process.env.BACKUP_PUBLIC_KEY ?? ''));
}
