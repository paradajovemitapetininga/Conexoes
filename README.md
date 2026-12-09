# Conexões – Polo 1

Portal institucional do Conexões Polo 1 (Itapetininga – SP), com **painel
administrativo** e **acessibilidade digital** alinhados à WCAG 2.2 (nível AA).

Site público: <https://conexoes-polo1.vercel.app/>
Painel: <https://conexoes-polo1.vercel.app/admin/>

> **Estado deste checkout:** as alterações do Mural Digital estão apenas nesta
> cópia local. Ainda não foram aplicadas no Supabase nem publicadas na Vercel.
> O procedimento de implantação está em **`docs/RELATORIO-MURAL-DIGITAL.md`**
> e **`docs/INSTALACAO.md`**.

---

## O que tem aqui

| Parte | Onde | Observação |
|-------|------|------------|
| Site público | `index.html`, `curso.html`, `404.html`, `declaracao-de-acessibilidade.html` | HTML5 + CSS3 + JavaScript puro, sem framework — **publicado** |
| Painel administrativo | `admin/` | Login Supabase, permissões por papel, confirmação de senha, histórico — **publicado** |
| Banco de dados | `supabase/migrations/` | 11 migrations SQL (aplicar na ordem) |
| Servidor | `supabase/functions/` | Edge Functions em Deno — operações administrativas validadas no servidor |
| Documentação | `docs/` | Instalação, uso, testes, acessibilidade, UserWay, VLibras, LGPD |

**O projeto existente foi preservado.** As tabelas `oficinas`, `horarios`,
`categorias` e `professores` continuam as mesmas; o painel administrativo
escreve exatamente nelas, e o site público lê as mesmas. Nenhum dado foi
apagado, sobrescrito ou inventado.

---

## Decisões de segurança

1. **Nenhuma escrita direta pela API.** As políticas de RLS liberam apenas
   leitura. Qualquer `POST`/`PATCH`/`DELETE` direto na API do Supabase é
   recusado pelo banco, mesmo por um usuário autenticado.
2. **Toda alteração exige a senha do administrador.** O navegador mostra uma
   janela de confirmação; a senha é conferida **no servidor** e nunca é
   gravada em log, banco, `localStorage` ou cookie.
3. **Token de uso único.** A senha validada gera um token de reautenticação
   válido por 5 minutos, consumido uma única vez. É ele que autoriza a
   escrita no banco.
4. **Papel no servidor.** `administrador`, `editor` e `leitor` ficam em
   `app_metadata` do usuário — gravado apenas pelo servidor. O usuário não
   consegue se promover pelo navegador.
5. **Service role key fora do navegador.** Ela existe apenas dentro das Edge
   Functions, no servidor do Supabase.
6. **Histórico de tudo.** Cada alteração bem-sucedida é gravada com autor,
   data, valores antes e depois.

---

## Acessibilidade

- **0 violações** do axe-core (WCAG 2.2 AA + boas práticas) em **todas as 11
  páginas** auditadas — 468 a 470 verificações aprovadas.
- Painel próprio de preferências: tamanho do texto, espaçamento de linhas,
  letras e palavras, fonte de leitura ampliada, modo de leitura, alto
  contraste, destaque de links e redução de movimento. As escolhas ficam no
  navegador (`localStorage`) e são aplicadas antes do primeiro desenho.
- **UserWay** integrado e configurado — inativo até a instituição informar o
  código de conta (ver `docs/USERWAY.md`).
- **VLibras** integrado, com o avatar 3D oficial do Governo Federal.
- Botões flutuantes organizados para nunca se sobreporem.

Detalhes: `docs/ACESSIBILIDADE.md` · `docs/RELATORIO-DE-TESTES.md` ·
`docs/LOGIN-ADMINISTRATIVO.md` (login do painel: causa, correção e testes)

---

## Como colocar no ar (resumo)

1. Aplique as 11 migrations no Supabase (SQL Editor, na ordem).
2. Publique as Edge Functions do CMS, incluindo a atualização de `admin-ops` para mensagens do mural.
3. Crie o primeiro administrador com o segredo de bootstrap e **remova o
   segredo**.
4. Publique o repositório na Vercel (sem build).
5. (Opcional) Ative o UserWay com o código da conta institucional.

O passo a passo está em **`docs/INSTALACAO.md`**. Se preferir fazer tudo
**pelo painel do Supabase** (sem token e sem linha de comando), o guia de uma
página é **`docs/PUBLICAR-POR-PAINEL.md`**.

### Caminhos prontos para executar

| Passo | Caminho mais simples | Caminho automatizado |
|-------|----------------------|----------------------|
| 1. Migrations | SQL Editor → colar `supabase/APLICAR-MIGRATIONS.sql` → Run | `export SUPABASE_DB_PASSWORD=...` → `node scripts/aplicar-migrations.mjs` |
| 2. Edge Functions | Supabase → Edge Functions → *Deploy a new function* → colar o `index.ts` | `export SUPABASE_ACCESS_TOKEN=...` → `bash scripts/publicar-edge-functions.sh` |
| 3. 1º administrador | `curl` (ver `docs/INSTALACAO.md`) | `bash scripts/criar-primeiro-admin.sh` |
| 6. UserWay | editar `userway.clientId` no `site-config.js` | `node scripts/ativar-userway.mjs SEU_ACCOUNT_ID` |

As migrations são **idempotentes**: podem ser aplicadas mais de uma vez, e o
script de publicação pula o que já está aplicado.

---

## Estrutura

```
index.html  curso.html  404.html  declaracao-de-acessibilidade.html
styles.css  app.js  curso.js  dados.js  curso-conteudo.js  vercel.json
assets/
  css/acessibilidade.css
  css/mural-publico.css  ← seção pública de comunicados na página inicial
  js/mural-publico.js    ← consulta anônima com RLS e atualização Realtime
  js/site-config.js       ← configuração central (Supabase, UserWay, VLibras, WhatsApp)
  js/acessibilidade.js    ← painel de preferências do visitante
  js/userway.js           ← carregador do UserWay (inativo sem clientId)
  js/vlibras.js           ← avatar 3D em Libras
  js/whatsapp.js          ← botão flutuante de contato
  cursos/                 ← ilustrações dos cursos
admin/
  login.html  index.html  cursos.html  horarios.html  mural.html
  categorias.html  professores.html  historico.html  administradores.html
  css/admin.css
  js/{config,supabaseClient,authService,diagnostico,guard,api,ui,confirmarSenha}.js
  js/pages/*.js
supabase/
  migrations/*.sql
  APLICAR-MIGRATIONS.sql   ← as migrations versionadas em um arquivo só (SQL Editor)
  config.toml              ← configuração do CLI (verify_jwt: ligado na admin-ops, desligado na admin-usuarios)
  functions/admin-ops/index.ts
  functions/admin-usuarios/index.ts
scripts/
  aplicar-migrations.mjs    ← aplica as migrations (só a senha do banco)
  publicar-edge-functions.sh← publica as funções (PAT do Supabase)
  criar-primeiro-admin.sh   ← cria o 1º administrador (segredo de bootstrap)
  reparar-admin.mjs         ← diagnóstico/reparo da conta admin (API oficial)
  testar-painel.mjs         ← matriz de testes do login (Playwright)
  ativar-userway.mjs        ← grava o código da conta UserWay
docs/
  INSTALACAO.md  MANUAL-DE-USO.md  RELATORIO-DE-TESTES.md
  RELATORIO-MURAL-DIGITAL.md  PUBLICAR-POR-PAINEL.md
  ACESSIBILIDADE.md  USERWAY.md  VLIBRAS.md  PRIVACIDADE-LGPD.md
```

---

## Configuração de terceiros

Tudo fica em um único arquivo: **`assets/js/site-config.js`**.

| Chave | Para que serve | Estado |
|-------|----------------|--------|
| `supabase.url` / `supabase.publishableKey` | Leitura do catálogo | preenchida |
| `userway.clientId` | Código da conta institucional | **vazio** (widget inativo) |
| `vlibras.*` | Avatar em Libras | habilitada |
| `whatsapp.*` | Botão flutuante de contato | preenchida |
| `acessibilidade.painelNativo` | Liga/desliga o painel próprio | habilitada |

A chave do Supabase é a *publishable key* (pública por projeto). A *secret key*
nunca aparece em nenhum arquivo do site.
