/*
 * Diálogo de confirmação de senha — núcleo de segurança do painel.
 *
 * Toda alteração (criar, editar, arquivar, reativar, excluir) passa por aqui:
 * o administrador precisa redigitar a própria senha antes que a operação
 * seja enviada ao servidor.
 *
 * Regras implementadas:
 *   • <dialog> nativo (foco preso dentro do diálogo pelo navegador);
 *   • foco inicial no campo de senha;
 *   • Esc cancela e limpa o campo;
 *   • o botão de confirmação entra em estado de carregamento durante o envio;
 *   • em caso de erro, o diálogo continua aberto e a mensagem do servidor
 *     aparece ao lado do campo (aria-invalid + role="alert");
 *   • a senha nunca é gravada em localStorage/sessionStorage/cookie nem
 *     registrada em log — ela é apagada do campo ao encerrar o diálogo;
 *   • o foco volta para o elemento que abriu o diálogo.
 */
const confirmarSenha = (function () {
    "use strict";

    let dialogo = null;
    let partes = null;

    /** Cria (uma única vez) o <dialog> de confirmação. */
    function construir() {
        dialogo = document.createElement("dialog");
        dialogo.className = "dialogo";
        dialogo.setAttribute("aria-labelledby", "confirmacao-titulo");
        dialogo.setAttribute("aria-describedby", "confirmacao-descricao");

        const cartao = document.createElement("div");
        cartao.className = "dialogo__cartao";

        const titulo = document.createElement("h2");
        titulo.className = "dialogo__titulo";
        titulo.id = "confirmacao-titulo";
        titulo.textContent = "Confirmar operação";

        const descricao = document.createElement("p");
        descricao.className = "dialogo__descricao";
        descricao.id = "confirmacao-descricao";

        const formulario = document.createElement("form");
        formulario.className = "formulario";
        formulario.noValidate = true;

        const campo = document.createElement("div");
        campo.className = "campo";

        const rotulo = document.createElement("label");
        rotulo.setAttribute("for", "confirmacao-senha");
        rotulo.append(document.createTextNode("Sua senha "));

        const obrigatorio = document.createElement("span");
        obrigatorio.className = "obrigatorio";
        obrigatorio.textContent = "obrigatório";
        rotulo.append(obrigatorio);

        const campoSenha = document.createElement("input");
        campoSenha.type = "password";
        campoSenha.id = "confirmacao-senha";
        campoSenha.name = "senha";
        campoSenha.autocomplete = "current-password";
        campoSenha.required = true;
        campoSenha.setAttribute("aria-describedby", "confirmacao-erro confirmacao-dica");

        const elementoErro = document.createElement("p");
        elementoErro.className = "erro-campo";
        elementoErro.id = "confirmacao-erro";
        elementoErro.setAttribute("role", "alert");

        const dica = document.createElement("p");
        dica.className = "ajuda";
        dica.id = "confirmacao-dica";
        dica.textContent = "A senha é conferida no servidor e não fica guardada em lugar nenhum.";

        campo.append(rotulo, campoSenha, elementoErro, dica);

        const acoes = document.createElement("div");
        acoes.className = "dialogo__acoes";

        const botaoCancelar = document.createElement("button");
        botaoCancelar.type = "button";
        botaoCancelar.className = "btn btn--neutro";
        botaoCancelar.id = "confirmacao-cancelar";
        botaoCancelar.textContent = "Cancelar";

        const botaoConfirmar = document.createElement("button");
        botaoConfirmar.type = "submit";
        botaoConfirmar.className = "btn btn--primario";
        botaoConfirmar.id = "confirmacao-confirmar";
        botaoConfirmar.textContent = "Confirmar";

        acoes.append(botaoCancelar, botaoConfirmar);
        formulario.append(campo, acoes);
        cartao.append(titulo, descricao, formulario);
        dialogo.append(cartao);
        document.body.append(dialogo);

        partes = {
            formulario,
            campoSenha,
            elementoErro,
            botaoConfirmar,
            botaoCancelar
        };

        return dialogo;
    }

    /**
     * Abre o diálogo e espera a confirmação do administrador.
     *
     * @param {{
     *   descricao: string,
     *   rotuloConfirmar?: string,
     *   aoConfirmar: (senha: string) => Promise<void>
     * }} opcoes
     * @returns {Promise<boolean>} true quando a operação foi concluída
     */
    async function pedir({ descricao, rotuloConfirmar = "Confirmar", aoConfirmar }) {
        if (!dialogo) construir();

        const { formulario, campoSenha, elementoErro, botaoConfirmar, botaoCancelar } = partes;
        const elementoDescricao = dialogo.querySelector("#confirmacao-descricao");

        elementoDescricao.textContent = descricao;
        botaoConfirmar.textContent = rotuloConfirmar;
        botaoConfirmar.dataset.textoOriginal = rotuloConfirmar;

        // Estado inicial limpo.
        campoSenha.value = "";
        campoSenha.removeAttribute("aria-invalid");
        elementoErro.textContent = "";
        botaoConfirmar.disabled = false;
        botaoConfirmar.removeAttribute("aria-busy");

        const focoAnterior = document.activeElement;

        return new Promise((resolve) => {
            let encerrado = false;

            const limpar = () => {
                campoSenha.value = "";
                elementoErro.textContent = "";
                campoSenha.removeAttribute("aria-invalid");
            };

            const fechar = (resultado) => {
                if (encerrado) return;
                encerrado = true;
                formulario.removeEventListener("submit", aoEnviar);
                campoSenha.removeEventListener("keydown", aoTeclarEnter);
                dialogo.removeEventListener("cancel", aoCancelar);
                dialogo.removeEventListener("close", aoFecharNativo);
                botaoCancelar.removeEventListener("click", aoCancelarBotao);
                if (dialogo.open) dialogo.close();
                limpar();
                focoAnterior?.focus?.({ preventScroll: true });
                resolve(resultado);
            };

            const aoCancelar = (evento) => {
                evento?.preventDefault?.();
                fechar(false);
            };

            const aoCancelarBotao = () => fechar(false);

            // Rede de segurança: se o diálogo fechar por outro caminho, a promessa resolve.
            const aoFecharNativo = () => fechar(false);

            const aoEnviar = async (evento) => {
                evento.preventDefault();

                if (!campoSenha.value) {
                    elementoErro.textContent = "Informe a sua senha para confirmar a operação.";
                    campoSenha.setAttribute("aria-invalid", "true");
                    campoSenha.focus();
                    return;
                }

                elementoErro.textContent = "";
                campoSenha.removeAttribute("aria-invalid");
                ui.definirCarregando(botaoConfirmar, true, "Confirmando...");

                try {
                    await aoConfirmar(campoSenha.value);
                    fechar(true);
                } catch (falha) {
                    console.error("[confirmarSenha] Falha ao concluir a operação:", falha);
                    ui.definirCarregando(botaoConfirmar, false);
                    botaoConfirmar.textContent = rotuloConfirmar;

                    // A senha é descartada: o usuário precisa digitá-la de novo.
                    campoSenha.value = "";
                    campoSenha.setAttribute("aria-invalid", "true");
                    elementoErro.textContent = falha?.message || "Não foi possível concluir a operação. Tente novamente.";
                    campoSenha.focus();
                }
            };

            formulario.addEventListener("submit", aoEnviar);

            /* Enter no campo de senha confirma a operação (envio implícito
               não é garantido dentro de um <dialog> em todos os navegadores). */
            const aoTeclarEnter = (evento) => {
                if (evento.key !== "Enter") return;
                evento.preventDefault();
                formulario.requestSubmit();
            };
            campoSenha.addEventListener("keydown", aoTeclarEnter);

            dialogo.addEventListener("cancel", aoCancelar);
            dialogo.addEventListener("close", aoFecharNativo);
            botaoCancelar.addEventListener("click", aoCancelarBotao);

            dialogo.showModal();
            campoSenha.focus();
        });
    }

    return Object.freeze({ pedir });
})();
