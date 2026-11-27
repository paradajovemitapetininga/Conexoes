/* =============================================================================
   whatsapp.js — botão flutuante do WhatsApp
   -----------------------------------------------------------------------------
   Atalho para o atendimento do Conexões Polo 1. Fica no canto inferior
   direito, 84px acima da borda — acima do botão do UserWay, para que as duas
   ferramentas nunca fiquem sobrepostas.

   O número e a mensagem de greeting ficam em assets/js/site-config.js.
   ============================================================================= */
(function () {
  'use strict';

  var CONFIG = window.CONEXOES_CONFIG || {};
  var ajustes = CONFIG.whatsapp || {};

  var numero = String(ajustes.numero || '').replace(/\D/g, '');
  if (!numero) return;

  function montar() {
    if (document.querySelector('.flutuante-whatsapp')) return;

    var link = document.createElement('a');
    link.className = 'flutuante-whatsapp';
    link.href = 'https://wa.me/' + numero + (ajustes.mensagem ? '?text=' + encodeURIComponent(ajustes.mensagem) : '');
    /* O nome acessível precisa conter o texto visível (WCAG 2.5.3). */
    link.setAttribute('aria-label', 'Falar no WhatsApp com o Conexões Polo 1');
    link.setAttribute('rel', 'noopener noreferrer');
    link.target = '_blank';

    link.innerHTML = [
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">',
      '  <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.02h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.16 8.16 0 0 1-1.25-4.35c0-4.54 3.7-8.23 8.25-8.23 2.2 0 4.27.86 5.83 2.42a8.19 8.19 0 0 1 2.41 5.82c0 4.54-3.7 8.2-8.25 8.2Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.8-.23-.09-.39-.13-.56.12-.16.25-.64.8-.78.97-.15.16-.29.18-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.44.13-.15.17-.25.25-.42.09-.16.04-.31-.02-.44-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.41-.56-.42h-.48c-.16 0-.42.06-.64.31-.22.25-.84.82-.84 2 0 1.18.86 2.32.98 2.48.12.16 1.69 2.58 4.1 3.62.57.25 1.02.39 1.37.5.58.18 1.1.16 1.51.1.46-.07 1.42-.58 1.62-1.15.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.47-.28Z"/>',
      '</svg>',
      '<span class="flutuante-whatsapp__texto">Falar no WhatsApp</span>'
    ].join('\n');

    var container = document.getElementById('flutuantes');
    (container || document.body).appendChild(link);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', montar);
  } else {
    montar();
  }
})();
