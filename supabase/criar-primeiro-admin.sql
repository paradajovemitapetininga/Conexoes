-- =============================================================================
-- Criar (ou reparar) o PRIMEIRO administrador do Conexões Polo 1
-- -----------------------------------------------------------------------------
-- !! CAMINHO DE EMERGÊNCIA — o caminho oficial é scripts/reparar-admin.mjs !!
--
-- Este arquivo grava DIRETO em auth.users e auth.identities. Isso é frágil
-- (o esquema do auth muda entre versões do GoTrue) e depende de o SQL Editor
-- estar aberto NO MESMO projeto que o painel usa — o painel aponta para
-- cuameefomltdijuygzoy (veja admin/js/config.js). Executar este arquivo em
-- outro projeto cria a conta lá, e o painel continua respondendo
-- "E-mail ou senha inválidos." sem dar nenhuma pista.
--
-- Prefira sempre:
--     export SUPABASE_ACCESS_TOKEN='sbp_...'
--     export SENHA_ADMIN='a-senha'
--     node scripts/reparar-admin.mjs --reparar
-- (API oficial do Supabase, em ambiente seguro, sem tocar em auth.users)
--
-- Diagnóstico do problema: docs/LOGIN-ADMINISTRATIVO.md
--
-- COMO USAR (só em emergência)
--   1. Edite as três constantes do bloco "CONFIGURAÇÃO" (lá em baixo).
--   2. Execute o arquivo inteiro no SQL Editor do Supabase (pode rodar de novo:
--      se o usuário já existir, a conta é REPARADA, sem duplicar).
--   3. CONFIRME que o SQL Editor está no projeto cuameefomltdijuygzoy.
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
