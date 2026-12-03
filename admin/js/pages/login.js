/*
 * Página de login do painel (admin/login.html).
 * O redirect só aceita páginas conhecidas e autorizadas para o papel atual.
 */
(function paginaLogin() {
    "use strict";

    const PAGINA_PADRAO = "index.html";
    const PAGINAS_CONHECIDAS = Object.freeze([
        "index.html", "cursos.html", "horarios.html", "categorias.html",
        "professores.html", "historico.html", "administradores.html"
    ]);
    const PADRAO_SEGURANCA = /^[a-z0-9-]+\.html$/;
    const PADRAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const ERRO_GENERICO = "E-mail ou senha inválidos.";
    const ERRO_INESPERADO = "Não foi possível entrar agora. Tente novamente em instantes.";
    const ERRO_NAO_CONFIRMADO = "Seu e-mail ainda não foi confirmado. Confira a caixa de entrada.";
    const ERRO_REDE = "Não foi possível falar com o servidor de autenticação. Verifique a conexão e tente novamente.";
    const ERRO_SEM_PERMISSAO = "Seu acesso ainda não foi liberado. Fale com a coordenação.";

    const formulario = document.getElementById("form-login");
    const campoEmail = document.getElementById("campo-email");
    const campoSenha = document.getElementById("campo-senha");
    const botaoEntrar = document.getElementById("entrar");
    const feedbackErro = document.getElementById("login-erro");
    let enviando = false;

    function resolverDestino(papel) {
        const params = new URLSearchParams(window.location.search);
        const pedido = params.get("redirect");
        if (!pedido || !PADRAO_SEGURANCA.test(pedido) || pedido === "login.html") return PAGINA_PADRAO;
        if (!PAGINAS_CONHECIDAS.includes(pedido)) return PAGINA_PADRAO;
        if (!authService.permitido(pedido, papel)) return PAGINA_PADRAO;
        return pedido;
    }

    function irParaPainel(papel) {
        window.location.replace(resolverDestino(papel));
    }

    function mensagemParaErro(error) {
        const { codigo, rede } = authService.descreverErro(error);
        if (codigo === "email_not_confirmed") return ERRO_NAO_CONFIRMADO;
        if (rede) return ERRO_REDE;
        if (codigo === "invalid_credentials" || codigo === "user_not_found") return ERRO_GENERICO;
        return ERRO_INESPERADO;
    }

    function mostrarMotivo() {
        const motivo = new URLSearchParams(window.location.search).get("motivo");
        if (motivo === "sem-permissao") {
            ui.mostrarFeedback(feedbackErro, "erro", ERRO_SEM_PERMISSAO);
        } else if (motivo === "sessao-expirada") {
            ui.mostrarFeedback(feedbackErro, "info", "Sua sessão expirou. Entre novamente para continuar.");
        }
    }

    /** Reusa uma sessão salva; se a rede cair, não descarta o JWT local. */
    async function verificarSessaoExistente() {
        let resultadoSessao;
        try {
            resultadoSessao = await authService.getSession();
        } catch (erro) {
            const descricao = authService.descreverErro(erro);
            diagnostico.registrar("login.erro", {
                codigo: descricao.codigo,
                status: descricao.status,
                rede: descricao.rede,
                papel: ""
            });
            return;
        }

        const session = resultadoSessao?.session;
        if (!session) return;

        let usuario = null;
        let erroValidacao = resultadoSessao.error;
        try {
            const validacao = await authService.getUser();
            usuario = validacao.user;
            erroValidacao = validacao.error;
        } catch (erro) {
            erroValidacao = erro;
        }

        if (erroValidacao || !usuario) {
            const descricao = authService.descreverErro(erroValidacao);
            if (descricao.rede && session.user) {
                usuario = session.user;
                const papelLocal = authService.papelDe(usuario);
                diagnostico.registrar("acesso.sem-rede", {
                    pagina: "login.html",
                    codigo: descricao.codigo,
                    status: descricao.status,
                    rede: true,
                    papel: papelLocal
                });
            } else if (erroValidacao && [400, 401, 403].includes(descricao.status)) {
                await authService.signOut();
                diagnostico.registrar("acesso.sessao-invalida", {
                    pagina: "login.html",
                    codigo: descricao.codigo,
                    status: descricao.status,
                    papel: ""
                });
                return;
            } else if (session.user) {
                // Erros transitórios/inesperados não são uma recusa explícita.
                usuario = session.user;
                diagnostico.registrar("acesso.erro", {
                    pagina: "login.html",
                    codigo: descricao.codigo,
                    status: descricao.status,
                    papel: authService.papelDe(usuario)
                });
            }
        }

        if (!usuario) return;
        const papel = authService.papelDe(usuario);
        if (!authService.temPapel(papel)) {
            diagnostico.registrar("login.sem-papel", { papel });
            await authService.signOut();
            ui.mostrarFeedback(feedbackErro, "erro", ERRO_SEM_PERMISSAO);
            return;
        }

        diagnostico.registrar("login.ok", { papel });
        irParaPainel(papel);
    }

    function validarCampos() {
        let valido = true;
        ui.limparErroNoCampo(campoEmail);
        ui.limparErroNoCampo(campoSenha);

        const email = campoEmail.value.trim().toLowerCase();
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
        if (!valido) formulario.querySelector("[aria-invalid='true']")?.focus();
        return valido;
    }

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (enviando) return;
        ui.limparFeedback(feedbackErro);
        if (!validarCampos()) return;

        enviando = true;
        ui.definirCarregando(botaoEntrar, true, "Entrando...");
        try {
            const { user, error } = await authService.signIn(campoEmail.value.trim().toLowerCase(), campoSenha.value);
            if (error || !user) {
                const descricao = authService.descreverErro(error);
                diagnostico.registrar("login.falha", {
                    codigo: descricao.codigo,
                    status: descricao.status,
                    rede: descricao.rede,
                    papel: ""
                });
                ui.mostrarFeedback(feedbackErro, "erro", mensagemParaErro(error));
                campoSenha.value = "";
                campoSenha.focus();
                return;
            }

            const papel = authService.papelDe(user);
            if (!authService.temPapel(papel)) {
                diagnostico.registrar("login.sem-papel", { papel });
                await authService.signOut();
                ui.mostrarFeedback(feedbackErro, "erro", ERRO_SEM_PERMISSAO);
                return;
            }

            diagnostico.registrar("login.ok", { papel });
            irParaPainel(papel);
        } catch (falha) {
            const descricao = authService.descreverErro(falha);
            diagnostico.registrar("login.erro", {
                codigo: descricao.codigo,
                status: descricao.status,
                rede: descricao.rede,
                papel: ""
            });
            ui.mostrarFeedback(feedbackErro, "erro", descricao.rede ? ERRO_REDE : ERRO_INESPERADO);
        } finally {
            enviando = false;
            ui.definirCarregando(botaoEntrar, false);
        }
    });

    mostrarMotivo();
    verificarSessaoExistente().catch((falha) => {
        const descricao = authService.descreverErro(falha);
        diagnostico.registrar("login.erro", {
            codigo: descricao.codigo,
            status: descricao.status,
            rede: descricao.rede,
            papel: ""
        });
    });
})();
