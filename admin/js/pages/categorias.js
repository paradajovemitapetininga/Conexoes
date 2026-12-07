/*
 * Página de categorias do painel (admin/categorias.html) — listar, criar,
 * editar, arquivar, reativar e excluir.
 *
 * Toda alteração passa pelo diálogo de confirmação de senha.
 *
 * Depende de: api, ui, confirmarSenha.
 */
(function paginaCategorias() {
    "use strict";

    const COLUNAS = 3;

    const elementos = {
        corpo: document.getElementById("lista-categorias"),
        contagem: document.getElementById("contagem-categorias"),
        feedback: document.getElementById("feedback-categorias"),
        erro: document.getElementById("erro-categorias"),
        botaoNovo: document.getElementById("nova-categoria"),
        secaoFormulario: document.getElementById("formulario-categoria"),
        tituloFormulario: document.getElementById("titulo-formulario-categoria"),
        formulario: document.getElementById("form-categoria"),
        feedbackFormulario: document.getElementById("erro-form-categoria"),
        campoNome: document.getElementById("campo-categoria-nome"),
        campoAtivo: document.getElementById("campo-categoria-ativo"),
        botaoSalvar: document.getElementById("salvar-categoria"),
        botaoCancelar: document.getElementById("cancelar-categoria"),
        filtroBusca: document.getElementById("filtro-categoria-busca")
    };

    const estado = {
        categorias: [],
        editandoId: null
    };

    /* ------------------------------------------------------------- Validação */

    function validarFormulario() {
        let valido = true;
        ui.limparErroNoCampo(elementos.campoNome);

        const nome = elementos.campoNome.value.trim();
        if (!nome) {
            ui.mostrarErroNoCampo(elementos.campoNome, "Informe o nome da categoria.");
            valido = false;
        } else if (nome.length > 80) {
            ui.mostrarErroNoCampo(elementos.campoNome, "O nome deve ter no máximo 80 caracteres.");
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

    function linhaDaCategoria(categoria) {
        const id = ui.escapeHtml(categoria.id);
        const nome = ui.escapeHtml(categoria.nome);
        const situacao = categoria.ativo
            ? '<span class="etiqueta etiqueta--verde">Ativa</span>'
            : '<span class="etiqueta etiqueta--cinza">Arquivada</span>';

        const botaoArquivar = categoria.ativo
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

    function categoriasFiltradas() {
        const termo = (elementos.filtroBusca.value || "").trim().toLowerCase();

        return estado.categorias.filter((categoria) => {
            if (termo && !String(categoria.nome || "").toLowerCase().includes(termo)) return false;
            return true;
        });
    }

    function desenhar() {
        const filtradas = categoriasFiltradas();

        elementos.contagem.textContent = filtradas.length === 1
            ? "1 registro encontrado"
            : `${filtradas.length} registros encontrados`;

        if (!filtradas.length) {
            mensagemNaTabela(estado.categorias.length
                ? "Nenhuma categoria corresponde à busca."
                : "Nenhuma categoria cadastrada ainda.");
            return;
        }

        elementos.corpo.innerHTML = filtradas.map(linhaDaCategoria).join("");
    }

    /* --------------------------------------------------------------- Carga */

    async function carregar() {
        mensagemNaTabela("Carregando categorias…");

        try {
            estado.categorias = await api.listarCategorias();
            desenhar();
        } catch (falha) {
            console.error("[categorias] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            mensagemNaTabela(api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o Supabase. Verifique a conexão e recarregue a página."
                : "Não foi possível carregar as categorias. Tente novamente em instantes.");
        }
    }

    /* ------------------------------------------------------------ Formulário */

    function abrirFormulario(categoria) {
        limparFormulario();

        if (categoria) {
            estado.editandoId = categoria.id;
            elementos.tituloFormulario.textContent = "Editar categoria";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoNome.value = categoria.nome ?? "";
            elementos.campoAtivo.checked = categoria.ativo !== false;
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Nova categoria";
            elementos.botaoSalvar.textContent = "Cadastrar categoria";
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

        const acao = editando ? "atualizar_categoria" : "criar_categoria";

        const confirmacao = await confirmarSenha.pedir({
            descricao: editando ? `Atualizar a categoria ${nome}` : `Criar a categoria ${nome}`,
            rotuloConfirmar: editando ? "Salvar alterações" : "Criar categoria",
            aoConfirmar: async (senha) => {
                await api.executar(acao, dados, senha);
            }
        });

        if (!confirmacao) return;

        fecharFormulario();
        ui.mostrarFeedback(elementos.feedback, "sucesso",
            editando ? "Categoria atualizada com sucesso." : "Categoria cadastrada com sucesso.");
        await carregar();
    }

    /* --------------------------------------------------------------- Ações */

    async function executarAcao(acaoTela, categoria) {
        /* O botão da tabela manda "arquivar"/"reativar"/"excluir"; o banco
           espera "categoria" no nome da ação (arquivar_categoria,
           reativar_categoria, excluir_categoria). Sem esta tradução o
           servidor responde "Operação desconhecida.". */
        const acao = `${acaoTela}_categoria`;
        const descricoes = {
            arquivar_categoria: `Arquivar a categoria ${categoria.nome}`,
            reativar_categoria: `Reativar a categoria ${categoria.nome}`,
            excluir_categoria: `Excluir a categoria ${categoria.nome}`
        };

        const rotulos = {
            arquivar_categoria: "Arquivar categoria",
            reativar_categoria: "Reativar categoria",
            excluir_categoria: "Excluir categoria"
        };

        const sucessos = {
            arquivar_categoria: "Categoria arquivada.",
            reativar_categoria: "Categoria reativada com sucesso.",
            excluir_categoria: "Categoria excluída."
        };

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricoes[acao],
            rotuloConfirmar: rotulos[acao],
            aoConfirmar: async (senha) => {
                await api.executar(acao, { id: categoria.id }, senha);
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
        const categoria = estado.categorias.find((item) => String(item.id) === botao.dataset.id);
        if (!categoria) return;

        if (acao === "editar") {
            abrirFormulario(categoria);
            return;
        }

        if (acao === "arquivar" || acao === "reativar" || acao === "excluir") {
            executarAcao(acao, categoria);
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
