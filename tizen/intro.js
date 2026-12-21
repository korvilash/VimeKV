// Compartido por TV, navegador y gestor. Sin vídeo, fuentes remotas ni bucles de dibujo.
(function () {
  'use strict';
  window.streamIntro = function () {
    if (document.getElementById('ss-opening') ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var layer = document.createElement('div'), timer;
    layer.id = 'ss-opening';
    layer.setAttribute('aria-hidden', 'true');
    function part(parent, tag, text) {
      var node = document.createElement(tag);
      node.textContent = text || '';
      parent.appendChild(node);
      return node;
    }
    var logo = part(layer, 'div'), mark = part(logo, 'span');
    for (var i = 0; i < 5; i++) part(mark, 'b');
    var title = part(logo, 'div','Simple');
    part(title, 'span','Stream');
    function finish(event) {
      if (event && event.type === 'keydown') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      clearTimeout(timer);
      document.removeEventListener('keydown', finish, true);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
    }
    layer.onclick = finish;
    document.addEventListener('keydown', finish, true);
    document.body.appendChild(layer);
    timer = setTimeout(finish, 1660);
  };
}());
