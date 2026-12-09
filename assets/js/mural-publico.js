/* Mural público: leitura anônima somente; RLS no Supabase limita os registros. */
(function muralPublico() {
  "use strict";

  const CATEGORIAS = {
    evento: "Evento",
    informacao: "Informação",
    aviso: "Aviso",
    outros: "Outros"
  };
  const CLASSIFICACOES = {
    informacao: "Informação",
    evento_festival: "Evento / Festival",
    aviso: "Aviso",
    cancelamento: "Cancelamento"
  };
  const elementos = {
    grade: document.getElementById("mural-publicacoes"),
    status: document.getElementById("mural-status"),
    filtros: document.querySelector(".mural-filtros"),
    destaques: document.getElementById("mural-destaques"),
    destaque: document.getElementById("mural-destaque-atual"),
    controlesDestaques: document.getElementById("mural-destaques-controles"),
    anterior: document.getElementById("mural-destaque-anterior"),
    proximo: document.getElementById("mural-destaque-proximo"),
    dialogo: document.getElementById("mural-dialogo"),
    dialogoCategoria: document.getElementById("mural-dialogo-categoria"),
    dialogoData: document.getElementById("mural-dialogo-data"),
    dialogoTitulo: document.getElementById("mural-dialogo-titulo"),
    dialogoConteudo: document.getElementById("mural-dialogo-conteudo"),
    fecharDialogo: document.getElementById("mural-dialogo-fechar")
  };
  const estado = { publicacoes: [], categoria: "todos", destaqueAtual: 0, canal: null };

  function dataLegivel(valor) {
    if (!valor) return "";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(data);
  }

  function criarBotaoAbrir(publicacao, classe) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = classe;
    botao.textContent = "Ler comunicado";
    botao.setAttribute("aria-label", `Ler o comunicado completo: ${publicacao.titulo}`);
    botao.addEventListener("click", () => abrirPublicacao(publicacao));
    return botao;
  }

  function criarEtiqueta(publicacao) {
    const etiqueta = document.createElement("span");
    etiqueta.className = `mural-etiqueta mural-etiqueta--${publicacao.classificacao_visual || "informacao"}`;
    etiqueta.textContent = CATEGORIAS[publicacao.categoria] || CLASSIFICACOES[publicacao.classificacao_visual] || "Comunicado";
    return etiqueta;
  }

  function criarCartao(publicacao) {
    const cartao = document.createElement("article");
    cartao.className = `mural-cartao mural-cartao--${publicacao.classificacao_visual || "informacao"}`;

    const meta = document.createElement("div");
    meta.className = "mural-cartao__meta";
    const data = document.createElement("time");
    data.dateTime = publicacao.data_publicacao || "";
    data.textContent = dataLegivel(publicacao.data_publicacao);
    meta.append(criarEtiqueta(publicacao), data);

    const titulo = document.createElement("h3");
    titulo.textContent = publicacao.titulo || "Comunicado";
    const resumo = document.createElement("p");
    resumo.className = "mural-cartao__resumo";
    resumo.textContent = publicacao.resumo || "";
    cartao.append(meta, titulo, resumo, criarBotaoAbrir(publicacao, "mural-cartao__abrir"));
    return cartao;
  }

  function abrirPublicacao(publicacao) {
    elementos.dialogoCategoria.className = `mural-etiqueta mural-etiqueta--${publicacao.classificacao_visual || "informacao"}`;
    elementos.dialogoCategoria.textContent = CATEGORIAS[publicacao.categoria] || CLASSIFICACOES[publicacao.classificacao_visual] || "Comunicado";
    elementos.dialogoData.dateTime = publicacao.data_publicacao || "";
    elementos.dialogoData.textContent = dataLegivel(publicacao.data_publicacao);
    elementos.dialogoTitulo.textContent = publicacao.titulo || "Comunicado";
    elementos.dialogoConteudo.textContent = publicacao.conteudo || "";
    if (typeof elementos.dialogo.showModal === "function") elementos.dialogo.showModal();
    else elementos.dialogo.setAttribute("open", "");
  }

  function renderizarDestaque() {
    const destaques = estado.publicacoes.filter((item) => item.destaque_semana);
    if (!destaques.length) {
      elementos.destaques.hidden = true;
      return;
    }
    elementos.destaques.hidden = false;
    estado.destaqueAtual %= destaques.length;
    elementos.controlesDestaques.hidden = destaques.length < 2;
    const item = destaques[estado.destaqueAtual];
    elementos.destaque.replaceChildren();

    const texto = document.createElement("div");
    texto.className = "mural-destaques__texto";
    const meta = document.createElement("div");
    meta.append(criarEtiqueta(item));
    const titulo = document.createElement("h4");
    titulo.textContent = item.titulo || "Comunicado";
    const resumo = document.createElement("p");
    resumo.textContent = item.resumo || "";
    texto.append(meta, titulo, resumo);

    elementos.destaque.append(texto, criarBotaoAbrir(item, "mural-destaques__abrir"));
    const posicao = document.createElement("span");
    posicao.className = "visualmente-oculto";
    posicao.textContent = `Destaque ${estado.destaqueAtual + 1} de ${destaques.length}`;
    elementos.destaque.append(posicao);
  }

  function renderizarLista() {
    const itens = estado.categoria === "todos"
      ? estado.publicacoes
      : estado.publicacoes.filter((item) => item.categoria === estado.categoria);
    elementos.grade.replaceChildren();
    elementos.grade.setAttribute("aria-busy", "false");
    if (itens.length === 0) {
      elementos.status.textContent = estado.publicacoes.length
        ? "Não há comunicados nesta categoria no momento."
        : "Ainda não há comunicados publicados no momento.";
      const vazio = document.createElement("p");
      vazio.className = "mural-vazio";
      vazio.textContent = elementos.status.textContent;
      elementos.grade.append(vazio);
      return;
    }
    elementos.status.textContent = itens.length === 1 ? "1 comunicado publicado." : `${itens.length} comunicados publicados.`;
    itens.forEach((item) => elementos.grade.append(criarCartao(item)));
  }

  function renderizar() {
    renderizarDestaque();
    renderizarLista();
  }

  async function carregarPublicacoes() {
    const obterCliente = window.conexoesClienteSupabase;
    const supabase = typeof obterCliente === "function" ? obterCliente() : null;
    if (!supabase) throw new Error("A conexão com o mural ainda não está disponível.");
    const agora = new Date().toISOString();
    const { data, error } = await supabase
      .from("mural_publicacoes")
      .select("id,titulo,resumo,conteudo,categoria,classificacao_visual,data_publicacao,data_expiracao,destaque_semana,ordem_exibicao")
      .eq("status", "publicado")
      .lte("data_publicacao", agora)
      .or(`data_expiracao.is.null,data_expiracao.gte.${agora}`)
      .order("ordem_exibicao", { ascending: true })
      .order("data_publicacao", { ascending: false })
      .limit(100);
    if (error) throw error;
    estado.publicacoes = data || [];
    renderizar();
  }

  function ligarEventos() {
    elementos.filtros.addEventListener("click", (evento) => {
      const botao = evento.target.closest("[data-mural-categoria]");
      if (!botao) return;
      estado.categoria = botao.dataset.muralCategoria;
      elementos.filtros.querySelectorAll("[data-mural-categoria]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === botao));
      });
      renderizarLista();
    });
    elementos.anterior.addEventListener("click", () => {
      const quantidade = estado.publicacoes.filter((item) => item.destaque_semana).length;
      estado.destaqueAtual = (estado.destaqueAtual - 1 + quantidade) % quantidade;
      renderizarDestaque();
    });
    elementos.proximo.addEventListener("click", () => {
      const quantidade = estado.publicacoes.filter((item) => item.destaque_semana).length;
      estado.destaqueAtual = (estado.destaqueAtual + 1) % quantidade;
      renderizarDestaque();
    });
    elementos.fecharDialogo.addEventListener("click", fecharDialogo);
    elementos.dialogo.addEventListener("click", (evento) => {
      if (evento.target === elementos.dialogo) fecharDialogo();
    });
  }

  function fecharDialogo() {
    if (typeof elementos.dialogo.close === "function") elementos.dialogo.close();
    else elementos.dialogo.removeAttribute("open");
  }

  async function iniciar() {
    ligarEventos();
    try {
      await carregarPublicacoes();
      const supabase = window.conexoesClienteSupabase?.();
      if (supabase?.channel) {
        estado.canal = supabase.channel("mural-publico-atualizacoes")
          .on("postgres_changes", { event: "*", schema: "public", table: "mural_publicacoes" }, () => {
            carregarPublicacoes().catch(() => {});
          })
          .subscribe();
      }
    } catch (erro) {
      console.error("[mural-publico] Falha ao carregar comunicados:", erro);
      elementos.grade.setAttribute("aria-busy", "false");
      elementos.status.textContent = "Não foi possível carregar os comunicados. Tente novamente mais tarde.";
      elementos.grade.replaceChildren();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar, { once: true });
  } else iniciar();
})();
