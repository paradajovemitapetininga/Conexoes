// Edge Function: admin-mural-anexos
// Operações editoriais sobre imagens no bucket privado mural-anexos.
// SERVICE_ROLE é usado somente no servidor e nunca é retornado ao cliente.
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
const BUCKET = "mural-anexos";
const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const PIXELS_MAXIMOS = 40_000_000;
const VALIDADE_TOKEN_MINUTOS = 5;
const VALIDADE_URL_SEGUNDOS = 300;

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

const MENSAGENS: Record<string, string> = {
  permissao_negada: "Você não tem permissão para executar esta operação.",
  confirmacao_ausente: "Confirme a sua senha para continuar.",
  confirmacao_invalida: "A confirmação expirou. Confirme a senha novamente.",
  registro_inexistente: "Este registro não existe mais.",
  id_invalido: "Identificador inválido.",
  acao_invalida: "Operação desconhecida.",
};
const MENSAGENS_POR_CODIGO: Record<string, { mensagem: string; status: number }> = {
  "23505": { mensagem: "Este anexo já existe.", status: 409 },
  "23503": { mensagem: "A publicação não existe mais.", status: 404 },
  "22P02": { mensagem: "Um dos valores enviados tem formato inválido.", status: 400 },
  "22023": { mensagem: "Dados inválidos. Revise e tente novamente.", status: 400 },
  "23514": { mensagem: "Os dados do arquivo não são válidos.", status: 400 },
};

function traduzirErro(error: unknown): HttpError {
  const objeto = error as { hint?: string | null; code?: string };
  const codigo = objeto?.hint ?? objeto?.code ?? "";
  if (MENSAGENS[codigo]) {
    const status = codigo === "permissao_negada" ? 403
      : codigo === "registro_inexistente" ? 404
      : 400;
    return new HttpError(status, MENSAGENS[codigo], codigo);
  }
  if (MENSAGENS_POR_CODIGO[codigo]) {
    const item = MENSAGENS_POR_CODIGO[codigo];
    return new HttpError(item.status, item.mensagem, codigo);
  }
  console.error("[admin-mural-anexos] erro RPC inesperado:", error);
  return new HttpError(500, "Não foi possível concluir a operação. Tente novamente.");
}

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
  if (error || !data.user) throw new HttpError(401, "Sua sessão expirou. Entre novamente no painel.");
  return { user: data.user, token };
}

function exigeEditor(papel: string): void {
  if (papel !== "editor" && papel !== "administrador") {
    throw new HttpError(403, "Você não tem permissão para executar esta operação.", "permissao_negada");
  }
}

async function confirmarSenha(email: string, senha: string, callerId: string): Promise<void> {
  if (!senha) throw new HttpError(400, "Informe a sua senha para confirmar a operação.", "confirmacao_ausente");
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
  const dados = await resposta.json() as { user?: { id?: string } };
  if (dados.user?.id !== callerId) throw new HttpError(401, "Senha incorreta. Confira e tente novamente.", "senha_incorreta");
}

async function executarComoUsuario(
  userToken: string,
  userId: string,
  acao: "adicionar_anexo_mural" | "remover_anexo_mural",
  dados: Record<string, unknown>,
): Promise<unknown> {
  const tokenCru = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tokenCru));
  const tokenHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const expiraEm = new Date(Date.now() + VALIDADE_TOKEN_MINUTOS * 60_000).toISOString();
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: erroToken } = await admin.from("admin_confirmacoes").insert({
    usuario_id: userId,
    token_hash: tokenHash,
    expira_em: expiraEm,
  });
  if (erroToken) {
    console.error("[admin-mural-anexos] falha ao registrar confirmação:", erroToken);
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

function dimensoesAceitas(largura: number, altura: number): boolean {
  return Number.isInteger(largura) && Number.isInteger(altura)
    && largura > 0 && altura > 0 && largura <= 20_000 && altura <= 20_000
    && largura * altura <= PIXELS_MAXIMOS;
}

function validarJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8
    || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return false;
  let offset = 2;
  let encontrouFrame = false;
  let encontrouScan = false;
  let segmentos = 0;
  while (offset < bytes.length - 2 && segmentos < 10_000) {
    if (bytes[offset] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return false;
    const marcador = bytes[offset++];
    segmentos += 1;
    if (marcador === 0x00 || marcador === 0xd8 || marcador === 0xd9) return false;
    if (marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return false;
    const tamanho = (bytes[offset] << 8) | bytes[offset + 1];
    if (tamanho < 2 || offset + tamanho > bytes.length) return false;
    const inicioDados = offset + 2;
    const marcadoresFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    if (marcadoresFrame.has(marcador)) {
      if (tamanho < 11) return false;
      const altura = (bytes[inicioDados + 1] << 8) | bytes[inicioDados + 2];
      const largura = (bytes[inicioDados + 3] << 8) | bytes[inicioDados + 4];
      const componentes = bytes[inicioDados + 5];
      if (tamanho !== 8 + 3 * componentes || !dimensoesAceitas(largura, altura)) return false;
      encontrouFrame = true;
    }
    offset += tamanho;
    if (marcador === 0xda) {
      if (tamanho < 6 || !encontrouFrame) return false;
      encontrouScan = true;
      break;
    }
  }
  return encontrouScan && encontrouFrame;
}

function crc32(bytes: Uint8Array, inicio: number, fim: number): number {
  let crc = 0xffffffff;
  for (let i = inicio; i < fim; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validarPng(bytes: Uint8Array): boolean {
  const assinatura = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 45 || !assinatura.every((byte, i) => bytes[i] === byte)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let chunks = 0;
  let encontrouHeader = false;
  let encontrouDados = false;
  let encontrouFim = false;
  while (offset + 12 <= bytes.length && chunks < 10_000) {
    const tamanho = view.getUint32(offset, false);
    const fimDados = offset + 8 + tamanho;
    if (fimDados + 4 > bytes.length) return false;
    const tipo = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (!/^[A-Za-z]{4}$/.test(tipo)) return false;
    const crcDeclarado = view.getUint32(fimDados, false);
    if (crc32(bytes, offset + 4, fimDados) !== crcDeclarado) return false;
    if (chunks === 0) {
      if (tipo !== "IHDR" || tamanho !== 13) return false;
      const largura = view.getUint32(offset + 8, false);
      const altura = view.getUint32(offset + 12, false);
      const profundidade = bytes[offset + 16];
      const cor = bytes[offset + 17];
      const profundidadesPorCor: Record<number, number[]> = {
        0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
      };
      if (!dimensoesAceitas(largura, altura) || !profundidadesPorCor[cor]?.includes(profundidade)
        || bytes[offset + 18] !== 0 || bytes[offset + 19] !== 0 || bytes[offset + 20] > 1) return false;
      encontrouHeader = true;
    } else if (tipo === "IHDR") return false;
    if (tipo === "IDAT") encontrouDados = true;
    if (tipo === "IEND") {
      if (tamanho !== 0 || !encontrouDados) return false;
      offset = fimDados + 4;
      encontrouFim = true;
      break;
    }
    offset = fimDados + 4;
    chunks += 1;
  }
  return encontrouHeader && encontrouDados && encontrouFim && offset === bytes.length;
}

function validarWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 30 || new TextDecoder("latin1").decode(bytes.subarray(0, 4)) !== "RIFF"
    || new TextDecoder("latin1").decode(bytes.subarray(8, 12)) !== "WEBP") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) return false;
  let offset = 12;
  let chunks = 0;
  let encontrouImagem = false;
  let dimensoes: [number, number] | null = null;
  while (offset + 8 <= bytes.length && chunks < 10_000) {
    const tipo = new TextDecoder("latin1").decode(bytes.subarray(offset, offset + 4));
    const tamanho = view.getUint32(offset + 4, true);
    const inicio = offset + 8;
    const fim = inicio + tamanho;
    if (fim > bytes.length) return false;
    if (tipo === "VP8X") {
      if (tamanho !== 10) return false;
      const largura = 1 + bytes[inicio + 4] + (bytes[inicio + 5] << 8) + (bytes[inicio + 6] << 16);
      const altura = 1 + bytes[inicio + 7] + (bytes[inicio + 8] << 8) + (bytes[inicio + 9] << 16);
      dimensoes = [largura, altura];
    } else if (tipo === "VP8 ") {
      if (tamanho < 10 || bytes[inicio + 3] !== 0x9d || bytes[inicio + 4] !== 0x01 || bytes[inicio + 5] !== 0x2a) return false;
      const largura = (bytes[inicio + 6] | (bytes[inicio + 7] << 8)) & 0x3fff;
      const altura = (bytes[inicio + 8] | (bytes[inicio + 9] << 8)) & 0x3fff;
      if (!dimensoesAceitas(largura, altura)) return false;
      dimensoes ??= [largura, altura];
      encontrouImagem = true;
    } else if (tipo === "VP8L") {
      if (tamanho < 5 || bytes[inicio] !== 0x2f) return false;
      const largura = 1 + bytes[inicio + 1] + ((bytes[inicio + 2] & 0x3f) << 8);
      const altura = 1 + ((bytes[inicio + 2] >> 6) | (bytes[inicio + 3] << 2) | ((bytes[inicio + 4] & 0x0f) << 10));
      if (!dimensoesAceitas(largura, altura)) return false;
      dimensoes ??= [largura, altura];
      encontrouImagem = true;
    } else if (tipo === "ANMF") {
      if (tamanho < 16) return false;
      encontrouImagem = true;
    }
    offset = fim + (tamanho % 2);
    if (offset > bytes.length) return false;
    chunks += 1;
  }
  return offset === bytes.length && encontrouImagem && dimensoes !== null
    && dimensoesAceitas(dimensoes[0], dimensoes[1]);
}

function validarConteudoImagem(bytes: Uint8Array, tipo: string): boolean {
  if (tipo === "image/jpeg") return validarJpeg(bytes);
  if (tipo === "image/png") return validarPng(bytes);
  if (tipo === "image/webp") return validarWebp(bytes);
  return false;
}

function decodificarBase64(valor: unknown): Uint8Array {
  if (typeof valor !== "string" || !valor || valor.length > Math.ceil(TAMANHO_MAXIMO * 4 / 3) + 8) {
    throw new HttpError(400, "O arquivo enviado está vazio ou excede 5 MB.");
  }
  const limpo = valor.replace(/\s/g, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(limpo)) {
    throw new HttpError(400, "Conteúdo Base64 inválido.");
  }
  let binario: string;
  try {
    binario = atob(limpo);
  } catch {
    throw new HttpError(400, "Conteúdo Base64 inválido.");
  }
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  if (!bytes.length) throw new HttpError(400, "O arquivo enviado está vazio.");
  if (bytes.length > TAMANHO_MAXIMO) throw new HttpError(413, "A imagem passa de 5 MB. Escolha um arquivo menor.");
  return bytes;
}

function nomeOriginalSeguro(valor: unknown): string {
  if (typeof valor !== "string") throw new HttpError(400, "Informe o nome original do arquivo.");
  const nome = valor.replace(/\\/g, "/").split("/").pop()!
    .replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  if (!nome) throw new HttpError(400, "Informe o nome original do arquivo.");
  return nome;
}

function uuidValido(valor: unknown): valor is string {
  return typeof valor === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { erro: "Método não permitido." }, 405);

  try {
    const { user, token } = await requireCaller(req);
    const papel = (user.app_metadata as { papel?: string } | undefined)?.papel ?? "";
    exigeEditor(papel);

    let corpo: Record<string, unknown>;
    try {
      corpo = await req.json();
    } catch {
      throw new HttpError(400, "Requisição inválida.");
    }
    const acao = String(corpo.acao ?? "");
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (acao === "assinar") {
      // Leitura de prévia sem senha, permitida aos dois papéis editoriais já autorizados.
      const ids = corpo.anexo_ids;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || !ids.every(uuidValido)) {
        throw new HttpError(400, "Informe IDs de anexos válidos para a pré-visualização.", "id_invalido");
      }
      const idsUnicos = [...new Set(ids)];
      const { data: anexos, error } = await admin.from("mural_anexos")
        .select("id,storage_path")
        .in("id", idsUnicos);
      if (error) {
        console.error("[admin-mural-anexos] falha ao consultar anexos para preview:", error);
        throw new HttpError(500, "Não foi possível preparar a pré-visualização.");
      }
      if (!anexos || anexos.length !== idsUnicos.length) {
        throw new HttpError(404, "Um ou mais anexos não existem.", "registro_inexistente");
      }
      const assinados = await Promise.all(anexos.map(async (anexo: { id: string; storage_path: string }) => {
        const { data, error: erroAssinatura } = await admin.storage.from(BUCKET)
          .createSignedUrl(anexo.storage_path, VALIDADE_URL_SEGUNDOS);
        if (erroAssinatura || !data?.signedUrl) {
          console.error("[admin-mural-anexos] falha ao assinar preview:", erroAssinatura);
          throw new HttpError(500, "Não foi possível preparar a pré-visualização.");
        }
        return { id: anexo.id, url: data.signedUrl };
      }));
      return json(req, { ok: true, dados: { anexos: assinados, validade_segundos: VALIDADE_URL_SEGUNDOS } });
    }

    if (acao !== "enviar" && acao !== "remover") {
      throw new HttpError(400, "Operação desconhecida.", "acao_invalida");
    }
    await confirmarSenha(user.email ?? "", String(corpo.senha ?? ""), user.id);

    if (acao === "remover") {
      if (!uuidValido(corpo.anexo_id)) throw new HttpError(400, "Anexo inválido.", "id_invalido");
      const { data: anexo, error } = await admin.from("mural_anexos")
        .select("id,storage_path,nome_original,publicacao_id")
        .eq("id", corpo.anexo_id)
        .maybeSingle();
      if (error) {
        console.error("[admin-mural-anexos] falha ao ler anexo:", error);
        throw new HttpError(500, "Não foi possível ler o anexo.");
      }
      if (!anexo) throw new HttpError(404, "Este anexo não existe mais.", "registro_inexistente");

      // O RPC remove e audita os metadados antes do objeto Storage ser apagado.
      await executarComoUsuario(token, user.id, "remover_anexo_mural", { anexo_id: anexo.id });
      const { error: erroStorage } = await admin.storage.from(BUCKET).remove([anexo.storage_path]);
      if (erroStorage) {
        // O caminho está preservado no evento de auditoria anterior; limpeza pode
        // ser refeita por um operador com a chave server-side.
        console.error("[admin-mural-anexos] falha Storage delete; caminho recuperável em auditoria:", {
          bucket: BUCKET, storage_path: anexo.storage_path, error: erroStorage,
        });
      }
      return json(req, { ok: true, dados: { id: anexo.id, removido: true, storage_removido: !erroStorage } });
    }

    const arquivo = (corpo.arquivo ?? {}) as {
      nome_original?: unknown;
      tipo?: unknown;
      conteudo_base64?: unknown;
      alt_text?: unknown;
      ordem_exibicao?: unknown;
    };
    if (!uuidValido(corpo.publicacao_id)) throw new HttpError(400, "Publicação inválida.", "id_invalido");
    const nome = nomeOriginalSeguro(arquivo.nome_original);
    const bytes = decodificarBase64(arquivo.conteudo_base64);
    const formato = detectarFormato(bytes);
    if (!formato) throw new HttpError(415, "Formato não aceito. Use JPG, PNG ou WEBP.");
    if (arquivo.tipo !== formato.tipo) throw new HttpError(415, "O tipo declarado não corresponde ao conteúdo real da imagem.");
    if (!validarConteudoImagem(bytes, formato.tipo)) {
      throw new HttpError(415, "O arquivo não contém uma imagem válida ou excede o limite de dimensões.");
    }
    const altText = typeof arquivo.alt_text === "string" ? arquivo.alt_text.trim() : "";
    if (altText.length > 500) throw new HttpError(400, "O texto alternativo deve ter até 500 caracteres.");
    const ordem = arquivo.ordem_exibicao === undefined ? 0 : Number(arquivo.ordem_exibicao);
    if (!Number.isInteger(ordem) || ordem < -2147483648 || ordem > 2147483647) {
      throw new HttpError(400, "Ordem de exibição inválida.");
    }

    const { data: publicacao, error: erroPublicacao } = await admin.from("mural_publicacoes")
      .select("id")
      .eq("id", corpo.publicacao_id)
      .maybeSingle();
    if (erroPublicacao) {
      console.error("[admin-mural-anexos] falha ao verificar publicação:", erroPublicacao);
      throw new HttpError(500, "Não foi possível verificar a publicação.");
    }
    if (!publicacao) throw new HttpError(404, "Esta publicação não existe mais.", "registro_inexistente");

    const caminho = `${corpo.publicacao_id}/${crypto.randomUUID()}.${formato.extensao}`;
    const { error: erroUpload } = await admin.storage.from(BUCKET).upload(caminho, bytes, {
      contentType: formato.tipo,
      upsert: false,
    });
    if (erroUpload) {
      console.error("[admin-mural-anexos] falha ao gravar objeto privado:", erroUpload);
      throw new HttpError(500, "Não foi possível enviar a imagem. Tente novamente.");
    }

    try {
      const resultado = await executarComoUsuario(token, user.id, "adicionar_anexo_mural", {
        publicacao_id: corpo.publicacao_id,
        nome_original: nome,
        storage_path: caminho,
        mime_type: formato.tipo,
        alt_text: altText,
        ordem_exibicao: ordem,
      });
      return json(req, { ok: true, dados: resultado });
    } catch (erro) {
      const { error: erroCompensacao } = await admin.storage.from(BUCKET).remove([caminho]);
      if (erroCompensacao) {
        console.error("[admin-mural-anexos] compensação falhou; caminho órfão recuperável:", {
          bucket: BUCKET, storage_path: caminho, error: erroCompensacao,
        });
      }
      throw erro;
    }
  } catch (error) {
    if (error instanceof HttpError) {
      return json(req, { erro: error.message, codigo: error.codigo ?? null }, error.status);
    }
    console.error("[admin-mural-anexos] erro inesperado:", error);
    return json(req, { erro: "Erro interno.", codigo: null }, 500);
  }
});
