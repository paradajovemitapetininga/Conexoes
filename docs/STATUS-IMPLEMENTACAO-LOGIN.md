# Status da implementação do login do painel

**Projeto:** Conexões Polo 1  
**Branch de trabalho:** `fix/login-perfis-hardening`  
**Commit de implementação:** `28e1a36`  
**PR:** #13, merge concluído em `main` no commit `430be1d`  
**Verificação em produção:** 3 de dezembro de 2026, aproximadamente 13:41 BRT (16:41 UTC).

## O que foi implementado

O login envia `password`, normaliza o e-mail e apresenta mensagens distintas para credenciais inválidas, e-mail não confirmado, falha de rede e demais erros. A guarda valida a sessão no servidor; perfil vazio ou desconhecido é negado. O papel autorizado vem exclusivamente de `app_metadata.papel`.

As chaves internas `administrador`, `editor` e `leitor` foram mantidas. Os rótulos visíveis são Administrador, Operador e Usuário. A aplicação valida permissões de páginas e destinos `redirect`; links de Acessos e Histórico e as áreas de indicadores/histórico respeitam o perfil. A tela de gestão exibe “Sem perfil” para valores ausentes ou desconhecidos.

As Edge Functions passaram a validar papéis permitidos, usar CORS restrito e limitar o token de bootstrap à ação de criar o primeiro administrador. `admin-ops` exige JWT no gateway; `admin-usuarios` mantém verificação de JWT desligada no gateway e valida chamadas no handler. O diagnóstico filtra dados sensíveis. As páginas do painel fixam versão do `supabase-js` com SRI. `vercel.json` aplica CSP e cabeçalhos apenas em `/admin/*`. O teste E2E não cria contas sem opt-in, não apaga contas preexistentes e evita duplicar criações.

Nenhum SQL, migration ou política RLS foi alterado.

## Publicação observada

O PR [#13](https://github.com/paradajovemitapetininga/Conexoes/pull/13) foi mesclado em `main`. O status Vercel do commit `430be1d` retornou “Deployment has completed”. A página de login de produção respondeu HTTP 200. Foram observados `Cache-Control: no-store`, CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer` [1].

No projeto Supabase `cuameefomltdijuygzoy`, `admin-ops` está ativa na versão 4 com `verify_jwt=true`; `admin-usuarios` está ativa na versão 2 com `verify_jwt=false`. A função `admin-ops` anterior era um endpoint genérico de demonstração; agora foi substituída pela implementação administrativa do repositório. `admin-user` não foi alterada.

## Testes executados

Os dez testes em `scripts/testar-regressoes-login.mjs` passaram. Também passaram verificações de sintaxe JavaScript e shell, parse de JSON e YAML, e `git diff --check`.

No navegador, na versão local da branch, a tela de login carregou, uma página protegida redirecionou para login sem sessão e credenciais fictícias foram recusadas. Em produção, uma página protegida também redirecionou para login sem sessão, e credenciais fictícias receberam a mensagem “E-mail ou senha inválidos.”

A matriz E2E autenticada não foi concluída: não houve login administrativo bem-sucedido, teste positivo de sessão/papel, teste de operações administrativas nem teste com perfil Operador. Nenhuma conta de teste foi criada e nenhuma conta existente teve senha ou papel alterado nesta execução.

## Recuperação de senha — implementação em validação

Na branch `fix/password-recovery-flow`, a tela ganhou pedido de recuperação com resposta genérica (sem indicar se o e-mail existe), processamento de retorno Supabase Auth por tokens no fragmento ou código PKCE, limpeza do callback da barra de endereço, nova senha com confirmação e mínimo de oito caracteres, e encerramento da sessão de recuperação após salvar ou cancelar. O redirect usado pelo formulário é fixo para `https://conexoes-polo1.vercel.app/admin/login.html`; tokens não são registrados no diagnóstico.

Os dez testes de regressão passaram, incluindo os novos payloads de Auth e invariantes do callback; os arquivos JavaScript passam `node --check`, o HTML foi parseado e `git diff --check` passou. No navegador de preview, o formulário de recuperação carregou, a validação de e-mail vazio foi exibida e um token sintético inválido foi recusado com mensagem genérica; o fragmento foi removido da URL. Não foi enviado e-mail de recuperação nem testado um link válido. Esta correção ainda não foi publicada e a Site URL/allowlist do Supabase ainda não foi alterada.

## Acessos solicitados

A conta pedida para Administrador já existia em produção e tinha `app_metadata.papel = administrador`; ela permanece intacta e sua senha não foi redefinida. O e-mail pedido para Operador não apareceu na lista Auth Users, que continha somente a conta administrativa observada. O acesso Operador ainda não foi criado: o login tentado no painel retornou credenciais inválidas. A criação exige uma sessão válida de administrador na aplicação; o formulário de criação do dashboard Auth não permite definir `app_metadata.papel`, portanto não foi usado para criar uma conta incompleta.

O caminho do dashboard para enviar recuperação é Supabase Dashboard → Authentication → Users → selecionar a conta → **Reset password** → **Send password recovery** [2]. Foi confirmado que a **Site URL** atual está em `http://localhost:3000` e que **Redirect URLs** está vazio, o que explica o link que abre `localhost`. O painel de produção ainda não tinha callback implementado; essa limitação está corrigida somente na branch em validação, não em produção.

Nenhuma configuração de Auth foi alterada. A correção seguirá para publicação; depois será atualizada a Site URL para `https://conexoes-polo1.vercel.app/admin/login.html` e será permitida somente essa URL exata como Redirect URL. A conta administrativa existente permanece inalterada; nenhuma senha foi redefinida.

## Limitações pendentes

A regra de manter ao menos um administrador ativo é verificada antes de cada alteração na Edge Function, mas a contagem e a alteração não formam uma transação única. Operações simultâneas ainda podem ultrapassar essa salvaguarda. Não foi feita mudança em SQL/RLS sem autorização específica.

A listagem de migrations do projeto veio vazia; consultas read-only confirmaram que `public.admin_executar`, `public.admin_auditar`, `public.papel_atual` e `public.slug_unico`, além das tabelas administrativas, existem. Nenhuma migration foi aplicada. Deno não está instalado neste ambiente, portanto não houve `deno check` das Edge Functions.

## Referências de verificação

[1]: https://conexoes-polo1.vercel.app/admin/login.html "Login de produção do painel Conexões Polo 1"
[2]: https://supabase.com/dashboard/project/cuameefomltdijuygzoy/auth/users "Usuários Auth do projeto Supabase Conexões Polo 1"
