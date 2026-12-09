/* Gerenciador CMS do Mural Digital. Toda escrita usa a camada de API existente. */
(function paginaMural() {
    "use strict";

    const ROTULOS_CATEGORIA = {
        evento: "Evento",
        informacao: "Informação",
        aviso: "Aviso",
        outros: "Outros"
    };
    const ROTULOS_CLASSIFICACAO = {
        informacao: "Informação",
        evento_festival: "Evento / Festival",
        aviso: "Aviso",
        cancelamento: "Cancelamento"
    };
    const ROTULOS_STATUS = {
        rascunho: "Rascunho",
        publicado: "Publicado",
        arquivado: "Arquivado"
    };

    const el = {
        lista: document.getElementById("lista-publicacoes"),
        contagem: document.getElementById("contagem-publicacoes"),
        feedback: document.getElementById("feedback-mural"),
        erro: document.getElementById("erro-mural"),
        novo: document.getElementById("novo-publicacao"),
        secao: document.getElementById("secao-form-publicacao"),
        tituloFormulario: document.getElementById("titulo-form-publicacao"),
        formulario: document.getElementById("form-publicacao"),
        erroFormulario: document.getElementById("erro-form-publicacao"),
        titulo: document.getElementById("publicacao-titulo"),
        resumo: document.getElementById("publicacao-resumo"),
        conteudo: document.getElementById("publicacao-conteudo"),
        categoria: document.getElementById("publicacao-categoria"),
        classificacao: document.getElementById("publicacao-classificacao"),
        data: document.getElementById("publicacao-data"),
        expiracao: document.getElementById("publicacao-expiracao"),
        destaque: document.getElementById("publicacao-destaque"),
        ordem: document.getElementById("publicacao-ordem"),
        previa: document.getElementById("previa-publicacao"),
        previaCategoria: document.getElementById("previa-categoria"),
        previaData: document.getElementById("previa-data"),
        previaTitulo: document.getElementById("previa-titulo"),
        previaResumo: document.getElementById("previa-resumo"),
        previaConteudo: document.getElementById("previa-conteudo"),
        salvarRascunho: document.getElementById("salvar-rascunho"),
        publicar: document.getElementById("publicar-publicacao"),
        cancelar: document.getElementById("cancelar-publicacao"),
        busca: document.getElementById("filtro-mural-busca"),
        filtroCategoria: document.getElementById("filtro-mural-categoria"),
        filtroStatus: document.getElementById("filtro-mural-status")
    };

    const estado = { publicacoes: [], editandoId: null, inicializado: false };

    function atualizarPrevia() {
        const classificacao = el.classificacao.value || "informacao";
        el.previa.dataset.classificacao = classificacao;
        el.previaCategoria.textContent = ROTULOS_CLASSIFICACAO[classificacao] || "Informação";
        el.previaData.textContent = el.data.value ? ui.formatarDataHora(new Date(el.data.value).toISOString()) : "";
        el.previaTitulo.textContent = el.titulo.value.trim() || "Título do comunicado";
        el.previaResumo.textContent = el.resumo.value.trim() || "O resumo será exibido aqui.";
        el.previaConteudo.textContent = el.conteudo.value.trim() || "O conteúdo completo ficará disponível ao abrir o comunicado.";
    }

    function criarCelula(texto) {
        const td = document.createElement("td");
        td.textContent = texto;
        return td;
    }

    function criarBotaoRotina(rotulo, acao, id, tipo = "btn--contorno") {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = `btn ${tipo} btn--pequeno`;
        botao.dataset.acao = acao;
        botao.dataset.id = id;
        botao.textContent = rotulo;
        return botao;
    }

    function renderizarLista() {
        const termo = el.busca.value.trim().toLocaleLowerCase("pt-BR");
        const categoria = el.filtroCategoria.value;
        const status = el.filtroStatus.value;
        const itens = estado.publicacoes.filter((item) => {
            if (termo && !String(item.titulo || "").toLocaleLowerCase("pt-BR").includes(termo)) return false;
            if (categoria && item.categoria !== categoria) return false;
            if (status !== "todos" && item.status !== status) return false;
            return true;
        });

        el.lista.replaceChildren();
        el.contagem.textContent = itens.length === 1 ? "1 publicação encontrada" : `${itens.length} publicações encontradas`;
        if (!itens.length) {
            const linha = document.createElement("tr");
            const celula = document.createElement("td");
            celula.colSpan = 6;
            celula.className = "estado-vazio";
            celula.textContent = estado.publicacoes.length ? "Nenhuma publicação corresponde aos filtros." : "Ainda não há publicações cadastradas.";
            linha.append(celula);
            el.lista.append(linha);
            return;
        }

        itens.forEach((item) => {
            const linha = document.createElement("tr");
            const celulaTitulo = document.createElement("th");
            celulaTitulo.scope = "row";
            celulaTitulo.className = "mural-titulo-celula";
            const titulo = document.createElement("strong");
            titulo.textContent = item.titulo;
            const resumo = document.createElement("small");
            resumo.textContent = item.resumo;
            celulaTitulo.append(titulo, resumo);
            linha.append(celulaTitulo);
            linha.append(criarCelula(ROTULOS_CATEGORIA[item.categoria] || "—"));

            const celulaData = document.createElement("td");
            celulaData.textContent = ui.formatarDataHora(item.data_publicacao) || "—";
            if (item.criado_em) {
                const criado = document.createElement("small");
                criado.className = "identificador";
                criado.textContent = `Criado em ${ui.formatarDataHora(item.criado_em)}`;
                celulaData.append(document.createElement("br"), criado);
            }
            linha.append(celulaData);

            const celulaStatus = document.createElement("td");
            const etiqueta = document.createElement("span");
            etiqueta.className = `etiqueta mural-status-etiqueta etiqueta--${item.status}`;
            etiqueta.textContent = ROTULOS_STATUS[item.status] || item.status;
            celulaStatus.append(etiqueta);
            linha.append(celulaStatus);

            const celulaDestaque = document.createElement("td");
            const destaque = document.createElement("span");
            destaque.className = "etiqueta mural-destaque-etiqueta" + (item.destaque_semana ? " etiqueta--laranja" : " etiqueta--cinza");
            destaque.textContent = item.destaque_semana ? "Destaque" : "—";
            celulaDestaque.append(destaque);
            linha.append(celulaDestaque);

            const acoes = document.createElement("td");
            acoes.className = "mural-acoes";
            acoes.append(criarBotaoRotina("Editar", "editar", item.id));
            if (item.status === "publicado") {
                acoes.append(criarBotaoRotina("Despublicar", "despublicar", item.id, "btn--neutro"));
            } else {
                acoes.append(criarBotaoRotina(item.status === "arquivado" ? "Restaurar rascunho" : "Publicar", item.status === "arquivado" ? "despublicar" : "publicar", item.id, "btn--neutro"));
            }
            if (item.status !== "arquivado") acoes.append(criarBotaoRotina("Arquivar", "arquivar", item.id, "btn--neutro"));
            acoes.append(criarBotaoRotina("Excluir", "excluir", item.id, "btn--perigo"));
            linha.append(acoes);
            el.lista.append(linha);
        });
    }

    async function carregarPublicacoes() {
        el.contagem.textContent = "Carregando publicações…";
        try {
            estado.publicacoes = await api.listarPublicacoes();
            renderizarLista();
            ui.limparFeedback(el.erro);
        } catch (erro) {
            el.lista.replaceChildren();
            const linha = document.createElement("tr");
            const celula = document.createElement("td");
            celula.colSpan = 6;
            celula.className = "estado-vazio";
            celula.textContent = erro.message || "Não foi possível carregar as publicações.";
            linha.append(celula);
            el.lista.append(linha);
            el.contagem.textContent = "Falha ao carregar publicações.";
        }
    }

    function valorLocal(data) {
        if (!data) return "";
        const local = new Date(data);
        if (Number.isNaN(local.getTime())) return "";
        const fuso = local.getTimezoneOffset() * 60000;
        return new Date(local.getTime() - fuso).toISOString().slice(0, 16);
    }

    function limparFormulario() {
        el.formulario.reset();
        estado.editandoId = null;
        el.data.value = valorLocal(new Date());
        el.ordem.value = "0";
        el.categoria.value = "informacao";
        el.classificacao.value = "informacao";
        el.tituloFormulario.textContent = "Nova publicação";
        el.erroFormulario.textContent = "";
        [el.titulo, el.resumo, el.conteudo, el.data, el.expiracao, el.ordem].forEach(ui.limparErroNoCampo);
        ui.limparFeedback(el.erro);
        atualizarPrevia();
    }

    function abrirFormulario(publicacao = null) {
        limparFormulario();
        if (publicacao) {
            estado.editandoId = publicacao.id;
            el.tituloFormulario.textContent = "Editar publicação";
            el.titulo.value = publicacao.titulo || "";
            el.resumo.value = publicacao.resumo || "";
            el.conteudo.value = publicacao.conteudo || "";
            el.categoria.value = publicacao.categoria || "informacao";
            el.classificacao.value = publicacao.classificacao_visual || "informacao";
            el.data.value = valorLocal(publicacao.data_publicacao);
            el.expiracao.value = valorLocal(publicacao.data_expiracao);
            el.destaque.checked = Boolean(publicacao.destaque_semana);
            el.ordem.value = String(publicacao.ordem_exibicao ?? 0);
            atualizarPrevia();
        }
        el.secao.hidden = false;
        ui.rolarPara(el.secao);
        el.titulo.focus();
    }

    function validarFormulario() {
        let valido = true;
        [el.titulo, el.resumo, el.conteudo, el.data, el.expiracao, el.ordem].forEach(ui.limparErroNoCampo);
        el.erroFormulario.textContent = "";
        const campos = [
            [el.titulo, "Informe o título do comunicado."],
            [el.resumo, "Informe um resumo."],
            [el.conteudo, "Informe o conteúdo completo."],
            [el.data, "Informe a data de publicação."]
        ];
        campos.forEach(([campo, mensagem]) => {
            if (!campo.value.trim()) {
                ui.mostrarErroNoCampo(campo, mensagem);
                valido = false;
            }
        });
        if (el.expiracao.value && el.data.value && new Date(el.expiracao.value) < new Date(el.data.value)) {
            ui.mostrarErroNoCampo(el.expiracao, "A expiração não pode ser anterior à publicação.");
            valido = false;
        }
        const ordem = Number(el.ordem.value);
        if (!Number.isInteger(ordem) || ordem < 0) {
            ui.mostrarErroNoCampo(el.ordem, "Informe um número inteiro igual ou maior que zero.");
            valido = false;
        }
        if (!valido) el.formulario.querySelector("[aria-invalid='true']")?.focus();
        return valido;
    }

    function payload(status) {
        return {
            id: estado.editandoId,
            titulo: el.titulo.value.trim(),
            resumo: el.resumo.value.trim(),
            conteudo: el.conteudo.value.trim(),
            categoria: el.categoria.value,
            classificacao_visual: el.classificacao.value,
            status,
            data_publicacao: new Date(el.data.value).toISOString(),
            data_expiracao: el.expiracao.value ? new Date(el.expiracao.value).toISOString() : null,
            destaque_semana: el.destaque.checked,
            ordem_exibicao: Number(el.ordem.value)
        };
    }

    async function salvar(status) {
        if (!validarFormulario()) return;
        const acao = estado.editandoId ? "atualizar_publicacao" : "criar_publicacao";
        const registro = payload(status);
        const mensagem = status === "publicado"
            ? "Confirme sua senha para salvar e publicar este comunicado."
            : "Confirme sua senha para salvar este rascunho.";
        const concluiu = await confirmarSenha.pedir({
            descricao: mensagem,
            rotuloConfirmar: status === "publicado" ? "Salvar e publicar" : "Salvar rascunho",
            aoConfirmar: async (senha) => {
                await api.executar(acao, registro, senha);
                ui.mostrarFeedback(el.feedback, "sucesso", status === "publicado" ? "Publicação salva. O mural público será atualizado automaticamente." : "Rascunho salvo.");
            }
        });
        if (concluiu) {
            el.secao.hidden = true;
            limparFormulario();
            await carregarPublicacoes();
        }
    }

    async function executarAcao(acao, publicacao) {
        if (acao === "editar") {
            abrirFormulario(publicacao);
            return;
        }
        const textos = {
            publicar: ["Publicar comunicado", "O comunicado ficará visível no site público quando estiver dentro do período de validade.", "Publicar"],
            despublicar: ["Despublicar comunicado", "O comunicado deixará de aparecer no site e voltará a ser um rascunho.", "Despublicar"],
            arquivar: ["Arquivar comunicado", "O comunicado sairá do mural público e continuará disponível no CMS.", "Arquivar"],
            excluir: ["Excluir comunicado", "A publicação será removida permanentemente. Esta ação não pode ser desfeita.", "Excluir"]
        }[acao];
        if (!textos) return;
        if (!(await ui.confirmar({ titulo: textos[0], mensagem: textos[1], rotuloConfirmar: textos[2], perigo: acao === "excluir" }))) return;
        await confirmarSenha.pedir({
            descricao: `Confirme sua senha para ${acao === "despublicar" ? "despublicar" : acao} “${publicacao.titulo}”.`,
            rotuloConfirmar: textos[2],
            aoConfirmar: async (senha) => {
                const acaoApi = `${acao === "despublicar" ? "despublicar" : acao}_publicacao`;
                await api.executar(acaoApi, { id: publicacao.id }, senha);
            }
        }).then(async (concluiu) => {
            if (concluiu) {
                ui.mostrarFeedback(el.feedback, "sucesso", acao === "excluir" ? "Publicação excluída." : "Situação da publicação atualizada.");
                await carregarPublicacoes();
            }
        });
    }

    function ligarEventos() {
        el.novo.addEventListener("click", () => abrirFormulario());
        el.cancelar.addEventListener("click", () => {
            el.secao.hidden = true;
            limparFormulario();
        });
        el.salvarRascunho.addEventListener("click", () => salvar("rascunho").catch(mostrarErro));
        el.publicar.addEventListener("click", () => salvar("publicado").catch(mostrarErro));
        el.formulario.addEventListener("submit", (evento) => evento.preventDefault());
        [el.titulo, el.resumo, el.conteudo, el.classificacao, el.data].forEach((campo) => campo.addEventListener("input", atualizarPrevia));
        el.classificacao.addEventListener("change", atualizarPrevia);
        el.data.addEventListener("change", atualizarPrevia);
        [el.busca, el.filtroCategoria, el.filtroStatus].forEach((campo) => campo.addEventListener("input", renderizarLista));
        el.lista.addEventListener("click", (evento) => {
            const botao = evento.target.closest("button[data-acao]");
            if (!botao) return;
            const publicacao = estado.publicacoes.find((item) => String(item.id) === botao.dataset.id);
            if (!publicacao) return;
            executarAcao(botao.dataset.acao, publicacao).catch(mostrarErro);
        });
    }

    function mostrarErro(erro) {
        console.error("[mural-cms] Operação não concluída:", erro);
        ui.mostrarFeedback(el.erro, "erro", erro?.message || "Não foi possível concluir a operação.");
    }

    function iniciar(sessao) {
        if (estado.inicializado) return;
        estado.inicializado = true;
        if (!authService.temNivel(sessao.papel, "editor")) return;
        el.novo.hidden = false;
        ligarEventos();
        limparFormulario();
        carregarPublicacoes();
    }

    ui.quandoPronto(iniciar);
})();
