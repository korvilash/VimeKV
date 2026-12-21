const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { start } = require('../server/http');
const account = {username:'maria', password:'solo-prueba'};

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

function login(url, args=account) {
  return fetch(url + '/login', { method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({name:'TV',...args}) });
}

test('Usuarios únicos, contraseñas protegidas y cierre de sesión', async t => {
  const { url, root, control } = await setup(t);
  const state = await control('createUser',account);
  assert.ok(!JSON.stringify(state).includes(account.password));
  await assert.rejects(control('createUser',{...account,username:'MARIA'}),/existe/);
  const db = new DatabaseSync(join(root,'library.sqlite'));
  assert.equal(db.prepare('SELECT length(hash) n FROM users').get().n,64);
  db.close();
  const { token } = await (await login(url)).json();
  const headers = { Authorization:'Bearer ' + token };
  assert.equal((await fetch(url+'/logout',{method:'POST',headers})).status,200);
  assert.equal((await fetch(url+'/device',{headers})).status,401);
  assert.equal((await fetch(url+'/pair',{method:'POST'})).status,401);
});

test('Bloqueo, validación y aislamiento de la API local', async t => {
  const { control, url, local } = await setup(t);
  const preflight = await fetch(url + '/library', { method: 'OPTIONS', headers: { Origin: 'null' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await fetch(local + '/library', { headers: { Origin: 'null' } })).status, 403);
  assert.equal((await login(local)).status,404);
  assert.equal((await login(url)).status,401);
  for (let i=0;i<9;i++) assert.equal((await login(url,{})).status,400);
  assert.equal((await login(url)).status,429);
  for (const route of ['/library', '/video/a', '/stream/a', '/poster/a', '/device']) {
    assert.equal((await fetch(url + route)).status, 401);
  }
  await control('disable');
  await assert.rejects(fetch(url + '/health'));
  assert.equal((await fetch(local + '/health')).status, 200);
});

test('Reconexión, persistencia, paginación y revocación en plena descarga', async t => {
  const { root, control, restart, url } = await setup(t);
  await control('createUser',account);
  const { token,id,serverId } = await (await login(url)).json();
  assert.match(token, /^[a-f0-9]{64}$/);
  const db = new DatabaseSync(join(root, 'library.sqlite'));
  assert.notEqual(db.prepare('SELECT digest FROM sessions_v2').get().digest, token);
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

test('Solo el primer usuario hereda los avances. Los demás tienen su propio historial', async t => {
  const { root, url, control } = await setup(t);
  const db = new DatabaseSync(join(root,'library.sqlite'));
  db.exec("INSERT INTO videos VALUES ('v','Viaje','',60,1); INSERT INTO progress VALUES ('v',12,1)");
  db.close();
  await control('createUser',account);
  const other = {username:'pepe',password:'otra-prueba'};
  await control('createUser',other);
  const a = await (await login(url)).json(), b = await (await login(url,other)).json();
  const api = async (user,path,body) => (await fetch(url+path,{method:body?'POST':'GET',
    headers:{ Authorization:'Bearer '+user.token,'Content-Type':'application/json' },
    body:JSON.stringify(body)}));
  assert.equal((await (await api(a,'/video/v')).json()).position,12);
  assert.equal((await (await api(b,'/library')).json())[0].position,0);
  assert.deepEqual(await (await api(b,'/library?category=continue')).json(),[]);
  const info = await (await api(b,'/play/v',{})).json();
  assert.equal(info.position,0);
  await api(b,'/progress/v',{ticket:info.ticket,seq:1,state:'paused',position:35});
  assert.equal((await (await api(a,'/library?category=continue')).json())[0].position,12);
  assert.equal((await (await api(b,'/video/v')).json()).position,35);
  const {id} = (await control('status')).users.find(u=>u.username==='pepe');
  await control('toggleUser',{id});
  assert.equal((await api(b,'/library')).status,401);
  assert.equal((await fetch(url+'/media/'+info.ticket+'/video.mp4')).status,401);
  assert.equal((await login(url,other)).status,401);
  assert.equal((await api(a,'/library')).status,200);
  await control('toggleUser',{id});
  const c = await (await login(url,other)).json();
  assert.equal((await (await api(c,'/video/v')).json()).position,35);
  await control('resetUser',{id,password:'ya-es-distinta'});
  assert.equal((await api(c,'/library')).status,401);
  assert.equal((await login(url,other)).status,401);
  assert.equal((await login(url,{...other,password:'ya-es-distinta'})).status,201);
});
