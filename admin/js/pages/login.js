/*
 * Página de login do painel (admin/login.html).
 *
 * Depois de entrar, redireciona para a página pedida (parâmetro ?redirect=),
 * desde que a página exista no painel e seja permitida para o papel do
 * usuário. Qualquer outro destino leva ao painel inicial.
 */
(function paginaLogin() {
    "use strict";

    const PAGINA_PADRAO = "index.html";
    const PAGINAS_CONHECIDAS = [
        "index.html",
        "cursos.html",
        "horarios.html",
        "categorias.html",
        "professores.html",
        "historico.html",
        "administradores.html"
    ];

    const PADRAO_SEGURANCA = /^[a-z0-9-]+\.html$/;
    const PADRAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const ERRO_GENERICO = "E-mail ou senha inválidos.";
    const ERRO_INESPERADO = "Não foi possível entrar agora. Tente novamente em instantes.";

    const formulario = document.getElementById("form-login");
    const campoEmail = document.getElementById("campo-email");
    const campoSenha = document.getElementById("campo-senha");
    const botaoEntrar = document.getElementById("entrar");
    const feedbackErro = document.getElementById("login-erro");

    /** Devolve a página de destino, validando nome e permissão do papel. */
    function resolverDestino(papel) {
        const pedido = new URLSearchParams(window.location.search).get("redirect");

        if (!pedido || !PADRAO_SEGURANCA.test(pedido) || pedido === "login.html") {
            return PAGINA_PADRAO;
        }

        if (!PAGINAS_CONHECIDAS.includes(pedido)) {
            return PAGINA_PADRAO;
        }

        // A página existe, mas o papel do usuário não pode abrir: vai para o painel.
        if (!authService.permitido(pedido, papel)) {
            return PAGINA_PADRAO;
        }

        return pedido;
    }

    function irParaPainel(papel) {
        window.location.replace(resolverDestino(papel));
    }

    /** Se já existe sessão válida, entra direto no painel. */
    async function verificarSessaoExistente() {
        const { session } = await authService.getSession();
        if (!session) return;

        const { user } = await authService.getUser();
        if (user) irParaPainel(authService.papelDe(user));
    }

    function validarCampos() {
        let valido = true;

        ui.limparErroNoCampo(campoEmail);
        ui.limparErroNoCampo(campoSenha);

        const email = campoEmail.value.trim();
        if (!email) {
            ui.mostrarErroNoCampo(campoEmail, "Informe o e-mail.");
            valido = false;
        } else if (!PADRAO_EMAIL.test(email)) {
            ui.mostrarErroNoCampo(campoEmail, "Informe um e-mail válido.");
            valido = false;
        }

        if (!campoSenha.value) {
            ui.mostrarErroNoCampo(campoSenha, "Informe a senha.");
            valido = false;
        }

        if (!valido) {
            formulario.querySelector("[aria-invalid='true']")?.focus();
        }

        return valido;
    }

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        ui.limparFeedback(feedbackErro);

        if (!validarCampos()) return;

        ui.definirCarregando(botaoEntrar, true, "Entrando...");

        try {
            const { user, error } = await authService.signIn(campoEmail.value.trim(), campoSenha.value);

            if (error || !user) {
                // 400 = credenciais inválidas. Mensagem genérica: não revela se o e-mail existe.
                const mensagem = error?.status === 400 ? ERRO_GENERICO : ERRO_INESPERADO;
                ui.mostrarFeedback(feedbackErro, "erro", mensagem);
                campoSenha.value = "";
                campoSenha.focus();
                return;
            }

            irParaPainel(authService.papelDe(user));
        } catch (falha) {
            console.error("[login] Erro inesperado:", falha);
            ui.mostrarFeedback(feedbackErro, "erro", ERRO_INESPERADO);
        } finally {
            ui.definirCarregando(botaoEntrar, false);
        }
    });

    verificarSessaoExistente().catch((falha) => {
        console.error("[login] Falha ao verificar sessão existente:", falha);
    });
})();
