-- =============================================================================
-- Conexões Polo 1 — APLICAR TUDO (migrations + primeiro administrador)
-- -----------------------------------------------------------------------------
-- UM ÚNICO ARQUIVO, UMA ÚNICA EXECUÇÃO.
--
-- COMO USAR (uns 2 minutos):
--   1. Abra este arquivo e edite as TRÊS linhas do bloco "CONFIGURAÇÃO"
--      (no final do arquivo): e-mail, senha e nome do administrador.
--   2. Supabase → SQL Editor → New query → cole o arquivo inteiro → Run.
--
-- O QUE ESTE ARQUIVO FAZ
--   1. Aplica as 4 migrations (tabelas do painel, coluna slug, RLS,
--      Realtime e a função admin_executar — a única porta de escrita).
--   2. Cria o PRIMEIRO administrador do painel, já com o papel
--      "administrador" gravado em app_metadata (o mesmo lugar onde o
--      Supabase Auth lê o papel), com a senha guardada como hash bcrypt.
--
-- PODE RODAR DE NOVO? Sim. As migrations são idempotentes e a criação do
-- administrador atualiza a conta em vez de duplicá-la.
--
-- DEPOIS DISSO
--   • Publicar a Edge Function "admin-usuarios" (se ainda não estiver
--     publicada) — ela serve para criar e gerenciar os demais
--     administradores pela tela do painel.
--   • Entrar em https://conexoes-polo1.vercel.app/admin/
-- =============================================================================


-- #############################################################################
-- ## PARTE 1 — MIGRATIONS
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — MIGRATIONS COMPLETAS (arquivo único)
-- -----------------------------------------------------------------------------
-- Para aplicar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- Idempotente: pode ser executado mais de uma vez sem efeito colateral.
-- Não apaga nem sobrescreve dados existentes de oficinas, horarios,
-- categorias e professores.
--
-- Este arquivo é a concatenação, na ordem, de:
--   • migrations/20260101000000_admin_papeis_auditoria.sql
--   • migrations/20260101000100_colunas_e_slug.sql
--   • migrations/20260101000200_rls_publica_e_admin.sql
--   • migrations/20260101000300_admin_operacoes.sql
-- =============================================================================


-- #############################################################################
-- ## 20260101000000_admin_papeis_auditoria.sql
-- #############################################################################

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

-- #############################################################################
-- ## 20260101000100_colunas_e_slug.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — Colunas administrativas e identificador estável de curso
-- -----------------------------------------------------------------------------
-- Objetivo
--   1. Completar as tabelas existentes com a coluna `ativo` (arquivamento),
--      onde ainda não existe: categorias e professores.
--   2. Criar `oficinas.slug`: identificador estável do curso, usado nas URLs
--      (/cursos/<slug> e curso.html?c=<slug>).
--
-- Por que o slug precisa existir no banco
--   Hoje o link do curso é gerado a partir do nome. Se o nome mudar, o link
--   antigo deixa de funcionar. Com `oficinas.slug` o endereço permanece o
--   mesmo mesmo depois de uma renomeação — é o que a especificação pede em
--   "Preservar links e identificadores dos cursos".
--
-- Regras
--   • O slug é gerado uma única vez, a partir do nome, no momento da criação.
--   • Renomear o curso NÃO altera o slug (os links publicados continuam válidos).
--   • O slug é único entre as oficinas (índice único parcial).
--
-- Execução
--   Supabase → SQL Editor → colar → Run. Idempotente.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Arquivamento (desativação) — colunas ausentes
-- -----------------------------------------------------------------------------
alter table public.categorias   add column if not exists ativo boolean not null default true;
alter table public.professores  add column if not exists ativo boolean not null default true;

comment on column public.categorias.ativo  is 'Categorias arquivadas continuam no banco, mas saem do site público.';
comment on column public.professores.ativo is 'Professores arquivados continuam no banco, mas saem do site público.';

-- -----------------------------------------------------------------------------
-- 2. Geração de slug compatível com o JavaScript do site
-- -----------------------------------------------------------------------------
-- O site gera o slug em dados.js (courseSlug). Esta função reproduz
-- exatamente a mesma regra no banco, para que o link calculado no painel
-- seja idêntico ao link gerado pelo site:
--   minúsculas → sem acento → caracteres não alfanuméricos viram "-" → trim.
-- A lista de tradução cobre o português; qualquer outro caractere não
-- alfanumérico é simplesmente removido.
-- -----------------------------------------------------------------------------
create or replace function public.sem_acento(p_texto text)
returns text
language sql
immutable
as $$
    select translate(
        lower(coalesce(p_texto, '')),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'
    );
$$;

create or replace function public.slugify(p_texto text)
returns text
language sql
immutable
as $$
    select nullif(
        trim(both '-' from regexp_replace(public.sem_acento(p_texto), '[^a-z0-9]+', '-', 'g')),
        ''
    );
$$;

comment on function public.slugify(text) is
    'Gera o identificador de URL de um texto. Mesma regra usada em dados.js (courseSlug).';

-- -----------------------------------------------------------------------------
-- 3. Slug único (evita colisão entre cursos de nomes parecidos)
-- -----------------------------------------------------------------------------
create or replace function public.slug_unico(p_nome text, p_id bigint default null)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
    v_base text := public.slugify(p_nome);
    v_slug text;
    v_n    integer := 1;
begin
    if v_base is null or v_base = '' then
        v_base := 'oficina';
    end if;

    v_slug := v_base;
    while exists (
        select 1
          from public.oficinas o
         where o.slug = v_slug
           and (p_id is null or o.id <> p_id)
    ) loop
        v_n    := v_n + 1;
        v_slug := v_base || '-' || v_n::text;
    end loop;

    return v_slug;
end;
$$;

comment on function public.slug_unico(text, bigint) is
    'Devolve um slug livre para o curso, acrescentando -2, -3... quando já existe outro com o mesmo nome.';

-- -----------------------------------------------------------------------------
-- 4. Coluna slug + preenchimento dos registros existentes
-- -----------------------------------------------------------------------------
alter table public.oficinas add column if not exists slug text;

comment on column public.oficinas.slug is
    'Identificador estável do curso, usado nas URLs. Gerado na criação e preservado em renomeações.';

update public.oficinas
   set slug = public.slugify(nome)
 where slug is null or btrim(slug) = '';

-- Colunas duplicadas (mesmo nome, ids diferentes) ganham sufixo numérico.
do $$
declare
    v_registro record;
begin
    for v_registro in
        select o.id, public.slug_unico(o.nome, o.id) as slug_calculado
          from public.oficinas o
         where o.slug is null or btrim(o.slug) = ''
    loop
        update public.oficinas set slug = v_registro.slug_calculado where id = v_registro.id;
    end loop;
end;
$$;

-- Índice único parcial (registros sem slug não conflitam entre si).
create unique index if not exists oficinas_slug_uniq
    on public.oficinas (slug)
 where slug is not null and btrim(slug) <> '';

-- -----------------------------------------------------------------------------
-- 5. Garantia do slug na escrita
-- -----------------------------------------------------------------------------
-- Só preenche quando o slug está vazio: renomear o curso preserva o endereço.
-- -----------------------------------------------------------------------------
create or replace function public.oficinas_garantir_slug()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    if new.slug is null or btrim(new.slug) = '' then
        new.slug := public.slug_unico(new.nome, new.id);
    else
        new.slug := nullif(btrim(new.slug), '');
    end if;
    return new;
end;
$$;

drop trigger if exists trg_oficinas_slug on public.oficinas;
create trigger trg_oficinas_slug
    before insert or update of nome, slug on public.oficinas
    for each row execute function public.oficinas_garantir_slug();

-- -----------------------------------------------------------------------------
-- 6. Índices de apoio às consultas do site e do painel
-- -----------------------------------------------------------------------------
create index if not exists horarios_oficina_idx    on public.horarios (oficina_id);
create index if not exists horarios_professor_idx  on public.horarios (professor_id);
create index if not exists horarios_dia_idx       on public.horarios (dia_semana);
create index if not exists horarios_ativo_idx     on public.horarios (ativo);
create index if not exists oficinas_categoria_idx on public.oficinas (categoria_id);
create index if not exists oficinas_ativo_idx     on public.oficinas (ativo);

-- #############################################################################
-- ## 20260101000200_rls_publica_e_admin.sql
-- #############################################################################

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

-- #############################################################################
-- ## 20260101000300_admin_operacoes.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — Operação administrativa com confirmação de senha
-- -----------------------------------------------------------------------------
-- Esta função é a ÚNICA porta de escrita do painel administrativo.
--
-- Por que uma função e não chamadas diretas à API?
--   O painel é uma página web: qualquer pessoa pode abrir o DevTools e
--   chamar a API do Supabase na mão. Se houvesse permissão de escrita para
--   "authenticated", bastaria estar logado (em qualquer conta) para alterar
--   o catálogo. Por isso:
--
--     • As políticas de RLS NÃO dão permissão de escrita a ninguém
--       (ver 20260101000200_rls_publica_e_admin.sql).
--     • Esta função é SECURITY DEFINER (roda com permissão do dono da tabela)
--       e valida, dentro do banco:
--         1. O papel do usuário autenticado (administrador / editor).
--         2. O token de reautenticação (senha confirmada na Edge Function),
--            de uso único e com validade de 5 minutos.
--     • Cada alteração é registrada em public.admin_auditoria.
--
-- Contrato
--   admin_executar(p_token_hash text, p_acao text, p_dados jsonb) → jsonb
--
--   p_token_hash : SHA-256 (hex) do token emitido pela Edge Function depois
--                  de validar a senha do administrador. O token cru nunca
--                  chega ao navegador.
--   p_acao       : ver a lista de ações abaixo.
--   p_dados      : jsonb com os dados da operação.
--
-- Ações
--   criar_curso        { nome, descricao?, categoria_id, ativo? }
--   atualizar_curso    { id, nome?, descricao?, categoria_id?, ativo? }
--   arquivar_curso     { id }      → ativo = false (e arquiva os horários)
--   reativar_curso     { id }      → ativo = true
--   excluir_curso      { id }      → apenas administrador; exige 0 horários
--   criar_horario      { oficina_id, professor_id?, dia_semana, hora_inicio,
--                         hora_fim, status?, observacao?, ativo? }
--   atualizar_horario  { id, ... }
--   arquivar_horario   { id }
--   reativar_horario   { id }
--   excluir_horario    { id }
--   criar_categoria    { nome, ativo? }
--   atualizar_categoria{ id, nome?, ativo? }
--   arquivar_categoria { id }
--   reativar_categoria { id }
--   excluir_categoria  { id }
--   criar_professor    { nome, ativo? }
--   atualizar_professor{ id, nome?, ativo? }
--   arquivar_professor { id }
--   reativar_professor { id }
--   excluir_professor  { id }
--
-- Códigos de erro (vêm em exception hint e são traduzidos pela Edge Function)
--   permissao_negada, confirmacao_ausente, confirmacao_invalida,
--   nome_invalido, id_invalido, categoria_invalida, oficina_invalida,
--   professor_invalido, dia_invalido, horario_invalido,
--   registro_inexistente, curso_com_horarios, professor_em_uso,
--   categoria_em_uso, arquivamento_impedido
--
-- Execução
--   Supabase → SQL Editor → colar → Run. Idempotente.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Auxiliares de conversão (mensagens de erro previsíveis)
-- -----------------------------------------------------------------------------
create or replace function public.bigint_ou_null(p_texto text)
returns bigint
language plpgsql
immutable
as $$
begin
    if p_texto is null or btrim(p_texto) = '' then
        return null;
    end if;
    return btrim(p_texto)::bigint;
exception
    when others then
        raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
end;
$$;

create or replace function public.time_ou_null(p_texto text)
returns time
language plpgsql
immutable
as $$
begin
    if p_texto is null or btrim(p_texto) = '' then
        return null;
    end if;
    return btrim(p_texto)::time;
exception
    when others then
        raise exception 'horario_invalido' using errcode = '22023', hint = 'horario_invalido';
end;
$$;

create or replace function public.smallint_ou_null(p_texto text)
returns smallint
language plpgsql
immutable
as $$
begin
    if p_texto is null or btrim(p_texto) = '' then
        return null;
    end if;
    return btrim(p_texto)::smallint;
exception
    when others then
        raise exception 'dia_invalido' using errcode = '22023', hint = 'dia_invalido';
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Registro no histórico (sempre dentro da mesma transação da alteração)
-- -----------------------------------------------------------------------------
create or replace function public.admin_auditar(
    p_acao          text,
    p_tabela        text,
    p_registro_id   text,
    p_registro_nome text,
    p_resumo        text,
    p_antes         jsonb,
    p_depois        jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    insert into public.admin_auditoria (
        usuario_id, usuario_email, papel, acao, tabela,
        registro_id, registro_nome, resumo, dados_antes, dados_depois
    ) values (
        auth.uid(),
        coalesce(auth.jwt() ->> 'email', ''),
        public.papel_atual(),
        p_acao, p_tabela, p_registro_id, p_registro_nome, p_resumo, p_antes, p_depois
    );
end;
$$;

revoke all on function public.admin_auditar(text, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Operação administrativa
-- -----------------------------------------------------------------------------
create or replace function public.admin_executar(
    p_token_hash text,
    p_acao       text,
    p_dados      jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid     uuid := auth.uid();
    v_papel   text := public.papel_atual();
    v_conf    uuid;
    v_id      bigint;
    v_id2     bigint;
    v_oficina bigint;
    v_prof    bigint;
    v_nome    text;
    v_slug    text;
    v_antes   jsonb;
    v_depois  jsonb;
    v_result  jsonb;
    v_dia     smallint;
    v_inicio  time;
    v_fim     time;
    v_qtd     integer;
    v_status  text;
begin
    -- 3.1 Permissão ------------------------------------------------------
    if v_papel not in ('administrador', 'editor') then
        raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
    end if;

    -- 3.2 Confirmação de senha -------------------------------------------
    if p_token_hash is null or btrim(p_token_hash) = '' then
        raise exception 'confirmacao_ausente' using errcode = '22023', hint = 'confirmacao_ausente';
    end if;

    select id into v_conf
      from public.admin_confirmacoes
     where token_hash = btrim(p_token_hash)
       and usuario_id = v_uid
       and usado_em is null
       and expira_em > now()
     for update;

    if not found then
        raise exception 'confirmacao_invalida' using errcode = '22023', hint = 'confirmacao_invalida';
    end if;

    if p_dados is null then
        p_dados := '{}'::jsonb;
    end if;

    -- 3.3 Execução por ação ----------------------------------------------
    if p_acao = 'criar_curso' then
        v_nome := btrim(coalesce(p_dados ->> 'nome', ''));
        if v_nome = '' or length(v_nome) > 120 then
            raise exception 'nome_invalido' using errcode = '22023', hint = 'nome_invalido';
        end if;

        v_id := public.bigint_ou_null(p_dados ->> 'categoria_id');
        if v_id is null or not exists (select 1 from public.categorias where id = v_id) then
            raise exception 'categoria_invalida' using errcode = '22023', hint = 'categoria_invalida';
        end if;

        v_slug := public.slug_unico(v_nome);

        insert into public.oficinas (nome, descricao, categoria_id, slug, ativo)
        values (
            v_nome,
            nullif(btrim(coalesce(p_dados ->> 'descricao', '')), ''),
            v_id,
            v_slug,
            coalesce((p_dados ->> 'ativo')::boolean, true)
        )
        returning id, nome, slug into v_id, v_nome, v_slug;

        v_depois := to_jsonb((select o from public.oficinas o where o.id = v_id));

        perform public.admin_auditar(
            'criar', 'oficinas', v_id::text, v_nome,
            'Curso criado: ' || v_nome, null, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'slug', v_slug, 'nome', v_nome, 'dados', v_depois);

    elsif p_acao = 'atualizar_curso' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        if v_id is null then
            raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
        end if;

        select to_jsonb(o) into v_antes from public.oficinas o where o.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        if p_dados ? 'categoria_id' then
            v_id2 := public.bigint_ou_null(p_dados ->> 'categoria_id');
            if v_id2 is null or not exists (select 1 from public.categorias where id = v_id2) then
                raise exception 'categoria_invalida' using errcode = '22023', hint = 'categoria_invalida';
            end if;
        end if;

        update public.oficinas o
           set nome        = coalesce(nullif(btrim(coalesce(p_dados ->> 'nome', '')), ''), o.nome),
               descricao   = case when p_dados ? 'descricao'
                                   then nullif(btrim(coalesce(p_dados ->> 'descricao', '')), '')
                                   else o.descricao end,
               categoria_id = case when p_dados ? 'categoria_id'
                                   then v_id2
                                   else o.categoria_id end,
               ativo       = case when p_dados ? 'ativo'
                                   then coalesce((p_dados ->> 'ativo')::boolean, o.ativo)
                                   else o.ativo end
         where o.id = v_id
        returning to_jsonb(o) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'oficinas', v_id::text, v_depois ->> 'nome',
            'Curso atualizado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'arquivar_curso' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(o) into v_antes from public.oficinas o where o.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        -- Arquivar o curso também arquiva os horários ligados a ele,
        -- para que nenhum horário continue público sem o curso.
        update public.horarios set ativo = false where oficina_id = v_id and ativo;
        update public.oficinas o set ativo = false where o.id = v_id returning to_jsonb(o) into v_depois;

        perform public.admin_auditar(
            'arquivar', 'oficinas', v_id::text, v_depois ->> 'nome',
            'Curso arquivado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'reativar_curso' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(o) into v_antes from public.oficinas o where o.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.oficinas o set ativo = true where o.id = v_id returning to_jsonb(o) into v_depois;

        perform public.admin_auditar(
            'reativar', 'oficinas', v_id::text, v_depois ->> 'nome',
            'Curso reativado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'excluir_curso' then
        if v_papel <> 'administrador' then
            raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
        end if;

        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(o) into v_antes from public.oficinas o where o.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        select count(*) into v_qtd from public.horarios where oficina_id = v_id;
        if v_qtd > 0 then
            raise exception 'curso_com_horarios' using errcode = '22023', hint = 'curso_com_horarios';
        end if;

        delete from public.oficinas where id = v_id;

        perform public.admin_auditar(
            'excluir', 'oficinas', v_id::text, v_antes ->> 'nome',
            'Curso excluído: ' || coalesce(v_antes ->> 'nome', ''), v_antes, null
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id);

    elsif p_acao = 'criar_horario' then
        v_id := public.bigint_ou_null(p_dados ->> 'oficina_id');
        if v_id is null or not exists (select 1 from public.oficinas where id = v_id) then
            raise exception 'oficina_invalida' using errcode = '22023', hint = 'oficina_invalida';
        end if;

        if public.bigint_ou_null(nullif(p_dados ->> 'professor_id', '')) is not null then
            v_prof := public.bigint_ou_null(p_dados ->> 'professor_id');
            if not exists (select 1 from public.professores where id = v_prof) then
                raise exception 'professor_invalido' using errcode = '22023', hint = 'professor_invalido';
            end if;
        else
            v_prof := null;
        end if;

        v_dia := public.smallint_ou_null(p_dados ->> 'dia_semana');
        if v_dia is null or v_dia < 0 or v_dia > 6 then
            raise exception 'dia_invalido' using errcode = '22023', hint = 'dia_invalido';
        end if;

        v_inicio := public.time_ou_null(p_dados ->> 'hora_inicio');
        v_fim    := public.time_ou_null(p_dados ->> 'hora_fim');
        if v_inicio is null or v_fim is null then
            raise exception 'horario_invalido' using errcode = '22023', hint = 'horario_invalido';
        end if;
        if v_fim <= v_inicio then
            raise exception 'horario_invalido' using errcode = '22023', hint = 'horario_invalido';
        end if;

        v_status := nullif(btrim(coalesce(p_dados ->> 'status', '')), '');
        if v_status is null then
            v_status := 'Vagas disponíveis';
        end if;

        insert into public.horarios (
            oficina_id, professor_id, dia_semana, hora_inicio, hora_fim, status, observacao, ativo
        ) values (
            v_id, v_prof, v_dia, v_inicio, v_fim, v_status,
            nullif(btrim(coalesce(p_dados ->> 'observacao', '')), ''),
            coalesce((p_dados ->> 'ativo')::boolean, true)
        )
        returning id into v_id2;

        select to_jsonb(h) into v_depois from public.horarios h where h.id = v_id2;

        perform public.admin_auditar(
            'criar', 'horarios', v_id2::text, v_depois ->> 'status',
            'Horário criado', null, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id2, 'dados', v_depois);

    elsif p_acao = 'atualizar_horario' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(h) into v_antes from public.horarios h where h.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        if p_dados ? 'oficina_id' then
            v_oficina := public.bigint_ou_null(p_dados ->> 'oficina_id');
            if v_oficina is null or not exists (select 1 from public.oficinas where id = v_oficina) then
                raise exception 'oficina_invalida' using errcode = '22023', hint = 'oficina_invalida';
            end if;
        end if;

        if p_dados ? 'professor_id' then
            v_prof := public.bigint_ou_null(p_dados ->> 'professor_id');
            if v_prof is not null and not exists (select 1 from public.professores where id = v_prof) then
                raise exception 'professor_invalido' using errcode = '22023', hint = 'professor_invalido';
            end if;
        end if;

        if p_dados ? 'dia_semana' then
            v_dia := public.smallint_ou_null(p_dados ->> 'dia_semana');
            if v_dia is null or v_dia < 0 or v_dia > 6 then
                raise exception 'dia_invalido' using errcode = '22023', hint = 'dia_invalido';
            end if;
        end if;

        if p_dados ? 'hora_inicio' or p_dados ? 'hora_fim' then
            v_inicio := coalesce(public.time_ou_null(p_dados ->> 'hora_inicio'), (v_antes ->> 'hora_inicio')::time);
            v_fim    := coalesce(public.time_ou_null(p_dados ->> 'hora_fim'),    (v_antes ->> 'hora_fim')::time);
            if v_inicio is null or v_fim is null or v_fim <= v_inicio then
                raise exception 'horario_invalido' using errcode = '22023', hint = 'horario_invalido';
            end if;
        end if;

        update public.horarios h
           set oficina_id   = case when p_dados ? 'oficina_id' then v_oficina else h.oficina_id end,
               professor_id = case when p_dados ? 'professor_id' then v_prof else h.professor_id end,
               dia_semana   = case when p_dados ? 'dia_semana' then v_dia else h.dia_semana end,
               hora_inicio  = case when p_dados ? 'hora_inicio' then v_inicio else h.hora_inicio end,
               hora_fim     = case when p_dados ? 'hora_fim' then v_fim else h.hora_fim end,
               status       = case when p_dados ? 'status'
                                   then coalesce(nullif(btrim(coalesce(p_dados ->> 'status', '')), ''), h.status)
                                   else h.status end,
               observacao   = case when p_dados ? 'observacao'
                                   then nullif(btrim(coalesce(p_dados ->> 'observacao', '')), '')
                                   else h.observacao end,
               ativo        = case when p_dados ? 'ativo'
                                   then coalesce((p_dados ->> 'ativo')::boolean, h.ativo)
                                   else h.ativo end
         where h.id = v_id
        returning to_jsonb(h) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'horarios', v_id::text, v_depois ->> 'status',
            'Horário atualizado', v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'arquivar_horario' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(h) into v_antes from public.horarios h where h.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.horarios h set ativo = false where h.id = v_id returning to_jsonb(h) into v_depois;

        perform public.admin_auditar(
            'arquivar', 'horarios', v_id::text, v_depois ->> 'status',
            'Horário arquivado', v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'reativar_horario' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(h) into v_antes from public.horarios h where h.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.horarios h set ativo = true where h.id = v_id returning to_jsonb(h) into v_depois;

        perform public.admin_auditar(
            'reativar', 'horarios', v_id::text, v_depois ->> 'status',
            'Horário reativado', v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'excluir_horario' then
        if v_papel <> 'administrador' then
            raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
        end if;

        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(h) into v_antes from public.horarios h where h.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        delete from public.horarios where id = v_id;

        perform public.admin_auditar(
            'excluir', 'horarios', v_id::text, v_antes ->> 'status',
            'Horário excluído', v_antes, null
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id);

    elsif p_acao = 'criar_categoria' then
        v_nome := btrim(coalesce(p_dados ->> 'nome', ''));
        if v_nome = '' or length(v_nome) > 80 then
            raise exception 'nome_invalido' using errcode = '22023', hint = 'nome_invalido';
        end if;

        insert into public.categorias (nome, ativo)
        values (v_nome, coalesce((p_dados ->> 'ativo')::boolean, true))
        returning id, nome into v_id, v_nome;

        v_depois := to_jsonb((select c from public.categorias c where c.id = v_id));

        perform public.admin_auditar(
            'criar', 'categorias', v_id::text, v_nome,
            'Categoria criada: ' || v_nome, null, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'atualizar_categoria' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(c) into v_antes from public.categorias c where c.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.categorias c
           set nome  = coalesce(nullif(btrim(coalesce(p_dados ->> 'nome', '')), ''), c.nome),
               ativo = case when p_dados ? 'ativo'
                            then coalesce((p_dados ->> 'ativo')::boolean, c.ativo)
                            else c.ativo end
         where c.id = v_id
        returning to_jsonb(c) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'categorias', v_id::text, v_depois ->> 'nome',
            'Categoria atualizada: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'arquivar_categoria' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(c) into v_antes from public.categorias c where c.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        -- Não é possível arquivar a categoria que está em uso por cursos ativos.
        if exists (select 1 from public.oficinas o where o.categoria_id = v_id and o.ativo) then
            raise exception 'categoria_em_uso' using errcode = '22023', hint = 'categoria_em_uso';
        end if;

        update public.categorias c set ativo = false where c.id = v_id returning to_jsonb(c) into v_depois;

        perform public.admin_auditar(
            'arquivar', 'categorias', v_id::text, v_depois ->> 'nome',
            'Categoria arquivada: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'reativar_categoria' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(c) into v_antes from public.categorias c where c.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.categorias c set ativo = true where c.id = v_id returning to_jsonb(c) into v_depois;

        perform public.admin_auditar(
            'reativar', 'categorias', v_id::text, v_depois ->> 'nome',
            'Categoria reativada: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'excluir_categoria' then
        if v_papel <> 'administrador' then
            raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
        end if;

        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(c) into v_antes from public.categorias c where c.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        if exists (select 1 from public.oficinas o where o.categoria_id = v_id) then
            raise exception 'categoria_em_uso' using errcode = '22023', hint = 'categoria_em_uso';
        end if;

        delete from public.categorias where id = v_id;

        perform public.admin_auditar(
            'excluir', 'categorias', v_id::text, v_antes ->> 'nome',
            'Categoria excluída: ' || coalesce(v_antes ->> 'nome', ''), v_antes, null
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id);

    elsif p_acao = 'criar_professor' then
        v_nome := btrim(coalesce(p_dados ->> 'nome', ''));
        if v_nome = '' or length(v_nome) > 120 then
            raise exception 'nome_invalido' using errcode = '22023', hint = 'nome_invalido';
        end if;

        insert into public.professores (nome, ativo)
        values (v_nome, coalesce((p_dados ->> 'ativo')::boolean, true))
        returning id, nome into v_id, v_nome;

        v_depois := to_jsonb((select p from public.professores p where p.id = v_id));

        perform public.admin_auditar(
            'criar', 'professores', v_id::text, v_nome,
            'Professor cadastrado: ' || v_nome, null, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'atualizar_professor' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(p) into v_antes from public.professores p where p.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.professores p
           set nome  = coalesce(nullif(btrim(coalesce(p_dados ->> 'nome', '')), ''), p.nome),
               ativo = case when p_dados ? 'ativo'
                            then coalesce((p_dados ->> 'ativo')::boolean, p.ativo)
                            else p.ativo end
         where p.id = v_id
        returning to_jsonb(p) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'professores', v_id::text, v_depois ->> 'nome',
            'Professor atualizado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'arquivar_professor' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(p) into v_antes from public.professores p where p.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        -- Arquivar um professor não pode deixar horário público sem professor.
        if exists (
            select 1 from public.horarios h
             where h.professor_id = v_id and h.ativo
               and exists (select 1 from public.oficinas o where o.id = h.oficina_id and o.ativo)
        ) then
            raise exception 'professor_em_uso' using errcode = '22023', hint = 'professor_em_uso';
        end if;

        update public.professores p set ativo = false where p.id = v_id returning to_jsonb(p) into v_depois;

        perform public.admin_auditar(
            'arquivar', 'professores', v_id::text, v_depois ->> 'nome',
            'Professor arquivado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'reativar_professor' then
        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(p) into v_antes from public.professores p where p.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        update public.professores p set ativo = true where p.id = v_id returning to_jsonb(p) into v_depois;

        perform public.admin_auditar(
            'reativar', 'professores', v_id::text, v_depois ->> 'nome',
            'Professor reativado: ' || coalesce(v_depois ->> 'nome', ''), v_antes, v_depois
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'excluir_professor' then
        if v_papel <> 'administrador' then
            raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
        end if;

        v_id := public.bigint_ou_null(p_dados ->> 'id');
        select to_jsonb(p) into v_antes from public.professores p where p.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        if exists (select 1 from public.horarios h where h.professor_id = v_id) then
            raise exception 'professor_em_uso' using errcode = '22023', hint = 'professor_em_uso';
        end if;

        delete from public.professores where id = v_id;

        perform public.admin_auditar(
            'excluir', 'professores', v_id::text, v_antes ->> 'nome',
            'Professor excluído: ' || coalesce(v_antes ->> 'nome', ''), v_antes, null
        );

        v_result := jsonb_build_object('ok', true, 'id', v_id);

    else
        raise exception 'acao_invalida' using errcode = '22023', hint = 'acao_invalida';
    end if;

    -- 3.4 Consome o token (uso único) ------------------------------------
    update public.admin_confirmacoes set usado_em = now() where id = v_conf;

    return v_result;
end;
$$;

revoke all on function public.admin_executar(text, text, jsonb) from public, anon;
grant execute on function public.admin_executar(text, text, jsonb) to authenticated;

comment on function public.admin_executar(text, text, jsonb) is
    'Executa uma operação administrativa. Exige papel (administrador/editor) e token de reautenticação de uso único.';


-- #############################################################################
-- ## PARTE 2 — PRIMEIRO ADMINISTRADOR
-- #############################################################################

-- =============================================================================
-- Criar (ou reparar) o PRIMEIRO administrador do Conexões Polo 1
-- -----------------------------------------------------------------------------
-- COMO USAR
--   1. Edite as três constantes do bloco "CONFIGURAÇÃO" (lá em baixo).
--   2. Execute o arquivo inteiro no SQL Editor do Supabase (pode rodar de novo:
--      se o usuário já existir, a conta é REPARADA, sem duplicar).
--
-- O QUE ESTE ARQUIVO FAZ
--   Cria a conta do administrador nas tabelas do Supabase Auth com o papel
--   "administrador" gravado em raw_app_meta_data — que é exatamente de onde o
--   GoTrue lê o papel (auth.jwt() -> 'app_metadata' ->> 'papel').
--
-- POR QUE EXISTE
--   O cadastro de administradores não é público. O caminho normal é a Edge
--   Function `admin-usuarios` com o segredo de bootstrap. Este arquivo é o
--   caminho de primeira publicação: não depende de segredo nem de Edge
--   Function.
--
-- REGRAS DO GOTRUE (aprendidas na prática — se algum destes campos estiver
-- errado, o login responde HTTP 500 "Database error querying schema"):
--   • confirmation_token, recovery_token, email_change_token_new, email_change,
--     phone_change_token, phone_change e reauthentication_token precisam ser
--     STRING VAZIA ('') — nunca NULL.
--   • aud e role precisam estar preenchidos ('authenticated').
--   • instance_id precisa ser o uuid zerado.
--   • A senha é guardada como hash bcrypt com custo 10 (igual ao do GoTrue).
--   • A identidade (auth.identities) usa provider_id = id do usuário.
--   • Nenhuma coluna "generated" pode receber valor no INSERT: o banco as
--     calcula (no projeto atual, auth.identities.email vem de identity_data).
-- =============================================================================


-- ============================ CONFIGURAÇÃO ==================================
-- >>>> EDITE APENAS AS TRÊS LINHAS ABAIXO <<<<
-- E-mail institucional do administrador:
--   v_email: 'SUBSTITUA_PELO_EMAIL_INSTITUCIONAL',
-- Senha do administrador (mínimo de 8 caracteres):
--   v_senha: 'SUBSTITUA_PELA_SENHA',
-- Nome exibido no painel:
--   v_nome:  'Coordenação do Polo 1',
-- =============================================================================


do $$
declare
    -- ============================ CONFIGURAÇÃO ==============================
    v_email constant text := 'SUBSTITUA_PELO_EMAIL_INSTITUCIONAL';
    v_senha constant text := 'SUBSTITUA_PELA_SENHA';
    v_nome  constant text := 'Coordenação do Polo 1';
    -- ========================================================================

    v_usuario      uuid;
    v_existe       boolean := false;
    v_hash         text;
    v_esquema      text;
    v_dados        jsonb;
    v_colunas      text[];
    v_faltando     text[];
    v_valores      text;
    v_sql          text;
    v_ja_tem_ident boolean;
begin
    -- ------------------------------------------------------------------
    -- 0. Validação
    -- ------------------------------------------------------------------
    if v_email like 'SUBSTITUA%' or v_senha like 'SUBSTITUA%' then
        raise exception 'Edite V_EMAIL, V_SENHA e V_NOME no bloco CONFIGURAÇÃO deste arquivo antes de executar.';
    end if;
    if length(v_senha) < 8 then
        raise exception 'A senha precisa ter ao menos 8 caracteres.';
    end if;
    if v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'Informe um e-mail válido.';
    end if;

    -- ------------------------------------------------------------------
    -- 1. Localiza o pgcrypto (no Supabase ele vive no schema "extensions")
    -- ------------------------------------------------------------------
    select n.nspname
      into v_esquema
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where p.proname = 'crypt'
       and p.pronargs = 2
     order by (n.nspname = 'extensions') desc, n.nspname
     limit 1;

    if v_esquema is null then
        raise exception 'A extensão pgcrypto não está disponível neste projeto.';
    end if;

    -- A expressão é montada como texto e executada: o banco precisa devolver
    -- o hash, não o código. Custo 10 = mesmo do GoTrue.
    v_hash := format('%I.crypt(%L, %I.gen_salt(%L, 10))', v_esquema, v_senha, v_esquema, 'bf');
    execute 'select ' || v_hash into v_hash;

    -- ------------------------------------------------------------------
    -- 2. Localiza o usuário (ou prepara um novo id)
    -- ------------------------------------------------------------------
    select id into v_usuario
      from auth.users
     where lower(email) = lower(v_email);

    if v_usuario is null then
        v_usuario := gen_random_uuid();
        v_existe := false;
    else
        v_existe := true;
    end if;

    -- ------------------------------------------------------------------
    -- 3. Monta o conteúdo da conta
    -- ------------------------------------------------------------------
    v_dados := jsonb_build_object(
        -- identidade da instância
        'instance_id',                '00000000-0000-0000-0000-000000000000'::uuid,
        'id',                         v_usuario,
        'aud',                        'authenticated',
        'role',                       'authenticated',

        -- e-mail e senha
        'email',                      v_email,
        'encrypted_password',         v_hash,
        'email_confirmed_at',         now(),
        'confirmation_sent_at',       now(),

        -- metadados: é daqui que o GoTrue monta o papel do usuário
        'raw_app_meta_data',          jsonb_build_object(
                                          'provider',  'email',
                                          'providers', jsonb_build_array('email'),
                                          'papel',     'administrador'
                                      ),
        'raw_user_meta_data',         jsonb_build_object(
                                          'nome',            v_nome,
                                          'email',           v_email,
                                          'email_verified',  true,
                                          'phone_verified',  false,
                                          'sub',             v_usuario::text
                                      ),

        -- COLUNAS DE TOKEN: o GoTrue exige string vazia, nunca NULL.
        -- Se alguma delas ficar NULL, o login responde HTTP 500
        -- "Database error querying schema".
        'confirmation_token',         '',
        'recovery_token',             '',
        'email_change_token_new',     '',
        'email_change',               '',
        'phone_change_token',         '',
        'phone_change',               '',
        'reauthentication_token',      '',

        -- datetimes
        'created_at',                 now(),
        'updated_at',                 now(),

        -- flags
        'is_sso_user',                false,
        'is_anonymous',               false
    );

    -- Só entram no INSERT as colunas que existem nesta versão do GoTrue e
    -- que não são "generated" (essas são calculadas pelo banco).
    select coalesce(array_agg(c.column_name order by c.ordinal_position), '{}'::text[])
      into v_colunas
      from information_schema.columns c
      join pg_catalog.pg_class t     on t.relname = c.table_name
      join pg_catalog.pg_namespace ns on ns.oid = t.relnamespace and ns.nspname = c.table_schema
      join pg_catalog.pg_attribute a  on a.attrelid = t.oid and a.attname = c.column_name
     where c.table_schema = 'auth'
       and c.table_name = 'users'
       and c.column_name = any (array(select jsonb_object_keys(v_dados)))
       and a.attgenerated = '';

    -- Se sobrou alguma coluna obrigatória sem valor, avisa com o nome em vez
    -- de falhar com uma mensagem genérica.
    select coalesce(array_agg(c.column_name order by c.column_name), '{}'::text[])
      into v_faltando
      from information_schema.columns c
      join pg_catalog.pg_class t     on t.relname = c.table_name
      join pg_catalog.pg_namespace ns on ns.oid = t.relnamespace and ns.nspname = c.table_schema
      join pg_catalog.pg_attribute a  on a.attrelid = t.oid and a.attname = c.column_name
     where c.table_schema = 'auth'
       and c.table_name = 'users'
       and c.is_nullable = 'NO'
       and c.column_default is null
       and a.attgenerated = ''
       and not (c.column_name = any (v_colunas));

    if array_length(v_faltando, 1) > 0 then
        raise exception 'Colunas obrigatórias não mapeadas em auth.users: %',
            array_to_string(v_faltando, ', ');
    end if;

    select string_agg(
               case when c.data_type = 'jsonb'
                    then format('%L', v_dados -> c.column_name)
                    else format('%L', v_dados ->> c.column_name)
               end,
               ', ' order by c.ordinal_position)
      into v_valores
      from information_schema.columns c
     where c.table_schema = 'auth'
       and c.table_name = 'users'
       and c.column_name = any (v_colunas);

    if v_existe then
        -- Conta já existe: REPARA (tokens vazios, papel, senha) sem duplicar.
        -- 'id' e 'created_at' ficam intactos.
        select coalesce(array_agg(c.column_name order by c.ordinal_position), '{}'::text[])
          into v_colunas
          from information_schema.columns c
         where c.table_schema = 'auth'
           and c.table_name = 'users'
           and c.column_name = any (v_colunas)
           and c.column_name not in ('id', 'created_at');

        select string_agg(
                   case when c.data_type = 'jsonb'
                        then format('%L', v_dados -> c.column_name)
                        else format('%L', v_dados ->> c.column_name)
                   end,
                   ', ' order by c.ordinal_position)
          into v_valores
          from information_schema.columns c
         where c.table_schema = 'auth'
           and c.table_name = 'users'
           and c.column_name = any (v_colunas);

        v_sql := 'update auth.users set ';
        select string_agg(
                   c.column_name || ' = ' ||
                   case when c.data_type = 'jsonb'
                        then format('%L', v_dados -> c.column_name)
                        else format('%L', v_dados ->> c.column_name)
                   end,
                   ', ' order by c.ordinal_position)
          into v_valores
          from information_schema.columns c
         where c.table_schema = 'auth'
           and c.table_name = 'users'
           and c.column_name = any (v_colunas);

        v_sql := v_sql || v_valores || ' where id = ' || quote_literal(v_usuario::text) || '::uuid';
    else
        v_sql := 'insert into auth.users (' || array_to_string(v_colunas, ', ') || ') values (' || v_valores || ')';
    end if;

    execute v_sql;

    -- ------------------------------------------------------------------
    -- 4. Garante a identidade (provider "email")
    -- ------------------------------------------------------------------
    select exists (
               select 1 from auth.identities
                where user_id = v_usuario and provider = 'email'
           )
      into v_ja_tem_ident;

    if not v_ja_tem_ident then
        v_dados := jsonb_build_object(
            'id',             gen_random_uuid(),
            'provider_id',    v_usuario::text,
            'user_id',        v_usuario,
            'identity_data',  jsonb_build_object(
                                  'sub',             v_usuario::text,
                                  'email',           v_email,
                                  'email_verified',  true,
                                  'phone_verified',  false
                              ),
            'provider',       'email',
            'email',          v_email,
            'last_sign_in_at', now(),
            'created_at',     now(),
            'updated_at',     now()
        );

        select coalesce(array_agg(c.column_name order by c.ordinal_position), '{}'::text[])
          into v_colunas
          from information_schema.columns c
          join pg_catalog.pg_class t     on t.relname = c.table_name
          join pg_catalog.pg_namespace ns on ns.oid = t.relnamespace and ns.nspname = c.table_schema
          join pg_catalog.pg_attribute a  on a.attrelid = t.oid and a.attname = c.column_name
         where c.table_schema = 'auth'
           and c.table_name = 'identities'
           and c.column_name = any (array(select jsonb_object_keys(v_dados)))
           and a.attgenerated = '';

        select coalesce(array_agg(c.column_name order by c.column_name), '{}'::text[])
          into v_faltando
          from information_schema.columns c
          join pg_catalog.pg_class t     on t.relname = c.table_name
          join pg_catalog.pg_namespace ns on ns.oid = t.relnamespace and ns.nspname = c.table_schema
          join pg_catalog.pg_attribute a  on a.attrelid = t.oid and a.attname = c.column_name
         where c.table_schema = 'auth'
           and c.table_name = 'identities'
           and c.is_nullable = 'NO'
           and c.column_default is null
           and a.attgenerated = ''
           and not (c.column_name = any (v_colunas));

        if array_length(v_faltando, 1) > 0 then
            raise exception 'Colunas obrigatórias não mapeadas em auth.identities: %',
                array_to_string(v_faltando, ', ');
        end if;

        select string_agg(
                   case when c.data_type = 'jsonb'
                        then format('%L', v_dados -> c.column_name)
                        else format('%L', v_dados ->> c.column_name)
                   end,
                   ', ' order by c.ordinal_position)
          into v_valores
          from information_schema.columns c
         where c.table_schema = 'auth'
           and c.table_name = 'identities'
           and c.column_name = any (v_colunas);

        v_sql := 'insert into auth.identities (' || array_to_string(v_colunas, ', ') || ') values (' || v_valores || ')';
        execute v_sql;
    end if;

    -- ------------------------------------------------------------------
    -- 5. Confirmação
    -- ------------------------------------------------------------------
    raise notice 'Administrador pronto: % (papel: administrador).', v_email;
    raise notice 'Entre em https://conexoes-polo1.vercel.app/admin/ com este e-mail e a senha definida acima.';
end;
$$;


-- =============================================================================
-- Conferência: administrators cadastrados e conferência das colunas que o
-- GoTrue exige como string vazia (nunca NULL).
--
-- A contagem de colunas nulas é feita sobre o JSON da linha, para funcionar
-- em qualquer versão do schema (algumas colunas de token não existem em
-- projetos mais antigos).
-- =============================================================================
select
    u.email,
    u.raw_app_meta_data ->> 'papel' as papel,
    u.email_confirmed_at is not null as email_confirmado,
    (select count(*)
       from jsonb_each_text(to_jsonb(u)) k
      where k.key in ('confirmation_token', 'recovery_token', 'email_change_token_new',
                      'email_change', 'phone_change_token', 'phone_change',
                      'reauthentication_token')
        and k.value is null) as colunas_de_token_nulas,
    (select count(*) from auth.identities i
      where i.user_id = u.id and i.provider = 'email') as identidades
from auth.users u
where coalesce(u.raw_app_meta_data ->> 'papel', '') in ('administrador', 'editor', 'leitor')
order by u.created_at desc;
