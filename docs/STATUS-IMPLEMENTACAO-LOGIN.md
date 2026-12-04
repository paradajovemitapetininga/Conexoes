# Status da implementação do login do painel

**Projeto:** Conexões Polo 1
**Repositório:** `paradajovemitapetininga/Conexoes`
**Deploy de recuperação:** PR [#14](https://github.com/paradajovemitapetininga/Conexoes/pull/14), commit de merge `16e53fa` em `main`
**Verificação final:** 4 de dezembro de 2026, aproximadamente 11:12 BRT (14:12 UTC).

## Implementação publicada

O login normaliza o e-mail, envia o campo `password` ao Supabase Auth e apresenta mensagens para credenciais inválidas, e-mail não confirmado e falhas de rede. A autorização depende exclusivamente de `app_metadata.papel`; perfil vazio ou desconhecido é negado. As chaves internas `administrador`, `editor` e `leitor` correspondem aos rótulos Administrador, Operador e Usuário. A aplicação valida os destinos de redirecionamento e as permissões por página.

A implementação anterior também reforçou as Edge Functions, validou papéis permitidos, limitou CORS, filtrou diagnóstico e adicionou cabeçalhos de segurança nas páginas `/admin/*`. Nenhum SQL, migration ou política RLS foi alterado.

A recuperação publicada oferece um formulário que responde de forma genérica (sem revelar se o e-mail tem conta), direciona o e-mail de recuperação para a rota HTTPS de produção, processa o callback Supabase Auth por tokens no fragmento ou código PKCE, limpa os parâmetros/tokens da barra de endereço e permite salvar senha nova com confirmação e mínimo de oito caracteres. Após salvar ou cancelar, a sessão local de recuperação é encerrada. Tokens não são incluídos nos diagnósticos.

## Deploy e configuração de Auth

O PR #14 foi mesclado e o status Vercel para `16e53fa` reportou “Deployment has completed”. `https://conexoes-polo1.vercel.app/admin/login.html` respondeu HTTP 200 e entregou os formulários `form-recuperacao` e `form-nova-senha`. Foram observados CSP, `Cache-Control: no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` e HSTS.

No Supabase Auth do projeto `cuameefomltdijuygzoy`, foi salva e verificada a **Site URL** `https://conexoes-polo1.vercel.app/admin/login.html`. A lista de **Redirect URLs** contém exatamente essa mesma URL e nenhuma wildcard. A configuração anterior era `http://localhost:3000` e não tinha redirects permitidos, causa do redirecionamento local.

Links de recuperação enviados antes dessa mudança ainda podem conter o destino localhost; eles não são corrigidos retroativamente. Para recuperar a conta, o usuário deve solicitar um novo link pelo botão **Esqueci minha senha** na tela publicada, informando o e-mail, e abrir o novo link.

## Testes e limites

Os dez testes de `scripts/testar-regressoes-login.mjs` passaram. Também passaram `node --check` nos JavaScripts modificados, parse do HTML e `git diff --check`. No navegador de produção, a tela de recuperação abriu pelo botão correspondente. Um callback com tokens sintéticos inválidos foi recusado com mensagem genérica e os tokens foram removidos da URL. Na validação local, o e-mail vazio foi barrado antes de qualquer envio.

**Não** foi enviado e-mail de recuperação nesta execução e **não** foi exercitado um token válido até a gravação real de nova senha. O login administrativo anterior continuou sem autenticação bem-sucedida; portanto, a matriz E2E com sessão válida e o fluxo administrativo de papéis ainda não foram comprovados.

## Acessos solicitados

A conta solicitada para Administrador já existia e tinha `app_metadata.papel = administrador`; sua senha e seu papel foram preservados. A conta solicitada para Operador não apareceu na lista Auth Users e não foi criada. Ainda não foi gerada senha aleatória nem alterada qualquer senha. Criar o Operador exige uma sessão administrativa válida no painel, pois o formulário de criação do Dashboard Auth não define `app_metadata.papel` e não deve ser usado para criar usuário incompleto.

**Próximo passo para recuperar o acesso administrativo:** abrir [o login de produção](https://conexoes-polo1.vercel.app/admin/login.html), selecionar **Esqueci minha senha**, informar o e-mail do administrador e usar o novo link recebido. A nova senha deve ser definida na tela aberta pelo link; depois, entrar com ela no painel. O link antigo, enviado quando a Site URL ainda apontava a localhost, deve ser descartado.

Depois de uma sessão válida, o Operador poderá ser criado pelo painel com papel `editor`; uma senha aleatória poderá ser gerada nessa etapa. A pessoa poderá mudá-la posteriormente pelo mesmo fluxo **Esqueci minha senha**. O método alternativo pelo dashboard é Authentication → Users → selecionar a conta → **Reset password** → **Send password recovery**.

## Limitações técnicas restantes

A salvaguarda de “ao menos um administrador ativo” continua sendo check-then-write na Edge Function e não é atômica contra operações simultâneas. Não foi alterada a camada SQL/RLS sem autorização. Deno não está instalado neste ambiente, por isso não houve `deno check` das Edge Functions; elas não foram alteradas nesta correção.

## Referências

- [Login de produção](https://conexoes-polo1.vercel.app/admin/login.html)
- [Configuração de URLs do Supabase Auth](https://supabase.com/dashboard/project/cuameefomltdijuygzoy/auth/url-configuration)
- [Usuários Auth do projeto](https://supabase.com/dashboard/project/cuameefomltdijuygzoy/auth/users)
