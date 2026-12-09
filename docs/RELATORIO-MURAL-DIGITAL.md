# Relatório — Mural público e gerenciador CMS

O Mural Digital foi separado em uma seção pública na página inicial e um gerenciador no CMS. A migration e a Edge Function foram publicadas no Supabase. O código foi integrado em `main`, e a Vercel confirmou o deploy de produção.

## Problema e solução

Antes, o mural existia apenas como tela administrativa e usava publicações de exemplo. Agora, a seção `#mural-digital` está diretamente em `index.html`, depois de `#sobre` e antes de `#cursos`. A página inicial carrega recursos próprios para o mural e não importa scripts administrativos.

O visitante consulta registros reais de `mural_publicacoes`, filtra por categoria, vê destaques e abre o conteúdo completo em um diálogo acessível. A consulta considera somente publicações válidas. O conteúdo é inserido como texto, sem interpretar HTML. O Realtime recarrega os dados quando a tabela muda. Sem registros, aparece “Ainda não há comunicados publicados no momento.” Nenhuma publicação fictícia é usada como fallback.

Em `/admin/mural.html`, o CMS agora permite buscar e filtrar publicações, criar e editar comunicados, salvar rascunhos, publicar, despublicar, arquivar e excluir. O formulário inclui categoria, classificação visual, datas, destaque e ordem de exibição, além de pré-visualização. As operações reutilizam o mecanismo de confirmação de senha existente.

## Arquivos alterados

Foram criados:

- `assets/css/mural-publico.css` e `assets/js/mural-publico.js`, para a seção pública responsiva, filtros, destaques, diálogo e Realtime.
- `supabase/migrations/20261209000000_mural_publicacoes.sql`, com a tabela e as operações do mural.
- `scripts/testar-mural-publico-dom.mjs`, com testes de DOM usando um cliente Supabase simulado.

Foram atualizados `index.html` e `dados.js`; `admin/mural.html`, `admin/css/mural.css` e `admin/js/pages/mural.js`; `admin/js/api.js` e `admin/js/authService.js`; além dos menus de `admin/administradores.html`, `admin/categorias.html`, `admin/cursos.html`, `admin/historico.html`, `admin/horarios.html`, `admin/index.html` e `admin/professores.html`. Os menus ocultam o acesso ao mural para leitores, e a autorização da página exige nível de editor.

Também foram atualizados `admin/README.md`, `supabase/functions/admin-ops/index.ts`, `supabase/APLICAR-MIGRATIONS.sql`, `README.md`, `docs/INSTALACAO.md`, este relatório e os testes `scripts/testar-mural.mjs`, `scripts/testar-acoes-painel.mjs` e `scripts/testar-regressoes-login.mjs`.

## Banco de dados e segurança

A migration cria `public.mural_publicacoes` com conteúdo, categoria, classificação visual, status, datas, destaque, ordem e IDs dos usuários responsáveis. Restrições validam os campos e o período. Índices apoiam consultas por status, datas e destaques.

A RLS permite leitura anônima apenas de publicações com status publicado e dentro da validade. Usuários com papel de editor ou administrador também podem consultar rascunhos e itens arquivados. Leitores autenticados não recebem esse acesso. Não há política de escrita direta para `anon` ou `authenticated`.

As seis ações do mural passam por `admin-ops` e pelo RPC `admin_executar`. A migration preserva o executor anterior como `admin_executar_legado` e encaminha as ações do mural para uma rotina `SECURITY DEFINER`. Essa rotina confere papel e token de confirmação de uso único, valida os dados e registra cada alteração em `admin_auditoria`, com valores anteriores e posteriores. O gatilho atualiza os metadados de alteração. A tabela foi adicionada à publicação Realtime.

A Edge Function recebeu mensagens para os novos erros de validação. A confirmação da senha continua no servidor, no fluxo existente. A chave de serviço não é enviada ao navegador. O arquivo consolidado agora reúne as 11 migrations versionadas.

## Testes executados

- `scripts/testar-mural.mjs`: 12/12 verificações estáticas.
- `scripts/testar-mural-publico-dom.mjs`: 17/17 verificações de interação com dados simulados, incluindo filtros, validade, diálogo, estado vazio e Realtime.
- `scripts/testar-acoes-painel.mjs`: 29/29 ações reconhecidas.
- `scripts/testar-catalogo.mjs`: 56/56 verificações.
- `scripts/testar-catalogo-dom.mjs`: 33 verificações aprovadas.
- `scripts/testar-regressoes-login.mjs`: 10/10 testes.
- `node --check` passou nos JavaScripts/ESM alterados. A análise sintática de `admin-ops/index.ts` passou.
- O parser PostgreSQL aceitou a migration do mural (23 instruções) e o SQL consolidado (145 instruções). `git diff --check` também passou.

## Publicação verificada

A migration `20261209000000_mural_publicacoes` foi aplicada ao projeto Supabase `cuameefomltdijuygzoy`. A tabela existe com RLS habilitada. A verificação SQL confirmou que `anon` e `authenticated` têm apenas `SELECT`, que as rotinas administrativas estão instaladas como `SECURITY DEFINER` e que a tabela consta em `supabase_realtime`. Nenhum comunicado foi criado para teste.

A Edge Function `admin-ops` está ativa na versão 7, com `verify_jwt=true`. Ela mantém a confirmação de senha no servidor e encaminha as alterações ao RPC `admin_executar`.

O PR [#22](https://github.com/paradajovemitapetininga/Conexoes/pull/22) foi integrado por squash em `main` em 9 de dezembro de 2026, no commit `c34d3d555776d262ec5a8b749169e94ff4c2cf8f`. O status de deploy da Vercel para esse commit foi `success`. Em produção, `/` e `/admin/mural.html` responderam HTTP 200. A página inicial foi carregada no navegador, que mostrou os filtros do mural e a mensagem “Ainda não há comunicados publicados no momento.”

## Testes ainda não executados em produção

As verificações SQL confirmaram a estrutura e as permissões configuradas, mas não executaram mutações reais. CRUD, confirmação de senha, gravação de auditoria e atualização Realtime por alteração de dados não foram testados no projeto publicado. Também não foi feito um teste completo com contas distintas de editor, administrador, leitor e visitante anônimo. A rota do CMS foi inspecionada numa sessão de navegador já autenticada; esse acesso não foi contado como teste anônimo.
