#!/usr/bin/env node
/* =============================================================================
   aplicar-migrations.mjs — aplica as migrations do Conexões Polo 1 no Supabase
   -----------------------------------------------------------------------------
   Conexão DIRETA ao Postgres (pooler do Supabase). Precisa apenas da SENHA DO
   BANCO — não precisa de Personal Access Token nem de Docker.

   O que ele faz, na ordem:
     1. conecta no Postgres do projeto;
     2. roda cada arquivo de supabase/migrations/ dentro de uma transação;
     3. registra cada versão aplicada em supabase_migrations.schema_migrations
        (assim o `supabase db push` do CLI não tenta reaplicar depois);
     4. imprime a conferência final (tabelas, políticas, funções, colunas).

   USO
     export SUPABASE_DB_PASSWORD='sua-senha-do-banco'
     node scripts/aplicar-migrations.mjs

     # opcional: forçar outro host/porta (padrão: pooler da região sa-east-1)
     export SUPABASE_DB_HOST='aws-0-sa-east-1.pooler.supabase.com'
     export SUPABASE_DB_PORT='6543'

   A senha NUNCA é gravada em arquivo nem impressa: ela fica só na memória do
   processo, lida da variável de ambiente.
   ============================================================================= */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DIR_MIGRATIONS = path.resolve(AQUI, "..", "supabase", "migrations");

const PROJECT_REF = "cuameefomltdijuygzoy";
const DB_USER = `postgres.${PROJECT_REF}`;
const DB_NAME = "postgres";
const HOST_PADRAO = "aws-0-sa-east-1.pooler.supabase.com";
const PORT_PADRAO = "6543";

/* --- 1. Validação do ambiente ------------------------------------------- */
const senha = process.env.SUPABASE_DB_PASSWORD;
if (!senha) {
  console.error(`
✗ Falta a senha do banco.

  export SUPABASE_DB_PASSWORD='sua-senha-do-banco'

A senha do banco fica em Supabase → Project Settings → Database → Database
password (ou Settings → Database → Reset password, se ainda não tiver definido).

Nenhum arquivo do projeto recebe essa senha: ela é lida só da variável de
ambiente e usada em memória.
`);
  process.exit(1);
}

const host = process.env.SUPABASE_DB_HOST || HOST_PADRAO;
const porta = Number(process.env.SUPABASE_DB_PORT || PORT_PADRAO);

/* --- 2. Driver ------------------------------------------------------------ */
const require = createRequire(import.meta.url);
let Client;
try {
  ({ Client } = require("pg"));
} catch {
  console.error(`
✗ Falta o pacote "pg".

  npm install pg          (na pasta deste projeto, ou em qualquer pasta visível
                            pelo Node — a dependência é apenas local, nada é
                            enviado ao Supabase)

  Alternativa sem nenhuma dependência: cole o arquivo
  supabase/APLICAR-MIGRATIONS.sql no SQL Editor do Supabase.
`);
  process.exit(1);
}

const usarSsl = process.env.SUPABASE_DB_SSL !== "false";

/* --- 3. Arquivos ---------------------------------------------------------- */
const arquivos = fs
  .readdirSync(DIR_MIGRATIONS)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (!arquivos.length) {
  console.error(`✗ Nenhuma migration encontrada em ${DIR_MIGRATIONS}`);
  process.exit(1);
}

/* --- 4. Aplicação --------------------------------------------------------- */
const cliente = new Client({
  host,
  port: porta,
  user: DB_USER,
  password: senha,
  database: DB_NAME,
  ssl: usarSsl ? { rejectUnauthorized: false } : false,
  connectionTimeoutMillis: 20000,
});

function titulo(texto) {
  console.log(`\n\x1b[1m${texto}\x1b[0m`);
}

try {
  await cliente.connect();
  const { rows: v } = await cliente.query("select version() as v");
  console.log(`✓ Conectado em ${host}:${porta}`);
  console.log(`  ${v[0].v.split(" ").slice(0, 2).join(" ")}`);

  // Registro de migrations (o mesmo que o CLI do Supabase usa).
  await cliente.query(`create schema if not exists supabase_migrations;`);
  await cliente.query(`
    create table if not exists supabase_migrations.schema_migrations (
      version   text primary key,
      statements text[],
      name      text
    );`);

  titulo("Aplicando migrations");
  for (const arquivo of arquivos) {
    const versao = arquivo.replace(/\.sql$/, "");
    const sql = fs.readFileSync(path.join(DIR_MIGRATIONS, arquivo), "utf8");

    const jaAplicada = await cliente.query(
      "select 1 from supabase_migrations.schema_migrations where version = $1",
      [versao],
    );
    if (jaAplicada.rowCount > 0) {
      console.log(`  · ${arquivo} — já estava aplicada, pulando`);
      continue;
    }

    try {
      await cliente.query("begin");
      await cliente.query(sql);
      await cliente.query(
        `insert into supabase_migrations.schema_migrations (version, statements, name)
         values ($1, $2, $3)
         on conflict (version) do nothing`,
        [versao, [sql], arquivo],
      );
      await cliente.query("commit");
      console.log(`  ✓ ${arquivo}`);
    } catch (erro) {
      await cliente.query("rollback").catch(() => {});
      console.error(`  ✗ ${arquivo}\n    ${erro.message}`);
      process.exitCode = 1;
      break;
    }
  }

  if (process.exitCode) {
    console.error("\n✗ Uma migration falhou. Nada foi deixado pela metade (transação revertida).");
    process.exit(1);
  }

  /* --- 5. Conferência ---------------------------------------------------- */
  titulo("Conferência");

  const colunas = await cliente.query(`
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'oficinas' and column_name = 'slug'`);
  console.log(`  ${colunas.rowCount ? "✓" : "✗"} oficinas.slug ${colunas.rowCount ? "criada" : "AUSENTE"}`);

  const contagens = await cliente.query(`
    select
      (select count(*) from public.categorias)        as categorias,
      (select count(*) from public.professores)       as professores,
      (select count(*) from public.oficinas)          as oficinas,
      (select count(*) from public.horarios)          as horarios,
      (select count(*) from public.admin_auditoria)   as auditoria`);
  console.log(`  ✓ tabelas do catálogo: ${JSON.stringify(contagens.rows[0])}`);

  const politicas = await cliente.query(
    "select count(*)::int as n from pg_policies where schemaname = 'public'",
  );
  console.log(`  ✓ políticas de RLS: ${politicas.rows[0].n}`);

  const funcoes = await cliente.query(`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in
       ('papel_atual','e_administrador','e_editor','slugify','slug_unico',
        'admin_auditar','admin_executar','admin_indicadores')
     order by p.proname`);
  console.log(`  ✓ funções: ${funcoes.rows.map((r) => r.proname).join(", ")}`);

  const realtime = await cliente.query(`
    select tablename from pg_publication_tables
     where pubname = 'supabase_realtime' order by tablename`);
  console.log(`  ✓ realtime: ${realtime.rows.map((r) => r.tablename).join(", ") || "nenhuma tabela"}`);

  const registradas = await cliente.query(
    "select version from supabase_migrations.schema_migrations order by version",
  );
  console.log(`  ✓ migrations registradas: ${registradas.rowCount}`);

  titulo("Próximos passos");
  console.log("  1. Publique as Edge Functions (admin-ops e admin-usuarios).");
  console.log("  2. Crie o primeiro administrador (ver scripts/criar-primeiro-admin.sh).");
  console.log("  3. Remova o segredo ADMIN_SETUP_TOKEN quando o cadastro existir.");
} catch (erro) {
  console.error(`\n✗ Falha na conexão ou na execução:\n  ${erro.message}`);
  if (/password|authentication/i.test(erro.message)) {
    console.error("\n  Dica: confira a senha do banco e se o pooler está liberado para o seu IP.");
  }
  process.exit(1);
} finally {
  await cliente.end().catch(() => {});
}
