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
