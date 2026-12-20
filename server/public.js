const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('node:child_process');
const { isIP } = require('node:net');
const https = require('node:https');
const path = require('node:path');
const QRCode = require('qrcode');
const { pairing } = require('./pairing');

function hostname(value) {
  return typeof value === 'string' && value.length <= 253 && /\.[a-z]{2,63}$/.test(value) &&
    value.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}
const quick = /https:\/\/([a-z0-9][a-z0-9-]{0,62}\.trycloudflare\.com)(?=\s|\||$)/i;

// HTTP directo ignora las cabeceras de proxy. HTTPS solo escucha en loopback detrás del proveedor.
function guard(run) {
  const limits = new Map();
  let end = 0, total = 0;
  return (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    res.set('X-Content-Type-Options', 'nosniff');
    if (!run.host || req.hostname !== run.host || (!run.http && req.get('x-forwarded-proto') !== 'https')) return res.sendStatus(403);
    if (!run.url && req.path !== '/health') return res.sendStatus(503);
    const ip = run.http ? req.socket.remoteAddress : req.get(run.direct ? 'x-forwarded-for' : 'cf-connecting-ip');
    if (!isIP(ip || '')) return res.sendStatus(403);
    const now = Date.now();
    if (now >= end) { end = now + 60000; limits.clear(); total = 0; }
    const bucket = limits.get(ip) || { all: 0, pair: 0 };
    if (++total > 2400 || ++bucket.all > 360 ||
        (req.method === 'POST' && /^\/pair\/?$/i.test(req.path) && ++bucket.pair > 10)) {
      res.set('Retry-After', String(Math.ceil((end - now) / 1000)));
      return res.status(429).json({ error: 'Demasiadas peticiones. Espera un minuto.' });
    }
    limits.set(ip, bucket);
    next();
  };
}

function check(run, testTLS = {}) {
  // Para DuckDNS se verifica el certificado local con SNI sin depender de NAT loopback.
  return new Promise(resolve => {
    const req = https.get({
      hostname: run.direct ? '127.0.0.1' : run.host, port: run.direct ? 8443 : 443,
      servername: run.host, path: '/health', headers: { Host: run.host }, agent: false,
      signal: AbortSignal.timeout(4500), ...testTLS
    }, res => {
      let body = '';
      res.on('data', chunk => { if (body.length < 4096) body += chunk; });
      res.on('error', () => resolve(false));
      res.on('end', () => {
        try { resolve(res.statusCode === 200 && JSON.parse(body).serverId === run.pair.serverId); }
        catch { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
  });
}

function publication(library, { listen, routes, stop, launch = spawn, verify = check }) {
  let current, warning;
  function state() {
    return current ? {
      phase: current.url ? 'online' : 'starting', url: current.url, qr: current.qr,
      pin: current.pair.current(), devices: current.pair.devices(), direct: current.direct
    } : { phase: 'off', warning };
  }
  function shutdown(run, reason) {
    if (!run || current !== run) return;
    current = null;
    warning = reason;
    clearTimeout(run.timeout);
    clearTimeout(run.retry);
    run.host = null;
    stop(run.server);
    for (const device of run.pair.devices()) library.playback.close(device.id);
    run.pair.cancel();
    run.db.close();
    if (run.child && run.child.pid && run.child.exitCode == null) {
      run.child.kill();
      const force = setTimeout(() => {
        if (run.child.exitCode == null && !run.child.signalCode) run.child.kill('SIGKILL');
      }, 2000);
      force.unref();
    }
  }
  async function ready(run) {
    if (current !== run || run.checking) return;
    run.checking = true;
    try {
      const ok = run.http || await verify(run);
      if (current !== run) return;
      if (!ok) {
        run.checking = false;
        run.retry = setTimeout(() => ready(run), 2000);
        return;
      }
      const url = run.http ? 'http://' + run.host + ':' + run.port : 'https://' + run.host;
      const qr = await QRCode.toDataURL(url, { width: 320, margin: 4 });
      if (current !== run) return;
      clearTimeout(run.timeout);
      run.qr = qr;
      run.url = url;
      run.pair.issue();
    } catch { shutdown(run, 'No se pudo verificar HTTPS. Revisa el proveedor y la conexión.'); }
  }
  async function open({ provider = 'quick', domain = '', password = '', port, allowPlaintext = false } = {}) {
    if (current) throw new Error('El acceso público ya está en marcha.');
    const direct = provider === 'duck';
    const http = provider === 'http';
    if (!['duck', 'quick', 'http'].includes(provider) ||
        (direct && !hostname(domain)) || (http && !hostname(domain) && isIP(domain) !== 4)) {
      throw new Error('Indica un dominio válido o, para HTTP, una IPv4, sin protocolo, puerto ni ruta.');
    }
    if (http && (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 4789)) {
      throw new Error('Usa un puerto entre 1024 y 65535 distinto de 4789.');
    }
    if (http && allowPlaintext !== true) throw new Error('Confirma que entiendes que HTTP no cifra la conexión.');
    if (typeof password !== 'string' || (password && (password.length < 8 || password.length > 128))) {
      throw new Error('Usa de 8 a 128 caracteres o deja la contraseña vacía.');
    }
    const db = new DatabaseSync(':memory:');
    const run = { http, port, direct, db, pair: pairing(db, Date.now, password), host: direct || http ? domain : null };
    current = run;
    warning = null;
    try {
      const app = require('express')();
      app.disable('x-powered-by');
      app.use(guard(run));
      app.use(require('express').static(path.join(__dirname, '../web'), { cacheControl: false, redirect: false }));
      app.use(routes(library, null, true, run.pair));
      run.server = await listen(app, http ? port : 0, http ? '0.0.0.0' : '127.0.0.1');
      if (current !== run) { stop(run.server); return; }
      if (http) {
        await ready(run);
        return;
      }
      const origin = '127.0.0.1:' + run.server.address().port;
      const binary = direct ? 'caddy' : 'cloudflared';
      run.child = launch(binary, direct ? ['run', '--config', '-', '--adapter', 'caddyfile'] :
        ['tunnel', '--no-autoupdate', '--url', 'http://' + origin], { windowsHide: true, shell: false });
      const child = run.child;
      child.once('error', () => shutdown(run, 'No se pudo iniciar ' + binary + '. Instálalo y comprueba el PATH.'));
      child.once('exit', () => shutdown(run, 'El proceso ' + binary + ' terminó. Comprueba su configuración y la red.'));
      run.timeout = setTimeout(() => shutdown(run, 'HTTPS no respondió a tiempo. Comprueba DNS, puertos y conexión.'), direct ? 180000 : 60000);
      child.stdin.on('error', () => shutdown(run, 'El proveedor HTTPS no aceptó la configuración.'));
      if (direct) {
        child.stdout.resume();
        child.stderr.resume();
        child.stdin.end(`{
  admin off
  persist_config off
  http_port 8080
  https_port 8443
  acme_ca https://acme-v02.api.letsencrypt.org/directory
}
${domain} {
  reverse_proxy ${origin}
}
`);
        ready(run);
      } else {
        child.stdin.end();
        for (const stream of [child.stderr, child.stdout]) {
          let buffer = '';
          stream.setEncoding('utf8');
          stream.on('data', chunk => {
            if (run.host || current !== run) return;
            buffer = (buffer + chunk).slice(-8192);
            const match = quick.exec(buffer);
            if (match) { run.host = match[1].toLowerCase(); ready(run); }
          });
        }
      }
    } catch (error) {
      shutdown(run, 'No se pudo iniciar el acceso público.');
      if (error.code === 'EADDRINUSE') throw new Error('El puerto ya está ocupado. Elige otro puerto.');
      throw error;
    }
  }
  return {
    state, open, close: () => shutdown(current),
    action(action, id) {
      if (!current?.url) throw new Error('Espera a que HTTPS esté disponible.');
      if (action === 'publicIssue') current.pair.issue();
      if (action === 'publicCancel') current.pair.cancel();
      if (action === 'publicRevoke') {
        if (!current.pair.devices().some(device => device.id === id)) return;
        library.playback.close(id);
        current.pair.revoke(id);
      }
    }
  };
}
module.exports = { publication, check };
