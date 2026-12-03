/*
 * Página inicial do painel (admin/index.html): indicadores e últimas
 * alterações do catálogo.
 *
 * Depende de: api, ui, authService (via guard.js).
 */
(function paginaPainel() {
    "use strict";

    const ITENS = [
        { chave: "cursos", rotulo: "Cursos", idValor: "kpi-cursos", idDetalhe: "kpi-cursos-detalhe" },
        { chave: "cursos_ativos", rotulo: "Cursos ativos", idValor: "kpi-cursos-ativos", idDetalhe: "kpi-cursos-ativos-detalhe" },
        { chave: "horarios", rotulo: "Horários", idValor: "kpi-horarios", idDetalhe: "kpi-horarios-detalhe" },
        { chave: "categorias", rotulo: "Categorias", idValor: "kpi-categorias", idDetalhe: "kpi-categorias-detalhe" },
        { chave: "professores", rotulo: "Professores", idValor: "kpi-professores", idDetalhe: "kpi-professores-detalhe" },
        { chave: "alteracoes_7d", rotulo: "Alterações (7 dias)", idValor: "kpi-alteracoes", idDetalhe: "kpi-alteracoes-detalhe" }
    ];

    const elementos = {
        lista: document.getElementById("ultimas-alteracoes"),
        aviso: document.getElementById("aviso-indicadores"),
        feedback: document.getElementById("feedback-painel"),
        erro: document.getElementById("erro-painel"),
        recarregar: document.getElementById("recarregar-painel")
    };

    /** Preenche os cartões de indicador; "—" quando o dado não está disponível. */
    function preencherIndicadores(dados) {
        ITENS.forEach((item) => {
            const valor = document.getElementById(item.idValor);
            const detalhe = document.getElementById(item.idDetalhe);
            const bruto = dados?.[item.chave];

            if (valor) valor.textContent = typeof bruto === "number" ? String(bruto) : "—";
            if (detalhe) detalhe.textContent = "";
        });

        const cursos = document.getElementById("kpi-cursos-detalhe");
        if (cursos && typeof dados?.cursos === "number" && typeof dados?.cursos_ativos === "number") {
            cursos.textContent = `${dados.cursos_ativos} ativo(s) de ${dados.cursos}`;
        }

        const horarios = document.getElementById("kpi-horarios-detalhe");
        if (horarios && typeof dados?.horarios === "number" && typeof dados?.horarios_ativos === "number") {
            horarios.textContent = `${dados.horarios_ativos} ativo(s) de ${dados.horarios}`;
        }

        const categorias = document.getElementById("kpi-categorias-detalhe");
        if (categorias && typeof dados?.categorias === "number" && typeof dados?.categorias_ativas === "number") {
            categorias.textContent = `${dados.categorias_ativas} ativa(s) de ${dados.categorias}`;
        }

        const professores = document.getElementById("kpi-professores-detalhe");
        if (professores && typeof dados?.professores === "number" && typeof dados?.professores_ativos === "number") {
            professores.textContent = `${dados.professores_ativos} ativo(s) de ${dados.professores}`;
        }

        const alteracoes = document.getElementById("kpi-alteracoes-detalhe");
        if (alteracoes) {
            const total = typeof dados?.alteracoes_total === "number" ? dados.alteracoes_total : null;
            const ultima = dados?.ultima_alteracao ? ui.formatarDataHora(dados.ultima_alteracao) : null;
            const partes = [];
            if (total !== null) partes.push(`${total} no total`);
            if (ultima) partes.push(`última: ${ultima}`);
            alteracoes.textContent = partes.join(" · ");
        }
    }

    function mostrarAviso(mensagem) {
        if (!elementos.aviso) return;
        elementos.aviso.textContent = mensagem;
        elementos.aviso.hidden = false;
    }

    function esconderAviso() {
        if (!elementos.aviso) return;
        elementos.aviso.hidden = true;
        elementos.aviso.textContent = "";
    }

    /** Últimas alterações registradas em admin_auditoria. */
    async function carregarUltimasAlteracoes() {
        if (!elementos.lista) return;

        elementos.lista.innerHTML = '<li class="estado-vazio">Carregando as últimas alterações…</li>';

        try {
            const { itens } = await api.listarAuditoria({ pagina: 1, porPagina: 5 });

            if (!itens.length) {
                elementos.lista.innerHTML = '<li class="estado-vazio"><strong>Nenhuma alteração registrada.</strong>O histórico começa a ser preenchido a partir da primeira mudança no painel.</li>';
                return;
            }

            elementos.lista.innerHTML = itens.map((item) => `
                <li>
                    <strong>${ui.escapeHtml(item.resumo || item.acao || "Alteração")}</strong>
                    <span>
                        ${ui.escapeHtml(ui.formatarDataHora(item.criado_em))} ·
                        ${ui.escapeHtml(item.usuario_email || "usuário desconhecido")} ·
                        ${ui.escapeHtml(item.tabela || "")}
                    </span>
                </li>
            `).join("");
        } catch (falha) {
            console.error("[painel] Falha ao carregar as últimas alterações:", falha);

            if (api.ehPermissaoNegada(falha)) {
                const perfis = `${authService.ROTULOS_PAPEL_PLURAL.administrador} e ${authService.ROTULOS_PAPEL_PLURAL.editor}`;
                elementos.lista.innerHTML = `<li class="estado-vazio"><strong>Histórico restrito.</strong>O histórico de alterações está disponível para ${ui.escapeHtml(perfis)}.</li>`;
                return;
            }

            elementos.lista.innerHTML = '<li class="estado-vazio"><strong>Não foi possível carregar.</strong>Tente novamente em instantes.</li>';
        }
    }

    async function carregarIndicadores() {
        try {
            const dados = await api.buscarIndicadores();
            preencherIndicadores(dados);
            esconderAviso();
        } catch (falha) {
            console.error("[painel] Falha ao carregar os indicadores:", falha);
            preencherIndicadores(null);

            if (api.ehPermissaoNegada(falha)) {
                const perfis = `${authService.ROTULOS_PAPEL_PLURAL.administrador} e ${authService.ROTULOS_PAPEL_PLURAL.editor}`;
                mostrarAviso(`Os indicadores agregados e o histórico de alterações ficam disponíveis para ${perfis}.`);
                ui.mostrarFeedback(elementos.feedback, "info", `Indicadores e histórico detalhado: disponíveis apenas para ${perfis}.`);
                return;
            }

            ui.mostrarFeedback(elementos.erro, "erro", api.ehErroDeConexao(falha)
                ? "Não foi possível falar com o Supabase. Verifique a conexão e clique em “Tentar novamente”."
                : "Não foi possível carregar os indicadores. Tente novamente em instantes.");
        }
    }

    async function carregar() {
        ui.limparFeedback(elementos.erro);
        ui.limparFeedback(elementos.feedback);
        await Promise.all([carregarIndicadores(), carregarUltimasAlteracoes()]);
    }

    function iniciar() {
        elementos.recarregar?.addEventListener("click", carregar);
        // Usuário consulta somente as listas e não carrega indicadores nem histórico.
        if (!authService.temNivel(authService.papel(), "editor")) return;
        carregar();
    }

    ui.quandoPronto(iniciar);
})();
