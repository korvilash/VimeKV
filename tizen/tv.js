(function () {
  'use strict';
  var stage = document.getElementById('stage'), status = document.getElementById('status');
  var message = document.getElementById('message'), hint = document.getElementById('hint');
  var screen, buttons, focusIndex, epoch = 0, pending = [], retry, refresh, failures = 0;
  var entryStep = '', welcome = true, username = '';
  var session, base = '', digits = '', category = 0, page = 0, selected = 0, total = 0, videos = [];
  var categories = ['all', 'short', 'long', 'continue'];
  var titles = ['Todos', 'Menos de 20 min', '20 min o más', 'Continuar viendo'];
  var first = categories.length + 1, player;
  var coverQueue = [], downloading = 0;
  var cache = [], storage = 'simplestream.v1', lastGrid = 0;

  function element(tag, parent, text, cls) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function button(parent, text, action, cls) {
    var node = element('button', parent, text, cls);
    node.onclick = action;
    buttons.push(node);
    return node;
  }
  function focus(index) {
    if (!buttons[index]) return;
    focusIndex = index;
    buttons[index].focus();
    if (screen === 'grid') {
      lastGrid = index;
      if (index >= first) selected = index - first;
    }
  }
  // Cada pantalla anula sus solicitudes y temporizadores antes de ceder el mando.
  function begin(name, help) {
    epoch++;
    coverQueue = [];
    downloading = 0;
    clearTimeout(retry);
    clearTimeout(refresh);
    var old = pending;
    pending = [];
    old.forEach(function (xhr) { xhr.abort(); });
    stage.textContent = '';
    message.textContent = '';
    hint.textContent = help || 'Flechas   Mover       OK   Elegir       Atrás   Volver';
    status.textContent = session ? (session.username || 'TV') + '   ·   ' + session.base.replace(/^https?:\/\//, '') : 'Conexión al PC';
    buttons = [];
    focusIndex = 0;
    screen = name;
  }
  function request(path, body, auth, done, image) {
    var stamp = epoch, xhr = new XMLHttpRequest();
    pending.push(xhr);
    function finish() {
      var index = pending.indexOf(xhr);
      if (stamp !== epoch || index < 0) return;
      pending.splice(index, 1);
      var data = xhr.response;
      if (!image) {
        try { data = JSON.parse(data); } catch (e) { data = null; }
      }
      done(xhr.status, data, Number(xhr.getResponseHeader('X-Total-Count')));
    }
    xhr.open(body ? 'POST' : 'GET', base + path, true);
    xhr.timeout = 8000;
    if (image) xhr.responseType = 'blob';
    if (auth) xhr.setRequestHeader('Authorization', 'Bearer ' + session.token);
    if (body) xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onload = xhr.onerror = xhr.ontimeout = finish;
    xhr.send(body ? JSON.stringify(body) : null);
  }
  function clearCache() {
    cache.forEach(function (item) { URL.revokeObjectURL(item.src); });
    cache = [];
  }
  function forget(reason, sameServer) {
    try { localStorage.removeItem(storage); } catch (e) {}
    welcome = true;
    username = '';
    session = null;
    clearCache();
    videos = [];
    category = page = selected = lastGrid = failures = 0;
    if (sameServer && base) { signIn(reason); return; }
    if (/^https:|^http:\/\/[^/]*[a-z]/.test(base)) { publicAddress(reason); return; }
    keypad(base.replace(/^https?:\/\//, '').replace(/:4789$/, ''), reason);
  }
  function normalize(value) {
    var domain = /^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/.exec(value);
    if (domain && domain[2].length <= 253 && /\.[a-z]{2,63}$/.test(domain[2]) &&
        domain[2].split('.').every(function (part) { return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part); }) &&
        (!domain[3] || (+domain[3] > 0 && +domain[3] <= 65535)) &&
        (domain[1] === 'https' || domain[3])) return value.replace(/\/$/, '');
    var m = /^(?:(https?):\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\/?$/.exec(value);
    if (!m || m[2].split('.').some(function (n) { return +n > 255 || String(+n) !== n; }) ||
        (m[3] && (+m[3] < 1 || +m[3] > 65535))) return '';
    return (m[1] || 'http') + '://' + m[2] + ':' + (m[3] || '4789');
  }
  // Entradas de texto con el teclado nativo de la TV.
  function textEntry(title, help, secret, initial, done, reason) {
    begin('entry', 'OK   Editar o confirmar       Atrás   Volver');
    var box = element('div', stage, '', 'center');
    element('h1', box, title);
    element('p', box, help);
    var field = element('input', box, '', 'entry');
    field.type = secret ? 'password' : 'text';
    field.maxLength = 128;
    field.autocomplete = 'off';
    field.value = initial || '';
    field.setAttribute('aria-label', title);
    buttons.push(field);
    button(box, 'Continuar', function () { done(field.value); });
    message.textContent = reason || '';
    focus(0);
  }
  function publicAddress(reason) {
    entryStep = 'url';
    textEntry('Dirección web', 'Introduce la URL del PC. Para HTTP incluye el puerto. HTTP no cifra la conexión.',
      false, base, function (input) {
        var address = input.trim().toLowerCase();
        var url = normalize(/^https?:\/\//.test(address) ? address : 'https://' + address);
        if (!url || (/^http:/.test(address) && !/:\d+\/?$/.test(address))) {
          message.textContent = 'Comprueba el dominio, el protocolo y el puerto.'; return;
        }
        base = url;
        connect();
      }, reason);
  }
  function keypad(initial, reason) {
    begin('ip', 'Flechas   Mover       OK   Elegir       Atrás   Volver');
    digits = initial || '';
    var split = element('div', stage, '', 'split'), copy = element('div', split, '', 'copy');
    element('small', copy, '01   /   RED LOCAL');
    element('h1', copy, 'Conecta tu PC');
    element('p', copy, 'En el PC, abre Conectar una TV o navegador y activa la red local. Escribe la IP que aparece allí. El puerto 4789 se añade automáticamente.');
    var output = element('div', copy, '', 'value'), pad = element('div', split, '', 'pad');
    function show() { output.textContent = digits || 'IP del PC'; }
    function add(key) {
      message.textContent = '';
      if (key === 'Borrar') digits = digits.slice(0, -1);
      else if (key === 'Vaciar') digits = '';
      else if (digits.length < 21) digits += key;
      show();
    }
    ['1','2','3','4','5','6','7','8','9','.', '0','Borrar'].forEach(function (key) {
      button(pad, key, function () { add(key); });
    });
    button(pad, ':', function () { add(':'); });
    button(pad, 'Vaciar', function () { add('Vaciar'); });
    button(pad, '192.168.', function () { digits = '192.168.'; show(); });
    button(pad, 'Continuar', function () {
      base = normalize(digits);
      if (!base) { message.textContent = 'Comprueba la dirección IP del PC.'; return; }
      connect();
    });
    button(copy, 'Dirección HTTP o HTTPS', function () { base = ''; publicAddress(); });
    show();
    message.textContent = reason || '';
    focus(initial ? buttons.length - 2 : 0);
  }
  function offline(reason) {
    begin('offline');
    var box = element('div', stage, '', 'center');
    element('h1', box, 'No hay conexión');
    element('p', box, reason || 'Comprueba que SimpleStream esté abierto y ambos equipos estén en la misma red.');
    button(box, 'Reintentar', connect);
    button(box, 'Cambiar servidor', settings);
    focus(0);
    var seconds = Math.min(30, 2 * Math.pow(2, failures++));
    message.textContent = 'Reintento automático en ' + seconds + ' s';
    retry = setTimeout(connect, seconds * 1000);
  }
  function connect() {
    begin('connecting', 'Atrás   Cancelar');
    element('h1', stage, 'Buscando el servidor…', 'center');
    request('/health', null, false, function (code, info) {
      if (code !== 200 || !info || info.name !== 'SimpleStream' || !info.serverId || info.apiVersion !== 1) {
        offline('No se encuentra SimpleStream en ' + base + '. Comprueba la red y la IP.'); return;
      }
      if (!session) { signIn(); return; }
      if (info.serverId !== session.serverId) { forget('El servidor ha cambiado. Vuelve a iniciar sesión.', true); return; }
      load(page, lastGrid);
    });
  }
  function signIn(reason) {
    entryStep = 'username';
    textEntry('Usuario', 'Usa la cuenta creada en el PC. ' + (base.indexOf('http:') === 0 ? 'HTTP sin cifrar. Usa una clave exclusiva.' : ''),
      false, username, function (text) {
        username = text.trim();
        if (!username || username.length > 32) { message.textContent = 'Comprueba tu usuario.'; return; }
        entryStep = 'password';
        textEntry('Contraseña', 'Entrar como ' + username, true, '', link);
      }, reason);
  }
  function link(password) {
    begin('linking', 'Iniciando sesión…');
    request('/login', { name: 'Samsung TV', username: username, password: password }, false, function (http, data) {
      if (!http || http >= 500) { offline(); return; }
      if (http !== 201 || !data || !data.token || !data.serverId) {
        signIn(data && data.error || 'Comprueba el usuario y la contraseña.'); return;
      }
      session = { base: base, token: data.token, serverId: data.serverId, username: data.username || username };
      try { localStorage.setItem(storage, JSON.stringify(session)); }
      catch (e) { status.textContent = 'No se pudo guardar la sesión'; }
      load(0, first);
    });
  }
  function logout(change) {
    function finish(code) {
      if (change) base = '';
      forget(code ? '' : 'Sesión borrada aquí. Comprueba los dispositivos en el PC.', !change);
    }
    if (!session) { finish(200); return; }
    begin('linking', 'Cerrando sesión…');
    request('/logout', {}, true, finish);
  }
  function settings() {
    begin('settings');
    var box = element('div', stage, '', 'center');
    element('h1', box, 'Servidor');
    element('p', box, base + ' · Puedes cerrar la sesión para cambiar de usuario.');
    button(box, 'Volver', function () { if (session) connect(); else forget(); });
    if (session) button(box, 'Cerrar sesión', function () { logout(false); });
    button(box, 'Cambiar servidor', function () { logout(true); });
    focus(0);
  }
  function duration(seconds) {
    var n = Math.floor(seconds);
    function pad(v) { return ('0' + v).slice(-2); }
    return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
  }
  // Solo se piden portadas visibles. El token nunca forma parte de una URL.
  function pump() {
    while (downloading < 3 && coverQueue.length) {
      downloading++;
      coverQueue.shift()();
    }
  }
  function cover(parent, video, size) {
    var art = element('div', parent, '▶', 'art' + (size === 600 ? ' large' : ''));
    var img = element('img', art);
    img.alt = '';
    if (size === 300) element('span', art, video.position ? '▶ ' + duration(video.position) + ' / ' + duration(video.duration) : duration(video.duration));
    var key = video.id + '/' + size;
    for (var i = 0; i < cache.length; i++) {
      if (cache[i].key === key) {
        var entry = cache.splice(i, 1)[0];
        cache.push(entry);
        img.src = entry.src;
        return;
      }
    }
    coverQueue.push(function () {
      request('/poster/' + encodeURIComponent(video.id) + '?size=' + size, null, true, function (code, blob) {
        downloading--;
        if (code === 401) { forget('Sesión finalizada. Vuelve a entrar.', true); return; }
        if (code === 200 && blob && blob.size) {
          var src = URL.createObjectURL(blob);
          cache.push({ key: key, src: src });
          if (cache.length > 32) URL.revokeObjectURL(cache.shift().src);
          img.src = src;
        }
        pump();
      }, true);
    });
    pump();
  }
  function load(target, index, silent) {
    if (!silent) {
      begin('loading', 'Atrás   Cancelar');
      element('h1', stage, 'Cargando biblioteca…', 'center');
    }
    var path = '/library?limit=8&offset=' + (target * 8) + '&category=' + categories[category];
    request(path, null, true, function (code, data, count) {
      if (code === 401) { forget('Sesión finalizada. Vuelve a entrar.', true); return; }
      if (code !== 200 || !Array.isArray(data)) { offline(); return; }
      failures = 0;
      if (target && !data.length) { load(0, first); return; }
      if (silent && screen === 'detail') {
        schedule();
        return;
      }
      if (silent && total === count && JSON.stringify(videos) === JSON.stringify(data)) { schedule(); return; }
      if (silent) {
        index = focusIndex;
        var current = videos[index - first];
        if (current) data.forEach(function (v, i) { if (v.id === current.id) index = i + first; });
      }
      videos = data;
      total = count;
      page = target;
      grid(index);
      if (welcome && window.streamIntro) window.streamIntro();
      welcome = false;
    });
  }
  function schedule() {
    clearTimeout(refresh);
    refresh = setTimeout(function () { load(page, lastGrid, true); }, 15000);
  }
  function grid(index) {
    begin('grid', 'Flechas   Mover       OK   Detalles       ←  →   Cambiar página en los extremos');
    var row = element('div', stage, '', 'row'), nav = element('nav', row);
    titles.forEach(function (name, i) {
      button(nav, name, function () { category = i; selected = lastGrid = page = 0; load(0, first); }, category === i ? 'active' : '');
    });
    button(nav, 'Servidor', settings);
    element('span', row, total + ' vídeos   ·   ' + (page + 1) + ' / ' + Math.max(1, Math.ceil(total / 8)));
    var cards = element('div', stage, '', 'grid');
    videos.forEach(function (video, i) {
      var card = button(cards, '', function () { selected = i; detail(video); }, 'card');
      cover(card, video, 300);
      element('strong', card, video.title);
    });
    if (!videos.length) element('p', cards, category ? 'No hay vídeos en esta categoría.' : 'Añade tu primer vídeo desde el PC.');
    focus(!videos.length && index >= first ? category : Math.min(index, buttons.length - 1));
    schedule();
  }
  function detail(video) {
    begin('detail', '↑  ↓   Leer descripción       OK   Reproducir       Atrás   Biblioteca');
    var split = element('div', stage, '', 'split'), copy = element('div', split, '', 'copy');
    element('small', copy, 'DURACIÓN   ' + duration(video.duration));
    element('h1', copy, video.title);
    element('p', copy, video.description || 'Sin descripción', 'description');
    button(copy, video.position ? 'Continuar · ' + duration(video.position) : '▶  Reproducir', function () { play(video, false, 0); });
    if (video.position) button(copy, 'Desde el inicio', function () { play(video, true, 0); });
    cover(split, video, 600);
    focus(0);
    schedule();
  }
  function play(video, restart, attempts) {
    begin('opening', 'Atrás   Cancelar');
    element('h1', stage, 'Abriendo vídeo…', 'center');
    var id = encodeURIComponent(video.id);
    request('/play/' + id, {}, true, function (code, info) {
      if (code === 401) { forget('Sesión finalizada. Vuelve a entrar.', true); return; }
      if (!code || code >= 500) { offline(); return; }
      if (code !== 200 || !info || !info.ticket) {
        detail(video);
        message.textContent = 'Vídeo no disponible. Actualiza SimpleStream en el PC.';
        return;
      }
      begin('player');
      // El último evento debe sobrevivir al cambio de pantalla y a la limpieza de XHR.
      var token = session.token, endpoint = base + '/progress/' + id;
      function send(data, done) {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint, true);
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.timeout = 4000;
        xhr.onload = xhr.onerror = xhr.ontimeout = function () { done(xhr.status); };
        xhr.send(JSON.stringify(data));
      }
      player = window.createPlayer(stage, video, info, base, send, function (reason, position) {
        player = null;
        video.position = position;
        if (reason === 'expired') { connect(); return; }
        detail(video);
        if (reason === 'error') {
          if (!attempts) {
            message.textContent = 'Error de reproducción. Reintentando en 3 s…';
            retry = setTimeout(function () { play(video, false, 1); }, 3000);
          } else message.textContent = 'Comprueba la conexión o convierte el vídeo a MP4 H.264/AAC en el PC.';
        }
      }, restart);
    });
  }
  function back() {
    if (screen === 'entry') {
      if (entryStep === 'password') signIn();
      else if (entryStep === 'username') forget();
      else { base = ''; keypad(); }
      return;
    }
    if (screen === 'opening') { detail(videos[selected]); return; }
    if (screen === 'detail') grid(selected + first);
    else if (screen === 'settings') buttons[0].click();
    else if (screen === 'connecting' || screen === 'loading' || screen === 'offline') {
      if (session) settings();
      else forget();
    } else if (screen === 'grid' && page > 0) load(0, first);
    else if (screen === 'grid' && focusIndex >= first) focus(category);
    else if (screen !== 'linking' && window.tizen) window.tizen.application.getCurrentApplication().exit();
  }
  function move(key) {
    var i = focusIndex, last = buttons.length - 1;
    var dx = key === 37 ? -1 : key === 39 ? 1 : 0;
    var dy = key === 38 ? -1 : key === 40 ? 1 : 0;
    if (screen === 'detail') {
      stage.querySelector('.description').scrollTop += dy * 135;
      if (dx) focus(i + dx);
    } else if (screen === 'grid') {
      var cell = i - first;
      if (cell < 0) {
        if (dy > 0 && videos.length) focus(Math.min(first + Math.min(i, 3), last));
        else if (dx) focus(Math.max(0, Math.min(first - 1, i + dx)));
      } else if (dx > 0 && (cell % 4 === 3 || i === last)) {
        if ((page + 1) * 8 < total) load(page + 1, first + (cell < 4 ? 0 : 4));
      } else if (dx < 0 && cell % 4 === 0) {
        if (page) load(page - 1, first + (cell < 4 ? 3 : 7));
      } else if (dy > 0 && cell >= 4) {
        if ((page + 1) * 8 < total) load(page + 1, i - 4);
      } else if (dy < 0 && cell < 4) focus(cell);
      else if (dy > 0 && last >= first + 4) focus(Math.min(i + 4, last));
      else focus(i + dx + dy * 4);
    } else if (screen === 'ip') {
      if (i === last) { if (dy < 0 || dx > 0) focus(last - 1); return; }
      if ((i === 0 && dx < 0) || (i === last - 1 && dy > 0)) { focus(last); return; }
      last--;
      if (dx && i !== last && (i % 3 + dx >= 0 && i % 3 + dx <= 2)) focus(i + dx);
      if (dy) focus(Math.min(last, i + dy * 3));
    } else focus(i + dx);
  }
  if (window.tizen && window.tizen.tvinputdevice) {
    ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
      '0','1','2','3','4','5','6','7','8','9'].forEach(function (name) {
      try { window.tizen.tvinputdevice.registerKey(name); } catch (e) { /* Tecla ausente en este mando. */ }
    });
  }
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (screen === 'entry') {
      if (key === 27 || key === 10009 || key === 65385) back();
      else if (key === 38) focus(0);
      else if (key === 40 || key === 65376 || (key === 13 && !focusIndex)) focus(1);
      else if (key === 13 && !event.repeat) buttons[1].click();
      else return;
      event.preventDefault();
      return;
    }
    if (screen === 'player' && player) {
      event.preventDefault();
      if (!event.repeat || key === 37 || key === 39) player.key(key);
      return;
    }
    if (screen === 'detail' && (key === 415 || key === 10252)) { buttons[0].click(); return; }
    if (key === 9) { event.preventDefault(); return; }
    if (key >= 37 && key <= 40) move(key);
    else if (key === 10009 || key === 27 || key === 8) {
      if (!event.repeat) back();
    } else if (key === 13) {
      if (!event.repeat && buttons[focusIndex]) buttons[focusIndex].click();
    } else if (screen === 'ip') {
      if (key >= 48 && key <= 57) buttons[key === 48 ? 10 : key - 49].click();
      else if (key === 190 && screen === 'ip') buttons[9].click();
      else return;
    } else return;
    event.preventDefault();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && player) player.stop();
    if (document.hidden && screen === 'opening') back();
    if (!document.hidden && session && screen !== 'settings') connect();
    else if (document.hidden) clearTimeout(refresh);
  });
  window.addEventListener('pagehide', function () { if (player) player.stop(); });
  window.addEventListener('unload', clearCache);
  try { session = JSON.parse(localStorage.getItem(storage)); } catch (e) {}
  if (session && session.token && session.serverId && normalize(session.base) === session.base) {
    base = session.base;
    connect();
  } else forget();
}());
