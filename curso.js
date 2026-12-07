/* =============================================================================
   curso.js — página individual de curso (curso.html?c=<slug>)
   -----------------------------------------------------------------------------
   Lê o parâmetro "c", localiza o curso em `oficinas` (a fonte principal) e monta a
   página com os horários ligados a ele, se existirem.

   Dois formatos de página, decididos pelo dado do banco (exige_agendamento):
     • Curso regular: mostra a grade "Dias e Horários" (manhã/tarde/noite,
       dia, início/término, quadro de vagas e professor).
     • Curso que funciona mediante agendamento: no lugar da grade aparece a
       seção "Como participar?" com o botão grande de agendamento pelo
       WhatsApp.

   Todo o conteúdo vem do banco: o texto cadastrado no painel é o que a
   instituição publica. Não há mais arquivo editorial no site e nenhum nome
   de curso é tratado de forma especial no código.

   Contraste: as cores de cada curso são escurecidas até atingir a razão
   mínima do WCAG 2.2 AA (4.5:1) — assim o texto branco das etiquetas e o
   sobretítulo continuam legíveis em qualquer cor de destaque.
   ============================================================================= */
(function () {
  'use strict';

  var ORDEM_PERIODOS = ['manhã', 'tarde', 'noite'];
  var parametros = new URLSearchParams(window.location.search);
  var alvo = (parametros.get('c') || '').trim().toLowerCase();

  var elemento = function (id) { return document.querySelector('#' + id); };

  /* Ícone oficial do WhatsApp (marca registrada), em SVG inline. */
  var ICONE_WHATSAPP =
    '<svg class="botao-whatsapp-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.465 3.488"/>' +
    '</svg>';

  function mostrarNaoEncontrado() {
    elemento('curso').hidden = true;
    elemento('curso-inexistente').hidden = false;
    document.title = 'Curso não encontrado — Conexões Polo 1';
  }

  /* Falha de conexão, permissão, migration pendente ou consulta: mensagem
     específica, sem confundir com "curso não encontrado". */
  function mostrarFalha(mensagem) {
    var bloco = elemento('curso-inexistente');
    elemento('curso').hidden = true;
    bloco.querySelector('h1').textContent = 'Não foi possível carregar o curso';
    bloco.querySelector('p').textContent = mensagem;
    bloco.hidden = false;
    document.title = 'Erro ao carregar o curso — Conexões Polo 1';
  }

  /* Agrupa os horários do curso por período, mantendo a ordem manhã/tarde/noite. */
  function agruparPorPeriodo(horarios) {
    var grupos = new Map();
    horarios.forEach(function (horario) {
      var periodo = String(horario.period || '').toLowerCase();
      if (!grupos.has(periodo)) grupos.set(periodo, []);
      grupos.get(periodo).push(horario);
    });
    return Array.from(grupos.entries())
      .sort(function (a, b) {
        var ia = ORDEM_PERIODOS.indexOf(a[0]);
        var ib = ORDEM_PERIODOS.indexOf(b[0]);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      })
      .map(function (par) { return { periodo: par[0], itens: par[1] }; });
  }

  var rotuloPeriodo = function (periodo) {
    var texto = String(periodo || '').trim();
    if (!texto) return 'Horário';
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  };

  function cartaoHorario(horario) {
    var partes = ['<p><strong>Dia:</strong> ' + escapeHtml(horario.day) + '</p>'];
    if (horario.time) partes.push('<p><strong>Horário:</strong> ' + escapeHtml(horario.time) + '</p>');
    if (horario.faixaEtaria) partes.push('<p><strong>Faixa etária:</strong> ' + escapeHtml(horario.faixaEtaria) + '</p>');
    if (horario.observacao) partes.push('<p><strong>Observação:</strong> ' + escapeHtml(horario.observacao) + '</p>');
    return '<div class="curso-painel-card">' + partes.join('') + '</div>';
  }

  function cartaoVaga(horario) {
    var status = statusFor(horario);
    var periodo = String(horario.period || '').toLowerCase();
    var rotuloStatus = status === DEFAULT_STATUS && periodo
      ? status + ' pela ' + periodo
      : status;
    var professor = horario.instructor && horario.instructor !== '—'
      ? '<p><strong>Professor:</strong> ' + escapeHtml(horario.instructor) + '</p>'
      : '';
    return '<div class="curso-painel-card"><p>' + escapeHtml(rotuloStatus) + '</p>' + professor + '</div>';
  }

  function painel(classes, rotulo, fundo, destaque, conteudo) {
    return '<div class="curso-painel ' + classes + '" style="--painel-fundo:' + fundo + ';--painel-destaque:' + destaque + '">' +
      '<span class="curso-painel-pill">' + escapeHtml(rotulo) + '</span>' +
      '<div class="curso-painel-corpo">' + conteudo + '</div>' +
    '</div>';
  }

  function montarPaineis(horarios, cores) {
    var grupos = agruparPorPeriodo(horarios);
    var colunaPeriodos = grupos.map(function (grupo) {
      return painel('curso-painel-periodo', rotuloPeriodo(grupo.periodo), cores.periodo, cores.destaque,
        grupo.itens.map(cartaoHorario).join(''));
    }).join('');

    var colunaVagas = painel('curso-painel-vagas', 'Vagas', cores.vagas, cores.vagasDestaque,
      horarios.map(cartaoVaga).join(''));

    return '<div class="curso-painel-coluna">' + colunaPeriodos + '</div>' +
           '<div class="curso-painel-coluna">' + colunaVagas + '</div>';
  }

  /* Mensagem de abertura do WhatsApp. O nome do curso entra no lugar do
     nome do curso; o número vem só da configuração central. */
  function mensagemAgendamento(nomeDoCurso) {
    return 'Olá! Gostaria de obter informações e agendar uma atividade do curso de ' + nomeDoCurso +
      '. Poderiam me orientar sobre a disponibilidade de horários?';
  }

  /* Prepara o botão de agendamento pelo WhatsApp.
     O ícone e o texto já estão no HTML (curso.html): o JavaScript só troca o
     endereço e o rótulo. Assim o botão nunca aparece como um retângulo
     verde vazio, mesmo se este arquivo demorar a carregar. */
  function botaoWhatsapp(nomeDoCurso, id, rotulo) {
    var link = elemento(id);
    if (!link) return;
    link.href = urlWhatsapp(mensagemAgendamento(nomeDoCurso));
    link.setAttribute('aria-label', 'Agendar pelo WhatsApp o curso ' + nomeDoCurso);
    var texto = link.querySelector('span');
    if (texto && rotulo) texto.textContent = rotulo;
  }

  function render(curso) {
    var horarios = curso.horarios;
    var titulo = curso.name;

    /* Sobretítulo no estilo do template: a primeira palavra do nome do curso. */
    var palavras = String(titulo).trim().split(/\s+/);
    var sobretitulo = palavras.length > 1 ? palavras[0] : '';
    var elementoSobretitulo = elemento('curso-sobretitulo');
    elementoSobretitulo.textContent = sobretitulo;
    elementoSobretitulo.hidden = !sobretitulo;

    elemento('curso-categoria').textContent = curso.category || '';
    elemento('curso-categoria').hidden = !curso.category;
    elemento('curso-titulo').textContent = titulo;
    elemento('curso').classList.toggle('curso-com-imagem', Boolean(curso.imagemUrl));

    /* Texto do curso: o que está no banco (painel). */
    var texto = elemento('curso-texto');
    if (curso.descricao) {
      texto.textContent = curso.descricao;
      texto.hidden = false;
    } else {
      texto.textContent = '';
      texto.hidden = true;
    }

    /* Ficha do curso: só aparece o que o painel preencheu. */
    var ficha = [
      ['curso-ficha-publico', 'curso-publico', curso.publico],
      ['curso-ficha-faixa', 'curso-faixa', curso.faixaEtaria],
      ['curso-ficha-objetivos', 'curso-objetivos', curso.objetivos],
      ['curso-ficha-professor', 'curso-professor', professoresDoCurso(horarios).join(', ')],
      ['curso-ficha-diferencial', 'curso-diferencial', curso.diferencial],
      ['curso-ficha-levar', 'curso-levar', curso.oQueLevar],
      ['curso-ficha-orientacoes', 'curso-orientacoes', curso.orientacoes]
    ];
    ficha.forEach(function (item) {
      var bloco = elemento(item[0]);
      var valor = elemento(item[1]);
      var preenchido = Boolean(item[2] && String(item[2]).trim());
      if (preenchido) valor.textContent = item[2];
      bloco.hidden = !preenchido;
    });
    elemento('curso-ficha').hidden = !ficha.some(function (item) { return Boolean(item[2] && String(item[2]).trim()); });

    /* Imagem principal: vem do Storage, com a "?v=" de atualização para
       trocar a foto sem apagar o cache à mão. */
    var blocoFoto = elemento('curso-foto-bloco');
    var foto = elemento('curso-foto');
    if (curso.imagemUrl) {
      foto.src = curso.imagemUrl;
      foto.alt = curso.imagemAlt || '';
      blocoFoto.hidden = false;
    } else {
      foto.removeAttribute('src');
      blocoFoto.hidden = true;
    }

    /* Cores: garantem contraste mínimo (WCAG 2.2 AA) entre o texto branco das
       etiquetas e o fundo colorido, e entre o sobretítulo e o branco do cartão. */
    var cores = {
      destaque: curso.cores.destaque || '#0d4d70',
      periodo: curso.cores.periodo || '#dfe7ec',
      vagas: curso.cores.vagas || '#c9d3da',
      vagasDestaque: curso.cores.vagasDestaque || '#0d4d70'
    };
    var destaqueSeguro = corComContrasteSeguro(cores.destaque, '#ffffff', 4.5);
    var vagasDestaqueSeguro = corComContrasteSeguro(cores.vagasDestaque, '#ffffff', 4.5);

    elemento('curso').style.setProperty('--destaque-curso', destaqueSeguro);

    /* O que decide o formato da página é o dado do banco. */
    var agendamento = curso.exigeAgendamento;
    var blocoAgendamento = elemento('curso-agendamento');
    var blocoAgendamentoTopo = elemento('curso-agendamento-topo');
    var blocoHorarios = elemento('curso-horarios');

    if (agendamento) {
      if (blocoHorarios) blocoHorarios.hidden = true;
      if (blocoAgendamento) blocoAgendamento.hidden = false;
      if (blocoAgendamentoTopo) blocoAgendamentoTopo.hidden = false;
      elemento('curso-participar-texto').textContent = MENSAGEM_AGENDAMENTO;
      /* O botão fica perto do título e de novo na seção "Como participar?".
         Não há uma segunda cópia no fim da página: ali ele apareceria
          colado no de cima, parecendo um erro. */
      botaoWhatsapp(titulo, 'curso-whatsapp', 'AGENDAR PELO WHATSAPP');
      botaoWhatsapp(titulo, 'curso-whatsapp-topo', 'Entrar em contato');
    } else {
      if (blocoHorarios) blocoHorarios.hidden = false;
      if (blocoAgendamento) blocoAgendamento.hidden = true;
      if (blocoAgendamentoTopo) blocoAgendamentoTopo.hidden = true;
      elemento('curso-paineis').innerHTML = horarios.length
        ? montarPaineis(horarios, {
            destaque: destaqueSeguro,
            periodo: cores.periodo,
            vagas: cores.vagas,
            vagasDestaque: vagasDestaqueSeguro
          })
        : '<p class="curso-aviso">' + escapeHtml(MENSAGEM_SEM_HORARIOS) + '</p>';
    }

    elemento('curso').hidden = false;
    elemento('curso-inexistente').hidden = true;
    document.title = titulo + ' — Conexões Polo 1';
  }

  async function iniciar() {
    if (!alvo) {
      mostrarNaoEncontrado();
      return;
    }

    var resultado = await buscarCurso(alvo);
    if (resultado.estado !== 'ok' && resultado.estado !== 'vazio') {
      mostrarFalha(resultado.mensagem);
      return;
    }
    if (!resultado.curso) {
      mostrarNaoEncontrado();
      return;
    }
    render(resultado.curso);
  }

  /* Menu mobile (mesmo comportamento da página inicial). */
  var botaoMenu = document.querySelector('.menu-toggle');
  if (botaoMenu) {
    botaoMenu.addEventListener('click', function () {
      var nav = document.querySelector('#site-nav');
      var aberto = nav.classList.toggle('is-open');
      botaoMenu.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    });
    document.querySelectorAll('.site-nav a').forEach(function (link) {
      link.addEventListener('click', function () {
        var nav = document.querySelector('#site-nav');
        nav.classList.remove('is-open');
        botaoMenu.setAttribute('aria-expanded', 'false');
      });
    });
  }

  iniciar();
})();
