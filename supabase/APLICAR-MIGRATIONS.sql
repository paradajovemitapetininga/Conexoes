-- =============================================================================
-- Conexões Polo 1 — MIGRATIONS COMPLETAS (arquivo único)
-- -----------------------------------------------------------------------------
-- Para aplicar: Supabase → SQL Editor → New query → cole este arquivo → Run.
-- Contém as migrations versionadas em supabase/migrations/, na ordem.
-- Para instalações existentes, prefira scripts/aplicar-migrations.mjs ou
-- aplique somente a migration ainda pendente pelo fluxo já adotado no projeto.
-- Não contém chave de serviço nem credenciais.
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
-- ## 20260201000000_cms_colunas_oficinas.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 1: oficinas como fonte principal do catálogo
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   1. Acrescenta em public.oficinas as colunas de conteúdo do curso:
--      descricao_curta, descricao, publico_alvo, faixa_etaria, diferencial,
--      o_que_levar, imagem_path, imagem_alt, exige_agendamento,
--      criado_em, atualizado_em.
--   2. Garante status/observacao/ativo em public.horarios.
--   3. Cadastra Violino, Informática e Flauta em oficinas, se ainda não
--      existirem, marcados como exige_agendamento = true (só na 1ª execução).
--   4. Copia para o banco os textos editoriais de curso-conteudo.js, SEM
--      sobrescrever nada que já esteja preenchido (edições do painel vencem).
--
-- Segurança
--   • Idempotente: pode rodar mais de uma vez.
--   • Não apaga tabelas, colunas, registros ou usuários.
--   • Não muda slugs existentes nem políticas de RLS (a leitura pública já
--     cobre as colunas novas; a escrita continua só via admin_executar).
--
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colunas novas em oficinas
-- -----------------------------------------------------------------------------
do $$
declare
    v_primeira_vez boolean;
begin
    -- exige_agendamento só recebe o valor inicial dos 3 cursos na 1ª execução;
    -- depois disso quem manda é o painel.
    v_primeira_vez := not exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'oficinas'
           and column_name = 'exige_agendamento'
    );

    alter table public.oficinas add column if not exists descricao_curta   text;
    alter table public.oficinas add column if not exists descricao         text;
    alter table public.oficinas add column if not exists publico_alvo      text;
    alter table public.oficinas add column if not exists faixa_etaria      text;
    alter table public.oficinas add column if not exists diferencial       text;
    alter table public.oficinas add column if not exists o_que_levar       text;
    alter table public.oficinas add column if not exists imagem_path       text;
    alter table public.oficinas add column if not exists imagem_alt        text;
    alter table public.oficinas add column if not exists exige_agendamento boolean not null default false;
    alter table public.oficinas add column if not exists criado_em         timestamptz not null default now();
    alter table public.oficinas add column if not exists atualizado_em     timestamptz not null default now();

    if v_primeira_vez then
        update public.oficinas
           set exige_agendamento = true
         where slug in ('violino', 'informatica', 'flauta');
    end if;
end;
$$;

comment on column public.oficinas.exige_agendamento is
    'Quando verdadeiro, a página do curso mostra o botão de agendamento pelo WhatsApp em vez da grade de horários.';
comment on column public.oficinas.imagem_path is
    'Caminho do arquivo no bucket catalogo-cursos (Storage). Nunca Base64.';

-- -----------------------------------------------------------------------------
-- 2. Horários: colunas usadas pelo site
-- -----------------------------------------------------------------------------
alter table public.horarios add column if not exists status     text;
alter table public.horarios add column if not exists observacao text;
alter table public.horarios add column if not exists ativo      boolean not null default true;

-- -----------------------------------------------------------------------------
-- 3. atualizado_em automático
-- -----------------------------------------------------------------------------
create or replace function public.oficinas_tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    new.atualizado_em := now();
    return new;
end;
$$;

drop trigger if exists trg_oficinas_atualizado_em on public.oficinas;
create trigger trg_oficinas_atualizado_em
    before update on public.oficinas
    for each row execute function public.oficinas_tocar_atualizado_em();

-- -----------------------------------------------------------------------------
-- 4. Cursos de agendamento: garantir que existam em oficinas
-- -----------------------------------------------------------------------------
-- Categorias: Violino → Cultura e Artes; Informática → Educação e Conhecimento
-- (como no texto atual do site). Flauta fica SEM categoria até o administrador
-- escolher uma no painel: nenhuma informação é inventada.
insert into public.oficinas (nome, categoria_id, ativo, exige_agendamento)
select v.nome,
       (select c.id from public.categorias c where c.nome ilike v.categoria limit 1),
       true,
       true
  from (values
        ('Violino',     '%cultura%'),
        ('Informática', '%educa%'),
        ('Flauta',      null)
       ) as v(nome, categoria)
 where not exists (
        select 1 from public.oficinas o where o.slug = public.slugify(v.nome)
 );

-- -----------------------------------------------------------------------------
-- 5. Conteúdo editorial vindo de curso-conteudo.js
-- -----------------------------------------------------------------------------
-- Só preenche campos vazios. O que o painel já gravou nunca é sobrescrito.
update public.oficinas o
   set descricao_curta = coalesce(nullif(btrim(o.descricao_curta), ''), nullif(v.descricao_curta, '')),
       descricao       = coalesce(nullif(btrim(o.descricao), ''),       nullif(v.descricao, '')),
       publico_alvo    = coalesce(nullif(btrim(o.publico_alvo), ''),    nullif(v.publico, '')),
       diferencial     = coalesce(nullif(btrim(o.diferencial), ''),     nullif(v.diferencial, '')),
       o_que_levar     = coalesce(nullif(btrim(o.o_que_levar), ''),     nullif(v.o_que_levar, '')),
       imagem_alt      = coalesce(nullif(btrim(o.imagem_alt), ''),      nullif(v.alt, ''))
  from (values
    ($c$teatro$c$, $c$Teatro no Polo 1, com turmas de manhã e à tarde para quem quer entrar em cena e trabalhar em grupo.$c$, $c$O curso de Teatro pertence à área de Cultura e Artes e se encontra às segundas-feiras em três turmas: 8h, 15h e 16h. Nas aulas você pratica leitura de texto, fala e movimento em grupo, construindo cenas com a turma. É a opção de cena do catálogo, com horários de manhã e de tarde.$c$, null, $c$É o teatro com turmas de manhã e à tarde, enquanto o Teatro juvenil adulto acontece apenas à noite.$c$, null, null),
    ($c$teatro-juvenil-adulto$c$, $c$Teatro para jovens e adultos, com aula única às segundas à noite, das 18h às 19h.$c$, $c$Voltado para jovens e adultos, o Teatro juvenil adulto ocupa a segunda-feira à noite, das 18h às 19h, na área de Cultura e Artes. O trabalho se concentra em texto, interpretação e montagem de cenas para o grupo. É a única turma de teatro do catálogo com horário noturno.$c$, $c$Jovens e adultos$c$, $c$Único curso de teatro com o público de jovens e adultos no nome e com aula somente à noite.$c$, null, null),
    ($c$alongamento$c$, $c$Alongamento com turmas de manhã e à noite, para cuidar da postura e da mobilidade do corpo.$c$, $c$No curso de Alongamento, os alunos desenvolvem a flexibilidade, a mobilidade articular e a postura corporal, promovendo o equilíbrio, a redução do estresse e o bem-estar físico e mental. As aulas são ideais para liberar tensões diárias e revitalizar a energia do corpo. O curso tem turma à quinta de manhã e outra à terça à noite.$c$, null, $c$São duas turmas de alongamento no catálogo — esta, à quinta de manhã e à terça à noite, e o Alongamento Danjeon, de segunda-feira de manhã.$c$, null, $c$Participante executando um alongamento em uma sala de dança.$c$),
    ($c$alongamento-danjeon$c$, $c$Alongamento Danjeon: aula de segunda de manhã com alongamentos guiados no estilo danjeon.$c$, $c$Alongamento Danjeon é a aula de alongamento que roda às segundas-feiras de manhã, das 8h às 9h, na área de Esporte e Lazer. O horário é dedicado a alongamentos no estilo danjeon, com acompanhamento do professor ao longo de toda a turma. É uma opção para alongar o corpo antes do resto do dia, em grupo separado do curso de Alongamento.$c$, null, $c$É a segunda turma de alongamento do catálogo: a Danjeon é de segunda de manhã, e o Alongamento, de quinta de manhã e terça à noite.$c$, null, null),
    ($c$hapkido$c$, $c$Hapkido no Polo 1: turmas de segunda de manhã e quarta à tarde, com a arte marcial coreana.$c$, $c$Hapkido é o curso de arte marcial coreana da Conexões Polo 1 e tem duas turmas: segunda-feira, das 9h às 10h, e quarta-feira, das 16h às 17h. As aulas trabalham os movimentos da modalidade, com chutes, golpes e defesa. Por ter turmas nos dois períodos, dá para encaixar o treino na rotina da manhã ou da tarde.$c$, null, $c$São apenas duas turmas, uma na segunda de manhã e outra na quarta à tarde, para encaixar o treino no turno mais conveniente.$c$, null, null),
    ($c$danca-jazz-iniciante$c$, $c$Dança com estilo Jazz para iniciantes: uma aula por semana, quinta de manhã, às 9h30.$c$, $c$Dança / Jazz iniciante é a turma de entrada no Jazz do Polo 1: uma aula por semana, às quintas-feiras de manhã, das 9h30 às 10h30. O trabalho percorre os passos básicos do estilo, com o grupo acompanhando a música e o ritmo da aula. Quem já tem vivência com dança faz o Jazz intermediário, não esta turma.$c$, null, $c$É a turma inicial do Jazz, enquanto o nível intermediário exige vivência prévia e o Jazz infantojuvenil tem faixa própria.$c$, null, null),
    ($c$jazz-intermediario$c$, $c$Jazz de nível intermediário, para quem já dança e quer aprofundar técnica, giros e saltos.$c$, $c$O curso de Jazz Intermediário é voltado para quem já possui vivência na dança e busca aprimorar sua técnica, musicalização e expressão artística. As aulas exploram coreografias dinâmicas, giros, saltos e a expressividade característica do jazz, promovendo o desenvolvimento técnico, a flexibilidade e a consciência corporal. É a turma de Jazz de nível intermediário, acima do grupo iniciante.$c$, null, $c$É o único Jazz de nível intermediário do catálogo, acima do Jazz iniciante e separado do infantojuvenil.$c$, null, $c$Bailarina executando um salto no meio de uma aula de jazz.$c$),
    ($c$jazz-infantojuvenil$c$, $c$Jazz infantojuvenil: aula de quinta às 16h, com foco no público de crianças e jovens.$c$, $c$O Jazz infantojuvenil é a turma de Jazz para o público de crianças e jovens, com aula às quintas-feiras, das 16h às 17h. O trabalho segue a proposta do estilo na faixa infantojuvenil, com os passos do jazz e as coreografias da turma. Não se confunde com o Jazz iniciante, que é o primeiro contato com o estilo, nem com o intermediário.$c$, $c$Crianças e jovens$c$, $c$É a única turma de Jazz com público infantojuvenil, ao lado do grupo iniciante e do intermediário.$c$, null, null),
    ($c$capoeira$c$, $c$Capoeira no Polo 1: aula de quarta de manhã com ginga, ritmo e expressão cultural.$c$, $c$No curso de Capoeira, os alunos desenvolvem a agilidade, a coordenação motora, o ritmo e a expressão cultural através da ginga e dos movimentos característicos. As aulas estimulam a disciplina, a socialização e o bem-estar físico e mental. A turma é de quarta-feira de manhã, na área de Esporte e Lazer.$c$, null, $c$É a turma de capoeira de quarta-feira de manhã, enquanto o Abadá Capoeira é a aula de terça à tarde.$c$, null, $c$Grupo de capoeira durante uma roda, com alunos de RDC junto à capoeira.$c$),
    ($c$abada-capoeira$c$, $c$Abadá Capoeira: turma de terça à tarde, em aula separada da Capoeira de quarta.$c$, $c$Abadá Capoeira é o curso de capoeira das terças-feiras, das 16h às 17h, na área de Esporte e Lazer. A aula reúne a prática da ginga e do ritmo do estilo, em uma turma própria, com acompanhamento próprio. É uma classe separada da aula de Capoeira, que acontece às quartas de manhã, e as duas têm professores diferentes.$c$, null, $c$É a turma de capoeira de terça à tarde, com professor diferente do curso de Capoeira de quarta-feira de manhã.$c$, null, null),
    ($c$sapateado-juvenil-e-adulto$c$, $c$Sapateado para jovens e adultos, com aula de quinta às 10h45 no Polo 1.$c$, $c$Sapateado juvenil e adulto é uma oficina de Cultura e Artes que se encontra às quintas-feiras, às 10h45. A turma trabalha o gesto do sapateado, o ritmo e a leitura da música, reunindo jovens e adultos na mesma aula. É o único curso dedicado ao sapateado no catálogo do Polo 1.$c$, $c$Jovens e adultos$c$, $c$É o único curso de sapateado do catálogo e reúne jovens e adultos na mesma aula.$c$, null, null),
    ($c$tenis-de-mesa$c$, $c$Tênis de mesa no Polo 1: cinco turmas na semana para aprender a modalidade e jogar.$c$, $c$O curso de Tênis de Mesa ensina técnicas e regras da modalidade, desenvolvendo agilidade, coordenação motora, foco e reflexos rápidos. As aulas promovem o espírito esportivo, a concentração e a saúde física, sendo ideal para todas as idades e estimulando o desenvolvimento pessoal de cada aluno. São cinco turmas espalhadas pela semana, de terça a sexta-feira.$c$, $c$Todas as idades$c$, $c$É o curso de tênis de mesa completo, com cinco turmas, enquanto o Tênis de mesa iniciante é a porta de entrada com aulas de uma hora.$c$, null, $c$Aluno jogando tênis de mesa em uma mesa oficial.$c$),
    ($c$tenis-de-mesa-iniciante$c$, $c$Tênis de mesa para iniciantes: aulas de segunda e quinta às 14h, de uma hora.$c$, $c$Tênis de mesa iniciante é a turma de entrada na modalidade, com aulas de uma hora às segundas-feiras e às quintas-feiras, ambas às 14h. O foco está nos primeiros passos: postura do corpo, movimentos básicos do jogo e as regras da modalidade. É o ponto de partida antes das turmas de Tênis de Mesa, que são mais longas.$c$, null, $c$É a turma inicial da modalidade, com aulas de uma hora, ao contrário das turmas de Tênis de Mesa, que duram de uma a três horas.$c$, null, null),
    ($c$futebol-kids$c$, $c$Futebol Kids: aulas de segunda e quinta às 15h, a turma de futebol das crianças.$c$, $c$O Futebol Kids reúne as duas turmas de futebol infantil do Polo 1: uma às segundas-feiras e outra às quintas-feiras, ambas das 15h às 16h. As aulas têm a bola como centro, na área de Esporte e Lazer. É a porta de entrada das crianças no futebol, separada do Futebol masc., que é a turma dos jovens.$c$, $c$Crianças$c$, $c$É a única turma de futebol para crianças; o Futebol masc. atende os jovens, em outro dia e horário.$c$, null, null),
    ($c$futebol-masc$c$, $c$Futebol masc. para jovens: duas turmas às terças-feiras, às 16h e às 17h.$c$, $c$Futebol masc. é a turma de futebol dos jovens e tem duas aulas às terças-feiras, das 16h às 17h e das 17h às 18h. O trabalho acontece com a bola no centro das atividades, na área de Esporte e Lazer. Fica separada do Futebol Kids, que atende as crianças em outros dias e horários.$c$, $c$Jovens$c$, $c$É a turma de futebol dos jovens, com duas turmas de terça à tarde, enquanto o Futebol Kids atende as crianças.$c$, null, null),
    ($c$desenho$c$, $c$Desenho todas as quartas-feiras, em cinco turmas do começo da manhã até o fim da noite.$c$, $c$Desenho é uma das oficinas com mais opções de horário: todas as quartas-feiras, às 9h, 14h, 16h, 17h e 18h. Cada turma se dedica ao traço e à criação de imagens, com acompanhamento da professora. Como as aulas se encontram em turnos diferentes, dá para escolher o que encaixa na rotina.$c$, null, $c$É a única oficina com cinco turmas na mesma semana, todas às quartas-feiras, da manhã à noite.$c$, null, null),
    ($c$musicalizacao$c$, $c$Musicalização com aulas de quinta em três turnos, para cantar e explorar o mundo dos sons.$c$, $c$Musicalização pertence à área de Educação e Conhecimento e acontece às quintas-feiras em três horários: 9h, 14h e 18h. Nas aulas a turma canta, ouve e experimenta sons, trabalhando ritmo e escuta em grupo. É a oficina de exploração musical do catálogo, diferente do Coral, que se encontra às segundas-feiras.$c$, null, $c$É a única oficina de música realizada em três turnos de quinta-feira, enquanto o Coral é às segundas e a Bateria às terças.$c$, null, null),
    ($c$violao$c$, $c$Violão em três turmas nas sextas-feiras, com aulas às 16h, 17h e 18h.$c$, $c$O curso de Violão pertence à área de Educação e Conhecimento e ocupa as sextas-feiras, em três turmas: 16h, 17h e 18h. Nas aulas se toca em grupo, com tempo para aprender, repetir o que foi visto e tirar dúvidas. É o violão sem nível indicado no nome; as turmas de iniciante infantil, iniciante juvenil e intermediário/avançado ficam separadas.$c$, null, $c$É o único violão do catálogo sem nível no nome, ao lado das turmas de infantil, juvenil, iniciante e intermediário/avançado.$c$, null, null),
    ($c$violao-iniciante-infantil$c$, $c$Violão iniciante para crianças: aulas de segunda e quinta à tarde, na primeira etapa.$c$, $c$Violão iniciante infantil é a porta de entrada do instrumento para as crianças, com aulas de uma hora às segundas-feiras (14h) e às quintas-feiras (15h). O trabalho começa do zero: postura, afinação e os primeiros acordes, com o professor da turma acompanhando cada aluno. Para quem já passou por aqui, o caminho segue para o Violão iniciante juvenil.$c$, $c$Crianças$c$, $c$É o único violão com público infantil, com aulas de uma hora antes do Violão iniciante juvenil.$c$, null, null),
    ($c$violao-iniciante-juvenil$c$, $c$Violão iniciante para jovens: aula de segunda à tarde, no começo da caminhada.$c$, $c$O Violão iniciante juvenil é a turma de violão para quem já é jovem e está começando. A aula acontece às segundas-feiras, das 15h às 16h, e introduz o aluno no instrumento a partir do básico. Quem já domina o início e quer subir de nível faz o Violão intermediário/avançado.$c$, $c$Jovens$c$, $c$É a única turma de violão para jovens, enquanto o infantil atende crianças e o intermediário/avançado não tem faixa definida.$c$, null, null),
    ($c$violao-juvenil-e-adulto-iniciante$c$, $c$Violão para jovens e adultos que estão começando: aula de quinta de manhã, às 10h.$c$, $c$Violão juvenil e adulto iniciante atende quem é jovem ou adulto e quer começar a tocar. A turma se encontra às quintas-feiras de manhã, das 10h às 11h, na área de Educação e Conhecimento. É a porta de entrada do instrumento na faixa juvenil e adulta, diferente do Violão iniciante infantil e do iniciante juvenil. Quem já tem base avança para o Violão intermediário/avançado.$c$, $c$Jovens e adultos$c$, $c$É o único violão que reúne jovens e adultos no mesmo nível iniciante, às quintas de manhã.$c$, null, null),
    ($c$violao-intermediario-avancado$c$, $c$Violão intermediário e avançado para quem já toca: aula de quinta às 16h.$c$, $c$O Violão intermediário/avançado é a turma para quem já tem base no instrumento e quer subir de nível. As aulas acontecem às quintas-feiras, das 16h às 17h, na área de Educação e Conhecimento. É a etapa mais adiantada do violão no catálogo, acima de todas as turmas iniciantes.$c$, null, $c$É o único violão de nível intermediário/avançado do catálogo, acima de todas as turmas iniciantes.$c$, null, null),
    ($c$xadrez$c$, $c$Xadrez com três turmas às terças-feiras, à tarde e à noite, para quem gosta de jogo de tabuleiro.$c$, $c$O Xadrez é uma oficina da área de Educação e Conhecimento com três turmas às terças-feiras: 15h, 18h e 19h. A aula se organiza em torno do jogo de tabuleiro, com as partidas e o estudo de posições. É o único curso de estratégia do catálogo, e o único com turmas à tarde e à noite no mesmo dia.$c$, null, $c$É o único curso de xadrez do catálogo, com três turmas na terça-feira, incluindo a faixa da tarde e da noite.$c$, null, null),
    ($c$ingles$c$, $c$Inglês com duas turmas às quintas-feiras: uma às 17h e outra às 18h.$c$, $c$O curso de Inglês pertence à área de Educação e Conhecimento e tem duas turmas às quintas-feiras, das 17h às 18h e das 18h às 19h. A aula trabalha o idioma em sala, com prática de conversa, vocabulário e escrita no ritmo da turma. São os dois únicos horários de inglês do catálogo, no mesmo dia e em turnos diferentes.$c$, null, $c$É o único curso de idiomas do catálogo, com duas turmas no mesmo dia e em turnos diferentes.$c$, null, null),
    ($c$coral$c$, $c$Coral em três turmas às segundas-feiras, para cantar em grupo e trabalhar afinação.$c$, $c$O Coral é uma oficina de Cultura e Artes com três turmas às segundas-feiras, às 15h, 16h e 17h. O trabalho é de canto em conjunto, com atenção à afinação, ao timbre e à entrada de cada voz no grupo. Diferente da Musicalização, que explora os sons de forma mais livre, aqui a proposta é cantar juntos.$c$, null, $c$É o único coral do catálogo, com três turmas na segunda-feira, enquanto as outras oficinas de música tratam do som de outro jeito.$c$, null, null),
    ($c$bateria$c$, $c$Bateria com seis turmas às terças-feiras, do começo da tarde até o fim da noite.$c$, $c$A Bateria é a oficina de percussão do Polo 1 e funciona às terças-feiras em seis turmas: 14h, 15h, 16h, 17h, 18h e 19h. O tempo da aula é dedicado ao ritmo e à prática da percussão em conjunto, com acompanhamento do professor. É a única oficina de percussão do catálogo e a que ocupa a terça-feira do início da tarde até o fim da noite.$c$, null, $c$É a oficina de percussão do catálogo e a única com seis turmas na mesma noite de terça-feira.$c$, null, null),
    ($c$fanfarra$c$, $c$Fanfarra: uma aula de quinta às 17h, com música e tocadas em conjunto.$c$, $c$A Fanfarra é uma oficina de Cultura e Artes que se encontra às quintas-feiras, das 17h às 18h. Na aula, a turma toca em conjunto, trabalhando música e a organização do som do grupo. É uma oficina de música com horário único no catálogo, diferente do Coral, da Bateria e da Musicalização.$c$, null, $c$É a única Fanfarra do catálogo, com um único horário às quintas às 17h.$c$, null, null),
    ($c$artesanato$c$, $c$Artesanato às terças-feiras, em três turmas à tarde, para criar peças com as mãos.$c$, $c$Artesanato aparece em três turmas às terças-feiras, às 15h, 16h e 17h, dentro da área de Cultura e Artes. O tempo da aula é dedicado à prática do artesanato, com espaço para cada aluno produzir suas peças e trocar ideias com a turma. É a oficina de artesanato sem público específico no nome, ao contrário do Artesanato infantil, que é a turma da noite para crianças.$c$, null, $c$É a oficina de artesanato com três turmas à tarde, separada do Artesanato infantil, que é a turma noturna para crianças.$c$, null, null),
    ($c$artesanato-infantil$c$, $c$Artesanato para crianças: uma turma à noite, segunda-feira, das 18h às 19h.$c$, $c$O Artesanato infantil é a turma da noite para crianças, às segundas-feiras, das 18h às 19h, na área de Cultura e Artes. A aula é dedicada à prática do artesanato com as crianças, com tempo para cada uma produzir suas peças ao longo do horário. É a única turma de artesanato com público infantil e a única que começa às 18h.$c$, $c$Crianças$c$, $c$É a única turma de artesanato marcada como infantil e a única que começa às 18h.$c$, null, null),
    ($c$ballet$c$, $c$Ballet às quintas-feiras, com turmas para crianças de 4 a 5 anos e de 6 a 10 anos.$c$, $c$O Ballet é uma oficina de Cultura e Artes que se encontra às quintas-feiras, com aulas às 14h, 15h e 18h. As turmas são separadas por faixa etária: uma para crianças de 4 a 5 anos e outra para as de 6 a 10 anos. O trabalho percorre os passos básicos do ballet, com atenção à postura e ao uso do corpo.$c$, $c$Crianças de 4 a 5 anos e de 6 a 10 anos$c$, $c$É o único curso do catálogo com faixa etária registrada por turma, ao lado do Ballet juvenil adulto.$c$, null, null),
    ($c$ballet-juvenil-adulto$c$, $c$Ballet para jovens e adultos: aula única de quinta, das 17h às 18h.$c$, $c$O Ballet juvenil adulto é a turma de ballet para jovens e adultos, com aula às quintas-feiras, das 17h às 18h, na área de Cultura e Artes. A aula trabalha os passos do ballet com o grupo de idade, em uma proposta diferente das turmas infantis. É a única turma de ballet voltada a jovens e adultos, enquanto as demais atendem crianças.$c$, $c$Jovens e adultos$c$, $c$É a única turma de ballet para jovens e adultos, às 17h, enquanto as turmas de crianças têm faixas de 4 a 5 e de 6 a 10 anos.$c$, null, null),
    ($c$expressao-corporal-adulto$c$, $c$Expressão corporal para adultos: aula de quinta à noite, das 19h às 20h.$c$, $c$A Expressão corporal adulto é uma oficina de Cultura e Artes que acontece às quintas-feiras, das 19h às 20h. A aula usa o corpo e o gesto como material de trabalho, em um grupo de adultos. É a única oficina de expressão corporal do catálogo e não se confunde com o Ballet juvenil adulto, que trabalha a dança clássica.$c$, $c$Adultos$c$, $c$É a única oficina de expressão corporal do catálogo, enquanto o ballet para maiores trabalha a dança clássica.$c$, null, null)
  ) as v(slug, descricao_curta, descricao, publico, diferencial, o_que_levar, alt)
 where o.slug = v.slug;

-- -----------------------------------------------------------------------------
-- 6. Conferência (rode à parte)
-- -----------------------------------------------------------------------------
--   select nome, slug, ativo, exige_agendamento,
--          descricao_curta is not null as tem_resumo
--     from public.oficinas order by nome;

-- #############################################################################
-- ## 20260201000100_cms_campos_e_admin_operacoes.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2: campos novos do curso e operações do painel
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   1. Acrescenta em public.oficinas os campos que faltavam para o painel
--      administer o conteúdo do curso:
--        objetivos, orientacoes,
--        cor_destaque, cor_periodo, cor_vagas, cor_vagas_destaque.
--      (descricao_curta, descricao, publico_alvo, faixa_etaria, diferencial,
--      o_que_levar, imagem_path, imagem_alt e exige_agendamento já foram
--      criados pela migration 20260201000000_cms_colunas_oficinas.sql.)
--   2. Acrescenta public.horarios.faixa_etaria: a faixa etária é por TURMA,
--      não só por curso (o Ballet tem turmas de 4 a 5 e de 6 a 10 anos).
--   3. Troca public.admin_executar por uma versão que aceita os campos novos
--      em criar_curso e atualizar_curso, valida o tamanho de cada texto no
--      servidor e permite limpar um campo (texto vazio grava null).
--
-- Regras de escrita (continuam as mesmas da Parte 1)
--   • Nenhuma política de INSERT/UPDATE/DELETE: a única porta de escrita
--     continua sendo public.admin_executar, que exige papel (administrador ou
--     editor) e token de reautenticação de uso único.
--   • A senha do administrador NUNCA chega ao banco: ela é conferida na Edge
--     Function admin-ops, que emite o token de uso único.
--   • Toda alteração continua sendo registrada em public.admin_auditoria.
--
-- Papéis (não muda)
--   • administrador: gerencia conteúdo E contas administrativas.
--   • editor: gerencia conteúdo, mas não contas administrativas.
--   • leitor: só lê.
--
-- Idempotente: pode rodar mais de uma vez.
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colunas novas
-- -----------------------------------------------------------------------------
alter table public.oficinas add column if not exists objetivos          text;
alter table public.oficinas add column if not exists orientacoes        text;
alter table public.oficinas add column if not exists cor_destaque       text;
alter table public.oficinas add column if not exists cor_periodo        text;
alter table public.oficinas add column if not exists cor_vagas          text;
alter table public.oficinas add column if not exists cor_vagas_destaque text;
alter table public.horarios add column if not exists faixa_etaria       text;

comment on column public.oficinas.objetivos is
    'Objetivos do curso. Texto livre; a página do curso mostra só se houver.';
comment on column public.oficinas.orientacoes is
    'Orientações para quem vai participar (o que vestir, o que trazer).';
comment on column public.oficinas.cor_destaque is
    'Cor de destaque do curso (#rrggbb). Vazio usa a cor padrão do site.';
comment on column public.horarios.faixa_etaria is
    'Faixa etária da turma. A faixa etária por curso fica em oficinas.faixa_etaria.';

-- -----------------------------------------------------------------------------
-- 2. Auxiliares de validação (mensagens de erro previsíveis)
-- -----------------------------------------------------------------------------

-- Texto opcional: devolve null quando vazio e recusa textos grandes demais.
-- O campo que passou do limite vem no hint, para o painel saber o que corrigir.
create or replace function public.texto_ou_null(p_texto text, p_max integer, p_campo text)
returns text
language plpgsql
immutable
as $$
begin
    if p_texto is null then
        return null;
    end if;

    if length(p_texto) > p_max then
        raise exception 'campo_invalido'
            using errcode = '22023', hint = 'campo_invalido:' || p_campo;
    end if;

    return nullif(btrim(p_texto), '');
end;
$$;

-- Booleano tolerante: aceita "sim"/"não"/"true"/"false" vindos do formulário.
create or replace function public.booleano_ou_null(p_texto text)
returns boolean
language plpgsql
immutable
as $$
begin
    if p_texto is null or btrim(p_texto) = '' then
        return null;
    end if;

    if lower(btrim(p_texto)) in ('true', 't', '1', 'sim', 'yes', 'y') then
        return true;
    end if;

    if lower(btrim(p_texto)) in ('false', 'f', '0', 'nao', 'não', 'no', 'n') then
        return false;
    end if;

    raise exception 'campo_invalido'
        using errcode = '22023', hint = 'campo_invalido:exige_agendamento';
end;
$$;

-- Cor no formato #rrggbb. Vazio deixa o curso usar a cor padrão do site.
create or replace function public.cor_ou_null(p_texto text, p_campo text)
returns text
language plpgsql
immutable
as $$
declare
    v_valor text;
begin
    if p_texto is null then
        return null;
    end if;

    v_valor := nullif(btrim(p_texto), '');
    if v_valor is null then
        return null;
    end if;

    if v_valor !~ '^#[0-9A-Fa-f]{6}$' then
        raise exception 'campo_invalido'
            using errcode = '22023', hint = 'campo_invalido:' || p_campo;
    end if;

    return lower(v_valor);
end;
$$;

-- Caminho da imagem dentro do bucket. Só aceita cursos/<pasta>/<arquivo>.<ext>
-- com os formatos permitidos — assim ninguém grava um caminho arbitrário
-- ( nem sai do bucket ) pelo painel.
create or replace function public.caminho_imagem_ou_null(p_texto text)
returns text
language plpgsql
immutable
as $$
declare
    v_valor text;
begin
    if p_texto is null then
        return null;
    end if;

    v_valor := nullif(btrim(p_texto), '');
    if v_valor is null then
        return null;
    end if;

    -- A pasta não aceita ponto nem barra, então não há como sair do bucket.
    if length(v_valor) > 300
       or v_valor !~ '^cursos/[a-z0-9_-]+/[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp)$' then
        raise exception 'campo_invalido'
            using errcode = '22023', hint = 'campo_invalido:imagem_path';
    end if;

    return v_valor;
end;
$$;

revoke all on function public.texto_ou_null(text, integer, text) from public, anon, authenticated;
revoke all on function public.booleano_ou_null(text) from public, anon, authenticated;
revoke all on function public.cor_ou_null(text, text) from public, anon, authenticated;
revoke all on function public.caminho_imagem_ou_null(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Contrato de admin_executar (a função abaixo é a de 20260101000300 com os
--    ramos de curso ampliados)
--
--   criar_curso     { nome, categoria_id, ativo?,
--                      descricao?, descricao_curta?, publico_alvo?, faixa_etaria?,
--                      diferencial?, o_que_levar?, imagem_path?, imagem_alt?,
--                      objetivos?, orientacoes?, exige_agendamento?,
--                      cor_destaque?, cor_periodo?, cor_vagas?, cor_vagas_destaque? }
--   atualizar_curso { id, nome?, descricao?, categoria_id?, ativo?,
--                      + todos os campos opcionais de criar_curso }
--
--   • Campo ausente no pedido = o valor atual é preservado.
--   • Texto vazio no pedido = o campo é gravado como null (limpa).
--   • Tamanhos máximos são conferidos no servidor (public.texto_ou_null).
--   • A cor só é aceita no formato #rrggbb (public.cor_ou_null).
--   • O caminho da imagem só é aceito dentro de cursos/<pasta>/<arquivo>.<ext>
--     (public.caminho_imagem_ou_null).
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 3. admin_executar com os campos novos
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

        insert into public.oficinas (
            nome, slug, categoria_id,
            descricao, descricao_curta, publico_alvo, faixa_etaria,
            diferencial, o_que_levar,
            imagem_path, imagem_alt, objetivos, orientacoes,
            exige_agendamento,
            cor_destaque, cor_periodo, cor_vagas, cor_vagas_destaque,
            ativo
        ) values (
            v_nome,
            v_slug,
            v_id,
            public.texto_ou_null(p_dados ->> 'descricao',         8000, 'descricao'),
            public.texto_ou_null(p_dados ->> 'descricao_curta',   300, 'descricao_curta'),
            public.texto_ou_null(p_dados ->> 'publico_alvo',      300, 'publico_alvo'),
            public.texto_ou_null(p_dados ->> 'faixa_etaria',      120, 'faixa_etaria'),
            public.texto_ou_null(p_dados ->> 'diferencial',      2000, 'diferencial'),
            public.texto_ou_null(p_dados ->> 'o_que_levar',      2000, 'o_que_levar'),
            public.caminho_imagem_ou_null(p_dados ->> 'imagem_path'),
            public.texto_ou_null(p_dados ->> 'imagem_alt',        300, 'imagem_alt'),
            public.texto_ou_null(p_dados ->> 'objetivos',        3000, 'objetivos'),
            public.texto_ou_null(p_dados ->> 'orientacoes',      3000, 'orientacoes'),
            coalesce(public.booleano_ou_null(p_dados ->> 'exige_agendamento'), false),
            public.cor_ou_null(p_dados ->> 'cor_destaque',       'cor_destaque'),
            public.cor_ou_null(p_dados ->> 'cor_periodo',        'cor_periodo'),
            public.cor_ou_null(p_dados ->> 'cor_vagas',          'cor_vagas'),
            public.cor_ou_null(p_dados ->> 'cor_vagas_destaque', 'cor_vagas_destaque'),
            coalesce(public.booleano_ou_null(p_dados ->> 'ativo'), true)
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

        -- Cada campo opcional só é trocado quando a chave está presente no
        -- pedido. Texto vazio limpa o campo (grava null).
        update public.oficinas o
           set nome        = coalesce(nullif(btrim(coalesce(p_dados ->> 'nome', '')), ''), o.nome),
               descricao   = case when p_dados ? 'descricao'
                                   then public.texto_ou_null(p_dados ->> 'descricao', 8000, 'descricao')
                                   else o.descricao end,
               descricao_curta = case when p_dados ? 'descricao_curta'
                                   then public.texto_ou_null(p_dados ->> 'descricao_curta', 300, 'descricao_curta')
                                   else o.descricao_curta end,
               publico_alvo = case when p_dados ? 'publico_alvo'
                                   then public.texto_ou_null(p_dados ->> 'publico_alvo', 300, 'publico_alvo')
                                   else o.publico_alvo end,
               faixa_etaria = case when p_dados ? 'faixa_etaria'
                                   then public.texto_ou_null(p_dados ->> 'faixa_etaria', 120, 'faixa_etaria')
                                   else o.faixa_etaria end,
               diferencial = case when p_dados ? 'diferencial'
                                   then public.texto_ou_null(p_dados ->> 'diferencial', 2000, 'diferencial')
                                   else o.diferencial end,
               o_que_levar = case when p_dados ? 'o_que_levar'
                                   then public.texto_ou_null(p_dados ->> 'o_que_levar', 2000, 'o_que_levar')
                                   else o.o_que_levar end,
               imagem_path = case when p_dados ? 'imagem_path'
                                   then public.caminho_imagem_ou_null(p_dados ->> 'imagem_path')
                                   else o.imagem_path end,
               imagem_alt = case when p_dados ? 'imagem_alt'
                                   then public.texto_ou_null(p_dados ->> 'imagem_alt', 300, 'imagem_alt')
                                   else o.imagem_alt end,
               objetivos = case when p_dados ? 'objetivos'
                                   then public.texto_ou_null(p_dados ->> 'objetivos', 3000, 'objetivos')
                                   else o.objetivos end,
               orientacoes = case when p_dados ? 'orientacoes'
                                   then public.texto_ou_null(p_dados ->> 'orientacoes', 3000, 'orientacoes')
                                   else o.orientacoes end,
               exige_agendamento = case when p_dados ? 'exige_agendamento'
                                   then coalesce(public.booleano_ou_null(p_dados ->> 'exige_agendamento'), o.exige_agendamento)
                                   else o.exige_agendamento end,
               cor_destaque = case when p_dados ? 'cor_destaque'
                                   then public.cor_ou_null(p_dados ->> 'cor_destaque', 'cor_destaque')
                                   else o.cor_destaque end,
               cor_periodo = case when p_dados ? 'cor_periodo'
                                   then public.cor_ou_null(p_dados ->> 'cor_periodo', 'cor_periodo')
                                   else o.cor_periodo end,
               cor_vagas = case when p_dados ? 'cor_vagas'
                                   then public.cor_ou_null(p_dados ->> 'cor_vagas', 'cor_vagas')
                                   else o.cor_vagas end,
               cor_vagas_destaque = case when p_dados ? 'cor_vagas_destaque'
                                   then public.cor_ou_null(p_dados ->> 'cor_vagas_destaque', 'cor_vagas_destaque')
                                   else o.cor_vagas_destaque end,
               categoria_id = case when p_dados ? 'categoria_id'
                                   then v_id2
                                   else o.categoria_id end,
               ativo       = case when p_dados ? 'ativo'
                                   then coalesce(public.booleano_ou_null(p_dados ->> 'ativo'), o.ativo)
                                   else o.ativo end
         where o.id = v_id
        returning to_jsonb(o) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'oficinas', v_id::text, v_depois ->> 'nome',
            'Curso atualizado: ' || coalesce(v_depois ->> 'nome', '')
                || coalesce(
                    ' (' || nullif(btrim(coalesce(p_dados ->> 'motivo', '')), '') || ')',
                    ''
                ),
            v_antes, v_depois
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
-- ## 20260201000200_cms_status_e_dia.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2: convenções de horário e de status de vagas
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   Ajusta três restrições da tabela public.horarios que estão em conflito
--   com o que o site, o painel e os testes já usam. Sem esta correção, o
--   painel administrativo NÃO CONSEGUIA salvar um horário em produção.
--
-- 1. dia_semana: 0 = domingo … 6 = sábado
--    A restrição antiga aceitava apenas de 2 a 6 — ou seja, bloqueava
--    domingo (0) e segunda-feira (1). O site (dados.js, função nomeDia), o
--    painel (admin/horarios.html) e os testes usam 0 = domingo. A restrição
--    é que estava errada.
--
-- 2. status de vagas: os rótulos que o painel já oferece
--    A restrição antiga aceitava só 'disponivel', 'sem_vagas' e
--    'indisponivel'. O painel oferece 'Vagas disponíveis', 'Últimas vagas',
--    'Vagas esgotadas', 'Lista de espera' e 'Turma confirmada', e o site
--    mostra o rótulo como está. Gravar qualquer uma dessas opções era
--    recusado pelo banco. Os códigos antigos continuam aceitos, para não
--    quebrar nenhum registro legado.
--
-- 3. hora_fim pode ser igual a hora_inicio
--    Existe uma turma (Sapateado juvenil e adulto, quinta às 10h45) que só
--    tem hora de início — o horário de término não foi informado pela
--    instituição. Com a restrição antiga (fim > início) esse registro não
--    cabia no banco. Agora o site mostra um horário único quando o fim é
--    igual ao início, sem inventar hora de término.
--
-- Observação: o painel continua exigindo hora de término ao cadastrar um
-- horário novo (admin_executar). Esta migration só abre a possibilidade
-- para o caso legítimo de "ainda não informado".
--
-- Idempotente: pode rodar mais de uma vez.
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Dia da semana: 0 = domingo … 6 = sábado
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_dia_semana_check;
alter table public.horarios add constraint horarios_dia_semana_check
    check (dia_semana >= 0 and dia_semana <= 6);

comment on column public.horarios.dia_semana is
    'Dia da semana: 0 = domingo, 1 = segunda-feira, 2 = terça-feira, 3 = quarta-feira, 4 = quinta-feira, 5 = sexta-feira, 6 = sábado. Mesma convenção do site e do painel.';

-- -----------------------------------------------------------------------------
-- 2. Status de vagas: os rótulos do painel
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_status_check;
alter table public.horarios add constraint horarios_status_check
    check (status in (
        'Vagas disponíveis',
        'Últimas vagas',
        'Vagas esgotadas',
        'Lista de espera',
        'Turma confirmada',
        'disponivel',
        'sem_vagas',
        'indisponivel'
    ));

comment on column public.horarios.status is
    'Situação das vagas. Rótulos do painel: Vagas disponíveis, Últimas vagas, Vagas esgotadas, Lista de espera, Turma confirmada.';

-- -----------------------------------------------------------------------------
-- 3. Hora de término pode ser igual à de início (turma sem término informado)
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_check;
alter table public.horarios add constraint horarios_check
    check (hora_fim >= hora_inicio);

-- #############################################################################
-- ## 20260201000300_storage_catalogo_cursos.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2: bucket das imagens dos cursos
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   1. Cria o bucket público "catalogo-cursos", onde ficam as imagens dos
--      cursos. As imagens são lidas pelo site público (o visitante precisa ver
--      a foto do curso), mas NENHUM pode gravar nele pela API: a única
--      escrita é feita pela Edge Function admin-midia, que confere a senha
--      do administrador e o papel antes de gravar.
--   2. Limita o tamanho para 5 MB e restringe os tipos aceitos a
--      JPG/JPEG, PNG e WEBP.
--
-- Por que o bucket é público
--   A imagem é conteúdo publicado do curso, como o texto e o horário. O
--   caminho da imagem (oficinas.imagem_path) é guardado no banco; a URL
--   pública é montada pelo site com a "?v=" de atualização para trocar a
--   imagem sem guardar cache.
--
-- Por que NÃO existe política de escrita aqui
--   Quem cria, troca ou apaga uma imagem é a Edge Function admin-midia, com
--   a chave de serviço no servidor. Se existisse uma política de escrita
--   para anon/authenticated, qualquer pessoa com a chave pública poderia
--   apagar ou trocar a foto de um curso.
--
-- Idempotente: pode rodar mais de uma vez.
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bucket
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'catalogo-cursos',
    'catalogo-cursos',
    true,
    5242880,                                   -- 5 MB
    array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
   set public             = excluded.public,
       file_size_limit    = excluded.file_size_limit,
       allowed_mime_types = excluded.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 2. Leitura pública
-- -----------------------------------------------------------------------------
drop policy if exists "catalogo_cursos_leitura_publica" on storage.objects;
create policy "catalogo_cursos_leitura_publica"
    on storage.objects
    for select
    to anon, authenticated
    using (bucket_id = 'catalogo-cursos');

-- -----------------------------------------------------------------------------
-- 3. O que NÃO existe aqui (e é de propósito)
-- -----------------------------------------------------------------------------
-- Não há política de insert, update nem delete para anon/authenticated.
-- A escrita é feita pela Edge Function admin-midia (chave de serviço no
-- servidor, depois de conferir senha e papel do administrador).
--
-- Conferência (rode à parte):
--   select id, name, public, file_size_limit, allowed_mime_types
--     from storage.buckets where id = 'catalogo-cursos';
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'storage' and tablename = 'objects'
--      and policyname like 'catalogo_cursos%';

-- #############################################################################
-- ## 20260201000400_semente_catalogo.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2/3: semente do catálogo
-- -----------------------------------------------------------------------------
-- Por que esta migration existe
--   O banco de produção está sem nenhum registro. O site público, até a Parte 3,
--   exibia uma lista fixa de 66 horários guardada no JavaScript (dados.js),
--   que era a única fonte do catálogo em produção. Esta migration devolve ESSES MESMOS
--   dados ao banco — sem inventar nem alterar nenhum conteúdo — para que o catálogo
--   continue igual depois de o banco virar a fonte de verdade.
--
-- O que entra
--   • 3 categorias, 15 professores, 32 cursos e 66 horários.
--   • O texto editorial dos cursos (descrição curta, descrição, público-alvo,
--     diferencial, o que levar e texto alternativo da imagem).
--   • As 4 cores de tema que existiam no curso-conteudo.js.
--   • A faixa etária por curso e por horário (Ballet).
--
-- Procedência
--   Os dados vêm da lista local de referência que estava no site publicado
--   (dados.js) e do arquivo editorial curso-conteudo.js, ambos do repositório
--   antes desta parte do CMS. Nada foi inventado: o que não existia na lista
--   (objetivos, orientações, imagem) fica vazio.
--
-- Observações
--   • O horário '10h45' do Sapateado juvenil e adulto aparece só com o início na
--     lista original. O fim fica igual ao início no banco (para não inventar hora de
--     término) e o site mostra um único horário quando início = fim.
--   • Idempotente: pode rodar mais de uma vez sem duplicar nada.
--
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Categorias
-- -----------------------------------------------------------------------------
insert into public.categorias (nome, ativo)
select v.nome, true
  from (values ('Cultura e Artes'), ('Educação e Conhecimento'), ('Esporte e Lazer')) as v(nome)
 where not exists (select 1 from public.categorias c where c.nome = v.nome);

-- -----------------------------------------------------------------------------
-- 2.Professores
-- -----------------------------------------------------------------------------
insert into public.professores (nome, ativo)
select v.nome, true
  from (values ('Caldana'), ('Carolina'), ('Daniele'), ('Felipe'), ('Fernando'), ('Fábio'), ('Grazi'), ('Guilherme Correa'), ('Leandro'), ('Marcos'), ('Negão'), ('Renato'), ('Seme'), ('Silvia'), ('Silvina')) as v(nome)
 where not exists (select 1 from public.professores p where p.nome = v.nome);

-- -----------------------------------------------------------------------------
-- 3. Cursos (oficinas) com o conteúdo editorial
-- -----------------------------------------------------------------------------
insert into public.oficinas (
    nome, slug, categoria_id, descricao_curta, descricao, publico_alvo,
    faixa_etaria, diferencial, o_que_levar, imagem_alt,
    cor_destaque, cor_periodo, cor_vagas, cor_vagas_destaque,
    exige_agendamento, ativo
)
select
    o.nome, o.slug, c.id, o.descricao_curta, o.descricao, o.publico_alvo,
    nullif(o.faixa_etaria, ''), o.diferencial, o.o_que_levar, o.imagem_alt,
    o.cor_destaque, o.cor_periodo, o.cor_vagas, o.cor_vagas_destaque,
    false, true
  from jsonb_to_recordset($c$[
  {
    "nome": "Teatro",
    "slug": "teatro",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Teatro no Polo 1, com turmas de manhã e à tarde para quem quer entrar em cena e trabalhar em grupo.",
    "descricao": "O curso de Teatro pertence à área de Cultura e Artes e se encontra às segundas-feiras em três turmas: 8h, 15h e 16h. Nas aulas você pratica leitura de texto, fala e movimento em grupo, construindo cenas com a turma. É a opção de cena do catálogo, com horários de manhã e de tarde.",
    "publico_alvo": null,
    "diferencial": "É o teatro com turmas de manhã e à tarde, enquanto o Teatro juvenil adulto acontece apenas à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Alongamento Danjeon",
    "slug": "alongamento-danjeon",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Alongamento Danjeon: aula de segunda de manhã com alongamentos guiados no estilo danjeon.",
    "descricao": "Alongamento Danjeon é a aula de alongamento que roda às segundas-feiras de manhã, das 8h às 9h, na área de Esporte e Lazer. O horário é dedicado a alongamentos no estilo danjeon, com acompanhamento do professor ao longo de toda a turma. É uma opção para alongar o corpo antes do resto do dia, em grupo separado do curso de Alongamento.",
    "publico_alvo": null,
    "diferencial": "É a segunda turma de alongamento do catálogo: a Danjeon é de segunda de manhã, e o Alongamento, de quinta de manhã e terça à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Alongamento",
    "slug": "alongamento",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Alongamento com turmas de manhã e à noite, para cuidar da postura e da mobilidade do corpo.",
    "descricao": "No curso de Alongamento, os alunos desenvolvem a flexibilidade, a mobilidade articular e a postura corporal, promovendo o equilíbrio, a redução do estresse e o bem-estar físico e mental. As aulas são ideais para liberar tensões diárias e revitalizar a energia do corpo. O curso tem turma à quinta de manhã e outra à terça à noite.",
    "publico_alvo": null,
    "diferencial": "São duas turmas de alongamento no catálogo — esta, à quinta de manhã e à terça à noite, e o Alongamento Danjeon, de segunda-feira de manhã.",
    "o_que_levar": null,
    "imagem_alt": "Participante executando um alongamento em uma sala de dança.",
    "cor_destaque": "#8a9a70",
    "cor_periodo": "#a9b295",
    "cor_vagas": "#cb9c82",
    "cor_vagas_destaque": "#ce7b4c"
  },
  {
    "nome": "Hapkido",
    "slug": "hapkido",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Hapkido no Polo 1: turmas de segunda de manhã e quarta à tarde, com a arte marcial coreana.",
    "descricao": "Hapkido é o curso de arte marcial coreana da Conexões Polo 1 e tem duas turmas: segunda-feira, das 9h às 10h, e quarta-feira, das 16h às 17h. As aulas trabalham os movimentos da modalidade, com chutes, golpes e defesa. Por ter turmas nos dois períodos, dá para encaixar o treino na rotina da manhã ou da tarde.",
    "publico_alvo": null,
    "diferencial": "São apenas duas turmas, uma na segunda de manhã e outra na quarta à tarde, para encaixar o treino no turno mais conveniente.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Desenho",
    "slug": "desenho",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Desenho todas as quartas-feiras, em cinco turmas do começo da manhã até o fim da noite.",
    "descricao": "Desenho é uma das oficinas com mais opções de horário: todas as quartas-feiras, às 9h, 14h, 16h, 17h e 18h. Cada turma se dedica ao traço e à criação de imagens, com acompanhamento da professora. Como as aulas se encontram em turnos diferentes, dá para escolher o que encaixa na rotina.",
    "publico_alvo": null,
    "diferencial": "É a única oficina com cinco turmas na mesma semana, todas às quartas-feiras, da manhã à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Musicalização",
    "slug": "musicalizacao",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Musicalização com aulas de quinta em três turnos, para cantar e explorar o mundo dos sons.",
    "descricao": "Musicalização pertence à área de Educação e Conhecimento e acontece às quintas-feiras em três horários: 9h, 14h e 18h. Nas aulas a turma canta, ouve e experimenta sons, trabalhando ritmo e escuta em grupo. É a oficina de exploração musical do catálogo, diferente do Coral, que se encontra às segundas-feiras.",
    "publico_alvo": null,
    "diferencial": "É a única oficina de música realizada em três turnos de quinta-feira, enquanto o Coral é às segundas e a Bateria às terças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Dança / Jazz iniciante",
    "slug": "danca-jazz-iniciante",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Dança com estilo Jazz para iniciantes: uma aula por semana, quinta de manhã, às 9h30.",
    "descricao": "Dança / Jazz iniciante é a turma de entrada no Jazz do Polo 1: uma aula por semana, às quintas-feiras de manhã, das 9h30 às 10h30. O trabalho percorre os passos básicos do estilo, com o grupo acompanhando a música e o ritmo da aula. Quem já tem vivência com dança faz o Jazz intermediário, não esta turma.",
    "publico_alvo": null,
    "diferencial": "É a turma inicial do Jazz, enquanto o nível intermediário exige vivência prévia e o Jazz infantojuvenil tem faixa própria.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Capoeira",
    "slug": "capoeira",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Capoeira no Polo 1: aula de quarta de manhã com ginga, ritmo e expressão cultural.",
    "descricao": "No curso de Capoeira, os alunos desenvolvem a agilidade, a coordenação motora, o ritmo e a expressão cultural através da ginga e dos movimentos característicos. As aulas estimulam a disciplina, a socialização e o bem-estar físico e mental. A turma é de quarta-feira de manhã, na área de Esporte e Lazer.",
    "publico_alvo": null,
    "diferencial": "É a turma de capoeira de quarta-feira de manhã, enquanto o Abadá Capoeira é a aula de terça à tarde.",
    "o_que_levar": null,
    "imagem_alt": "Grupo de capoeira durante uma roda, com alunos de RDC junto à capoeira.",
    "cor_destaque": "#295d47",
    "cor_periodo": "#799184",
    "cor_vagas": "#7b7e83",
    "cor_vagas_destaque": "#c0790c"
  },
  {
    "nome": "Violão juvenil e adulto iniciante",
    "slug": "violao-juvenil-e-adulto-iniciante",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão para jovens e adultos que estão começando: aula de quinta de manhã, às 10h.",
    "descricao": "Violão juvenil e adulto iniciante atende quem é jovem ou adulto e quer começar a tocar. A turma se encontra às quintas-feiras de manhã, das 10h às 11h, na área de Educação e Conhecimento. É a porta de entrada do instrumento na faixa juvenil e adulta, diferente do Violão iniciante infantil e do iniciante juvenil. Quem já tem base avança para o Violão intermediário/avançado.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É o único violão que reúne jovens e adultos no mesmo nível iniciante, às quintas de manhã.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Tênis de mesa",
    "slug": "tenis-de-mesa",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Tênis de mesa no Polo 1: cinco turmas na semana para aprender a modalidade e jogar.",
    "descricao": "O curso de Tênis de Mesa ensina técnicas e regras da modalidade, desenvolvendo agilidade, coordenação motora, foco e reflexos rápidos. As aulas promovem o espírito esportivo, a concentração e a saúde física, sendo ideal para todas as idades e estimulando o desenvolvimento pessoal de cada aluno. São cinco turmas espalhadas pela semana, de terça a sexta-feira.",
    "publico_alvo": "Todas as idades",
    "diferencial": "É o curso de tênis de mesa completo, com cinco turmas, enquanto o Tênis de mesa iniciante é a porta de entrada com aulas de uma hora.",
    "o_que_levar": null,
    "imagem_alt": "Aluno jogando tênis de mesa em uma mesa oficial.",
    "cor_destaque": "#3e5975",
    "cor_periodo": "#8799af",
    "cor_vagas": "#99a2ab",
    "cor_vagas_destaque": "#e14c05"
  },
  {
    "nome": "Jazz intermediário",
    "slug": "jazz-intermediario",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Jazz de nível intermediário, para quem já dança e quer aprofundar técnica, giros e saltos.",
    "descricao": "O curso de Jazz Intermediário é voltado para quem já possui vivência na dança e busca aprimorar sua técnica, musicalização e expressão artística. As aulas exploram coreografias dinâmicas, giros, saltos e a expressividade característica do jazz, promovendo o desenvolvimento técnico, a flexibilidade e a consciência corporal. É a turma de Jazz de nível intermediário, acima do grupo iniciante.",
    "publico_alvo": null,
    "diferencial": "É o único Jazz de nível intermediário do catálogo, acima do Jazz iniciante e separado do infantojuvenil.",
    "o_que_levar": null,
    "imagem_alt": "Bailarina executando um salto no meio de uma aula de jazz.",
    "cor_destaque": "#366177",
    "cor_periodo": "#acb3bd",
    "cor_vagas": "#6c757e",
    "cor_vagas_destaque": "#c47701"
  },
  {
    "nome": "Sapateado juvenil e adulto",
    "slug": "sapateado-juvenil-e-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Sapateado para jovens e adultos, com aula de quinta às 10h45 no Polo 1.",
    "descricao": "Sapateado juvenil e adulto é uma oficina de Cultura e Artes que se encontra às quintas-feiras, às 10h45. A turma trabalha o gesto do sapateado, o ritmo e a leitura da música, reunindo jovens e adultos na mesma aula. É o único curso dedicado ao sapateado no catálogo do Polo 1.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É o único curso de sapateado do catálogo e reúne jovens e adultos na mesma aula.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Tênis de mesa iniciante",
    "slug": "tenis-de-mesa-iniciante",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Tênis de mesa para iniciantes: aulas de segunda e quinta às 14h, de uma hora.",
    "descricao": "Tênis de mesa iniciante é a turma de entrada na modalidade, com aulas de uma hora às segundas-feiras e às quintas-feiras, ambas às 14h. O foco está nos primeiros passos: postura do corpo, movimentos básicos do jogo e as regras da modalidade. É o ponto de partida antes das turmas de Tênis de Mesa, que são mais longas.",
    "publico_alvo": null,
    "diferencial": "É a turma inicial da modalidade, com aulas de uma hora, ao contrário das turmas de Tênis de Mesa, que duram de uma a três horas.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Bateria",
    "slug": "bateria",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Bateria com seis turmas às terças-feiras, do começo da tarde até o fim da noite.",
    "descricao": "A Bateria é a oficina de percussão do Polo 1 e funciona às terças-feiras em seis turmas: 14h, 15h, 16h, 17h, 18h e 19h. O tempo da aula é dedicado ao ritmo e à prática da percussão em conjunto, com acompanhamento do professor. É a única oficina de percussão do catálogo e a que ocupa a terça-feira do início da tarde até o fim da noite.",
    "publico_alvo": null,
    "diferencial": "É a oficina de percussão do catálogo e a única com seis turmas na mesma noite de terça-feira.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão iniciante infantil",
    "slug": "violao-iniciante-infantil",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão iniciante para crianças: aulas de segunda e quinta à tarde, na primeira etapa.",
    "descricao": "Violão iniciante infantil é a porta de entrada do instrumento para as crianças, com aulas de uma hora às segundas-feiras (14h) e às quintas-feiras (15h). O trabalho começa do zero: postura, afinação e os primeiros acordes, com o professor da turma acompanhando cada aluno. Para quem já passou por aqui, o caminho segue para o Violão iniciante juvenil.",
    "publico_alvo": "Crianças",
    "diferencial": "É o único violão com público infantil, com aulas de uma hora antes do Violão iniciante juvenil.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Ballet",
    "slug": "ballet",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "4 a 5 anos e 6 a 10 anos",
    "descricao_curta": "Ballet às quintas-feiras, com turmas para crianças de 4 a 5 anos e de 6 a 10 anos.",
    "descricao": "O Ballet é uma oficina de Cultura e Artes que se encontra às quintas-feiras, com aulas às 14h, 15h e 18h. As turmas são separadas por faixa etária: uma para crianças de 4 a 5 anos e outra para as de 6 a 10 anos. O trabalho percorre os passos básicos do ballet, com atenção à postura e ao uso do corpo.",
    "publico_alvo": "Crianças de 4 a 5 anos e de 6 a 10 anos",
    "diferencial": "É o único curso do catálogo com faixa etária registrada por turma, ao lado do Ballet juvenil adulto.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Coral",
    "slug": "coral",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Coral em três turmas às segundas-feiras, para cantar em grupo e trabalhar afinação.",
    "descricao": "O Coral é uma oficina de Cultura e Artes com três turmas às segundas-feiras, às 15h, 16h e 17h. O trabalho é de canto em conjunto, com atenção à afinação, ao timbre e à entrada de cada voz no grupo. Diferente da Musicalização, que explora os sons de forma mais livre, aqui a proposta é cantar juntos.",
    "publico_alvo": null,
    "diferencial": "É o único coral do catálogo, com três turmas na segunda-feira, enquanto as outras oficinas de música tratam do som de outro jeito.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Xadrez",
    "slug": "xadrez",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Xadrez com três turmas às terças-feiras, à tarde e à noite, para quem gosta de jogo de tabuleiro.",
    "descricao": "O Xadrez é uma oficina da área de Educação e Conhecimento com três turmas às terças-feiras: 15h, 18h e 19h. A aula se organiza em torno do jogo de tabuleiro, com as partidas e o estudo de posições. É o único curso de estratégia do catálogo, e o único com turmas à tarde e à noite no mesmo dia.",
    "publico_alvo": null,
    "diferencial": "É o único curso de xadrez do catálogo, com três turmas na terça-feira, incluindo a faixa da tarde e da noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão iniciante juvenil",
    "slug": "violao-iniciante-juvenil",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão iniciante para jovens: aula de segunda à tarde, no começo da caminhada.",
    "descricao": "O Violão iniciante juvenil é a turma de violão para quem já é jovem e está começando. A aula acontece às segundas-feiras, das 15h às 16h, e introduz o aluno no instrumento a partir do básico. Quem já domina o início e quer subir de nível faz o Violão intermediário/avançado.",
    "publico_alvo": "Jovens",
    "diferencial": "É a única turma de violão para jovens, enquanto o infantil atende crianças e o intermediário/avançado não tem faixa definida.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Futebol Kids",
    "slug": "futebol-kids",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Futebol Kids: aulas de segunda e quinta às 15h, a turma de futebol das crianças.",
    "descricao": "O Futebol Kids reúne as duas turmas de futebol infantil do Polo 1: uma às segundas-feiras e outra às quintas-feiras, ambas das 15h às 16h. As aulas têm a bola como centro, na área de Esporte e Lazer. É a porta de entrada das crianças no futebol, separada do Futebol masc., que é a turma dos jovens.",
    "publico_alvo": "Crianças",
    "diferencial": "É a única turma de futebol para crianças; o Futebol masc. atende os jovens, em outro dia e horário.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Artesanato",
    "slug": "artesanato",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Artesanato às terças-feiras, em três turmas à tarde, para criar peças com as mãos.",
    "descricao": "Artesanato aparece em três turmas às terças-feiras, às 15h, 16h e 17h, dentro da área de Cultura e Artes. O tempo da aula é dedicado à prática do artesanato, com espaço para cada aluno produzir suas peças e trocar ideias com a turma. É a oficina de artesanato sem público específico no nome, ao contrário do Artesanato infantil, que é a turma da noite para crianças.",
    "publico_alvo": null,
    "diferencial": "É a oficina de artesanato com três turmas à tarde, separada do Artesanato infantil, que é a turma noturna para crianças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Futebol masc.",
    "slug": "futebol-masc",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Futebol masc. para jovens: duas turmas às terças-feiras, às 16h e às 17h.",
    "descricao": "Futebol masc. é a turma de futebol dos jovens e tem duas aulas às terças-feiras, das 16h às 17h e das 17h às 18h. O trabalho acontece com a bola no centro das atividades, na área de Esporte e Lazer. Fica separada do Futebol Kids, que atende as crianças em outros dias e horários.",
    "publico_alvo": "Jovens",
    "diferencial": "É a turma de futebol dos jovens, com duas turmas de terça à tarde, enquanto o Futebol Kids atende as crianças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão intermediário / avançado",
    "slug": "violao-intermediario-avancado",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão intermediário e avançado para quem já toca: aula de quinta às 16h.",
    "descricao": "O Violão intermediário/avançado é a turma para quem já tem base no instrumento e quer subir de nível. As aulas acontecem às quintas-feiras, das 16h às 17h, na área de Educação e Conhecimento. É a etapa mais adiantada do violão no catálogo, acima de todas as turmas iniciantes.",
    "publico_alvo": null,
    "diferencial": "É o único violão de nível intermediário/avançado do catálogo, acima de todas as turmas iniciantes.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão",
    "slug": "violao",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão em três turmas nas sextas-feiras, com aulas às 16h, 17h e 18h.",
    "descricao": "O curso de Violão pertence à área de Educação e Conhecimento e ocupa as sextas-feiras, em três turmas: 16h, 17h e 18h. Nas aulas se toca em grupo, com tempo para aprender, repetir o que foi visto e tirar dúvidas. É o violão sem nível indicado no nome; as turmas de iniciante infantil, iniciante juvenil e intermediário/avançado ficam separadas.",
    "publico_alvo": null,
    "diferencial": "É o único violão do catálogo sem nível no nome, ao lado das turmas de infantil, juvenil, iniciante e intermediário/avançado.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Abadá Capoeira",
    "slug": "abada-capoeira",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Abadá Capoeira: turma de terça à tarde, em aula separada da Capoeira de quarta.",
    "descricao": "Abadá Capoeira é o curso de capoeira das terças-feiras, das 16h às 17h, na área de Esporte e Lazer. A aula reúne a prática da ginga e do ritmo do estilo, em uma turma própria, com acompanhamento próprio. É uma classe separada da aula de Capoeira, que acontece às quartas de manhã, e as duas têm professores diferentes.",
    "publico_alvo": null,
    "diferencial": "É a turma de capoeira de terça à tarde, com professor diferente do curso de Capoeira de quarta-feira de manhã.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Jazz infantojuvenil",
    "slug": "jazz-infantojuvenil",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Jazz infantojuvenil: aula de quinta às 16h, com foco no público de crianças e jovens.",
    "descricao": "O Jazz infantojuvenil é a turma de Jazz para o público de crianças e jovens, com aula às quintas-feiras, das 16h às 17h. O trabalho segue a proposta do estilo na faixa infantojuvenil, com os passos do jazz e as coreografias da turma. Não se confunde com o Jazz iniciante, que é o primeiro contato com o estilo, nem com o intermediário.",
    "publico_alvo": "Crianças e jovens",
    "diferencial": "É a única turma de Jazz com público infantojuvenil, ao lado do grupo iniciante e do intermediário.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Fanfarra",
    "slug": "fanfarra",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Fanfarra: uma aula de quinta às 17h, com música e tocadas em conjunto.",
    "descricao": "A Fanfarra é uma oficina de Cultura e Artes que se encontra às quintas-feiras, das 17h às 18h. Na aula, a turma toca em conjunto, trabalhando música e a organização do som do grupo. É uma oficina de música com horário único no catálogo, diferente do Coral, da Bateria e da Musicalização.",
    "publico_alvo": null,
    "diferencial": "É a única Fanfarra do catálogo, com um único horário às quintas às 17h.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Ballet juvenil adulto",
    "slug": "ballet-juvenil-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Ballet para jovens e adultos: aula única de quinta, das 17h às 18h.",
    "descricao": "O Ballet juvenil adulto é a turma de ballet para jovens e adultos, com aula às quintas-feiras, das 17h às 18h, na área de Cultura e Artes. A aula trabalha os passos do ballet com o grupo de idade, em uma proposta diferente das turmas infantis. É a única turma de ballet voltada a jovens e adultos, enquanto as demais atendem crianças.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É a única turma de ballet para jovens e adultos, às 17h, enquanto as turmas de crianças têm faixas de 4 a 5 e de 6 a 10 anos.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Inglês",
    "slug": "ingles",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Inglês com duas turmas às quintas-feiras: uma às 17h e outra às 18h.",
    "descricao": "O curso de Inglês pertence à área de Educação e Conhecimento e tem duas turmas às quintas-feiras, das 17h às 18h e das 18h às 19h. A aula trabalha o idioma em sala, com prática de conversa, vocabulário e escrita no ritmo da turma. São os dois únicos horários de inglês do catálogo, no mesmo dia e em turnos diferentes.",
    "publico_alvo": null,
    "diferencial": "É o único curso de idiomas do catálogo, com duas turmas no mesmo dia e em turnos diferentes.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Teatro juvenil adulto",
    "slug": "teatro-juvenil-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Teatro para jovens e adultos, com aula única às segundas à noite, das 18h às 19h.",
    "descricao": "Voltado para jovens e adultos, o Teatro juvenil adulto ocupa a segunda-feira à noite, das 18h às 19h, na área de Cultura e Artes. O trabalho se concentra em texto, interpretação e montagem de cenas para o grupo. É a única turma de teatro do catálogo com horário noturno.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "Único curso de teatro com o público de jovens e adultos no nome e com aula somente à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Artesanato infantil",
    "slug": "artesanato-infantil",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Artesanato para crianças: uma turma à noite, segunda-feira, das 18h às 19h.",
    "descricao": "O Artesanato infantil é a turma da noite para crianças, às segundas-feiras, das 18h às 19h, na área de Cultura e Artes. A aula é dedicada à prática do artesanato com as crianças, com tempo para cada uma produzir suas peças ao longo do horário. É a única turma de artesanato com público infantil e a única que começa às 18h.",
    "publico_alvo": "Crianças",
    "diferencial": "É a única turma de artesanato marcada como infantil e a única que começa às 18h.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Expressão corporal adulto",
    "slug": "expressao-corporal-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Expressão corporal para adultos: aula de quinta à noite, das 19h às 20h.",
    "descricao": "A Expressão corporal adulto é uma oficina de Cultura e Artes que acontece às quintas-feiras, das 19h às 20h. A aula usa o corpo e o gesto como material de trabalho, em um grupo de adultos. É a única oficina de expressão corporal do catálogo e não se confunde com o Ballet juvenil adulto, que trabalha a dança clássica.",
    "publico_alvo": "Adultos",
    "diferencial": "É a única oficina de expressão corporal do catálogo, enquanto o ballet para maiores trabalha a dança clássica.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  }
]$c$::jsonb) as o(
        nome text, slug text, categoria text, faixa_etaria text,
        descricao_curta text, descricao text, publico_alvo text,
        diferencial text, o_que_levar text, imagem_alt text,
        cor_destaque text, cor_periodo text, cor_vagas text, cor_vagas_destaque text
    )
  join public.categorias c on c.nome = o.categoria
 where not exists (select 1 from public.oficinas x where x.slug = o.slug);

-- -----------------------------------------------------------------------------
-- 4. Horários
-- -----------------------------------------------------------------------------
insert into public.horarios (
    oficina_id, professor_id, dia_semana, hora_inicio, hora_fim,
    status, faixa_etaria, ativo
)
select
    f.id, p.id, h.dia::smallint, h.inicio::time, h.fim::time,
    'Vagas disponíveis', h.faixa, true
  from jsonb_to_recordset($c$[
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "08:00",
    "fim": "09:00",
    "faixa": null
  },
  {
    "curso": "alongamento-danjeon",
    "professor": "Marcos",
    "dia": 1,
    "inicio": "08:00",
    "fim": "09:00",
    "faixa": null
  },
  {
    "curso": "alongamento",
    "professor": "Renato",
    "dia": 4,
    "inicio": "08:30",
    "fim": "09:30",
    "faixa": null
  },
  {
    "curso": "hapkido",
    "professor": "Marcos",
    "dia": 1,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "danca-jazz-iniciante",
    "professor": "Renato",
    "dia": 4,
    "inicio": "09:30",
    "fim": "10:30",
    "faixa": null
  },
  {
    "curso": "capoeira",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "10:00",
    "fim": "11:00",
    "faixa": null
  },
  {
    "curso": "violao-juvenil-e-adulto-iniciante",
    "professor": "Seme",
    "dia": 4,
    "inicio": "10:00",
    "fim": "11:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 3,
    "inicio": "10:00",
    "fim": "12:00",
    "faixa": null
  },
  {
    "curso": "jazz-intermediario",
    "professor": "Renato",
    "dia": 4,
    "inicio": "10:30",
    "fim": "11:30",
    "faixa": null
  },
  {
    "curso": "sapateado-juvenil-e-adulto",
    "professor": "Renato",
    "dia": 4,
    "inicio": "10:45",
    "fim": "10:45",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa-iniciante",
    "professor": "Guilherme Correa",
    "dia": 1,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 5,
    "inicio": "14:30",
    "fim": "15:30",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 2,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa-iniciante",
    "professor": "Guilherme Correa",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-infantil",
    "professor": "Fábio",
    "dia": 1,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 2,
    "inicio": "14:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": "4 a 5 anos"
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 2,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-infantil",
    "professor": "Seme",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-juvenil",
    "professor": "Fábio",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "futebol-kids",
    "professor": "Guilherme Correa",
    "dia": 4,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "futebol-kids",
    "professor": "Guilherme Correa",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 2,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": "6 a 10 anos"
  },
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "futebol-masc",
    "professor": "Guilherme Correa",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "violao-intermediario-avancado",
    "professor": "Seme",
    "dia": 4,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "abada-capoeira",
    "professor": "Negão",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "hapkido",
    "professor": "Marcos",
    "dia": 3,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "jazz-infantojuvenil",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 5,
    "inicio": "16:30",
    "fim": "18:30",
    "faixa": null
  },
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "futebol-masc",
    "professor": "Guilherme Correa",
    "dia": 2,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "fanfarra",
    "professor": "Seme",
    "dia": 4,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "ballet-juvenil-adulto",
    "professor": "Carolina",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "ingles",
    "professor": "Daniele",
    "dia": 4,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 4,
    "inicio": "17:00",
    "fim": "20:00",
    "faixa": null
  },
  {
    "curso": "teatro-juvenil-adulto",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "artesanato-infantil",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "ingles",
    "professor": "Daniele",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "alongamento",
    "professor": "Leandro",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": "4 a 5 anos"
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 2,
    "inicio": "19:00",
    "fim": "19:30",
    "faixa": null
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 3,
    "inicio": "19:00",
    "fim": "20:00",
    "faixa": null
  },
  {
    "curso": "expressao-corporal-adulto",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "19:00",
    "fim": "20:00",
    "faixa": null
  }
]$c$::jsonb) as h(
        curso text, professor text, dia integer, inicio text, fim text, faixa text
    )
  join public.oficinas f on f.slug = h.curso
  left join public.professores p on p.nome = h.professor
 where not exists (
       select 1 from public.horarios x
        where x.oficina_id = f.id
          and x.dia_semana = h.dia::smallint
          and x.hora_inicio = h.inicio::time
          and x.hora_fim = h.fim::time
 );

-- -----------------------------------------------------------------------------
-- 5. Categoria dos cursos que funcionam mediante agendamento
--
-- A migration 20260201000000 (Parte 1) cadastrou Violino, Informática e
-- Flauta procurando a categoria pelo nome. Naquela momento a tabela
-- categorias ainda estava vazia, então os três ficaram sem categoria.
--
-- Violino e Informática recebem aqui a categoria que o próprio site publica
-- na seção "Sobre" (o texto que está no ar hoje):
--   • Cultura e Artes: Artesanato, Coral, Fanfarra, Musicalização, Teatro,
--     Violão e Violino.
--   • Educação: Informática, Inglês, Desenho e Xadrez.
--
-- Flauta continua SEM categoria de propósito: o site publicado não a cita em
-- nenhuma lista, e a instituição ainda não definiu em qual área ela entra.
-- O painel administrativo permite definir a qualquer momento.
-- -----------------------------------------------------------------------------
update public.oficinas o
   set categoria_id = c.id
  from public.categorias c
 where c.nome = case o.slug
        when 'violino'    then 'Cultura e Artes'
        when 'informatica' then 'Educação e Conhecimento'
        else o.slug
      end
   and o.slug in ('violino', 'informatica');

-- -----------------------------------------------------------------------------
-- 6. Conferência (rode à parte)
-- -----------------------------------------------------------------------------
--   select (select count(*) from public.categorias)   as categorias,
--          (select count(*) from public.professores) as professores,
--          (select count(*) from public.oficinas)     as cursos,
--          (select count(*) from public.horarios)     as horarios;

-- #############################################################################
-- ## 20260201000500_cms_reativar_curso.sql
-- #############################################################################

-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 4: reativar o curso traz as turmas de volta
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   Corrige public.admin_executar na acao reativar_curso.
--
--   A acao arquivar_curso tambem arquiva os horarios ligados ao curso (para
--   que nenhum horario continue publico sem o curso). A acao reativar_curso,
--   porem, so ligava o curso de novo: as turmas continuavam arquivadas e o
--   curso voltava publicado sem nenhuma turma no site.
--
--   Agora reativar_curso volta as turmas junto com o curso.
--
-- Observacao
--   A reativacao traz de volta todas as turmas do curso que estavam
--   arquivadas, inclusive as que o administrador tinha arquivado uma a uma
--   antes. Se for preciso deixar alguma de fora, o administrador arquiva a
--   turma de novo pela tela de Horarios.
--
-- Idempotente: pode rodar mais de uma vez.
-- Execucao: Supabase → SQL Editor → colar → Run.
-- =============================================================================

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

        insert into public.oficinas (
            nome, slug, categoria_id,
            descricao, descricao_curta, publico_alvo, faixa_etaria,
            diferencial, o_que_levar,
            imagem_path, imagem_alt, objetivos, orientacoes,
            exige_agendamento,
            cor_destaque, cor_periodo, cor_vagas, cor_vagas_destaque,
            ativo
        ) values (
            v_nome,
            v_slug,
            v_id,
            public.texto_ou_null(p_dados ->> 'descricao',         8000, 'descricao'),
            public.texto_ou_null(p_dados ->> 'descricao_curta',   300, 'descricao_curta'),
            public.texto_ou_null(p_dados ->> 'publico_alvo',      300, 'publico_alvo'),
            public.texto_ou_null(p_dados ->> 'faixa_etaria',      120, 'faixa_etaria'),
            public.texto_ou_null(p_dados ->> 'diferencial',      2000, 'diferencial'),
            public.texto_ou_null(p_dados ->> 'o_que_levar',      2000, 'o_que_levar'),
            public.caminho_imagem_ou_null(p_dados ->> 'imagem_path'),
            public.texto_ou_null(p_dados ->> 'imagem_alt',        300, 'imagem_alt'),
            public.texto_ou_null(p_dados ->> 'objetivos',        3000, 'objetivos'),
            public.texto_ou_null(p_dados ->> 'orientacoes',      3000, 'orientacoes'),
            coalesce(public.booleano_ou_null(p_dados ->> 'exige_agendamento'), false),
            public.cor_ou_null(p_dados ->> 'cor_destaque',       'cor_destaque'),
            public.cor_ou_null(p_dados ->> 'cor_periodo',        'cor_periodo'),
            public.cor_ou_null(p_dados ->> 'cor_vagas',          'cor_vagas'),
            public.cor_ou_null(p_dados ->> 'cor_vagas_destaque', 'cor_vagas_destaque'),
            coalesce(public.booleano_ou_null(p_dados ->> 'ativo'), true)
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

        -- Cada campo opcional só é trocado quando a chave está presente no
        -- pedido. Texto vazio limpa o campo (grava null).
        update public.oficinas o
           set nome        = coalesce(nullif(btrim(coalesce(p_dados ->> 'nome', '')), ''), o.nome),
               descricao   = case when p_dados ? 'descricao'
                                   then public.texto_ou_null(p_dados ->> 'descricao', 8000, 'descricao')
                                   else o.descricao end,
               descricao_curta = case when p_dados ? 'descricao_curta'
                                   then public.texto_ou_null(p_dados ->> 'descricao_curta', 300, 'descricao_curta')
                                   else o.descricao_curta end,
               publico_alvo = case when p_dados ? 'publico_alvo'
                                   then public.texto_ou_null(p_dados ->> 'publico_alvo', 300, 'publico_alvo')
                                   else o.publico_alvo end,
               faixa_etaria = case when p_dados ? 'faixa_etaria'
                                   then public.texto_ou_null(p_dados ->> 'faixa_etaria', 120, 'faixa_etaria')
                                   else o.faixa_etaria end,
               diferencial = case when p_dados ? 'diferencial'
                                   then public.texto_ou_null(p_dados ->> 'diferencial', 2000, 'diferencial')
                                   else o.diferencial end,
               o_que_levar = case when p_dados ? 'o_que_levar'
                                   then public.texto_ou_null(p_dados ->> 'o_que_levar', 2000, 'o_que_levar')
                                   else o.o_que_levar end,
               imagem_path = case when p_dados ? 'imagem_path'
                                   then public.caminho_imagem_ou_null(p_dados ->> 'imagem_path')
                                   else o.imagem_path end,
               imagem_alt = case when p_dados ? 'imagem_alt'
                                   then public.texto_ou_null(p_dados ->> 'imagem_alt', 300, 'imagem_alt')
                                   else o.imagem_alt end,
               objetivos = case when p_dados ? 'objetivos'
                                   then public.texto_ou_null(p_dados ->> 'objetivos', 3000, 'objetivos')
                                   else o.objetivos end,
               orientacoes = case when p_dados ? 'orientacoes'
                                   then public.texto_ou_null(p_dados ->> 'orientacoes', 3000, 'orientacoes')
                                   else o.orientacoes end,
               exige_agendamento = case when p_dados ? 'exige_agendamento'
                                   then coalesce(public.booleano_ou_null(p_dados ->> 'exige_agendamento'), o.exige_agendamento)
                                   else o.exige_agendamento end,
               cor_destaque = case when p_dados ? 'cor_destaque'
                                   then public.cor_ou_null(p_dados ->> 'cor_destaque', 'cor_destaque')
                                   else o.cor_destaque end,
               cor_periodo = case when p_dados ? 'cor_periodo'
                                   then public.cor_ou_null(p_dados ->> 'cor_periodo', 'cor_periodo')
                                   else o.cor_periodo end,
               cor_vagas = case when p_dados ? 'cor_vagas'
                                   then public.cor_ou_null(p_dados ->> 'cor_vagas', 'cor_vagas')
                                   else o.cor_vagas end,
               cor_vagas_destaque = case when p_dados ? 'cor_vagas_destaque'
                                   then public.cor_ou_null(p_dados ->> 'cor_vagas_destaque', 'cor_vagas_destaque')
                                   else o.cor_vagas_destaque end,
               categoria_id = case when p_dados ? 'categoria_id'
                                   then v_id2
                                   else o.categoria_id end,
               ativo       = case when p_dados ? 'ativo'
                                   then coalesce(public.booleano_ou_null(p_dados ->> 'ativo'), o.ativo)
                                   else o.ativo end
         where o.id = v_id
        returning to_jsonb(o) into v_depois;

        perform public.admin_auditar(
            'atualizar', 'oficinas', v_id::text, v_depois ->> 'nome',
            'Curso atualizado: ' || coalesce(v_depois ->> 'nome', '')
                || coalesce(
                    ' (' || nullif(btrim(coalesce(p_dados ->> 'motivo', '')), '') || ')',
                    ''
                ),
            v_antes, v_depois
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

        -- Reativar o curso traz de volta as turmas que foram arquivadas
        -- junto com ele (a operacao arquivar_curso arquiva os horarios
        -- ligados). Sem esta linha, o curso voltava publicado mas sem
        -- nenhuma turma no site.
        update public.horarios set ativo = true where oficina_id = v_id and not ativo;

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
    'Executa uma operacao administrativa. Exige papel (administrador/editor) e token de reautenticacao de uso unico.';

-- #############################################################################
-- ## 20261209000000_mural_publicacoes.sql
-- #############################################################################

-- Mural de comunicados: persistência, leitura pública com validade e escrita
-- administrativa exclusivamente pelo fluxo admin-ops -> admin_executar.

create table if not exists public.mural_publicacoes (
    id uuid primary key default gen_random_uuid(),
    titulo text not null check (length(btrim(titulo)) between 1 and 180),
    resumo text not null check (length(btrim(resumo)) between 1 and 500),
    conteudo text not null check (length(btrim(conteudo)) between 1 and 20000),
    categoria text not null check (categoria in ('evento', 'informacao', 'aviso', 'outros')),
    classificacao_visual text not null check (classificacao_visual in ('informacao', 'evento_festival', 'aviso', 'cancelamento')),
    status text not null default 'rascunho' check (status in ('rascunho', 'publicado', 'arquivado')),
    criado_em timestamptz not null default now(),
    atualizado_em timestamptz not null default now(),
    data_publicacao timestamptz not null default now(),
    data_expiracao timestamptz,
    destaque_semana boolean not null default false,
    ordem_exibicao integer not null default 0,
    criado_por uuid references auth.users(id) on delete set null,
    atualizado_por uuid references auth.users(id) on delete set null,
    constraint mural_publicacoes_periodo_valido
        check (data_expiracao is null or data_expiracao >= data_publicacao)
);

comment on table public.mural_publicacoes is
    'Comunicados do Mural Digital público; alterações administrativas passam por admin-ops e admin_executar.';

create index if not exists mural_publicacoes_status_idx
    on public.mural_publicacoes (status, data_publicacao desc);
create index if not exists mural_publicacoes_periodo_idx
    on public.mural_publicacoes (data_publicacao, data_expiracao);
create index if not exists mural_publicacoes_destaque_idx
    on public.mural_publicacoes (ordem_exibicao, data_publicacao desc)
    where status = 'publicado' and destaque_semana;

alter table public.mural_publicacoes enable row level security;

drop policy if exists mural_publicacoes_leitura_publica_ou_editor on public.mural_publicacoes;
create policy mural_publicacoes_leitura_publica_ou_editor
    on public.mural_publicacoes
    for select to anon, authenticated
    using (
        public.e_editor()
        or (
            status = 'publicado'
            and data_publicacao <= now()
            and (data_expiracao is null or data_expiracao >= now())
        )
    );

revoke all on public.mural_publicacoes from public, anon, authenticated;
grant select on public.mural_publicacoes to anon, authenticated;
-- Nenhuma política de escrita para anon/authenticated. As escritas abaixo só
-- podem ser alcançadas pelo RPC autorizado depois da reautenticação no servidor.

create or replace function public.mural_publicacoes_atualizar_timestamps()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    new.atualizado_em := now();
    new.atualizado_por := auth.uid();
    return new;
end;
$$;

drop trigger if exists trg_mural_publicacoes_atualizar_timestamps on public.mural_publicacoes;
create trigger trg_mural_publicacoes_atualizar_timestamps
    before update on public.mural_publicacoes
    for each row execute function public.mural_publicacoes_atualizar_timestamps();

-- O site assina as mudanças desta tabela e atualiza o mural sem novo deploy.
do $$
begin
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        create publication supabase_realtime;
    end if;
    alter table public.mural_publicacoes replica identity full;
    if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = 'mural_publicacoes'
    ) then
        alter publication supabase_realtime add table public.mural_publicacoes;
    end if;
end;
$$;

-- Extensão segura de admin_executar: preserva integralmente o executor atual
-- como rotina legada interna e roteia as novas ações do mural para uma rotina
-- SECURITY DEFINER dedicada. O cliente e a Edge Function mantêm o mesmo RPC.
do $$
begin
    if to_regprocedure('public.admin_executar_legado(text,text,jsonb)') is null then
        if to_regprocedure('public.admin_executar(text,text,jsonb)') is null then
            raise exception 'A função public.admin_executar esperada não existe.';
        end if;
        execute 'alter function public.admin_executar(text, text, jsonb) rename to admin_executar_legado';
    end if;
end;
$$;

create or replace function public.admin_mural_executar(
    p_token_hash text,
    p_acao text,
    p_dados jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_conf uuid;
    v_id uuid;
    v_titulo text;
    v_resumo text;
    v_conteudo text;
    v_categoria text;
    v_classificacao text;
    v_status text;
    v_data_publicacao timestamptz;
    v_data_expiracao timestamptz;
    v_destaque boolean;
    v_ordem integer;
    v_antes jsonb;
    v_depois jsonb;
    v_result jsonb;
begin
    if not public.e_editor() then
        raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
    end if;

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

    p_dados := coalesce(p_dados, '{}'::jsonb);

    if p_acao in ('criar_publicacao', 'atualizar_publicacao') then
        v_titulo := btrim(coalesce(p_dados ->> 'titulo', ''));
        v_resumo := btrim(coalesce(p_dados ->> 'resumo', ''));
        v_conteudo := btrim(coalesce(p_dados ->> 'conteudo', ''));
        v_categoria := coalesce(p_dados ->> 'categoria', '');
        v_classificacao := coalesce(p_dados ->> 'classificacao_visual', '');
        v_status := coalesce(p_dados ->> 'status', 'rascunho');
        v_data_publicacao := coalesce(nullif(p_dados ->> 'data_publicacao', '')::timestamptz, now());
        v_data_expiracao := nullif(p_dados ->> 'data_expiracao', '')::timestamptz;
        v_destaque := coalesce((p_dados ->> 'destaque_semana')::boolean, false);
        v_ordem := coalesce(nullif(p_dados ->> 'ordem_exibicao', '')::integer, 0);

        if length(v_titulo) not between 1 and 180 then
            raise exception 'titulo_invalido' using errcode = '22023', hint = 'titulo_invalido';
        end if;
        if length(v_resumo) not between 1 and 500 then
            raise exception 'resumo_invalido' using errcode = '22023', hint = 'resumo_invalido';
        end if;
        if length(v_conteudo) not between 1 and 20000 then
            raise exception 'conteudo_invalido' using errcode = '22023', hint = 'conteudo_invalido';
        end if;
        if v_categoria not in ('evento', 'informacao', 'aviso', 'outros') then
            raise exception 'categoria_invalida' using errcode = '22023', hint = 'categoria_invalida';
        end if;
        if v_classificacao not in ('informacao', 'evento_festival', 'aviso', 'cancelamento') then
            raise exception 'classificacao_invalida' using errcode = '22023', hint = 'classificacao_invalida';
        end if;
        if v_status not in ('rascunho', 'publicado') then
            raise exception 'status_invalido' using errcode = '22023', hint = 'status_invalido';
        end if;
        if v_data_expiracao is not null and v_data_expiracao < v_data_publicacao then
            raise exception 'periodo_invalido' using errcode = '22023', hint = 'periodo_invalido';
        end if;

        if p_acao = 'criar_publicacao' then
            insert into public.mural_publicacoes as m (
                titulo, resumo, conteudo, categoria, classificacao_visual, status,
                data_publicacao, data_expiracao, destaque_semana, ordem_exibicao,
                criado_por, atualizado_por
            ) values (
                v_titulo, v_resumo, v_conteudo, v_categoria, v_classificacao, v_status,
                v_data_publicacao, v_data_expiracao, v_destaque, v_ordem, v_uid, v_uid
            ) returning m.id, to_jsonb(m) into v_id, v_depois;

            perform public.admin_auditar(
                'criar', 'mural_publicacoes', v_id::text, v_titulo,
                'Comunicado criado: ' || v_titulo, null, v_depois
            );
            v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);
        else
            v_id := nullif(p_dados ->> 'id', '')::uuid;
            if v_id is null then
                raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
            end if;
            select to_jsonb(m) into v_antes from public.mural_publicacoes m where m.id = v_id;
            if v_antes is null then
                raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
            end if;

            update public.mural_publicacoes m
               set titulo = v_titulo,
                   resumo = v_resumo,
                   conteudo = v_conteudo,
                   categoria = v_categoria,
                   classificacao_visual = v_classificacao,
                   status = v_status,
                   data_publicacao = v_data_publicacao,
                   data_expiracao = v_data_expiracao,
                   destaque_semana = v_destaque,
                   ordem_exibicao = v_ordem,
                   atualizado_por = v_uid
             where m.id = v_id
             returning to_jsonb(m) into v_depois;

            perform public.admin_auditar(
                'atualizar', 'mural_publicacoes', v_id::text, v_titulo,
                'Comunicado atualizado: ' || v_titulo, v_antes, v_depois
            );
            v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);
        end if;

    elsif p_acao in ('publicar_publicacao', 'despublicar_publicacao', 'arquivar_publicacao') then
        v_id := nullif(p_dados ->> 'id', '')::uuid;
        if v_id is null then
            raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
        end if;
        select to_jsonb(m) into v_antes from public.mural_publicacoes m where m.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        v_status := case p_acao
            when 'publicar_publicacao' then 'publicado'
            when 'despublicar_publicacao' then 'rascunho'
            else 'arquivado'
        end;
        update public.mural_publicacoes m
           set status = v_status,
               atualizado_por = v_uid
         where m.id = v_id
         returning to_jsonb(m) into v_depois;

        perform public.admin_auditar(
            case v_status when 'publicado' then 'publicar' when 'rascunho' then 'despublicar' else 'arquivar' end,
            'mural_publicacoes', v_id::text, v_depois ->> 'titulo',
            'Comunicado ' || v_status || ': ' || coalesce(v_depois ->> 'titulo', ''), v_antes, v_depois
        );
        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'excluir_publicacao' then
        v_id := nullif(p_dados ->> 'id', '')::uuid;
        if v_id is null then
            raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
        end if;
        select to_jsonb(m) into v_antes from public.mural_publicacoes m where m.id = v_id;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;
        delete from public.mural_publicacoes where id = v_id;
        perform public.admin_auditar(
            'excluir', 'mural_publicacoes', v_id::text, v_antes ->> 'titulo',
            'Comunicado excluído: ' || coalesce(v_antes ->> 'titulo', ''), v_antes, null
        );
        v_result := jsonb_build_object('ok', true, 'id', v_id);
    else
        raise exception 'acao_invalida' using errcode = '22023', hint = 'acao_invalida';
    end if;

    update public.admin_confirmacoes set usado_em = now() where id = v_conf;
    return v_result;
end;
$$;

revoke all on function public.admin_mural_executar(text, text, jsonb) from public, anon, authenticated;

create or replace function public.admin_executar(
    p_token_hash text,
    p_acao text,
    p_dados jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if p_acao in (
        'criar_publicacao', 'atualizar_publicacao', 'publicar_publicacao',
        'despublicar_publicacao', 'arquivar_publicacao', 'excluir_publicacao'
    ) then
        return public.admin_mural_executar(p_token_hash, p_acao, p_dados);
    end if;
    return public.admin_executar_legado(p_token_hash, p_acao, p_dados);
end;
$$;

revoke all on function public.admin_executar_legado(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_executar(text, text, jsonb) from public, anon;
grant execute on function public.admin_executar(text, text, jsonb) to authenticated;
comment on function public.admin_executar(text, text, jsonb) is
    'Executa operações administrativas do CMS. Roteia mural e catálogo com papel e confirmação de senha de uso único.';

revoke all on function public.mural_publicacoes_atualizar_timestamps() from public, anon, authenticated;


-- #############################################################################
-- ## 20261209010000_mural_anexos.sql
-- #############################################################################

-- Anexos privados de imagem do Mural Digital.
-- As operações de escrita passam pelo admin-ops/admin-mural-anexos e RPCs
-- SECURITY DEFINER com papel, auth.uid(), confirmação one-use e auditoria.

create table if not exists public.mural_anexos (
    id uuid primary key default gen_random_uuid(),
    publicacao_id uuid not null references public.mural_publicacoes(id) on delete cascade,
    nome_original text not null check (length(btrim(nome_original)) between 1 and 255),
    storage_path text not null unique check (length(btrim(storage_path)) between 1 and 1024),
    mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
    enviado_em timestamptz not null default now(),
    ordem_exibicao integer not null default 0,
    alt_text text not null default '' check (length(alt_text) <= 500)
);

comment on table public.mural_anexos is
    'Metadados de imagens privadas do Mural; objetos ficam no bucket privado mural-anexos.';

create index if not exists mural_anexos_publicacao_ordem_idx
    on public.mural_anexos (publicacao_id, ordem_exibicao, enviado_em, id);
create index if not exists mural_anexos_enviado_em_idx
    on public.mural_anexos (enviado_em desc);

alter table public.mural_anexos enable row level security;
revoke all on public.mural_anexos from public, anon, authenticated;
grant select on public.mural_anexos to authenticated;

drop policy if exists mural_anexos_leitura_editor on public.mural_anexos;
create policy mural_anexos_leitura_editor
    on public.mural_anexos
    for select to authenticated
    using (public.e_editor());
-- Não há policies de INSERT/UPDATE/DELETE para anon/authenticated. O service
-- role fica restrito às Edge Functions e não é disponibilizado ao navegador.

-- Não tornar um bucket existente público nem modificar sua configuração. Se já
-- houver bucket homônimo público, ou policy anônima/publicamente aplicável ao
-- objeto, falhar explicitamente em vez de relaxar silenciosamente a segurança.
do $$
begin
    if exists (select 1 from storage.buckets where id = 'mural-anexos' and public) then
        raise exception 'O bucket mural-anexos já existe e está público; corrigir manualmente antes desta migration.';
    end if;

    if exists (
        select 1
          from pg_policies p
          cross join lateral unnest(p.roles) as r(role_name)
         where p.schemaname = 'storage'
           and p.tablename = 'objects'
           and r.role_name::text in ('public', 'anon')
           and (
               (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%mural-anexos%'
               or (
                   lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~ '(^|[^a-z_])true([^a-z_]|$)'
                   and lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) not like '%bucket_id%'
               )
           )
    ) then
        raise exception 'Há policy pública/anon aplicável ao bucket mural-anexos; corrigir antes desta migration.';
    end if;

    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('mural-anexos', 'mural-anexos', false, 5242880,
            array['image/jpeg', 'image/png', 'image/webp']::text[])
    on conflict (id) do nothing;
end;
$$;

create or replace function public.admin_mural_anexo_executar(
    p_token_hash text,
    p_acao text,
    p_dados jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_conf uuid;
    v_id uuid;
    v_publicacao_id uuid;
    v_antes jsonb;
    v_depois jsonb;
    v_result jsonb;
begin
    if not public.e_editor() then
        raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
    end if;
    if v_uid is null then
        raise exception 'permissao_negada' using errcode = '42501', hint = 'permissao_negada';
    end if;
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

    p_dados := coalesce(p_dados, '{}'::jsonb);

    if p_acao = 'adicionar_anexo_mural' then
        v_publicacao_id := nullif(p_dados ->> 'publicacao_id', '')::uuid;
        if v_publicacao_id is null then
            raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
        end if;
        if not exists (select 1 from public.mural_publicacoes where id = v_publicacao_id) then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        insert into public.mural_anexos (
            publicacao_id, nome_original, storage_path, mime_type, ordem_exibicao, alt_text
        ) values (
            v_publicacao_id,
            btrim(coalesce(p_dados ->> 'nome_original', '')),
            btrim(coalesce(p_dados ->> 'storage_path', '')),
            coalesce(p_dados ->> 'mime_type', ''),
            coalesce(nullif(p_dados ->> 'ordem_exibicao', '')::integer, 0),
            coalesce(p_dados ->> 'alt_text', '')
        ) returning id, to_jsonb(mural_anexos) into v_id, v_depois;

        perform public.admin_auditar(
            'criar', 'mural_anexos', v_id::text, v_depois ->> 'nome_original',
            'Anexo adicionado à publicação ' || v_publicacao_id::text, null, v_depois
        );
        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_depois);

    elsif p_acao = 'remover_anexo_mural' then
        v_id := nullif(p_dados ->> 'anexo_id', '')::uuid;
        if v_id is null then
            raise exception 'id_invalido' using errcode = '22023', hint = 'id_invalido';
        end if;
        select to_jsonb(a) into v_antes
          from public.mural_anexos a
         where a.id = v_id
         for update;
        if v_antes is null then
            raise exception 'registro_inexistente' using errcode = 'P0002', hint = 'registro_inexistente';
        end if;

        delete from public.mural_anexos where id = v_id;
        perform public.admin_auditar(
            'excluir', 'mural_anexos', v_id::text, v_antes ->> 'nome_original',
            'Anexo removido da publicação ' || coalesce(v_antes ->> 'publicacao_id', ''), v_antes, null
        );
        v_result := jsonb_build_object('ok', true, 'id', v_id, 'dados', v_antes);
    else
        raise exception 'acao_invalida' using errcode = '22023', hint = 'acao_invalida';
    end if;

    update public.admin_confirmacoes set usado_em = now() where id = v_conf;
    return v_result;
end;
$$;

revoke all on function public.admin_mural_anexo_executar(text, text, jsonb) from public, anon, authenticated;

-- Preserva a porta pública do PR22: ações existentes continuam indo exatamente
-- ao executor legado/mural; somente as duas novas ações são roteadas aqui.
create or replace function public.admin_executar(
    p_token_hash text,
    p_acao text,
    p_dados jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if p_acao in ('adicionar_anexo_mural', 'remover_anexo_mural') then
        return public.admin_mural_anexo_executar(p_token_hash, p_acao, p_dados);
    elsif p_acao in (
        'criar_publicacao', 'atualizar_publicacao', 'publicar_publicacao',
        'despublicar_publicacao', 'arquivar_publicacao', 'excluir_publicacao'
    ) then
        return public.admin_mural_executar(p_token_hash, p_acao, p_dados);
    end if;
    return public.admin_executar_legado(p_token_hash, p_acao, p_dados);
end;
$$;

revoke all on function public.admin_executar(text, text, jsonb) from public, anon;
grant execute on function public.admin_executar(text, text, jsonb) to authenticated;
