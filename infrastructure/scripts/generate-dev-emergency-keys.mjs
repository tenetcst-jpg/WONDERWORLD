import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('.local/emergency');
mkdirSync(directory, { recursive: true });
const privatePath = resolve(directory, 'private.pem');
const publicPath = resolve(directory, 'public.pem');
const tokenPath = resolve(directory, 'operator-token');
if (!existsSync(privatePath)) {
  const keys = generateKeyPairSync('ed25519');
  writeFileSync(privatePath, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(publicPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
  chmodSync(privatePath, 0o600);
}
if (!existsSync(tokenPath)) {
  writeFileSync(tokenPath, randomBytes(32).toString('hex'));
  chmodSync(tokenPath, 0o600);
}
process.stdout.write('Local emergency keys ready.\n');
