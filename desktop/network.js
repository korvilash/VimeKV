(() => {
  if (window.streamIntro) window.streamIntro();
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
    const http = byId('provider').value === 'http';
    byId('domain').hidden = !direct && !http;
    byId('domain').placeholder = http ? 'IP pública o dominio' : 'videos.ejemplo.com';
    byId('plainOptions').hidden = !http;
    byId('allowPlaintext').checked = false;
    byId('conditions').textContent = http
      ? 'Sin Cloudflare. Redirige el puerto elegido al mismo puerto TCP del PC. No uses una contraseña que utilices en otros sitios. Se recomienda HTTPS.'
      : direct ? 'Requiere Caddy, dominio apuntando al PC y redirección TCP de 80 a 8080 y 443 a 8443.'
      : 'Usa cloudflared. La URL cambia en cada inicio. Cloudflare limita el vídeo en planes gratuitos.';
  }
  provider();
  byId('provider').onchange = provider;
  byId('publish').onclick = () => {
    const allowPlaintext = byId('allowPlaintext').checked;
    byId('allowPlaintext').checked = false;
    return update('publish', { allowPlaintext, port: Number(byId('port').value), provider: byId('provider').value, domain: byId('domain').value.trim().toLowerCase() });
  };
  for (const action of ['unpublish']) byId(action).onclick = () => update(action);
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
      ? 'Comprobando HTTPS…' : data.url ? (data.url.startsWith('http:') ? 'HTTP sin cifrar · Comprueba el acceso desde datos móviles.' : 'HTTPS activo') : '');
    if (byId('link').textContent !== (data.url || '')) {
      byId('link').textContent = data.url || '';
      byId('copyLink').textContent = 'Copiar enlace';
      if (data.qr) byId('qr').src = data.qr;
      else byId('qr').removeAttribute('src');
    }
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
  let editing, lastUsers;
  const form = byId('accountForm');
  function editUser(user) {
    editing = user;
    form.reset();
    byId('username').value = user ? user.username : '';
    byId('username').disabled = !!user;
    byId('submitUser').textContent = user ? 'Cambiar contraseña' : 'Crear usuario';
    byId('cancelReset').hidden = !user;
    byId('accountNotice').textContent = user ? 'El cambio cerrará todas sus sesiones.' : '';
    if (user) byId('pass').focus();
  }
  byId('cancelReset').onclick = () => editUser();
  form.onsubmit = async event => {
    event.preventDefault();
    const resetting = !!editing;
    byId('submitUser').disabled = true;
    const value = { id: editing?.id, username: byId('username').value, password: byId('pass').value };
    byId('pass').value = '';
    if (await update(resetting ? 'resetUser' : 'createUser', value)) {
      editUser();
      byId('accountNotice').textContent = resetting ? 'Contraseña actualizada.' : 'Usuario creado.';
    }
    byId('submitUser').disabled = false;
  };
  function users(list) {
    if (lastUsers === JSON.stringify(list)) return;
    lastUsers = JSON.stringify(list);
    byId('userCount').textContent = ' · ' + list.length;
    byId('accountHelp').textContent = list.length ? 'Todos ven la misma biblioteca. El progreso es individual. Suspender cierra todas las sesiones del usuario.' :
      'Crea primero tu cuenta para conservar el progreso anterior.';
    byId('accountsList').replaceChildren(...list.map(user => {
      const row = document.createElement('div');
      row.className = 'actions';
      const label = document.createElement('b');
      label.textContent = user.username + (user.enabled ? '' : ' · Suspendido');
      const reset = document.createElement('button'), toggle = document.createElement('button');
      reset.textContent = 'Cambiar contraseña';
      reset.onclick = () => editUser(user);
      toggle.textContent = user.enabled ? 'Suspender' : 'Activar';
      toggle.onclick = () => update('toggleUser', { id: user.id });
      row.append(label, reset, toggle);
      return row;
    }));
  }
  function paint(state) {
    users(state.users || []);
    if (state.public && (publishing || state.public.phase !== 'off' || state.public.warning || state.action === 'unpublish')) internet(state.public);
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
    if (previousDevices === JSON.stringify(state.devices)) return;
    previousDevices = JSON.stringify(state.devices);
    const list = get('devices');
    list.textContent = state.devices.length ? '' : 'Sin sesiones.';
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
      paint({ ...await window.stream.network(action, value), action });
      return true;
    } catch (error) {
      if (action.endsWith('User')) byId('accountNotice').textContent = error.message;
      else if (action === 'publish' || action.indexOf('public') === 0 || action === 'unpublish') byId('publishNotice').textContent = error.message;
      else get('notice').textContent = error.message;
    } finally { running = false; }
  }
  get('enable').onclick = () => update('enable', selector.value);
  get('rescan').onclick = () => update();
  for (const action of ['disable']) get(action).onclick = () => update(action);
  panel.ontoggle = () => { if (panel.open) update(); };
  setInterval(() => { if (publishing || !get('online').hidden) update(); }, 1000);
  update();
})();
