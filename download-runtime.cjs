const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const run = promisify(execFile);
const filename = 'electron-v44.4.5-win32-x64.zip';
const bytes = 158184819;
const count = 8;
const chunkSize = Math.ceil(bytes / count);
const folder = path.join(__dirname, '.electron-cache');
fs.mkdirSync(folder, { recursive: true });
(async () => {
  await Promise.all(Array.from({ length: count }, async (_, i) => {
    const start = i * chunkSize, end = Math.min(bytes - 1, start + chunkSize - 1);
    const part = path.join(folder, 'part-' + i);
    if (!fs.existsSync(part) || fs.statSync(part).size !== end - start + 1) {
      await run('curl.exe', ['-fsSL', '--connect-timeout', '15', '--max-time', '600', '--retry', '2', '--range', start + '-' + end, '-o', part, 'https://github.com/electron/electron/releases/download/v44.4.5/' + filename + '?part=' + i], { maxBuffer: 1024 * 1024, windowsHide: true });
    }
    if (fs.statSync(part).size !== end - start + 1) throw new Error('Unexpected length for part ' + i);
    console.log('Downloaded part ' + (i + 1) + '/' + count);
  }));
  const target = path.join(__dirname, filename);
  const handle = fs.openSync(target, 'w');
  try { for (let i = 0; i < count; i++) fs.writeFileSync(handle, fs.readFileSync(path.join(folder, 'part-' + i))); }
  finally { fs.closeSync(handle); }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  const expected = require('./node_modules/electron/checksums.json')[filename];
  if (actual !== expected) throw new Error('Electron SHA-256 mismatch: ' + actual);
  console.log('Verified official SHA-256: ' + actual);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
