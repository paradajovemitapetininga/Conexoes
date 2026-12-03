/*
 * Guarda das páginas administrativas. Valida sessão e perfil antes de liberar
 * o corpo da página; a segurança dos dados continua nas políticas do servidor.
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

    function redirecionarParaLogin({ manterRetorno = true, motivo = "" } = {}) {
        const pagina = paginaAtual();
        const params = new URLSearchParams();
        if (manterRetorno && pagina !== PAGINA_LOGIN) params.set("redirect", pagina);
        if (motivo) params.set("motivo", motivo);
        const query = params.toString();
        window.location.replace(query ? `${PAGINA_LOGIN}?${query}` : PAGINA_LOGIN);
    }

    function domPronto() {
        return new Promise((resolve) => {
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", resolve, { once: true });
            } else resolve();
        });
    }

    async function preencherCabecalho(user, papel) {
        await domPronto();
        const nome = document.getElementById("usuario-nome");
        const email = document.getElementById("usuario-email");
        const etiqueta = document.getElementById("usuario-papel");
        if (nome) nome.textContent = authService.nomeDe(user);
        if (email) email.textContent = user?.email ?? "";
        if (etiqueta) {
            etiqueta.textContent = authService.ROTULOS_PAPEL[papel] || "Sem perfil";
            etiqueta.dataset.papel = papel;
        }
    }

    function ajustarNavegacao(papel) {
        document.querySelectorAll("[data-requer-papel]").forEach((elemento) => {
            if (!authService.temNivel(papel, elemento.dataset.requerPapel)) elemento.hidden = true;
        });
    }

    function registrarAcesso(evento, dados = {}) {
        diagnostico.registrar(evento, { pagina: paginaAtual(), papel: "", ...dados });
    }

    async function verificarAcesso() {
        const pagina = paginaAtual();
        let session = null;
        try {
            // Primeiro apenas a sessão local: sem ela não há consulta de rede.
            const resultado = await authService.getSession();
            session = resultado.session;
            if (!session) {
                registrarAcesso("acesso.sem-sessao");
                redirecionarParaLogin();
                return;
            }

            let usuario = null;
            let erro = resultado.error;
            try {
                const validacao = await authService.getUser();
                usuario = validacao.user;
                erro = validacao.error;
            } catch (falha) {
                erro = falha;
            }

            if (erro || !usuario) {
                const descricao = authService.descreverErro(erro);
                const papelLocal = authService.papelDe(session.user);
                if (descricao.rede && session.user) {
                    registrarAcesso("acesso.sem-rede", {
                        status: descricao.status,
                        codigo: descricao.codigo,
                        rede: true,
                        papel: papelLocal
                    });
                    usuario = session.user;
                } else if (descricao.status === 400 || descricao.status === 401 || descricao.status === 403) {
                    // Recusa explícita do servidor: encerra a sessão local.
                    registrarAcesso("acesso.sessao-invalida", {
                        status: descricao.status,
                        codigo: descricao.codigo,
                        papel: papelLocal
                    });
                    await authService.signOut();
                    redirecionarParaLogin({ motivo: "sessao-expirada" });
                    return;
                } else if (session.user) {
                    // Erro transitório ou inesperado não equivale a token recusado.
                    registrarAcesso("acesso.erro", {
                        status: descricao.status,
                        codigo: descricao.codigo,
                        papel: papelLocal
                    });
                    usuario = session.user;
                } else {
                    registrarAcesso("acesso.erro", {
                        status: descricao.status,
                        codigo: descricao.codigo,
                        papel: ""
                    });
                    redirecionarParaLogin();
                    return;
                }
            }

            const papel = authService.papelDe(usuario);
            if (!authService.temPapel(papel)) {
                registrarAcesso("acesso.sem-papel", { papel });
                await authService.signOut();
                redirecionarParaLogin({ motivo: "sem-permissao" });
                return;
            }

            if (!authService.permitido(pagina, papel)) {
                registrarAcesso("acesso.pagina-sem-permissao", { papel });
                redirecionarParaLogin({ manterRetorno: true, motivo: "sem-permissao" });
                return;
            }

            await preencherCabecalho(usuario, papel);
            ajustarNavegacao(papel);
            window.adminSessao = { user: usuario, papel, pronto: true };
            raiz.removeAttribute("data-auth");
            document.dispatchEvent(new CustomEvent("admin:sessao-pronta", { detail: window.adminSessao }));
        } catch (erro) {
            const descricao = authService.descreverErro(erro);
            diagnostico.registrar("acesso.erro", {
                pagina,
                status: descricao.status,
                codigo: descricao.codigo,
                rede: descricao.rede,
                papel: authService.papelDe(session?.user)
            });
            // Não executar signOut por falha inesperada; o JWT local permanece.
            redirecionarParaLogin();
        }
    }

    function vincularSaida() {
        const botao = document.getElementById("logout");
        if (!botao) return;
        botao.addEventListener("click", async (evento) => {
            evento.preventDefault();
            saindo = true;
            const { error } = await authService.signOut();
            diagnostico.registrar("sessao.saiu", {
                pagina: paginaAtual(),
                codigo: error?.code ?? "",
                papel: window.adminSessao?.papel ?? ""
            });
            redirecionarParaLogin({ manterRetorno: false });
        });
    }

    authService.onAuthChange((evento) => {
        if (evento === "SIGNED_OUT" && !saindo) {
            diagnostico.registrar("sessao.encerrada-em-outra-aba", {
                pagina: paginaAtual(),
                papel: window.adminSessao?.papel ?? ""
            });
            redirecionarParaLogin({ motivo: "sessao-expirada" });
        }
    });

    verificarAcesso();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", vincularSaida);
    } else vincularSaida();
})();
