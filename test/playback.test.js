const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { start } = require('../server/http');

test('MP4 real, dos audios, subtítulos internos y externos, sesión y progreso entre dispositivos', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'tv-media-'));
  const opts = { root, port: 0, interfaces: () => ['127.0.0.1'] };
  let s = await start(opts);
  t.after(async () => { s.close(); await fs.rm(root, { recursive: true, force: true }); });
  const file = join(root, 'test.mkv'), sub = join(root, 'Castellano.srt');
  await fs.writeFile(sub, '1\n00:00:00,100 --> 00:00:01,000\n¡Prueba!\n\n');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:duration=2',
    '-f', 'lavfi', '-i', 'sine=duration=2', '-i', sub, '-map', '0:v', '-map', '1:a',
    '-map', '1:a', '-map', '2:s', '-c:v', 'mpeg4', '-c:a', 'aac', '-c:s', 'srt', file]);
  const video = await s.library.add({ file, convert: true, subtitles: [sub] });
  const codecs = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name',
    '-of', 'csv=p=0', join(root, video.id, 'video.mp4')]).toString().trim().split(/\s+/);
  assert.deepEqual(codecs, ['h264','aac','aac']);
  let { url } = await s.control('enable', '127.0.0.1');
  async function post(path, body, token) {
    return fetch(url + path, { method: 'POST', headers: {
      'Content-Type': 'application/json', Authorization: 'Bearer ' + token
    }, body: JSON.stringify(body) });
  }
  const account = { username:'maria', password:'solo-prueba' };
  await s.control('createUser', account);
  async function pair(name) {
    return (await post('/login', { name, ...account })).json();
  }
  const a = await pair('Salón'), b = await pair('Cuarto');
  const play = '/play/' + video.id, progress = '/progress/' + video.id;
  assert.equal((await post(play, {})).status, 401);
  const info = await (await post(play, {}, a.token)).json();
  assert.equal(info.subtitles.length, 2);
  assert.equal(info.subtitles[1].name, 'Castellano');
  for (const track of info.subtitles) assert.match(track.text, /WEBVTT[\s\S]*¡Prueba!/);
  const stream = url + '/media/' + info.ticket + '/video.mp4';
  // Decodificar vídeo y ambas pistas de audio por HTTP sin un token de dispositivo.
  await require('node:util').promisify(require('node:child_process').execFile)('ffmpeg',
    ['-v', 'error', '-xerror', '-i', stream, '-map', '0:v', '-map', '0:a', '-f', 'null', '-'],
    { timeout: 10000 });
  const range = await fetch(stream, { headers: { Range: 'bytes=0-63' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 64);
  assert.equal((await fetch(stream.replace(info.ticket, a.token))).status, 401);
  const data = { ticket: info.ticket, seq: 2, state: 'paused', position: 1.25 };
  assert.equal((await post(progress, data, b.token)).status, 409);
  assert.equal((await post(progress, { ...data, position: -1 }, a.token)).status, 400);
  assert.equal((await post(progress, data, a.token)).status, 204);
  await post(progress, { ...data, seq: 1, position: 0 }, a.token);
  const sessions = (await s.control('status')).sessions;
  assert.deepEqual(sessions, [{ id: a.id, name: 'maria · Salón', title: 'test', state: 'paused', position: 1.25 }]);
  await post(progress, { ...data, seq: 3, state: 'stopped' }, a.token);
  assert.equal((await fetch(stream)).status, 401);
  assert.deepEqual((await s.control('status')).sessions, []);
  s.close();
  s = await start(opts);
  url = (await s.control('status')).url;
  const list = async () => (await fetch(url + '/library?category=continue', {
    headers: { Authorization: 'Bearer ' + b.token }
  })).json();
  assert.equal((await list())[0].position, 1.25);
  const next = await (await post(play, {}, b.token)).json();
  assert.equal(next.position, 1.25);
  const paused = await (await post(play, {}, a.token)).json();
  await post(progress, { ...data, ticket: paused.ticket }, a.token);
  await post(progress, { ...data, ticket: next.ticket, state: 'ended' }, b.token);
  await post(progress, { ...data, seq: 3, ticket: paused.ticket }, a.token);
  assert.deepEqual(await list(), []);
  const again = await (await post(play, {}, a.token)).json();
  await s.control('revoke', a.id);
  assert.equal((await fetch(url + '/media/' + again.ticket + '/video.mp4')).status, 401);
});

test('El gestor distingue dispositivos y deja de mostrar sesiones terminadas', async t => {
  const { JSDOM } = require('jsdom');
  const read = name => fs.readFile(join(__dirname, '../desktop', name), 'utf8');
  const w = new JSDOM(await read('index.html'), { runScripts: 'outside-only' }).window;
  t.after(() => w.close());
  let refresh;
  w.setInterval = fn => { refresh = fn; };
  const sessions = [{ name: 'Salón', id: '123456789', title: '<i>Verano</i>', state: 'playing', position: 127 },
    { name: 'Cuarto', id: '987654321', title: 'Viaje', state: 'paused', position: 2 }];
  w.stream = { network: async () => ({ sessions, addresses: [], devices: [], url: 'http://192.168.1.1:4789' }) };
  w.eval(await read('network.js'));
  await new Promise(resolve => setImmediate(resolve));
  const panel = w.document.querySelector('#sessions');
  assert.match(panel.textContent, /Salón · 123456 · Viendo · <i>Verano<\/i> · 2 min/);
  assert.match(panel.textContent, /Cuarto · 987654 · En pausa/);
  assert.equal(panel.querySelector('i'), null);
  sessions.length = 0;
  refresh();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(panel.textContent, '');
});
