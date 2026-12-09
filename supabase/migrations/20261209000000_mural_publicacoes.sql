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
