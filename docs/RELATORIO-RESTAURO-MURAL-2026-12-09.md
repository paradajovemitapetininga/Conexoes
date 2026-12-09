# Relatório técnico — restauração do Mural Digital

**Data:** 9 de dezembro de 2026  
**Estado:** branch publicada e PR aberto para avaliação; sem merge e sem alteração da produção.

## Branches, backups e prévia

A branch de desenvolvimento é [`feature/restaurar-mural-prototipo-anexos`](https://github.com/paradajovemitapetininga/Conexoes/tree/feature/restaurar-mural-prototipo-anexos). A implementação principal está no commit `32d5f16755990dda64a0de9c6916ea1be9b913d8`. O PR [#24 — Restaura o protótipo do Mural Digital e adiciona anexos privados](https://github.com/paradajovemitapetininga/Conexoes/pull/24) está aberto contra `main`, sem merge.

A implantação de prévia Vercel está [Ready](https://conexoes-polo1-git-feature-restaurar-mural-pr-d679bb-conexoes-1.vercel.app). O acesso redireciona para autenticação SSO da equipe Vercel; abra o link após entrar na conta da equipe.

As branches de rollback permanecem nos SHAs esperados:

- [`backup/manus-pr22-original`](https://github.com/paradajovemitapetininga/Conexoes/tree/backup/manus-pr22-original): `c34d3d555776d262ec5a8b749169e94ff4c2cf8f`.
- [`backup/main-before-restaurar-mural-20261209`](https://github.com/paradajovemitapetininga/Conexoes/tree/backup/main-before-restaurar-mural-20261209): `08b84153903d0dacc9e2e1e9b1fac870233cf13c`.

Os SHAs locais e remotos foram conferidos antes e depois da publicação da branch. Nenhum backup foi alterado.

## Implementação

O mural foi restaurado dentro da página inicial, entre `#sobre` e `#cursos`, sem duplicar o cabeçalho geral ou carregar scripts do CMS na área pública. Foram preservados os cartões preenchidos com cores por classificação, as cinco categorias, o menu retrátil responsivo e o fluxo “Ver mais”. A lousa mostra até três destaques por página, respeita `ordem_exibicao`, tem bolinhas de navegação e rotação de seis segundos. A rotação pausa quando o foco está dentro da lousa. O comunicado aberto é grifado e o fluxo também funciona quando começa na lousa.

O cliente público continua consultando publicações publicadas e dentro do período de validade, sem carregar `conteudo` ou anexos na listagem. O detalhe é consultado sob demanda. A galeria integral é lazy-loaded, responsiva, navegável por teclado e permite ampliar a imagem, preservar o foco e fechar a ampliação.

O CMS mantém as operações de publicação existentes e permite selecionar ou arrastar várias imagens, editar textos alternativos, ver prévias compactas e integrais, remover anexos e preservar os existentes durante edições comuns.

### Arquivos alterados

- `index.html`
- `assets/css/mural-publico.css`
- `assets/js/mural-publico.js`
- `admin/mural.html`
- `admin/css/mural.css`
- `admin/js/pages/mural.js`
- `admin/js/api.js`
- `supabase/functions/admin-ops/index.ts`
- `supabase/APLICAR-MIGRATIONS.sql`
- `scripts/publicar-edge-functions.sh`
- `scripts/testar-mural.mjs`
- `scripts/testar-mural-publico-dom.mjs`

### Arquivos novos

- `supabase/migrations/20261209010000_mural_anexos.sql`
- `supabase/functions/admin-mural-anexos/index.ts`
- `supabase/functions/admin-mural-anexos/config.toml`
- `supabase/functions/mural-publico-detalhe/index.ts`
- `supabase/functions/mural-publico-detalhe/config.toml`

## Storage e segurança

A migration prepara a tabela `mural_anexos`, políticas RLS e o bucket privado `mural-anexos`. Os formatos aceitos são JPEG, PNG e WebP, até 5 MB por arquivo e 40 milhões de pixels. A função administrativa valida o tipo declarado contra a assinatura e a estrutura real do arquivo. Ela exige sessão e papel editorial. Upload e remoção confirmam a senha no servidor; o RPC consome um token de uso único e registra auditoria. A chave `SERVICE_ROLE` só é usada no servidor.

A função pública emite URLs assinadas por 300 segundos apenas depois de verificar que a publicação está publicada e dentro das datas de validade. Não retorna caminhos internos do Storage. A exclusão de objetos é best-effort: se o Storage recusar a remoção depois de o registro ser excluído, a operação registra o caminho nos logs para limpeza manual; um objeto privado órfão pode permanecer até essa limpeza.

## Testes e validações

Validações locais concluídas:

- Testes estáticos do mural: **17/17**.
- Testes DOM do mural: **22/22**, incluindo “Ver mais” iniciado na lousa, ampliação e preservação do foco.
- Testes do catálogo: **56/56**; teste DOM do catálogo concluído sem falhas.
- Regressão de login: **10/10**.
- Ações do painel contra o contrato da migration: **29/29**.
- Sintaxe JavaScript e Bash; TypeScript em modo strict com declarações locais mínimas para Deno; parser PostgreSQL para a migration nova (15 instruções) e o consolidado (160 instruções).
- `git diff --check` e teste local de que o script de implantação bloqueia quando não recebe confirmação explícita do ref de produção.

Não foram executados testes de integração que alteram ou dependem do Supabase real, testes de Realtime contra produção, uploads reais, nem E2E com Playwright. O projeto não tem ambiente Supabase de homologação disponível. O acesso visual à prévia requer login SSO da equipe; a comparação visual final cabe à avaliação do usuário.

## Limites da prévia e estado da produção

A migration está preparada, mas **não foi aplicada**. As Edge Functions novas e as alterações em `admin-ops` **não foram publicadas**. O único projeto Supabase disponível é o de produção, que permaneceu sem alterações.

A configuração CORS atual permite a origem de produção e endereços locais, mas não os domínios temporários da Vercel. Além da ausência das funções no Supabase, isso impede que o detalhe/galeria e as operações CMS de anexos funcionem integralmente na prévia. Para homologá-los será necessário um projeto Supabase de staging ou uma configuração CORS aprovada para a origem Preview. O script de publicação aponta para o projeto de produção e agora exige que o operador confirme explicitamente o ref antes de executar comandos remotos; ele não foi executado.

A produção Vercel não foi substituída. O PR continua sem merge e aguarda avaliação.
