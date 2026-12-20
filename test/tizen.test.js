const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { JSDOM } = require('jsdom');
const { start } = require('../server/http');
const read = name => fs.readFileSync(join(__dirname, '../tizen', name), 'utf8');
const storage = 'simplestream.v1';

function tv(t, saved) {
  const w = new JSDOM(read('index.html'), { url: 'http://tv.local/', runScripts: 'outside-only' }).window;
  const keys = [], timers = {};
  const timeout = w.setTimeout.bind(w);
  // Acelera solo los ciclos de sondeo y reintento de la interfaz.
  w.setTimeout = (fn, delay) => {
    timers[delay] = fn;
    return timeout(fn, delay);
  };
  w.tizen = { tvinputdevice: { registerKey: key => keys.push(key) } };
  w.URL.createObjectURL = () => 'blob:poster';
  w.URL.revokeObjectURL = () => {};
  if (saved) w.localStorage.setItem(storage, saved);
  t.after(() => w.close());
  w.eval(read('tv.js'));
  const $ = selector => w.document.querySelector(selector);
  const press = (...codes) => codes.forEach(keyCode =>
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { keyCode, cancelable: true })));
  async function until(fn) {
    for (let i = 0; i < 250; i++) {
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Pantalla inesperada: ' + w.document.body.textContent.trim());
  }
  return { w, keys, timers, $, press, until };
}

async function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'tv-'));
  const service = await start({ root, port: 0, interfaces: () => ['127.0.0.1'] });
  const db = new DatabaseSync(join(root, 'library.sqlite'));
  const add = db.prepare('INSERT INTO videos VALUES (?,?,?,?,?)');
  for (let i = 1; i <= 10; i++) {
    add.run(String(i), 'Vídeo ' + i, '<b>Texto de prueba</b>', i * 120, i);
    fs.mkdirSync(join(root, String(i)));
    for (const width of [300,600]) fs.writeFileSync(join(root, String(i), width + '.jpg'), 'jpeg');
  }
  t.after(() => { db.close(); service.close(); fs.rmSync(root, { recursive: true }); });
  const { url } = await service.control('enable', '127.0.0.1');
  const { pin } = await service.control('issue');
  return { url, pin, service, add };
}

test('Configuración TV y teclado sin ratón', async t => {
  const xml = new JSDOM(read('config.xml'), { contentType: 'text/xml' }).window.document;
  assert.equal(xml.querySelector('content').getAttribute('src'), 'index.html');
  assert.equal(xml.documentElement.getAttribute('version'), require('../package.json').version);
  const { keys, press, $ } = tv(t);
  assert.ok(keys.includes('MediaRewind') && keys.includes('MediaPlayPause'));
  press(13, 39, 13, 40, 13);
  assert.equal($('.value').textContent, '125');
  press(40,40,40,40,13);
  assert.match($('#message').textContent, /IP/);
  press(38,39,13);
  assert.equal($('.value').textContent, 'IP del PC');
});

test('Vinculación por mando, filtros, paginación, detalle, sincronización y revocación', async t => {
  const { url, pin, service, add } = await setup(t);
  const { press, $, until, w, timers } = tv(t);
  const number = str => str.split('').forEach(c => press(c === '.' ? 190 : c.charCodeAt(0)));
  number('127.0.0.1');
  press(40,40,40,40,13);
  number(new URL(url).port);
  press(40,13);
  await until(() => $('h1')?.textContent === 'Código de la TV');
  number(pin.code);
  press(40,40,40,40,13);
  await until(() => $('.card img[src]'));
  assert.equal(w.document.querySelectorAll('.card').length, 8);
  const saved = w.localStorage.getItem(storage);
  assert.equal(JSON.parse(saved).base, url);
  press(39,40,13);
  assert.equal($('h1').textContent, 'Vídeo 5');
  assert.equal($('.description').textContent, '<b>Texto de prueba</b>');
  assert.equal($('.description b'), null);
  press(10009);
  assert.equal(w.document.activeElement.textContent.includes('Vídeo 5'), true);
  press(38,39,39,39);
  await until(() => $('.card strong')?.textContent === 'Vídeo 2');
  assert.equal(w.document.querySelectorAll('.card').length, 2);
  press(37);
  await until(() => $('.card strong')?.textContent === 'Vídeo 10');
  press(38,37,13);
  await until(() => $('.card strong')?.textContent === 'Vídeo 10' && w.document.querySelectorAll('.card').length === 1);
  press(38,39,13);
  await until(() => $('.card strong')?.textContent === 'Vídeo 9');
  add.run('11', 'Nuevo', '', 20, 11);
  timers[15000]();
  await until(() => $('.card strong')?.textContent === 'Nuevo');
  assert.equal(w.document.activeElement.querySelector('strong').textContent, 'Vídeo 9');
  const next = tv(t, saved);
  await next.until(() => next.$('.card'));
  const { devices } = await service.control('status');
  assert.equal(devices.length, 1);
  await service.control('revoke', devices[0].id);
  next.timers[15000]();
  await next.until(() => next.$('.value'));
  assert.equal(next.w.localStorage.getItem(storage), null);
});

test('No reutiliza el token si cambia el servidor', async t => {
  const { url } = await setup(t);
  const client = tv(t, JSON.stringify({ base: url, serverId: 'otro', token: 'abc' }));
  await client.until(() => client.$('.value'));
  assert.match(client.$('#message').textContent, /cambiado/);
  assert.equal(client.w.localStorage.getItem(storage), null);
});

test('Una caída temporal conserva el vínculo y el reintento restaura el catálogo', async t => {
  const { url, pin, service } = await setup(t);
  const credentials = await (await fetch(url + '/pair', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: pin.code, name: 'TV pruebas' })
  })).json();
  const saved = JSON.stringify({ ...credentials, base: url });
  const client = tv(t, saved);
  await client.until(() => client.$('.card'));
  await service.control('disable');
  client.timers[15000]();
  await client.until(() => client.$('h1')?.textContent === 'No hay conexión');
  assert.equal(client.w.localStorage.getItem(storage), saved);
  const { url: restored } = await service.control('enable', '127.0.0.1');
  // Con puertos efímeros de prueba cambia la URL. Simular la restauración de la misma IP.
  const realOpen = client.w.XMLHttpRequest.prototype.open;
  client.w.XMLHttpRequest.prototype.open = function (method, path, async) {
    return realOpen.call(this, method, path.replace(url, restored), async);
  };
  client.timers[2000]();
  await client.until(() => client.$('.card'));
  assert.equal(client.w.localStorage.getItem(storage), saved);
});
