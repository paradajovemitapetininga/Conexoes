/* =============================================================================
   app.js — catálogo público de cursos
   -----------------------------------------------------------------------------
   Lê o catálogo no Supabase (dados.js → buscarCatalogo) e mostra UM CARTÃO
   POR CURSO. O banco é a fonte de verdade: um curso publicado aparece mesmo
   sem nenhuma turma cadastrada, e os cursos que funcionam mediante
   agendamento entram no MESMO catálogo — não existe mais uma seção separada.

   Filtros
     • O filtro de período e de dia selecionam TURMAS. Um curso aparece
       quando tem pelo menos uma turma que combina com o filtro.
     • Curso sem nenhuma turma NUNCA some por causa do filtro: ele continua
       visível com a mensagem de consulta à unidade. Só a busca por texto
       consegue escondê-lo.

   Acessibilidade
     • O número de resultados é anunciado por uma região de status (aria-live),
       em vez de anunciar o catálogo inteiro a cada tecla digitada.
     • O filtro ativo é marcado com aria-pressed.
     • Cada link "Saiba mais" ganha um texto invisível com o nome do curso,
       para que o destino do link fique claro fora do contexto do cartão.
     • Toda a navegação funciona pelo teclado.
   ============================================================================= */
(function () {
  'use strict';

  var WEEK_DAYS = [
    {value:'segunda-feira',label:'Segunda-feira',key:'segunda'},
    {value:'terça-feira',label:'Terça-feira',key:'terca'},
    {value:'quarta-feira',label:'Quarta-feira',key:'quarta'},
    {value:'quinta-feira',label:'Quinta-feira',key:'quinta'},
    {value:'sexta-feira',label:'Sexta-feira',key:'sexta'}
  ];
  var DAY_KEY_BY_VALUE = {};
  WEEK_DAYS.forEach(function (day) { DAY_KEY_BY_VALUE[day.value] = day.key; });
  var DAY_ALIASES = {dom:'domingo',domingo:'domingo',seg:'segunda',segunda:'segunda',ter:'terca',terca:'terca',qua:'quarta',quarta:'quarta',qui:'quinta',quinta:'quinta',sex:'sexta',sexta:'sexta',sab:'sabado',sabado:'sabado'};
  var DAY_INDEX = ['domingo','segunda','terca','quarta','quinta','sexta','sabado'];

  /* Os dados vêm do banco (dados.js → buscarCatalogo). Não há lista local de
     reserva: enquanto carrega, ou se algo falhar, a página mostra o estado
     real em vez de dados antigos. */
  var visibleCourses = [];
  var estadoCatalogo = 'carregando';
  var mensagemCatalogo = 'Carregando cursos…';

  var categoryInfo = {
    'Esporte e Lazer': {className:'sport', icon:'◉'},
    'Educação e Conhecimento': {className:'education', icon:'✦'},
    'Cultura e Artes': {className:'culture', icon:'✽'}
  };

  var IMAGE_STORE_KEY = 'conexoes-polo1-images';
  var imageStore = {};

  try {
    imageStore = JSON.parse(localStorage.getItem(IMAGE_STORE_KEY) || '{}');
  } catch (erro) {
    imageStore = {};
  }

  function applyImage(id, key) {
    var image = document.querySelector('#' + id);
    if (!image) return;
    var value = imageStore[key];
    if (value) { image.src = value; image.hidden = false; }
  }
  function applyBrand() {
    var value = imageStore.logo;
    if (value) {
      document.querySelectorAll('.site-logo').forEach(function (image) { image.src = value; image.hidden = false; });
    }
  }
  function applyCampus() {
    var hasPhoto = Boolean(imageStore.campus1 || imageStore.campus2);
    var art = document.querySelector('.campus-art');
    if (art) art.classList.toggle('has-photos', hasPhoto);
    applyImage('campus-photo-one','campus1');
    applyImage('campus-photo-two','campus2');
  }

  /* Normaliza o dia do curso (texto, número ou abreviação) para comparar com o filtro. */
  function normalizeDay(value) {
    if (value === null || value === undefined) return '';
    var text = String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (!text) return '';
    if (/^[0-9]+$/.test(text)) return DAY_INDEX[Number(text)] || '';
    var stem = text.replace(/\s*-feira\b/, '').trim();
    return DAY_ALIASES[stem] || DAY_ALIASES[text] || text;
  }

  /* Chave do dia selecionado no filtro; string vazia = "Todos os dias". */
  function selectedDay() {
    var select = document.querySelector('#day-filter');
    if (!select || !select.value || select.value === 'todos') return '';
    return DAY_KEY_BY_VALUE[select.value] || normalizeDay(select.value);
  }

  function announce(texto) {
    var status = document.querySelector('#resultados-status');
    if (status) status.textContent = texto;
  }

  /* Turmas do curso que combinam com o filtro de período/dia.
     Sem filtro nenhum, devolve todas as turmas. */
  function turmasDoCurso(curso, periodo, dia) {
    if (periodo === 'todos' && !dia) return curso.horarios.slice();
    return curso.horarios.filter(function (turma) {
      if (periodo !== 'todos' && turma.period.indexOf(periodo) === -1) return false;
      if (dia && normalizeDay(turma.day) !== dia) return false;
      return true;
    });
  }

  /* O curso fica no catálogo quando tem pelo menos uma turma que combina com
     o filtro. Curso sem turma continua visível: ele nunca some por causa do
     filtro de período ou de dia. */
  function cursoCombinaComFiltro(curso, periodo, dia) {
    if (!curso.horarios.length) return true;
    return turmasDoCurso(curso, periodo, dia).length > 0;
  }

  /* Texto de busca: nome, categoria, professor, faixa etária e descrição. */
  function textoDeBusca(curso) {
    var partes = [curso.name, curso.category, curso.faixaEtaria, curso.descricaoCurta];
    (curso.horarios || []).forEach(function (turma) { partes.push(turma.instructor); });
    return partes.join(' ').toLowerCase();
  }

  function contagemDaCategoria(itens) {
    var turmas = 0;
    itens.forEach(function (curso) { turmas += curso.horarios.length; });
    var partes = [itens.length === 1 ? '1 curso' : itens.length + ' cursos'];
    if (turmas) partes.push(turmas === 1 ? '1 turma' : turmas + ' turmas');
    return partes.join(' · ');
  }

  /* Períodos em que o curso tem turma, sem repetir. */
  function periodosDoCurso(curso) {
    var periodos = [];
    curso.horarios.forEach(function (turma) {
      if (turma.period && periodos.indexOf(turma.period) === -1) periodos.push(turma.period);
    });
    return periodos;
  }

  function cartaoDoCurso(curso, turmas) {
    var card = document.createElement('article');
    card.className = 'course-card' + (curso.exigeAgendamento ? ' course-card--agendamento' : '');

    var partes = [];

    if (curso.imagemUrl) {
      partes.push(
        '<div class="course-card-media">' +
          '<img src="' + escapeHtml(curso.imagemUrl) + '"' +
          ' alt="' + escapeHtml(curso.imagemAlt || '') + '"' +
          ' width="640" height="360" loading="lazy" decoding="async">' +
        '</div>'
      );
    }

    /* Etiqueta de situação: vagas para os cursos com turma; agendamento para
       os demais. O texto vem do banco (status da turma). */
    var etiqueta = curso.exigeAgendamento
      ? '<span class="status status-schedule">Agendamento pelo WhatsApp</span>'
      : '<span class="status ' + statusClass(statusDoCurso(curso)) + '">' +
        escapeHtml(statusDoCurso(curso)) + '</span>';

    partes.push(
      '<div class="course-top">' +
        '<div>' +
          '<h4>' + escapeHtml(curso.name) + '</h4>' +
          '<p class="course-categoria">' + escapeHtml(curso.category) + '</p>' +
        '</div>' +
        etiqueta +
      '</div>'
    );

    if (curso.descricaoCurta) {
      partes.push('<p class="course-resumo">' + escapeHtml(curso.descricaoCurta) + '</p>');
    }

    if (curso.exigeAgendamento) {
      partes.push(
        '<p class="course-resumo course-resumo--agenda">' +
          'Combine o horário com a nossa equipe pelo WhatsApp.' +
        '</p>'
      );
    } else if (!curso.horarios.length) {
      partes.push('<p class="course-resumo course-resumo--sem-turma">' + escapeHtml(MENSAGEM_SEM_HORARIOS) + '</p>');
    } else if (turmas.length) {
      var itens = turmas.map(function (turma) {
        return '<li class="course-turma">' +
          '<span class="course-turma-dia">' + escapeHtml(turma.day) + '</span>' +
          '<span class="course-turma-hora">' + escapeHtml(turma.time) + '</span>' +
          (turma.instructor && turma.instructor !== '—'
            ? '<span class="course-turma-professor">' + escapeHtml(turma.instructor) + '</span>'
            : '') +
        '</li>';
      });
      partes.push('<ul class="course-turmas">' + itens.join('') + '</ul>');
    }

    var etiquetas = [];
    if (curso.faixaEtaria) etiquetas.push('<span class="tag">' + escapeHtml(curso.faixaEtaria) + '</span>');
    periodosDoCurso(curso).forEach(function (periodo) {
      etiquetas.push('<span class="tag">' + escapeHtml(periodo) + '</span>');
    });
    if (etiquetas.length) partes.push('<div class="meta-row">' + etiquetas.join('') + '</div>');

    partes.push(
      '<div class="course-card-acao">' +
        '<a class="course-more" href="curso.html?c=' + encodeURIComponent(curso.slug) + '">Saiba mais' +
        '<span class="sr-only"> sobre o curso ' + escapeHtml(curso.name) + '</span>' +
        '<span aria-hidden="true">&nbsp;→</span></a>' +
      '</div>'
    );

    card.innerHTML = partes.join('');
    return card;
  }

  function render() {
    var busca = document.querySelector('#search');
    var termo = busca ? busca.value.trim().toLowerCase() : '';
    var botaoAtivo = document.querySelector('.filter-btn.is-active');
    var periodo = botaoAtivo ? botaoAtivo.dataset.period : 'todos';
    var dia = selectedDay();

    var filtrados = visibleCourses.filter(function (curso) {
      if (termo && textoDeBusca(curso).indexOf(termo) === -1) return false;
      return cursoCombinaComFiltro(curso, periodo, dia);
    });

    var aviso = document.querySelector('#catalog-message');
    if (aviso) {
      aviso.hidden = estadoCatalogo === 'ok';
      aviso.textContent = estadoCatalogo === 'ok' ? '' : mensagemCatalogo;
    }

    var root = document.querySelector('#catalog-grid');
    root.innerHTML = '';

    var extraCategories = [];
    filtrados.forEach(function (curso) {
      if (curso.category && !categoryInfo[curso.category] && extraCategories.indexOf(curso.category) === -1) {
        extraCategories.push(curso.category);
      }
    });

    Object.keys(categoryInfo).concat(extraCategories).forEach(function (category) {
      var itens = filtrados.filter(function (curso) { return curso.category === category; });
      if (!itens.length) return;

      var info = categoryInfo[category] || {className:'education', icon:'✦'};
      var section = document.createElement('section');
      section.className = 'category-section category-' + info.className;

      var cabecalho = document.createElement('div');
      cabecalho.className = 'category-head';
      cabecalho.innerHTML = '<div><h3>' + escapeHtml(category) + '</h3>' +
        '<p>' + contagemDaCategoria(itens) + '</p></div>';

      var lista = document.createElement('div');
      lista.className = 'course-list';

      itens.forEach(function (curso) {
        lista.appendChild(cartaoDoCurso(curso, turmasDoCurso(curso, periodo, dia)));
      });

      section.appendChild(cabecalho);
      section.appendChild(lista);
      root.appendChild(section);
    });

    /* "Nenhum curso encontrado" só vale quando o catálogo carregou bem; nos
       outros estados a mensagem específica já está na tela. */
    var vazio = document.querySelector('#empty-state');
    if (vazio) vazio.hidden = estadoCatalogo !== 'ok' || filtrados.length !== 0;

    if (estadoCatalogo !== 'ok') {
      announce(mensagemCatalogo);
    } else {
      announce(filtrados.length === 0
        ? 'Nenhum curso encontrado com os filtros atuais.'
        : (filtrados.length === 1 ? '1 resultado encontrado.' : filtrados.length + ' resultados encontrados.'));
    }
  }

  /* --- Filtros ------------------------------------------------------------ */
  document.querySelectorAll('.filter-btn').forEach(function (botao) {
    botao.addEventListener('click', function () {
      document.querySelectorAll('.filter-btn').forEach(function (b) {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      botao.classList.add('is-active');
      botao.setAttribute('aria-pressed', 'true');
      render();
    });
  });

  var dayFilter = document.querySelector('#day-filter');
  if (dayFilter) dayFilter.addEventListener('change', render);

  var campoBusca = document.querySelector('#search');
  if (campoBusca) campoBusca.addEventListener('input', render);

  /* --- Menu (também funciona pelo teclado) -------------------------------- */
  var toggle = document.querySelector('.menu-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var nav = document.querySelector('#site-nav');
      var aberto = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    });
    document.querySelectorAll('.site-nav a').forEach(function (link) {
      link.addEventListener('click', function () {
        var nav = document.querySelector('#site-nav');
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  /* --- Dados -------------------------------------------------------------- */
  async function carregarCursos() {
    var resultado = await buscarCatalogo();
    estadoCatalogo = resultado.estado;
    mensagemCatalogo = resultado.mensagem;
    visibleCourses = resultado.oficinas;
    render();
  }

  applyBrand();
  applyCampus();
  render();
  carregarCursos();

  /* Atualização automática: quando o painel salva uma alteração, o catálogo
     aberto no navegador se atualiza sem precisar recarregar a página. */
  assinarAtualizacoes(function () {
    carregarCursos();
  });
})();
