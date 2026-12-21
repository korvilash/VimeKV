'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const Zip = require('adm-zip');
const esbuild = require('esbuild');

const files = ['config.xml','icon.png','index.html','tv.css','intro.css','intro.js','player.js','tv.js'];
function entries() {
  return files.map(name => {
    let data = fs.readFileSync(path.join(__dirname, '../tizen', name));
    if (/\.(css|js)$/.test(name)) {
      data = Buffer.from(esbuild.transformSync(data.toString(), {
        loader: name.endsWith('.js') ? 'js' : 'css', minify: true,
        charset: 'utf8', target: name.endsWith('.js') ? 'es5' : 'chrome63', legalComments: 'none'
      }).code);
    }
    return { name, data };
  });
}

// Apps2Samsung aplica las dos firmas al instalar con el DUID de destino.
function archive() {
  const zip = new Zip();
  for (const { name, data } of entries()) {
    zip.addFile(name, data, '', 0o644);
    zip.getEntry(name).header.time = new Date(2026, 0, 1, 0, 0, 0);
  }
  return zip.toBuffer();
}

function sign(profile) {
  const cli = process.env.TIZEN_CLI || 'tizen';
  if (!/^[\w .-]+$/.test(profile)) throw new Error('Perfil no válido.');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simplestream-'));
  try {
    for (const file of entries()) fs.writeFileSync(path.join(work, file.name), file.data);
    const args = ['package', '-t', 'wgt', '-s', profile, '--', work];
    if (process.platform === 'win32') {
      if (/[%"\r\n]/.test(cli + work)) throw new Error('Ruta de Tizen Studio no válida.');
      execFileSync('cmd.exe', ['/d','/s','/c', '""' + cli + '" package -t wgt -s "' + profile + '" -- "' + work + '""'],
        { stdio: 'inherit', windowsVerbatimArguments: true });
    } else execFileSync(cli, args, { stdio: 'inherit' });
    const output = fs.readdirSync(work).find(file => file.endsWith('.wgt'));
    if (!output) throw new Error('Tizen Studio no generó el paquete.');
    const data = fs.readFileSync(path.join(work, output));
    const zip = new Zip(data);
    for (const name of [...files, 'author-signature.xml', 'signature1.xml']) {
      if (!zip.readFile(name)?.length) throw new Error('Falta ' + name);
    }
    return data;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (require.main === module) {
  const profile = process.env.TIZEN_SECURITY_PROFILE;
  const output = profile ? 'dist/SimpleStream-signed.wgt' : 'dist/SimpleStream.wgt';
  fs.mkdirSync('dist', { recursive: true });
  const data = profile ? sign(profile) : archive();
  fs.writeFileSync(output, data);
  console.log(output, data.length, profile ? 'firmado con Tizen Studio' : 'para firma al instalar con Apps2Samsung');
}
module.exports = { archive, files };
