# Relatório — Mural público e gerenciador CMS

O Mural Digital foi separado em uma seção pública na página inicial e um gerenciador no CMS. A implementação está no checkout local `/home/ubuntu/conexoes`; não foi publicada no Supabase, GitHub ou Vercel.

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

Essas verificações são locais. Não foram executados CRUD, confirmação de senha, auditoria, permissões ou Realtime contra o Supabase real. Também não foi feito um teste de navegador conectado à Vercel.

## Pendências de implantação

1. Aplicar a migration do mural ao Supabase existente. Para uma instalação nova, usar o arquivo consolidado conforme `docs/INSTALACAO.md`.
2. Publicar a versão atualizada da Edge Function `admin-ops`.
3. Publicar o checkout no repositório e na Vercel para disponibilizar a seção pública e o gerenciador.
4. Após a publicação, testar com contas de editor, administrador e leitor, além de uma sessão anônima. Conferir RLS, confirmação de senha, histórico de auditoria e atualização Realtime.

Nenhuma dessas ações remotas foi realizada nesta tarefa.
