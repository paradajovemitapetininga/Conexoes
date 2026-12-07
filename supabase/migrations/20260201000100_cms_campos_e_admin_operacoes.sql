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
