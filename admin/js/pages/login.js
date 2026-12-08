/*
 * Login e recuperação de senha do painel Conexões Polo 1.
 * O callback de recuperação usa apenas a rota HTTPS oficial e nunca registra tokens.
 */
(function paginaLogin() {
    "use strict";

    const PAGINA_PADRAO = "index.html";
    const PAGINAS_CONHECIDAS = Object.freeze([
        "index.html", "cursos.html", "horarios.html", "categorias.html",
        "professores.html", "mural.html", "historico.html", "administradores.html"
    ]);
    const PADRAO_SEGURANCA = /^[a-z0-9-]+\.html$/;
    const PADRAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const REDIRECT_RECUPERACAO = "https://conexoes-polo1.vercel.app/admin/login.html";
    const TAMANHO_MINIMO_SENHA = 8;

    const ERRO_GENERICO = "E-mail ou senha inválidos.";
    const ERRO_INESPERADO = "Não foi possível entrar agora. Tente novamente em instantes.";
    const ERRO_NAO_CONFIRMADO = "Seu e-mail ainda não foi confirmado. Confira a caixa de entrada.";
    const ERRO_REDE = "Não foi possível falar com o servidor de autenticação. Verifique a conexão e tente novamente.";
    const ERRO_SEM_PERMISSAO = "Seu acesso ainda não foi liberado. Fale com a coordenação.";
    const ERRO_LINK_RECUPERACAO = "Este link de recuperação é inválido ou expirou. Solicite um novo link.";
    const SUCESSO_PEDIDO_RECUPERACAO = "Se houver uma conta para esse e-mail, enviaremos um link para redefinir a senha.";

    const formulario = document.getElementById("form-login");
    const formularioRecuperacao = document.getElementById("form-recuperacao");
    const formularioNovaSenha = document.getElementById("form-nova-senha");
    const modoLogin = document.getElementById("modo-login");
    const modoRecuperacao = document.getElementById("modo-recuperacao");
    const modoNovaSenha = document.getElementById("modo-nova-senha");
    const campoEmail = document.getElementById("campo-email");
    const campoSenha = document.getElementById("campo-senha");
    const campoEmailRecuperacao = document.getElementById("campo-email-recuperacao");
    const campoNovaSenha = document.getElementById("campo-nova-senha");
    const campoConfirmarSenha = document.getElementById("campo-confirmar-senha");
    const botaoEntrar = document.getElementById("entrar");
    const botaoSolicitarRecuperacao = document.getElementById("solicitar-recuperacao");
    const botaoSalvarSenha = document.getElementById("salvar-nova-senha");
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

    function mostrarModo(modo) {
        modoLogin.hidden = modo !== "login";
        modoRecuperacao.hidden = modo !== "recuperacao";
        modoNovaSenha.hidden = modo !== "nova-senha";
        ui.limparFeedback(feedbackErro);
        if (modo === "login") campoEmail.focus();
        if (modo === "recuperacao") campoEmailRecuperacao.focus();
        if (modo === "nova-senha") campoNovaSenha.focus();
    }

    function limparURLRecuperacao() {
        const url = new URL(window.location.href);
        ["code", "type", "error", "error_code", "error_description"].forEach((chave) => url.searchParams.delete(chave));
        url.hash = "";
        window.history.replaceState({}, document.title, `${url.pathname}${url.search}`);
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

    function validarEmail(input) {
        const email = input.value.trim().toLowerCase();
        ui.limparErroNoCampo(input);
        if (!email) {
            ui.mostrarErroNoCampo(input, "Informe o e-mail.");
            input.focus();
            return "";
        }
        if (!PADRAO_EMAIL.test(email)) {
            ui.mostrarErroNoCampo(input, "Informe um e-mail válido.");
            input.focus();
            return "";
        }
        return email;
    }

    function validarCamposLogin() {
        const email = validarEmail(campoEmail);
        ui.limparErroNoCampo(campoSenha);
        if (!email) return false;
        if (!campoSenha.value) {
            ui.mostrarErroNoCampo(campoSenha, "Informe a senha.");
            campoSenha.focus();
            return false;
        }
        return true;
    }

    async function processarCallbackRecuperacao() {
        const url = new URL(window.location.href);
        const fragmento = new URLSearchParams(url.hash.replace(/^#/, ""));
        const codigo = url.searchParams.get("code");
        const tipo = fragmento.get("type") || url.searchParams.get("type");
        const erroCallback = fragmento.get("error_code") || url.searchParams.get("error_code")
            || fragmento.get("error") || url.searchParams.get("error");
        const temDadosRecuperacao = tipo === "recovery" || Boolean(codigo) || Boolean(erroCallback);

        if (!temDadosRecuperacao) return false;
        modoLogin.hidden = true;
        modoRecuperacao.hidden = true;
        modoNovaSenha.hidden = false;

        try {
            let resultado;
            if (codigo) {
                resultado = await authService.trocarCodigoRecuperacao(codigo);
            } else {
                resultado = await authService.instalarSessaoRecuperacao(
                    fragmento.get("access_token"),
                    fragmento.get("refresh_token")
                );
            }
            if (resultado.error || !resultado.session) throw resultado.error || new Error("Sessão de recuperação ausente.");

            limparURLRecuperacao();
            ui.limparFeedback(feedbackErro);
            campoNovaSenha.focus();
        } catch (falha) {
            limparURLRecuperacao();
            modoNovaSenha.hidden = true;
            modoLogin.hidden = false;
            ui.mostrarFeedback(feedbackErro, "erro", ERRO_LINK_RECUPERACAO);
        }
        return true;
    }

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (enviando) return;
        ui.limparFeedback(feedbackErro);
        if (!validarCamposLogin()) return;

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

    document.getElementById("abrir-recuperacao").addEventListener("click", () => {
        campoEmailRecuperacao.value = campoEmail.value.trim().toLowerCase();
        mostrarModo("recuperacao");
    });

    document.querySelectorAll("[data-voltar-login]").forEach((botao) => {
        botao.addEventListener("click", () => mostrarModo("login"));
    });

    document.getElementById("cancelar-nova-senha").addEventListener("click", async () => {
        try {
            await authService.signOut("local");
        } catch (falha) {
            const descricao = authService.descreverErro(falha);
            diagnostico.registrar("recuperacao.cancelamento-erro", {
                codigo: descricao.codigo,
                status: descricao.status,
                rede: descricao.rede
            });
        } finally {
            limparURLRecuperacao();
            formularioNovaSenha.reset();
            mostrarModo("login");
        }
    });

    formularioRecuperacao.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (enviando) return;
        ui.limparFeedback(feedbackErro);
        const email = validarEmail(campoEmailRecuperacao);
        if (!email) return;

        enviando = true;
        ui.definirCarregando(botaoSolicitarRecuperacao, true, "Enviando...");
        try {
            const { error } = await authService.solicitarRecuperacao(email, REDIRECT_RECUPERACAO);
            if (error) {
                const descricao = authService.descreverErro(error);
                diagnostico.registrar("recuperacao.erro", {
                    codigo: descricao.codigo,
                    status: descricao.status,
                    rede: descricao.rede
                });
                ui.mostrarFeedback(feedbackErro, "erro", descricao.rede
                    ? ERRO_REDE
                    : "Não foi possível solicitar a recuperação agora. Tente novamente mais tarde.");
                return;
            }

            diagnostico.registrar("recuperacao.solicitada", {});
            ui.mostrarFeedback(feedbackErro, "sucesso", SUCESSO_PEDIDO_RECUPERACAO);
        } catch (falha) {
            const descricao = authService.descreverErro(falha);
            diagnostico.registrar("recuperacao.erro", {
                codigo: descricao.codigo,
                status: descricao.status,
                rede: descricao.rede
            });
            ui.mostrarFeedback(feedbackErro, "erro", descricao.rede
                ? ERRO_REDE
                : "Não foi possível solicitar a recuperação agora. Tente novamente mais tarde.");
        } finally {
            enviando = false;
            ui.definirCarregando(botaoSolicitarRecuperacao, false);
        }
    });

    formularioNovaSenha.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (enviando) return;
        ui.limparFeedback(feedbackErro);
        [campoNovaSenha, campoConfirmarSenha].forEach(ui.limparErroNoCampo);

        if (campoNovaSenha.value.length < TAMANHO_MINIMO_SENHA) {
            ui.mostrarErroNoCampo(campoNovaSenha, `Use pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`);
            campoNovaSenha.focus();
            return;
        }
        if (campoNovaSenha.value !== campoConfirmarSenha.value) {
            ui.mostrarErroNoCampo(campoConfirmarSenha, "As senhas não coincidem.");
            campoConfirmarSenha.focus();
            return;
        }

        enviando = true;
        ui.definirCarregando(botaoSalvarSenha, true, "Salvando...");
        try {
            const { user, error } = await authService.definirNovaSenha(campoNovaSenha.value);
            if (error || !user) {
                const descricao = authService.descreverErro(error);
                diagnostico.registrar("recuperacao.atualizacao-erro", {
                    codigo: descricao.codigo,
                    status: descricao.status,
                    rede: descricao.rede
                });
                ui.mostrarFeedback(feedbackErro, "erro", descricao.rede
                    ? ERRO_REDE
                    : "Não foi possível atualizar a senha. Solicite um novo link de recuperação.");
                return;
            }

            await authService.signOut("local");
            limparURLRecuperacao();
            formularioNovaSenha.reset();
            mostrarModo("login");
            ui.mostrarFeedback(feedbackErro, "sucesso", "Senha atualizada. Entre com a nova senha.");
            diagnostico.registrar("recuperacao.senha-atualizada", {});
        } catch (falha) {
            const descricao = authService.descreverErro(falha);
            diagnostico.registrar("recuperacao.atualizacao-erro", {
                codigo: descricao.codigo,
                status: descricao.status,
                rede: descricao.rede
            });
            ui.mostrarFeedback(feedbackErro, "erro", descricao.rede
                ? ERRO_REDE
                : "Não foi possível atualizar a senha. Solicite um novo link de recuperação.");
        } finally {
            enviando = false;
            ui.definirCarregando(botaoSalvarSenha, false);
        }
    });

    async function iniciar() {
        const callbackRecuperacao = await processarCallbackRecuperacao();
        if (callbackRecuperacao) return;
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
    }

    iniciar().catch((falha) => {
        const descricao = authService.descreverErro(falha);
        diagnostico.registrar("recuperacao.callback-erro", {
            codigo: descricao.codigo,
            status: descricao.status,
            rede: descricao.rede
        });
        limparURLRecuperacao();
        modoNovaSenha.hidden = true;
        modoLogin.hidden = false;
        ui.mostrarFeedback(feedbackErro, "erro", ERRO_LINK_RECUPERACAO);
    });
})();
