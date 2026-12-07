// =============================================================================
// Edge Function: admin-midia
// -----------------------------------------------------------------------------
// Envio, troca e remoção da imagem de um curso.
//
// Por que uma Edge Function separada
//   A imagem é um arquivo: gravá-la exige uma chave com permissão de escrita
//   no Storage. Essa chave (SERVICE_ROLE) NUNCA vai para o navegador. O painel
//   envia o arquivo para esta função, que:
//     1. confere quem chamou (JWT) e o papel (administrador ou editor);
//     2. confere a senha do administrador (reautenticação);
//     3. confere o arquivo de verdade (tamanho e assinatura/magic bytes);
//     4. grava o arquivo no bucket catalogo-cursos;
//     5. atualiza o registro do curso (oficinas.imagem_path);
//     6. só então apaga a imagem anterior.
//
// A ordem importa
//   • O arquivo novo é gravado ANTES de o registro mudar. Se a gravação do
//     registro falhar, o arquivo novo é removido — não sobra arquivo órfão.
//   • A imagem anterior só é apagada DEPOIS de o registro apontar para a nova.
//     Se algo falhar no meio, o site continua mostrando a imagem antiga, que
//     ainda existe no bucket.
//
// Formatos aceitos: JPG/JPEG, PNG e WEBP. Tamanho máximo: 5 MB.
// O caminho guardado no banco é o caminho no bucket (nunca Base64).
//
// Contrato
//   POST { acao: 'enviar',  senha, curso_id, arquivo: { nome, tipo, conteudo_base64 } }
//   POST { acao: 'remover', senha, curso_id }
//   → { ok: true, dados: { imagem_path, imagem_url } }
//
// Variáveis de ambiente (o Supabase já provides SUPABASE_URL,
// SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY):
//   ALLOWED_ORIGIN   origem de produção autorizada no CORS. Padrão: domínio público.
//
// Deploy: Supabase → Edge Functions → admin-midia → Deploy.
//         "Verify JWT" ligado (o padrão da plataforma).
// =============================================================================

import { createClient, type User } from "npm:@supabase/supabase-js@2.118.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN")?.trim()
  || "https://conexoes-polo1.vercel.app";
const ORIGINS_PERMITIDAS = new Set([
  ALLOWED_ORIGIN,
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

const BUCKET = "catalogo-cursos";
const TAMANHO_MAXIMO = 5 * 1024 * 1024; // 5 MB
const VALIDADE_TOKEN_MINUTOS = 5;

function corsHeaders(req: Request): Record<string, string> {
  const origem = req.headers.get("Origin") ?? "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (ORIGINS_PERMITIDAS.has(origem)) headers["Access-Control-Allow-Origin"] = origem;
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
  registro_inexistente: "Este curso não existe mais.",
  id_invalido: "Curso inválido.",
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
    const status = codigo === "permissao_negada" ? 403
      : codigo === "registro_inexistente" ? 404
      : 400;
    return new HttpError(status, mensagem, codigo);
  }

  const porCodigo = MENSAGENS_POR_CODIGO[codigo];
  if (porCodigo) {
    return new HttpError(porCodigo.status, porCodigo.mensagem, codigo);
  }

  console.error("[admin-midia] erro inesperado:", error);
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

function exigeEscopo(papel: string): void {
  if (papel !== "administrador" && papel !== "editor") {
    throw new HttpError(403, "Você não tem permissão para executar esta operação.", "permissao_negada");
  }
}

// ---------------------------------------------------------------------------
// Confirmação de senha (mesmo modelo do admin-ops)
// ---------------------------------------------------------------------------
async function confirmarSenha(email: string, senha: string, callerId: string): Promise<void> {
  if (!senha) {
    throw new HttpError(400, "Informe a sua senha para confirmar a operação.", "confirmacao_ausente");
  }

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

  if (dados.user?.id !== callerId) {
    throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
  }

  // NÃO fechamos a sessão usada para conferir a senha.
  //
  // Por quê: o grant "password" devolve a sessão do próprio usuário, e o
  // logout do GoTrue acaba derrubando junto a sessão que o painel está
  // usando — o administrador seria desconectado depois de cada operação.
  // A sessão da conferência expira sozinha pelo tempo de vida padrão.
}

// ---------------------------------------------------------------------------
// Escrita no banco com o JWT do administrador (mesma porta do admin-ops)
// ---------------------------------------------------------------------------
async function executarComoUsuario(
  userToken: string,
  userId: string,
  acao: string,
  dados: Record<string, unknown>
): Promise<unknown> {
  const tokenCru = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tokenCru));
  const tokenHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const expiraEm = new Date(Date.now() + VALIDADE_TOKEN_MINUTOS * 60 * 1000).toISOString();

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: erroToken } = await admin
    .from("admin_confirmacoes")
    .insert({ usuario_id: userId, token_hash: tokenHash, expira_em: expiraEm });

  if (erroToken) {
    console.error("[admin-midia] falha ao registrar a confirmação:", erroToken);
    throw new HttpError(500, "Não foi possível confirmar a operação. Tente novamente.");
  }

  const clienteDoUsuario = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${userToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await clienteDoUsuario.rpc("admin_executar", {
    p_token_hash: tokenHash,
    p_acao: acao,
    p_dados: dados,
  });

  if (error) throw traduzirErro(error);

  return data;
}

// ---------------------------------------------------------------------------
// Conferência do arquivo (tamanho + assinatura de verdade)
// ---------------------------------------------------------------------------

/** Descobre o formato pelo cabeçalho do arquivo, não pela extensão. */
function detectarFormato(bytes: Uint8Array): { tipo: string; extensao: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { tipo: "image/jpeg", extensao: "jpg" };
  }

  const assinaturaPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && assinaturaPng.every((byte, i) => bytes[i] === byte)) {
    return { tipo: "image/png", extensao: "png" };
  }

  const cabecalho = new TextDecoder("latin1").decode(bytes.slice(0, 12));
  if (cabecalho.startsWith("RIFF") && cabecalho.slice(8, 12) === "WEBP") {
    return { tipo: "image/webp", extensao: "webp" };
  }

  return null;
}

function base64ParaBytes(base64: string): Uint8Array {
  const limpo = String(base64 || "")
    .replace(/^data:[^;]+;base64,/, "")
    .replace(/\s/g, "");
  const binario = atob(limpo);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function urlPublica(caminho: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${caminho}`;
}

function idDoCurso(valor: unknown): bigint {
  const texto = String(valor ?? "").trim();
  if (!/^\d+$/.test(texto)) {
    throw new HttpError(400, "Curso inválido.", "id_invalido");
  }
  return BigInt(texto);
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

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { user, token } = await requireCaller(req);
    const papel = (user.app_metadata as { papel?: string } | undefined)?.papel ?? "";
    exigeEscopo(papel);

    let corpo: Record<string, unknown>;
    try {
      corpo = await req.json();
    } catch {
      throw new HttpError(400, "Requisição inválida.");
    }

    const acao = String(corpo.acao ?? "");
    const senha = String(corpo.senha ?? "");
    const cursoId = idDoCurso(corpo.curso_id);

    if (acao !== "enviar" && acao !== "remover") {
      throw new HttpError(400, "Operação desconhecida.");
    }

    // O curso precisa existir antes de qualquer coisa.
    const { data: curso, error: erroCurso } = await admin
      .from("oficinas")
      .select("id,nome,imagem_path")
      .eq("id", cursoId.toString())
      .maybeSingle();

    if (erroCurso) {
      console.error("[admin-midia] erro ao ler o curso:", erroCurso);
      throw new HttpError(500, "Não foi possível ler o curso. Tente novamente.");
    }
    if (!curso) {
      throw new HttpError(404, "Este curso não existe mais.", "registro_inexistente");
    }

    // 1) Confirmação de senha no servidor.
    await confirmarSenha(user.email ?? "", senha, user.id);

    const caminhoAntigo = String(curso.imagem_path ?? "").trim();

    if (acao === "remover") {
      // Primeiro limpa o registro; só depois apaga o arquivo.
      await executarComoUsuario(token, user.id, "atualizar_curso", {
        id: Number(cursoId),
        imagem_path: "",
        motivo: "imagem removida",
      });

      if (caminhoAntigo) {
        const { error: erroRemove } = await admin.storage.from(BUCKET).remove([caminhoAntigo]);
        if (erroRemove) {
          // O registro já está limpo; sobrar o arquivo não quebra o site.
          console.error("[admin-midia] não foi possível apagar o arquivo:", erroRemove);
        }
      }

      return json(req, { ok: true, dados: { imagem_path: null, imagem_url: null } });
    }

    // --- Enviar -----------------------------------------------------------
    const arquivo = (corpo.arquivo ?? {}) as { nome?: string; tipo?: string; conteudo_base64?: string };
    const bytes = base64ParaBytes(arquivo.conteudo_base64 ?? "");

    if (!bytes.length) {
      throw new HttpError(400, "O arquivo enviado está vazio.");
    }
    if (bytes.length > TAMANHO_MAXIMO) {
      throw new HttpError(413, "A imagem passa de 5 MB. Escolha um arquivo menor.");
    }

    const formato = detectarFormato(bytes);
    if (!formato) {
      throw new HttpError(415, "Formato de imagem não aceito. Use JPG, PNG ou WEBP.");
    }

    // O nome do arquivo enviado pelo navegador não é usado no caminho:
    // o caminho é montado aqui, com um identificador único. Isso evita
    // travessia de diretório e nomes estranhos.
    const caminho = `cursos/${cursoId}/${crypto.randomUUID()}.${formato.extensao}`;

    const { error: erroUpload } = await admin.storage
      .from(BUCKET)
      .upload(caminho, bytes, { contentType: formato.tipo, upsert: false });

    if (erroUpload) {
      console.error("[admin-midia] falha ao gravar o arquivo:", erroUpload);
      throw new HttpError(500, "Não foi possível enviar a imagem. Tente novamente.");
    }

    try {
      await executarComoUsuario(token, user.id, "atualizar_curso", {
        id: Number(cursoId),
        imagem_path: caminho,
        motivo: "imagem enviada",
      });
    } catch (erro) {
      // O registro não mudou: remove o arquivo recém-enviado para não
      // deixar imagem órfã no bucket.
      await admin.storage.from(BUCKET).remove([caminho]).catch(() => { /* nada a fazer */ });
      throw erro;
    }

    // Registro já aponta para a imagem nova: agora a antiga pode sair.
    if (caminhoAntigo && caminhoAntigo !== caminho) {
      const { error: erroRemove } = await admin.storage.from(BUCKET).remove([caminhoAntigo]);
      if (erroRemove) {
        console.error("[admin-midia] não foi possível apagar a imagem anterior:", erroRemove);
      }
    }

    return json(req, {
      ok: true,
      dados: { imagem_path: caminho, imagem_url: urlPublica(caminho) },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return json(req, { erro: error.message, codigo: error.codigo ?? null }, error.status);
    }
    console.error("[admin-midia] erro inesperado:", error);
    return json(req, { erro: "Erro interno.", codigo: null }, 500);
  }
});
