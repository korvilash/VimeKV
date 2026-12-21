'use strict';
const $ = selector => document.querySelector(selector);
const film = $('video'), grid = $('#grid'), form = $('form');
const filters = Array.from(document.querySelectorAll('[data-filter]'));
const secure = location.protocol === 'https:';
$('#protocol').textContent = secure ? 'HTTPS' : 'HTTP';
$('#warning').hidden = secure;
$('#full').hidden = !(film.requestFullscreen || film.webkitEnterFullscreen || film.webkitRequestFullscreen);
let welcome = true, token, page = 0, current, generation = 0, category = 'all', lastId, opening = false;
let lastCatalog = '', refreshTimer, posterController;
const images = [];
// Algunos navegadores de TV no permiten guardar datos en modo privado.
try { sessionStorage.removeItem('access'); token = localStorage.getItem('ss.account'); } catch {}
function clearImages() {
  generation++;
  if (posterController) posterController.abort();
  images.splice(0).forEach(url => URL.revokeObjectURL(url));
}
function message(text) { $('#message').textContent = text; }
function login() {
  token = null;
  welcome = true;
  form.reset();
  $('#identity').textContent = '';
  try { localStorage.removeItem('ss.account'); } catch {}
  clearTimeout(refreshTimer);
  clearImages();
  grid.textContent = '';
  $('#film h1').textContent = $('#film p').textContent = '';
  $('#catalog').hidden = $('#film').hidden = $('#exit').hidden = true;
  form.hidden = false;
  lastId = null;
  category = 'all';
  page = 0;
  if (window.innerWidth >= 1000) $('#username').focus();
}
async function api(path, body, keepalive = false, signal) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body), keepalive, signal });
  if (!response.ok) {
    if (response.status === 401 && token && headers.Authorization === 'Bearer ' + token) { stop(false); login(); }
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Acceso interrumpido. Comprueba el servidor.');
  }
  return response;
}
function clock(value) {
  const t = Math.max(0, Math.floor(value || 0)), min = Math.floor(t / 60);
  return (min >= 60 ? Math.floor(min / 60) + ':' : '') +
    String(min % 60).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function card(item) {
  const button = document.createElement('button'), poster = document.createElement('span');
  const img = new Image(), time = document.createElement('time'), title = document.createElement('b');
  button.className = 'card';
  button.dataset.id = item.id;
  poster.className = 'poster';
  time.textContent = clock(item.duration);
  img.alt = '';
  img.decoding = 'async';
  poster.append(img, time);
  title.textContent = item.title;
  button.append(poster, title);
  if (item.position) {
    const progress = document.createElement('progress'), resume = document.createElement('em');
    progress.max = item.duration;
    progress.value = item.position;
    progress.setAttribute('aria-label', 'Progreso');
    poster.append(progress);
    resume.textContent = 'Continuar · ' + clock(item.position);
    button.append(resume);
  }
  button.onfocus = () => { lastId = item.id; };
  button.onclick = () => play(item).catch(error => message(error.message));
  return button;
}
// Tres descargas simultáneas. Al cambiar de página se cancelan las anteriores.
function covers(stamp) {
  posterController = typeof AbortController === 'function' ? new AbortController() : null;
  const queue = Array.from(grid.children);
  async function worker() {
    while (queue.length && stamp === generation) {
      const button = queue.shift();
      const width = button.clientWidth * (window.devicePixelRatio || 1) > 320 ? 600 : 300;
      try {
        const response = await api('/poster/' + encodeURIComponent(button.dataset.id) + '?size=' + width,
          undefined, false, posterController ? posterController.signal : undefined);
        const blob = await response.blob();
        if (stamp !== generation) return;
        const url = URL.createObjectURL(blob);
        images.push(url);
        button.querySelector('img').src = url;
      } catch (error) {
        if (stamp !== generation) return;
        button.querySelector('img').alt = 'Portada no disponible';
      }
    }
  }
  for (let i = 0; i < 3; i++) worker();
}
function schedule() {
  clearTimeout(refreshTimer);
  if (token && !current && !document.hidden) refreshTimer = setTimeout(() => {
    catalog(true).catch(error => { message(error.message); schedule(); });
  }, 20000);
}
async function catalog(silent = false) {
  clearTimeout(refreshTimer);
  if (!silent) clearImages();
  const stamp = generation;
  const response = await api('/library?limit=12&offset=' + page * 12 + '&category=' + category);
  const items = await response.json();
  if (stamp !== generation || current || !token) return;
  const total = Number(response.headers.get('X-Total-Count'));
  if (!items.length && page) { page = 0; return catalog(); }
  const snapshot = JSON.stringify([category,page,total,items]);
  if (silent && snapshot === lastCatalog && !$('#catalog').hidden) { schedule(); return; }
  lastCatalog = snapshot;
  const restore = !silent || grid.contains(document.activeElement);
  if (silent) clearImages();
  form.hidden = $('#film').hidden = true;
  $('#exit').hidden = $('#catalog').hidden = false;
  filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
  $('#count').textContent = total + (total === 1 ? ' vídeo' : ' vídeos');
  $('#pages').hidden = total <= 12;
  $('#page').textContent = (page + 1) + ' / ' + Math.ceil(total / 12);
  $('#prev').disabled = page === 0;
  $('#next').disabled = (page + 1) * 12 >= total;
  message(items.length ? '' : category === 'all' ? 'La biblioteca está vacía.' : 'No hay vídeos en esta categoría.');
  grid.textContent = '';
  const cards = items.map(card);
  cards.forEach(button => grid.append(button));
  if (restore) (cards.find(button => button.dataset.id === lastId) || cards[0] || $('[aria-pressed=true]')).focus();
  if (welcome && window.streamIntro) window.streamIntro();
  welcome = false;
  covers(generation);
  schedule();
}
function report(state) {
  if (!current) return;
  const { ticket, id } = current;
  const position = film.readyState ? film.currentTime : current.start;
  return api('/progress/' + encodeURIComponent(id), { ticket, seq: ++current.seq, state, position: position || 0 },
    state === 'stopped' || state === 'ended').catch(error => message(error.message));
}
function stop(save = true) {
  if (!current) return;
  const pending = save ? report(film.ended ? 'ended' : 'stopped') : null;
  current = null;
  film.onloadedmetadata = null;
  film.pause();
  film.removeAttribute('src');
  film.textContent = '';
  film.load();
  clearImages();
  return pending;
}
async function play(item) {
  if (current || opening) return;
  opening = true;
  clearTimeout(refreshTimer);
  const stamp = ++generation;
  try {
    const info = await (await api('/play/' + encodeURIComponent(item.id), {})).json();
    if (stamp !== generation || !token) return;
    clearImages();
    lastId = item.id;
    current = { id: item.id, ticket: info.ticket, seq: 0, start: info.position };
    $('#film h1').textContent = item.title;
    $('#film p').textContent = item.description;
    $('#catalog').hidden = true;
    $('#film').hidden = false;
    message('');
    for (const sub of info.subtitles) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = sub.name;
      track.srclang = 'und';
      track.src = URL.createObjectURL(new Blob([sub.text], { type: 'text/vtt' }));
      images.push(track.src);
      film.append(track);
    }
    film.onloadedmetadata = () => { if (info.position) film.currentTime = info.position; };
    film.src = '/media/' + info.ticket + '/video.mp4';
    $('#toggle').focus();
    film.scrollIntoView && film.scrollIntoView({ block: 'center' });
    if (history.pushState) history.pushState({ video: true }, '', '#video');
    startVideo();
  } finally { opening = false; if (!current) schedule(); }
}
function startVideo() {
  const result = film.play();
  if (result) result.catch(() => { if (current) message('Pulsa reproducir. Si falla, revisa el formato del vídeo.'); });
}
function toggle() { if (film.paused) startVideo(); else film.pause(); }
function seek(seconds) {
  if (film.readyState && Number.isFinite(film.duration)) film.currentTime = Math.min(film.duration, Math.max(0, film.currentTime + seconds));
}
film.onplay = () => { message(''); $('#toggle').textContent = 'Pausa'; };
film.onpause = () => {
  $('#toggle').textContent = 'Reproducir';
  if (!film.ended && film.readyState) report('paused');
};
film.onended = () => back();
film.onerror = () => { if (current) message('No se pudo reproducir. Revisa la conexión o el formato.'); };
setInterval(() => { if (current && !film.ended && film.readyState) report(film.paused ? 'paused' : 'playing'); }, 5000);
window.addEventListener('pagehide', () => { stop(); clearImages(); clearTimeout(refreshTimer); });
window.addEventListener('pageshow', event => { if (event.persisted && token) reload(); });
window.addEventListener('popstate', () => { if (current) closeFilm(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(refreshTimer);
  else if (token && !current) reload();
});
function reload() { return catalog().catch(error => { message(error.message); schedule(); }); }
async function closeFilm() {
  const saved = stop();
  $('#film').hidden = true;
  await saved;
  if (token && !current) reload();
}
function back() { if (history.state && history.state.video) history.back(); else closeFilm(); }
$('#back').onclick = back;
$('#rewind').onclick = () => seek(-10);
$('#forward').onclick = () => seek(10);
$('#toggle').onclick = toggle;
$('#full').onclick = async () => {
  try {
    if (film.requestFullscreen) await film.requestFullscreen();
    else if (film.webkitEnterFullscreen) film.webkitEnterFullscreen();
    else film.webkitRequestFullscreen();
  } catch { message('Usa el botón de pantalla completa del vídeo.'); }
};
$('#prev').onclick = () => { page--; lastId = null; reload(); };
$('#next').onclick = () => { page++; lastId = null; reload(); };
filters.forEach(button => {
  button.onclick = () => { category = button.dataset.filter; page = 0; lastId = null; reload(); };
});
$('#exit').onclick = async () => {
  const saved = stop();
  const previous = token;
  login();
  message('');
  if (history.state && history.state.video) history.back();
  await saved;
  try {
    await fetch('/logout', { method:'POST', headers:{ Authorization:'Bearer ' + previous }, keepalive:true });
  } catch { if (!token) message('Sesión borrada aquí. Sin conexión para revocarla en el PC.'); }
};
form.onsubmit = async event => {
  event.preventDefault();
  const body = { name: 'Navegador', username: $('#username').value.trim(), password: $('#password').value };
  $('#password').value = '';
  form.querySelector('button').disabled = true;
  try {
    const data = await (await api('/login', body)).json();
    token = data.token;
    $('#identity').textContent = data.username;
    try { localStorage.setItem('ss.account', token); } catch {}
    await catalog();
  } catch (error) { message(error.message); }
  finally { form.querySelector('button').disabled = false; }
};
// La geometría real mantiene las flechas alineadas al girar o redimensionar.
function move(key) {
  const active = document.activeElement;
  const nodes = Array.from(document.querySelectorAll('button:not(:disabled),input,video')).filter(n => n.getClientRects().length);
  if (!nodes.includes(active)) { if (nodes.length) nodes[0].focus(); return; }
  const horizontal = key === 37 || key === 39, sign = key === 37 || key === 38 ? -1 : 1;
  const rect = active.getBoundingClientRect();
  let best, score = Infinity;
  for (const el of nodes) {
    if (el === active) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2 - rect.left - rect.width / 2;
    const y = r.top + r.height / 2 - rect.top - rect.height / 2;
    const along = sign * (horizontal ? x : y), across = Math.abs(horizontal ? y : x);
    if (along < 10) continue;
    const cost = along + 3 * across;
    if (cost < score) { best = el; score = cost; }
  }
  if (best) best.focus();
}
document.addEventListener('keydown', event => {
  const key = event.keyCode;
  if (current && [10009,27,413].includes(key)) { event.preventDefault(); back(); return; }
  if (current && [415,19,10252,412,417,32].includes(key)) {
    event.preventDefault();
    if (key === 415) startVideo();
    else if (key === 19) film.pause();
    else if (key === 412 || key === 417) seek(key === 412 ? -10 : 10);
    else toggle();
    return;
  }
  if (key >= 37 && key <= 40) {
    if (event.target.tagName === 'INPUT' && (key === 37 || key === 39)) return;
    if (document.fullscreenElement || (event.target === film && (key === 37 || key === 39))) return;
    event.preventDefault();
    move(key);
  }
});
(async () => {
  if (!token) return login();
  const info = await (await api('/device')).json();
  $('#identity').textContent = info.username;
  await catalog();
})().catch(error => { message(error.message); if (token) schedule(); });
