/*
 * Camada de acesso ao Supabase Auth + regras de papel do painel.
 *
 * Não manipula DOM: apenas devolve dados ou erros normalizados.
 * As chaves internas são contrato com JWT/RLS/Edge Functions; os rótulos
 * abaixo são somente a apresentação em português.
 */
const authService = (function () {
    "use strict";

    const NIVEIS = Object.freeze({
        leitor: 1,
        editor: 2,
        administrador: 3
    });

    // Páginas restritas; todas as demais aceitam qualquer papel válido.
    const PERMISSOES_PAGINA = Object.freeze({
        "administradores.html": "administrador",
        "historico.html": "editor",
        "mural.html": "editor"
    });

    const ROTULOS_PAPEL = Object.freeze({
        administrador: "Administrador",
        editor: "Operador",
        leitor: "Usuário"
    });

    const ROTULOS_PAPEL_PLURAL = Object.freeze(Object.fromEntries(
        Object.entries(ROTULOS_PAPEL).map(([papel, rotulo]) => [
            papel,
            rotulo.endsWith("r") ? `${rotulo}es` : `${rotulo}s`
        ])
    ));

    const PAPEIS = Object.freeze(Object.keys(NIVEIS));

    const auth = () => window.supabaseClient.auth;

    /** Papel do usuário exclusivamente a partir de app_metadata. */
    function papelDe(user) {
        const papel = user?.app_metadata?.papel;
        return typeof papel === "string" ? papel : "";
    }

    /** Nome legível do usuário (user_metadata.nome é apenas dado de exibição). */
    function nomeDe(user) {
        const nome = user?.user_metadata?.nome;
        return (typeof nome === "string" && nome.trim()) || user?.email || "Usuário";
    }

    function temNivel(papel, minimo) {
        return (NIVEIS[papel] ?? 0) >= (NIVEIS[minimo] ?? Number.MAX_SAFE_INTEGER);
    }

    function temPapel(papel) {
        return typeof papel === "string" && Object.prototype.hasOwnProperty.call(NIVEIS, papel);
    }

    /** Sem perfil válido, nenhuma página é permitida. */
    function permitido(pagina, papel) {
        if (!temPapel(papel)) return false;
        const minimo = PERMISSOES_PAGINA[pagina];
        return minimo ? temNivel(papel, minimo) : true;
    }

    /** Normaliza os dados para diagnóstico sem expor a mensagem bruta à interface. */
    function descreverErro(error) {
        const status = Number.isFinite(error?.status) ? error.status : 0;
        const codigo = typeof error?.code === "string" ? error.code : "";
        const mensagem = typeof error?.message === "string" ? error.message : "";
        const nome = typeof error?.name === "string" ? error.name : "";
        const rede = /failed to fetch|networkerror|network request failed|load failed|fetch failed|internetdisconnected/i.test(mensagem)
            || /^(networkerror|fetcherror)$/i.test(nome);

        return { status, codigo, mensagem, rede };
    }

    return Object.freeze({
        NIVEIS,
        PERMISSOES_PAGINA,
        ROTULOS_PAPEL,
        ROTULOS_PAPEL_PLURAL,
        PAPEIS,
        papelDe,
        nomeDe,
        temNivel,
        temPapel,
        permitido,
        descreverErro,

        async signIn(email, senha) {
            const { data, error } = await auth().signInWithPassword({
                email: String(email ?? "").trim().toLowerCase(),
                password: senha
            });
            return { user: data?.user ?? null, error };
        },

        async solicitarRecuperacao(email, redirectTo) {
            const { error } = await auth().resetPasswordForEmail(
                String(email ?? "").trim().toLowerCase(),
                { redirectTo }
            );
            return { error };
        },

        async definirNovaSenha(senha) {
            const { data, error } = await auth().updateUser({ password: senha });
            return { user: data?.user ?? null, error };
        },

        async instalarSessaoRecuperacao(accessToken, refreshToken) {
            const { data, error } = await auth().setSession({
                access_token: accessToken,
                refresh_token: refreshToken
            });
            return { session: data?.session ?? null, error };
        },

        async trocarCodigoRecuperacao(code) {
            const { data, error } = await auth().exchangeCodeForSession(code);
            return { session: data?.session ?? null, error };
        },

        async signOut(scope = "local") {
            const { error } = await auth().signOut({ scope });
            return { error };
        },

        /** Sessão local, sem rede; não usar isoladamente para validar autorização. */
        async getSession() {
            const { data, error } = await auth().getSession();
            return { session: data?.session ?? null, error };
        },

        async getUser() {
            const { data, error } = await auth().getUser();
            return { user: data?.user ?? null, error };
        },

        onAuthChange(callback) {
            const { data } = auth().onAuthStateChange(callback);
            return () => data.subscription.unsubscribe();
        }
    });
})();
