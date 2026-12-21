const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('node:child_process');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');
const { start } = require('../server/http');
const { check } = require('../server/public');

const host = 'prueba-simple.trycloudflare.com';
const domain = 'prueba-simple.duckdns.org';

async function fixture(t, verify = async () => true) {
  const root = fs.mkdtempSync(join(tmpdir(), 'public-test-'));
  let proc;
  function launch(binary, args, opts) {
    assert.equal(opts.shell, false);
    proc = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      binary, args, pid: 42, kill() { this.exitCode = 0; this.emit('exit', 0); }
    });
    return proc;
  }
  const service = await start({ root, port: 0, interfaces: () => ['127.0.0.1'], launch, verify });
  t.after(() => { service.close(); fs.rmSync(root, { force: true, recursive: true }); });
  const control = service.control;
  await control('createUser',{username:'maria',password:'solo-prueba'});
  const wait = async phase => {
    for (let i = 0; i < 200; i++) {
      const current = (await control('status')).public;
      if (current.phase === phase) return current;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('No se alcanzó ' + phase);
  };
  async function publish() {
    await control('publish', {});
    assert.equal(proc.binary, 'cloudflared');
    proc.stderr.write('https://prueba-simple.trycloudflare.com.ejemplo.org\n');
    assert.equal((await control('status')).public.phase, 'starting');
    proc.stderr.write('INF | https://prueba-');
    proc.stderr.write('simple.trycloudflare.com |\n');
    return wait('online');
  }
  function call(path, body, token, headers = {}, stream = false) {
    const url = proc.args.at(-1);
    return new Promise((resolve, reject) => {
      const req = http.request(url + path, { method: body ? 'POST' : 'GET', headers: {
        Host: host, 'X-Forwarded-Proto': 'https', 'CF-Connecting-IP': '192.0.2.1',
        'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...headers
      } }, res => {
        if (stream) { resolve(res); return; }
        let text = '';
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end(body && JSON.stringify(body));
    });
  }
  return { service, root, control, publish, wait, call, proc: () => proc };
}

test('QR, cliente web, contraseña, cuentas, credenciales separadas y corte inmediato', async t => {
  const { root, service, control, publish, call, proc } = await fixture(t);
  const lan = await control('enable', '127.0.0.1');
  const db = new DatabaseSync(join(root, 'library.sqlite'));
  db.exec("INSERT INTO videos VALUES ('v','Viaje','',60,1)");
  db.close();
  fs.mkdirSync(join(root, 'v'));
  const fd = fs.openSync(join(root, 'v', 'video.mp4'), 'w');
  fs.ftruncateSync(fd, 64 * 1024 * 1024);
  fs.closeSync(fd);
  const password = 'solo-prueba';
  const state = await publish();
  const { data, width, height } = PNG.sync.read(Buffer.from(state.qr.split(',')[1], 'base64'));
  assert.equal(jsQR(new Uint8ClampedArray(data), width, height).data, 'https://' + host);
  assert.equal(JSON.stringify(state).includes(password), false);
  assert.match((await call('/')).text, /Iniciar sesión/);
  assert.equal((await call('/health')).json().passwordRequired, true);
  assert.equal((await call('/health', null, '', { Host: 'localhost' })).status, 403);
  assert.equal((await call('/health', null, '', { 'X-Forwarded-Proto': 'http' })).status, 403);
  assert.equal((await call('/library')).status, 401);
  const body = { name: 'Invitado', username: 'maria' };
  assert.equal((await call('/login', { ...body, password:'incorrecta' })).status, 401);
  const guest = (await call('/login', { ...body, password })).json();
  assert.ok(guest.token);
  assert.equal((await call('/pair', { code:'000000' })).status, 401);
  assert.equal((await call('/library', null, guest.token)).json()[0].title, 'Viaje');
  assert.equal((await fetch(lan.url + '/library', { headers: { Authorization: 'Bearer ' + guest.token } })).status, 401);
  const local = await (await fetch(lan.url + '/login', { method: 'POST', headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ username:'maria',password:'solo-prueba', name: 'TV' }) })).json();
  assert.equal((await call('/library', null, local.token)).status, 401);
  const localInfo = await (await fetch(lan.url + '/play/v', { method: 'POST', headers: { Authorization: 'Bearer ' + local.token } })).json();
  assert.equal((await call('/media/' + localInfo.ticket + '/video.mp4', null, null, { Range: 'bytes=0-9' })).status, 401);
  const info = (await call('/play/v', {}, guest.token)).json();
  const stream = '/media/' + info.ticket + '/video.mp4';
  assert.equal((await call(stream, null, null, { Range: 'bytes=0-63' })).status, 206);
  const response = await call(stream, null, null, {}, true);
  const aborted = new Promise(resolve => response.once('aborted', resolve));
  response.on('error', () => {});
  response.resume();
  await control('unpublish');
  await aborted;
  assert.equal(proc().exitCode, 0);
  assert.equal((await control('status')).sessions.length, 1);
  assert.equal((await fetch(service.url + '/health')).status, 200);
  assert.equal((await fetch(lan.url + '/device', { headers: { Authorization: 'Bearer ' + local.token } })).status, 200);
  await assert.rejects(call('/health'));
  await publish();
  assert.equal((await call('/device', null, guest.token)).status, 401);
});

test('Límites de peticiones, revocación y cierre tras caída del proveedor', async t => {
  const { control, publish, call, proc } = await fixture(t);
  await publish();
  const guest = (await call('/login', { name: 'TV', username:'maria',password:'solo-prueba' })).json();
  await control('publicRevoke', guest.id);
  assert.equal((await call('/library', null, guest.token)).status, 401);
  for (let i = 0; i < 9; i++) await call('/login', {});
  const blocked = await call('/login', {});
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
  assert.equal((await call('/health', null, null, { 'CF-Connecting-IP': '192.0.2.2' })).status, 200);
  proc().emit('exit', 1);
  assert.equal((await control('status')).public.phase, 'off');
  await assert.rejects(call('/health'));
});

test('Cancelar mientras se verifica HTTPS, validar el dominio y gestionar binario ausente', async t => {
  let complete;
  const { control, proc } = await fixture(t, () => new Promise(resolve => { complete = resolve; }));
  await assert.rejects(control('publish', { provider: 'duck', domain: domain + '/foo' }));
  await assert.rejects(control('publish', {provider:'unknown'}));
  await control('publish', { provider: 'duck', domain });
  assert.equal(proc().binary, 'caddy');
  const config = proc().stdin.read().toString();
  assert.match(config, /admin off/);
  assert.match(config, /reverse_proxy 127\.0\.0\.1:\d+/);
  assert.match(config, /letsencrypt/);
  await control('unpublish');
  complete(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await control('status')).public.phase, 'off');
  await control('publish');
  proc().emit('error', new Error('ENOENT'));
  assert.match((await control('status')).public.warning, /cloudflared/);
});

test('El verificador HTTPS comprueba confianza, dominio e identidad del servidor', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'simple-tls-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  try { execFileSync('openssl', ['version']); } catch { return t.skip('OpenSSL no disponible'); }
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout','key','-out','cert',
    '-subj','/CN=' + domain,'-addext','subjectAltName=DNS:' + domain], { cwd: dir, stdio: 'ignore' });
  const ca = fs.readFileSync(join(dir, 'cert'));
  const proxy = https.createServer({ cert: ca, key: fs.readFileSync(join(dir,'key')) }, (req,res) => res.end('{"serverId":"real"}'));
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(() => proxy.close());
  const run = { direct: true, host: domain, pair: { serverId: 'real' } };
  const port = proxy.address().port;
  assert.equal(await check(run, { port }), false);
  assert.equal(await check(run, { port, ca }), true);
  assert.equal(await check({ ...run, host: 'otro.duckdns.org' }, { port, ca }), false);
  assert.equal(await check({ ...run, pair: { serverId: 'otro' } }, { port, ca }), false);
});

test('El panel publica el QR, un navegador se vincula y el botón apaga el acceso', async t => {
  const { JSDOM } = require('jsdom');
  const { control, proc, wait, call } = await fixture(t);
  const read = file => fs.readFileSync(join(__dirname, '..', file), 'utf8');
  const desk = new JSDOM(read('desktop/index.html'), { runScripts: 'outside-only' }).window;
  t.after(() => desk.close());
  desk.stream = { network: control };
  let refresh;
  desk.setInterval = fn => { refresh = fn; };
  desk.eval(read('desktop/network.js'));
  const $ = id => desk.document.getElementById(id);
  await new Promise(resolve => setImmediate(resolve));
  $('username').value = 'pablo';
  $('pass').value = 'clave-personal';
  await $('accountForm').onsubmit({preventDefault(){}});
  await $('publish').onclick();
  assert.equal($('pass').value, '');
  assert.equal($('unpublish').hidden, false);
  proc().stderr.write('https://' + host + '\n');
  const state = await wait('online');
  refresh();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal($('qr').src, state.qr);
  assert.equal($('link').textContent, state.url);
  const browser = new JSDOM((await call('/')).text, { url: state.url, runScripts: 'outside-only' }).window;
  t.after(() => browser.close());
  browser.fetch = async (path, opts) => {
    const response = await call(path, opts.body && JSON.parse(opts.body), opts.headers.Authorization?.slice(7));
    return new Response(response.text, { status: response.status, headers: response.headers });
  };
  browser.eval((await call('/client.js')).text);
  const find = selector => browser.document.querySelector(selector);
  for (let i = 0; i < 100 && find('form').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
  find('#username').value = 'pablo';
  find('#password').value = 'clave-personal';
  await find('form').onsubmit({ preventDefault() {} });
  assert.equal(find('#catalog').hidden, false);
  assert.equal((await control('status')).public.devices.length, 1);
  await $('unpublish').onclick();
  assert.equal($('published').hidden, true);
  assert.equal($('link').textContent, '');
  assert.equal($('qr').hasAttribute('src'), false);
  await assert.rejects(call('/health'));
});

test('Web LAN y HTTP directo con QR, puerto independiente y cierre selectivo', async t => {
  const { control, proc } = await fixture(t);
  const lan = await control('enable', '127.0.0.1');
  for (const route of ['/', '/style.css', '/client.js']) {
    assert.equal((await fetch(lan.url + route)).status, 200);
  }
  assert.equal((await fetch(lan.url + '/library')).status, 401);
  const probe = http.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const cfg = { provider: 'http', domain: '127.0.0.1', port, password: 'solo-prueba' };
  await assert.rejects(control('publish', cfg), /Confirma/);
  cfg.allowPlaintext = true;
  await assert.rejects(control('publish', { ...cfg, port: 4789 }), /4789/);
  await assert.rejects(control('publish', { ...cfg, domain: 'host.test/path' }));
  const { public: state } = await control('publish', cfg);
  assert.equal(proc(), undefined);
  assert.equal(state.url, 'http://127.0.0.1:' + port);
  const { data, width, height } = PNG.sync.read(Buffer.from(state.qr.split(',')[1], 'base64'));
  assert.equal(jsQR(new Uint8ClampedArray(data), width, height).data, state.url);
  assert.match(await (await fetch(state.url)).text(), /Iniciar sesión/);
  const headers = { 'Content-Type': 'application/json', 'X-Forwarded-For': 'ignored' };
  assert.equal((await fetch(state.url + '/library', { headers })).status, 401);
  const pair = await fetch(state.url + '/login', { method: 'POST', headers,
    body: JSON.stringify({ username: 'maria', password: cfg.password, name: 'Web' }) });
  assert.equal(pair.status, 201);
  headers.Authorization = 'Bearer ' + (await pair.json()).token;
  assert.equal((await fetch(state.url + '/library', { headers })).status, 200);
  assert.equal((await fetch(lan.url + '/library', { headers })).status, 401);
  await control('unpublish');
  await assert.rejects(fetch(state.url));
  assert.equal((await fetch(lan.url)).status, 200);
});

test('HTTPS directo con dominio propio en la configuración de Caddy', async t => {
  const { control, proc, wait } = await fixture(t);
  await control('publish', { provider: 'duck', domain: 'videos.example.org' });
  assert.match(proc().stdin.read().toString(), /videos\.example\.org \{/);
  assert.equal((await wait('online')).url, 'https://videos.example.org');
});

test('Cambiar la contraseña corta los accesos LAN e Internet a la vez', async t => {
  const { control, publish, call } = await fixture(t);
  const { url, users } = await control('enable','127.0.0.1');
  await publish();
  const body = { username:'maria', password:'solo-prueba', name:'TV' };
  const pub = (await call('/login',body)).json();
  const lan = await (await fetch(url+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
  assert.ok(pub.token && lan.token);
  const state = await control('resetUser',{id:users[0].id,password:'otra-contraseña'});
  assert.equal(state.public.devices.length + state.devices.length,0);
  assert.equal((await call('/library',null,pub.token)).status,401);
  assert.equal((await fetch(url+'/device',{headers:{Authorization:'Bearer '+lan.token}})).status,401);
  assert.equal((await call('/login',body)).status,401);
  assert.equal((await call('/login',{...body,password:'otra-contraseña'})).status,201);
});
