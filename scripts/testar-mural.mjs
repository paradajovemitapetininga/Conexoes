#!/usr/bin/env node
/* Verificações locais do mural público e do gerenciador CMS, sem Supabase remoto. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (arquivo) => fs.readFileSync(path.join(raiz, arquivo), "utf8");
let total = 0;
function verificar(nome, funcao) {
  total += 1;
  try {
    funcao();
    console.log(`PASS  ${nome}`);
  } catch (erro) {
    console.error(`FAIL  ${nome} → ${erro.message}`);
    process.exitCode = 1;
  }
}

const index = ler("index.html");
const publico = ler("assets/js/mural-publico.js");
const cssPublico = ler("assets/css/mural-publico.css");
const htmlAdmin = ler("admin/mural.html");
const jsAdmin = ler("admin/js/pages/mural.js");
const api = ler("admin/js/api.js");
const auth = ler("admin/js/authService.js");
const migration = ler("supabase/migrations/20261209000000_mural_publicacoes.sql");
const consolidado = ler("supabase/APLICAR-MIGRATIONS.sql");
const edge = ler("supabase/functions/admin-ops/index.ts");

verificar("a seção pública fica entre Sobre e Cursos", () => {
  assert.ok(index.indexOf('id="sobre"') < index.indexOf('id="mural-digital"'));
  assert.ok(index.indexOf('id="mural-digital"') < index.indexOf('id="cursos"'));
  assert.match(index, /Mural de Comunicados/);
});
verificar("a página pública carrega recursos próprios e não scripts do CMS", () => {
  assert.match(index, /assets\/css\/mural-publico\.css/);
  assert.match(index, /assets\/js\/mural-publico\.js/);
  assert.doesNotMatch(index, /admin\/js\//);
});
verificar("o cliente Supabase público é reutilizado pelo catálogo", () => {
  assert.match(ler("dados.js"), /window\.conexoesClienteSupabase\s*=\s*cliente/);
  assert.match(publico, /window\.conexoesClienteSupabase/);
});
verificar("a leitura pública consulta apenas publicados e dentro da validade", () => {
  assert.match(publico, /\.eq\("status",\s*"publicado"\)/);
  assert.match(publico, /\.lte\("data_publicacao"/);
  assert.match(publico, /data_expiracao\.is\.null/);
  assert.doesNotMatch(publico, /PUBLICACOES_INICIAIS|post-10[1-7]|Festival Cultural de Inverno/);
});
verificar("o mural público contém os cinco filtros e um estado vazio amigável", () => {
  ["todos", "evento", "informacao", "aviso", "outros"].forEach((categoria) => {
    assert.ok(index.includes(`data-mural-categoria="${categoria}"`));
  });
  assert.match(publico, /Ainda não há comunicados publicados no momento\./);
});
verificar("o mural público exibe texto sem interpretá-lo como HTML", () => {
  assert.match(publico, /dialogoConteudo\.textContent\s*=\s*publicacao\.conteudo/);
  assert.match(publico, /resumo\.textContent\s*=/);
  assert.match(cssPublico, /@media \(max-width: 620px\)/);
  assert.match(cssPublico, /:focus-visible/);
  assert.match(cssPublico, /prefers-reduced-motion/);
});
verificar("o gerenciador mantém campos, prévia e as três situações", () => {
  ["titulo", "resumo", "conteudo", "categoria", "classificacao", "data", "expiracao", "destaque", "ordem"].forEach((campo) => {
    assert.ok(htmlAdmin.includes(`id="publicacao-${campo}"`));
  });
  assert.match(htmlAdmin, /Pré-visualização/);
  assert.match(jsAdmin, /"rascunho"/);
  assert.match(jsAdmin, /"publicado"/);
  assert.match(jsAdmin, /"arquivado"/);
});
verificar("leituras e escritas administrativas passam pela API existente", () => {
  assert.match(api, /async function listarPublicacoes\(\)/);
  assert.match(api, /async function executar\(acao, dados, senha\)/);
  assert.match(jsAdmin, /confirmarSenha\.pedir/);
  assert.match(jsAdmin, /api\.executar\(acao, registro, senha\)/);
  assert.ok(jsAdmin.includes('"excluir"'), "a interface oferece a ação de exclusão");
  assert.ok(migration.includes("'excluir_publicacao'"), "a operação é tratada no servidor");
});
verificar("mural.html exige papel de editor na autorização do CMS", () => {
  assert.match(auth, /"mural\.html":\s*"editor"/);
  for (const arquivo of fs.readdirSync(path.join(raiz, "admin")).filter((nome) => nome.endsWith(".html") && nome !== "login.html")) {
    const html = ler(`admin/${arquivo}`);
    if (html.includes('href="mural.html"')) assert.match(html, /data-requer-papel="editor"><a class="lateral__link" href="mural\.html"/);
  }
});
verificar("RLS só libera leitura pública de conteúdo publicado e válido", () => {
  assert.match(migration, /enable row level security/);
  assert.match(migration, /for select to anon, authenticated/);
  assert.match(migration, /status = 'publicado'/);
  assert.match(migration, /data_publicacao <= now\(\)/);
  assert.match(migration, /data_expiracao is null or data_expiracao >= now\(\)/);
  assert.doesNotMatch(migration, /create policy[\s\S]*?for (insert|update|delete) to anon/i);
});
verificar("o navegador não recebe service role e o consolidado contém a migration", () => {
  assert.doesNotMatch(index + publico, /service_role|SERVICE_ROLE/i);
  assert.match(migration, /revoke all on public\.mural_publicacoes from public, anon, authenticated/i);
  assert.ok(consolidado.includes("create table if not exists public.mural_publicacoes"));
});
verificar("o RPC administrativo acrescenta ações sem substituir o executor antigo", () => {
  assert.match(migration, /admin_executar_legado/);
  assert.match(migration, /public\.admin_mural_executar\(p_token_hash, p_acao, p_dados\)/);
  assert.match(migration, /admin_confirmacoes[\s\S]*?usado_em = now\(\)/);
  assert.match(migration, /public\.admin_auditar\([\s\S]*?'mural_publicacoes'/);
  assert.match(edge, /titulo_invalido/);
});

console.log(`\n${total - (process.exitCode ? 1 : 0)}/${total} verificações estáticas passaram.`);
