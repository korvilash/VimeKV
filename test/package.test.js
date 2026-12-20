const test = require('node:test');
const assert = require('node:assert/strict');
const Zip = require('adm-zip');
const { PNG } = require('pngjs');
const { files, archive } = require('../scripts/package-wgt');

test('WGT reproducible, íntegro y listo para la firma de Apps2Samsung', () => {
  const data = archive();
  assert.ok(data.equals(archive()));
  const zip = new Zip(data);
  assert.deepEqual(zip.getEntries().map(e => e.entryName).sort(), [...files].sort());
  assert.equal(zip.test(), true);
  assert.equal(PNG.sync.read(zip.readFile('icon.png')).width, 117);
  assert.ok(zip.readAsText('config.xml').includes('<icon src="icon.png"/>'));
  assert.ok(data.length < 65536);
});
