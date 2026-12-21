const { randomUUID, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const hash = (password, salt) => derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

// Las cuentas se administran exclusivamente mediante IPC del gestor local.
function users(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt BLOB NOT NULL,
    hash BLOB NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
  )`);
  let closed = false, pending = 0;
  const find = db.prepare('SELECT * FROM users WHERE username=?');
  const dummy = randomBytes(16);
  async function change(action, { username, password, id } = {}) {
    if (action === 'toggleUser') {
      db.prepare('UPDATE users SET enabled=1-enabled WHERE id=?').run(id);
      return;
    }
    if (typeof password !== 'string' || password.length < 10 || password.length > 128 || !password.trim())
      throw Error('Usa una contraseña de 10 a 128 caracteres.');
    const salt = randomBytes(16);
    const digest = await hash(password, salt);
    if (closed) throw Error('El servidor se está cerrando.');
    if (action === 'resetUser') {
      db.prepare('UPDATE users SET salt=?,hash=? WHERE id=?').run(salt, digest, id);
      return;
    }
    username = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,32}$/.test(username)) throw Error('Usuario de 2 a 32 letras sin tildes, números, punto, guion o guion bajo.');
    if (find.get(username)) throw Error('Ese usuario ya existe.');
    const uid = randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try {
      // La biblioteca anterior tenía un único historial, que hereda la primera cuenta.
      if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
        db.prepare('INSERT INTO user_progress SELECT ?,video,position,updated FROM progress').run(uid);
      }
      db.prepare('INSERT INTO users VALUES (?,?,?,?,1)').run(uid, username, salt, digest);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  async function verify(username, password) {
    if (closed || pending >= 3) return;
    pending++;
    try {
      const row = find.get(username);
      const candidate = await hash(password, row?.salt || dummy);
      if (closed || !timingSafeEqual(candidate, row?.hash || Buffer.alloc(64))) return null;
      // Una suspensión o cambio de clave puede coincidir con el cálculo asíncrono.
      const current = find.get(username);
      return current?.enabled && timingSafeEqual(current.hash, candidate) ? current.id : null;
    } finally { pending--; }
  }
  return { change, verify, close() { closed = true; },
    list: () => db.prepare('SELECT id,username,enabled FROM users ORDER BY username').all() };
}
module.exports = { users };
