'use strict';
const $ = selector => document.querySelector(selector);
const film = $('video');
let token = sessionStorage.getItem('access'), page = 0, current, generation = 0;
const images = [];
function clearImages() {
  generation++;
  images.splice(0).forEach(url => URL.revokeObjectURL(url));
}
function message(text) { $('#message').textContent = text; }
function login() {
  token = null;
  sessionStorage.removeItem('access');
  clearImages();
  $('#grid').replaceChildren();
  $('#film h1').textContent = '';
  $('#film p').textContent = '';
  $('#catalog').hidden = $('#film').hidden = $('#exit').hidden = true;
  $('form').hidden = false;
  page = 0;
}
async function api(path, body, keepalive = false) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body), keepalive });
  if (!response.ok) {
    if (response.status === 401 && token && headers.Authorization === 'Bearer ' + token) { stop(false); login(); }
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Acceso interrumpido. Comprueba el servidor.');
  }
  return response;
}
async function catalog() {
  clearImages();
  const stamp = generation;
  const response = await api('/library?limit=12&offset=' + page * 12);
  const items = await response.json();
  if (stamp !== generation) return;
  $('form').hidden = $('#film').hidden = true;
  $('#exit').hidden = $('#catalog').hidden = false;
  $('#prev').disabled = page === 0;
  $('#next').disabled = (page + 1) * 12 >= Number(response.headers.get('X-Total-Count'));
  message(items.length ? '' : 'La biblioteca está vacía.');
  $('#grid').replaceChildren();
  for (const item of items) {
    const button = document.createElement('button'), img = new Image();
    img.alt = '';
    button.append(img, (item.position ? 'Continuar · ' : '') + item.title);
    button.onclick = () => play(item).catch(error => message(error.message));
    $('#grid').append(button);
    api('/poster/' + item.id).then(r => r.blob()).then(blob => {
      if (stamp !== generation) return;
      img.src = URL.createObjectURL(blob);
      images.push(img.src);
    }).catch(error => message(error.message));
  }
}
function report(state) {
  if (!current) return;
  const { ticket, id } = current;
  api('/progress/' + id, { ticket, seq: ++current.seq, state, position: film.currentTime || 0 },
    state === 'stopped' || state === 'ended').catch(error => message(error.message));
}
function stop(save = true) {
  if (!current) return;
  if (save && !film.ended) report('stopped');
  current = null;
  film.pause();
  film.removeAttribute('src');
  film.replaceChildren();
  film.load();
  clearImages();
}
async function play(item) {
  if (current) return;
  const stamp = ++generation;
  const info = await (await api('/play/' + item.id, {})).json();
  if (stamp !== generation) return;
  clearImages();
  current = { id: item.id, ticket: info.ticket, seq: 0 };
  $('#film h1').textContent = item.title;
  $('#film p').textContent = item.description;
  $('#catalog').hidden = true;
  $('#film').hidden = false;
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
  film.play().catch(() => message('Pulsa reproducir. Si falla, revisa el formato del vídeo.'));
}
film.onplay = () => message('');
film.onpause = () => { if (!film.ended && film.readyState) report('paused'); };
film.onended = () => { report('ended'); stop(false); back(); };
film.onerror = () => { if (current) message('No se pudo reproducir. Revisa la conexión o el formato.'); };
setInterval(() => {
  if (current && !film.ended && film.readyState) report(film.paused ? 'paused' : 'playing');
}, 5000);
window.addEventListener('pagehide', () => { stop(); clearImages(); });
window.addEventListener('pageshow', event => { if (event.persisted && token) back(); });
function back() { stop(); clearImages(); catalog().catch(error => message(error.message)); }
$('#back').onclick = back;
$('#prev').onclick = () => { page--; back(); };
$('#next').onclick = () => { page++; back(); };
$('#exit').onclick = () => { stop(); login(); };
$('form').onsubmit = async event => {
  event.preventDefault();
  const body = { name: 'Navegador', code: $('#code').value, password: $('#password').value };
  $('form').reset();
  try {
    const data = await (await api('/pair', body)).json();
    token = data.token;
    sessionStorage.setItem('access', token);
    await catalog();
  } catch (error) { message(error.message); }
};
api('/health').then(r => r.json()).then(data => {
  $('#extra').hidden = !data.passwordRequired;
  return token ? catalog() : login();
}).catch(error => message(error.message));
