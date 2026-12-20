'use strict';
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const Zip = require('adm-zip');

const filename = 'ffmpeg-8.1.1-essentials_build';
const zip = 'build/ffmpeg.zip';
const expected = '6f58ce889f59c311410f7d2b18895b33c03456463486f3b1ebc93d97a0f54541';
fs.mkdirSync('build/tools', { recursive: true });
if (!fs.existsSync(zip)) {
  execFileSync('curl', ['-fLsS', '--retry', '3', '-o', zip,
    'https://github.com/GyanD/codexffmpeg/releases/download/8.1.1/' + filename + '.zip'], { stdio: 'inherit' });
}
const bytes = fs.readFileSync(zip);
if (createHash('sha256').update(bytes).digest('hex') !== expected) {
  fs.unlinkSync(zip);
  throw new Error('El archivo de FFmpeg no coincide con su SHA-256.');
}
const archive = new Zip(bytes);
for (const name of ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'LICENSE', 'README.txt']) {
  const data = archive.readFile(filename + '/' + name);
  if (!data?.length) throw new Error('Falta ' + name);
  fs.writeFileSync('build/tools/' + name.split('/').pop(), data);
}
