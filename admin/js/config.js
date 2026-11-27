/*
 * Configuração pública do painel administrativo do Conexões Polo 1.
 *
 * A chave abaixo é a "publishable key" do Supabase (o papel público do
 * projeto): ela pode — e deve — ficar no navegador. Ela só concede leitura
 * anônima do catálogo e acesso às políticas de RLS.
 *
 * A SERVICE_ROLE key NUNCA aparece aqui nem em qualquer outro arquivo do
 * painel: as escritas passam pelas Edge Functions (admin-ops / admin-usuarios),
 * que rodam no servidor com a chave privilegiada.
 */
const SUPABASE_URL = "https://cuameefomltdijuygzoy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu";
