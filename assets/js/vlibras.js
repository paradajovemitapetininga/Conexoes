/* =============================================================================
   vlibras.js — avatar 3D em Libras (VLibras Widget)
   -----------------------------------------------------------------------------
   Ferramenta oficial do Governo Federal para traduzir o conteúdo da página
   para Libras. Documentação: https://www.vlibras.gov.br/doc/widget/

   Como funciona
     • O widget oficial cria o botão flutuante dentro de um shadow DOM, de modo
       que o CSS do site não interfere nele.
     • Para organizá-lo ao lado do UserWay e do WhatsApp, este script injeta
       uma folha de estilo DENTRO do shadow DOM (o shadow root é aberto, então
       isso é possível) reposicionando o botão conforme a largura da tela.
     • O botão do VLibras já vem com aria-label em português e texto alternativo.

   Posições (para não haver sobreposição com as outras ferramentas)
     • Telas largas (≥ 1229px): lateral esquerda, na altura média. A faixa
       lateral fica fora do conteúdo, que tem no máximo 1180px centralizados.
     • Telas menores: canto inferior esquerdo, na mesma linha dos demais
       controles flutuantes, que ficam à direita.

   Disponibilidade
     O script é servido por vlibras.gov.br (que redireciona para o CDN do
     jsDelivr). Se estiver fora do ar, o site continua funcionando: o botão
     simplesmente não aparece.
   ============================================================================= */
(function () {
  'use strict';

  var CONFIG = window.CONEXOES_CONFIG || {};
  var ajustes = CONFIG.vlibras || {};

  if (ajustes.enabled === false) return;

  var ROOT_PATH = ajustes.rootPath || 'https://vlibras.gov.br/app';
  var PERSONALIZATION = ajustes.personalization || 'https://vlibras.gov.br/config/default_logo.json';
  var AVATAR = ajustes.avatar || 'icaro';
  var POSITION = ajustes.position === 'R' ? 'R' : 'L';

  /* Folha de estilo injetada no shadow DOM do widget para organizar a
     posição do botão conforme a largura da tela. */
  var ESTILO_POSICAO = [
    '#vlibras-access { transition: none !important; }',
    '@media (max-width: 1228px) {',
    '  #vlibras-access {',
    '    top: auto !important;',
    '    bottom: 16px !important;',
    '    left: 12px !important;',
    '    right: auto !important;',
    '  }',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  #vlibras-access { transition: none !important; }',
    '}'
  ].join('\n');

  function ajustarPosicao() {
    try {
      var wrapper = document.getElementById('vlibras-access-wrapper');
      if (!wrapper) return false;

      /* Mantém o botão do VLibras dentro da região de atalhos do site
         (regra "region" do axe-core: todo conteúdo dentro de uma landmark). */
      var container = document.getElementById('flutuantes');
      if (container && wrapper.parentNode !== container) {
        container.appendChild(wrapper);
      }

      var raiz = wrapper.shadowRoot;
      if (!raiz) return false;
      if (!raiz.querySelector('style[data-conexoes]')) {
        var estilo = document.createElement('style');
        estilo.setAttribute('data-conexoes', 'posicao');
        estilo.textContent = ESTILO_POSICAO;
        raiz.appendChild(estilo);
      }
      return true;
    } catch (erro) {
      return false;
    }
  }

  function iniciarWidget() {
    if (!window.VLibras || !window.VLibras.Widget) return;
    try {
      new window.VLibras.Widget({
        rootPath: ROOT_PATH,
        personalization: PERSONALIZATION,
        avatar: AVATAR,
        position: POSITION
      });
    } catch (erro) {
      console.warn('VLibras: falha ao iniciar o widget.', erro);
    }
    ajustarPosicao();
    /* O botão é criado pelo script oficial; tentamos ajustar assim que ele
       existir. */
    var tentativas = 0;
    var intervalo = window.setInterval(function () {
      if (ajustarPosicao() || tentativas > 20) {
        window.clearInterval(intervalo);
      }
      tentativas += 1;
    }, 250);
  }

  function carregar() {
    var script = document.createElement('script');
    script.src = ROOT_PATH + '/vlibras-plugin.js';
    script.async = true;
    script.onload = iniciarWidget;
    script.onerror = function () {
      console.warn('VLibras indisponível. O site continua funcionando normalmente.');
    };
    (document.body || document.head).appendChild(script);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', carregar);
  } else {
    carregar();
  }
})();
