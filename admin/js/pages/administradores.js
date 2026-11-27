/*
 * Página de administradores do painel (admin/administradores.html) — quem tem
 * acesso ao painel: listar, criar, editar, desativar/reativar e excluir.
 *
 * O cadastro de administradores NÃO é público: as contas são do Supabase
 * Auth e o papel vive em app_metadata, gravado só pelo servidor. Por isso
 * tudo passa pela Edge Function admin-usuarios, que exige o papel
 * "administrador" de quem está chamando.
 *
 * Observação: a Edge Function admin-usuarios não pede a senha do
 * administrador (ela já exige sessão com papel de administrador). Por isso a
 * confirmação de exclusão aqui é a confirmação simples, sem reautenticação.
 *
 * Depende de: api, ui, authService.
 */
(function paginaAdministradores() {
    "use strict";

    const COLUNAS = 7;
    const POR_PAGINA = 20;
    const TAMANHO_MINIMO_SENHA = 8;
    const PADRAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const ROTULOS_PAPEL = {
        administrador: "Administrador",
        editor: "Editor",
        leitor: "Leitor"
    };

    const ROTULOS_STATUS = {
        ativo: "Ativo",
        inativo: "Inativo"
    };

    const elementos = {
        corpo: document.getElementById("lista-administradores"),
        contagem: document.getElementById("contagem-administradores"),
        feedback: document.getElementById("feedback-administradores"),
        erro: document.getElementById("erro-administradores"),
        botaoNovo: document.getElementById("novo-administrador"),
        secaoFormulario: document.getElementById("formulario-administrador"),
        tituloFormulario: document.getElementById("titulo-formulario-administrador"),
        formulario: document.getElementById("form-administrador"),
        feedbackFormulario: document.getElementById("erro-form-administrador"),
        campoNome: document.getElementById("campo-administrador-nome"),
        campoEmail: document.getElementById("campo-administrador-email"),
        campoSenha: document.getElementById("campo-administrador-senha"),
        ajudaSenha: document.getElementById("ajuda-senha-administrador"),
        campoPapel: document.getElementById("campo-administrador-papel"),
        campoStatus: document.getElementById("campo-administrador-status"),
        botaoSalvar: document.getElementById("salvar-administrador"),
        botaoCancelar: document.getElementById("cancelar-administrador"),
        paginacao: document.getElementById("paginacao-administradores")
    };

    const estado = {
        pagina: 1,
        usuarios: [],
        editandoId: null,
        usuarioAtualId: null
    };

    const paginador = ui.criarPaginacao(elementos.paginacao, {
        onChange: (pagina) => carregar(pagina)
    });

    /* ------------------------------------------------------------- Validação */

    function validarFormulario() {
        let valido = true;

        [
            elementos.campoNome,
            elementos.campoEmail,
            elementos.campoSenha,
            elementos.campoPapel,
            elementos.campoStatus
        ].forEach((campo) => ui.limparErroNoCampo(campo));

        const nome = elementos.campoNome.value.trim();
        if (nome.length < 2) {
            ui.mostrarErroNoCampo(elementos.campoNome, "Informe o nome (de 2 a 100 caracteres).");
            valido = false;
        } else if (nome.length > 100) {
            ui.mostrarErroNoCampo(elementos.campoNome, "O nome deve ter no máximo 100 caracteres.");
            valido = false;
        }

        const email = elementos.campoEmail.value.trim();
        if (!email) {
            ui.mostrarErroNoCampo(elementos.campoEmail, "Informe o e-mail.");
            valido = false;
        } else if (!PADRAO_EMAIL.test(email)) {
            ui.mostrarErroNoCampo(elementos.campoEmail, "Informe um e-mail válido.");
            valido = false;
        }

        const senha = elementos.campoSenha.value;
        if (estado.editandoId === null && !senha) {
            ui.mostrarErroNoCampo(elementos.campoSenha, "A senha é obrigatória para novos acessos.");
            valido = false;
        } else if (senha && senha.length < TAMANHO_MINIMO_SENHA) {
            ui.mostrarErroNoCampo(elementos.campoSenha, `A senha deve ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres.`);
            valido = false;
        }

        if (!ROTULOS_PAPEL[elementos.campoPapel.value]) {
            ui.mostrarErroNoCampo(elementos.campoPapel, "Selecione um papel.");
            valido = false;
        }

        if (!ROTULOS_STATUS[elementos.campoStatus.value]) {
            ui.mostrarErroNoCampo(elementos.campoStatus, "Selecione uma situação.");
            valido = false;
        }

        if (!valido) {
            elementos.formulario.querySelector("[aria-invalid='true']")?.focus();
        }

        return valido;
    }

    function limparFormulario() {
        elementos.formulario.reset();
        elementos.campoNome.value = "";
        elementos.campoEmail.value = "";
        elementos.campoSenha.value = "";
        elementos.campoPapel.value = "leitor";
        elementos.campoStatus.value = "ativo";

        [
            elementos.campoNome,
            elementos.campoEmail,
            elementos.campoSenha,
            elementos.campoPapel,
            elementos.campoStatus
        ].forEach((campo) => ui.limparErroNoCampo(campo));

        ui.limparFeedback(elementos.feedbackFormulario);
        estado.editandoId = null;
    }

    /* ---------------------------------------------------------------- Tabela */

    function mensagemNaTabela(mensagem) {
        elementos.corpo.innerHTML = `
            <tr>
                <td colspan="${COLUNAS}" class="estado-vazio">${ui.escapeHtml(mensagem)}</td>
            </tr>`;
    }

    function linhaDoUsuario(usuario) {
        const id = ui.escapeHtml(usuario.id);
        const nome = usuario.nome || usuario.email || "—";
        const mesmoUsuario = usuario.id === estado.usuarioAtualId;

        const papel = ROTULOS_PAPEL[usuario.papel] || usuario.papel || "—";
        const status = ROTULOS_STATUS[usuario.status] || usuario.status || "—";

        const botaoSituacao = usuario.status === "inativo"
            ? `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="reativar" data-id="${id}">Reativar</button>`
            : `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="desativar" data-id="${id}" ${mesmoUsuario ? 'disabled title="Você não pode desativar a sua própria conta"' : ""}>Desativar</button>`;

        const botaoExcluir = mesmoUsuario
            ? `<button type="button" class="btn btn--perigo btn--pequeno" disabled title="Você não pode excluir a sua própria conta">Excluir</button>`
            : `<button type="button" class="btn btn--perigo btn--pequeno" data-acao="excluir" data-id="${id}">Excluir</button>`;

        return `
            <tr>
                <th scope="row">${ui.escapeHtml(nome)}${mesmoUsuario ? " <small>(você)</small>" : ""}</th>
                <td>${ui.escapeHtml(usuario.email || "—")}</td>
                <td><span class="etiqueta etiqueta--azul">${ui.escapeHtml(papel)}</span></td>
                <td><span class="etiqueta ${usuario.status === "inativo" ? "etiqueta--cinza" : "etiqueta--verde"}">${ui.escapeHtml(status)}</span></td>
                <td>${ui.escapeHtml(ui.formatarData(usuario.criado_em))}</td>
                <td>${ui.escapeHtml(usuario.ultimo_acesso ? ui.formatarDataHora(usuario.ultimo_acesso) : "—")}</td>
                <td class="acoes">
                    <button type="button" class="btn btn--contorno btn--pequeno" data-acao="editar" data-id="${id}">Editar</button>
                    ${botaoSituacao}
                    ${botaoExcluir}
                </td>
            </tr>`;
    }

    function desenhar(itens) {
        if (!itens.length) {
            mensagemNaTabela("Nenhum acesso cadastrado.");
            return;
        }

        elementos.corpo.innerHTML = itens.map(linhaDoUsuario).join("");
    }

    /* --------------------------------------------------------------- Carga */

    async function carregar(pagina = estado.pagina) {
        estado.pagina = pagina;
        mensagemNaTabela("Carregando os acessos…");

        try {
            const resposta = await api.listarUsuarios({ pagina, porPagina: POR_PAGINA });
            const itens = resposta?.itens ?? [];

            estado.usuarios = itens;
            paginador.render({ pagina, porPagina: POR_PAGINA, total: resposta?.total ?? itens.length });

            const total = resposta?.total ?? itens.length;
            elementos.contagem.textContent = total === 1
                ? "1 acesso encontrado"
                : `${total} acessos encontrados`;

            desenhar(itens);
        } catch (falha) {
            console.error("[administradores] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            paginador.render({ pagina: 1, porPagina: POR_PAGINA, total: 0 });

            if (api.ehPermissaoNegada(falha)) {
                mensagemNaTabela("Você não tem permissão para gerenciar os acessos do painel.");
                return;
            }

            mensagemNaTabela(api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o serviço de usuários. Verifique a conexão e recarregue a página."
                : "Não foi possível carregar os acessos. Tente novamente em instantes.");
        }
    }

    /* ------------------------------------------------------------ Formulário */

    function abrirFormulario(usuario) {
        limparFormulario();

        if (usuario) {
            estado.editandoId = usuario.id;
            elementos.tituloFormulario.textContent = "Editar acesso";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoNome.value = usuario.nome ?? "";
            elementos.campoEmail.value = usuario.email ?? "";
            elementos.campoPapel.value = ROTULOS_PAPEL[usuario.papel] ? usuario.papel : "leitor";
            elementos.campoStatus.value = ROTULOS_STATUS[usuario.status] ? usuario.status : "ativo";
            elementos.campoSenha.placeholder = "Deixe em branco para manter a senha atual";
            elementos.ajudaSenha.textContent = "Preencha apenas para definir uma nova senha (mínimo de 8 caracteres).";
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Novo acesso";
            elementos.botaoSalvar.textContent = "Criar acesso";
            elementos.campoSenha.placeholder = "Senha provisória";
            elementos.ajudaSenha.textContent = `Mínimo de ${TAMANHO_MINIMO_SENHA} caracteres. Repasse ao usuário com segurança.`;
        }

        elementos.secaoFormulario.hidden = false;
        ui.rolarPara(elementos.secaoFormulario);
        elementos.campoNome.focus();
    }

    function fecharFormulario() {
        limparFormulario();
        elementos.secaoFormulario.hidden = true;
    }

    async function salvar(evento) {
        evento.preventDefault();
        ui.limparFeedback(elementos.feedbackFormulario);

        if (!validarFormulario()) return;

        const editando = estado.editandoId !== null;
        // Senha NOVA do usuário criado (não é a senha do administrador).
        const senhaNova = elementos.campoSenha.value;

        const dados = {
            nome: elementos.campoNome.value.trim(),
            email: elementos.campoEmail.value.trim().toLowerCase(),
            papel: elementos.campoPapel.value,
            status: elementos.campoStatus.value
        };

        // Senha vazia na edição = manter a senha atual.
        if (senhaNova) dados.senha = senhaNova;

        ui.definirCarregando(elementos.botaoSalvar, true, "Salvando...");

        try {
            // Igual às demais telas: o administrador redigita a própria senha.
            const confirmacao = await confirmarSenha.pedir({
                descricao: editando
                    ? `Atualizar o acesso de ${dados.email}`
                    : `Criar um novo acesso para ${dados.email}`,
                rotuloConfirmar: editando ? "Salvar alterações" : "Criar acesso",
                aoConfirmar: async (senhaAdmin) => {
                    if (editando) {
                        await api.atualizarUsuario(estado.editandoId, dados, senhaAdmin);
                    } else {
                        await api.criarUsuario({ ...dados, senha: senhaNova }, senhaAdmin);
                    }
                }
            });

            if (!confirmacao) {
                ui.definirCarregando(elementos.botaoSalvar, false);
                return;
            }

            fecharFormulario();
            ui.mostrarFeedback(elementos.feedback, "sucesso",
                editando ? "Acesso atualizado com sucesso." : "Acesso criado com sucesso.");
            await carregar(editando ? estado.pagina : 1);
        } catch (falha) {
            console.error("[administradores] Falha ao salvar:", falha);
            ui.mostrarFeedback(elementos.feedbackFormulario, "erro",
                falha?.message || "Não foi possível salvar o acesso. Tente novamente.");
        } finally {
            ui.definirCarregando(elementos.botaoSalvar, false);
        }
    }

    /* --------------------------------------------------------------- Ações */

    async function alterarSituacao(usuario, ativar) {
        const dados = {
            nome: usuario.nome || usuario.email,
            email: usuario.email,
            papel: usuario.papel,
            status: ativar ? "ativo" : "inativo"
        };

        const descricao = ativar
            ? `Reativar o acesso de ${usuario.email}`
            : `Desativar o acesso de ${usuario.email}`;

        try {
            const confirmado = await confirmarSenha.pedir({
                descricao: ativar
                    ? `${descricao}. A pessoa volta a conseguir entrar no painel.`
                    : `${descricao}. A pessoa deixa de conseguir entrar no painel, mas o cadastro continua no histórico.`,
                rotuloConfirmar: ativar ? "Reativar acesso" : "Desativar acesso",
                aoConfirmar: async (senhaAdmin) => {
                    await api.atualizarUsuario(usuario.id, dados, senhaAdmin);
                }
            });

            if (!confirmado) return;

            ui.mostrarFeedback(elementos.feedback, "sucesso",
                ativar ? "Acesso reativado com sucesso." : "Acesso desativado.");
            await carregar();
        } catch (falha) {
            console.error("[administradores] Falha ao alterar a situação:", falha);
            ui.mostrarFeedback(elementos.erro, "erro",
                falha?.message || "Não foi possível alterar a situação do acesso.");
        }
    }

    async function excluir(usuario) {
        try {
            const confirmado = await confirmarSenha.pedir({
                descricao: `O acesso de ${usuario.email} será removido do painel. Esta ação não pode ser desfeita.`,
                rotuloConfirmar: "Excluir acesso",
                aoConfirmar: async (senhaAdmin) => {
                    await api.excluirUsuario(usuario.id, senhaAdmin);
                }
            });

            if (!confirmado) return;

            ui.mostrarFeedback(elementos.feedback, "sucesso", "Acesso excluído.");
            await carregar();
        } catch (falha) {
            console.error("[administradores] Falha ao excluir:", falha);
            ui.mostrarFeedback(elementos.erro, "erro",
                falha?.message || "Não foi possível excluir o acesso.");
        }
    }

    function aoClicarNaTabela(evento) {
        const botao = evento.target.closest("button[data-acao]");
        if (!botao || botao.disabled) return;

        const usuario = estado.usuarios.find((item) => item.id === botao.dataset.id);
        if (!usuario) return;

        const acao = botao.dataset.acao;

        if (acao === "editar") {
            abrirFormulario(usuario);
            return;
        }

        if (acao === "desativar") {
            alterarSituacao(usuario, false);
            return;
        }

        if (acao === "reativar") {
            alterarSituacao(usuario, true);
            return;
        }

        if (acao === "excluir") {
            excluir(usuario);
        }
    }

    async function iniciar() {
        elementos.botaoNovo.addEventListener("click", () => abrirFormulario(null));
        elementos.botaoCancelar.addEventListener("click", fecharFormulario);
        elementos.formulario.addEventListener("submit", salvar);
        elementos.corpo.addEventListener("click", aoClicarNaTabela);

        let session = null;
        try {
            ({ session } = await authService.getSession());
        } catch (falha) {
            console.error("[administradores] Falha ao ler a sessão:", falha);
        }
        estado.usuarioAtualId = session?.user?.id ?? null;

        await carregar(1);
    }

    ui.quandoPronto(iniciar);
})();
