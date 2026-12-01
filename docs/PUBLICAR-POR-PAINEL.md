# Publicação no painel do Supabase — guia rápido

Guia de uma página para quem vai **aplicar as migrations e publicar as Edge
Functions pelo painel do Supabase** (sem linha de comando, sem token).

> **Já está no ar o restante:** o site público e o painel `/admin/` já foram
> publicados no repositório (`paradajovemitapetininga/Conexoes`) e a Vercel já
> faz o deploy automático. O que falta é só esta parte do servidor.

---

## CAMINHO MAIS SIMPLES — um arquivo, uma execução

**Arquivo:** `supabase/APLICAR-TUDO.sql`

Esse arquivo faz **tudo** do banco numa tacada só: aplica as 4 migrations
(tabelas do painel, coluna `slug`, RLS, Realtime e a função `admin_executar`)
e cria o **primeiro administrador**, já com o papel `administrador` gravado no
`app_metadata` — que é exatamente de onde o Supabase Auth lê o papel.

1. Abra o arquivo `supabase/APLICAR-TUDO.sql` e edite **três linhas** lá no
   final (bloco `CONFIGURAÇÃO`):

   ```sql
   v_email constant text := 'coordenacao@instituicao.gov.br';  -- ← seu e-mail
   v_senha constant text := 'uma-senha-forte-aqui';             -- ← sua senha
   v_nome  constant text := 'Coordenação do Polo 1';            -- ← nome exibido
   ```

2. Supabase → **SQL Editor → New query** → cole o arquivo inteiro → **Run**.

3. Pronto. O painel já aceita login em <https://conexoes-polo1.vercel.app/admin/>.

> **Se as migrations já foram aplicadas** (confira com a consulta do passo 1
> abaixo: se `select version from supabase_migrations.schema_migrations`
> retornar 4 linhas), você pode usar só o arquivo menor
> **`supabase/criar-primeiro-admin.sql`** — mesmo bloco, sem as migrations.

> O arquivo pode ser executado quantas vezes quiser: as migrations são
> idempotentes e a criação do administrador **repara** a conta em vez de
> duplicá-la. A senha é guardada como hash bcrypt — nunca em texto puro.

**Se preferir não editar o arquivo**, me mande a senha do banco
(Supabase → Project Settings → Database → Database password) que eu aplico
tudo por aqui e confiro o resultado.

**Depois disso** (para gerenciar os demais administradores pela tela do
painel), publique a Edge Function `admin-usuarios` — passo 2 abaixo.

### Se o login responder "Não foi possível entrar agora"

Esse erro em vermelho significa que o servidor de autenticação (GoTrue) não
conseguiu ler a conta. A causa quase sempre é uma coluna de token da tabela
`auth.users` preenchida com `NULL` em vez de string vazia — o GoTrue exige
`''`. O arquivo `criar-primeiro-admin.sql` já grava essas colunas
corretamente e repara contas antigas; basta reexecutá-lo.

---

## CAMINHO DETALHADO — passo a passo no painel

## Passo 1 — Aplicar as migrations

> Se você vai usar o **caminho mais simples** (arquivo único), pule este passo:
> o `APLICAR-TUDO.sql` já aplica as migrations e cria o administrador.

**Supabase → SQL Editor → New query**

1. Abra o arquivo `supabase/APLICAR-MIGRATIONS.sql` (dentro de
   `entrega-conexoes-polo1.zip`) e copie **todo** o conteúdo.
2. Cole na query e clique em **Run**.
3. Se aparecer aviso de tempo limite, rode as quatro migrations separadas,
   uma por vez, na ordem:

   | Ordem | Arquivo |
   |-------|---------|
   | 1 | `supabase/migrations/20260101000000_admin_papeis_auditoria.sql` |
   | 2 | `supabase/migrations/20260101000100_colunas_e_slug.sql` |
   | 3 | `supabase/migrations/20260101000200_rls_publica_e_admin.sql` |
   | 4 | `supabase/migrations/20260101000300_admin_operacoes.sql` |

**Como conferir** (SQL Editor → New query):

```sql
-- deve vir 4 linhas
select version from supabase_migrations.schema_migrations order by version;

-- deve vir 5 linhas (4 de leitura + 1 de auditoria)
select tablename, policyname, cmd from pg_policies
 where schemaname = 'public' order by tablename, policyname;

-- deve vir 8 funções
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and proname in ('admin_executar','admin_auditar','admin_indicadores',
                   'e_administrador','e_editor','papel_atual','slugify','slug_unico')
 order by proname;

-- deve vir 4 tabelas
select tablename from pg_publication_tables
 where pubname = 'supabase_realtime' order by tablename;
```

> O arquivo é idempotente: se rodar duas vezes, não acontece nada de ruim.

---

## Passo 2 — Publicar a Edge Function `admin-ops`

**Supabase → Edge Functions → Create a new function**

| Campo | Valor |
|-------|-------|
| Nome | `admin-ops` |
| Tipo | Function (não "background worker") |
| Entry point | `index.ts` |
| **Verify JWT** | **LIGADO** (padrão da plataforma — não desligue) |

Cole o conteúdo de `supabase/functions/admin-ops/index.ts` no editor e
clique em **Deploy**.

---

## Passo 3 — Publicar a Edge Function `admin-usuarios`

Repita o passo 2 com:

| Campo | Valor |
|-------|-------|
| Nome | `admin-usuarios` |
| Entry point | `index.ts` |
| **Verify JWT** | **DESLIGADO** |

Cole o conteúdo de `supabase/functions/admin-usuarios/index.ts` e clique em
**Deploy**.

> **Por que DESLIGADO aqui e LIGADO na `admin-ops`?** O caminho de bootstrap
> (criar o *primeiro* administrador) chama esta função **sem**
> `Authorization`, só com o cabeçalho `x-admin-setup-token`. Com o Verify
> JWT ligado, o gateway responde `401 Missing authorization header` antes do
> código da função rodar. Desligado, a função se autoriza sozinha: o segredo
> de bootstrap **ou** um JWT válido de `administrador`.

> O editor do painel já aceita o import `npm:@supabase/supabase-js@2.118.0`
> usado nos dois arquivos — não é preciso instalar nada nem criar
> `import_map.json`.

---

## Passo 4 — Definir o segredo de bootstrap e criar o 1º administrador

> Se você usou o **caminho mais simples**, o administrador já foi criado e este
> passo é dispensável — basta publicar a `admin-usuarios` (passo 3) para
> gerenciar os demais. O segredo de bootstrap **não é necessário**: o caminho
> de bootstrap se fecha sozinho quando já existe um administrador ativo.

### 4.1 Definir o segredo

1. Gere um segredo:
   ```bash
   openssl rand -hex 24
   ```
2. **Supabase → Edge Functions → admin-usuarios → (aba) Secrets → Add new secret**
   - nome: `ADMIN_SETUP_TOKEN`
   - valor: o segredo gerado
3. **Deploy** (o segredo só vale depois do novo deploy da função).

### 4.2 Criar o administrador

```bash
curl -X POST 'https://cuameefomltdijuygzoy.supabase.co/functions/v1/admin-usuarios' \
  -H 'x-admin-setup-token: COLE_AQUI_O_SEGREDO' \
  -H 'Content-Type: application/json' \
  -d '{
        "acao": "criar",
        "nome": "Coordenação do Polo 1",
        "email": "SEU_EMAIL@INSTITUICAO.gov.br",
        "senha": "uma-senha-forte-aqui",
        "papel": "administrador",
        "status": "ativo"
      }'
```

Resposta esperada: `{"ok": true, "dados": {...}}` com HTTP **201**.

Se responder HTTP 400 com `confirmacao_ausente`, é porque o e-mail já existe
— nesse caso entre no painel com a conta atual e crie o usuário pela tela
**Administradores**.

### 4.3 Fechar o caminho de bootstrap (importante)

**Supabase → Edge Functions → admin-usuarios → Secrets → apague
`ADMIN_SETUP_TOKEN`** → Deploy.

Depois disso, o caminho de bootstrap está fechado: só um administrador
autenticado cria outros usuários.

---

## Passo 5 — Conferir que está tudo no ar

```bash
# 1) a função exige autenticação (401 é o resultado correto sem token)
curl -i -X POST 'https://cuameefomltdijuygzoy.supabase.co/functions/v1/admin-ops' \
  -H 'Content-Type: application/json' -d '{"acao":"listar"}'

# 2) a escrita direta pela API é bloqueada pelo banco (403 é o resultado correto)
curl -i -X POST 'https://cuameefomltdijuygzoy.supabase.co/rest/v1/oficinas' \
  -H 'apikey: sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu' \
  -H 'Content-Type: application/json' -d '{"nome":"teste"}'
```

Depois, abra <https://conexoes-polo1.vercel.app/admin/>, entre com o e-mail e a
senha do administrador criado e confirme:

- [ ] o painel abre e mostra o painel principal;
- [ ] criar um curso pede a confirmação de senha;
- [ ] senha errada → nada é alterado;
- [ ] o curso criado aparece no site público;
- [ ] a alteração aparece em **Histórico**;
- [ ] um usuário sem papel não consegue escrever pela API.

---

## Configuração recomendada do Supabase Auth

**Supabase → Authentication → URL Configuration**

| Campo | Valor |
|-------|-------|
| Site URL | `https://conexoes-polo1.vercel.app` |
| Redirect URLs | `https://conexoes-polo1.vercel.app/admin/**` |

Isso evita recusa de login por origem não autorizada. O login do painel usa
e-mail e senha (sem link de e-mail), mas a configuração deixa o projeto
correto para os demais usos do Auth.

---

## Se algo der errado

| Sintoma | Causa provável | O que fazer |
|---------|---------------|-------------|
| `404` ao chamar a função | função não foi publicada, ou o nome está diferente | confira o nome exato em Edge Functions |
| `401` mesmo com token (na `admin-ops`) | Verify JWT desligado, ou o segredo não foi aplicado (falta o Deploy) | ligue o Verify JWT e redeploy |
| `401 Missing authorization header` ao criar o 1º admin | Verify JWT **ligado** na `admin-usuarios` | desligue o Verify JWT e redeploy (o bootstrap não leva JWT) |
| `confirmacao_ausente` ao criar admin | e-mail já cadastrado | entre no painel e crie pela tela Administradores |
| `bootstrap_encerrado` | já existe administrador ativo | apague o segredo `ADMIN_SETUP_TOKEN` |
| `new row violates row-level security policy` ao tentar escrever pela API | **comportamento esperado** — a escrita direta é bloqueada de propósito | use o painel |
| O site não mostra os cursos do banco | migrations ainda não aplicadas | refaça o passo 1 |

---

## Alternativa: publicar com UM clique pelo GitHub Actions

O repositório traz o arquivo `.github/workflows/publicar-supabase.yml`, que faz
os passos 1 a 4 sozinho (migrations, Edge Functions, primeiro administrador e
a remoção do segredo de bootstrap).

**Ele precisa ser colocado no repositório uma vez** — a integração automática
usada para publicar o site não tem permissão para criar arquivos de workflow
do GitHub (é uma proteção do próprio GitHub). Para adicionar:

1. No GitHub, abra o repositório `paradajovemitapetininga/Conexoes`.
2. Clique em **Add file → Create new file**.
3. No campo do nome, digite exatamente: `.github/workflows/publicar-supabase.yml`
4. Cole o conteúdo do arquivo `supabase/workflows/publicar-supabase.yml` (que
   também está no ZIP da entrega) e clique em **Commit changes**.

Depois, uma vez só:

4. **Settings → Secrets and variables → Actions → New repository secret**:
   - `SUPABASE_ACCESS_TOKEN` — Supabase → Account Settings → Access Tokens →
     Generate new token (começa com `sbp_`).
   - `SUPABASE_DB_PASSWORD` — Supabase → Project Settings → Database →
     Database password.
5. Na aba **Actions**, escolha **Publicar no Supabase** → **Run workflow**.
   Marque **criar_admin** e informe nome, e-mail e senha do administrador
   (a senha é mascarada nos logs).
6. Ao terminar, leia o resumo que aparece na própria execução do workflow.

A publicação pelo painel (passos 1 a 4 acima) e pelo workflow podem ser usadas
em qualquer ordem — o resultado final é o mesmo.
