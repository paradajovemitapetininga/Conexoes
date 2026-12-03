/*
 * Camada de acesso ao Supabase Auth + regras de papel do painel.
 *
 * Não manipula DOM: apenas devolve dados ou erros normalizados.
 *
 * Papéis (vêm de user.app_metadata.papel, gravado só pelo servidor):
 *   administrador → tudo, inclusive o cadastro de administradores
 *   editor        → gerencia o catálogo, mas não exclui nem mexe em administradores
 *   leitor        → somente leitura
 */
const authService = (function () {
    "use strict";

    const NIVEIS = Object.freeze({
        leitor: 1,
        editor: 2,
        administrador: 3
    });

    // Página → papel mínimo para abrir a página.
    const PERMISSOES_PAGINA = Object.freeze({
        "administradores.html": "administrador"
    });

    const ROTULOS_PAPEL = Object.freeze({
        administrador: "Administrador",
        editor: "Editor",
        leitor: "Leitor"
    });

    // Papéis aceitos pelo painel — os mesmos validados pelo servidor.
    const PAPEIS = Object.freeze(Object.keys(ROTULOS_PAPEL));

    const auth = () => window.supabaseClient.auth;

    /** Papel do usuário a partir do app_metadata (string vazia quando não há papel). */
    function papelDe(user) {
        const papel = user?.app_metadata?.papel;
        return typeof papel === "string" ? papel : "";
    }

    /** Nome legível do usuário (cai para o e-mail quando o cadastro não tem nome). */
    function nomeDe(user) {
        const nome = user?.user_metadata?.nome;
        return (typeof nome === "string" && nome.trim()) || user?.email || "Usuário";
    }

    /** true quando o papel alcança o nível mínimo exigido. */
    function temNivel(papel, minimo) {
        return (NIVEIS[papel] ?? 0) >= (NIVEIS[minimo] ?? Number.MAX_SAFE_INTEGER);
    }

    /** true quando o papel é um dos papéis válidos do painel. */
    function temPapel(papel) {
        return typeof papel === "string" && Object.prototype.hasOwnProperty.call(NIVEIS, papel);
    }

    /**
     * true quando o papel pode abrir a página informada.
     *
     * Sem um papel válido o acesso é NEGADO em todas as páginas: estar
     * autenticado não é o mesmo que ter autorização. Antes, um usuário
     * autenticado sem papel abria o painel inteiro (menos administradores.html).
     */
    function permitido(pagina, papel) {
        if (!temPapel(papel)) return false;

        const minimo = PERMISSOES_PAGINA[pagina];
        return minimo ? temNivel(papel, minimo) : true;
    }

    /**
     * Normaliza um erro do Supabase Auth para diagnóstico e para a tela.
     * Não devolve a mensagem original ao usuário: ela vaza se o e-mail existe.
     *
     * @param {{status?:number, code?:string, message?:string}|null} error
     * @returns {{status:number, codigo:string, mensagem:string, rede:boolean}}
     */
    function descreverErro(error) {
        const status = Number.isFinite(error?.status) ? error.status : 0;
        const codigo = typeof error?.code === "string" ? error.code : "";
        const mensagem = typeof error?.message === "string" ? error.message : "";
        const rede = /failed to fetch|networkerror|network request failed|load failed/i.test(mensagem);

        return { status, codigo, mensagem, rede: rede || (!status && !!mensagem) };
    }

    return Object.freeze({
        NIVEIS,
        PERMISSOES_PAGINA,
        ROTULOS_PAPEL,
        PAPEIS,

        papelDe,
        nomeDe,
        temNivel,
        temPapel,
        permitido,
        descreverErro,

        /**
         * Login com e-mail e senha.
         * @returns {Promise<{ user: object|null, error: Error|null }>}
         */
        async signIn(email, senha) {
            // ATENÇÃO: a API do Supabase espera a chave "password". Passar
            // "senha" faz o SDK montar o corpo SEM o campo password, e o
            // GoTrue responde 400 invalid_credentials — ou seja, "E-mail ou
            // senha inválidos." mesmo com a senha correta.
            const { data, error } = await auth().signInWithPassword({ email, password: senha });
            return { user: data?.user ?? null, error };
        },

        /**
         * Encerra a sessão.
         * @param {"local"|"global"|"others"} scope "local" = só este navegador (padrão do painel)
         */
        async signOut(scope = "local") {
            const { error } = await auth().signOut({ scope });
            return { error };
        },

        /**
         * Sessão salva localmente (rápido, sem rede).
         * NÃO usar sozinho para autorizar: o token pode estar revogado.
         */
        async getSession() {
            const { data, error } = await auth().getSession();
            return { session: data?.session ?? null, error };
        },

        /** Valida o token no servidor do Supabase e devolve o usuário. */
        async getUser() {
            const { data, error } = await auth().getUser();
            return { user: data?.user ?? null, error };
        },

        /**
         * Observa mudanças de autenticação (login, logout, refresh de token).
         * @param {(event: string, session: object|null) => void} callback
         * @returns {() => void} função para cancelar a inscrição
         */
        onAuthChange(callback) {
            const { data } = auth().onAuthStateChange(callback);
            return () => data.subscription.unsubscribe();
        }
    });
})();
