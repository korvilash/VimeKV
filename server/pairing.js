const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { networkInterfaces } = require('node:os');
const { isIPv4 } = require('node:net');

function addresses() {
  try {
    return Object.values(networkInterfaces()).flat()
      .filter(n => !n.internal && isIPv4(n.address) &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))
      .map(n => n.address);
  } catch {
    // Algunos entornos restringidos no permiten enumerar interfaces.
    return [];
  }
}

const digest = value => createHash('sha256').update(value).digest('hex');

function pairing(db, users, playback, now = Date.now) {
  // Los tokens anónimos de versiones anteriores no conceden acceso a las cuentas.
  db.exec(`CREATE TABLE IF NOT EXISTS sessions_v2 (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
    created INTEGER NOT NULL, owner TEXT NOT NULL, username TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const settings = key => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
  const save = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, value);
  if (!settings('serverId')) save('serverId', randomUUID());
  const serverId = settings('serverId');
  let closed = false;
  const transfers = new Map(), attempts = new Map();
  const life = 30 * 86400000;
  function revoke(id, except) {
    db.prepare('DELETE FROM sessions_v2 WHERE id=?').run(id);
    playback.close(id);
    for (const [response, owner] of transfers) if (owner === id && response !== except) response.destroy();
  }
  function clean() {
    for (const row of db.prepare('SELECT id FROM sessions_v2 WHERE created<=?').all(now()-life)) revoke(row.id);
  }

  function install(app, mountMedia) {
    // Tizen puede enviar Origin null. La API LAN no usa cookies ni credenciales implícitas.
    app.use((req, res, next) => {
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Range, If-Range, If-None-Match');
      res.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
      res.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, ETag, X-Total-Count');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      next();
    });
    mountMedia(app);
    app.get('/health', (req, res) => res.json({ ok: true, serverId, apiVersion: 1, name: 'SimpleStream', auth: 'users', passwordRequired: true }));
    app.post('/login', require('express').json({ limit: '2kb', inflate: false }), async (req, res) => {
      const ip = res.locals.clientIP || req.socket.remoteAddress;
      const time = now();
      for (const [key, record] of attempts) if (record.until <= time) attempts.delete(key);
      const rate = attempts.get(ip) || { count: 0, until: time + 60000 };
      attempts.set(ip, rate);
      if (++rate.count > 10) return res.set('Retry-After','60').status(429).json({ error: 'Espera un minuto para volver a entrar.' });
      const { username, password, name } = req.body || {};
      if (typeof username !== 'string' || username.length > 32 || typeof password !== 'string' || password.length > 128 ||
          typeof name !== 'string' || !name.trim() || name.length > 64 || /[\x00-\x1f]/.test(name))
        return res.status(400).json({ error: 'Indica usuario, contraseña y dispositivo.' });
      const user = username.trim().toLowerCase();
      const owner = await users.verify(user, password);
      if (closed || res.destroyed) return;
      if (owner === undefined) return res.status(503).json({ error: 'Servidor ocupado. Vuelve a intentarlo.' });
      if (!owner) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      const token = randomBytes(32).toString('hex'), id = randomUUID();
      clean();
      db.prepare('INSERT INTO sessions_v2 VALUES (?,?,?,?,?,?)').run(id, user + ' · ' + name.trim(), digest(token), now(), owner, user);
      res.status(201).json({ token, id, serverId, username: user });
    });
    app.use((req, res, next) => {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
      const device = token && db.prepare('SELECT id,name,created,owner,username FROM sessions_v2 WHERE digest=?').get(digest(token));
      if (device && device.created <= now()-life) revoke(device.id);
      if (!device || device.created <= now()-life) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' });
      // Solo interrumpir transferencias activas. Una conexión HTTP persistente
      // se puede reutilizar después para otro dispositivo o una ruta pública.
      transfers.set(res, device.id);
      res.once('close', () => transfers.delete(res));
      req.device = device;
      next();
    });
    app.post('/logout', (req,res) => {
      revoke(req.device.id, res);
      res.json({ ok: true });
    });
    app.get('/device', (req, res) => res.json({ ...req.device, serverId }));
  }
  return {
    serverId, install, revoke, close() { closed = true; },
    devices() { clean(); return db.prepare('SELECT id,name,created,owner FROM sessions_v2 ORDER BY created DESC').all(); },
    saved: () => settings('lan'), remember: address => save('lan', address)
  };
}
module.exports = { pairing, addresses };
