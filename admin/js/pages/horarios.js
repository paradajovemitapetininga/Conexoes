/*
 * Página de horários do painel (admin/horarios.html) — listar por curso,
 * criar, editar, arquivar, reativar e excluir.
 *
 * Toda alteração passa pelo diálogo de confirmação de senha.
 *
 * Depende de: api, ui, confirmarSenha.
 */
(function paginaHorarios() {
    "use strict";

    const COLUNAS = 6;

    const elementos = {
        lista: document.getElementById("lista-horarios"),
        contagem: document.getElementById("contagem-horarios"),
        feedback: document.getElementById("feedback-horarios"),
        erro: document.getElementById("erro-horarios"),
        botaoNovo: document.getElementById("novo-horario"),
        secaoFormulario: document.getElementById("formulario-horario"),
        tituloFormulario: document.getElementById("titulo-formulario-horario"),
        formulario: document.getElementById("form-horario"),
        feedbackFormulario: document.getElementById("erro-form-horario"),
        campoOficina: document.getElementById("campo-horario-oficina"),
        campoProfessor: document.getElementById("campo-horario-professor"),
        campoDia: document.getElementById("campo-horario-dia"),
        campoInicio: document.getElementById("campo-horario-inicio"),
        campoFim: document.getElementById("campo-horario-fim"),
        campoStatus: document.getElementById("campo-horario-status"),
        campoObservacao: document.getElementById("campo-horario-observacao"),
        campoAtivo: document.getElementById("campo-horario-ativo"),
        botaoSalvar: document.getElementById("salvar-horario"),
        botaoCancelar: document.getElementById("cancelar-horario"),
        filtroCurso: document.getElementById("filtro-curso"),
        filtroDia: document.getElementById("filtro-dia")
    };

    const estado = {
        horarios: [],
        cursos: [],
        professores: [],
        editandoId: null
    };

    /* ------------------------------------------------------------- Validação */

    function validarFormulario() {
        let valido = true;

        ui.limparErroNoCampo(elementos.campoOficina);
        ui.limparErroNoCampo(elementos.campoProfessor);
        ui.limparErroNoCampo(elementos.campoDia);
        ui.limparErroNoCampo(elementos.campoInicio);
        ui.limparErroNoCampo(elementos.campoFim);

        if (!elementos.campoOficina.value) {
            ui.mostrarErroNoCampo(elementos.campoOficina, "Selecione o curso do horário.");
            valido = false;
        }

        if (elementos.campoDia.value === "") {
            ui.mostrarErroNoCampo(elementos.campoDia, "Selecione o dia da semana.");
            valido = false;
        }

        if (!elementos.campoInicio.value) {
            ui.mostrarErroNoCampo(elementos.campoInicio, "Informe a hora de início.");
            valido = false;
        }

        if (!elementos.campoFim.value) {
            ui.mostrarErroNoCampo(elementos.campoFim, "Informe a hora de término.");
            valido = false;
        } else if (elementos.campoInicio.value && elementos.campoFim.value <= elementos.campoInicio.value) {
            ui.mostrarErroNoCampo(elementos.campoFim, "A hora de término deve ser depois da hora de início.");
            valido = false;
        }

        if (!valido) {
            elementos.formulario.querySelector("[aria-invalid='true']")?.focus();
        }

        return valido;
    }

    function limparFormulario() {
        elementos.formulario.reset();
        elementos.campoOficina.value = "";
        elementos.campoProfessor.value = "";
        elementos.campoDia.value = "";
        elementos.campoInicio.value = "";
        elementos.campoFim.value = "";
        elementos.campoStatus.value = "";
        elementos.campoObservacao.value = "";
        elementos.campoAtivo.checked = true;

        [
            elementos.campoOficina,
            elementos.campoProfessor,
            elementos.campoDia,
            elementos.campoInicio,
            elementos.campoFim
        ].forEach((campo) => ui.limparErroNoCampo(campo));

        ui.limparFeedback(elementos.feedbackFormulario);
        estado.editandoId = null;
    }

    /* ---------------------------------------------------------------- Lista */

    function linhaDoHorario(horario) {
        const id = ui.escapeHtml(horario.id);
        const dia = ui.escapeHtml(ui.rotuloDia(horario.dia_semana));
        const horarioTexto = ui.escapeHtml(`${ui.formatarHora(horario.hora_inicio)}–${ui.formatarHora(horario.hora_fim)}`);
        const professor = ui.escapeHtml(horario.professores?.nome || "Sem professor");
        const status = ui.escapeHtml(horario.status || "—");
        const observacao = ui.escapeHtml(horario.observacao || "—");
        const situacao = horario.ativo
            ? '<span class="etiqueta etiqueta--verde">Ativo</span>'
            : '<span class="etiqueta etiqueta--cinza">Arquivado</span>';

        const botaoArquivar = horario.ativo
            ? `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="arquivar" data-id="${id}">Arquivar</button>`
            : `<button type="button" class="btn btn--neutro btn--pequeno" data-acao="reativar" data-id="${id}">Reativar</button>`;

        const botaoExcluir = ui.podeExcluir()
            ? `<button type="button" class="btn btn--perigo btn--pequeno" data-acao="excluir" data-id="${id}">Excluir</button>`
            : "";

        return `
            <tr>
                <th scope="row">${dia}</th>
                <td>${horarioTexto}</td>
                <td>${professor}</td>
                <td>${status}</td>
                <td>${observacao}</td>
                <td class="acoes">
                    ${situacao}
                    ${ui.podeEditar() ? `<button type="button" class="btn btn--contorno btn--pequeno" data-acao="editar" data-id="${id}">Editar</button>` : ""}
                    ${ui.podeEditar() ? botaoArquivar : ""}
                    ${botaoExcluir}
                </td>
            </tr>`;
    }

    function horariosFiltrados() {
        const curso = elementos.filtroCurso.value;
        const dia = elementos.filtroDia.value;

        return estado.horarios.filter((horario) => {
            if (curso && String(horario.oficina_id ?? "") !== curso) return false;
            if (dia !== "" && String(horario.dia_semana ?? "") !== dia) return false;
            return true;
        });
    }

    function desenhar() {
        const filtrados = horariosFiltrados();

        elementos.contagem.textContent = filtrados.length === 1
            ? "1 registro encontrado"
            : `${filtrados.length} registros encontrados`;

        if (!filtrados.length) {
            elementos.lista.innerHTML = `
                <div class="estado-vazio">
                    <strong>${estado.horarios.length ? "Nenhum horário corresponde aos filtros." : "Nenhum horário cadastrado ainda."}</strong>
                    ${estado.horarios.length ? "Ajuste os filtros para ver outros registros." : "Crie o primeiro horário para um curso."}
                </div>`;
            return;
        }

        // Agrupa por curso, preservando a ordem alfabética dos cursos.
        const grupos = new Map();
        filtrados.forEach((horario) => {
            const chave = String(horario.oficina_id ?? "");
            if (!grupos.has(chave)) grupos.set(chave, []);
            grupos.get(chave).push(horario);
        });

        const nomes = new Map(estado.cursos.map((curso) => [String(curso.id), curso.nome]));

        elementos.lista.innerHTML = [...grupos.entries()].map(([chave, horarios]) => {
            const nomeCurso = nomes.get(chave) || horarios[0]?.oficinas?.nome || "Curso indisponível";
            const titulo = ui.escapeHtml(nomeCurso);

            return `
                <section class="grupo">
                    <h3 class="grupo__titulo">${titulo}</h3>
                    <div class="tabela-envolve" role="region" aria-label="Horários do curso ${titulo}" tabindex="0">
                        <table class="tabela">
                            <caption class="visualmente-oculto">Horários do curso ${titulo}</caption>
                            <thead>
                                <tr>
                                    <th scope="col">Dia</th>
                                    <th scope="col">Horário</th>
                                    <th scope="col">Professor</th>
                                    <th scope="col">Situação das vagas</th>
                                    <th scope="col">Observação</th>
                                    <th scope="col">Ações</th>
                                </tr>
                            </thead>
                            <tbody>${horarios.map(linhaDoHorario).join("")}</tbody>
                        </table>
                    </div>
                </section>`;
        }).join("");
    }

    /* --------------------------------------------------------------- Carga */

    function preencherFiltroDeCursos() {
        const selecionado = elementos.filtroCurso.value;
        const opcoes = estado.cursos
            .map((curso) => `<option value="${ui.escapeHtml(curso.id)}">${ui.escapeHtml(curso.nome)}</option>`)
            .join("");

        elementos.filtroCurso.innerHTML = '<option value="">Todos os cursos</option>' + opcoes;
        if (selecionado) elementos.filtroCurso.value = selecionado;
    }

    function preencherSelectDeCursos() {
        const opcoes = estado.cursos
            .map((curso) => `<option value="${ui.escapeHtml(curso.id)}">${ui.escapeHtml(curso.nome)}</option>`)
            .join("");

        elementos.campoOficina.innerHTML = '<option value="">Selecione um curso</option>' + opcoes;
    }

    function preencherSelectDeProfessores() {
        const opcoes = estado.professores
            .map((professor) => `<option value="${ui.escapeHtml(professor.id)}">${ui.escapeHtml(professor.nome)}</option>`)
            .join("");

        elementos.campoProfessor.innerHTML = '<option value="">Sem professor definido</option>' + opcoes;
    }

    async function carregar() {
        elementos.lista.innerHTML = '<div class="estado-vazio">Carregando horários…</div>';

        try {
            const [horarios, cursos, professores] = await Promise.all([
                api.listarHorarios(),
                api.listarCursos(),
                api.listarProfessores()
            ]);

            estado.horarios = horarios;
            estado.cursos = cursos;
            estado.professores = professores;

            preencherFiltroDeCursos();
            preencherSelectDeCursos();
            preencherSelectDeProfessores();
            desenhar();
        } catch (falha) {
            console.error("[horarios] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            elementos.lista.innerHTML = `
                <div class="estado-vazio">
                    <strong>Não foi possível carregar os horários.</strong>
                    ${api.ehErroDeConexao(falha) ? "Verifique a conexão com o Supabase e recarregue a página." : "Tente novamente em instantes."}
                </div>`;
        }
    }

    /* ------------------------------------------------------------ Formulário */

    function abrirFormulario(horario) {
        limparFormulario();

        if (horario) {
            estado.editandoId = horario.id;
            elementos.tituloFormulario.textContent = "Editar horário";
            elementos.botaoSalvar.textContent = "Salvar alterações";
            elementos.campoOficina.value = horario.oficina_id ?? "";
            elementos.campoProfessor.value = horario.professor_id ?? "";
            elementos.campoDia.value = horario.dia_semana ?? "";
            elementos.campoInicio.value = ui.formatarHora(horario.hora_inicio);
            elementos.campoFim.value = ui.formatarHora(horario.hora_fim);
            elementos.campoStatus.value = horario.status ?? "";
            elementos.campoObservacao.value = horario.observacao ?? "";
            elementos.campoAtivo.checked = horario.ativo !== false;
        } else {
            estado.editandoId = null;
            elementos.tituloFormulario.textContent = "Novo horário";
            elementos.botaoSalvar.textContent = "Cadastrar horário";
            elementos.campoAtivo.checked = true;
        }

        elementos.secaoFormulario.hidden = false;
        ui.rolarPara(elementos.secaoFormulario);
        elementos.campoOficina.focus();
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
        const professor = elementos.campoProfessor.value;

        const dados = {
            oficina_id: Number(elementos.campoOficina.value),
            professor_id: professor ? Number(professor) : null,
            dia_semana: Number(elementos.campoDia.value),
            hora_inicio: elementos.campoInicio.value,
            hora_fim: elementos.campoFim.value,
            status: elementos.campoStatus.value.trim(),
            observacao: elementos.campoObservacao.value.trim(),
            ativo: elementos.campoAtivo.checked
        };

        if (editando) dados.id = estado.editandoId;

        const acao = editando ? "atualizar_horario" : "criar_horario";
        const rotulo = ui.rotuloHorario({
            dia_semana: dados.dia_semana,
            hora_inicio: dados.hora_inicio,
            hora_fim: dados.hora_fim
        });

        const confirmacao = await confirmarSenha.pedir({
            descricao: editando
                ? `Atualizar o horário ${rotulo}`
                : `Criar o horário ${rotulo}`,
            rotuloConfirmar: editando ? "Salvar alterações" : "Criar horário",
            aoConfirmar: async (senha) => {
                await api.executar(acao, dados, senha);
            }
        });

        if (!confirmacao) return;

        fecharFormulario();
        ui.mostrarFeedback(elementos.feedback, "sucesso",
            editando ? "Horário atualizado com sucesso." : "Horário cadastrado com sucesso.");
        await carregar();
    }

    /* --------------------------------------------------------------- Ações */

    async function executarAcao(acaoTela, horario) {
        /* O botão da tabela manda "arquivar"/"reativar"/"excluir"; o banco
           espera o tipo no nome da ação (arquivar_horario, reativar_horario,
           excluir_horario). Sem esta tradução o servidor responde
           "Operação desconhecida.". */
        const acao = `${acaoTela}_horario`;
        const rotulo = ui.rotuloHorario(horario);

        const descricoes = {
            arquivar_horario: `Arquivar o horário ${rotulo}`,
            reativar_horario: `Reativar o horário ${rotulo}`,
            excluir_horario: `Excluir o horário ${rotulo}`
        };

        const rotulos = {
            arquivar_horario: "Arquivar horário",
            reativar_horario: "Reativar horário",
            excluir_horario: "Excluir horário"
        };

        const sucessos = {
            arquivar_horario: "Horário arquivado.",
            reativar_horario: "Horário reativado com sucesso.",
            excluir_horario: "Horário excluído."
        };

        const confirmacao = await confirmarSenha.pedir({
            descricao: descricoes[acao],
            rotuloConfirmar: rotulos[acao],
            aoConfirmar: async (senha) => {
                await api.executar(acao, { id: horario.id }, senha);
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
        const horario = estado.horarios.find((item) => String(item.id) === botao.dataset.id);
        if (!horario) return;

        if (acao === "editar") {
            abrirFormulario(horario);
            return;
        }

        if (acao === "arquivar" || acao === "reativar" || acao === "excluir") {
            executarAcao(acao, horario);
        }
    }

    function iniciar() {
        elementos.botaoNovo.addEventListener("click", () => abrirFormulario(null));
        elementos.botaoCancelar.addEventListener("click", fecharFormulario);
        elementos.formulario.addEventListener("submit", salvar);
        elementos.lista.addEventListener("click", aoClicarNaTabela);

        elementos.filtroCurso.addEventListener("change", desenhar);
        elementos.filtroDia.addEventListener("change", desenhar);

        elementos.botaoNovo.hidden = !ui.podeEditar();

        carregar();
    }

    ui.quandoPronto(iniciar);
})();
