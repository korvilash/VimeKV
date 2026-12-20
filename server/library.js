const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const path = require('node:path');
const fs = require('node:fs/promises');
const { mkdirSync } = require('node:fs');
const os = require('node:os');

function defaultRoot() {
  return path.resolve(process.env.SIMPLESTREAM_DATA || path.join(os.homedir(), '.simplestream'));
}

// Nunca se construye una orden de shell con los nombres de archivo del usuario.
async function mediaTool(binary, args) {
  try {
    const result = await run(binary, ['-v', 'error', ...args], { windowsHide: true });
    return result.stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Instala FFmpeg y ffprobe y añade ambos al PATH.');
    throw new Error(binary + ' no pudo procesar el archivo. ' + (error.stderr || '').slice(-400));
  }
}

async function probe(file) {
  const info = JSON.parse(await mediaTool('ffprobe', [
    '-protocol_whitelist', 'file', '-show_entries',
    'format=format_name,duration:stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic',
    '-of', 'json', file
  ]));
  const video = info.streams.find(s => s.codec_type === 'video' && !s.disposition.attached_pic);
  if (!video || !(Number(info.format.duration) > 0)) throw new Error('Se necesita un vídeo con duración válida.');
  return {
    duration: Number(info.format.duration),
    direct: info.format.format_name.split(',').includes('mp4') && path.extname(file).toLowerCase() === '.mp4'
      && video.codec_name === 'h264' && video.pix_fmt === 'yuv420p'
      && info.streams.every(s => s.codec_type !== 'audio' || s.codec_name === 'aac')
  };
}

function openLibrary(root = defaultRoot()) {
  root = path.resolve(root);
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(path.join(root, 'library.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
    duration REAL NOT NULL, created INTEGER NOT NULL
  )`);
  const find = db.prepare('SELECT * FROM videos WHERE id = ?');
  const list = db.prepare('SELECT * FROM videos ORDER BY created DESC, rowid DESC');
  const insert = db.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?)');

  async function add({ file, title, description = '', poster, convert = false }) {
    file = path.resolve(file);
    title = (title || path.parse(file).name).trim();
    if (!title || title.length > 200 || description.length > 5000) throw new Error('Revisa el título y la descripción.');
    const info = await probe(file);
    if (!convert && !info.direct) throw new Error('Activa la conversión a MP4 H.264/AAC para este vídeo.');
    const id = randomUUID();
    const dir = path.join(root, id);
    const target = path.join(dir, 'video.mp4');
    await fs.mkdir(dir);
    try {
      if (convert) {
        await mediaTool('ffmpeg', ['-nostdin', '-protocol_whitelist', 'file', '-i', file,
          '-map', '0:V:0', '-map', '0:a?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'fast',
          '-c:a', 'aac', '-ac', '2', '-movflags', '+faststart', target]);
      } else {
        await fs.copyFile(file, target);
      }
      const input = poster ? path.resolve(poster) : target;
      const seek = poster ? [] : ['-ss', String(Math.min(5, info.duration / 10))];
      for (const width of [300, 600]) {
        const output = path.join(dir, width + '.jpg');
        await mediaTool('ffmpeg', ['-nostdin', '-protocol_whitelist', 'file', ...seek,
          '-i', input, '-map', poster ? '0:v:0' : '0:V:0', '-frames:v', '1',
          '-vf', 'scale=' + width + ':-2', '-q:v', '3', output]);
        if (!(await fs.stat(output)).size) throw new Error('Elige otra portada.');
      }
      // Publicar la fila al final evita mostrar importaciones incompletas.
      insert.run(id, title, description, info.duration, Date.now());
    } catch (error) {
      await fs.rm(dir, { recursive: true, force: true });
      throw error;
    }
    return find.get(id);
  }

  // Filtrar antes de paginar mantiene el total y los saltos de página coherentes.
  const ranges = { all: [0, 1e15], short: [0, 1200], long: [1200, 1e15] };
  const filter = ' FROM videos WHERE duration >= ? AND duration < ?';
  const page = db.prepare('SELECT *' + filter + ' ORDER BY created DESC, rowid DESC LIMIT ? OFFSET ?');
  const count = db.prepare('SELECT count(*) AS total' + filter);
  return { root, add, pairing: require('./pairing').pairing(db),
    page: (limit, offset, category) => page.all(...ranges[category], limit, offset),
    count: category => count.get(...ranges[category]).total,
    get: id => find.get(id), list: () => list.all(), close: () => db.close() };
}

module.exports = { openLibrary };
