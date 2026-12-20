const $ = selector => document.querySelector(selector);
const form = $('form');
const input = $('#video');
const statusLine = $('[role=status]');

function selection() {
  const name = input.files[0]?.name;
  $('#filename').textContent = name || 'Arrastra un vídeo o pulsa para elegir';
  $('#title').value = name ? name.replace(/\.[^.]+$/, '').slice(0, 200) : '';
  statusLine.textContent = '';
}
input.onchange = selection;
document.ondragover = event => event.preventDefault();
document.ondrop = event => {
  event.preventDefault();
  if ($('fieldset').disabled || !event.dataTransfer.files.length) return;
  const transfer = new DataTransfer();
  transfer.items.add(event.dataTransfer.files[0]);
  input.files = transfer.files;
  selection();
};

async function refresh() {
  const { url, videos } = await window.stream.catalog();
  $('#host').textContent = '●  Acceso del PC   ·   ' + url;
  $('#count').textContent = videos.length;
  $('#empty').hidden = videos.length > 0;
  $('#grid').replaceChildren();
  for (const item of videos) {
    const card = document.createElement('article');
    const image = new Image();
    image.loading = 'lazy';
    image.alt = '';
    image.src = 'cover://' + item.id + '/';
    const name = document.createElement('h3');
    name.textContent = item.title;
    const desc = document.createElement('p');
    desc.textContent = item.description;
    const copy = document.createElement('button');
    copy.textContent = 'Copiar enlace local';
    copy.onclick = async () => {
      await navigator.clipboard.writeText(url + '/stream/' + item.id);
      statusLine.textContent = 'Enlace copiado. Ábrelo en el navegador de este equipo.';
    };
    card.append(image, name, desc, copy);
    $('#grid').append(card);
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  $('fieldset').disabled = true;
  statusLine.textContent = 'Importando… La conversión puede tardar varios minutos.';
  try {
    const error = await window.stream.add(input.files[0], $('#poster').files[0], {
      subtitles: Array.from($('#subtitles').files),
      title: $('#title').value, description: $('#description').value, convert: $('#convert').checked
    });
    if (error) throw new Error(error);
    form.reset();
    selection();
    await refresh();
    statusLine.textContent = 'Vídeo guardado en este equipo.';
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    $('fieldset').disabled = false;
  }
};
refresh();
