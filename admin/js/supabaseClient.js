/*
 * Cria o cliente único do Supabase usado por todo o painel.
 *
 * Depende de (nesta ordem):
 *   1. SDK supabase-js (UMD) → window.supabase
 *   2. js/config.js         → SUPABASE_URL, SUPABASE_ANON_KEY
 *
 * A sessão fica guardada pelo próprio SDK (localStorage), como no site
 * público. Nenhum segredo do servidor é usado aqui.
 */
(function criarClienteSupabase() {
    "use strict";

    if (!window.supabase || typeof window.supabase.createClient !== "function") {
        throw new Error("[supabaseClient] SDK do Supabase não carregado. Verifique a tag <script> do supabase-js.");
    }

    if (typeof SUPABASE_URL !== "string" || typeof SUPABASE_ANON_KEY !== "string" || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
        throw new Error("[supabaseClient] Credenciais ausentes. Confira o arquivo js/config.js.");
    }

    window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false
        }
    });
})();
