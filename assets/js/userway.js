/* =============================================================================
   userway.js — carrega o UserWay Accessibility Widget
   -----------------------------------------------------------------------------
   O UserWay é um serviço de terceiros (organização de acessibilidade dos EUA).
   O script é carregado apenas quando existe um código de conta válido gerado
   para o domínio oficial — nunca é instalado um placeholder em produção.

   Como obter o código
     1. https://userway.org/code/ → informe o e-mail da conta institucional que
        gerencia o domínio e siga as instruções.
     2. Ou entre em https://manage.userway.org → Embed Code → copie o código.
     3. Cole o identificador em assets/js/site-config.js → userway.clientId.

   Documentação
     • Instalação e opções do script: https://help.userway.org
     • Comparativo de planos (gratuito x pago): https://userway.org/compare/

   Privacidade e desempenho (LGPD)
     • O widget roda em um servidor de terceiros e pode usar cookies próprios.
       Informe os visitantes na política de privacidade do site.
     • O script é assíncrono e não bloqueia a renderização: se o servidor do
       UserWay estiver fora do ar, o site continua funcionando normalmente.
     • O código do UserWay só deve ser gerado para o domínio em produção
       (conexoes-polo1.vercel.app). Códigos de homologação abrem a versão
       gratuita ou não sincronizam com o painel.
   ============================================================================= */
(function () {
  'use strict';

  var CONFIG = window.CONEXOES_CONFIG || {};
  var ajustes = CONFIG.userway || {};
  var clientId = String(ajustes.clientId || '').trim();

  /* Sem código válido: não carregamos nada. O painel nativo de
     acessibilidade (assets/js/acessibilidade.js) continua disponível. */
  if (!clientId || clientId.indexOf('COLOQUE') !== -1 || clientId.indexOf('SEU_') !== -1) {
    console.info('UserWay: nenhum código de conta configurado em assets/js/site-config.js. O widget não será carregado.');
    return;
  }

  var posicoes = {
    1: 'topo-direita', 2: 'meio-direita', 3: 'baixo-direita', 4: 'baixo-centro',
    5: 'baixo-esquerda', 6: 'meio-esquerda', 7: 'topo-esquerda', 8: 'topo-centro'
  };

  function instalar() {
    var s = document.createElement('script');
    s.setAttribute('data-position', String(ajustes.position || 3));
    s.setAttribute('data-size', ajustes.size || 'large');
    s.setAttribute('data-language', ajustes.language || 'pt');
    if (ajustes.color) s.setAttribute('data-color', ajustes.color);
    if (ajustes.type) s.setAttribute('data-type', String(ajustes.type));
    if (ajustes.statementText) s.setAttribute('data-statement_text', ajustes.statementText);
    if (ajustes.statementUrl) s.setAttribute('data-statement_url', ajustes.statementUrl);
    s.setAttribute('data-mobile', ajustes.mobile === false ? 'false' : 'true');
    s.setAttribute('data-account', clientId);
    s.setAttribute('src', 'https://cdn.userway.org/widget.js');
    s.async = true;
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('title', 'Acessibilidade');

    (document.body || document.head).appendChild(s);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', instalar);
  } else {
    instalar();
  }

  console.info('UserWay carregado na posição ' + (posicoes[ajustes.position] || 'baixo-direita') + '.');
})();
