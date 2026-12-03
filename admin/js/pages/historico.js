/*
 * Página de histórico do painel (admin/historico.html) — consulta da tabela
 * admin_auditoria, com paginação, filtros e detalhes de cada alteração.
 *
 * A tabela admin_auditoria é gravada pelo banco em cada operação do painel
 * (função admin_executar) e só pode ser lida por administradores e editores.
 *
 * Depende de: api, ui.
 */
(function paginaHistorico() {
    "use strict";

    const POR_PAGINA = 25;
    const COLUNAS = 8;

    const ROTULOS_ACAO = {
        criar: "Criou",
        atualizar: "Atualizou",
        arquivar: "Arquivou",
        reativar: "Reativou",
        excluir: "Excluiu"
    };

    const ROTULOS_TABELA = {
        oficinas: "Curso",
        horarios: "Horário",
        categorias: "Categoria",
        professores: "Professor"
    };

    const elementos = {
        corpo: document.getElementById("lista-historico"),
        contagem: document.getElementById("contagem-historico"),
        feedback: document.getElementById("feedback-historico"),
        erro: document.getElementById("erro-historico"),
        filtroAcao: document.getElementById("filtro-acao"),
        filtroTabela: document.getElementById("filtro-tabela"),
        filtroBusca: document.getElementById("filtro-busca"),
        paginacao: document.getElementById("paginacao-historico")
    };

    const estado = {
        pagina: 1,
        total: 0
    };

    const paginador = ui.criarPaginacao(elementos.paginacao, {
        onChange: (pagina) => carregar(pagina)
    });

    function mensagemNaTabela(mensagem) {
        elementos.corpo.innerHTML = `
            <tr>
                <td colspan="${COLUNAS}" class="estado-vazio">${ui.escapeHtml(mensagem)}</td>
            </tr>`;
    }

    function dadosFormatados(dados) {
        if (!dados) return "—";
        try {
            return JSON.stringify(dados, null, 2);
        } catch (falha) {
            return String(dados);
        }
    }

    function linhaDoRegistro(registro) {
        const id = ui.escapeHtml(registro.id);
        const acao = ROTULOS_ACAO[registro.acao] || registro.acao || "—";
        const tabela = ROTULOS_TABELA[registro.tabela] || registro.tabela || "—";
        const papel = authService.ROTULOS_PAPEL[registro.papel] || registro.papel || "—";

        return `
            <tr>
                <td>${ui.escapeHtml(ui.formatarDataHora(registro.criado_em))}</td>
                <td>${ui.escapeHtml(registro.usuario_email || "—")}</td>
                <td>${ui.escapeHtml(papel)}</td>
                <td>${ui.escapeHtml(acao)}</td>
                <td>${ui.escapeHtml(tabela)}</td>
                <td>${ui.escapeHtml(registro.registro_nome || registro.registro_id || "—")}</td>
                <td>${ui.escapeHtml(registro.resumo || "—")}</td>
                <td class="acoes">
                    <button type="button" class="btn btn--contorno btn--pequeno" data-acao="detalhes"
                        data-id="${id}" aria-expanded="false" aria-controls="detalhe-${id}">
                        Ver detalhes
                    </button>
                </td>
            </tr>
            <tr class="detalhe-auditoria" id="detalhe-${id}" hidden>
                <td colspan="${COLUNAS}">
                    <h4>Dados antes da alteração</h4>
                    <pre>${ui.escapeHtml(dadosFormatados(registro.dados_antes))}</pre>
                    <h4>Dados depois da alteração</h4>
                    <pre>${ui.escapeHtml(dadosFormatados(registro.dados_depois))}</pre>
                </td>
            </tr>`;
    }

    function desenhar(itens) {
        if (!itens.length) {
            mensagemNaTabela("Nenhuma alteração encontrada com os filtros aplicados.");
            return;
        }

        elementos.corpo.innerHTML = itens.map(linhaDoRegistro).join("");
    }

    async function carregar(pagina = estado.pagina) {
        estado.pagina = pagina;
        mensagemNaTabela("Carregando o histórico…");

        try {
            const { itens, total } = await api.listarAuditoria({
                pagina,
                porPagina: POR_PAGINA,
                acao: elementos.filtroAcao.value,
                tabela: elementos.filtroTabela.value,
                busca: elementos.filtroBusca.value
            });

            estado.total = total;
            paginador.render({ pagina, porPagina: POR_PAGINA, total });

            elementos.contagem.textContent = total === 1
                ? "1 registro encontrado"
                : `${total} registros encontrados`;

            desenhar(itens);
        } catch (falha) {
            console.error("[historico] Falha ao carregar:", falha);
            elementos.contagem.textContent = "";
            paginador.render({ pagina: 1, porPagina: POR_PAGINA, total: 0 });

            if (api.ehPermissaoNegada(falha)) {
                const perfis = `${authService.ROTULOS_PAPEL_PLURAL.administrador} e ${authService.ROTULOS_PAPEL_PLURAL.editor}`;
                mensagemNaTabela(`O histórico de alterações está disponível para ${perfis}.`);
                return;
            }

            mensagemNaTabela(api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o Supabase. Verifique a conexão e recarregue a página."
                : "Não foi possível carregar o histórico. Tente novamente em instantes.");
        }
    }

    function aoClicarNaTabela(evento) {
        const botao = evento.target.closest("button[data-acao='detalhes']");
        if (!botao) return;

        const detalhe = document.getElementById(`detalhe-${botao.dataset.id}`);
        if (!detalhe) return;

        const expandido = botao.getAttribute("aria-expanded") === "true";
        botao.setAttribute("aria-expanded", expandido ? "false" : "true");
        botao.textContent = expandido ? "Ver detalhes" : "Ocultar detalhes";
        detalhe.hidden = expandido;
    }

    function iniciar() {
        elementos.filtroAcao.addEventListener("change", () => carregar(1));
        elementos.filtroTabela.addEventListener("change", () => carregar(1));
        elementos.filtroBusca.addEventListener("input", () => carregar(1));
        elementos.corpo.addEventListener("click", aoClicarNaTabela);

        carregar(1);
    }

    ui.quandoPronto(iniciar);
})();
