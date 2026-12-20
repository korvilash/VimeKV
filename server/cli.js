const { parseArgs } = require('node:util');
const { start } = require('./http');

async function main() {
  const { values } = parseArgs({ options: {
    subtitles: { type: 'string', multiple: true }, file: { type: 'string' }, poster: { type: 'string' }, title: { type: 'string' },
    description: { type: 'string' }, convert: { type: 'boolean' },
    lan: { type: 'string' }, pair: { type: 'boolean' }
  } });
  const service = await start();
  console.log('SimpleStream', service.url + '/library');
  try {
    let state = await service.control('status');
    if (values.lan === 'off') state = await service.control('disable');
    else if (values.lan) {
      if (!state.addresses.includes(values.lan)) throw new Error('Direcciones disponibles: ' + state.addresses.join(', '));
      if (state.url) await service.control('disable');
      state = await service.control('enable', values.lan);
    }
    if (state.warning) console.warn(state.warning);
    if (state.url) console.log('Red local HTTP sin cifrar', state.url);
    if (values.file) {
      const video = await service.library.add(values);
      console.log(service.url + '/stream/' + video.id);
    }
    if (values.pair) {
      const { pin } = await service.control('issue');
      console.log('Código de emparejamiento (120 segundos)', pin.code);
    }
  } catch (error) {
    service.close();
    throw error;
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => service.close());
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
