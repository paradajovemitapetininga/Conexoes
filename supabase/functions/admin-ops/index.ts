// =============================================================================
// Edge Function: admin-ops
// -----------------------------------------------------------------------------
// Operações administrativas do Conexões Polo 1 (cursos, horários, categorias,
// professores) com CONFIRMAÇÃO DE SENHA obrigatória.
//
// Fluxo de uma alteração
//   1. O navegador envia { acao, senha, dados } com o token do administrador.
//   2. A função valida o token (auth.getUser) e o papel (app_metadata.papel).
//   3. A senha é conferida NO SERVIDOR: chamamos o grant "password" do GoTrue
//      e comparamos o id do usuário retornado com o id do administrador
//      autenticado. Se a senha estiver errada, nada acontece.
//      A senha NUNCA é gravada em log, banco, localStorage ou resposta.
//   4. A função emite um token de uso único (SHA-256) guardado em
//      admin_confirmacoes, válido por 5 minutos.
//   5. A função chama public.admin_executar() com o JWT do próprio
//      administrador. A função do banco confere o papel, consome o token,
//      aplica a alteração e grava o histórico.
//
// Por que a senha não é conferida direto no banco
//   O Postgres não guarda hashes de senha do Supabase Auth de forma que uma
//   consulta SQL possa verificá-las. A verificação é feita pelo serviço de
//   autenticação (GoTrue), e só depois o banco libera a operação.
//
// Variáveis de ambiente (Supabase já provides SUPABASE_URL,
// SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY):
//   ALLOWED_ORIGIN   origem de produção autorizada no CORS. Padrão: domínio público.
//
// Deploy: Supabase → Edge Functions → admin-ops → Deploy.
//         "Verify JWT" ligado (o padrão da plataforma).
// =============================================================================

import { createClient, type User } from "npm:@supabase/supabase-js@2.118.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN")?.trim()
  || "https://conexoes-polo1.vercel.app";
const ORIGENS_PERMITIDAS = new Set([
  ALLOWED_ORIGIN,
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);
const PAPEIS = ["administrador", "editor", "leitor"] as const;
const NIVEIS: Record<string, number> = { leitor: 1, editor: 2, administrador: 3 };

const VALIDADE_TOKEN_MINUTOS = 5;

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

/** Traduz os códigos de erro do banco para mensagens claras em português. */
const MENSAGENS: Record<string, string> = {
  permissao_negada: "Você não tem permissão para executar esta operação.",
  confirmacao_ausente: "Confirme a sua senha para continuar.",
  confirmacao_invalida: "A confirmação expirou. Confirme a senha novamente.",
  nome_invalido: "Informe um nome válido (até 120 caracteres).",
  id_invalido: "Registro inválido.",
  categoria_invalida: "Selecione uma categoria válida.",
  titulo_invalido: "Informe um título válido para o comunicado.",
  resumo_invalido: "Informe um resumo válido para o comunicado.",
  conteudo_invalido: "Informe o conteúdo completo do comunicado.",
  classificacao_invalida: "Selecione uma classificação visual válida.",
  status_invalido: "A situação da publicação não é válida.",
  periodo_invalido: "A expiração não pode ser anterior à data de publicação.",
  oficina_invalida: "Selecione um curso válido.",
  professor_invalido: "Selecione um professor válido.",
  dia_invalido: "Selecione um dia da semana válido.",
  horario_invalido: "Informe um horário válido (o fim deve ser depois do início).",
  registro_inexistente: "Este registro não existe mais.",
  curso_com_horarios: "Exclua ou arquive os horários deste curso antes de excluí-lo.",
  professor_em_uso: "Este professor está ligado a horários ativos. Arquive os horários antes.",
  categoria_em_uso: "Esta categoria está em uso por cursos ativos. Arquive os cursos antes.",
  acao_invalida: "Operação desconhecida.",
};

/* Erros que chegam sem "hint": o banco devolve só o código SQL (por
   exemplo 23505, quando o nome do curso já existe). Sem esta tabela o
   painel mostraria "Não foi possível concluir a operação" e o
   administrador não saberia o que corrigir. */
const MENSAGENS_POR_CODIGO: Record<string, { mensagem: string; status: number }> = {
  "23505": { mensagem: "Já existe um registro com este nome. Escolha outro.", status: 409 },
  "23503": { mensagem: "Este registro está em uso e não pode ser alterado agora.", status: 409 },
  "22P02": { mensagem: "Um dos valores enviados tem formato inválido.", status: 400 },
  "22023": { mensagem: "Dados inválidos. Revise o formulário e tente de novo.", status: 400 },
  "23514": { mensagem: "Este registro já existe.", status: 409 },
};

function traduzirErro(error: unknown): HttpError {
  const codigo = (error as { hint?: string | null; code?: string }).hint
    ?? (error as { code?: string }).code
    ?? "";
  const mensagem = MENSAGENS[codigo];

  if (mensagem) {
    // 42501 (permissão) e P0002 (inexistente) mantêm o status do banco.
    const status = codigo === "permissao_negada" ? 403
      : codigo === "registro_inexistente" ? 404
      : 400;
    return new HttpError(status, mensagem, codigo);
  }

  const porCodigo = MENSAGENS_POR_CODIGO[codigo];
  if (porCodigo) {
    return new HttpError(porCodigo.status, porCodigo.mensagem, codigo);
  }

  console.error("[admin-ops] erro inesperado:", error);
  return new HttpError(500, "Não foi possível concluir a operação. Tente novamente.");
}

// ---------------------------------------------------------------------------
// Autenticação de quem chama
// ---------------------------------------------------------------------------
async function requireCaller(req: Request): Promise<{ user: User; token: string }> {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new HttpError(401, "Sessão não informada. Entre novamente no painel.");
  }

  const token = authorization.slice("Bearer ".length);
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    throw new HttpError(401, "Sua sessão expirou. Entre novamente no painel.");
  }

  return { user: data.user, token };
}

function papelDoUsuario(user: User): string {
  const papel = (user.app_metadata as { papel?: string } | undefined)?.papel;
  return typeof papel === "string" ? papel : "";
}

function exigeEscopo(papel: string, minimo: "editor" | "administrador"): void {
  if (!PAPEIS.includes(papel as typeof PAPEIS[number]) || (NIVEIS[papel] ?? 0) < NIVEIS[minimo]) {
    throw new HttpError(403, "Você não tem permissão para executar esta operação.", "permissao_negada");
  }
}

// ---------------------------------------------------------------------------
// Confirmação de senha (server-side)
// ---------------------------------------------------------------------------
async function confirmarSenha(email: string, senha: string, callerId: string): Promise<void> {
  if (!senha) {
    throw new HttpError(400, "Informe a sua senha para confirmar a operação.", "confirmacao_ausente");
  }

  // Grant "password" do GoTrue: valida e-mail + senha no servidor.
  const resposta = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password: senha }),
  });

  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({})) as { error_description?: string; msg?: string };
    const descricao = corpo.error_description ?? corpo.msg ?? "";
    if (/mfa|multi-factor|second factor/i.test(descricao)) {
      throw new HttpError(400, "Esta conta usa verificação em duas etapas. Confirme a senha no aplicativo de autenticação antes de continuar.");
    }
    throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
  }

  const dados = await resposta.json() as { access_token?: string; user?: { id?: string } };

  // A senha precisa ser a do administrador autenticado, não a de outra conta.
  if (dados.user?.id !== callerId) {
    throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
  }

  // NÃO fechamos a sessão usada para conferir a senha.
  //
  // Por quê: o grant "password" devolve a sessão do próprio usuário, e o
  // logout do GoTrue acaba derrubando junto a sessão que o painel está
  // usando. Com o logout aqui, o administrador era desconectado depois de
  // CADA operação do painel — a conta continuava válida, mas a sessão do
  // navegador morria (GET /auth/v1/user respondia 403).
  // A sessão da conferência expira sozinha pelo tempo de vida padrão.
}

async function sha256Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
    const { user, token } = await requireCaller(req);
    const papel = papelDoUsuario(user);
    exigeEscopo(papel, "editor");

    let corpo: Record<string, unknown>;
    try {
      corpo = await req.json();
    } catch {
      throw new HttpError(400, "Requisição inválida.");
    }

    const acao = String(corpo.acao ?? "");
    const senha = String(corpo.senha ?? "");
    const dados = (corpo.dados ?? {}) as Record<string, unknown>;

    if (!acao) {
      throw new HttpError(400, "Informe a operação a realizar.");
    }

    // 1) Confirmação de senha no servidor.
    await confirmarSenha(user.email ?? "", senha, user.id);

    // 2) Token de uso único.
    const tokenCru = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
    const tokenHash = await sha256Hex(tokenCru);
    const expiraEm = new Date(Date.now() + VALIDADE_TOKEN_MINUTOS * 60 * 1000).toISOString();

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let caminhosAnexosExcluidos: string[] = [];
    if (acao === "excluir_publicacao") {
      const publicacaoId = String(dados.id ?? "");
      const { data: anexos, error: erroAnexos } = await admin
        .from("mural_anexos")
        .select("storage_path")
        .eq("publicacao_id", publicacaoId);
      if (erroAnexos) {
        console.error("[admin-ops] não foi possível capturar caminhos dos anexos antes da exclusão:", erroAnexos);
        throw new HttpError(500, "Não foi possível preparar a exclusão dos anexos.");
      }
      caminhosAnexosExcluidos = (anexos ?? [])
        .map((anexo: { storage_path?: string | null }) => String(anexo.storage_path ?? ""))
        .filter((caminho: string) => caminho.length > 0);
      console.info("[admin-ops] caminhos de anexos capturados para exclusão:", {
        publicacao_id: publicacaoId,
        storage_paths: caminhosAnexosExcluidos,
      });
    }

    const { error: erroToken } = await admin
      .from("admin_confirmacoes")
      .insert({ usuario_id: user.id, token_hash: tokenHash, expira_em: expiraEm });

    if (erroToken) {
      console.error("[admin-ops] falha ao registrar a confirmação:", erroToken);
      throw new HttpError(500, "Não foi possível confirmar a operação. Tente novamente.");
    }

    // 3) Operação no banco, com o JWT do administrador (a função do banco
    //    confere o papel e consome o token).
    const clienteDoUsuario = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await clienteDoUsuario.rpc("admin_executar", {
      p_token_hash: tokenHash,
      p_acao: acao,
      p_dados: dados,
    });

    if (error) {
      throw traduzirErro(error);
    }

    if (acao === "excluir_publicacao" && caminhosAnexosExcluidos.length > 0) {
      const { error: erroStorage } = await admin.storage
        .from("mural-anexos")
        .remove(caminhosAnexosExcluidos);
      if (erroStorage) {
        // A publicação e os metadados já foram excluídos; estes caminhos ficam
        // no log do servidor para permitir a limpeza manual posterior.
        console.error("[admin-ops] falha Storage delete; limpeza posterior necessária:", {
          bucket: "mural-anexos",
          publicacao_id: String(dados.id ?? ""),
          storage_paths: caminhosAnexosExcluidos,
          error: erroStorage,
        });
      }
    }

    return json(req, { ok: true, dados: data });
  } catch (error) {
    if (error instanceof HttpError) {
      return json(req, { erro: error.message, codigo: error.codigo ?? null }, error.status);
    }
    console.error("[admin-ops] erro inesperado:", error);
    return json(req, { erro: "Erro interno.", codigo: null }, 500);
  }
});
