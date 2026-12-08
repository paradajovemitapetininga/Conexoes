/* =============================================================================
   mural.js — Mural digital (tela nova do painel administrativo)
   -----------------------------------------------------------------------------
   Como a tela funciona
     1. Ao abrir, a aba ativa e TODOS: aparecem ate 6 comunicados resumidos e a
        lousa com os destaques da semana.
     2. A lousa troca os destaques de 3 em 3 a cada 6 segundos. As bolinhas
        permitem escolher a pagina na mao.
     3. "Ver mais" (ou "Ler na integra") leva para a aba do comunicado, mostra
        o texto completo, rola a tela ate o card e grifa ele em amarelo.
     4. Clicar no menu da esquerda filtra a categoria na hora, sem o grifo.

   Onde estao os dados
     A lista abaixo e o conteudo de exemplo do mural. Enquanto o painel nao
     tiver uma tabela de comunicados, e ela que alimenta a tela. Quando
     existir, troque apenas o corpo de carregarPublicacoes() por uma chamada
     a API: o resto do mural nao muda.

   Nada aqui depende de nome de curso nem escreve no banco.
   ============================================================================= */
(function muralDigital() {
    "use strict";

    /* =======================================================================
       1. DADOS DO MURAL (exemplo; ver nota acima)
       ======================================================================= */
    const PUBLICACOES_INICIAIS = [
        {
            id: "post-101",
            titulo: "Festival Cultural de Inverno",
            resumo: "Inscrições abertas para apresentações musicais e teatrais dos alunos.",
            textoCompleto: "Estão abertas até sexta-feira as inscrições para o Festival Cultural de Inverno do Polo 1. Todos os alunos matriculados podem inscrever grupos de música, dança ou teatro diretamente na secretaria.",
            abaDestino: "eventos",
            corTriagem: "eventos",
            data: "08/12/2026",
            destaqueSemana: true
        },
        {
            id: "post-102",
            titulo: "Novo Curso: Robótica Criativa",
            resumo: "Turmas novas para o turno da tarde com vagas limitadas.",
            textoCompleto: "O Conexões Polo 1 acaba de abrir 30 vagas para o curso gratuito de Robótica Criativa. As aulas acontecem às terças e quintas, das 14h às 16h. Traga RG e comprovante de residência.",
            abaDestino: "informacoes",
            corTriagem: "informacoes",
            data: "07/12/2026",
            destaqueSemana: true
        },
        {
            id: "post-103",
            titulo: "Aula de Teatro Cancelada Hoje",
            resumo: "Atividade suspensa por manutenção elétrica no auditório.",
            textoCompleto: "Informamos que a oficina de teatro desta terça-feira está cancelada devido à manutenção preventiva na rede elétrica do auditório principal. A reposição ocorrerá na próxima sexta-feira.",
            abaDestino: "avisos",
            corTriagem: "cancelamentos",
            data: "08/12/2026",
            destaqueSemana: true
        },
        {
            id: "post-104",
            titulo: "Horário Especial de Funcionamento",
            resumo: "Confira o expediente do Polo 1 durante o recesso administrativo.",
            textoCompleto: "Durante a próxima semana, o atendimento presencial da secretaria funcionará em horário reduzido, das 08h às 14h. As oficinas regulares seguem sem alteração.",
            abaDestino: "informacoes",
            corTriagem: "informacoes",
            data: "05/12/2026",
            destaqueSemana: false
        },
        {
            id: "post-105",
            titulo: "Atenção: Atualização Cadastral",
            resumo: "Alunos devem confirmar telefone de emergência até dia 15.",
            textoCompleto: "Pedimos a todos os alunos e responsáveis que compareçam à recepção para atualizar o telefone de contato de emergência e assinatura de autorização de imagem.",
            abaDestino: "avisos",
            corTriagem: "avisos",
            data: "04/12/2026",
            destaqueSemana: true
        },
        {
            id: "post-106",
            titulo: "Achados e Perdidos do Polo",
            resumo: "Garrafas e agasalhos aguardam retirada na portaria.",
            textoCompleto: "Diversos itens esquecidos nas salas de aula durante o mês passado estão disponíveis para retirada na portaria mediante identificação.",
            abaDestino: "outros",
            corTriagem: "informacoes",
            data: "02/12/2026",
            destaqueSemana: false
        },
        {
            id: "post-107",
            titulo: "Mostra de Artes Visuais",
            resumo: "Exposição aberta à comunidade neste sábado das 9h às 15h.",
            textoCompleto: "Venha prestigiar os trabalhos produzidos pelos alunos das oficinas de pintura, grafite e fotografia. Entrada gratuita e aberta para toda a família.",
            abaDestino: "eventos",
            corTriagem: "eventos",
            data: "01/12/2026",
            destaqueSemana: false
        }
    ];

    /* Fonte dos dados do mural. Quando existir a tabela de comunicados, este e
       o unico ponto que precisa mudar. */
    async function carregarPublicacoes() {
        return PUBLICACOES_INICIAIS;
    }

    /* =======================================================================
       2. ESTADO E ELEMENTOS DA TELA
       ======================================================================= */
    const NOMES_ABAS = {
        todos: "Visão Geral — Todos os Comunicados",
        eventos: "Eventos e Festivais",
        informacoes: "Informações Gerais",
        avisos: "Avisos e Cancelamentos",
        outros: "Outros Comunicados"
    };

    const ROTULO_TRIAGEM = {
        informacoes: "Informação",
        eventos: "Evento / Festival",
        avisos: "Aviso",
        cancelamentos: "Cancelamento"
    };

    const ITENS_POR_PAGINA = 3;
    const INTERVALO_ROTACAO = 6000;
    const LIMITE_RESUMO = 6;

    let publicacoes = [];
    let abaAtual = "todos";
    let paginaCarrossel = 0;
    let temporizador = null;

    const elementos = {};
    const semMovimento = window.matchMedia
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* =======================================================================
       1b. AJUSTES DE TELA (cabecalho e menu no celular)
       ======================================================================= */
    const CABECALHO = "header";
    const TELA_ESTREITA = "(max-width: 640px)";
    let recolhidoAutomatico = false;

    /* O cabecalho muda de altura conforme a tela; o menu lateral do celular
       precisa comecar logo abaixo dele. */
    function ajustarAlturaCabecalho() {
        const cabecalho = document.querySelector(CABECALHO);
        if (!cabecalho) return;
        document.documentElement.style.setProperty("--altura-cabecalho", cabecalho.offsetHeight + "px");
    }

    /* Acompanha o cabecalho: quando a fonte carrega ou a tela muda de largura,
       a medida e refeita e o menu do celular continua logo abaixo dele. */
    function observarCabecalho() {
        const cabecalho = document.querySelector(CABECALHO);
        if (!cabecalho) return;
        if (typeof ResizeObserver !== "undefined") {
            new ResizeObserver(ajustarAlturaCabecalho).observe(cabecalho);
        }
        if (document.fonts?.ready) {
            document.fonts.ready.then(ajustarAlturaCabecalho).catch(() => {});
        }
    }

    /* No celular o menu comeca recolhido: aberto, ele cobriria o conteudo.
       Ao voltar para uma tela larga, ele reabre sozinho. */
    function ajustarMenuLateral() {
        if (!elementos.sidebar) return;
        const estreito = window.matchMedia && window.matchMedia(TELA_ESTREITA).matches;

        if (estreito && !recolhidoAutomatico) {
            elementos.sidebar.classList.add("recolhido");
            recolhidoAutomatico = true;
        } else if (!estreito && recolhidoAutomatico) {
            elementos.sidebar.classList.remove("recolhido");
            recolhidoAutomatico = false;
        }
    }

    function pegarElementos() {
        elementos.cards = document.getElementById("cardsContainer");
        elementos.lousa = document.getElementById("lousaSection");
        elementos.carrossel = document.getElementById("carrosselContainer");
        elementos.dots = document.getElementById("dotsContainer");
        elementos.titulo = document.getElementById("tituloAba");
        elementos.sidebar = document.getElementById("sidebar");
        elementos.toggle = document.getElementById("btnToggleSidebar");
    }

    /* Escapa o texto antes de colocar na tela: quando os dados vierem do
       banco, nenhum texto pode virar código. */
    function escapar(texto) {
        return String(texto ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /* =======================================================================
       3. NAVEGAÇÃO E DESTAQUE (GRIFO)
       ======================================================================= */
    function navegarParaAba(novaAba, idCardParaGrifar = null) {
        abaAtual = novaAba;

        document.querySelectorAll(".nav-btn").forEach((botao) => {
            const ativo = botao.dataset.aba === novaAba;
            botao.classList.toggle("ativo", ativo);
            if (ativo) botao.setAttribute("aria-current", "true");
            else botao.removeAttribute("aria-current");
        });

        if (elementos.titulo) {
            elementos.titulo.textContent = NOMES_ABAS[novaAba] || String(novaAba).toUpperCase();
        }

        renderizarCards(idCardParaGrifar);
    }

    function renderizarCards(idCardParaGrifar = null) {
        if (!elementos.cards) return;
        elementos.cards.innerHTML = "";

        if (abaAtual === "todos") {
            /* Aba TODOS: ate 6 cards resumidos e a lousa embaixo. */
            if (elementos.lousa) elementos.lousa.hidden = false;
            const resumidos = publicacoes.slice(0, LIMITE_RESUMO);
            resumidos.forEach((item) => {
                elementos.cards.appendChild(criarCard(item, true));
            });
            renderizarCarrossel();
            return;
        }

        /* Abas especificas: sem lousa e com o texto completo de cada item. */
        if (elementos.lousa) elementos.lousa.hidden = true;
        const filtrados = publicacoes.filter((p) => p.abaDestino === abaAtual);

        if (!filtrados.length) {
            const aviso = document.createElement("p");
            aviso.className = "aviso-vazio";
            aviso.textContent = "Nenhuma publicação nesta categoria no momento.";
            elementos.cards.appendChild(aviso);
            return;
        }

        filtrados.forEach((item) => {
            elementos.cards.appendChild(criarCard(item, false));
        });

        /* Veio de um "Ver mais": rola ate o card e grifa. */
        if (idCardParaGrifar) {
            window.setTimeout(() => {
                const alvo = document.getElementById(idCardParaGrifar);
                if (!alvo) return;
                alvo.scrollIntoView({
                    behavior: semMovimento ? "auto" : "smooth",
                    block: "center"
                });
                alvo.classList.add("grifado");
            }, 100);
        }
    }

    function criarCard(item, modoResumo) {
        const card = document.createElement("article");
        card.className = `card ${item.corTriagem}`;
        card.id = item.id;

        const cabecalho = document.createElement("div");
        cabecalho.className = "card-header";

        const rotulo = document.createElement("span");
        rotulo.textContent = ROTULO_TRIAGEM[item.corTriagem] || "Comunicado";
        const data = document.createElement("span");
        data.textContent = item.data || "";
        cabecalho.append(rotulo, data);

        const titulo = document.createElement("h3");
        titulo.textContent = item.titulo;

        const texto = document.createElement("p");
        texto.textContent = modoResumo ? item.resumo : item.textoCompleto;

        const bloco = document.createElement("div");
        bloco.append(cabecalho, titulo, texto);
        card.appendChild(bloco);

        if (modoResumo) {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "btn-ver-mais";
            botao.dataset.aba = item.abaDestino;
            botao.dataset.id = item.id;
            botao.textContent = "Ver mais →";
            botao.setAttribute("aria-label", `Ver o comunicado completo: ${item.titulo}`);
            card.appendChild(botao);
        }

        return card;
    }

    /* =======================================================================
       4. CARROSSEL DA LOUSA (DESTAQUES DA SEMANA)
       ======================================================================= */
    function destaques() {
        return publicacoes.filter((p) => p.destaqueSemana);
    }

    function renderizarCarrossel() {
        if (!elementos.carrossel || !elementos.dots) return;

        const lista = destaques();
        const totalPaginas = Math.max(1, Math.ceil(lista.length / ITENS_POR_PAGINA));
        if (paginaCarrossel >= totalPaginas) paginaCarrossel = 0;

        const inicio = paginaCarrossel * ITENS_POR_PAGINA;
        const visiveis = lista.slice(inicio, inicio + ITENS_POR_PAGINA);

        elementos.carrossel.innerHTML = "";
        visiveis.forEach((item) => {
            const slide = document.createElement("div");
            slide.className = "slide-lousa";

            const bloco = document.createElement("div");
            const titulo = document.createElement("h4");
            titulo.textContent = item.titulo;
            const resumo = document.createElement("p");
            resumo.textContent = item.resumo;
            bloco.append(titulo, resumo);

            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "btn-ver-mais";
            botao.dataset.aba = item.abaDestino;
            botao.dataset.id = item.id;
            botao.textContent = "Ler na íntegra →";
            botao.setAttribute("aria-label", `Ler o comunicado completo: ${item.titulo}`);

            slide.append(bloco, botao);
            elementos.carrossel.appendChild(slide);
        });

        /* Bolinhas de paginação. */
        elementos.dots.innerHTML = "";
        for (let i = 0; i < totalPaginas; i += 1) {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = `dot ${i === paginaCarrossel ? "ativo" : ""}`;
            dot.dataset.pagina = String(i);
            dot.setAttribute("aria-label", `Destaques da semana: página ${i + 1}`);
            if (i === paginaCarrossel) dot.setAttribute("aria-current", "true");
            elementos.dots.appendChild(dot);
        }
    }

    function iniciarRotacao() {
        if (temporizador) window.clearInterval(temporizador);
        temporizador = window.setInterval(() => {
            if (abaAtual !== "todos") return;
            const totalPaginas = Math.ceil(destaques().length / ITENS_POR_PAGINA);
            if (totalPaginas <= 1) return;
            paginaCarrossel = (paginaCarrossel + 1) % totalPaginas;
            renderizarCarrossel();
        }, INTERVALO_ROTACAO);
    }

    /* =======================================================================
       5. EVENTOS DA TELA
       ======================================================================= */
    function ligarEventos() {
        /* Menu lateral: filtra a categoria, sem o efeito de grifo. */
        document.querySelectorAll(".nav-btn").forEach((botao) => {
            botao.addEventListener("click", () => {
                navegarParaAba(botao.dataset.aba);
            });
        });

        /* "Ver mais" e "Ler na íntegra" (delegação: não depende de onclick
           embutido, que a CSP do painel bloqueia). */
        document.addEventListener("click", (evento) => {
            const botao = evento.target.closest(".btn-ver-mais");
            if (!botao || !botao.dataset.aba) return;
            navegarParaAba(botao.dataset.aba, botao.dataset.id || null);
        });

        /* Bolinhas do carrossel. */
        if (elementos.dots) {
            elementos.dots.addEventListener("click", (evento) => {
                const dot = evento.target.closest(".dot");
                if (!dot) return;
                paginaCarrossel = Number(dot.dataset.pagina) || 0;
                renderizarCarrossel();
            });
        }

        /* Recolher/expandir o menu lateral. */
        if (elementos.toggle && elementos.sidebar) {
            elementos.toggle.addEventListener("click", () => {
                elementos.sidebar.classList.toggle("recolhido");
            });
        }
    }

    /* =======================================================================
       6. INICIALIZAÇÃO
       ======================================================================= */
    async function iniciar() {
        pegarElementos();
        ligarEventos();
        ajustarAlturaCabecalho();
        observarCabecalho();
        ajustarMenuLateral();
        window.addEventListener("resize", () => {
            ajustarAlturaCabecalho();
            ajustarMenuLateral();
        });

        try {
            publicacoes = (await carregarPublicacoes()) || [];
        } catch (erro) {
            console.error("[mural] não foi possível carregar as publicações:", erro);
            publicacoes = [];
        }

        navegarParaAba("todos");
        iniciarRotacao();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", iniciar, { once: true });
    } else {
        iniciar();
    }
})();
