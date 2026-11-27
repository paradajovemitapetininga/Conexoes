-- =============================================================================
-- Conexões Polo 1 — Papéis administrativos, auditoria e tokens de confirmação
-- -----------------------------------------------------------------------------
-- Objetivo
--   1. Criar as estruturas de apoio do painel administrativo:
--      • public.admin_auditoria      → histórico de alterações administrativas
--      • public.admin_confirmacoes   → tokens de reautenticação (uso único)
--   2. Criar as funções que leem o papel do usuário autenticado a partir do JWT
--      (app_metadata.papel). O papel é escrito somente no servidor (Edge Function),
--      nunca pelo navegador.
--
-- Papéis
--   administrador → acesso total (conteúdo + cadastro de administradores)
--   editor        → gerencia conteúdo (cursos, horários, categorias, professores)
--   leitor        → apenas leitura
--
-- Execução
--   Supabase → SQL Editor → colar → Run. É idempotente: pode rodar de novo.
--   Depois desta migration, rode também:
--     20260101000100_colunas_e_slug.sql
--     20260101000200_rls_publica_e_admin.sql
--     20260101000300_admin_operacoes.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Histórico de alterações administrativas
-- -----------------------------------------------------------------------------
create table if not exists public.admin_auditoria (
    id             bigint generated always as identity primary key,
    criado_em      timestamptz  not null default now(),
    usuario_id     uuid        references auth.users(id) on delete set null,
    usuario_email  text,
    papel          text,
    acao           text        not null,
    tabela         text        not null,
    registro_id    text,
    registro_nome  text,
    resumo         text,
    dados_antes    jsonb,
    dados_depois   jsonb
);

comment on table public.admin_auditoria is
    'Histórico de alterações feitas pelo painel administrativo. Escrita apenas pela função admin_executar (SECURITY DEFINER).';

create index if not exists admin_auditoria_criado_em_idx on public.admin_auditoria (criado_em desc);
create index if not exists admin_auditoria_usuario_idx  on public.admin_auditoria (usuario_id);
create index if not exists admin_auditoria_tabela_idx    on public.admin_auditoria (tabela, criado_em desc);

-- -----------------------------------------------------------------------------
-- 2. Tokens de reconfirmação de senha
-- -----------------------------------------------------------------------------
-- Toda alteração ou exclusão no painel exige a senha do administrador.
-- A Edge Function valida a senha no servidor e grava aqui um token de uso
-- único (guardamos apenas o hash SHA-256). A função admin_executor consome
-- o token: ele vale por 5 minutos e só pode ser usado uma vez.
-- -----------------------------------------------------------------------------
create table if not exists public.admin_confirmacoes (
    id          uuid primary key default gen_random_uuid(),
    usuario_id  uuid        not null references auth.users(id) on delete cascade,
    token_hash  text        not null unique,
    expira_em   timestamptz not null,
    usado_em    timestamptz,
    criado_em   timestamptz not null default now()
);

comment on table public.admin_confirmacoes is
    'Tokens de reautenticação (uso único, validade curta) exigidos para alterar ou excluir registros.';

create index if not exists admin_confirmacoes_usuario_idx on public.admin_confirmacoes (usuario_id, expira_em desc);

-- -----------------------------------------------------------------------------
-- 3. Funções de papel (leem o JWT do usuário autenticado)
-- -----------------------------------------------------------------------------
-- app_metadata é gravado apenas pelo servidor, por isso o papel não pode ser
-- alterado pelo próprio usuário no navegador.
-- -----------------------------------------------------------------------------
create or replace function public.papel_atual()
returns text
language sql
stable
as $$
    select coalesce(auth.jwt() -> 'app_metadata' ->> 'papel', '');
$$;

comment on function public.papel_atual() is
    'Papel do usuário autenticado (administrador | editor | leitor). String vazia quando não há sessão.';

create or replace function public.e_administrador()
returns boolean
language sql
stable
as $$
    select public.papel_atual() = 'administrador';
$$;

create or replace function public.e_editor()
returns boolean
language sql
stable
as $$
    select public.papel_atual() in ('administrador', 'editor');
$$;

comment on function public.e_editor() is
    'Verdadeiro para administradores e editores.';

-- -----------------------------------------------------------------------------
-- 4. Limpeza de tokens expirados (chamada opcional pelo pg_cron)
-- -----------------------------------------------------------------------------
create or replace function public.admin_limpar_confirmacoes()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_total integer;
begin
    delete from public.admin_confirmacoes
     where expira_em < now() - interval '1 day'
        or (usado_em is not null and usado_em < now() - interval '1 day');
    get diagnostics v_total = row_count;
    return v_total;
end;
$$;

revoke all on function public.admin_limpar_confirmacoes() from public, anon, authenticated;
grant execute on function public.admin_limpar_confirmacoes() to service_role;
