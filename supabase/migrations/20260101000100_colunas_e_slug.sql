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
