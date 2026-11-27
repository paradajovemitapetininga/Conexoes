/* =============================================================================
   acessibilidade.js — preferências de acessibilidade do Conexões Polo 1
   -----------------------------------------------------------------------------
   Painel próprio com os recursos que o visitante pode controlar sem depender
   de serviço externo. Complementa o UserWay (barra flutuante) e o VLibras.

   Como funciona
     • As preferências ficam em localStorage (chave "conexoes-acessibilidade").
     • Elas são aplicadas no elemento <html> como atributos data-*, e o CSS
       (assets/css/acessibilidade.css) traduz cada estado em regras visuais.
     • O script é carregado no <head> para que a preferência já valha no
       primeiro desenho da página (sem "piscar" o texto grande).

   Complementaridade com o UserWay
     O UserWay já oferece tamanho de texto, contraste, fonte para dislexia e
     pausa de animações. O painel nativo cobre o mesmo terreno de forma
     previsível e offline. Se a instituição contratar o plano Pro e quiser
     usar apenas o widget, basta desativar o painel em
     assets/js/site-config.js (acessibilidade.painelNativo = false).
   ============================================================================= */
(function () {
  'use strict';

  var CONFIG = window.CONEXOES_CONFIG || {};
  var CHAVE = 'conexoes-acessibilidade';

  var PADRAO = {
    texto: 1,
    espacoLinha: false,
    espacoLetra: false,
    altoContraste: false,
    modoLeitura: false,
    semMovimento: false,
    linksDestacados: false,
    fonteDislexia: false
  };

  var TEXTO_ROTULOS = { 1: 'Normal', 2: 'Grande', 3: 'Muito grande' };

  function lerPreferencias() {
    var prefs = {};
    try {
      var salvo = JSON.parse(localStorage.getItem(CHAVE) || '{}');
      if (salvo && typeof salvo === 'object') {
        Object.keys(PADRAO).forEach(function (chave) {
          if (Object.prototype.hasOwnProperty.call(salvo, chave)) prefs[chave] = salvo[chave];
        });
      }
    } catch (erro) {
      console.warn('Preferências de acessibilidade ilegíveis:', erro);
    }
    var merged = {};
    Object.keys(PADRAO).forEach(function (chave) {
      merged[chave] = prefs[chave] === undefined ? PADRAO[chave] : prefs[chave];
    });
    return merged;
  }

  function salvarPreferencias(prefs) {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(prefs));
    } catch (erro) {
      console.warn('Não foi possível salvar as preferências:', erro);
    }
  }

  function aplicar(prefs) {
    var html = document.documentElement;
    html.setAttribute('data-texto', String(prefs.texto));
    html.setAttribute('data-espaco-linha', prefs.espacoLinha ? 'sim' : 'nao');
    html.setAttribute('data-espaco-letra', prefs.espacoLetra ? 'sim' : 'nao');
    html.setAttribute('data-alto-contraste', prefs.altoContraste ? 'sim' : 'nao');
    html.setAttribute('data-modo-leitura', prefs.modoLeitura ? 'sim' : 'nao');
    html.setAttribute('data-sem-movimento', prefs.semMovimento ? 'sim' : 'nao');
    html.setAttribute('data-links-destacados', prefs.linksDestacados ? 'sim' : 'nao');
    html.setAttribute('data-fonte-dislexia', prefs.fonteDislexia ? 'sim' : 'nao');
  }

  var prefs = lerPreferencias();

  /* O sistema pode pedir mais movimento ou mais contraste do que o visitante
     escolheu; nesses casos o pedido do sistema vence. */
  var consultaMovimento = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (consultaMovimento && consultaMovimento.matches) prefs.semMovimento = true;

  aplicar(prefs);

  /* API pública para outros scripts (e para os testes automatizados). */
  window.acessibilidade = {
    obter: function () { return Object.assign({}, prefs); },
    definir: function (novas) {
      prefs = Object.assign({}, prefs, novas || {});
      salvarPreferencias(prefs);
      aplicar(prefs);
      sincronizarControles();
      return prefs;
    },
    restaurar: function () {
      prefs = Object.assign({}, PADRAO);
      salvarPreferencias(prefs);
      aplicar(prefs);
      sincronizarControles();
      return prefs;
    }
  };

  /* ------------------------------------------------------------------------
     Montagem do painel (após o DOM existir)
     ------------------------------------------------------------------------ */
  function criarPainel() {
    if (!CONFIG.acessibilidade || CONFIG.acessibilidade.painelNativo === false) return null;
    if (document.getElementById('painel-acessibilidade')) return document.getElementById('painel-acessibilidade');

    var dialogo = document.createElement('dialog');
    dialogo.id = 'painel-acessibilidade';
    dialogo.className = 'a11y-painel';
    dialogo.setAttribute('aria-labelledby', 'painel-acessibilidade-titulo');

    dialogo.innerHTML = [
      '<div class="a11y-painel__cabecalho">',
      '  <div>',
      '    <h2 id="painel-acessibilidade-titulo">Preferências de acessibilidade</h2>',
      '    <p>Escolha como prefere ler o site. As escolhas ficam salvas neste navegador.</p>',
      '  </div>',
      '  <button type="button" class="a11y-painel__fechar" data-fechar aria-label="Fechar preferências de acessibilidade">&times;</button>',
      '</div>',
      '<div class="a11y-painel__corpo">',
      '  <section class="a11y-grupo">',
      '    <h3 class="a11y-grupo__titulo">Tamanho do texto</h3>',
      '    <div class="a11y-grupo-botoes" role="group" aria-label="Tamanho do texto">',
      '      <button type="button" data-texto="1" aria-pressed="true">A<span class="sr-only"> — tamanho normal</span></button>',
      '      <button type="button" data-texto="2" aria-pressed="false">A<span class="sr-only"> — tamanho grande</span></button>',
      '      <button type="button" data-texto="3" aria-pressed="false">A<span class="sr-only"> — tamanho muito grande</span></button>',
      '    </div>',
      '  </section>',
      '  <section class="a11y-grupo">',
      '    <h3 class="a11y-grupo__titulo">Leitura</h3>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Linhas mais espaçadas</strong><small>Aumenta o espaço entre as linhas de texto.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="espacoLinha"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Linhas mais espaçadas</span></label>',
      '    </div>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Letras e palavras mais afastadas</strong><small>Ajuda na leitura de textos longos.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="espacoLetra"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Letras e palavras mais afastadas</span></label>',
      '    </div>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Fonte de leitura ampliada</strong><small>Letras mais largas, mais fáceis de distinguir.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="fonteDislexia"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Fonte de leitura ampliada</span></label>',
      '    </div>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Modo de leitura</strong><small>Esconde imagens e amplia o texto, deixando o conteúdo mais direto.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="modoLeitura"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Modo de leitura</span></label>',
      '    </div>',
      '  </section>',
      '  <section class="a11y-grupo">',
      '    <h3 class="a11y-grupo__titulo">Visão e movimento</h3>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Alto contraste</strong><small>Fundo preto e texto branco, com bordas reforçadas.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="altoContraste"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Alto contraste</span></label>',
      '    </div>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Destacar links e botões</strong><small>Deixa mais evidente onde é possível clicar.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="linksDestacados"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Destacar links e botões</span></label>',
      '    </div>',
      '    <div class="a11y-opcao">',
      '      <span class="a11y-opcao__texto"><strong>Reduzir movimento</strong><small>Desliga animações e transições do site.</small></span>',
      '      <label class="a11y-switch"><input type="checkbox" data-opcao="semMovimento"><span class="a11y-switch__trilho" aria-hidden="true"></span><span class="sr-only">Reduzir movimento</span></label>',
      '    </div>',
      '  </section>',
      '</div>',
      '<div class="a11y-painel__rodape">',
      '  <button type="button" class="a11y-botao" data-restaurar>Restaurar padrões</button>',
      '  <button type="button" class="a11y-botao a11y-botao--primario" data-fechar>Fechar</button>',
      '</div>'
    ].join('\n');

    document.body.appendChild(dialogo);
    return dialogo;
  }

  function sincronizarControles() {
    var dialogo = document.getElementById('painel-acessibilidade');
    if (!dialogo) return;
    dialogo.querySelectorAll('[data-texto]').forEach(function (botao) {
      var ativo = Number(botao.getAttribute('data-texto')) === Number(prefs.texto);
      botao.setAttribute('aria-pressed', ativo ? 'true' : 'false');
    });
    dialogo.querySelectorAll('[data-opcao]').forEach(function (campo) {
      campo.checked = Boolean(prefs[campo.getAttribute('data-opcao')]);
    });
  }

  function iniciar() {
    var botao = document.getElementById('botao-acessibilidade');
    var dialogo = criarPainel();
    if (!botao || !dialogo) return;

    sincronizarControles();

    botao.addEventListener('click', function () {
      if (typeof dialogo.showModal === 'function') {
        dialogo.showModal();
      } else {
        dialogo.setAttribute('open', 'open');
      }
      var primeiro = dialogo.querySelector('[data-texto="1"], [data-texto="2"], [data-texto="3"]');
      if (primeiro) primeiro.focus();
    });

    dialogo.querySelectorAll('[data-fechar]').forEach(function (botaoFechar) {
      botaoFechar.addEventListener('click', function () {
        dialogo.close();
        botao.focus();
      });
    });

    /* Escape fecha o diálogo (comportamento nativo do <dialog>). */
    dialogo.addEventListener('close', function () {
      if (document.activeElement !== botao) botao.focus();
    });

    dialogo.querySelectorAll('[data-texto]').forEach(function (botaoTexto) {
      botaoTexto.addEventListener('click', function () {
        var valor = Number(botaoTexto.getAttribute('data-texto'));
        window.acessibilidade.definir({ texto: valor });
        /* Anúncio curto para leitores de tela. */
        announce('Tamanho do texto: ' + (TEXTO_ROTULOS[valor] || 'personalizado') + '.');
      });
    });

    dialogo.querySelectorAll('[data-opcao]').forEach(function (campo) {
      campo.addEventListener('change', function () {
        var alteracao = {};
        alteracao[campo.getAttribute('data-opcao')] = campo.checked;
        window.acessibilidade.definir(alteracao);
      });
    });

    var restaurar = dialogo.querySelector('[data-restaurar]');
    if (restaurar) {
      restaurar.addEventListener('click', function () {
        window.acessibilidade.restaurar();
        announce('Preferências restauradas para o padrão.');
      });
    }
  }

  /* Região de anúncio para leitores de tela. */
  var announceRegion = null;
  function announce(mensagem) {
    if (!announceRegion) {
      announceRegion = document.createElement('div');
      announceRegion.className = 'sr-only';
      announceRegion.setAttribute('role', 'status');
      announceRegion.setAttribute('aria-live', 'polite');
      document.body.appendChild(announceRegion);
    }
    announceRegion.textContent = mensagem;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
