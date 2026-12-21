const { randomBytes } = require('node:crypto');
const express = require('express');

function playback(db, now = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS progress (
    video TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
    position REAL NOT NULL, updated INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_progress (
    owner TEXT NOT NULL, video TEXT REFERENCES videos(id) ON DELETE CASCADE,
    position REAL NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(owner,video)
  );
  CREATE TABLE IF NOT EXISTS captions (
    video TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE, tracks TEXT NOT NULL
  )`);
  const active = new Map();
  const resume = db.prepare('SELECT position FROM user_progress WHERE owner=? AND video=?');
  const save = db.prepare('INSERT OR REPLACE INTO user_progress VALUES (?,?,?,?)');
  const list = db.prepare(`SELECT v.*, p.position FROM videos v JOIN user_progress p ON v.id=p.video
    WHERE p.owner=? AND p.position>0 ORDER BY p.updated DESC, v.id LIMIT ? OFFSET ?`);
  const count = db.prepare('SELECT count(*) AS total FROM user_progress WHERE owner=? AND position>0');
  const tracks = db.prepare('SELECT tracks FROM captions WHERE video=?');
  const position = (id, owner) => resume.get(owner,id)?.position || 0;

  // Una autorización temporal por dispositivo. No concede acceso al resto del catálogo.
  function close(id) {
    const s = active.get(id);
    if (!s) return;
    active.delete(id);
    clearTimeout(s.timer);
    for (const response of s.streams) response.destroy();
  }
  function renew(s) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => close(s.device.id), 45000);
    s.timer.unref();
  }
  function media(app, root, remote) {
    app.get('/media/:ticket/video.mp4', (req, res) => {
      const s = Array.from(active.values()).find(item => item.remote === remote && item.ticket === req.params.ticket);
      if (!s) return res.sendStatus(401);
      s.streams.add(res);
      res.once('close', () => s.streams.delete(res));
      res.sendFile(s.video.id + '/video.mp4', { root, acceptRanges: true });
    });
  }
  function install(app, remote) {
    const json = express.json({ limit: '1kb', inflate: false });
    app.post('/play/:id', (req, res) => {
      const device = req.device, video = req.video;
      close(device.id);
      const ticket = randomBytes(32).toString('hex');
      const s = { device, video, ticket, remote, streams: new Set(), seq: 0, state: 'loading', position: position(video.id,device.owner) };
      active.set(device.id, s);
      renew(s);
      res.json({ ticket, position: s.position, subtitles: JSON.parse(tracks.get(video.id)?.tracks || '[]') });
    });
    app.post('/progress/:id', json, (req, res) => {
      const s = active.get(req.device.id);
      const { ticket, seq, state, position: seconds } = req.body || {};
      if (!s || s.ticket !== ticket || s.video.id !== req.video.id) return res.sendStatus(409);
      if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isFinite(seconds) || seconds < 0 ||
          !['playing', 'paused', 'stopped', 'ended'].includes(state)) return res.sendStatus(400);
      // Ignorar eventos retrasados de una misma reproducción.
      if (seq <= s.seq) return res.sendStatus(204);
      s.seq = seq;
      s.state = state;
      const previous = s.position;
      s.position = state === 'ended' || seconds >= s.video.duration ? 0 : seconds;
      // Mantener una TV en pausa no debe sobrescribir el avance de otra TV.
      if (s.position !== previous || state === 'ended') save.run(s.device.owner, s.video.id, s.position, now());
      if (state === 'stopped' || state === 'ended') close(req.device.id);
      else renew(s);
      res.sendStatus(204);
    });
  }
  return {
    install, media, position, close, clear: () => { for (const id of active.keys()) close(id); },
    sessions: () => Array.from(active.values(), s => ({
      id: s.device.id, name: s.device.name, title: s.video.title, state: s.state, position: s.position
    })),
    list: (limit, offset, owner='') => list.all(owner,limit,offset), count: (owner='') => count.get(owner).total
  };
}
module.exports = { playback };
