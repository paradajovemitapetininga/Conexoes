# Login administrativo — diagnóstico, causa e correção

**Projeto:** Conexões – Polo 1 · **Painel:** <https://conexoes-polo1.vercel.app/admin/>
**Supabase do painel:** `cuameefomltdijuygzoy`

Este documento registra a causa do erro **"E-mail ou senha inválidos."** no painel
administrativo, o que foi feito para resolver e como repetir o procedimento.

---

## 1. O sintoma

Ao entrar em `/admin/` com um e-mail e uma senha, o painel respondia:

> E-mail ou senha inválidos.

A conta existia, estava com e-mail confirmado, com uma identidade do provedor
"email" e com `app_metadata.papel = "administrador"` — **mas a senha nunca era
aceita**.

---

## 2. A causa real

**A conta administrativa não existia no projeto Supabase que o painel usa.**

O painel conversa com o projeto `cuameefomltdijuygzoy` (`admin/js/config.js`).
Esse projeto tem as migrations aplicadas (`public.papel_atual()`,
`public.admin_auditoria`, políticas de RLS) e a Edge Function `admin-ops`
publicada — mas **não tinha nenhum usuário com o e-mail do administrador**.

A conta existia em **outro projeto** do Supabase (é lá que o script SQL de
criação foi executado e de onde veio a consulta que mostra `papel =
administrador`). Trocar de projeto troca todo o `auth.users`: o mesmo e-mail
em outro projeto é outra conta, com outro id, outra senha e outro papel.

### Como isso se manifestava

O `supabase-js` envia a requisição para `POST /auth/v1/token?grant_type=password`.
O GoTrue procura o usuário com:

```sql
instance_id = '00000000-0000-0000-0000-000000000000'
AND LOWER(email) = 'paradajovemitapetininga@gmail.com'
AND aud = 'authenticated'
AND is_sso_user = false
```

Não achando a linha, ele responde **HTTP 400 `invalid_credentials`** — a mesma
resposta de "senha errada". Por isso o painel parecia funcionar e a conta
parecia existir.

### Evidências coletadas

| Verificação | Resultado |
|---|---|
| `GET /auth/v1/settings` (chave publishable) | HTTP 200 — chave e projeto válidos |
| `POST /auth/v1/token?grant_type=password` | HTTP 400 `invalid_credentials` |
| `POST /auth/v1/signup` com o e-mail do administrador | **HTTP 200 — criou conta nova** (o e-mail não existia) |
| `GET /rest/v1/categorias|oficinas|professores|horarios` | HTTP 200, **0 linhas** (o catálogo público vem do `dados.js`) |
| `POST /functions/v1/admin-ops` | HTTP 401 — **publicada** |
| `POST /functions/v1/admin-usuarios` | HTTP 404 — **não publicada** |
| `POST /rest/v1/rpc/papel_atual` | HTTP 200 `""` — migrations aplicadas neste projeto |

O `signup` é a prova decisiva: quando o e-mail **já existe e está confirmado**,
o GoTrue responde `422 User already registered`. Ele criou uma conta nova,
logo o e-mail não estava em `auth.users` neste projeto.

> **Observação sobre o script SQL:** `supabase/criar-primeiro-admin.sql` grava
> direto em `auth.users` e `auth.identities`. Ele funciona, mas é frágil
> (o esquema do `auth` muda entre versões do GoTrue) e — como aconteceu aqui —
> pode rodar em um projeto diferente do que o painel usa, sem erro visível.
> Por isso ele foi marcado como **caminho de emergência** e o caminho oficial
> (`scripts/reparar-admin.mjs`) passou a ser o recomendado.

---

## 3. O que **não** era a causa

| Item | Verificação | Resultado |
|---|---|---|
| URL do Supabase errada | `admin/js/config.js` vs. projeto com schema, RLS e Edge Function | ✅ correta |
| Chave publishable inválida | `GET /auth/v1/settings` | ✅ HTTP 200 |
| Chave diferente em dev/produção | `config.js` do repositório vs. arquivo publicado na Vercel | ✅ idênticos |
| Código do `signInWithPassword` | `admin/js/authService.js` | ✅ correto |
| Instâncias duplicadas do cliente | `admin/js/supabaseClient.js` | ✅ uma só, `window.supabaseClient` |
| Consulta do papel | `app_metadata.papel` no JWT `public.papel_atual()` | ✅ mesma fonte de verdade |
| RLS bloqueando o perfil | políticas de `public.admin_auditoria` | ✅ só afetam leitura de dados, não o login |
| Sessão / `localStorage` | `persistSession: true`, `autoRefreshToken: true` | ✅ correto |

**Havia, porém, três defeitos reais no painel** que escondiam a causa e
permitiam o acesso indevido — corrigidos junto (seção 4).

---

## 4. As correções

### 4.1 No painel (front-end)

| Arquivo | Correção |
|---|---|
| `admin/js/diagnostico.js` (novo) | Registro de diagnóstico **sem segredos**: filtra `senha`, `token`, `chave`, `hash`… e guarda o histórico em `sessionStorage` + console. |
| `admin/js/pages/login.js` | Deixa de tratar **todo** HTTP 400 como "E-mail ou senha inválidos." Agora cada causa tem sua mensagem: `invalid_credentials`, `email_not_confirmed` (400, `error_code` próprio), falha de rede e demais. Registra o código real do erro. |
| `admin/js/authService.js` | `temPapel()` (papel válido) e `descreverErro()` (normaliza `status`/`code`/`rede`). `permitido()` agora **nega** quando o usuário não tem papel válido. |
| `admin/js/guard.js` | Bloqueia quem entra **sem papel** (antes, bastava estar autenticado para abrir o painel inteiro). Mantém a sessão quando a falha é só de rede, em vez de deslogar. Registra a sessão encerrada em outra aba. |
| `admin/login.html` + 7 páginas | Incluem `js/diagnostico.js`. |

Antes, `login.js` fazia `error?.status === 400 ? ERRO_GENERICO : ERRO_INESPERADO`.
O GoTrue responde **400 tanto para `invalid_credentials` quanto para
`email_not_confirmed`** — as duas causas viravam a mesma mensagem.

### 4.2 No servidor (conta)

A conta é criada/reparada **pela API oficial do Supabase** (`auth.admin.*`),
em ambiente seguro. Nada de gravar `auth.users` ou `auth.identities` por SQL.

```bash
# Personal Access Token (Supabase → Account Settings → Access Tokens)
export SUPABASE_ACCESS_TOKEN='sbp_...'
export SENHA_ADMIN='a-senha-do-administrador'

node scripts/reparar-admin.mjs --diagnostico          # relatório (leitura)
node scripts/reparar-admin.mjs --reparar              # cria/repara + testa o login
node scripts/reparar-admin.mjs --reparar --remover-duplicados
```

Ou pelo GitHub Actions: copie `supabase/workflows/reparar-admin.yml` para
`.github/workflows/`, cadastre `SUPABASE_ACCESS_TOKEN` como segredo do
repositório e dispare **"Reparar acesso administrativo"**.

### 4.3 O caminho oficial de criar o 1º administrador estava bloqueado

Além de a conta não existir no projeto, o **bootstrap documentado nunca
podia funcionar**: `admin-usuarios` era publicada com **Verify JWT ligado**
(`supabase/config.toml`, `scripts/publicar-edge-functions.sh` e
`supabase/workflows/publicar-supabase.yml`).

O bootstrap chama a função **sem** `Authorization`, usando só o cabeçalho
`x-admin-setup-token`. Com a verificação do gateway ligada, a plataforma
responde `401 Missing authorization header` **antes** do código da função
rodar — exatamente o que acontece com `admin-ops`:

```
POST /functions/v1/admin-ops  →  {"code":"UNAUTHORIZED_NO_AUTH_HEADER","message":"Missing authorization header"}
```

Corrigido: `admin-ops` continua com Verify JWT **ligado** (sempre exige
sessão de administrador) e `admin-usuarios` passa a ser publicada com
`--no-verify-jwt`. É seguro porque a função autoriza **toda** chamada por
conta própria — ou o segredo `ADMIN_SETUP_TOKEN` confere, ou exige um JWT
válido com o papel `administrador`.

### 4.4 O que **não** foi tocado

Catálogo público, páginas do site, estrutura visual, tabelas, migrations,
políticas de RLS, cadastros de alunos, horários das oficinas e as demais
contas de usuário do projeto. Nenhum registro foi apagado.

---

## 5. Matriz de testes

`scripts/testar-painel.mjs` roda a matriz completa (Playwright + Chromium):

| # | Teste | Onde |
|---|---|---|
| 1 | Login com o administrador existente | `--email`/`--senha` |
| 2 | Verificação do papel `administrador` no cabeçalho | idem |
| 3 | Acesso à página principal do painel | idem |
| 4 | Atualização da página mantendo a sessão | idem |
| 5 | Navegação entre páginas administrativas | idem |
| 6 | Logout encerra a sessão | idem |
| 7 | Bloqueio administrativo sem autenticação | sempre |
| 8 | Bloqueio para usuário sem permissão (papel `leitor`) | criado via Admin API quando há `SUPABASE_ACCESS_TOKEN` |
| 9 | Usuário autenticado **sem papel** é barrado | idem |
| 10 | O mesmo fluxo no endereço publicado (Vercel) | `--base` |

```bash
python3 -m http.server 8000
node scripts/testar-painel.mjs --base=http://localhost:8000 \
  --email=... --senha=...

node scripts/testar-painel.mjs --base=https://conexoes-polo1.vercel.app \
  --email=... --senha=...
```

---

## 6. Se o login falhar de novo

1. Abra o console do navegador e procure `[diagnostico]`.
2. `diagnostico.resumo()` no console devolve o histórico da sessão.
3. O `error_code` registrado diz o que aconteceu de verdade:
   * `invalid_credentials` — e-mail ou senha errados **ou conta ausente no projeto**;
   * `email_not_confirmed` — a conta existe mas o e-mail não foi confirmado;
   * sem código, com `rede: true` — o Supabase está inacessível.
4. Rode `node scripts/reparar-admin.mjs --diagnostico` no servidor para ver o
   estado real das contas.
