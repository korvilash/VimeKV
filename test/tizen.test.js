const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { JSDOM } = require('jsdom');
const { start } = require('../server/http');
const wgt = process.env.TEST_WGT && new (require('adm-zip'))(process.env.TEST_WGT);
const read = name => wgt ? wgt.readAsText(name) : fs.readFileSync(join(__dirname, '../tizen', name), 'utf8');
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
  w.eval(read('player.js'));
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
  await service.control('createUser', { username:'maria', password:'solo-prueba' });
  return { url, service, add };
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

test('Acceso por mando, filtros, paginación, detalle, sincronización y revocación', async t => {
  const { url, service, add } = await setup(t);
  const { press, $, until, w, timers } = tv(t);
  const number = str => str.split('').forEach(c => press(c === '.' ? 190 : c.charCodeAt(0)));
  number('127.0.0.1');
  press(40,40,40,40,13);
  number(new URL(url).port);
  press(40,13);
  await until(() => $('h1')?.textContent === 'Usuario');
  $('.entry').value = 'maria';
  press(40,13);
  $('.entry').value = 'solo-prueba';
  press(40,13);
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
  await next.until(() => next.$('.entry'));
  assert.equal(next.w.localStorage.getItem(storage), null);
});

test('No reutiliza el token si cambia el servidor', async t => {
  const { url } = await setup(t);
  const client = tv(t, JSON.stringify({ base: url, serverId: 'otro', token: 'abc' }));
  await client.until(() => client.$('.entry'));
  assert.match(client.$('#message').textContent, /cambiado/);
  assert.equal(client.w.localStorage.getItem(storage), null);
});

test('Una caída temporal conserva el vínculo y el reintento restaura el catálogo', async t => {
  const { url, service } = await setup(t);
  const credentials = await (await fetch(url + '/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username:'maria',password:'solo-prueba', name: 'TV pruebas' })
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

test('AVPlay con servidor real, control remoto, audio, pausa, salida y reanudación', async t => {
  const { url, service } = await setup(t);
  const credentials = await (await fetch(url + '/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username:'maria',password:'solo-prueba', name: 'Salón' })
  })).json();
  const client = tv(t, JSON.stringify({ ...credentials, base: url }));
  const { w, $, press, until } = client;
  let time = 0, track, listener, closed = 0, playing, mediaUrl;
  w.webapis = { avplay: {
    open(uri) { mediaUrl = uri; time = 0; },
    setDisplayRect() {}, setListener(l) { listener = l; }, prepareAsync(ready) { ready(); },
    play() { playing = true; }, pause() { playing = false; }, stop() { playing = false; },
    close() { closed++; }, getDuration() { return 1200000; }, getCurrentTime() { return time; },
    seekTo(ms, done) { time = ms; done(); },
    getTotalTrackInfo() { return [{ type: 'AUDIO', index: 1 }, { type: 'AUDIO', index: 4 }]; },
    setSelectTrack(type, i) { track = [type, i]; }
  } };
  await until(() => $('.card'));
  press(40, 13, 415);
  await until(() => $('object'));
  assert.ok(playing);
  assert.ok(!mediaUrl.includes(credentials.token));
  press(417,39,412);
  assert.equal(time, 10000);
  press(38);
  assert.deepEqual(track, ['AUDIO', 4]);
  press(19);
  assert.equal(playing, false);
  await until(() => service.library.playback.sessions()[0]?.state === 'paused');
  press(10252, 413);
  await until(() => !service.library.playback.sessions().length);
  assert.equal(closed, 1);
  assert.equal($('object'), null);
  assert.match($('.copy button').textContent, /Continuar/);
  press(13);
  await until(() => $('object'));
  assert.equal(time, 10000);
  listener.onstreamcompleted();
  await until(() => !service.library.playback.sessions().length);
  assert.equal(service.library.playback.position('10', (await service.control('status')).users[0].id), 0);
  assert.equal(closed, 2);
  press(10009);
  assert.ok($('.card'));
});

test('Alternativa HTML5, subtítulos WebVTT y liberación de recursos al volver', t => {
  const { w, $ } = tv(t);
  const events = [];
  let reason;
  w.webapis = { avplay: { open() { throw new Error('incompatible'); }, close() {} } };
  const proto = w.HTMLMediaElement.prototype;
  proto.load = function () {};
  proto.play = function () { return Promise.resolve(); };
  proto.pause = function () {};
  const player = w.createPlayer($('#stage'), { duration: 90, title: 'Corto' },
    { position: 12, ticket: 'ticket', subtitles: [{
      name: 'ES', text: 'WEBVTT\n\n00:00:11.000 --> 00:00:13.000\n<b>Hola</b>\n\n'
    }] }, 'http://127.0.0.1', data => events.push(data), value => { reason = value; }, false);
  const film = $('video');
  assert.ok(film);
  film.onloadedmetadata();
  assert.equal(film.currentTime, 12);
  player.key(40);
  assert.equal($('.caption').textContent, 'Hola');
  player.key(40);
  assert.equal($('.caption').textContent, '');
  player.key(39);
  assert.equal(film.currentTime, 22);
  player.key(10009);
  assert.equal(reason, 'stopped');
  assert.equal(events.at(-1).position, 22);
  assert.equal(film.hasAttribute('src'), false);
  assert.equal($('video'), null);
});

for (const url of ['https://salon.duckdns.org', 'https://videos.ejemplo.com', 'http://videos.ejemplo.com:8096'])
test('Entrada en TV, contraseña y reconexión a ' + url, async t => {
  const { w, $, press } = tv(t);
  const requests = [];
  w.XMLHttpRequest = class {
    open(method, path) { this.path = path; }
    setRequestHeader() {}
    getResponseHeader() { return '0'; }
    abort() {}
    send(body) {
      requests.push(this.path);
      this.status = 200;
      if (this.path === url + '/health') {
        this.response = JSON.stringify({ name: 'SimpleStream', serverId: 's', apiVersion: 1, passwordRequired: true });
      } else if (this.path === url + '/login') {
        this.status = 201;
        assert.equal(JSON.parse(body).password, 'solo-prueba');
        this.response = JSON.stringify({ token: 'test', serverId: 's' });
      } else this.response = '[]';
      this.onload();
    }
  };
  press(37,13);
  $('.entry').value = 'http://otro.local';
  press(40,13);
  assert.equal(requests.length, 0);
  $('.entry').value = url;
  press(13);
  $('.entry').value = 'maria';
  press(40,13);
  assert.equal($('.entry').type, 'password');
  $('.entry').value = 'solo-prueba';
  press(40,13);
  const saved = w.localStorage.getItem(storage);
  assert.equal(JSON.parse(saved).base, url);
  assert.equal(saved.includes('solo-prueba'), false);
  assert.ok($('nav'));
  w.eval(read('tv.js'));
  assert.equal(requests.filter(path => path.endsWith('/health')).length, 2);
  assert.equal(requests.filter(path => path.endsWith('/login')).length, 1);
});

test('La intro se puede saltar con OK y se omite si se reduce el movimiento', t => {
  const { w, $, press } = tv(t);
  w.eval(read('intro.js'));
  w.streamIntro();
  assert.ok($('#ss-opening'));
  press(13);
  assert.equal($('#ss-opening'),null);
  assert.equal($('.value').textContent,'IP del PC');
  w.matchMedia = () => ({ matches:true });
  w.streamIntro();
  assert.equal($('#ss-opening'),null);
});
