/*
 * Página de cursos do painel (admin/cursos.html) — listar, criar, editar,
 * arquivar, reativar e excluir, além de enviar, trocar e remover a imagem
 * principal do curso.
 *
 * Toda alteração passa pelo diálogo de confirmação de senha
 * (confirmarSenha.js). O slug é gerado pelo servidor e nunca é editado
 * aqui: ele é exibido apenas para cópia.
 *
 * A imagem tem um caminho próprio: a Edge Function admin-midia confere o
 * arquivo (tamanho e formato real), grava no bucket, atualiza o registro do
 * curso e só então apaga a imagem anterior. O navegador nunca vê a chave de
 * serviço.
 *
 * Depende de: api, ui, confirmarSenha, authService.
 */
(function paginaCursos() {
    "use strict";

    const COLUNAS = 6;
    const TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/webp"];
    const TAMANHO_MAXIMO = 5 * 1024 * 1024; // 5 MB

    /* Campos de cor do tema: cada um tem o seletor de cor e o código em texto. */
    const CORES = [
        { chave: "cor_destaque", seletor: "campo-curso-cor-destaque" },
        { chave: "cor_periodo", seletor: "campo-curso-cor-periodo" },
        { chave: "cor_vagas", seletor: "campo-curso-cor-vagas" },
        { chave: "cor_vagas_destaque", seletor: "campo-curso-cor-vagas-destaque" }
    ];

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
        campoDescricaoCurta: document.getElementById("campo-curso-descricao-curta"),
        campoPublico: document.getElementById("campo-curso-publico"),
        campoFaixa: document.getElementById("campo-curso-faixa"),
        campoObjetivos: document.getElementById("campo-curso-objetivos"),
        campoDiferencial: document.getElementById("campo-curso-diferencial"),
        campoLevar: document.getElementById("campo-curso-levar"),
        campoOrientacoes: document.getElementById("campo-curso-orientacoes"),
        campoImagem: document.getElementById("campo-curso-imagem"),
        campoImagemAlt: document.getElementById("campo-curso-imagem-alt"),
        previa: document.getElementById("previa-curso-imagem"),
        previaImg: document.getElementById("previa-curso-imagem-img"),
        previaLegenda: document.getElementById("previa-curso-imagem-legenda"),
        botaoRemoverImagem: document.getElementById("remover-imagem-curso"),
        erroImagem: document.getElementById("erro-imagem-curso"),
        radioAgendamentoSim: document.getElementById("campo-curso-agendamento-sim"),
        radioAgendamentoNao: document.getElementById("campo-curso-agendamento-nao"),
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
        editandoId: null,
        /* Estado da imagem: arquivo novo escolhido, ou pedido de remoção.
           "arquivo" e "remover" são mutuamente exclusivos. */
        arquivo: null,
        base64: null,
        remover: false,
        imagemAtual: ""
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

        /* Categoria: obrigatória para criar. Na edição, um curso sem categoria
           (o caso da Flauta) pode receber a categoria agora. */
        if (!estado.editandoId && !elementos.campoCategoria.value) {
            ui.mostrarErroNoCampo(elementos.campoCategoria, "Selecione uma categoria.");
            valido = false;
        }

        /* Cores: código hexadecimal de 6 dígitos, ou vazio (cor padrão do site). */
        CORES.forEach((cor) => {
            const texto = document.getElementById(cor.seletor + "-texto");
            const valor = texto.value.trim();
            if (valor && !/^#[0-9a-fA-F]{6}$/.test(valor)) {
                ui.mostrarErroNoCampo(texto, "Use o formato #rrggbb (ex.: #0d4d70) ou deixe em branco.");
                valido = false;
            } else {
                ui.limparErroNoCampo(texto);
            }
        });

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
        elementos.campoDescricaoCurta.value = "";
        elementos.campoPublico.value = "";
        elementos.campoFaixa.value = "";
        elementos.campoObjetivos.value = "";
        elementos.campoDiferencial.value = "";
        elementos.campoLevar.value = "";
        elementos.campoOrientacoes.value = "";
        elementos.campoImagemAlt.value = "";
        elementos.campoAtivo.checked = true;
        elementos.radioAgendamentoNao.checked = true;
        ui.limparErroNoCampo(elementos.campoNome);
        ui.limparErroNoCampo(elementos.campoCategoria);
        ui.limparErroNoCampo(elementos.campoImagemAlt);
        ui.limparFeedback(elementos.feedbackFormulario);
        CORES.forEach((cor) => {
            ui.limparErroNoCampo(document.getElementById(cor.seletor + "-texto"));
            document.getElementById(cor.seletor + "-texto").value = "";
        });
        estado.editandoId = null;
        estado.arquivo = null;
        estado.base64 = null;
        estado.remover = false;
        estado.imagemAtual = "";
        esconderPrevia();
    }

    /* ---------------------------------------------------------------- Tabela */

    function mensagemNaTabela(mensagem) {
        elementos.corpo.innerHTML = `
            <tr>
                <td colspan="${COLUNAS}" class="estado-vazio">${ui.escapeHtml(mensagem)}</td>
            </tr>`;
    }

    function miniaturaDoCurso(curso) {
        if (!curso.imagem_url) {
            return '<span class="miniatura-vazia" aria-hidden="true">sem imagem</span>';
        }
        /* A miniatura é decorativa: o nome do curso está logo ao lado. */
        return '<img class="miniatura-curso" src="' + ui.escapeHtml(curso.imagem_url) +
            '" alt="" loading="lazy" decoding="async" width="72" height="48">';
    }

    function linhaDoCurso(curso) {
        const id = ui.escapeHtml(curso.id);
        const nome = ui.escapeHtml(curso.nome);
        const categoria = ui.escapeHtml(curso.categorias?.nome || "Sem categoria");
        const slug = ui.escapeHtml(curso.slug || "—");
        const situacao = curso.ativo
            ? '<span class="etiqueta etiqueta--verde">Ativo</span>'
            : '<span class="etiqueta etiqueta--cinza">Arquivado</span>';

        const agendamento = curso.exige_agendamento
            ? ' <span class="etiqueta etiqueta--laranja">Agendamento</span>'
            : "";

        const turmas = curso.total_horarios === 0
            ? '<span class="contagem-vazia">sem turmas</span>'
            : curso.total_horarios === 1
                ? "1 turma"
                : curso.total_horarios + " turmas";

        const botaoArquivar = curso.ativo
            ? `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="arquivar" data-id="${id}">Arquivar</button>`
            : `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="reativar" data-id="${id}">Reativar</button>`;

        const botaoExcluir = ui.podeExcluir()
            ? `<button type="button" class="btn btn--perigo btn--pequeno" data-acao="excluir" data-id="${id}">Excluir</button>`
            : "";

        return `
            <tr>
                <th scope="row">
                    <span class="celula-curso-nome">${nome}</span>${agendamento}
                    <span class="identificador">${slug}</span>
                    <button type="button" class="btn btn--contorno btn--pequeno" data-acao="copiar" data-slug="${slug}"
                        aria-label="Copiar o identificador do curso ${nome}">Copiar</button>
                </th>
                <td>${categoria}</td>
                <td>${miniaturaDoCurso(curso)}</td>
                <td>${turmas}</td>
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

    /* ------------------------------------------------------------ Imagem */

    function esconderPrevia() {
        elementos.previa.hidden = true;
        elementos.previaImg.removeAttribute("src");
        elementos.previaLegenda.textContent = "";
    }

    function mostrarPrevia(url, legenda) {
        elementos.previaImg.src = url;
        elementos.previaImg.alt = "";
        elementos.previaLegenda.textContent = legenda;
        elementos.previa.hidden = false;
    }

    /* Lê o arquivo escolhido e devolve o conteúdo em Base64 (sem o prefixo
       "data:..."). É o Base64 que viaja para a Edge Function. */
    function lerComoBase64(arquivo) {
        return new Promise((resolve, reject) => {
            const leitor = new FileReader();
            leitor.onerror = () => reject(new Error("Não foi possível ler o arquivo escolhido."));
            leitor.onload = () => {
                const resultado = String(leitor.result || "");
                const separador = resultado.indexOf(",");
                resolve(separador >= 0 ? resultado.slice(separador + 1) : resultado);
            };
            leitor.readAsDataURL(arquivo);
        });
    }

    async function aoEscolherArquivo() {
        const arquivo = elementos.campoImagem.files && elementos.campoImagem.files[0];
        elementos.erroImagem.textContent = "";
        ui.limparErroNoCampo(elementos.campoImagemAlt);

        if (!arquivo) {
            estado.arquivo = null;
            estado.base64 = null;
            if (estado.imagemAtual) {
                mostrarPrevia(estado.imagemAtual, "Imagem atual do curso.");
            } else {
                esconderPrevia();
            }
            return;
        }

        /* A validação do navegador é para dar retorno rápido. A conferência
           que vale é a do servidor, que olha o cabeçalho do arquivo. */
        if (!TIPOS_ACEITOS.includes(arquivo.type)) {
            elementos.erroImagem.textContent = "Formato não aceito. Use JPG, PNG ou WEBP.";
            elementos.campoImagem.value = "";
            estado.arquivo = null;
            estado.base64 = null;
            return;
        }

        if (arquivo.size > TAMANHO_MAXIMO) {
            elementos.erroImagem.textContent = "A imagem passa de 5 MB. Escolha um arquivo menor.";
            elementos.campoImagem.value = "";
            estado.arquivo = null;
            estado.base64 = null;
            return;
        }

        try {
            estado.base64 = await lerComoBase64(arquivo);
            estado.arquivo = arquivo;
            estado.remover = false;
            mostrarPrevia(URL.createObjectURL(arquivo), "Imagem escolhida — será enviada ao salvar.");
        } catch (falha) {
            elementos.erroImagem.textContent = falha?.message || "Não foi possível ler o arquivo.";
            estado.arquivo = null;
            estado.base64 = null;
        }
    }

    function aoRemoverImagem() {
        estado.arquivo = null;
        estado.base64 = null;
        estado.remover = true;
        elementos.campoImagem.value = "";
        elementos.erroImagem.textContent = "";
        mostrarPrevia("", "A imagem atual será removida ao salvar.");
    }

    /* --------------------------------------------------------- Formulário */

    function aplicarCores(curso) {
        CORES.forEach((cor) => {
            const seletorCor = document.getElementById(cor.seletor);
            const campoTexto = document.getElementById(cor.seletor + "-texto");
            const valor = (curso && curso[cor.chave]) || "";
            campoTexto.value = valor;
            if (/^#[0-9a-fA-F]{6}$/.test(valor)) {
                seletorCor.value = valor;
            }
        });
    }

    function abrirFormulario(curso) {
        limparFormulario();

        if (curso) {
            estado.editandoId = curso.id;
            estado.imagemAtual = curso.imagem_url || "";
            elementos.tituloFormulario.textContent = "Editar curso";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoNome.value = curso.nome ?? "";
            elementos.campoCategoria.value = curso.categoria_id ?? "";
            elementos.campoDescricao.value = curso.descricao ?? "";
            elementos.campoDescricaoCurta.value = curso.descricao_curta ?? "";
            elementos.campoPublico.value = curso.publico_alvo ?? "";
            elementos.campoFaixa.value = curso.faixa_etaria ?? "";
            elementos.campoObjetivos.value = curso.objetivos ?? "";
            elementos.campoDiferencial.value = curso.diferencial ?? "";
            elementos.campoLevar.value = curso.o_que_levar ?? "";
            elementos.campoOrientacoes.value = curso.orientacoes ?? "";
            elementos.campoImagemAlt.value = curso.imagem_alt ?? "";
            elementos.campoAtivo.checked = curso.ativo !== false;
            if (curso.exige_agendamento) {
                elementos.radioAgendamentoSim.checked = true;
            } else {
                elementos.radioAgendamentoNao.checked = true;
            }
            aplicarCores(curso);
            if (estado.imagemAtual) {
                mostrarPrevia(estado.imagemAtual, "Imagem atual do curso.");
            }
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Novo curso";
            elementos.botaoSalvar.textContent = "Cadastrar curso";
            elementos.campoAtivo.checked = true;
            elementos.radioAgendamentoNao.checked = true;
        }

        elementos.secaoFormulario.hidden = false;
        ui.rolarPara(elementos.secaoFormulario);
        elementos.campoNome.focus();
    }

    function fecharFormulario() {
        limparFormulario();
        elementos.secaoFormulario.hidden = true;
    }

    /* Monta o pacote de dados enviado ao banco. */
    function dadosDoCurso() {
        const cores = {};
        CORES.forEach((cor) => {
            const texto = document.getElementById(cor.seletor + "-texto");
            cores[cor.chave] = texto.value.trim();
        });

        return {
            nome: elementos.campoNome.value.trim(),
            descricao: elementos.campoDescricao.value.trim(),
            descricao_curta: elementos.campoDescricaoCurta.value.trim(),
            publico_alvo: elementos.campoPublico.value.trim(),
            faixa_etaria: elementos.campoFaixa.value.trim(),
            objetivos: elementos.campoObjetivos.value.trim(),
            diferencial: elementos.campoDiferencial.value.trim(),
            o_que_levar: elementos.campoLevar.value.trim(),
            orientacoes: elementos.campoOrientacoes.value.trim(),
            imagem_alt: elementos.campoImagemAlt.value.trim(),
            exige_agendamento: elementos.radioAgendamentoSim.checked,
            ativo: elementos.campoAtivo.checked,
            cor_destaque: cores.cor_destaque,
            cor_periodo: cores.cor_periodo,
            cor_vagas: cores.cor_vagas,
            cor_vagas_destaque: cores.cor_vagas_destaque
        };
    }

    async function salvar(evento) {
        evento.preventDefault();
        ui.limparFeedback(elementos.feedbackFormulario);

        if (!validarFormulario()) return;

        const editando = estado.editandoId !== null;
        const nome = elementos.campoNome.value.trim();
        const dados = dadosDoCurso();

        /* A categoria só entra no pedido quando foi escolhida: assim um curso
           sem categoria continua sem categoria, e um curso que já tem pode
           receber a sua. */
        const categoriaId = elementos.campoCategoria.value;
        if (categoriaId) {
            dados.categoria_id = Number(categoriaId);
        }

        const acao = editando ? "atualizar_curso" : "criar_curso";
        const descricaoOperacao = editando
            ? `Atualizar o curso ${nome}`
            : `Criar o curso ${nome}`;

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricaoOperacao,
            rotuloConfirmar: editando ? "Salvar alterações" : "Criar curso",
            aoConfirmar: async (senha) => {
                const pacote = editando ? { id: estado.editandoId, ...dados } : dados;
                const resultado = await api.executar(acao, pacote, senha);
                const idCurso = resultado?.id ?? estado.editandoId;

                /* A imagem vem depois do registro: o curso precisa existir
                   para receber o arquivo. A Edge Function grava o arquivo,
                   atualiza o registro e apaga a imagem antiga. */
                if (estado.arquivo && idCurso) {
                    await api.enviarImagem(idCurso, {
                        nome: estado.arquivo.name,
                        tipo: estado.arquivo.type,
                        base64: estado.base64
                    }, senha);
                } else if (estado.remover && idCurso) {
                    await api.removerImagem(idCurso, senha);
                }
            }
        });

        if (!confirmacao) return;

        fecharFormulario();
        ui.mostrarFeedback(elementos.feedback, "sucesso",
            editando ? "Curso atualizado com sucesso." : "Curso cadastrado com sucesso.");
        await carregar();
    }

    /* --------------------------------------------------------------- Ações */

    async function executarAcao(acaoTela, curso) {
        /* O botão da tabela manda "arquivar"/"reativar"/"excluir"; o banco
           espera "curso" no nome da ação (arquivar_curso,
           reativar_curso, excluir_curso). Sem esta tradução o
           servidor responde "Operação desconhecida.". */
        const acao = `${acaoTela}_curso`;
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

    /* Sincroniza o seletor de cor com o código hexadecimal escrito ao lado
       (e vice-versa). Texto vazio = usar a cor padrão do site. */
    function aoMudarCor(cor) {
        const seletorCor = document.getElementById(cor.seletor);
        const campoTexto = document.getElementById(cor.seletor + "-texto");

        seletorCor.addEventListener("input", () => {
            campoTexto.value = seletorCor.value;
            ui.limparErroNoCampo(campoTexto);
        });

        campoTexto.addEventListener("input", () => {
            const valor = campoTexto.value.trim();
            if (/^#[0-9a-fA-F]{6}$/.test(valor)) {
                seletorCor.value = valor;
                ui.limparErroNoCampo(campoTexto);
            }
        });
    }

    function iniciar() {
        elementos.botaoNovo.addEventListener("click", () => abrirFormulario(null));
        elementos.botaoCancelar.addEventListener("click", fecharFormulario);
        elementos.formulario.addEventListener("submit", salvar);
        elementos.corpo.addEventListener("click", aoClicarNaTabela);

        elementos.filtroBusca.addEventListener("input", desenhar);
        elementos.filtroCategoria.addEventListener("change", desenhar);
        elementos.filtroSituacao.addEventListener("change", desenhar);

        elementos.campoImagem.addEventListener("change", aoEscolherArquivo);
        elementos.botaoRemoverImagem.addEventListener("click", aoRemoverImagem);
        CORES.forEach(aoMudarCor);

        // Leitor não pode alterar nada: some com o botão de novo curso.
        elementos.botaoNovo.hidden = !ui.podeEditar();

        carregar();
    }

    ui.quandoPronto(iniciar);
})();
