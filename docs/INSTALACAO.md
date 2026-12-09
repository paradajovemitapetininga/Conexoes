# Instalação e configuração — Painel Administrativo e Acessibilidade

Guia passo a passo para colocar o **painel administrativo** e a **camada de
acessibilidade** do Conexões – Polo 1 no ar.

> **Antes de começar:** nenhuma alteração foi feita no banco de produção nem
> em qualquer conta externa. As migrations abaixo precisam ser aplicadas por
> alguém com acesso ao painel do Supabase, e a contratação do UserWay é uma
> decisão da instituição (veja `docs/USERWAY.md`).

---

## 1. O que precisa ser feito

| # | Passo | Onde | Tempo estimado |
|---|-------|------|----------------|
| 1 | Aplicar 11 migrations SQL | Supabase → SQL Editor **ou** script | 5 min |
| 2 | Publicar 2 Edge Functions | Supabase → Edge Functions **ou** script | 10 min |
| 3 | Criar o primeiro administrador | Terminal (script ou comando curl) | 5 min |
| 4 | Remover o segredo de bootstrap | Supabase → Edge Secrets | 2 min |
| 5 | Publicar o site na Vercel | Vercel | 10 min |
| 6 | Ativar o UserWay (opcional) | userway.org | 15 min |

### Atalho: o que já está pronto para executar

Na pasta `scripts/` há quatro executáveis que automatizam os passos 1, 2, 3 e 6:

| Script | O que faz | Precisa de |
|--------|-----------|------------|
| `scripts/aplicar-migrations.mjs` | Aplica as migrations versionadas direto no Postgres e registra cada versão | senha do banco |
| `scripts/publicar-edge-functions.sh` | Publica `admin-ops` (Verify JWT ligado) e `admin-usuarios` (desligado, com autorização própria) | PAT do Supabase |
| `scripts/criar-primeiro-admin.sh` | Cria o primeiro administrador pelo caminho de bootstrap | segredo `ADMIN_SETUP_TOKEN` |
| `scripts/ativar-userway.mjs` | Grava o código da conta UserWay no `site-config.js` | Account ID do UserWay |

Detalhe de cada um nas seções correspondentes abaixo.

---

## 2. Passo 1 — Migrations no Supabase

Há **três caminhos** para aplicar as migrations. Escolha um — o resultado é o mesmo.

### Caminho A — SQL Editor (sem credencial nenhuma)

1. Abra **Supabase → SQL Editor → New query**.
2. Cole o arquivo **`supabase/APLICAR-MIGRATIONS.sql`** (contém as 11 migrations
   versionadas, na ordem, com os comentários de cada uma).
3. Clique em **Run**.

É o caminho mais simples: um arquivo, um clique. Se o SQL Editor reclamar de
tempo limite, rode as migrations separadas (tabela abaixo), uma por vez.

### Caminho B — Script (só a senha do banco)

```bash
cd entrega
npm install pg          # dependência local, só para falar com o Postgres
export SUPABASE_DB_PASSWORD='sua-senha-do-banco'
node scripts/aplicar-migrations.mjs
```

O script conecta no pooler do Supabase, aplica cada migration dentro de uma
transação (se uma falhar, nada fica pela metade), registra as versões aplicadas
em `supabase_migrations.schema_migrations` — assim o `supabase db push` do CLI
não tenta reaplicar depois — e imprime a conferência final (tabelas, políticas,
funções, Realtime).

> A senha fica só na memória do processo: ela é lida da variável de ambiente e
> nunca é gravada em arquivo.

### Caminho C — CLI do Supabase

```bash
export SUPABASE_ACCESS_TOKEN='sbp_...'        # Account Settings → Access Tokens
export SUPABASE_DB_PASSWORD='sua-senha-do-banco'
supabase link --project-ref cuameefomltdijuygzoy
supabase db push --remote
```

### Caminho D — GitHub Actions (um clique)

O repositório traz o workflow `supabase/workflows/publicar-supabase.yml`, que
aplica as migrations, publica as duas Edge Functions e cria o primeiro
administrador numa execução só. Para usar, copie esse arquivo para
`.github/workflows/publicar-supabase.yml` no GitHub, cadastre os segredos
`SUPABASE_ACCESS_TOKEN` e `SUPABASE_DB_PASSWORD` em *Settings → Secrets and
variables → Actions* e dispare **Publicar no Supabase** pela aba *Actions*.

Passo a passo: `docs/PUBLICAR-POR-PAINEL.md`.

### Arquivos individuais

Todos são idempotentes: podem ser executados novamente sem quebrar nada.

| Ordem | Arquivo | O que faz |
|-------|---------|-----------|
| 1 | `supabase/migrations/20260101000000_admin_papeis_auditoria.sql` | Tabela de histórico (`admin_auditoria`), tabela de tokens de reconfirmação (`admin_confirmacoes`) e funções de papel. |
| 2 | `supabase/migrations/20260101000100_colunas_e_slug.sql` | Coluna `slug` em `oficinas` (link estável do curso), colunas `ativo` em `categorias` e `professores`, índices. |
| 3 | `supabase/migrations/20260101000200_rls_publica_e_admin.sql` | RLS do catálogo (leitura pública, **sem escrita**) e habilitação do Realtime. |
| 4 | `supabase/migrations/20260101000300_admin_operacoes.sql` | Função `admin_executar()`: a única porta de escrita, com verificação de papel e de token de reconfirmação. |
| 5 | `supabase/migrations/20260201000000_cms_colunas_oficinas.sql` | Campos adicionais usados pelo CMS de cursos. |
| 6 | `supabase/migrations/20260201000100_cms_campos_e_admin_operacoes.sql` | Campos do CMS e operações administrativas do catálogo. |
| 7 | `supabase/migrations/20260201000200_cms_status_e_dia.sql` | Estados e campos auxiliares do CMS. |
| 8 | `supabase/migrations/20260201000300_storage_catalogo_cursos.sql` | Bucket e políticas de imagens do catálogo de cursos. |
| 9 | `supabase/migrations/20260201000400_semente_catalogo.sql` | Dados de catálogo definidos para instalação. |
| 10 | `supabase/migrations/20260201000500_cms_reativar_curso.sql` | Operação segura de reativação de curso. |
| 11 | `supabase/migrations/20261209000000_mural_publicacoes.sql` | Tabela, RLS, Realtime e ações auditadas do Mural Digital. |

**Conferência (opcional, mas recomendada).** Depois de aplicar as migrations, execute:

```sql
-- Deve listar as 4 tabelas do catálogo
select tablename from pg_publication_tables
 where pubname = 'supabase_realtime' order by tablename;

-- Deve listar as políticas criadas
select tablename, policyname, cmd, roles from pg_policies
 where schemaname = 'public' order by tablename, policyname;

-- A tabela de cursos deve ter a coluna slug
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'oficinas' and column_name = 'slug';
```

### O que as migrations NÃO fazem (e é proposital)

- **Não apagam nem sobrescrevem dados.** `oficinas`, `horarios`, `categorias` e
  `professores` continuam intactas.
- **Não dão permissão de escrita a ninguém.** As políticas de RLS liberam
  apenas `SELECT` para visitantes. Qualquer chamada direta de escrita à API
  do Supabase — mesmo com uma conta logada — é recusada pelo banco.
- **Não criam usuários do Auth.** O primeiro administrador é criado no passo 3.

---

## 3. Passo 2 — Edge Functions

As Edge Functions são o "lado servidor" do painel. Elas rodam dentro do
Supabase, onde a *service role key* já existe como variável de ambiente
(sem expô-la ao navegador).

### 3.0 Publicação pela linha de comando (recomendado)

```bash
export SUPABASE_ACCESS_TOKEN='sbp_...'   # Account Settings → Access Tokens
export SUPABASE_DB_PASSWORD='senha-do-banco'
bash scripts/publicar-edge-functions.sh
```

O script faz o `link` com o projeto e publica as duas funções sem
precisar de Docker. O **Verify JWT** fica **ligado** em `admin-ops` e
**desligado** em `admin-usuarios` (motivo em `supabase/config.toml`): o
caminho de bootstrap — que cria o primeiro administrador — chama a função sem
JWT, usando só o cabeçalho `x-admin-setup-token`; com a verificação do
gateway ligada, o gateway responde 401 *antes* do código da função rodar. A
função `admin-usuarios` autoriza toda chamada por conta própria (segredo de
bootstrap ou administrador autenticado com o papel `administrador`).

Se você também quiser o segredo de bootstrap já configurado:

```bash
export ADMIN_SETUP_TOKEN=$(openssl rand -hex 24)
bash scripts/publicar-edge-functions.sh
```

### 3.1 Publicação pelo painel do Supabase

> **Guia rápido de uma página, com os campos exatos e os comandos de
> conferência:** `docs/PUBLICAR-POR-PAINEL.md`.

1. Supabase → **Edge Functions** → **Deploy a new function**
2. Nome: `admin-ops`
3. Cole o conteúdo de `supabase/functions/admin-ops/index.ts`
4. Mantenha **Verify JWT** ligado
5. Deploy

O que ela faz, em ordem, a cada alteração:

1. valida o token do administrador (quem chamou);
2. confere o papel (`administrador` ou `editor`);
3. **confere a senha no servidor** chamando o serviço de autenticação do
   Supabase e comparando o id do usuário retornado com o do administrador
   logado — a senha nunca é gravada em log, banco ou navegador;
4. emite um token de uso único, válido por 5 minutos;
5. chama `admin_executar()`, que aplica a alteração e grava o histórico.

### 3.2 `admin-usuarios` — gestão de administradores

1. Nome: `admin-usuarios`
2. Cole o conteúdo de `supabase/functions/admin-usuarios/index.ts`
3. **Verify JWT DESLIGADO**
4. Deploy

> **Por que desligado?** O caminho de bootstrap (criar o *primeiro*
> administrador) chama esta função **sem** `Authorization`, usando apenas o
> cabeçalho `x-admin-setup-token`. Com o Verify JWT ligado, o gateway
> responde `401 Missing authorization header` antes do código da função
> rodar — o bootstrap nunca chega a ser avaliado. Desligar a verificação do
> gateway é seguro porque a função autoriza **toda** chamada por conta
> própria: ou o segredo de bootstrap confere, ou exige um JWT válido de
> `administrador`.

### 3.3 Variáveis de ambiente

Em **Supabase → Edge Functions → (cada função) → Settings → Secrets**:

| Variável | Para que serve | Padrão |
|----------|----------------|--------|
| `ALLOWED_ORIGIN` | Origem do site permitida no CORS | `https://conexoes-polo1.vercel.app` |
| `ADMIN_SETUP_TOKEN` | Segredo do cadastro inicial (apenas `admin-usuarios`) | ausente |

As duas funções também permitem `http://localhost:8000` e
`http://127.0.0.1:8000` para testes locais. Nenhuma usa CORS `*`; CORS não
substitui as verificações de sessão, perfil nem RLS.

> `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem
> nativamente em toda Edge Function do Supabase. **A service role key nunca
> deve ser enviada para o navegador nem para a Vercel.**

---

## 4. Passo 3 — Criar o primeiro administrador

O cadastro de administradores **não é público**. Para criar o primeiro
administrador (quando ainda não existe nenhum), use o segredo de bootstrap.

1. Gere um segredo forte:
   ```bash
   openssl rand -hex 24
   ```
2. Em **Supabase → Edge Functions → admin-usuarios → Secrets**, adicione:
   - nome: `ADMIN_SETUP_TOKEN`
   - valor: o segredo gerado
3. Crie o administrador pelo script, que usa a Edge Function e a chave
   publishable pública definida no painel:
   ```bash
   export ADMIN_SETUP_TOKEN='o-segredo-configurado-na-edge-function'
   export SUPABASE_PUBLISHABLE_KEY='sb_publishable_...'
   export NOME_ADMIN='Coordenação do Polo 1'
   export EMAIL_ADMIN='coordenacao@instituicao.gov.br'
   export SENHA_ADMIN='uma-senha-forte-aqui'
   bash scripts/criar-primeiro-admin.sh
   ```
   Não use `SUPABASE_ACCESS_TOKEN` no cabeçalho `apikey`: ele é um PAT da
   Management API, não uma chave cliente do projeto. Não crie usuários com SQL.
4. **Passo 4 — remova o segredo.** Em *Edge Secrets*, apague
   `ADMIN_SETUP_TOKEN`. Sem ele, o caminho de bootstrap é fechado: a partir
   daí, só um administrador autenticado cria outros.

### Papéis

| Chave interna | Rótulo de tela | Pode |
|--------------|----------------|------|
| `administrador` | Administrador | Tudo: conteúdo do catálogo **e** gestão de acessos. |
| `editor` | Operador | Gerenciar cursos, horários, categorias e professores. **Não** exclui registros e **não** vê Acessos. |
| `leitor` | Usuário | Apenas consultar listas. |

Os rótulos na tela são **Administrador**, **Operador** (`editor`) e **Usuário** (`leitor`).
As chaves internas não devem ser renomeadas: são usadas pelo JWT, RLS e Edge Functions.
O papel fica em `app_metadata`, que só o servidor altera; `user_metadata` não é
fonte de autorização. Como `papel_atual()` lê o JWT, uma mudança de papel passa
a valer no banco quando o token renovar (até cerca de uma hora); as Edge
Functions consultam o papel atual com `auth.getUser`.

---

## 5. Passo 5 — Publicar na Vercel

1. Conecte o repositório GitHub em **vercel.com → Add New → Project**.
2. **Framework Preset:** Other · **Build Command:** (vazio) · **Output Directory:** `.`
   O projeto é HTML/CSS/JS puro: não há build.
3. O `vercel.json` mantém os rewrites do catálogo e do painel e aplica
   `Cache-Control: no-store`, CSP e cabeçalhos anti-frame/nosniff/referrer
   somente em `/admin/*`.
4. **Variáveis de ambiente na Vercel:** nenhuma é obrigatória.
   - A URL e a *publishable key* do Supabase são públicas e ficam em
     `assets/js/site-config.js` (site) e `admin/js/config.js` (painel).
   - Os cabeçalhos de segurança definidos no `vercel.json` aplicam-se somente
     a `/admin/*`; a política CSP permite os recursos necessários do painel e
     não altera o site público.
5. Publique. Endereços finais esperados:
   - site: `https://conexoes-polo1.vercel.app/`
   - painel: `https://conexoes-polo1.vercel.app/admin/`

### Cadastrar o domínio no Supabase

Em **Supabase → Authentication → URL Configuration**, acrescente o domínio da
Vercel em *Redirect URLs* (ex.: `https://conexoes-polo1.vercel.app/admin/**`).
Isso evita que o Supabase recuse o login por origem não autorizada.

---

## 6. Passo 6 — Ativar o UserWay (opcional)

O widget **já está integrado**, mas não carrega enquanto não houver um
código de conta válido — nada de placeholder entra em produção.

1. Obtenha o código: <https://userway.org/code/> (use o e-mail da conta
   institucional que gerencia o domínio).
2. Grave o código no projeto:
   ```bash
   node scripts/ativar-userway.mjs SEU_ACCOUNT_ID
   ```
   (ou, à mão, em `assets/js/site-config.js` → `userway.clientId`).
3. Cadastre o domínio `conexoes-polo1.vercel.app` no painel do UserWay
   (<https://manage.userway.org>).
4. Publique novamente na Vercel (o `site-config.js` mudou).

Detalhes, preços e o que muda em cada plano: **`docs/USERWAY.md`**.

> **Verificado em teste real:** com um `clientId` preenchido, o navegador
> pede `https://cdn.userway.org/widget.js` ao CDN oficial, o widget aparece
> no canto inferior direito e o painel nativo de acessibilidade continua no
> cabeçalho — sem sobreposição entre os dois, e sem sobreposição com o botão
> do WhatsApp.

---

## 7. Rodar localmente

```bash
# site público
cd entrega
python3 -m http.server 8080
# → http://localhost:8080/

# painel administrativo
# → http://localhost:8080/admin/
```

O painel exige login real: use uma conta cadastrada no Supabase Auth com
papel definido em `app_metadata.papel`.

Para o banco local, use as migrations em ordem num Postgres 13+ (as mesmas
scripts rodam no Supabase).

---

## 8. Como o site público fica em dia com o painel

1. O site lê `horarios` (com `oficinas`, `categorias` e `professores`) usando a
   *publishable key* — a mesma base que o painel escreve.
2. As migrations habilitam o **Realtime** nas tabelas do catálogo e em `mural_publicacoes`: quando o painel
   salva uma alteração, a página aberta no navegador se atualiza sozinha,
   sem republicar o site.
3. Arquivos `ativo = false` somem do site (ficam arquivados, visíveis só no
   painel). Reativar é um clique.
4. O endereço do curso (`/cursos/<slug>`) é gravado em `oficinas.slug` no
   momento da criação e **não muda** quando o curso é renomeado — os links
   publicados continuam válidos.

As operações do mural também usam `admin-ops`. Ao aplicar a migration 11 e
publicar o código atualizado dessa função, o mural passa a aceitar as novas
ações com confirmação de senha, autorização por papel e registro de auditoria.
O site estático também precisa ser publicado na Vercel para servir a seção e o
gerenciador novos; depois disso, mudanças nos comunicados chegam por Realtime.

---

## 9. Checklist de verificação após a instalação

- [ ] `/admin/` abre a tela de login e recusa acesso sem sessão
- [ ] O login com e-mail e senha entra no painel
- [ ] Criar um curso exige a senha do administrador
- [ ] A senha errada é recusada e nada é alterado
- [ ] O curso criado aparece no site público (recarregue ou aguarde o Realtime)
- [ ] Arquivar um curso o remove do site
- [ ] A alteração aparece em *Histórico* com autor, data e valores antes/depois
- [ ] Um usuário sem papel não consegue escrever pela API
- [ ] `/cursos/teatro` continua abrindo a página do curso
- [ ] O VLibras aparece no canto esquerdo e traduz o texto selecionado
- [ ] O painel de acessibilidade abre, salva a preferência e ela continua na próxima página
