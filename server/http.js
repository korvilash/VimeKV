const express = require('express');
const { openLibrary } = require('./library');

async function start({ root, port = 4789 } = {}) {
  const library = openLibrary(root);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (!['127.0.0.1', 'localhost'].includes(req.hostname)) return res.sendStatus(403);
    res.set('Cross-Origin-Resource-Policy', 'same-origin');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/library', (req, res) => res.json(library.list()));
  app.param('id', (req, res, next, id) => {
    req.video = library.get(id);
    if (!req.video) return res.status(404).json({ error: 'Vídeo desconocido' });
    next();
  });
  app.get('/video/:id', (req, res) => res.json(req.video));
  app.get('/poster/:id', (req, res) => {
    const size = req.query.size ?? '300';
    if (!['300', '600'].includes(size)) return res.status(400).json({ error: 'Usa 300 o 600' });
    res.set('Cache-Control', 'private, max-age=86400, immutable');
    res.sendFile(req.video.id + '/' + size + '.jpg', { root: library.root });
  });
  // Express transmite desde disco y gestiona HEAD, Range, If-Range y respuestas 416.
  app.get('/stream/:id', (req, res) => {
    res.sendFile(req.video.id + '/video.mp4', { root: library.root, acceptRanges: true });
  });
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.status === 416) res.set('Content-Range', err.headers['Content-Range']);
    res.status(err.status || 500).json({ error: err.status === 416 ? 'Rango inválido' : 'Recurso no disponible' });
  });

  try {
    const server = await new Promise((resolve, reject) => {
      const http = app.listen(port, '127.0.0.1', err => err ? reject(err) : resolve(http));
    });
    const url = 'http://127.0.0.1:' + server.address().port;
    return { library, url, close() {
      server.close();
      server.closeAllConnections();
      library.close();
    } };
  } catch (error) {
    library.close();
    throw error;
  }
}
module.exports = { start };
