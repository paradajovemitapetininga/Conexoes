// =============================================================================
// Edge Function: admin-usuarios
// -----------------------------------------------------------------------------
// Gerencia quem tem acesso ao painel administrativo do Conexões Polo 1.
//
// Por que uma Edge Function?
//   As operações auth.admin.* exigem a SERVICE_ROLE key, que ignora o RLS e dá
//   acesso total ao projeto. Ela NUNCA pode ir para o navegador. Esta função
//   roda no servidor do Supabase, onde a chave já existe como variável de
//   ambiente.
//
// Segurança
//   • Somente um "administrador" autenticado pode gerenciar administradores.
//   • A exceção é o BOOTSTRAP: o primeiro administrador pode ser criado com o
//     segredo ADMIN_SETUP_TOKEN (definido como Secret da Edge Function).
//     Depois do primeiro cadastro, remova o segredo — a criação de contas
//     volta a exigir um administrador autenticado.
//   • O papel fica em app_metadata (só o servidor altera); o nome em
//     user_metadata.
//   • O administrador não pode desativar, rebaixar nem excluir a própria conta.
//   • O sistema não permite ficar sem nenhum administrador ativo.
//   • Toda operação exige a senha do administrador que está executando
//     (campo `senha_admin`), conferida no servidor. O campo `senha` é sempre
//     a senha NOVA do usuário que está sendo gerenciado.
//
// Variáveis de ambiente
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (automáticas)
//   ADMIN_SETUP_TOKEN  segredo opcional para o cadastro inicial
//   ALLOWED_ORIGIN     origem de produção autorizada no CORS. Padrão: domínio público.
//
// Deploy: Supabase → Edge Functions → admin-usuarios → Deploy.
// =============================================================================

import { createClient, type User } from "npm:@supabase/supabase-js@2.118.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SETUP_TOKEN = Deno.env.get("ADMIN_SETUP_TOKEN") ?? "";
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN")?.trim()
  || "https://conexoes-polo1.vercel.app";
const ORIGENS_PERMITIDAS = new Set([
  ALLOWED_ORIGIN,
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

const PAPEIS = ["administrador", "editor", "leitor"] as const;
const NIVEIS: Record<string, number> = { leitor: 1, editor: 2, administrador: 3 };
type Papel = typeof PAPEIS[number];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PER_PAGE = 50;
const BAN_INATIVO = "876000h"; // ~100 anos: desativado até reativar

function corsHeaders(req: Request): Record<string, string> {
  const origem = req.headers.get("Origin") ?? "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (ORIGENS_PERMITIDAS.has(origem)) headers["Access-Control-Allow-Origin"] = origem;
  return headers;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public codigo?: string) {
    super(message);
  }
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function papelDoUsuario(user: User): string {
  const papel = (user.app_metadata as { papel?: string } | undefined)?.papel;
  return typeof papel === "string" ? papel : "";
}

function exigirPapel(papel: string, minimo: Papel): void {
  if (!PAPEIS.includes(papel as Papel) || (NIVEIS[papel] ?? 0) < NIVEIS[minimo]) {
    throw new HttpError(403, "Você não tem permissão para gerenciar administradores.", "permissao_negada");
  }
}

async function requireCaller(req: Request): Promise<{ user: User | null; viaSetup: boolean }> {
  const authorization = req.headers.get("Authorization");
  const bootstrap = req.headers.get("x-admin-setup-token");

  // Caminho de bootstrap: só vale com o segredo correto e apenas enquanto ele
  // estiver configurado na Edge Function.
  if (bootstrap && SETUP_TOKEN && bootstrap === SETUP_TOKEN) {
    return { user: null, viaSetup: true };
  }

  if (!authorization?.startsWith("Bearer ")) {
    throw new HttpError(401, "Sessão não informada. Entre novamente no painel.");
  }

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.getUser(authorization.slice("Bearer ".length));
  if (error || !data.user) {
    throw new HttpError(401, "Sua sessão expirou. Entre novamente no painel.");
  }

  return { user: data.user, viaSetup: false };
}

function requireId(id: unknown): string {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new HttpError(400, "Usuário inválido.");
  }
  return id;
}

function validarEntrada(entrada: Record<string, unknown>, { senhaObrigatoria }: { senhaObrigatoria: boolean }) {
  const nome = typeof entrada.nome === "string" ? entrada.nome.trim() : "";
  const email = typeof entrada.email === "string" ? entrada.email.trim().toLowerCase() : "";
  const senha = typeof entrada.senha === "string" ? entrada.senha : "";
  const papel = entrada.papel;
  const status = entrada.status;

  if (nome.length < 2 || nome.length > 100) {
    throw new HttpError(400, "Nome deve ter entre 2 e 100 caracteres.");
  }
  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, "Informe um e-mail válido.");
  }
  if (senhaObrigatoria && !senha) {
    throw new HttpError(400, "A senha é obrigatória para novos acessos.");
  }
  if (senha && senha.length < MIN_PASSWORD) {
    throw new HttpError(400, `A senha deve ter ao menos ${MIN_PASSWORD} caracteres.`);
  }
  if (!PAPEIS.includes(papel as Papel)) {
    throw new HttpError(400, "Papel inválido. Use administrador, editor ou leitor.");
  }
  if (status !== "ativo" && status !== "inativo") {
    throw new HttpError(400, "Situação inválida.");
  }

  return { nome, email, senha, papel: papel as Papel, status };
}

function paraUsuario(user: User) {
  const bannedUntil = (user as User & { banned_until?: string }).banned_until;
  const inativo = bannedUntil ? new Date(bannedUntil) > new Date() : false;

  return {
    id: user.id,
    nome: (user.user_metadata?.nome as string) ?? "",
    email: user.email ?? "",
    papel: typeof user.app_metadata?.papel === "string" ? user.app_metadata.papel : "",
    status: inativo ? "inativo" : "ativo",
    criado_em: user.created_at,
    ultimo_acesso: user.last_sign_in_at ?? null,
  };
}

function traduzirErroAuth(error: { message?: string; status?: number; code?: string }): never {
  if (error.code === "email_exists" || /already been registered|already exists/i.test(error.message ?? "")) {
    throw new HttpError(409, "Já existe um usuário com este e-mail.", "email_duplicado");
  }
  if (error.code === "weak_password") {
    throw new HttpError(400, "Senha fraca. Use uma senha mais forte.", "senha_fraca");
  }
  if (error.status === 404 || error.code === "user_not_found") {
    throw new HttpError(404, "Usuário não encontrado.", "usuario_inexistente");
  }
  console.error("[admin-usuarios] erro do Auth:", error);
  throw new HttpError(500, "Erro ao processar a solicitação.");
}

async function contarAdministradoresAtivos(exceto?: string): Promise<number> {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) traduzirErroAuth(error);

  return (data.users ?? []).filter((user: User) => {
    if (exceto && user.id === exceto) return false;
    const papel = (user.app_metadata?.papel as string) ?? "";
    const bannedUntil = (user as User & { banned_until?: string }).banned_until;
    const inativo = bannedUntil ? new Date(bannedUntil) > new Date() : false;
    return papel === "administrador" && !inativo;
  }).length;
}

// ---------------------------------------------------------------------------
// Confirmação de senha do administrador (server-side)
// ---------------------------------------------------------------------------
// Assim como em admin-ops, toda alteração exige que o administrador redigite
// a própria senha. O campo `senha_admin` é a senha do ADMINISTRADOR que está
// operando; o campo `senha` continua sendo a senha NOVA do usuário criado.
async function confirmarSenhaAdmin(caller: User, senha: string): Promise<void> {
  if (!senha) {
    throw new HttpError(400, "Confirme a sua senha para continuar.", "confirmacao_ausente");
  }

  const resposta = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: caller.email ?? "", password: senha }),
  });

  if (!resposta.ok) {
    throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
  }

  const dados = await resposta.json() as { access_token?: string; user?: { id?: string } };
  if (dados.user?.id !== caller.id) {
    throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
  }

  // Fecha a sessão temporária criada só para conferir a senha.
  if (dados.access_token) {
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: `Bearer ${dados.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ scope: "local" }),
    }).catch(() => { /* a sessão temporária expira sozinha */ });
  }
}

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------
async function listar(params: Record<string, unknown>) {
  const pagina = Math.max(1, Number.parseInt(String(params.pagina ?? 1), 10) || 1);
  const porPagina = Math.min(MAX_PER_PAGE, Math.max(1, Number.parseInt(String(params.porPagina ?? 20), 10) || 20));

  const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: porPagina });
  if (error) traduzirErroAuth(error);

  const total = (data as { total?: number }).total ?? data.users.length;
  return {
    itens: data.users.map(paraUsuario),
    total,
    pagina,
    porPagina,
    total_administradores: await contarAdministradoresAtivos(),
  };
}

async function criar(params: Record<string, unknown>, viaSetup: boolean, caller: User | null) {
  if (!viaSetup && caller) {
    await confirmarSenhaAdmin(caller, String(params.senha_admin ?? ""));
  }
  const dados = validarEntrada(params, { senhaObrigatoria: true });

  // No bootstrap só é permitido criar o primeiro administrador.
  if (viaSetup) {
    const existentes = await contarAdministradoresAtivos();
    if (existentes > 0) {
      throw new HttpError(
        403,
        "Já existe um administrador. Remova o segredo ADMIN_SETUP_TOKEN e faça o cadastro por um administrador autenticado.",
        "bootstrap_encerrado",
      );
    }
    dados.papel = "administrador";
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: dados.email,
    password: dados.senha,
    email_confirm: true,
    user_metadata: { nome: dados.nome },
    app_metadata: { papel: dados.papel },
    ban_duration: dados.status === "inativo" ? BAN_INATIVO : "none",
  });
  if (error) traduzirErroAuth(error);

  return paraUsuario(data.user);
}

async function atualizar(params: Record<string, unknown>, caller: User | null) {
  if (caller) {
    await confirmarSenhaAdmin(caller, String(params.senha_admin ?? ""));
  }
  const id = requireId(params.id);
  const dados = validarEntrada(params, { senhaObrigatoria: false });

  const { data: alvo, error: erroAlvo } = await admin.auth.admin.getUserById(id);
  if (erroAlvo) traduzirErroAuth(erroAlvo);

  const papelAtual = typeof alvo.user.app_metadata?.papel === "string"
    ? alvo.user.app_metadata.papel
    : "";

  if (caller && id === caller.id && (dados.status === "inativo" || dados.papel !== "administrador")) {
    throw new HttpError(400, "Você não pode desativar nem rebaixar a sua própria conta.");
  }

  // Não deixar o sistema sem nenhum administrador ativo.
  if (papelAtual === "administrador" && (dados.papel !== "administrador" || dados.status === "inativo")) {
    const restantes = await contarAdministradoresAtivos(id);
    if (restantes === 0) {
      throw new HttpError(400, "É preciso manter ao menos um administrador ativo.", "sem_administradores");
    }
  }

  const atributos: Record<string, unknown> = {
    email: dados.email,
    email_confirm: true,
    user_metadata: { nome: dados.nome },
    app_metadata: { papel: dados.papel },
    ban_duration: dados.status === "inativo" ? BAN_INATIVO : "none",
  };
  if (dados.senha) atributos.password = dados.senha;

  const { data, error } = await admin.auth.admin.updateUserById(id, atributos);
  if (error) traduzirErroAuth(error);

  return paraUsuario(data.user);
}

async function excluir(params: Record<string, unknown>, caller: User | null) {
  if (caller) {
    await confirmarSenhaAdmin(caller, String(params.senha_admin ?? ""));
  }
  const id = requireId(params.id);

  if (caller && id === caller.id) {
    throw new HttpError(400, "Você não pode excluir a sua própria conta.");
  }

  const { data: alvo, error: erroAlvo } = await admin.auth.admin.getUserById(id);
  if (erroAlvo) traduzirErroAuth(erroAlvo);

  if ((alvo.user.app_metadata?.papel as string) === "administrador") {
    const restantes = await contarAdministradoresAtivos(id);
    if (restantes === 0) {
      throw new HttpError(400, "É preciso manter ao menos um administrador ativo.", "sem_administradores");
    }
  }

  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) traduzirErroAuth(error);

  return { id };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { erro: "Método não permitido." }, 405);
  }

  try {
    const { user, viaSetup } = await requireCaller(req);
    let corpo: Record<string, unknown>;
    try {
      corpo = await req.json();
    } catch {
      throw new HttpError(400, "Requisição inválida.");
    }

    const { acao, ...params } = corpo;
    if (viaSetup && acao !== "criar") {
      throw new HttpError(403, "O segredo de bootstrap só pode criar o primeiro administrador.", "bootstrap_acao_invalida");
    }
    if (!viaSetup) {
      exigirPapel(papelDoUsuario(user!), "administrador");
    }

    switch (acao) {
      case "listar":
        return json(req, { ok: true, dados: await listar(params) });
      case "criar":
        return json(req, { ok: true, dados: await criar(params, viaSetup, user) }, 201);
      case "atualizar":
        return json(req, { ok: true, dados: await atualizar(params, user) });
      case "excluir":
        return json(req, { ok: true, dados: await excluir(params, user) });
      default:
        throw new HttpError(400, "Operação inválida.");
    }
  } catch (error) {
    if (error instanceof HttpError) {
      return json(req, { erro: error.message, codigo: error.codigo ?? null }, error.status);
    }
    console.error("[admin-usuarios] erro inesperado:", error);
    return json(req, { erro: "Erro interno.", codigo: null }, 500);
  }
});
