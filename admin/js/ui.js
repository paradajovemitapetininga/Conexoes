/*
 * Utilidades de interface compartilhadas por todas as páginas do painel.
 *
 * Não conhece o Supabase: cuida apenas de DOM, formatação e diálogos.
 */
const ui = (function () {
    "use strict";

    const HTML_ESCAPES = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    };

    const DIAS_SEMANA = Object.freeze([
        "domingo",
        "segunda-feira",
        "terça-feira",
        "quarta-feira",
        "quinta-feira",
        "sexta-feira",
        "sábado"
    ]);

    const DIAS_SEMANA_CURTO = Object.freeze([
        "Dom",
        "Seg",
        "Ter",
        "Qua",
        "Qui",
        "Sex",
        "Sáb"
    ]);

    const formatadorData = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });

    const formatadorDataHora = new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short"
    });

    /* ------------------------------------------------------------------ Texto */

    /** Escapa texto antes de interpolar em HTML (evita XSS). */
    function escapeHtml(valor) {
        return String(valor ?? "").replace(/[&<>"']/g, (caractere) => HTML_ESCAPES[caractere]);
    }

    /** "2026-09-02T17:32:00+00:00" → "02/09/2026, 14:32" (fuso local). */
    function formatarDataHora(valor) {
        if (!valor) return "";
        const data = new Date(valor);
        return Number.isNaN(data.getTime()) ? String(valor) : formatadorDataHora.format(data);
    }

    /** "2026-09-02" → "02/09/2026". */
    function formatarData(valor) {
        if (!valor) return "";
        const data = new Date(valor);
        return Number.isNaN(data.getTime()) ? String(valor) : formatadorData.format(data);
    }

    /** "08:00:00" → "08:00". */
    function formatarHora(valor) {
        if (!valor) return "";
        const partes = String(valor).split(":");
        if (partes.length < 2) return String(valor);
        return `${partes[0]}:${partes[1]}`;
    }

    /** 0 → "domingo" … 6 → "sábado". */
    function rotuloDia(indice) {
        const numero = Number(indice);
        return DIAS_SEMANA[numero] ?? "";
    }

    /** 0 → "Dom" … 6 → "Sáb". */
    function rotuloDiaCurto(indice) {
        const numero = Number(indice);
        return DIAS_SEMANA_CURTO[numero] ?? "";
    }

    /** Rótulo legível de uma linha de horário: "segunda-feira 08:00–09:00". */
    function rotuloHorario(linha) {
        const dia = rotuloDia(linha?.dia_semana);
        const inicio = formatarHora(linha?.hora_inicio);
        const fim = formatarHora(linha?.hora_fim);
        if (!dia) return "Horário";
        if (inicio && fim) return `${dia} ${inicio}–${fim}`;
        return `${dia} ${inicio || fim || ""}`.trim();
    }

    /* ------------------------------------------------------------ Formulários */

    /** Elemento `.erro-campo` dentro do mesmo `.campo` do input. */
    function elementoDeErro(input) {
        return input?.closest(".campo")?.querySelector(".erro-campo") ?? null;
    }

    /**
     * Mostra o erro de um campo: mensagem no `.erro-campo`, `aria-invalid`
     * no controle e `aria-describedby` apontando para a mensagem.
     */
    function mostrarErroNoCampo(input, mensagem) {
        if (!input) return;
        const alvo = elementoDeErro(input);

        input.setAttribute("aria-invalid", "true");

        if (!alvo) return;
        alvo.textContent = mensagem;

        const descritos = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
        if (alvo.id && !descritos.includes(alvo.id)) {
            descritos.push(alvo.id);
            input.setAttribute("aria-describedby", descritos.join(" "));
        }
    }

    /** Limpa o estado de erro do campo. */
    function limparErroNoCampo(input) {
        if (!input) return;
        input.removeAttribute("aria-invalid");
        const alvo = elementoDeErro(input);
        if (alvo) alvo.textContent = "";
    }

    /* -------------------------------------------------------------- Feedback */

    /**
     * Mostra uma mensagem de resultado.
     * @param {HTMLElement} elemento
     * @param {"sucesso"|"erro"|"info"} tipo
     * @param {string} mensagem
     */
    function mostrarFeedback(elemento, tipo, mensagem) {
        if (!elemento) return;
        elemento.textContent = mensagem;
        elemento.classList.remove("feedback--sucesso", "feedback--erro", "feedback--info");
        if (tipo === "sucesso") elemento.classList.add("feedback--sucesso");
        if (tipo === "erro") elemento.classList.add("feedback--erro");
        if (tipo === "info") elemento.classList.add("feedback--info");
    }

    function limparFeedback(elemento) {
        if (!elemento) return;
        elemento.textContent = "";
        elemento.classList.remove("feedback--sucesso", "feedback--erro", "feedback--info");
    }

    /* --------------------------------------------------------------- Botões */

    /** Desabilita o botão e troca o texto enquanto uma ação assíncrona roda. */
    function definirCarregando(botao, carregando, texto = "Aguarde...") {
        if (!botao) return;

        if (carregando) {
            botao.dataset.textoOriginal = botao.textContent;
            botao.textContent = texto;
            botao.disabled = true;
            botao.setAttribute("aria-busy", "true");
            return;
        }

        botao.textContent = botao.dataset.textoOriginal ?? botao.textContent;
        botao.disabled = false;
        botao.removeAttribute("aria-busy");
    }

    /* ------------------------------------------------------------- Diálogos */

    /**
     * Confirmação simples (sim/não) em um <dialog> nativo.
     * O foco fica preso dentro do diálogo e volta para o elemento que o abriu.
     * @returns {Promise<boolean>}
     */
    async function confirmar({ titulo, mensagem, rotuloConfirmar = "Confirmar", rotuloCancelar = "Cancelar", perigo = true }) {
        const dialogo = document.createElement("dialog");
        dialogo.className = "dialogo";
        dialogo.setAttribute("aria-labelledby", "dialogo-confirmacao-titulo");
        dialogo.setAttribute("aria-describedby", "dialogo-confirmacao-mensagem");

        const cartao = document.createElement("div");
        cartao.className = "dialogo__cartao";

        const cabecalho = document.createElement("h2");
        cabecalho.className = "dialogo__titulo";
        cabecalho.id = "dialogo-confirmacao-titulo";
        cabecalho.textContent = titulo;

        const texto = document.createElement("p");
        texto.className = "dialogo__mensagem";
        texto.id = "dialogo-confirmacao-mensagem";
        texto.textContent = mensagem;

        const acoes = document.createElement("div");
        acoes.className = "dialogo__acoes";

        const botaoCancelar = document.createElement("button");
        botaoCancelar.type = "button";
        botaoCancelar.className = "btn btn--neutro";
        botaoCancelar.textContent = rotuloCancelar;

        const botaoConfirmar = document.createElement("button");
        botaoConfirmar.type = "button";
        botaoConfirmar.className = perigo ? "btn btn--perigo" : "btn btn--primario";
        botaoConfirmar.textContent = rotuloConfirmar;

        acoes.append(botaoCancelar, botaoConfirmar);
        cartao.append(cabecalho, texto, acoes);
        dialogo.append(cartao);
        document.body.append(dialogo);

        const focoAnterior = document.activeElement;

        return new Promise((resolve) => {
            let resolvido = false;

            const fechar = (resultado) => {
                if (resolvido) return;
                resolvido = true;
                dialogo.close();
                dialogo.remove();
                focoAnterior?.focus?.({ preventScroll: true });
                resolve(resultado);
            };

            dialogo.addEventListener("cancel", (evento) => {
                evento.preventDefault();
                fechar(false);
            });

            dialogo.addEventListener("click", (evento) => {
                if (evento.target === dialogo) fechar(false);
            });

            botaoCancelar.addEventListener("click", () => fechar(false));
            botaoConfirmar.addEventListener("click", () => fechar(true));

            dialogo.showModal();
            // Foco inicial em "Cancelar": um Enter acidental não executa a ação destrutiva.
            botaoCancelar.focus();
        });
    }

    /* ------------------------------------------------------------- Movemento */

    /** true quando o usuário pediu menos animação no sistema. */
    function movimentoReduzido() {
        return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    }

    /** Rola a página até um elemento respeitando "prefers-reduced-motion". */
    function rolarPara(elemento) {
        if (!elemento) return;
        elemento.scrollIntoView({
            behavior: movimentoReduzido() ? "auto" : "smooth",
            block: "start"
        });
        elemento.focus?.({ preventScroll: true });
    }

    /* ------------------------------------------------------------- Área de transferência */

    /** Copia um texto para a área de transferência (com alternativa para navegadores antigos). */
    async function copiarTexto(texto) {
        const valor = String(texto ?? "");
        if (!valor) return false;

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(valor);
                return true;
            }
        } catch (erro) {
            console.warn("[ui] Não foi possível usar a área de transferência:", erro);
        }

        try {
            const area = document.createElement("textarea");
            area.value = valor;
            area.setAttribute("readonly", "");
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.append(area);
            area.select();
            const copiou = document.execCommand("copy");
            area.remove();
            return copiou;
        } catch (erro) {
            console.warn("[ui] Não foi possível copiar o texto:", erro);
            return false;
        }
    }

    /* ------------------------------------------------------------- Paginação */

    function totalDePaginas(total, porPagina) {
        return Math.max(1, Math.ceil((total ?? 0) / porPagina));
    }

    /**
     * Controle de paginação reutilizável (Anterior / Página X de Y / Próxima).
     * @param {HTMLElement} container
     * @param {{ onChange: (pagina: number) => void }} opcoes
     */
    function criarPaginacao(container, { onChange }) {
        let atual = { pagina: 1, porPagina: 10, total: 0 };

        container.addEventListener("click", (evento) => {
            const botao = evento.target.closest("button[data-pagina]");
            if (!botao || botao.disabled) return;
            onChange(Number(botao.dataset.pagina));
        });

        function render({ pagina, porPagina, total }) {
            atual = { pagina, porPagina, total };
            const paginas = totalDePaginas(total, porPagina);

            if (!total) {
                container.innerHTML = "";
                return;
            }

            const primeiro = (pagina - 1) * porPagina + 1;
            const ultimo = Math.min(pagina * porPagina, total);

            container.innerHTML = `
                <nav class="paginacao" aria-label="Paginação">
                    <button type="button" class="btn btn--neutro btn--pequeno" data-pagina="${pagina - 1}"
                        ${pagina <= 1 ? "disabled" : ""}>Anterior</button>
                    <span class="paginacao__info" aria-live="polite">
                        ${primeiro}–${ultimo} de ${total} · Página ${pagina} de ${paginas}
                    </span>
                    <button type="button" class="btn btn--neutro btn--pequeno" data-pagina="${pagina + 1}"
                        ${pagina >= paginas ? "disabled" : ""}>Próxima</button>
                </nav>
            `;
        }

        return Object.freeze({
            render,
            get estado() { return { ...atual }; }
        });
    }

    /* ----------------------------------------------------------------- Sessão */

    /** Executa o callback assim que o guard.js validar a sessão. */
    function quandoPronto(callback) {
        if (window.adminSessao?.pronto) {
            callback(window.adminSessao);
            return;
        }
        document.addEventListener("admin:sessao-pronta", (evento) => callback(evento.detail), { once: true });
    }

    /** Papel do usuário logado ("" enquanto a sessão não é validada). */
    function papel() {
        return window.adminSessao?.papel ?? "";
    }

    /** true para administrador e editor (podem alterar o catálogo). */
    function podeEditar() {
        return authService.temNivel(papel(), "editor");
    }

    /** true apenas para administrador (podem excluir registros). */
    function podeExcluir() {
        return authService.temNivel(papel(), "administrador");
    }

    return Object.freeze({
        DIAS_SEMANA,
        escapeHtml,
        formatarDataHora,
        formatarData,
        formatarHora,
        rotuloDia,
        rotuloDiaCurto,
        rotuloHorario,
        mostrarErroNoCampo,
        limparErroNoCampo,
        mostrarFeedback,
        limparFeedback,
        definirCarregando,
        confirmar,
        movimentoReduzido,
        rolarPara,
        copiarTexto,
        totalDePaginas,
        criarPaginacao,
        quandoPronto,
        papel,
        podeEditar,
        podeExcluir
    });
})();
