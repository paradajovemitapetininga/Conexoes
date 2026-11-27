/* =============================================================================
   app.js — catálogo público de cursos
   -----------------------------------------------------------------------------
   Lê os horários do Supabase (mesma base usada pelo painel administrativo) e
   monta o catálogo com filtros por período e dia da semana.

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

  /* A lista local de referência vive em dados.js. */
  var visibleCourses = courses;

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

  function saveImages() {
    try { localStorage.setItem(IMAGE_STORE_KEY, JSON.stringify(imageStore)); } catch (erro) { /* modo restrito */ }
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

  function renderBookingWorkshops() {
    var root = document.querySelector('#workshop-list');
    if (!root) return;
    root.innerHTML = BOOKING_WORKSHOPS.map(function (name) {
      var message = 'Olá, gostaria de agendar a oficina de ' + name + '. Quais dias e horários estão disponíveis?';
      var href = 'https://wa.me/551533731002?text=' + encodeURIComponent(message);
      return '<article class="course-card workshop-card">' +
        '<div class="course-top"><h3>' + escapeHtml(name) + '</h3>' +
        '<span class="status status-schedule">Agendamento necessário</span></div>' +
        '<p>Dias e horários a combinar com a equipe do Conexões – Polo 1.</p>' +
        '<a class="workshop-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' +
        'Agendar pelo WhatsApp<span class="sr-only"> — oficina de ' + escapeHtml(name) + '</span></a>' +
        '</article>';
    }).join('');
  }

  /* Descrição curta do curso: prioriza o texto cadastrado no painel e, quando
     não houver, usa o texto editorial já existente no site. */
  function resumoDoCurso(curso) {
    if (curso.descricao) return curso.descricao;
    var resumo = buscarConteudoCurso(courseSlug(curso));
    return resumo && resumo.descricao_curta ? resumo.descricao_curta : '';
  }

  function render() {
    var busca = document.querySelector('#search');
    var termo = busca ? busca.value.trim().toLowerCase() : '';
    var botaoAtivo = document.querySelector('.filter-btn.is-active');
    var periodo = botaoAtivo ? botaoAtivo.dataset.period : 'todos';
    var dia = selectedDay();

    var filtrados = visibleCourses.filter(function (c) { return !isBookingWorkshop(c.name); })
      .filter(function (c) {
        var haystack = [c.name, c.category, c.period, c.day, c.instructor, c.age || ''].join(' ').toLowerCase();
        return (!termo || haystack.indexOf(termo) !== -1) &&
               (periodo === 'todos' || c.period.indexOf(periodo) !== -1) &&
               (!dia || normalizeDay(c.day) === dia);
      });

    var root = document.querySelector('#catalog-grid');
    root.innerHTML = '';

    var extraCategories = [];
    filtrados.forEach(function (c) {
      if (c.category && !categoryInfo[c.category] && extraCategories.indexOf(c.category) === -1) {
        extraCategories.push(c.category);
      }
    });

    Object.keys(categoryInfo).concat(extraCategories).forEach(function (category) {
      var itens = filtrados.filter(function (c) { return c.category === category; });
      if (!itens.length) return;

      var info = categoryInfo[category] || {className:'education', icon:'✦'};
      var section = document.createElement('section');
      section.className = 'category-section category-' + info.className;

      var cabecalho = document.createElement('div');
      cabecalho.className = 'category-head';
      cabecalho.innerHTML = '<div><h3>' + escapeHtml(category) + '</h3>' +
        '<p>' + itens.length + (itens.length === 1 ? ' horário encontrado' : ' horários encontrados') + '</p></div>';

      var lista = document.createElement('div');
      lista.className = 'course-list';

      itens.forEach(function (c) {
        var status = statusFor(c);
        var resumo = resumoDoCurso(c);
        var card = document.createElement('article');
        card.className = 'course-card';
        card.innerHTML =
          '<div class="course-top"><div>' +
            '<h4>' + escapeHtml(c.name) + '</h4>' +
            '<dl>' +
              '<div><dt>Dia:</dt><dd>' + escapeHtml(c.day) + '</dd></div>' +
              '<div><dt>Horário:</dt><dd>' + escapeHtml(c.time) + '</dd></div>' +
              '<div><dt>Professor:</dt><dd>' + escapeHtml(c.instructor) + '</dd></div>' +
            '</dl>' +
          '</div>' +
          '<span class="status ' + statusClass(status) + '">' + escapeHtml(status) + '</span></div>' +
          (resumo ? '<p class="course-resumo">' + escapeHtml(resumo) + '</p>' : '') +
          '<div class="meta-row">' +
            (c.age ? '<span class="tag">' + escapeHtml(c.age) + '</span>' : '') +
            '<span class="tag">' + escapeHtml(c.period) + '</span>' +
          '</div>' +
          '<div class="course-card-acao">' +
            '<a class="course-more" href="curso.html?c=' + encodeURIComponent(courseSlug(c)) + '">Saiba mais' +
            '<span class="sr-only"> sobre o curso ' + escapeHtml(c.name) + '</span>' +
            '<span aria-hidden="true">&nbsp;→</span></a>' +
          '</div>';
        lista.appendChild(card);
      });

      section.appendChild(cabecalho);
      section.appendChild(lista);
      root.appendChild(section);
    });

    var vazio = document.querySelector('#empty-state');
    if (vazio) vazio.hidden = filtrados.length !== 0;

    announce(filtrados.length === 0
      ? 'Nenhum curso encontrado com os filtros atuais.'
      : (filtrados.length === 1 ? '1 horário encontrado.' : filtrados.length + ' horários encontrados.'));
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
    var resultado = await buscarHorarios();
    visibleCourses = resultado.cursos;
    if (resultado.origem === 'local') {
      console.info('Catálogo de referência local em uso:', resultado.aviso);
    }
    render();
  }

  applyBrand();
  applyCampus();
  renderBookingWorkshops();
  render();
  carregarCursos();

  /* Atualização automática: quando o painel salva uma alteração, o catálogo
     aberto no navegador se atualiza sem precisar recarregar a página. */
  assinarAtualizacoes(function () {
    carregarCursos();
  });
})();
