const { createHash, randomBytes, randomInt, randomUUID } = require('node:crypto');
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

function pairing(db, now = Date.now, password = '') {
  // La clave opcional vive solo en memoria durante esta publicación.
  const key = randomBytes(32);
  const mac = text => require('node:crypto').createHmac('sha256', key).update(text).digest();
  const expected = password ? mac(password) : null;
  password = '';
  db.exec(`CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const settings = key => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
  const save = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, value);
  if (!settings('serverId')) save('serverId', randomUUID());
  const serverId = settings('serverId');
  let active;
  const transfers = new Map();

  function current() {
    if (active && now() >= active.expiresAt) active = null;
    return active && { code: active.code, expiresAt: active.expiresAt };
  }
  function issue() {
    active = { code: String(randomInt(1000000)).padStart(6, '0'), expiresAt: now() + 120000, attempts: 5 };
    return current();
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
    app.get('/health', (req, res) => res.json({ ok: true, serverId, apiVersion: 1, name: 'SimpleStream', passwordRequired: Boolean(expected) }));
    app.post('/pair', require('express').json({ limit: '1kb', inflate: false }), (req, res) => {
      const { code, name } = req.body || {};
      if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
          typeof name !== 'string' || !name.trim() || name.length > 64 || /[\x00-\x1f]/.test(name)) {
        return res.status(400).json({ error: 'Indica seis cifras y un nombre de dispositivo.' });
      }
      if (!current()) return res.status(410).json({ error: 'Genera un código nuevo en el PC.' });
      const supplied = typeof req.body.password === 'string' ? req.body.password : '';
      if (active.code !== code || (expected && !require('node:crypto').timingSafeEqual(expected, mac(supplied)))) {
        if (--active.attempts === 0) {
          active = null;
          return res.status(429).json({ error: 'Código bloqueado. Genera otro en el PC.' });
        }
        return res.status(401).json({ error: expected ? 'Código o contraseña incorrectos.' : 'Código incorrecto.' });
      }
      // Operación síncrona sin await entre comprobar y consumir el código.
      active = null;
      const token = randomBytes(32).toString('hex');
      const id = randomUUID();
      db.prepare('INSERT INTO devices VALUES (?, ?, ?, ?)').run(id, name.trim(), digest(token), now());
      res.status(201).json({ token, id, serverId });
    });
    app.use((req, res, next) => {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
      const device = token && db.prepare('SELECT id,name,created FROM devices WHERE digest=?').get(digest(token));
      if (!device) return res.status(401).json({ error: 'Vincula la TV desde SimpleStream.' });
      // Solo interrumpir transferencias activas. Una conexión HTTP persistente
      // se puede reutilizar después para otro dispositivo o una ruta pública.
      transfers.set(res, device.id);
      res.once('close', () => transfers.delete(res));
      req.device = device;
      next();
    });
    app.get('/device', (req, res) => res.json({ ...req.device, serverId }));
  }
  return {
    serverId, install, current, issue, cancel() { active = null; },
    devices: () => db.prepare('SELECT id,name,created FROM devices ORDER BY created DESC').all(),
    revoke(id) {
      db.prepare('DELETE FROM devices WHERE id=?').run(id);
      for (const [response, owner] of transfers) if (owner === id) response.destroy();
    },
    saved: () => settings('lan'), remember: address => save('lan', address)
  };
}
module.exports = { pairing, addresses };
