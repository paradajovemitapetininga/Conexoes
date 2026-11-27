/*
 * Página de cursos do painel (admin/cursos.html) — listar, criar, editar,
 * arquivar, reativar e excluir.
 *
 * Toda alteração passa pelo diálogo de confirmação de senha
 * (confirmarSenha.js). O slug é gerado pelo servidor e nunca é editado
 * aqui: ele é exibido apenas para cópia.
 *
 * Depende de: api, ui, confirmarSenha, authService.
 */
(function paginaCursos() {
    "use strict";

    const COLUNAS = 5;

    const elementos = {
        corpo: document.getElementById("lista-cursos"),
        contagem: document.getElementById("contagem-cursos"),
        feedback: document.getElementById("feedback-cursos"),
        erro: document.getElementById("erro-cursos"),
        botaoNovo: document.getElementById("novo-curso"),
        secaoFormulario: document.getElementById("formulario-curso"),
        tituloFormulario: document.getElementById("titulo-formulario-curso"),
        formulario: document.getElementById("form-curso"),
        feedbackFormulario: document.getElementById("erro-form-curso"),
        campoNome: document.getElementById("campo-curso-nome"),
        campoCategoria: document.getElementById("campo-curso-categoria"),
        campoDescricao: document.getElementById("campo-curso-descricao"),
        campoAtivo: document.getElementById("campo-curso-ativo"),
        botaoSalvar: document.getElementById("salvar-curso"),
        botaoCancelar: document.getElementById("cancelar-curso"),
        filtroBusca: document.getElementById("filtro-busca"),
        filtroCategoria: document.getElementById("filtro-categoria"),
        filtroSituacao: document.getElementById("filtro-situacao")
    };

    const estado = {
        cursos: [],
        categorias: [],
        editandoId: null
    };

    /* ------------------------------------------------------------- Validação */

    function validarFormulario() {
        let valido = true;

        ui.limparErroNoCampo(elementos.campoNome);
        ui.limparErroNoCampo(elementos.campoCategoria);

        const nome = elementos.campoNome.value.trim();
        if (!nome) {
            ui.mostrarErroNoCampo(elementos.campoNome, "Informe o nome do curso.");
            valido = false;
        } else if (nome.length > 120) {
            ui.mostrarErroNoCampo(elementos.campoNome, "O nome deve ter no máximo 120 caracteres.");
            valido = false;
        }

        if (!elementos.campoCategoria.value) {
            ui.mostrarErroNoCampo(elementos.campoCategoria, "Selecione uma categoria.");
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
        elementos.campoCategoria.value = "";
        elementos.campoDescricao.value = "";
        elementos.campoAtivo.checked = true;
        ui.limparErroNoCampo(elementos.campoNome);
        ui.limparErroNoCampo(elementos.campoCategoria);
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

    function linhaDoCurso(curso) {
        const id = ui.escapeHtml(curso.id);
        const nome = ui.escapeHtml(curso.nome);
        const categoria = ui.escapeHtml(curso.categorias?.nome || "Sem categoria");
        const slug = ui.escapeHtml(curso.slug || "—");
        const situacao = curso.ativo
            ? '<span class="etiqueta etiqueta--verde">Ativo</span>'
            : '<span class="etiqueta etiqueta--cinza">Arquivado</span>';

        const botaoArquivar = curso.ativo
            ? `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="arquivar" data-id="${id}">Arquivar</button>`
            : `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="reativar" data-id="${id}">Reativar</button>`;

        const botaoExcluir = ui.podeExcluir()
            ? `<button type="button" class="btn btn--perigo btn--pequeno" data-acao="excluir" data-id="${id}">Excluir</button>`
            : "";

        return `
            <tr>
                <th scope="row">${nome}</th>
                <td>${categoria}</td>
                <td>
                    <span class="identificador">${slug}</span>
                    <button type="button" class="btn btn--contorno btn--pequeno" data-acao="copiar" data-slug="${slug}"
                        aria-label="Copiar o identificador do curso ${nome}">Copiar</button>
                </td>
                <td>${situacao}</td>
                <td class="acoes">
                    ${ui.podeEditar() ? `<button type="button" class="btn btn--contorno btn--pequeno" data-acao="editar" data-id="${id}">Editar</button>` : ""}
                    ${ui.podeEditar() ? botaoArquivar : ""}
                    ${botaoExcluir}
                </td>
            </tr>`;
    }

    function cursosFiltrados() {
        const termo = (elementos.filtroBusca.value || "").trim().toLowerCase();
        const categoria = elementos.filtroCategoria.value;
        const situacao = elementos.filtroSituacao.value;

        return estado.cursos.filter((curso) => {
            if (termo && !String(curso.nome || "").toLowerCase().includes(termo)) return false;
            if (categoria && String(curso.categoria_id ?? "") !== categoria) return false;
            if (situacao === "ativos" && !curso.ativo) return false;
            if (situacao === "arquivados" && curso.ativo) return false;
            return true;
        });
    }

    function desenhar() {
        const filtrados = cursosFiltrados();

        elementos.contagem.textContent = filtrados.length === 1
            ? "1 registro encontrado"
            : `${filtrados.length} registros encontrados`;

        if (!filtrados.length) {
            const mensagem = estado.cursos.length
                ? "Nenhum curso corresponde aos filtros aplicados."
                : "Nenhum curso cadastrado ainda.";
            mensagemNaTabela(mensagem);
            return;
        }

        elementos.corpo.innerHTML = filtrados.map(linhaDoCurso).join("");
    }

    /* -------------------------------------------------------------- Carga */

    function preencherFiltroDeCategorias() {
        const selecionado = elementos.filtroCategoria.value;
        const opcoes = estado.categorias
            .map((categoria) => `<option value="${ui.escapeHtml(categoria.id)}">${ui.escapeHtml(categoria.nome)}</option>`)
            .join("");

        elementos.filtroCategoria.innerHTML = '<option value="">Todas as categorias</option>' + opcoes;
        if (selecionado) elementos.filtroCategoria.value = selecionado;
    }

    function preencherSelectDeCategorias() {
        const opcoes = estado.categorias
            .map((categoria) => `<option value="${ui.escapeHtml(categoria.id)}">${ui.escapeHtml(categoria.nome)}</option>`)
            .join("");

        elementos.campoCategoria.innerHTML = '<option value="">Selecione uma categoria</option>' + opcoes;
    }

    async function carregar() {
        mensagemNaTabela("Carregando cursos…");

        try {
            const [cursos, categorias] = await Promise.all([
                api.listarCursos(),
                api.listarCategorias()
            ]);

            estado.cursos = cursos;
            estado.categorias = categorias;

            preencherFiltroDeCategorias();
            preencherSelectDeCategorias();
            desenhar();
        } catch (falha) {
            console.error("[cursos] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            mensagemNaTabela(api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o Supabase. Verifique a conexão e recarregue a página."
                : "Não foi possível carregar os cursos. Tente novamente em instantes.");
        }
    }

    /* ------------------------------------------------------------ Formulário */

    function abrirFormulario(curso) {
        limparFormulario();

        if (curso) {
            estado.editandoId = curso.id;
            elementos.tituloFormulario.textContent = "Editar curso";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoNome.value = curso.nome ?? "";
            elementos.campoCategoria.value = curso.categoria_id ?? "";
            elementos.campoDescricao.value = curso.descricao ?? "";
            elementos.campoAtivo.checked = curso.ativo !== false;
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Novo curso";
            elementos.botaoSalvar.textContent = "Cadastrar curso";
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
        const descricao = elementos.campoDescricao.value.trim();
        const categoriaId = elementos.campoCategoria.value;
        const ativo = elementos.campoAtivo.checked;

        const dados = editando
            ? { id: estado.editandoId, nome, descricao, categoria_id: Number(categoriaId), ativo }
            : { nome, descricao, categoria_id: Number(categoriaId), ativo };

        const acao = editando ? "atualizar_curso" : "criar_curso";
        const descricaoOperacao = editando
            ? `Atualizar o curso ${nome}`
            : `Criar o curso ${nome}`;

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricaoOperacao,
            rotuloConfirmar: editando ? "Salvar alterações" : "Criar curso",
            aoConfirmar: async (senha) => {
                await api.executar(acao, dados, senha);
            }
        });

        if (!confirmacao) return;

        fecharFormulario();
        ui.mostrarFeedback(elementos.feedback, "sucesso",
            editando ? "Curso atualizado com sucesso." : "Curso cadastrado com sucesso.");
        await carregar();
    }

    /* --------------------------------------------------------------- Ações */

    async function executarAcao(acao, curso) {
        const descricoes = {
            arquivar_curso: `Arquivar o curso ${curso.nome}`,
            reativar_curso: `Reativar o curso ${curso.nome}`,
            excluir_curso: `Excluir o curso ${curso.nome}`
        };

        const rotulos = {
            arquivar_curso: "Arquivar curso",
            reativar_curso: "Reativar curso",
            excluir_curso: "Excluir curso"
        };

        const sucessos = {
            arquivar_curso: "Curso arquivado. Os horários dele também saíram do ar.",
            reativar_curso: "Curso reativado com sucesso.",
            excluir_curso: "Curso excluído."
        };

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricoes[acao],
            rotuloConfirmar: rotulos[acao],
            aoConfirmar: async (senha) => {
                await api.executar(acao, { id: curso.id }, senha);
            }
        });

        if (!confirmacao) return;

        ui.mostrarFeedback(elementos.feedback, "sucesso", sucessos[acao]);
        await carregar();
    }

    async function copiarSlug(botao) {
        const slug = botao.dataset.slug;
        const copiou = await ui.copiarTexto(slug);

        if (copiou) {
            ui.mostrarFeedback(elementos.feedback, "sucesso", `Identificador “${slug}” copiado.`);
        } else {
            ui.mostrarFeedback(elementos.erro, "erro", "Não foi possível copiar. Selecione o identificador e copie manualmente.");
        }
    }

    function aoClicarNaTabela(evento) {
        const botao = evento.target.closest("button[data-acao]");
        if (!botao || botao.disabled) return;

        const acao = botao.dataset.acao;

        if (acao === "copiar") {
            copiarSlug(botao);
            return;
        }

        const curso = estado.cursos.find((item) => String(item.id) === botao.dataset.id);
        if (!curso) return;

        if (acao === "editar") {
            abrirFormulario(curso);
            return;
        }

        if (acao === "arquivar" || acao === "reativar" || acao === "excluir") {
            executarAcao(acao, curso);
        }
    }

    function iniciar() {
        elementos.botaoNovo.addEventListener("click", () => abrirFormulario(null));
        elementos.botaoCancelar.addEventListener("click", fecharFormulario);
        elementos.formulario.addEventListener("submit", salvar);
        elementos.corpo.addEventListener("click", aoClicarNaTabela);

        elementos.filtroBusca.addEventListener("input", desenhar);
        elementos.filtroCategoria.addEventListener("change", desenhar);
        elementos.filtroSituacao.addEventListener("change", desenhar);

        // Leitor não pode alterar nada: some com o botão de novo curso.
        elementos.botaoNovo.hidden = !ui.podeEditar();

        carregar();
    }

    ui.quandoPronto(iniciar);
})();
