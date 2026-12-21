const express = require('express');
const { openLibrary } = require('./library');

function routes(library, address, lan, pair = library.pairing) {
  const remote = pair !== library.pairing;
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (!remote && req.hostname !== address && (lan || req.hostname !== 'localhost')) return res.sendStatus(403);
    if (!lan && req.get('Origin') && req.get('Origin') !== 'http://' + req.get('Host')) return res.sendStatus(403);
    res.set('Cross-Origin-Resource-Policy', lan ? 'cross-origin' : 'same-origin');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    next();
  });
  if (lan && !remote) {
    app.use((req, res, next) => {
      res.set('X-Frame-Options', 'DENY');
      res.set('Referrer-Policy', 'no-referrer');
      next();
    });
    app.use(express.static(require('node:path').join(__dirname, '../web'), { cacheControl: false, redirect: false }));
  }
  if (lan) for (const file of ['intro.js','intro.css']) {
    app.get('/' + file, (req,res) => res.sendFile(file, { root: require('node:path').join(__dirname, '../tizen') }));
  }
  if (lan) pair.install(app, router => library.playback.media(router, library.root, remote));
  else app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/library', (req, res) => {
    const { limit, offset = '0', category = 'all' } = req.query;
    if (!['all', 'short', 'long', 'continue'].includes(category)) return res.status(400).json({ error: 'Categoría inválida' });
    if (!lan && category === 'all' && limit === undefined && req.query.offset === undefined) return res.json(library.list());
    const size = limit ?? '24';
    const valid = value => typeof value === 'string' && /^\d{1,9}$/.test(value);
    if (!valid(size) || +size < 1 || +size > 100 || !valid(offset)) {
      return res.status(400).json({ error: 'Usa limit de 1 a 100 y offset desde 0.' });
    }
    if (category === 'continue') {
      res.set('X-Total-Count', String(library.playback.count(req.device?.owner)));
      return res.json(library.playback.list(+size, +offset, req.device?.owner));
    }
    res.set('X-Total-Count', String(library.count(category)));
    const items = library.page(+size, +offset, category, req.device?.owner);
    res.json(items);
  });
  app.param('id', (req, res, next, id) => {
    req.video = library.get(id);
    if (!req.video) return res.status(404).json({ error: 'Vídeo desconocido' });
    next();
  });
  if (lan) library.playback.install(app, remote);
  app.get('/video/:id', (req, res) => res.json(lan ?
    { ...req.video, position: library.playback.position(req.video.id,req.device.owner) } : req.video));
  app.get('/poster/:id', (req, res) => {
    const size = req.query.size ?? '300';
    if (!['300', '600'].includes(size)) return res.status(400).json({ error: 'Usa 300 o 600' });
    res.set('Cache-Control', remote ? 'private, no-store' : lan ? 'private, no-cache' : 'private, max-age=86400, immutable');
    res.sendFile(req.video.id + '/' + size + '.jpg', { root: library.root });
  });
  // Express transmite desde disco y gestiona HEAD, Range, If-Range y respuestas 416.
  app.get('/stream/:id', (req, res) => {
    res.sendFile(req.video.id + '/video.mp4', { root: library.root, acceptRanges: true });
  });
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Solicitud JSON inválida o demasiado grande.' });
    if (err.status === 416) res.set('Content-Range', err.headers['Content-Range']);
    res.status(err.status || 500).json({ error: err.status === 416 ? 'Rango inválido' : 'Recurso no disponible' });
  });

  return app;
}

function listen(app, port, address) {
  return new Promise((resolve, reject) => {
    const http = app.listen(port, address, err => err ? reject(err) : resolve(http));
  });
}

function stop(server) {
  server?.close();
  server?.closeAllConnections();
}

async function start({ root, port = 4789, interfaces = require('./pairing').addresses, launch, verify } = {}) {
  const library = openLibrary(root);
  const pair = library.pairing;
  const shared = require('./public').publication(library, { listen, routes, stop, launch, verify });
  const host = '127.0.0.1';
  let local, network, address, warning, changing = false;
  function state() {
    return {
      public: shared.state(), addresses: interfaces(), warning, sessions: library.playback.sessions(), devices: pair.devices(), users: library.users.list(),
      url: network ? 'http://' + address + ':' + network.address().port : null
    };
  }
  async function control(action, value) {
    if (action === 'status') return state();
    if (action === 'unpublish') { shared.close(); return state(); }
    if (changing) throw new Error('Espera a que termine el cambio de red.');
    changing = true;
    try {
      switch (action) {
        case 'publish': await shared.open(value); break;
        case 'publicRevoke': shared.action(action, value); break;
        case 'enable':
          if (network || !interfaces().includes(value)) throw new Error('Elige una dirección de red disponible.');
          network = await listen(routes(library, value, true), port, value);
          address = value;
          pair.remember(address);
          warning = null;
          break;
        case 'disable':
          for (const device of pair.devices()) library.playback.close(device.id);
          stop(network);
          network = null;
          pair.remember('');
          warning = null;
          break;
        case 'createUser': case 'resetUser': case 'toggleUser':
          await library.users.change(action, value);
          if (action !== 'createUser') {
            for (const device of pair.devices()) if (device.owner === value.id) pair.revoke(device.id);
            for (const device of shared.state().devices || []) if (device.owner === value.id) shared.action('publicRevoke',device.id);
          }
          break;
        case 'revoke': library.playback.close(value); pair.revoke(value); break;
        default: throw new Error('Acción desconocida.');
      }
      return state();
    } finally { changing = false; }
  }
  try {
    local = await listen(routes(library, host, false), port, host);
    if (pair.saved()) {
      try { await control('enable', pair.saved()); }
      catch { warning = 'No se pudo recuperar la red anterior. Selecciona la IP del PC.'; }
    }
    return { library, control, url: 'http://' + host + ':' + local.address().port, close() {
      shared.close();
      stop(network);
      stop(local);
      library.close();
    } };
  } catch (error) {
    stop(local);
    library.close();
    throw error;
  }
}
module.exports = { start };
