/*
 * Proteção das páginas do painel administrativo.
 *
 * Uso: carregar no <head> de toda página protegida, depois de config.js,
 * supabaseClient.js e authService.js, com <html data-auth="required">.
 * O CSS esconde o <body> enquanto o atributo existir, evitando o "flash" de
 * conteúdo protegido (ver css/admin.css).
 *
 * O que este arquivo faz:
 *   1. sem sessão válida → redireciona para login.html;
 *   2. papel insuficiente para a página → login.html?redirect=<página>;
 *   3. sessão encerrada em outra aba → volta para o login;
 *   4. preenche o cabeçalho (nome, e-mail e papel) e esconde os links de
 *      navegação que o papel não pode usar;
 *   5. avisa as páginas do painel que a sessão está pronta (evento
 *      "admin:sessao-pronta"), para que elas só carreguem os dados depois
 *      da validação.
 *
 * IMPORTANTE: isto é proteção de interface. A proteção real dos dados é feita
 * pelas políticas de RLS e pelas Edge Functions do Supabase.
 */
(function guardPainel() {
    "use strict";

    const PAGINA_LOGIN = "login.html";
    const raiz = document.documentElement;
    let saindo = false;

    function paginaAtual() {
        const partes = window.location.pathname.split("/");
        return partes[partes.length - 1] || "index.html";
    }

    function redirecionarParaLogin(manterRetorno = true) {
        const pagina = paginaAtual();
        const destino = manterRetorno && pagina !== "index.html"
            ? `${PAGINA_LOGIN}?redirect=${encodeURIComponent(pagina)}`
            : PAGINA_LOGIN;

        // replace: a página protegida não fica no histórico (o botão "voltar" não retorna a ela)
        window.location.replace(destino);
    }

    function domPronto() {
        return new Promise((resolve) => {
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", resolve, { once: true });
                return;
            }
            resolve();
        });
    }

    /** Preenche nome/e-mail/papel no cabeçalho. */
    async function preencherCabecalho(user, papel) {
        await domPronto();

        const nome = document.getElementById("usuario-nome");
        const email = document.getElementById("usuario-email");
        const etiqueta = document.getElementById("usuario-papel");

        if (nome) nome.textContent = authService.nomeDe(user);
        if (email) email.textContent = user?.email ?? "";
        if (etiqueta) {
            etiqueta.textContent = authService.ROTULOS_PAPEL[papel] || "Sem papel";
            etiqueta.dataset.papel = papel;
        }
    }

    /** Esconde os links de navegação que exigem um papel maior que o do usuário. */
    function ajustarNavegacao(papel) {
        document.querySelectorAll("[data-requer-papel]").forEach((elemento) => {
            const exigido = elemento.dataset.requerPapel;
            if (!authService.temNivel(papel, exigido)) {
                elemento.hidden = true;
            }
        });
    }

    async function verificarAcesso() {
        try {
            // 1. Checagem rápida local: sem sessão salva, nem consulta o servidor.
            const { session } = await authService.getSession();
            if (!session) {
                redirecionarParaLogin();
                return;
            }

            // 2. Validação no servidor: cobre token revogado ou usuário removido.
            const { user, error } = await authService.getUser();
            if (error || !user) {
                await authService.signOut();
                redirecionarParaLogin();
                return;
            }

            // 3. Permissão da página (ex.: administradores.html é só do administrador).
            const papel = authService.papelDe(user);
            const pagina = paginaAtual();
            if (!authService.permitido(pagina, papel)) {
                redirecionarParaLogin(true);
                return;
            }

            await preencherCabecalho(user, papel);
            ajustarNavegacao(papel);

            // 4. Libera a exibição da página e avisa os scripts das páginas.
            window.adminSessao = { user, papel, pronto: true };
            raiz.removeAttribute("data-auth");
            document.dispatchEvent(new CustomEvent("admin:sessao-pronta", { detail: window.adminSessao }));
        } catch (erro) {
            console.error("[guard] Falha ao verificar a sessão:", erro);
            redirecionarParaLogin();
        }
    }

    function vincularSaida() {
        const botao = document.getElementById("logout");
        if (!botao) return;

        botao.addEventListener("click", async (evento) => {
            evento.preventDefault();
            saindo = true;
            await authService.signOut();
            redirecionarParaLogin(false);
        });
    }

    // Sessão encerrada em outra aba ou expirada sem possibilidade de refresh.
    authService.onAuthChange((evento) => {
        if (evento === "SIGNED_OUT" && !saindo) {
            redirecionarParaLogin();
        }
    });

    verificarAcesso();

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", vincularSaida);
    } else {
        vincularSaida();
    }
})();
