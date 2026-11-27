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

    /** true quando o papel pode abrir a página informada. */
    function permitido(pagina, papel) {
        const minimo = PERMISSOES_PAGINA[pagina];
        return minimo ? temNivel(papel, minimo) : true;
    }

    return Object.freeze({
        NIVEIS,
        PERMISSOES_PAGINA,
        ROTULOS_PAPEL,

        papelDe,
        nomeDe,
        temNivel,
        permitido,

        /**
         * Login com e-mail e senha.
         * @returns {Promise<{ user: object|null, error: Error|null }>}
         */
        async signIn(email, senha) {
            const { data, error } = await auth().signInWithPassword({ email, senha });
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
