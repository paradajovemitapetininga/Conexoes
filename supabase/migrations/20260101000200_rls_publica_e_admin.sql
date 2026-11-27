-- =============================================================================
-- Conexões Polo 1 — RLS (Row Level Security) do catálogo e do painel
-- -----------------------------------------------------------------------------
-- Objetivo
--   Definir quem lê e quem escreve em cada tabela, de forma que nenhuma
--   operação sensível possa ser feita chamando a API do Supabase direto.
--
-- Regras aplicadas
--   1. Leitura pública (visitante anônimo):
--      categorias, professores, oficinas e horarios — somente registros ATIVOS.
--      Registros arquivados (ativo = false) somem do site, mas continuam
--      visíveis para administradores e editores.
--
--   2. Escrita: NENHUMA política para anon/authenticated.
--      Ou seja, mesmo um usuário autenticado que chame
--      https://<projeto>.supabase.co/rest/v1/oficinas com POST/PATCH/DELETE
--      recebe "new row violates row-level security policy".
--      A única porta de escrita é a função SECURITY DEFINER
--      public.admin_executar(...), que exige:
--        • usuário autenticado com papel administrador/editor; e
--        • token de reautenticação (senha confirmada na Edge Function).
--
--   3. admin_auditoria: leitura apenas por administradores/editores.
--      admin_confirmacoes: sem políticas — só a service role e as funções
--      SECURITY DEFINER enxergam essa tabela.
--
-- Execução
--   Supabase → SQL Editor → colar → Run. Idempotente.
-- =============================================================================

alter table public.categorias        enable row level security;
alter table public.professores       enable row level security;
alter table public.oficinas          enable row level security;
alter table public.horarios          enable row level security;
alter table public.admin_auditoria   enable row level security;
alter table public.admin_confirmacoes enable row level security;

-- -----------------------------------------------------------------------------
-- 1. Leitura pública do catálogo
-- -----------------------------------------------------------------------------
drop policy if exists "categorias_leitura_publica" on public.categorias;
create policy "categorias_leitura_publica" on public.categorias
    for select to anon, authenticated
    using (ativo or public.e_editor());

drop policy if exists "professores_leitura_publica" on public.professores;
create policy "professores_leitura_publica" on public.professores
    for select to anon, authenticated
    using (ativo or public.e_editor());

drop policy if exists "oficinas_leitura_publica" on public.oficinas;
create policy "oficinas_leitura_publica" on public.oficinas
    for select to anon, authenticated
    using (ativo or public.e_editor());

drop policy if exists "horarios_leitura_publica" on public.horarios;
create policy "horarios_leitura_publica" on public.horarios
    for select to anon, authenticated
    using (ativo or public.e_editor());

-- -----------------------------------------------------------------------------
-- 2. Painel administrativo — histórico
-- -----------------------------------------------------------------------------
drop policy if exists "admin_auditoria_leitura_admin" on public.admin_auditoria;
create policy "admin_auditoria_leitura_admin" on public.admin_auditoria
    for select to authenticated
    using (public.e_editor());

-- Nenhuma política de insert/update/delete para authenticated:
-- o histórico é gravado apenas dentro de admin_executar (SECURITY DEFINER).

-- -----------------------------------------------------------------------------
-- 3. Painel administrativo — indicadores
-- -----------------------------------------------------------------------------
create or replace function public.admin_indicadores()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_dados jsonb;
begin
    if not public.e_editor() then
        raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
    end if;

    select jsonb_build_object(
        'cursos',             (select count(*) from public.oficinas),
        'cursos_ativos',      (select count(*) from public.oficinas where ativo),
        'horarios',           (select count(*) from public.horarios),
        'horarios_ativos',    (select count(*) from public.horarios where ativo),
        'categorias',         (select count(*) from public.categorias),
        'categorias_ativas',  (select count(*) from public.categorias where ativo),
        'professores',        (select count(*) from public.professores),
        'professores_ativos', (select count(*) from public.professores where ativo),
        'alteracoes_7d',      (select count(*) from public.admin_auditoria where criado_em > now() - interval '7 days'),
        'alteracoes_total',   (select count(*) from public.admin_auditoria),
        'ultima_alteracao',   (select max(criado_em) from public.admin_auditoria)
    ) into v_dados;

    return v_dados;
end;
$$;

revoke all on function public.admin_indicadores() from public, anon;
grant execute on function public.admin_indicadores() to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Realtime — o site público reflete a alteração sem republicar
-- -----------------------------------------------------------------------------
-- O catálogo passa a assinar as tabelas do catálogo: quando o painel salva
-- uma alteração, a página aberta já é atualizada (sem novo deploy).
-- O Realtime respeita o RLS: o visitante só recebe mudanças de registros
-- que ele poderia ler.
-- -----------------------------------------------------------------------------
do $$
declare
    v_tabela text;
begin
    -- A publicação existe nativamente no Supabase; criamos se faltar.
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        create publication supabase_realtime;
    end if;

    foreach v_tabela in array array['oficinas', 'horarios', 'categorias', 'professores']
    loop
        -- replica identity full: o payload de UPDATE traz todas as colunas.
        execute format('alter table public.%I replica identity full', v_tabela);

        if not exists (
            select 1 from pg_publication_tables
             where pubname = 'supabase_realtime'
               and schemaname = 'public'
               and tablename = v_tabela
        ) then
            execute format('alter publication supabase_realtime add table public.%I', v_tabela);
        end if;
    end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Conferência
-- -----------------------------------------------------------------------------
-- Deve listar as 4 tabelas do catálogo:
--   select schemaname, tablename from pg_publication_tables
--    where pubname = 'supabase_realtime' order by tablename;
--
-- Deve listar as políticas criadas:
--   select tablename, policyname, cmd, roles from pg_policies
--    where schemaname = 'public' order by tablename, policyname;
