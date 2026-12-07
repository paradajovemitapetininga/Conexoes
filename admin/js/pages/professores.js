/*
 * Página de professores do painel (admin/professores.html) — listar, criar,
 * editar, arquivar, reativar e excluir.
 *
 * Toda alteração passa pelo diálogo de confirmação de senha.
 *
 * Depende de: api, ui, confirmarSenha.
 */
(function paginaProfessores() {
    "use strict";

    const COLUNAS = 3;

    const elementos = {
        corpo: document.getElementById("lista-professores"),
        contagem: document.getElementById("contagem-professores"),
        feedback: document.getElementById("feedback-professores"),
        erro: document.getElementById("erro-professores"),
        botaoNovo: document.getElementById("novo-professor"),
        secaoFormulario: document.getElementById("formulario-professor"),
        tituloFormulario: document.getElementById("titulo-formulario-professor"),
        formulario: document.getElementById("form-professor"),
        feedbackFormulario: document.getElementById("erro-form-professor"),
        campoNome: document.getElementById("campo-professor-nome"),
        campoAtivo: document.getElementById("campo-professor-ativo"),
        botaoSalvar: document.getElementById("salvar-professor"),
        botaoCancelar: document.getElementById("cancelar-professor"),
        filtroBusca: document.getElementById("filtro-professor-busca")
    };

    const estado = {
        professores: [],
        editandoId: null
    };

    /* ------------------------------------------------------------- Validação */

    function validarFormulario() {
        let valido = true;
        ui.limparErroNoCampo(elementos.campoNome);

        const nome = elementos.campoNome.value.trim();
        if (!nome) {
            ui.mostrarErroNoCampo(elementos.campoNome, "Informe o nome do professor.");
            valido = false;
        } else if (nome.length > 120) {
            ui.mostrarErroNoCampo(elementos.campoNome, "O nome deve ter no máximo 120 caracteres.");
            valido = false;
        }

        if (!valido) elementos.campoNome.focus();
        return valido;
    }

    function limparFormulario() {
        elementos.formulario.reset();
        elementos.campoNome.value = "";
        elementos.campoAtivo.checked = true;
        ui.limparErroNoCampo(elementos.campoNome);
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

    function linhaDoProfessor(professor) {
        const id = ui.escapeHtml(professor.id);
        const nome = ui.escapeHtml(professor.nome);
        const situacao = professor.ativo
            ? '<span class="etiqueta etiqueta--verde">Ativo</span>'
            : '<span class="etiqueta etiqueta--cinza">Arquivado</span>';

        const botaoArquivar = professor.ativo
            ? `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="arquivar" data-id="${id}">Arquivar</button>`
            : `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="reativar" data-id="${id}">Reativar</button>`;

        const botaoExcluir = ui.podeExcluir()
            ? `<button type="button" class="btn btn--perigo btn--pequeno" data-acao="excluir" data-id="${id}">Excluir</button>`
            : "";

        return `
            <tr>
                <th scope="row">${nome}</th>
                <td>${situacao}</td>
                <td class="acoes">
                    ${ui.podeEditar() ? `<button type="button" class="btn btn--contorno btn--pequeno" data-acao="editar" data-id="${id}">Editar</button>` : ""}
                    ${ui.podeEditar() ? botaoArquivar : ""}
                    ${botaoExcluir}
                </td>
            </tr>`;
    }

    function professoresFiltrados() {
        const termo = (elementos.filtroBusca.value || "").trim().toLowerCase();

        return estado.professores.filter((professor) => {
            if (termo && !String(professor.nome || "").toLowerCase().includes(termo)) return false;
            return true;
        });
    }

    function desenhar() {
        const filtrados = professoresFiltrados();

        elementos.contagem.textContent = filtrados.length === 1
            ? "1 registro encontrado"
            : `${filtrados.length} registros encontrados`;

        if (!filtrados.length) {
            mensagemNaTabela(estado.professores.length
                ? "Nenhum professor corresponde à busca."
                : "Nenhum professor cadastrado ainda.");
            return;
        }

        elementos.corpo.innerHTML = filtrados.map(linhaDoProfessor).join("");
    }

    /* --------------------------------------------------------------- Carga */

    async function carregar() {
        mensagemNaTabela("Carregando professores…");

        try {
            estado.professores = await api.listarProfessores();
            desenhar();
        } catch (falha) {
            console.error("[professores] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            mensagemNaTabela(api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o Supabase. Verifique a conexão e recarregue a página."
                : "Não foi possível carregar os professores. Tente novamente em instantes.");
        }
    }

    /* ------------------------------------------------------------ Formulário */

    function abrirFormulario(professor) {
        limparFormulario();

        if (professor) {
            estado.editandoId = professor.id;
            elementos.tituloFormulario.textContent = "Editar professor";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoNome.value = professor.nome ?? "";
            elementos.campoAtivo.checked = professor.ativo !== false;
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Novo professor";
            elementos.botaoSalvar.textContent = "Cadastrar professor";
            elementos.campoAtivo.checked = true;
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
        const nome = elementos.campoNome.value.trim();
        const ativo = elementos.campoAtivo.checked;

        const dados = editando
            ? { id: estado.editandoId, nome, ativo }
            : { nome, ativo };

        const acao = editando ? "atualizar_professor" : "criar_professor";

        const confirmacao = await confirmarSenha.pedir({
            descricao: editando ? `Atualizar o professor ${nome}` : `Cadastrar o professor ${nome}`,
            rotuloConfirmar: editando ? "Salvar alterações" : "Cadastrar professor",
            aoConfirmar: async (senha) => {
                await api.executar(acao, dados, senha);
            }
        });

        if (!confirmacao) return;

        fecharFormulario();
        ui.mostrarFeedback(elementos.feedback, "sucesso",
            editando ? "Professor atualizado com sucesso." : "Professor cadastrado com sucesso.");
        await carregar();
    }

    /* --------------------------------------------------------------- Ações */

    async function executarAcao(acaoTela, professor) {
        /* O botão da tabela manda "arquivar"/"reativar"/"excluir"; o banco
           espera "professor" no nome da ação (arquivar_professor,
           reativar_professor, excluir_professor). Sem esta tradução o
           servidor responde "Operação desconhecida.". */
        const acao = `${acaoTela}_professor`;
        const descricoes = {
            arquivar_professor: `Arquivar o professor ${professor.nome}`,
            reativar_professor: `Reativar o professor ${professor.nome}`,
            excluir_professor: `Excluir o professor ${professor.nome}`
        };

        const rotulos = {
            arquivar_professor: "Arquivar professor",
            reativar_professor: "Reativar professor",
            excluir_professor: "Excluir professor"
        };

        const sucessos = {
            arquivar_professor: "Professor arquivado.",
            reativar_professor: "Professor reativado com sucesso.",
            excluir_professor: "Professor excluído."
        };

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricoes[acao],
            rotuloConfirmar: rotulos[acao],
            aoConfirmar: async (senha) => {
                await api.executar(acao, { id: professor.id }, senha);
            }
        });

        if (!confirmacao) return;

        ui.mostrarFeedback(elementos.feedback, "sucesso", sucessos[acao]);
        await carregar();
    }

    function aoClicarNaTabela(evento) {
        const botao = evento.target.closest("button[data-acao]");
        if (!botao || botao.disabled) return;

        const acao = botao.dataset.acao;
        const professor = estado.professores.find((item) => String(item.id) === botao.dataset.id);
        if (!professor) return;

        if (acao === "editar") {
            abrirFormulario(professor);
            return;
        }

        if (acao === "arquivar" || acao === "reativar" || acao === "excluir") {
            executarAcao(acao, professor);
        }
    }

    function iniciar() {
        elementos.botaoNovo.addEventListener("click", () => abrirFormulario(null));
        elementos.botaoCancelar.addEventListener("click", fecharFormulario);
        elementos.formulario.addEventListener("submit", salvar);
        elementos.corpo.addEventListener("click", aoClicarNaTabela);
        elementos.filtroBusca.addEventListener("input", desenhar);

        elementos.botaoNovo.hidden = !ui.podeEditar();

        carregar();
    }

    ui.quandoPronto(iniciar);
})();
