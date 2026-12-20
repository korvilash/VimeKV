const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { start } = require('../server/http');
const { pairing } = require('../server/pairing');

// Segundo puerto de loopback para probar el servidor LAN sin exponer el equipo de pruebas.
const address = '127.0.0.1';
async function setup(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'stream-tv-'));
  const opts = { root, port: 0, interfaces: () => [address] };
  let service = await start(opts);
  t.after(async () => {
    service.close();
    await fs.rm(root, { force: true, recursive: true });
  });
  const control = (...args) => service.control(...args);
  assert.equal((await control('status')).url, null);
  await assert.rejects(control('enable', '0.0.0.0'));
  const { url } = await control('enable', address);
  return { root, url, control, local: service.url, async restart() {
    service.close();
    service = await start(opts);
    return (await control('status')).url;
  } };
}

function pair(url, code) {
  return fetch(url + '/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, name: 'TV salón' }) });
}

test('El código caduca y no se guarda en SQLite', () => {
  const db = new DatabaseSync(':memory:');
  let now = 0;
  const p = pairing(db, () => now);
  const pin = p.issue();
  assert.match(pin.code, /^\d{6}$/);
  assert.equal(pin.expiresAt, 120000);
  assert.equal(pairing(db).current(), undefined);
  now = 120000;
  assert.ok(!p.current());
  db.close();
});

test('Bloqueo, cancelación, validación y aislamiento de la API local', async t => {
  const { control, url, local } = await setup(t);
  const preflight = await fetch(url + '/library', { method: 'OPTIONS', headers: { Origin: 'null' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await fetch(local + '/library', { headers: { Origin: 'null' } })).status, 403);
  assert.equal((await pair(local, '123456')).status, 404);
  assert.equal((await pair(url, 123456)).status, 400);
  const { pin } = await control('issue');
  const wrong = pin.code === '000000' ? '000001' : '000000';
  for (let i = 1; i <= 5; i++) assert.equal((await pair(url, wrong)).status, i === 5 ? 429 : 401);
  assert.equal((await pair(url, pin.code)).status, 410);
  const next = await control('issue');
  await control('cancel');
  assert.equal((await pair(url, next.pin.code)).status, 410);
  for (const route of ['/library', '/video/a', '/stream/a', '/poster/a', '/device']) {
    assert.equal((await fetch(url + route)).status, 401);
  }
  await control('disable');
  await assert.rejects(fetch(url + '/health'));
  assert.equal((await fetch(local + '/health')).status, 200);
});

test('Un solo ganador, reconexión, persistencia, paginación y revocación en plena descarga', async t => {
  const { root, control, restart, url } = await setup(t);
  const { pin } = await control('issue');
  const results = await Promise.all([pair(url, pin.code), pair(url, pin.code)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 410]);
  const { token, id, serverId } = await results.find(r => r.status === 201).json();
  assert.match(token, /^[a-f0-9]{64}$/);
  const db = new DatabaseSync(join(root, 'library.sqlite'));
  assert.notEqual(db.prepare('SELECT digest FROM devices').get().digest, token);
  db.exec("INSERT INTO videos VALUES ('a','Uno','',30,1),('b','Dos','',60,2)");
  db.close();
  await fs.mkdir(join(root, 'a'));
  const file = await fs.open(join(root, 'a', 'video.mp4'), 'w');
  await file.truncate(64 * 1024 * 1024);
  await file.close();
  const base = await restart();
  const headers = { Authorization: 'Bearer ' + token };
  const get = path => fetch(base + path, { headers });
  assert.equal((await (await get('/device')).json()).serverId, serverId);
  assert.equal((await fetch(base + '/device?token=' + token)).status, 401);
  assert.equal((await get('/library?limit=101')).status, 400);
  const page = await get('/library?limit=1&offset=1');
  assert.equal(page.headers.get('x-total-count'), '2');
  assert.deepEqual((await page.json()).map(v => v.id), ['a']);
  const range = await fetch(base + '/stream/a', { headers: { ...headers, Range: 'bytes=0-63' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 64);
  const reader = (await get('/stream/a')).body.getReader();
  await reader.read();
  await control('revoke', id);
  await assert.rejects(async () => { while (!(await reader.read()).done) {} });
  assert.equal((await get('/device')).status, 401);
  assert.deepEqual((await control('status')).devices, []);
  await control('disable');
  assert.equal(await restart(), null);
});
