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
