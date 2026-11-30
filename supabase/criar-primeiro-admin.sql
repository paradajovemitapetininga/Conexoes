-- =============================================================================
-- Criar o PRIMEIRO administrador do Conexões Polo 1 (diretamente no banco)
-- -----------------------------------------------------------------------------
-- COMO USAR
--   1. Edite as três constantes do bloco "CONFIGURAÇÃO" (lá em baixo).
--   2. Supabase → SQL Editor → New query → cole este arquivo → Run.
--
-- O arquivo pode ser executado mais de uma vez: se o e-mail já existir, a
-- senha e o papel são atualizados em vez de duplicar a conta.
--
-- POR QUE ESTE ARQUIVO EXISTE
--   O cadastro de administradores não é público. O caminho normal é a Edge
--   Function `admin-usuarios` com o segredo de bootstrap (ADMIN_SETUP_TOKEN).
--   Este arquivo é o caminho de primeira publicação: cria a conta diretamente
--   nas tabelas do Supabase Auth, já com o papel "administrador" gravado em
--   app_metadata — que é exatamente onde o GoTrue lê esse papel.
--
-- SEGURANÇA
--   A senha nunca é gravada em log, cookie, localStorage ou histórico.
--   Aqui ela é transformada em hash bcrypt (pgcrypto) e só o hash é salvo —
--   o mesmo formato de qualquer conta do Supabase Auth.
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

    v_usuario     uuid;
    v_existe      boolean := false;
    v_hash        text;
    v_esquema     text;
    v_colunas     text[];
    v_faltando    text[];
    v_valores     text;
    v_sql         text;
    v_dados       jsonb;
    v_dados_ident jsonb;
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

    -- A função crypt precisa ser avaliada: o texto é montado como expressão
    -- e executado, para que o banco devolva o hash (e não o código).
    v_hash := format('%I.crypt(%L, %I.gen_salt(%L))', v_esquema, v_senha, v_esquema, 'bf');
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
    -- 3. Grava a conta em auth.users
    --    (as colunas são montadas dinamicamente: só entram as que existem
    --     na tabela desta versão do GoTrue)
    -- ------------------------------------------------------------------
    v_dados := jsonb_build_object(
        'instance_id',         '00000000-0000-0000-0000-000000000000'::uuid,
        'id',                  v_usuario,
        'aud',                 'authenticated',
        'role',                'authenticated',
        'email',               v_email,
        'encrypted_password',  v_hash,
        'email_confirmed_at',  now(),
        'raw_app_meta_data',   jsonb_build_object(
                                 'provider',  'email',
                                 'providers', jsonb_build_array('email'),
                                 'papel',     'administrador'
                             ),
        'raw_user_meta_data',  jsonb_build_object('nome', v_nome, 'email', v_email),
        'created_at',          now(),
        'updated_at',          now(),
        'is_sso_user',         false,
        'is_anonymous',        false
    );

    -- Somente colunas comuns entram no INSERT: colunas "generated"
    -- (attgenerated <> '') são calculadas pelo banco e não aceitam valor.
    select coalesce(array_agg(c.column_name order by c.ordinal_position), '{}'::text[])
      into v_colunas
      from information_schema.columns c
      join pg_catalog.pg_class t       on t.relname = c.table_name
      join pg_catalog.pg_namespace ns   on ns.oid = t.relnamespace and ns.nspname = c.table_schema
      join pg_catalog.pg_attribute a    on a.attrelid = t.oid and a.attname = c.column_name
     where c.table_schema = 'auth'
       and c.table_name = 'users'
       and c.column_name = any (array(select jsonb_object_keys(v_dados)))
       and a.attgenerated = '';

    select coalesce(array_agg(c.column_name order by c.column_name), '{}'::text[])
      into v_faltando
      from information_schema.columns c
      join pg_catalog.pg_class t       on t.relname = c.table_name
      join pg_catalog.pg_namespace ns   on ns.oid = t.relnamespace and ns.nspname = c.table_schema
      join pg_catalog.pg_attribute a    on a.attrelid = t.oid and a.attname = c.column_name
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

    v_sql := 'insert into auth.users (' || array_to_string(v_colunas, ', ') || ') values (' || v_valores || ')';

    if v_existe then
        -- conta já existente: atualiza senha, papel e nome (sem duplicar)
        v_sql := 'update auth.users set '
              || 'encrypted_password = ' || format('%L', v_hash) || ', '
              || 'email_confirmed_at = coalesce(email_confirmed_at, now()), '
              || 'raw_app_meta_data = coalesce(raw_app_meta_data, ''{}''::jsonb) || '
              || format('%L', jsonb_build_object('papel', 'administrador')) || '::jsonb, '
              || 'raw_user_meta_data = coalesce(raw_user_meta_data, ''{}''::jsonb) || '
              || format('%L', jsonb_build_object('nome', v_nome)) || '::jsonb, '
              || 'updated_at = now() '
              || 'where id = ' || quote_literal(v_usuario::text) || '::uuid';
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
        v_dados_ident := jsonb_build_object(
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

        -- Mesma regra das colunas geradas: em projetos mais novos,
        -- auth.identities.email é calculada a partir de identity_data
        -- (generated always as ...) e não pode receber valor no INSERT.
        select coalesce(array_agg(c.column_name order by c.ordinal_position), '{}'::text[])
          into v_colunas
          from information_schema.columns c
          join pg_catalog.pg_class t     on t.relname = c.table_name
          join pg_catalog.pg_namespace ns on ns.oid = t.relnamespace and ns.nspname = c.table_schema
          join pg_catalog.pg_attribute a  on a.attrelid = t.oid and a.attname = c.column_name
         where c.table_schema = 'auth'
           and c.table_name = 'identities'
           and c.column_name = any (array(select jsonb_object_keys(v_dados_ident)))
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
                        then format('%L', v_dados_ident -> c.column_name)
                        else format('%L', v_dados_ident ->> c.column_name)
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
    raise notice 'Administrador criado: % (papel: administrador).', v_email;
    raise notice 'Agora entre em https://conexoes-polo1.vercel.app/admin/ com este e-mail e a senha definida acima.';
end;
$$;


-- =============================================================================
-- Conferência: lista os administradores já cadastrados
-- =============================================================================
select
    u.email,
    u.email_confirmed_at is not null               as email_confirmado,
    coalesce(u.raw_app_meta_data ->> 'papel', '')  as papel,
    u.raw_user_meta_data  ->> 'nome'               as nome,
    (select count(*) from auth.identities i
      where i.user_id = u.id and i.provider = 'email') as identidades
from auth.users u
where coalesce(u.raw_app_meta_data ->> 'papel', '') in ('administrador', 'editor', 'leitor')
order by u.created_at desc;
