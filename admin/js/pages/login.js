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
    const ERRO_NAO_CONFIRMADO = "Seu e-mail ainda não foi confirmado. Confira a caixa de entrada ou peça um novo link de confirmação.";
    const ERRO_REDE = "Não foi possível falar com o servidor de autenticação. Verifique a conexão e tente novamente.";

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

    /**
     * Traduz o erro do Supabase Auth em uma mensagem de tela.
     *
     * Cada causa tem uma mensagem própria: antes, qualquer erro 400 virava
     * "E-mail ou senha inválidos." — inclusive "e-mail não confirmado" e
     * "usuário não encontrado", que são problemas diferentes do que a
     * mensagem sugeria.
     *
     * @param {{status?:number, code?:string, message?:string}|null} error
     * @returns {string}
     */
    function mensagemParaErro(error) {
        const { status, codigo, rede } = authService.descreverErro(error);

        if (codigo === "email_not_confirmed") return ERRO_NAO_CONFIRMADO;
        if (rede) return ERRO_REDE;

        // 400 / invalid_credentials: credencial errada OU e-mail inexistente.
        // A mensagem é genérica de propósito: não revela se o e-mail existe.
        if (codigo === "invalid_credentials" || codigo === "user_not_found" || status === 400) {
            return ERRO_GENERICO;
        }

        return ERRO_INESPERADO;
    }

    /** Mostra a mensagem correspondente ao motivo pelo qual o painel devolveu o usuário. */
    function mostrarMotivo() {
        const motivo = new URLSearchParams(window.location.search).get("motivo");
        if (!motivo) return;

        if (motivo === "sem-permissao") {
            ui.mostrarFeedback(
                feedbackErro,
                "erro",
                "Seu acesso não tem permissão para o painel administrativo. Fale com o administrador."
            );
            return;
        }

        if (motivo === "sessao-expirada") {
            ui.mostrarFeedback(
                feedbackErro,
                "info",
                "Sua sessão expirou. Entre novamente para continuar."
            );
        }
    }

    /** Se já existe sessão válida, entra direto no painel. */
    async function verificarSessaoExistente() {
        const { session } = await authService.getSession();
        if (!session) return;

        const { user } = await authService.getUser();
        if (!user) return;

        const papel = authService.papelDe(user);
        if (!authService.temPapel(papel)) {
            await authService.signOut();
            ui.mostrarFeedback(
                feedbackErro,
                "erro",
                "Seu acesso não tem permissão para o painel administrativo. Fale com o administrador."
            );
            return;
        }

        irParaPainel(papel);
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
                const descricao = authService.descreverErro(error);

                // Registro sem a senha: só o código e o status do erro.
                diagnostico.registrar("login.falha", {
                    codigo: descricao.codigo,
                    status: descricao.status,
                    email: campoEmail.value.trim()
                });

                ui.mostrarFeedback(feedbackErro, "erro", mensagemParaErro(error));
                campoSenha.value = "";
                campoSenha.focus();
                return;
            }

            const papel = authService.papelDe(user);

            // Autenticado sem papel: encerra a sessão e explica o motivo.
            if (!authService.temPapel(papel)) {
                diagnostico.registrar("login.sem-papel", { email: user.email });
                await authService.signOut();
                ui.mostrarFeedback(
                    feedbackErro,
                    "erro",
                    "Seu acesso não tem permissão para o painel administrativo. Fale com o administrador."
                );
                return;
            }

            diagnostico.registrar("login.ok", { email: user.email, papel });

            irParaPainel(papel);
        } catch (falha) {
            console.error("[login] Erro inesperado:", falha);
            diagnostico.registrar("login.erro", {
                mensagem: String(falha?.message ?? falha)
            });
            ui.mostrarFeedback(feedbackErro, "erro", ERRO_INESPERADO);
        } finally {
            ui.definirCarregando(botaoEntrar, false);
        }
    });

    mostrarMotivo();

    verificarSessaoExistente().catch((falha) => {
        console.error("[login] Falha ao verificar sessão existente:", falha);
    });
})();
