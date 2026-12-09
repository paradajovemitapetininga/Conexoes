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
    const FUNCAO_MIDIA = "admin-midia";
    const FUNCAO_ANEXOS_MURAL = "admin-mural-anexos";

    /* Bucket público das imagens dos cursos. O caminho fica no banco
       (oficinas.imagem_path); a URL é montada aqui para a miniatura da
       listagem e para a pré-visualização do formulário. */
    const BUCKET_IMAGENS = "catalogo-cursos";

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

    /**
     * Lista os cursos com o conteúdo do CMS e a contagem de horários ativos.
     * @returns {Promise<Array>} cursos com total_horarios e imagem_url
     */
    async function listarCursos() {
        const { data, error } = await cliente()
            .from("oficinas")
            .select("id,nome,slug,ativo,categoria_id,descricao,descricao_curta,publico_alvo,faixa_etaria,"
                + "diferencial,o_que_levar,objetivos,orientacoes,imagem_path,imagem_alt,exige_agendamento,"
                + "cor_destaque,cor_periodo,cor_vagas,cor_vagas_destaque, categorias(id,nome)")
            .order("nome", { ascending: true });

        if (error) throw erroDeLeitura(error, "Não foi possível carregar os cursos.");

        /* Contagem de horários ativos por curso: uma consulta leve à parte,
           para a listagem mostrar "3 turmas" sem trazer cada horário. */
        const { data: horarios, error: erroHorarios } = await cliente()
            .from("horarios")
            .select("oficina_id")
            .eq("ativo", true);

        if (erroHorarios) throw erroDeLeitura(erroHorarios, "Não foi possível carregar os horários.");

        const contagem = new Map();
        (horarios ?? []).forEach((horario) => {
            contagem.set(horario.oficina_id, (contagem.get(horario.oficina_id) ?? 0) + 1);
        });

        return (data ?? []).map((curso) => ({
            ...curso,
            total_horarios: contagem.get(curso.id) ?? 0,
            imagem_url: urlImagem(curso.imagem_path)
        }));
    }

    /** URL pública da imagem de um curso (bucket público do Storage). */
    function urlImagem(caminho) {
        const limpo = String(caminho ?? "").trim();
        if (!limpo) return "";
        const partes = limpo.split("/").map(encodeURIComponent).join("/");
        return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_IMAGENS}/${partes}`;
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

    /** Lista todas as publicações para editores; RLS impede leitores de ver rascunhos. */
    async function listarPublicacoes() {
        const { data, error } = await cliente()
            .from("mural_publicacoes")
            .select("id,titulo,resumo,conteudo,categoria,classificacao_visual,status,criado_em,atualizado_em,data_publicacao,data_expiracao,destaque_semana,ordem_exibicao,criado_por,atualizado_por")
            .order("ordem_exibicao", { ascending: true })
            .order("criado_em", { ascending: false })
            .limit(500);

        if (error) throw erroDeLeitura(error, "Não foi possível carregar as publicações do mural.");
        return data ?? [];
    }

    /** Lista os metadados dos anexos pela sessão/RLS, sem acessar Storage diretamente. */
    async function listarAnexosMural(publicacaoId) {
        const { data, error } = await cliente()
            .from("mural_anexos")
            .select("id,publicacao_id,nome_original,mime_type,alt_text,ordem_exibicao")
            .eq("publicacao_id", publicacaoId)
            .order("ordem_exibicao", { ascending: true })
            .limit(100);

        if (error) throw erroDeLeitura(error, "Não foi possível carregar as imagens anexadas ao comunicado.");
        return data ?? [];
    }

    /** Envia temporariamente o conteúdo base64 para a Edge Function; não o persiste no banco. */
    async function enviarAnexoMural(publicacaoId, arquivo, senha) {
        const resposta = await invocar(FUNCAO_ANEXOS_MURAL, {
            acao: "enviar",
            senha,
            publicacao_id: publicacaoId,
            arquivo: {
                nome: arquivo.nome,
                nome_original: arquivo.nome,
                tipo: arquivo.tipo,
                conteudo_base64: arquivo.conteudo_base64 ?? arquivo.base64,
                alt_text: arquivo.alt_text ?? "",
                ordem_exibicao: arquivo.ordem_exibicao ?? 0
            }
        });
        return resposta?.dados ?? resposta;
    }

    /** Solicita a exclusão de um anexo pela Edge Function após confirmação de senha. */
    async function removerAnexoMural(id, senha) {
        const resposta = await invocar(FUNCAO_ANEXOS_MURAL, {
            acao: "remover",
            senha,
            anexo_id: id
        });
        return resposta?.dados ?? resposta;
    }

    /** Obtém URLs temporárias para pré-visualização integral dos anexos. */
    async function assinarAnexosMural(ids) {
        const resposta = await invocar(FUNCAO_ANEXOS_MURAL, {
            acao: "assinar",
            anexo_ids: ids
        });
        return resposta?.dados ?? resposta;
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

    /* -------------------------------------------------------------- Mídia */

    /**
     * Envia a imagem de um curso.
     * O arquivo é conferido e gravado no servidor (tamanho, formato real pelo
     * cabeçalho do arquivo, nome seguro). O servidor atualiza o registro do
     * curso e só então apaga a imagem anterior.
     *
     * @param {string|number} cursoId
     * @param {{ nome: string, tipo: string, base64: string }} arquivo
     * @param {string} senha senha do administrador (reautenticação)
     */
    async function enviarImagem(cursoId, arquivo, senha) {
        const resposta = await invocar(FUNCAO_MIDIA, {
            acao: "enviar",
            senha,
            curso_id: cursoId,
            arquivo: {
                nome: arquivo.nome,
                tipo: arquivo.tipo,
                conteudo_base64: arquivo.base64
            }
        });
        return resposta?.dados ?? resposta;
    }

    /**
     * Remove a imagem de um curso: limpa o caminho no registro e apaga o
     * arquivo do bucket.
     * @param {string|number} cursoId
     * @param {string} senha senha do administrador (reautenticação)
     */
    async function removerImagem(cursoId, senha) {
        const resposta = await invocar(FUNCAO_MIDIA, {
            acao: "remover",
            senha,
            curso_id: cursoId
        });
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
        urlImagem,
        enviarImagem,
        removerImagem,
        listarCategorias,
        listarProfessores,
        listarPublicacoes,
        listarAnexosMural,
        enviarAnexoMural,
        removerAnexoMural,
        assinarAnexosMural,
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
