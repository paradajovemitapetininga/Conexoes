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
