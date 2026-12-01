import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root = path.resolve(import.meta.dirname, '../original');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
for (const {file, sha256} of manifest.files) {
  if (createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') !== sha256) {
    throw new Error('Original artifact changed: ' + file);
  }
}
console.log(`${manifest.files.length} original artifacts verified (SHA-256).`);
