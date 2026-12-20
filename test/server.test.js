const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { start } = require('../server/http');

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'simple stream-'));
  const file = join(root, 'Verano 🎬.mp4');
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:duration=1',
    '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libx264', '-c:a', 'aac', file]);
  let server = await start({ root, port: 0 });
  t.after(() => server.close());
  return { file, root, ...server, restart: async () => {
    server.close();
    server = await start({ root, port: 0 });
    return server;
  } };
}

test('Catálogo persistente, portada automática y copia independiente', async t => {
  const f = await fixture(t);
  const item = await f.library.add({ file: f.file, description: 'Prueba' });
  assert.equal(item.title, 'Verano 🎬');
  await fs.unlink(f.file);
  const { url } = await f.restart();
  assert.deepEqual(await (await fetch(url + '/health')).json(), { ok: true });
  assert.deepEqual(await (await fetch(url + '/library')).json(), [{ ...item }]);
  assert.deepEqual(await (await fetch(url + '/video/' + item.id)).json(), { ...item });
  assert.equal((await fetch(url + '/stream/' + item.id)).status, 200);
  for (const width of [300, 600]) {
    const res = await fetch(url + '/poster/' + item.id + '?size=' + width);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    const data = Buffer.from(await res.arrayBuffer());
    const measured = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width',
      '-of', 'csv=p=0', '-i', 'pipe:0'], { input: data });
    assert.equal(Number(measured), width);
  }
  assert.equal((await fetch(url + '/poster/' + item.id + '?size=12')).status, 400);
  assert.equal((await fetch(url + '/stream/no-existe')).status, 404);
});

test('HEAD, rangos inicial, abierto, sufijo y fuera de límites', async t => {
  const f = await fixture(t);
  const item = await f.library.add({ file: f.file });
  const url = f.url + '/stream/' + item.id;
  const bytes = await fs.readFile(f.file);
  const size = bytes.length;
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(head.headers.get('content-length')), size);
  for (const [range, from, to] of [['0-31', 0, 31], ['50-', 50, size-1], ['-20', size-20, size-1]]) {
    const res = await fetch(url, { headers: { Range: 'bytes=' + range } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), `bytes ${from}-${to}/${size}`);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes.subarray(from, to+1));
  }
  const invalid = await fetch(url, { headers: { Range: 'bytes=' + size + '-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + size);
});

test('Conversión desde MKV, portada propia y limpieza al fallar', async t => {
  const f = await fixture(t);
  const file = join(f.root, 'otro.mkv');
  execFileSync('ffmpeg', ['-v', 'error', '-i', f.file, '-c:v', 'mpeg4', '-c:a', 'pcm_s16le', file]);
  await assert.rejects(f.library.add({ file }), /conversión/);
  const poster = join(f.root, 'foto.jpg');
  const before = await fs.readdir(f.root);
  await assert.rejects(f.library.add({ file: f.file, poster }));
  assert.deepEqual(await fs.readdir(f.root), before);
  assert.deepEqual(f.library.list(), []);
  execFileSync('ffmpeg', ['-v', 'error', '-i', f.file, '-frames:v', '1', poster]);
  const video = await f.library.add({ file, poster, convert: true });
  const codecs = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name',
    '-of', 'csv=p=0', join(f.root, video.id, 'video.mp4')]).toString().trim().split(/\s+/);
  assert.deepEqual(codecs, ['h264', 'aac']);
});
