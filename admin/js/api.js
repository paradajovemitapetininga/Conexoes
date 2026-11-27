/*
 * Camada de acesso aos dados do painel (Conexões Polo 1).
 *
 * Leituras:Queries diretas no Supabase com a sessão do usuário logado.
 *           As políticas de RLS decidem o que cada papel enxerga.
 *
 * Escritas:Edge Functions. O navegador NÃO grava direto nas tabelas:
 *   • admin-ops      → cursos, horários, categorias e professores.
 *                     Exige a senha do administrador (reautenticação) e usa
 *                     o papel em app_metadata para autorizar.
 *   • admin-usuarios → cadastro de administradores do painel.
 *
 * Observação de segurança: a senha é usada apenas dentro de `executar()`,
 * enviada uma única vez por HTTPS e nunca registrada em log, armazenamento
 * local ou cookie.
 */
const api = (function () {
    "use strict";

    const FUNCAO_OPERACOES = "admin-ops";
    const FUNCAO_USUARIOS = "admin-usuarios";

    const cliente = () => window.supabaseClient;

    /* ----------------------------------------------------------------- Erros */

    /** Converte um erro do PostgREST em um Error com mensagem amigável. */
    function erroDeLeitura(error, mensagemPadrao) {
        const detalhe = error?.message ?? "";
        const erro = new Error(mensagemPadrao);
        erro.detalhe = detalhe;
        erro.codigo = error?.code ?? "";
        erro.conexao = !error?.code || /failed to fetch|networkerror|load failed|fetch failed/i.test(detalhe);
        return erro;
    }

    /**
     * Lê o corpo JSON de uma Edge Function que respondeu com erro.
     * O servidor usa o formato { erro: "mensagem", codigo: "codigo" }.
     */
    async function erroDaFuncao(error) {
        let corpo = null;
        const contexto = error?.context;

        if (contexto && typeof contexto.json === "function") {
            try {
                corpo = await contexto.json();
            } catch {
                corpo = null;
            }
        } else if (contexto && typeof contexto === "object") {
            corpo = contexto;
        }

        const semRede = error?.name === "FunctionsFetchError"
            || error?.name === "FunctionsRelayError"
            || (!corpo && !error?.message);

        const mensagem = corpo?.erro
            || corpo?.error
            || (semRede
                ? "O serviço do painel não respondeu. Verifique a conexão e tente novamente."
                : error?.message)
            || "Não foi possível concluir a operação. Tente novamente.";

        const erro = new Error(mensagem);
        erro.codigo = corpo?.codigo ?? null;
        erro.status = contexto?.status ?? null;
        erro.conexao = Boolean(semRede);
        return erro;
    }

    /** true quando o erro é "sem permissão" devolvido pelo Postgres/RLS. */
    function ehPermissaoNegada(erro) {
        if (!erro) return false;
        return erro.codigo === "42501"
            || /permissao_negada|permission denied|not authorized/i.test(`${erro.detalhe ?? ""} ${erro.message ?? ""}`);
    }

    /** true quando o Supabase está inacessível (rede caída, CORS, função não publicada). */
    function ehErroDeConexao(erro) {
        return Boolean(erro?.conexao);
    }

    /* ------------------------------------------------------------ Chamadas */

    /** Invoca uma Edge Function e devolve o corpo JSON de sucesso. */
    async function invocar(nomeFuncao, corpo) {
        const { data, error } = await cliente().functions.invoke(nomeFuncao, { body: corpo });

        if (error) throw await erroDaFuncao(error);
        return data ?? {};
    }

    /* ------------------------------------------------------------- Leituras */

    async function listarCursos() {
        const { data, error } = await cliente()
            .from("oficinas")
            .select("id,nome,descricao,categoria_id,slug,ativo, categorias(id,nome)")
            .order("nome", { ascending: true });

        if (error) throw erroDeLeitura(error, "Não foi possível carregar os cursos.");
        return data ?? [];
    }

    async function listarHorarios() {
        const { data, error } = await cliente()
            .from("horarios")
            .select("id,dia_semana,hora_inicio,hora_fim,status,observacao,ativo,oficina_id,professor_id, oficinas(nome), professores(nome)")
            .order("dia_semana", { ascending: true })
            .order("hora_inicio", { ascending: true });

        if (error) throw erroDeLeitura(error, "Não foi possível carregar os horários.");
        return data ?? [];
    }

    async function listarCategorias() {
        const { data, error } = await cliente()
            .from("categorias")
            .select("id,nome,ativo")
            .order("nome", { ascending: true });

        if (error) throw erroDeLeitura(error, "Não foi possível carregar as categorias.");
        return data ?? [];
    }

    async function listarProfessores() {
        const { data, error } = await cliente()
            .from("professores")
            .select("id,nome,ativo")
            .order("nome", { ascending: true });

        if (error) throw erroDeLeitura(error, "Não foi possível carregar os professores.");
        return data ?? [];
    }

    /**
     * Histórico de alterações administrativas (somente administrador/editor).
     * @param {{ pagina?: number, porPagina?: number, acao?: string, tabela?: string, busca?: string }} opcoes
     */
    async function listarAuditoria({ pagina = 1, porPagina = 25, acao = "", tabela = "", busca = "" } = {}) {
        let consulta = cliente().from("admin_auditoria").select("*", { count: "exact" });

        if (acao) consulta = consulta.eq("acao", acao);
        if (tabela) consulta = consulta.eq("tabela", tabela);

        const termo = String(busca ?? "").trim().replace(/[,()%]/g, " ");
        if (termo) {
            consulta = consulta.or(`resumo.ilike.%${termo}%,registro_nome.ilike.%${termo}%,usuario_email.ilike.%${termo}%`);
        }

        const deslocamento = (pagina - 1) * porPagina;
        const { data, error, count } = await consulta
            .order("criado_em", { ascending: false })
            .order("id", { ascending: false })
            .range(deslocamento, deslocamento + porPagina - 1);

        if (error) throw erroDeLeitura(error, "Não foi possível carregar o histórico de alterações.");
        return { itens: data ?? [], total: count ?? 0 };
    }

    /** Indicadores agregados (RPC security definer; exige administrador/editor). */
    async function buscarIndicadores() {
        const { data, error } = await cliente().rpc("admin_indicadores");
        if (error) throw erroDeLeitura(error, "Não foi possível carregar os indicadores do painel.");
        return data ?? {};
    }

    /* ------------------------------------------------------------ Escritas */

    /**
     * Executa uma operação administrativa com confirmação de senha.
     * @param {string} acao  ex.: "criar_curso"
     * @param {object} dados dados da operação
     * @param {string} senha senha do administrador (reautenticação)
     */
    async function executar(acao, dados, senha) {
        const resposta = await invocar(FUNCAO_OPERACOES, { acao, senha, dados });
        return resposta?.dados ?? resposta;
    }

    /* ------------------------------------------------- Usuários do painel */

    async function listarUsuarios({ pagina = 1, porPagina = 20 } = {}) {
        const resposta = await invocar(FUNCAO_USUARIOS, { acao: "listar", pagina, porPagina });
        return resposta?.dados ?? { itens: [], total: 0, pagina, porPagina, total_administradores: 0 };
    }

    /**
     * Cria um acesso ao painel.
     * @param {object} dados nome, email, senha (senha NOVA do usuário), papel, status
     * @param {string} senhaAdmin senha do administrador que está executando
     */
    async function criarUsuario(dados, senhaAdmin) {
        const resposta = await invocar(FUNCAO_USUARIOS, { acao: "criar", ...dados, senha_admin: senhaAdmin });
        return resposta?.dados ?? resposta;
    }

    /**
     * Atualiza um acesso ao painel.
     * @param {string} id
     * @param {object} dados nome, email, senha (opcional — nova senha), papel, status
     * @param {string} senhaAdmin senha do administrador que está executando
     */
    async function atualizarUsuario(id, dados, senhaAdmin) {
        const resposta = await invocar(FUNCAO_USUARIOS, { acao: "atualizar", id, ...dados, senha_admin: senhaAdmin });
        return resposta?.dados ?? resposta;
    }

    /**
     * Exclui um acesso ao painel.
     * @param {string} id
     * @param {string} senhaAdmin senha do administrador que está executando
     */
    async function excluirUsuario(id, senhaAdmin) {
        const resposta = await invocar(FUNCAO_USUARIOS, { acao: "excluir", id, senha_admin: senhaAdmin });
        return resposta?.dados ?? resposta;
    }

    return Object.freeze({
        listarCursos,
        listarHorarios,
        listarCategorias,
        listarProfessores,
        listarAuditoria,
        buscarIndicadores,
        executar,
        listarUsuarios,
        criarUsuario,
        atualizarUsuario,
        excluirUsuario,
        ehPermissaoNegada,
        ehErroDeConexao
    });
})();
