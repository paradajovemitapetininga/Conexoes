/* Mural público: metadados via leitura anônima e conteúdo/anexos sob demanda. */
(function muralPublico() {
  "use strict";

  const LIMITE_PUBLICACOES = 100;
  const ITENS_POR_PAGINA = 3;
  const INTERVALO_ROTACAO = 6000;
  const NOMES_CATEGORIAS = {
    todos: "Todos os comunicados",
    evento: "Eventos",
    informacao: "Informações",
    aviso: "Avisos",
    outros: "Outros"
  };
  const NOMES_VISUAIS = {
    informacao: "Informação",
    evento_festival: "Evento / Festival",
    aviso: "Aviso",
    cancelamento: "Cancelamento"
  };
  const CLASSIFICACOES_VALIDAS = new Set(Object.keys(NOMES_VISUAIS));
  const elementos = {
    raiz: document.querySelector(".mural-publico"),
    categorias: document.getElementById("mural-categorias"),
    sidebar: document.getElementById("mural-sidebar"),
    toggleSidebar: document.getElementById("mural-sidebar-toggle"),
    tituloAba: document.getElementById("mural-titulo-aba"),
    status: document.getElementById("mural-status"),
    publicacoes: document.getElementById("mural-publicacoes"),
    lousa: document.getElementById("mural-lousa"),
    destaques: document.getElementById("mural-lousa-publicacoes"),
    paginacao: document.getElementById("mural-paginacao")
  };
  const estado = {
    publicacoes: [],
    categoria: "todos",
    paginaDestaques: 0,
    expansaoId: null,
    grifoId: null,
    detalhes: new Map(),
    carregandoDetalhes: new Set(),
    errosDetalhes: new Set(),
    galeriasFechadas: new Set(),
    indiceGaleria: new Map(),
    zoomId: null,
    canal: null,
    intervalo: null,
    carregamentoInicial: true
  };
  const semMovimento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || false;

  function dataLegivel(valor) {
    if (!valor) return "";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(data);
  }

  function categoriaNormalizada(valor) {
    const normalizada = String(valor || "").toLowerCase();
    if (["evento", "eventos", "event", "events"].includes(normalizada)) return "evento";
    if (["informacao", "informações", "informacoes", "information"].includes(normalizada)) return "informacao";
    if (["aviso", "avisos", "alerta", "alertas"].includes(normalizada)) return "aviso";
    return "outros";
  }

  function classificacaoVisual(publicacao) {
    const visual = String(publicacao.classificacao_visual || "").toLowerCase();
    if (CLASSIFICACOES_VALIDAS.has(visual)) return visual;
    const categoria = categoriaNormalizada(publicacao.categoria);
    if (categoria === "evento") return "evento_festival";
    if (categoria === "aviso") return "aviso";
    return "informacao";
  }

  function rotuloVisual(publicacao) {
    const categoria = categoriaNormalizada(publicacao.categoria);
    if (categoria === "outros") return "Outros";
    return NOMES_VISUAIS[classificacaoVisual(publicacao)] || "Comunicado";
  }

  function criarElemento(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  function selecionarCategoria(categoria, opcoes = {}) {
    estado.categoria = categoria;
    if (!opcoes.manterExpansao) {
      estado.expansaoId = null;
      estado.grifoId = null;
    }
    elementos.categorias.querySelectorAll("[data-mural-categoria]").forEach((botao) => {
      const ativo = botao.dataset.muralCategoria === categoria;
      botao.classList.toggle("is-active", ativo);
      botao.setAttribute("aria-pressed", String(ativo));
    });
    elementos.tituloAba.textContent = NOMES_CATEGORIAS[categoria] || NOMES_CATEGORIAS.todos;
    renderizar();
  }

  function criarCartao(publicacao, local = "lista") {
    const id = String(publicacao.id);
    const visual = classificacaoVisual(publicacao);
    const cartao = criarElemento("article", `mural-cartao mural-cartao--${visual}`);
    cartao.dataset.publicacaoId = id;
    cartao.classList.toggle("is-grifado", estado.grifoId === id);

    const meta = criarElemento("div", "mural-cartao__meta");
    const etiqueta = criarElemento("span", "mural-cartao__etiqueta", rotuloVisual(publicacao));
    const data = criarElemento("time", "mural-cartao__data", dataLegivel(publicacao.data_publicacao));
    if (publicacao.data_publicacao) data.dateTime = publicacao.data_publicacao;
    meta.append(etiqueta, data);

    const titulo = criarElemento("h4", "mural-cartao__titulo", publicacao.titulo || "Comunicado");
    const resumo = criarElemento("p", "mural-cartao__resumo", publicacao.resumo || "");
    cartao.append(meta, titulo, resumo);

    const expansaoAberta = estado.expansaoId === id;
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "mural-ver-mais";
    botao.dataset.acaoMural = expansaoAberta ? "recolher" : "expandir";
    botao.dataset.publicacaoId = id;
    botao.textContent = expansaoAberta ? "Recolher comunicado" : "Ver mais →";
    botao.setAttribute("aria-expanded", String(expansaoAberta));
    botao.setAttribute("aria-label", `${expansaoAberta ? "Recolher" : "Ver mais sobre"}: ${publicacao.titulo || "Comunicado"}`);
    cartao.appendChild(botao);

    if (expansaoAberta) {
      const expansao = criarElemento("div", "mural-expansao");
      expansao.dataset.expansaoId = id;
      if (estado.carregandoDetalhes.has(id)) {
        expansao.setAttribute("aria-busy", "true");
        expansao.appendChild(criarElemento("p", "mural-feedback", "Carregando o comunicado completo…"));
      } else if (estado.errosDetalhes.has(id)) {
        const aviso = criarElemento("p", "mural-feedback mural-feedback--erro", "Não foi possível carregar o comunicado completo e os anexos. Tente novamente.");
        const tentar = document.createElement("button");
        tentar.type = "button";
        tentar.className = "mural-acao-secundaria";
        tentar.dataset.acaoMural = "tentar-detalhes";
        tentar.dataset.publicacaoId = id;
        tentar.textContent = "Tentar novamente";
        expansao.append(aviso, tentar);
      } else {
        const detalhe = estado.detalhes.get(id);
        if (detalhe) renderizarDetalhes(expansao, detalhe, id);
      }
      cartao.appendChild(expansao);
    }

    cartao.dataset.localMural = local;
    return cartao;
  }

  function urlSegura(valor) {
    try {
      const url = new URL(valor, window.location.href);
      return url.protocol === "https:" ? url.href : "";
    } catch (_erro) {
      return "";
    }
  }

  function renderizarDetalhes(container, detalhe, id) {
    const conteudo = criarElemento("p", "mural-conteudo-integral", detalhe.publicacao.conteudo || "Conteúdo não informado.");
    container.appendChild(conteudo);

    const anexos = Array.isArray(detalhe.anexos) ? detalhe.anexos : [];
    const anexosValidos = anexos
      .map((anexo) => ({ ...anexo, urlSegura: urlSegura(anexo.url) }))
      .filter((anexo) => anexo.urlSegura)
      .sort((a, b) => (Number(a.ordem_exibicao) || 0) - (Number(b.ordem_exibicao) || 0));
    if (!anexosValidos.length) return;

    const lista = criarElemento("ul", "mural-anexos");
    anexosValidos.forEach((anexo) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = anexo.urlSegura;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = anexo.nome_original || "Abrir anexo";
      item.appendChild(link);
      lista.appendChild(item);
    });
    container.append(criarElemento("h5", "mural-anexos__titulo", "Anexos"), lista);

    const imagens = anexosValidos.filter((anexo) => String(anexo.mime_type || "").toLowerCase().startsWith("image/"));
    if (!imagens.length) return;

    if (estado.galeriasFechadas.has(id)) {
      const abrir = document.createElement("button");
      abrir.type = "button";
      abrir.className = "mural-acao-secundaria";
      abrir.dataset.acaoMural = "abrir-galeria";
      abrir.dataset.publicacaoId = id;
      abrir.textContent = "Abrir galeria de imagens";
      container.appendChild(abrir);
      return;
    }
    renderizarGaleria(container, imagens, id);
  }

  function renderizarGaleria(container, imagens, id) {
    const galeria = criarElemento("section", "mural-galeria");
    galeria.setAttribute("aria-label", "Galeria de imagens do comunicado");
    galeria.dataset.galeriaId = id;
    galeria.tabIndex = -1;
    const indiceAtual = (estado.indiceGaleria.get(id) || 0) % imagens.length;
    const anexo = imagens[indiceAtual];

    const cabecalho = criarElemento("div", "mural-galeria__cabecalho");
    const contador = criarElemento("span", "mural-galeria__contador", `Imagem ${indiceAtual + 1} de ${imagens.length}`);
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "mural-acao-secundaria";
    fechar.dataset.acaoMural = "fechar-galeria";
    fechar.dataset.publicacaoId = id;
    fechar.textContent = "Fechar galeria";
    cabecalho.append(contador, fechar);

    const viewport = criarElemento("div", "mural-galeria__viewport");
    const imagem = document.createElement("img");
    imagem.className = "mural-galeria__imagem";
    imagem.src = anexo.urlSegura;
    imagem.alt = anexo.alt_text || anexo.nome_original || "Imagem anexada ao comunicado";
    imagem.loading = "lazy";
    imagem.decoding = "async";
    imagem.dataset.acaoMural = "ampliar-imagem";
    imagem.dataset.publicacaoId = id;
    imagem.tabIndex = 0;
    imagem.setAttribute("role", "button");
    imagem.setAttribute("aria-pressed", String(estado.zoomId === id));
    imagem.setAttribute("aria-label", `${estado.zoomId === id ? "Reduzir" : "Ampliar"} imagem: ${imagem.alt}`);
    if (estado.zoomId === id) imagem.classList.add("is-ampliada");
    viewport.appendChild(imagem);

    const controles = criarElemento("div", "mural-galeria__controles");
    if (imagens.length > 1) {
      const anterior = document.createElement("button");
      anterior.type = "button";
      anterior.className = "mural-acao-secundaria";
      anterior.dataset.acaoMural = "imagem-anterior";
      anterior.dataset.publicacaoId = id;
      anterior.textContent = "‹ Anterior";
      anterior.setAttribute("aria-label", "Imagem anterior");
      const proxima = document.createElement("button");
      proxima.type = "button";
      proxima.className = "mural-acao-secundaria";
      proxima.dataset.acaoMural = "imagem-proxima";
      proxima.dataset.publicacaoId = id;
      proxima.textContent = "Próxima ›";
      proxima.setAttribute("aria-label", "Próxima imagem");
      controles.append(anterior, proxima);
    }
    const ampliar = document.createElement("button");
    ampliar.type = "button";
    ampliar.className = "mural-acao-secundaria";
    ampliar.dataset.acaoMural = "ampliar-imagem";
    ampliar.dataset.publicacaoId = id;
    ampliar.setAttribute("aria-pressed", String(estado.zoomId === id));
    ampliar.textContent = estado.zoomId === id ? "Reduzir imagem" : "Ampliar imagem";
    controles.appendChild(ampliar);
    galeria.append(cabecalho, viewport, controles);
    container.appendChild(galeria);
  }

  function renderizarLista() {
    const publicacoes = estado.categoria === "todos"
      ? estado.publicacoes.slice(0, 6)
      : estado.publicacoes.filter((item) => categoriaNormalizada(item.categoria) === estado.categoria);
    elementos.publicacoes.replaceChildren();
    elementos.publicacoes.setAttribute("aria-busy", "false");

    if (!publicacoes.length) {
      const vazio = estado.publicacoes.length
        ? "Não há comunicados nesta categoria no momento."
        : "Ainda não há comunicados publicados no momento.";
      elementos.status.textContent = vazio;
      elementos.publicacoes.appendChild(criarElemento("p", "mural-vazio", vazio));
      return;
    }

    elementos.status.textContent = publicacoes.length === 1
      ? "1 comunicado publicado."
      : `${publicacoes.length} comunicados publicados.`;
    publicacoes.forEach((publicacao) => elementos.publicacoes.appendChild(criarCartao(publicacao)));
  }

  function obterDestaques() {
    return estado.publicacoes.filter((publicacao) => publicacao.destaque_semana === true);
  }

  function renderizarDestaques() {
    const destaques = obterDestaques();
    const paginas = Math.ceil(destaques.length / ITENS_POR_PAGINA);
    elementos.lousa.hidden = estado.categoria !== "todos" || destaques.length === 0;
    elementos.destaques.replaceChildren();
    elementos.paginacao.replaceChildren();
    if (elementos.lousa.hidden) return;

    estado.paginaDestaques = paginas ? estado.paginaDestaques % paginas : 0;
    const inicio = estado.paginaDestaques * ITENS_POR_PAGINA;
    destaques.slice(inicio, inicio + ITENS_POR_PAGINA).forEach((publicacao) => {
      elementos.destaques.appendChild(criarCartao(publicacao, "lousa"));
    });

    for (let pagina = 0; pagina < paginas; pagina += 1) {
      const bolinha = document.createElement("button");
      bolinha.type = "button";
      bolinha.className = "mural-paginacao__bolinha";
      bolinha.dataset.paginaDestaque = String(pagina);
      bolinha.setAttribute("aria-label", `Página ${pagina + 1} de ${paginas} dos destaques`);
      bolinha.setAttribute("aria-current", String(pagina === estado.paginaDestaques));
      bolinha.classList.toggle("is-active", pagina === estado.paginaDestaques);
      elementos.paginacao.appendChild(bolinha);
    }
  }

  function renderizar() {
    renderizarLista();
    renderizarDestaques();
  }

  function destacarEIrAoCartao(id) {
    window.setTimeout(() => {
      const alvo = [...elementos.publicacoes.querySelectorAll("[data-publicacao-id]")]
        .find((elemento) => elemento.dataset.publicacaoId === String(id));
      if (!alvo) return;
      alvo.scrollIntoView({ behavior: semMovimento ? "auto" : "smooth", block: "center" });
      alvo.classList.add("is-grifado");
    }, 80);
  }

  async function carregarDetalhes(publicacao) {
    const id = String(publicacao.id);
    const cliente = window.conexoesClienteSupabase?.();
    if (!cliente?.functions?.invoke) {
      estado.errosDetalhes.add(id);
      estado.carregandoDetalhes.delete(id);
      renderizarLista();
      return;
    }
    estado.carregandoDetalhes.add(id);
    estado.errosDetalhes.delete(id);
    renderizarLista();

    try {
      const { data, error } = await cliente.functions.invoke("mural-publico-detalhe", { body: { id: publicacao.id } });
      const dados = data?.ok === true ? data.dados : null;
      if (error || !dados?.publicacao || String(dados.publicacao.id) !== id) throw new Error("resposta inválida");
      estado.detalhes.set(id, {
        publicacao: dados.publicacao,
        anexos: Array.isArray(dados.anexos) ? dados.anexos : []
      });
      estado.errosDetalhes.delete(id);
      estado.zoomId = null;
    } catch (_erro) {
      estado.errosDetalhes.add(id);
    } finally {
      estado.carregandoDetalhes.delete(id);
      renderizarLista();
      if (estado.expansaoId === id) destacarEIrAoCartao(id);
    }
  }

  function abrirDetalhe(publicacao) {
    const id = String(publicacao.id);
    estado.expansaoId = id;
    estado.grifoId = id;
    selecionarCategoria(categoriaNormalizada(publicacao.categoria), { manterExpansao: true });
    destacarEIrAoCartao(id);
    if (!estado.detalhes.has(id) && !estado.carregandoDetalhes.has(id)) carregarDetalhes(publicacao);
  }

  function acionarAcao(botao) {
    const acao = botao.dataset.acaoMural;
    const id = botao.dataset.publicacaoId;
    const publicacao = estado.publicacoes.find((item) => String(item.id) === id);
    if (acao === "expandir" && publicacao) {
      abrirDetalhe(publicacao);
      return;
    }
    if (acao === "recolher") {
      estado.expansaoId = null;
      estado.grifoId = null;
      estado.zoomId = null;
      renderizarLista();
      return;
    }
    if (acao === "tentar-detalhes" && publicacao) {
      carregarDetalhes(publicacao);
      return;
    }
    if (acao === "abrir-galeria") {
      estado.galeriasFechadas.delete(id);
      renderizarLista();
      return;
    }
    if (acao === "fechar-galeria") {
      estado.galeriasFechadas.add(id);
      estado.zoomId = null;
      renderizarLista();
      return;
    }
    if (["imagem-anterior", "imagem-proxima"].includes(acao)) {
      const detalhe = estado.detalhes.get(id);
      const imagens = (detalhe?.anexos || []).filter((anexo) => String(anexo.mime_type || "").toLowerCase().startsWith("image/") && urlSegura(anexo.url));
      if (!imagens.length) return;
      const atual = estado.indiceGaleria.get(id) || 0;
      estado.indiceGaleria.set(id, acao === "imagem-anterior"
        ? (atual - 1 + imagens.length) % imagens.length
        : (atual + 1) % imagens.length);
      estado.zoomId = null;
      renderizarLista();
      return;
    }
    if (acao === "ampliar-imagem") {
      const manterFoco = document.activeElement === botao;
      const tipoAlvo = botao.tagName;
      estado.zoomId = estado.zoomId === id ? null : id;
      renderizarLista();
      if (manterFoco && tipoAlvo) {
        [...elementos.publicacoes.querySelectorAll('[data-acao-mural="ampliar-imagem"]')]
          .find((elemento) => elemento.dataset.publicacaoId === id && elemento.tagName === tipoAlvo)?.focus();
      }
    }
  }

  async function carregarPublicacoes(opcoes = {}) {
    const cliente = window.conexoesClienteSupabase?.();
    if (!cliente) throw new Error("conexão indisponível");
    const agora = new Date().toISOString();
    const { data, error } = await cliente
      .from("mural_publicacoes")
      .select("id,titulo,resumo,categoria,classificacao_visual,data_publicacao,data_expiracao,destaque_semana,ordem_exibicao")
      .eq("status", "publicado")
      .lte("data_publicacao", agora)
      .or(`data_expiracao.is.null,data_expiracao.gte.${agora}`)
      .order("ordem_exibicao", { ascending: true })
      .order("data_publicacao", { ascending: false })
      .limit(LIMITE_PUBLICACOES);
    if (error) throw error;
    const idExpandido = estado.expansaoId;
    estado.publicacoes = Array.isArray(data) ? data : [];
    if (!estado.carregamentoInicial) {
      estado.detalhes.clear();
      estado.errosDetalhes.clear();
      estado.galeriasFechadas.clear();
      estado.zoomId = null;
      if (idExpandido && !estado.publicacoes.some((item) => String(item.id) === idExpandido)) {
        estado.expansaoId = null;
        estado.grifoId = null;
      }
    }
    estado.paginaDestaques = 0;
    renderizar();
    const publicacaoExpandida = idExpandido
      ? estado.publicacoes.find((item) => String(item.id) === idExpandido)
      : null;
    if (publicacaoExpandida && !estado.carregamentoInicial) carregarDetalhes(publicacaoExpandida);
    if (estado.carregamentoInicial) {
      estado.statusCarregamento = "ok";
      estado.carregamentoInicial = false;
    } else if (!opcoes.silencioso) {
      elementos.status.textContent = "Comunicados atualizados.";
    }
  }

  function conectarRealtime() {
    const cliente = window.conexoesClienteSupabase?.();
    if (!cliente?.channel) return;
    estado.canal = cliente.channel("mural-publico-atualizacoes")
      .on("postgres_changes", { event: "*", schema: "public", table: "mural_publicacoes" }, () => {
        carregarPublicacoes({ silencioso: true }).catch(() => {
          elementos.status.textContent = "Não foi possível atualizar os comunicados. Tente novamente mais tarde.";
        });
      })
      .subscribe();
  }

  function iniciarRotacao() {
    if (estado.intervalo) window.clearInterval(estado.intervalo);
    estado.intervalo = window.setInterval(() => {
      const paginas = Math.ceil(obterDestaques().length / ITENS_POR_PAGINA);
      if (estado.categoria !== "todos" || paginas <= 1 || document.hidden
        || elementos.lousa.contains(document.activeElement)) return;
      estado.paginaDestaques = (estado.paginaDestaques + 1) % paginas;
      renderizarDestaques();
    }, INTERVALO_ROTACAO);
  }

  function ligarEventos() {
    elementos.categorias.addEventListener("click", (evento) => {
      const botao = evento.target.closest("[data-mural-categoria]");
      if (botao) selecionarCategoria(botao.dataset.muralCategoria);
    });
    elementos.publicacoes.addEventListener("click", (evento) => {
      const botao = evento.target.closest("[data-acao-mural]");
      if (botao) acionarAcao(botao);
    });
    elementos.destaques.addEventListener("click", (evento) => {
      const botao = evento.target.closest("[data-acao-mural]");
      if (botao) acionarAcao(botao);
    });
    elementos.paginacao.addEventListener("click", (evento) => {
      const bolinha = evento.target.closest("[data-pagina-destaque]");
      if (!bolinha) return;
      const pagina = Number(bolinha.dataset.paginaDestaque) || 0;
      estado.paginaDestaques = pagina;
      renderizarDestaques();
      elementos.paginacao.querySelector(`[data-pagina-destaque="${pagina}"]`)?.focus();
    });
    elementos.toggleSidebar.addEventListener("click", () => {
      const recolhida = elementos.sidebar.classList.toggle("is-recolhida");
      elementos.toggleSidebar.setAttribute("aria-expanded", String(!recolhida));
      elementos.toggleSidebar.setAttribute("aria-label", `${recolhida ? "Expandir" : "Recolher"} abas do mural`);
      elementos.toggleSidebar.textContent = recolhida ? "›" : "‹";
    });
    document.addEventListener("keydown", (evento) => {
      const galeria = evento.target.closest?.(".mural-galeria");
      if (!galeria) return;
      const id = galeria.dataset.galeriaId;
      if (evento.key === "Escape") {
        evento.preventDefault();
        const estavaAmpliada = estado.zoomId === id;
        if (estavaAmpliada) estado.zoomId = null;
        else estado.galeriasFechadas.add(id);
        renderizarLista();
        const seletorAcao = estavaAmpliada ? "ampliar-imagem" : "abrir-galeria";
        const alvoFoco = [...elementos.publicacoes.querySelectorAll(`[data-acao-mural="${seletorAcao}"]`)]
          .find((elemento) => elemento.dataset.publicacaoId === id);
        alvoFoco?.focus();
      } else if (evento.key === "ArrowLeft" || evento.key === "ArrowRight") {
        evento.preventDefault();
        acionarAcao({ dataset: { acaoMural: evento.key === "ArrowLeft" ? "imagem-anterior" : "imagem-proxima", publicacaoId: id } });
        const acaoFoco = evento.key === "ArrowLeft" ? "imagem-anterior" : "imagem-proxima";
        [...elementos.publicacoes.querySelectorAll(`[data-acao-mural="${acaoFoco}"]`)]
          .find((elemento) => elemento.dataset.publicacaoId === id)?.focus();
      } else if ((evento.key === "Enter" || evento.key === " ")
        && evento.target.matches?.('img[data-acao-mural="ampliar-imagem"]')) {
        evento.preventDefault();
        acionarAcao({ dataset: { acaoMural: "ampliar-imagem", publicacaoId: id } });
        [...elementos.publicacoes.querySelectorAll('img[data-acao-mural="ampliar-imagem"]')]
          .find((elemento) => elemento.dataset.publicacaoId === id)?.focus();
      } else if (["+", "=", "-"] .includes(evento.key)) {
        evento.preventDefault();
        estado.zoomId = evento.key === "-" || estado.zoomId === id ? null : id;
        renderizarLista();
      }
    });
  }

  async function iniciar() {
    ligarEventos();
    try {
      await carregarPublicacoes();
      conectarRealtime();
      iniciarRotacao();
    } catch (_erro) {
      estado.carregamentoInicial = false;
      elementos.publicacoes.setAttribute("aria-busy", "false");
      elementos.status.textContent = "Não foi possível carregar os comunicados. Tente novamente mais tarde.";
      elementos.publicacoes.replaceChildren();
      elementos.lousa.hidden = true;
    }
  }

  if (elementos.raiz) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar, { once: true });
    else iniciar();
  }
})();
