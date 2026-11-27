/* =============================================================================
   curso.js — página individual de curso (curso.html?c=<slug>)
   -----------------------------------------------------------------------------
   Lê o parâmetro "c", agrupa todos os horários reais daquele curso e monta a
   página. Cursos que têm template em curso-conteudo.js ganham foto, texto e
   cores; os demais mostram apenas os dados que existem no banco (inclusive
   cursos cadastrados pelo painel, que ainda não têm template).

   Quando o painel altera a descrição de um curso, a descrição do banco tem
   prioridade sobre o texto editorial do site: o texto cadastrado é o que a
   instituição veröffentlicht.

   Contraste: as cores de cada template são escurecidas até atingir a razão
   mínima do WCAG 2.2 AA (4.5:1) — assim o texto branco das etiquetas e o
   sobretítulo continuam legíveis em qualquer cor de destaque.
   ============================================================================= */
(function () {
  'use strict';

  var ORDEM_PERIODOS = ['manhã', 'tarde', 'noite'];
  var parametros = new URLSearchParams(window.location.search);
  var alvo = (parametros.get('c') || '').trim().toLowerCase();

  var elemento = function (id) { return document.querySelector('#' + id); };

  function mostrarNaoEncontrado() {
    elemento('curso').hidden = true;
    elemento('curso-inexistente').hidden = false;
    document.title = 'Curso não encontrado — Conexões Polo 1';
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
    if (horario.age) partes.push('<p><strong>Faixa etária:</strong> ' + escapeHtml(horario.age) + '</p>');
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

  function render(horarios, conteudo) {
    var primeiro = horarios[0];
    var nome = primeiro.name;
    var titulo = (conteudo && conteudo.titulo) || nome;

    /* Sobretítulo no estilo do template: a primeira palavra do nome do curso. */
    var palavras = String(titulo).trim().split(/\s+/);
    var sobretitulo = palavras.length > 1 ? palavras[0] : '';
    var elementoSobretitulo = elemento('curso-sobretitulo');
    elementoSobretitulo.textContent = sobretitulo;
    elementoSobretitulo.hidden = !sobretitulo;

    elemento('curso-categoria').textContent = primeiro.category || '';
    elemento('curso-categoria').hidden = !primeiro.category;
    elemento('curso-titulo').textContent = titulo;
    elemento('curso').classList.toggle('curso-com-template', Boolean(conteudo && conteudo.imagem));

    /* Texto do curso: o que está no banco (painel) tem prioridade sobre o
       texto editorial do site. */
    var texto = elemento('curso-texto');
    var descricao = (horarios.find(function (h) { return h.descricao; }) || {}).descricao;
    if (descricao) {
      texto.textContent = descricao;
      texto.hidden = false;
    } else if (conteudo && conteudo.texto) {
      texto.textContent = conteudo.texto;
      texto.hidden = false;
    } else {
      texto.textContent = '';
      texto.hidden = true;
    }

    /* Ficha do curso: público, professor, destaque e o que levar (quando houver). */
    var ficha = [
      ['curso-ficha-publico', 'curso-publico', conteudo && conteudo.publico],
      ['curso-ficha-professor', 'curso-professor', conteudo && conteudo.professor],
      ['curso-ficha-diferencial', 'curso-diferencial', conteudo && conteudo.diferencial],
      ['curso-ficha-levar', 'curso-levar', conteudo && conteudo.o_que_levar]
    ];
    ficha.forEach(function (item) {
      var bloco = elemento(item[0]);
      var valor = elemento(item[1]);
      var preenchido = Boolean(item[2] && String(item[2]).trim());
      if (preenchido) valor.textContent = item[2];
      bloco.hidden = !preenchido;
    });
    elemento('curso-ficha').hidden = !ficha.some(function (item) { return Boolean(item[2] && String(item[2]).trim()); });

    var blocoFoto = elemento('curso-foto-bloco');
    var foto = elemento('curso-foto');
    if (conteudo && conteudo.imagem) {
      foto.src = conteudo.imagem;
      foto.alt = conteudo.alt || '';
      blocoFoto.hidden = false;
    } else {
      foto.removeAttribute('src');
      blocoFoto.hidden = true;
    }

    /* Cores: garante contraste mínimo (WCAG 2.2 AA) entre o texto branco das
       etiquetas e o fundo colorido, e entre o sobretítulo e o branco do cartão. */
    var cores = (conteudo && conteudo.cores) || {
      destaque: '#0d4d70', periodo: '#dfe7ec', vagas: '#c9d3da', vagasDestaque: '#0d4d70'
    };
    var destaqueSeguro = corComContrasteSeguro(cores.destaque, '#ffffff', 4.5);
    var vagasDestaqueSeguro = corComContrasteSeguro(cores.vagasDestaque, '#ffffff', 4.5);

    elemento('curso').style.setProperty('--destaque-curso', destaqueSeguro);
    elemento('curso-paineis').innerHTML = montarPaineis(horarios, {
      destaque: destaqueSeguro,
      periodo: cores.periodo,
      vagas: cores.vagas,
      vagasDestaque: vagasDestaqueSeguro
    });

    elemento('curso').hidden = false;
    elemento('curso-inexistente').hidden = true;
    document.title = titulo + ' — Conexões Polo 1';
  }

  async function iniciar() {
    if (!alvo) {
      mostrarNaoEncontrado();
      return;
    }
    var resultado;
    try {
      resultado = await buscarHorarios();
    } catch (erro) {
      console.error('Falha ao buscar horários do Supabase:', erro);
      resultado = { cursos: courses, origem: 'local', aviso: '' };
    }

    var horarios = (resultado.cursos || []).filter(function (curso) {
      return courseSlug(curso) === alvo || courseSlug(curso.name) === alvo;
    });
    if (!horarios.length) {
      mostrarNaoEncontrado();
      return;
    }

    if (resultado.origem === 'local') console.info('Catálogo de referência local em uso:', resultado.aviso);
    render(horarios, buscarConteudoCurso(alvo));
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
