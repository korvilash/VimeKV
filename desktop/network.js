(() => {
  const panel = document.querySelector('#network');
  const get = id => panel.querySelector('#' + id);
  const selector = get('addresses');
  let running = false;
  let previousDevices;
  let previousAddresses;
  function paint(state) {
    const watching = document.querySelector('#sessions');
    const names = { loading: 'Cargando', playing: 'Viendo', paused: 'En pausa' };
    watching.replaceChildren(...state.sessions.map(s => {
      const row = document.createElement('p');
      row.textContent = s.name + ' · ' + s.id.slice(0, 6) + ' · ' + names[s.state] + ' · ' + s.title +
        ' · ' + Math.floor(s.position / 60) + ' min';
      return row;
    }));
    const online = Boolean(state.url);
    get('badge').textContent = online ? '● Red activa' : 'Solo PC';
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
      get('notice').textContent = error.message;
    } finally { running = false; }
  }
  get('enable').onclick = () => update('enable', selector.value);
  get('rescan').onclick = () => update();
  for (const action of ['issue', 'cancel', 'disable']) get(action).onclick = () => update(action);
  panel.ontoggle = () => { if (panel.open) update(); };
  setInterval(() => { if (!get('online').hidden) update(); }, 1000);
  update();
})();
