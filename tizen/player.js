(function () {
  'use strict';
  // FFmpeg entrega WebVTT también para SRT, ASS y texto extraído del contenedor.
  function cues(text) {
    function time(value) {
      return value.split(':').reduce(function (n, v) { return n * 60 + Number(v); }, 0);
    }
    var result = [];
    text.replace(/\r/g, '').split(/\n\n+/).forEach(function (block) {
      var m = /([\d:.]+) --> ([\d:.]+)[^\n]*\n([\s\S]+)/.exec(block);
      if (m) result.push({ from: time(m[1]), to: time(m[2]), text: m[3].replace(/<[^>]*>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') });
    });
    return result;
  }

  window.createPlayer = function (stage, video, info, base, send, leave, restart) {
    var av = window.webapis && window.webapis.avplay, html, surface, generation = 0;
    var ready = false, paused = false, closed = false, seeking = false, seq = 0, loading, hide, ticker, pulse;
    var position = restart ? 0 : info.position, length = video.duration, tracks = [], audio = 0;
    var subtitles = info.subtitles || [], sub = -1, lines = [], cursor = 0, nativeText = [];
    var url = base + '/media/' + info.ticket + '/video.mp4';
    function node(tag, cls, text) {
      var el = document.createElement(tag);
      el.className = cls;
      el.textContent = text || '';
      return el;
    }
    function clock(t) {
      var seconds = Math.max(0, Math.floor(t));
      function two(x) { return ('0' + x).slice(-2); }
      return Math.floor(seconds / 3600) + ':' + two(Math.floor(seconds / 60) % 60) + ':' + two(seconds % 60);
    }
    document.body.classList.add('watching');
    var panel = node('div', 'transport'), label = node('h2', '', video.title);
    var bar = node('progress', 'timeline'), time = node('div', 'clock');
    var help = node('div', 'controls'), notice = node('div', 'notice', 'Preparando vídeo…');
    var caption = node('div', 'caption');
    [label, bar, time, help, notice].forEach(function (child) { panel.appendChild(child); });
    stage.appendChild(caption);
    stage.appendChild(panel);
    function show(text) {
      clearTimeout(hide);
      panel.classList.remove('fade');
      caption.classList.add('raised');
      notice.textContent = text || '';
      help.textContent = '←  →   10 s      OK   ' + (paused ? 'Reproducir' : 'Pausa') +
        '      ↑   Audio      ↓   Subtítulos      Atrás   Salir';
      if (ready && !paused) hide = setTimeout(function () {
        panel.classList.add('fade');
        caption.classList.remove('raised');
      }, 4000);
    }
    function draw() {
      bar.max = length;
      bar.value = position;
      time.textContent = clock(position) + '  /  ' + clock(length);
      if (cursor && lines[cursor - 1].to > position) cursor = 0;
      while (cursor < lines.length && lines[cursor].to <= position) cursor++;
      var line = lines[cursor], text = line && line.from <= position ? line.text : '';
      if (caption.textContent !== text) caption.textContent = text;
    }
    function sample() {
      if (!ready || seeking) return;
      var next;
      try { next = html ? html.currentTime : av.getCurrentTime() / 1000; } catch (e) { return; }
      if (isFinite(next) && next >= 0) position = Math.min(next, length);
      draw();
    }
    function report(state) {
      send({ ticket: info.ticket, seq: ++seq, position: position, state: state }, function (code) {
        if (closed) return;
        if (code === 401 || code === 409) finish('expired');
        else if (!code || code >= 500) show('No se pudo sincronizar. Reintentando…');
      });
    }
    function heartbeat() {
      if (!ready) return;
      sample();
      report(paused ? 'paused' : 'playing');
    }
    // Los callbacks de prepareAsync y seekTo pueden llegar después de cerrar AVPlay.
    function release() {
      generation++;
      clearTimeout(loading);
      ready = seeking = false;
      if (html) {
        html.onerror = html.onended = html.onloadedmetadata = html.onplaying = html.onwaiting = null;
        html.pause();
        html.removeAttribute('src');
        html.load();
        html = null;
      } else if (av) {
        try { av.stop(); } catch (e) {}
        try { av.close(); } catch (e) {}
      }
      if (surface && surface.parentNode) surface.parentNode.removeChild(surface);
      surface = null;
    }
    function finish(reason) {
      if (closed) return;
      closed = true;
      sample();
      if (reason === 'ended') position = 0;
      else if (!ready && seq === 0) position = info.position;
      if (reason !== 'expired') report(reason === 'ended' ? 'ended' : 'stopped');
      clearTimeout(hide);
      clearInterval(ticker);
      clearInterval(pulse);
      release();
      document.body.classList.remove('watching');
      leave(reason, position);
    }
    function seek(target) {
      if (seeking) return;
      target = Math.max(0, Math.min(target, Math.max(0, length - 0.1)));
      var stamp = generation;
      try {
        if (html) html.currentTime = target;
        else {
          seeking = true;
          av.seekTo(Math.round(target * 1000), function () {
            if (stamp === generation) seeking = false;
          }, function () {
            if (stamp === generation) { seeking = false; show('No se pudo saltar a esa posición.'); }
          });
        }
        position = target;
        draw();
        show();
      } catch (e) { seeking = false; show('Salto no disponible.'); }
    }
    function trackName(track, i) {
      var meta = track.extra_info || {};
      try { if (typeof meta === 'string') meta = JSON.parse(meta); } catch (e) { meta = {}; }
      return track.label || track.language || meta.track_lang || meta.language || 'Pista ' + (i + 1);
    }
    function switchAudio() {
      if (tracks.length < 2) { show(tracks.length ? 'Audio · ' + trackName(tracks[0], 0) : 'Sin pistas de audio alternativas'); return; }
      if (paused && !html) { show('Reanuda el vídeo para cambiar de audio.'); return; }
      var index = (audio + 1) % tracks.length;
      try {
        if (html) {
          for (var i = 0; i < tracks.length; i++) tracks[i].enabled = i === index;
        } else av.setSelectTrack('AUDIO', tracks[index].index);
        audio = index;
        show('Audio · ' + trackName(tracks[index], index));
      } catch (e) { show('Esta pista de audio no está disponible.'); }
    }
    function switchText() {
      var total = subtitles.length + nativeText.length;
      if (!total) { show('No hay subtítulos disponibles.'); return; }
      var next = sub + 1 >= total ? -1 : sub + 1;
      var external = subtitles[next], nativeIndex = next - subtitles.length;
      try {
        if (nativeText.length && html) {
          nativeText.forEach(function (track, i) { track.mode = i === nativeIndex ? 'showing' : 'disabled'; });
        } else if (nativeText.length) {
          if (nativeIndex >= 0) av.setSelectTrack('TEXT', nativeText[nativeIndex].index);
          av.setSilentSubtitle(nativeIndex < 0);
        }
        sub = next;
        lines = external ? cues(external.text) : [];
        cursor = 0;
        draw();
        show('Subtítulos · ' + (external ? external.name : next < 0 ? 'Desactivados' : trackName(nativeText[nativeIndex], next)));
      } catch (e) { show('No se pudo seleccionar la pista de subtítulos.'); }
    }
    function started() {
      clearTimeout(loading);
      ready = true;
      if (position) seek(position);
      draw();
      show();
      report(paused ? 'paused' : 'playing');
    }
    function useHTML() {
      if (closed) return;
      release();
      var stamp = generation;
      tracks = []; nativeText = []; audio = 0;
      html = surface = node('video', 'screen');
      stage.insertBefore(html, caption);
      html.onerror = function () { if (stamp === generation) finish('error'); };
      html.onended = function () { finish('ended'); };
      html.onwaiting = function () { show('Cargando vídeo…'); };
      html.onplaying = function () { show(); };
      html.onloadedmetadata = function () {
        if (stamp !== generation) return;
        if (isFinite(html.duration) && html.duration > 0) length = html.duration;
        tracks = Array.prototype.slice.call(html.audioTracks || []);
        if (!subtitles.length) nativeText = Array.prototype.slice.call(html.textTracks || []);
        started();
        if (!paused) {
          var play = html.play();
          if (play && play.catch) play.catch(function () {
            if (stamp === generation) { paused = true; show('Pulsa OK para reproducir.'); }
          });
        }
      };
      loading = setTimeout(function () { finish('error'); }, 18000);
      html.src = url;
      html.load();
    }
    function open() {
      if (!av) { useHTML(); return; }
      var stamp = generation;
      function fallback() { if (stamp === generation && !closed) useHTML(); }
      try {
        surface = node('object', 'screen');
        surface.type = 'application/avplayer';
        stage.insertBefore(surface, caption);
        av.open(url);
        av.setDisplayRect(0, 0, 1920, 1080);
        try { av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); } catch (e) {}
        try { av.setSilentSubtitle(true); } catch (e) {}
        av.setListener({
          onerror: fallback,
          onstreamcompleted: function () { if (stamp === generation) finish('ended'); },
          onbufferingstart: function () { if (stamp === generation) show('Cargando vídeo…'); },
          onbufferingcomplete: function () { if (stamp === generation) show(); }
        });
        loading = setTimeout(fallback, 15000);
        av.prepareAsync(function () {
          if (stamp !== generation) return;
          try {
            av.play();
            if (stamp !== generation) return;
            try {
              length = av.getDuration() / 1000 || length;
              var all = av.getTotalTrackInfo();
              tracks = all.filter(function (t) { return t.type === 'AUDIO'; });
              if (!subtitles.length) nativeText = all.filter(function (t) { return t.type === 'TEXT'; });
            } catch (e) {}
            started();
          } catch (e) { fallback(); }
        }, fallback);
      } catch (e) { fallback(); }
    }
    function key(code) {
      if ([10009, 27, 8, 413].indexOf(code) !== -1) { finish('stopped'); return; }
      if (!ready) return;
      if (code === 37 || code === 412 || code === 39 || code === 417) {
        sample();
        seek(position + (code === 37 || code === 412 ? -10 : 10));
      } else if (code === 38) switchAudio();
      else if (code === 40) switchText();
      else if ([13, 10252, 415, 19].indexOf(code) !== -1) {
        var pause = code === 19 || (code !== 415 && !paused);
        if (pause !== paused) {
          try {
            var engine = html || av;
            if (pause) engine.pause();
            else {
              var result = engine.play();
              if (result && result.catch) result.catch(function () { if (!closed) finish('error'); });
            }
            paused = pause;
            heartbeat();
          } catch (e) { show('El reproductor está ocupado.'); return; }
        }
        show();
      } else show();
    }
    ticker = setInterval(sample, 250);
    pulse = setInterval(heartbeat, 5000);
    draw();
    open();
    return { key: key, stop: function () { finish('stopped'); } };
  };
}());
