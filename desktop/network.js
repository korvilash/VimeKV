(() => {
  const panel = document.querySelector('#network');
  const get = id => panel.querySelector('#' + id);
  const selector = get('addresses');
  let running = false;
  let previousDevices;
  let previousAddresses;
  const byId = id => document.getElementById(id);
  let publishing = false, previousGuests;
  function provider() {
    const direct = byId('provider').value === 'duck';
    byId('domain').hidden = !direct;
    byId('conditions').textContent = direct
      ? 'Requiere Caddy, DuckDNS activo y redirección TCP de 80 a 8080 y 443 a 8443.'
      : 'Usa cloudflared. La URL cambia en cada inicio. Cloudflare limita el vídeo en planes gratuitos.';
  }
  provider();
  byId('provider').onchange = provider;
  byId('publish').onclick = () => {
    const password = byId('secret').value;
    byId('secret').value = '';
    return update('publish', { provider: byId('provider').value, domain: byId('domain').value.trim().toLowerCase(), password });
  };
  for (const action of ['unpublish', 'publicIssue', 'publicCancel']) byId(action).onclick = () => update(action);
  byId('copyLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText(byId('link').textContent);
      byId('copyLink').textContent = 'Enlace copiado';
    } catch { byId('publishNotice').textContent = 'Selecciona la dirección y cópiala manualmente.'; }
  };
  function internet(data) {
    publishing = data.phase !== 'off';
    byId('publishSetup').hidden = publishing;
    byId('unpublish').hidden = !publishing;
    byId('published').hidden = !data.url;
    byId('publishNotice').textContent = data.warning || (data.phase === 'starting'
      ? 'Comprobando HTTPS…' : data.url ? 'Acceso público activo' : '');
    if (byId('link').textContent !== (data.url || '')) {
      byId('link').textContent = data.url || '';
      byId('copyLink').textContent = 'Copiar enlace HTTPS';
      if (data.qr) byId('qr').src = data.qr;
      else byId('qr').removeAttribute('src');
    }
    const seconds = data.pin && Math.ceil((data.pin.expiresAt - Date.now()) / 1000);
    byId('guestPin').textContent = seconds > 0 ? data.pin.code + ' · ' + seconds + ' s' : 'Sin código activo';
    byId('publicCancel').hidden = !(seconds > 0);
    const guests = JSON.stringify(data.devices);
    if (guests === previousGuests) return;
    previousGuests = guests;
    byId('guests').replaceChildren(...(data.devices || []).map(device => {
      const row = document.createElement('div');
      row.className = 'actions';
      row.textContent = device.name + ' · ' + device.id.slice(0, 6);
      const revoke = document.createElement('button');
      revoke.textContent = 'Revocar';
      revoke.onclick = () => update('publicRevoke', device.id);
      row.append(revoke);
      return row;
    }));
  }
  function paint(state) {
    if (state.public) internet(state.public);
    const watching = document.querySelector('#sessions');
    const names = { loading: 'Cargando', playing: 'Viendo', paused: 'En pausa' };
    watching.replaceChildren(...state.sessions.map(s => {
      const row = document.createElement('p');
      row.textContent = s.name + ' · ' + s.id.slice(0, 6) + ' · ' + names[s.state] + ' · ' + s.title +
        ' · ' + Math.floor(s.position / 60) + ' min';
      return row;
    }));
    const online = Boolean(state.url);
    get('badge').textContent = online ? '● Red activa' : 'LAN desactivada';
    get('online').hidden = !online;
    get('offline').hidden = online;
    get('address').textContent = state.url || '';
    get('notice').textContent = state.warning || (!online && !state.addresses.length
      ? 'No hay una IPv4 privada disponible. Comprueba el Wi-Fi o el cable de red.' : '');
    if (previousAddresses !== JSON.stringify(state.addresses)) {
      previousAddresses = JSON.stringify(state.addresses);
      selector.replaceChildren(...state.addresses.map(ip => new Option(ip, ip)));
    }
    get('enable').disabled = !selector.value;
    const remaining = state.pin ? Math.ceil((state.pin.expiresAt - Date.now()) / 1000) : 0;
    get('pin').textContent = remaining > 0 ? state.pin.code : '';
    get('timer').textContent = remaining > 0 ? 'Caduca en ' + remaining + ' s' : '';
    get('cancel').hidden = remaining <= 0;
    get('issue').textContent = remaining > 0 ? 'Cambiar código' : 'Generar código';
    if (previousDevices === JSON.stringify(state.devices)) return;
    previousDevices = JSON.stringify(state.devices);
    const list = get('devices');
    list.textContent = state.devices.length ? '' : 'Ninguna TV vinculada.';
    for (const device of state.devices) {
      const row = document.createElement('div');
      row.className = 'actions';
      const label = document.createElement('span');
      label.textContent = device.name + ' · ' + device.id.slice(0, 6);
      const button = document.createElement('button');
      button.textContent = 'Desvincular';
      button.onclick = () => update('revoke', device.id);
      row.append(label, button);
      list.append(row);
    }
  }

  async function update(action = 'status', value) {
    if (running && action === 'status') return;
    running = true;
    try {
      paint(await window.stream.network(action, value));
    } catch (error) {
      if (action === 'publish' || action.indexOf('public') === 0 || action === 'unpublish') byId('publishNotice').textContent = error.message;
      else get('notice').textContent = error.message;
    } finally { running = false; }
  }
  get('enable').onclick = () => update('enable', selector.value);
  get('rescan').onclick = () => update();
  for (const action of ['issue', 'cancel', 'disable']) get(action).onclick = () => update(action);
  panel.ontoggle = () => { if (panel.open) update(); };
  setInterval(() => { if (publishing || !get('online').hidden) update(); }, 1000);
  update();
})();
