// Edge Function: mural-publico-detalhe
// Leitura pública por chamada explícita de abertura do comunicado. Os objetos
// permanecem privados; nenhuma URL é emitida antes da validação do estado e
// das datas no servidor.
//
// O endpoint entrega apenas detalhes/anexos de comunicados publicados e válidos.
// O gateway não valida JWT porque o site usa uma publishable key não-JWT. Essa
// chave identifica o projeto, mas não é tratada como autorização; o controle de
// acesso real é a consulta do estado e do período de validade antes de assinar.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN")?.trim()
  || "https://conexoes-polo1.vercel.app";
const ORIGENS_PERMITIDAS = new Set([
  ALLOWED_ORIGIN,
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);
const BUCKET = "mural-anexos";
const URL_TTL_SEGUNDOS = 300;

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

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function uuidValido(valor: unknown): valor is string {
  return typeof valor === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { ok: false, erro: "Método não permitido." }, 405);

  // A publishable key é pública e serve ao gateway/identificação do projeto,
  // não como segredo. Ela pode não ser um JWT; não exija igualdade com a chave
  // anon legada nem dependa de uma sessão de usuário no navegador.
  if (!req.headers.get("apikey")) {
    return json(req, { ok: false, erro: "Chave pública ausente." }, 401);
  }

  let corpo: Record<string, unknown>;
  try {
    corpo = await req.json();
  } catch {
    return json(req, { ok: false, erro: "Requisição inválida." }, 400);
  }
  if (!uuidValido(corpo.id)) return json(req, { ok: false, erro: "Identificador inválido." }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: publicacao, error: erroPublicacao } = await admin.from("mural_publicacoes")
    .select("id,titulo,resumo,conteudo,categoria,classificacao_visual,data_publicacao,data_expiracao,status")
    .eq("id", corpo.id)
    .maybeSingle();
  if (erroPublicacao) {
    console.error("[mural-publico-detalhe] falha ao ler publicação:", erroPublicacao);
    return json(req, { ok: false, erro: "Não foi possível carregar a publicação." }, 500);
  }
  if (!publicacao || publicacao.status !== "publicado") {
    return json(req, { ok: false, erro: "Publicação não encontrada." }, 404);
  }

  const agora = Date.now();
  const dataPublicacao = Date.parse(publicacao.data_publicacao);
  const dataExpiracao = publicacao.data_expiracao === null
    ? null
    : Date.parse(publicacao.data_expiracao);
  if (!Number.isFinite(dataPublicacao) || dataPublicacao > agora
    || (dataExpiracao !== null && (!Number.isFinite(dataExpiracao) || dataExpiracao < agora))) {
    return json(req, { ok: false, erro: "Publicação não encontrada." }, 404);
  }

  // A query de anexos ocorre somente após a publicação ser considerada válida.
  const { data: anexos, error: erroAnexos } = await admin.from("mural_anexos")
    .select("id,nome_original,mime_type,ordem_exibicao,alt_text,storage_path")
    .eq("publicacao_id", publicacao.id)
    .order("ordem_exibicao", { ascending: true })
    .order("enviado_em", { ascending: true })
    .order("id", { ascending: true });
  if (erroAnexos) {
    console.error("[mural-publico-detalhe] falha ao ler anexos:", erroAnexos);
    return json(req, { ok: false, erro: "Não foi possível carregar os anexos." }, 500);
  }

  try {
    const anexosAssinados = await Promise.all((anexos ?? []).map(async (anexo: {
      id: string;
      nome_original: string;
      mime_type: string;
      ordem_exibicao: number;
      alt_text: string;
      storage_path: string;
    }) => {
      const { data, error } = await admin.storage.from(BUCKET)
        .createSignedUrl(anexo.storage_path, URL_TTL_SEGUNDOS);
      if (error || !data?.signedUrl) throw error ?? new Error("URL assinada ausente");
      return {
        id: anexo.id,
        nome_original: anexo.nome_original,
        mime_type: anexo.mime_type,
        ordem_exibicao: anexo.ordem_exibicao,
        alt_text: anexo.alt_text,
        url: data.signedUrl,
      };
    }));

    // Resposta de sucesso tem exatamente o contrato público, sem storage_path,
    // status interno, expiração ou campos de auditoria.
    return json(req, {
      ok: true,
      dados: {
        publicacao: {
          id: publicacao.id,
          titulo: publicacao.titulo,
          resumo: publicacao.resumo,
          conteudo: publicacao.conteudo,
          categoria: publicacao.categoria,
          classificacao_visual: publicacao.classificacao_visual,
          data_publicacao: publicacao.data_publicacao,
        },
        anexos: anexosAssinados,
      },
    });
  } catch (error) {
    console.error("[mural-publico-detalhe] falha ao assinar anexos:", error);
    return json(req, { ok: false, erro: "Não foi possível carregar os anexos." }, 500);
  }
});
