const { parseArgs } = require('node:util');
const { start } = require('./http');

async function main() {
  const { values } = parseArgs({ options: {
    file: { type: 'string' }, poster: { type: 'string' }, title: { type: 'string' },
    description: { type: 'string' }, convert: { type: 'boolean' }
  } });
  const service = await start();
  console.log('SimpleStream', service.url + '/library');
  if (values.file) {
    try {
      const video = await service.library.add(values);
      console.log(service.url + '/stream/' + video.id);
    } catch (error) {
      service.close();
      throw error;
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => service.close());
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
