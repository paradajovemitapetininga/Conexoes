# Publicação manual pelo painel — Conexões Polo 1

Este guia cobre a publicação das Edge Functions e a configuração de segurança. As migrations já aplicadas não precisam ser repetidas para publicar o login.

## Publicar as Edge Functions

Em **Supabase → Edge Functions → Secrets**, configure `ALLOWED_ORIGIN=https://conexoes-polo1.vercel.app`. Publique `admin-ops` com `supabase/functions/admin-ops/index.ts` e **Verify JWT ligado**. Depois publique `admin-usuarios` com `supabase/functions/admin-usuarios/index.ts` e **Verify JWT desligado**. Essa segunda função valida a própria chamada: bootstrap exige `x-admin-setup-token` enquanto não houver administrador ativo e só aceita a ação de criar o primeiro administrador; as demais ações exigem JWT atual e papel `administrador`. Remova `ADMIN_SETUP_TOKEN` dos Secrets assim que o bootstrap terminar.

Ambas as funções permitem somente a origem configurada e, para testes locais, `http://localhost:8000` e `http://127.0.0.1:8000`; não usam wildcard. CORS é uma defesa adicional e não substitui validação de JWT, papel nem RLS.

## Criar o primeiro administrador

Use a Edge Function, nunca SQL direto em `auth.users` ou `auth.identities`. Configure um segredo forte `ADMIN_SETUP_TOKEN` nos Secrets da função, então execute `scripts/criar-primeiro-admin.sh` em ambiente confiável com `ADMIN_SETUP_TOKEN`, `SUPABASE_PUBLISHABLE_KEY` (ou `SUPABASE_ANON_KEY`), `NOME_ADMIN`, `EMAIL_ADMIN` e `SENHA_ADMIN` nas variáveis de ambiente. O script serializa o JSON e envia a chave publishable como `apikey`. Não use `SUPABASE_ACCESS_TOKEN` nesse cabeçalho: ele é um PAT da Management API, não uma chave de cliente do projeto.

Depois da criação, remova o segredo de bootstrap. O workflow tenta removê-lo mesmo em caso de falha e falha explicitamente se não conseguir. Os demais acessos devem ser criados pela página **Acessos** do painel, que exige uma sessão de administrador e confirmação de senha.

## Perfis

| Chave interna | Rótulo de tela | Permissões |
|---|---|---|
| `administrador` | Administrador | Catálogo, exclusões, indicadores, histórico e gestão de acessos |
| `editor` | Operador | Criar/editar/arquivar/reativar catálogo, indicadores e histórico; sem exclusões ou gestão de acessos |
| `leitor` | Usuário | Consulta das listas, sem ações, indicadores ou histórico |

As chaves internas são usadas pelo JWT, RLS e Edge Functions; não as renomeie sem migração coordenada. O banco lê o papel do JWT, então mudanças de papel passam a valer quando o token renovar (até aproximadamente uma hora); as Edge Functions consultam o valor atual com `auth.getUser`.

## Cabeçalhos do painel

O `vercel.json` aplica `Cache-Control: no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` e CSP apenas em `/admin/*`. A política permite recursos same-origin, Supabase por HTTPS/WSS, jsDelivr para a biblioteca fixa com SRI e Google Fonts. Ela não se aplica ao site público.

## Verificação read-only

- `GET /auth/v1/settings` deve responder 200.
- `POST /functions/v1/admin-ops` sem `Authorization` deve responder 401 no gateway.
- `POST /functions/v1/admin-usuarios` sem JWT ou segredo deve responder 401 no handler da função.
- Testes E2E que criam usuários devem ser executados apenas com autorização explícita, em projeto de teste isolado, e confirmar a remoção de todas as contas criadas.
