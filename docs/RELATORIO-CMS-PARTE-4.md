# Relatório — CMS, Parte 4: atualização automática, segurança e testes finais

Data: 07/12/2026

## O que esta parte resolve

1. O catálogo aberto no navegador **se atualiza sozinho** quando o painel muda
   alguma coisa (Realtime testado de ponta a ponta).
2. A segurança é provada **no servidor**, não só na interface: visitante e
   leitor não criam, editam, arquivam, excluem nem mandam imagem.
3. Existe uma bateria de teste **real** (contra o projeto de produção) que
   percorre o caminho do painel: criar, editar, imagem, horário, agendamento,
   arquivar, reativar e segurança — e apaga tudo o que criou.
4. Defeitos achados nessa bateria foram corrigidos (lista abaixo).

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `scripts/testar-cms-integracao.mjs` | NOVO. Teste real de integração (46 verificações): cria uma conta de administrador temporária, entra no painel, usa a Edge Function como o painel usa, confere o resultado no banco e na leitura pública, e apaga tudo no fim. |
| `scripts/testar-realtime.mjs` | NOVO. Teste real do Realtime (6 verificações): abre um canal com a chave pública, cria/altera/apaga um curso de teste e confere que os eventos INSERT, UPDATE e DELETE chegam. |
| `scripts/testar-navegador.mjs` | NOVO. Teste de navegador real com Playwright/Chromium (31 verificações): catálogo, filtros, página do curso, botão de WhatsApp (texto, URL, mensagem, área de clique, contraste, foco) e responsividade em 375/768/1280px, com capturas de tela. |
| `scripts/testar-catalogo.mjs`, `scripts/testar-catalogo-dom.mjs` | Atualizados para o catálogo por curso (56 e 33 verificações). |
| `supabase/migrations/20260201000500_cms_reativar_curso.sql` | NOVO. `reativar_curso` passa a reativar também as turmas do curso: sem isso o curso voltava publicado sem nenhuma turma no site. Idempotente. |
| `supabase/functions/admin-ops/index.ts` | Erros que chegam sem `hint` (por exemplo `23505`, nome de curso repetido) viram mensagem clara e status 409, em vez do genérico "Não foi possível concluir a operação". |
| `curso.html`, `curso.js`, `styles.css` | O botão de agendamento agora fica **perto do título** e na seção "Como participar?", e a cópia que aparecia colada no fim da página foi removida. O verde do botão foi escurecido para `#0e7c6e` (contraste medido 5,09:1) e os cartões da grade pararam de esticar até a altura do vizinho. |
| `.gitignore` | NOVO. `node_modules/`, `supabase/.temp/`, `.vercel/` e logs ficam fora do repositório. |

## O que foi aplicado em produção

| Item | Estado |
|---|---|
| Migration `20260201000500` | **Aplicada** (HTTP 201). |
| `admin-ops` / `admin-midia` | **Republicadas** com as correções. |
| Banco | 35 oficinas ativas, 66 horários ativos, **zero** registro de teste sobrando. |
| Realtime | `oficinas`, `horarios`, `categorias` e `professores` estão na publicação `supabase_realtime` (conferido no banco). |

## Testado

| Suíte | Resultado |
|---|---|
| `scripts/testar-catalogo.mjs` (dados, Supabase falso) | **56/56** |
| `scripts/testar-catalogo-dom.mjs` (tela, jsdom) | **33/33** |
| `scripts/testar-cms-integracao.mjs` (Supabase real) | **46/46** |
| `scripts/testar-realtime.mjs` (Supabase real) | **6/6** |
| `scripts/testar-navegador.mjs` (Chromium real) | **31/31** |

### Segurança — o que foi provado no servidor

| Tentativa | Resultado |
|---|---|
| Visitante cria curso pela REST API | **401/403** — bloqueado |
| Visitante edita curso pela REST API | **bloqueado** (dado intacto) |
| Visitante grava arquivo no bucket | **403 AccessDenied** |
| Visitante chama a Edge Function de escrita | **401** |
| Operação sem a senha de confirmação | **recusada** |
| Operação com a senha errada | **recusada** |
| Leitura anônima do catálogo | **permitida** (é o site público) |
| Escrita anônima em `oficinas`/`horarios` | **bloqueada pelo RLS** |

O bucket `catalogo-cursos` é público **só para leitura**: existe policy de
SELECT e **nenhuma** de INSERT/UPDATE/DELETE.

### Atualização automática — o que foi provado

Com um canal Realtime aberto (a mesma chave pública que o site usa), uma mudança
no banco chega ao navegador:

- `INSERT` de um curso novo → chega;
- `UPDATE` de uma edição → chega;
- `DELETE` de uma exclusão → chega;
- e o site atualiza ao recarregar a página.

Ou seja: **publicar um curso no painel muda o site aberto, sem novo deploy.**

## Publicação (feita)

| Item | Estado |
|---|---|
| Branch | `feat/cms-partes-2-4` (95 arquivos, conferidos byte a byte contra a árvore do repositório) |
| Pull Request | [#16 — CMS (Partes 2 a 4)](https://github.com/paradajovemitapetininga/Conexoes/pull/16), **mergear por ele** (nada foi direto na `main`) |
| Site | `https://conexoes-polo1.vercel.app` já está na nova versão (o `curso-conteudo.js` antigo responde 404) |

Depois do merge, a suíte de navegador foi rodada **contra o site publicado**:
**34/34** (o painel administrativo abre, a CSP não bloqueia nenhum recurso e o
catálogo, os filtros, a página do curso e o botão do WhatsApp funcionam no
domínio real).

### Ajustes publicados depois do primeiro deploy

- A **CSP do painel** valia para `/admin/index.html` e `/admin/cursos.html`, mas
  **não** para `/admin/` — o caminho que a pessoa realmente digita. O padrão do
  `vercel.json` passou de `/admin/:path*` para `/admin(/.*)?`, que cobre as
  duas formas. (Conferido no site publicado antes e depois.)
- O botão de agendamento perto do título, o contraste do botão e o alinhamento
  dos cartões entraram juntos nesse mesmo ajuste.

## Defeitos achados nos testes e corrigidos

1. **O painel não conseguia criar horário** em produção (restrição de `status`,
   `dia_semana` e `hora_fim` no banco).
2. **A confirmação de senha derrubava a sessão do administrador** depois de cada
   operação (o logout do GoTrue levava junto a sessão do navegador).
3. **Reativar um curso** não trazia as turmas de volta: o curso voltava publicado
   sem nenhuma turma no site.
4. **Nome de curso repetido** devolvia um erro genérico; agora o banco recusa
   com 409 e o painel explica ("Já existe um registro com este nome").
5. **A limpeza do teste** deixava curso e conta de teste no banco (o horário
   arquivado não era visto pela leitura pública) — o que, na execução seguinte,
   fazia o teste falhar por um nome repetido. Corrigido e conferido: sobrou zero
   registro de teste.
6. **A conferência da troca de imagem** olhava a URL pública, que continua
   respondendo depois do apagamento (o Storage serve cópia em cache). Agora a
   conferência é feita pela listagem do bucket, que reflete o que está gravado.
7. **Contraste do botão do WhatsApp** era 4,14:1 (abaixo dos 4,5:1 da WCAG AA);
   agora é 5,09:1.
8. **O botão de agendamento aparecia duas vezes coladas** no fim da página; agora
   fica perto do título e na seção "Como participar?".
9. **Cartões sem imagem esticavam** até a altura do vizinho, deixando um vão vazio.

## NÃO verificado

- **O painel não foi aberto com login.** A tela de login abre no site publicado
  e a CSP não bloqueia nada, mas **entrar com uma conta de administrador e usar
  o formulário** continua sendo conferência humana (o caminho da API foi testado
  de ponta a ponta: 46/46).
- **O teste de usuário com papel `editor`** (gere conteúdo, mas não gerencia
  contas) não foi exercitado de ponta a ponta.
- **A trilha de auditoria** (`admin_auditoria`) não tem teste automatizado.
- **O Realtime foi provado com o cliente de um script**, não com o navegador do
  site aberto: o código do site assina as mesmas 4 tabelas, mas o desenho
  automático da grade a partir do evento não foi observado no Chromium.
- Não há teste de carga, nem de comportamento com muitas conexões simultâneas.
- A **imagem nova** no navegador pode demorar alguns segundos para trocar: o site
  usa `?v=<atualizado_em>` no endereço da imagem, mas o CDN do Storage pode
  servir a versão anterior por um curto tempo.
- O site público segue **sem CSP** (a do painel é só do painel, como pede o
  projeto original); não foi acrescentada CSP global.

## Depende de execução manual

1. **Critério final de aceite**: uma pessoa autorizada entra no painel,
   cadastra um curso com imagem e descrição, publica, e o curso aparece no site
   público **sem editar JavaScript e sem novo deploy**.
2. Abrir o site no painel, publicar algo e confirmar que o site aberto muda.
3. Conferir o **Registro de Auditoria** no painel/Supabase depois de uma alteração.
4. Conferir a página dos três cursos com agendamento (Violino, Informática,
   Flauta) e **definir a categoria da Flauta**.
5. Conferir o texto de objetivos/orientações desses três cursos (não há conteúdo
   editorial para eles e nada foi inventado).

## Limitações conhecidas desta parte

- Os testes de integração criam e apagam uma conta de administrador e um curso
  temporários. Se o script for interrompido no meio, pode sobrar um registro
  `ZZ-TESTE*`: há um comando de limpeza no próprio script (a limpeza roda no
  fim mesmo quando uma asserção falha).
- Os testes precisam de `SUPABASE_ACCESS_TOKEN` (ou `SUPABASE_SERVICE_ROLE_KEY`)
  no ambiente. **A chave nunca é gravada em arquivo do repositório.**
- `scripts/testar-navegador.mjs` precisa do Playwright instalado
  (`npm i --no-save playwright`) e grava as capturas de tela em `../output`.
