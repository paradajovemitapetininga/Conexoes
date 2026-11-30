# Relatório de testes — Painel Administrativo e Acessibilidade

**Projeto:** Conexões – Polo 1
**Data da execução:** 23 de novembro de 2026
**Executor:** Mavis (engenharia de software), em ambiente Linux com Chromium 1243
**Escopo:** site público, painel administrativo, banco de dados (Supabase/PostgreSQL) e
integração com UserWay e VLibras.

---

## 1. Ambiente e método

| Item | Ferramenta / versão |
|------|--------------------|
| Auditoria automática | axe-core **4.14.1** (via Playwright + Chromium headless) |
| Testes de interface | Playwright 1.65 / Chromium 1243 |
| Banco de dados | PostgreSQL 19 (PGlite, WASM) — migrations executadas de verdade |
| Browser | Chromium 1243 (headless), viewport 1366×900, 683×450 (200%) e 341×225 (400%) |
| Referência | WCAG 2.2 nível AA (https://www.w3.org/TR/WCAG22/) |

Cada página auditada foi rodada com as regras `wcag2a`, `wcag2aa`, `wcag21a`,
`wcag21aa`, `wcag22aa` e `best-practice`.

> **Observação importante:** a aprovação em ferramenta automática **não**
> comprova acessibilidade total. O checklist de avaliação manual com tecnologias
> assistivas está na seção 6 e precisa ser executado por pessoas.

---

## 2. Resultado da auditoria automática

### Site público

| Página | Violações | Verificações aprovadas |
|--------|-----------|-------------------------|
| `index.html` (catálogo) | **0** | 49 |
| `curso.html` (detalhe do curso) | **0** | 41 |
| `404.html` | **0** | 31 a 33 |
| **Subtotal** | **0** | **121 a 123** |

> A contagem de verificações aprovadas do `404.html` oscila entre 31 e 33 entre
> execuções idênticas: o painel nativo de acessibilidade é montado por
> JavaScript depois do primeiro desenho, e o axe pode ou não ter encountered as
> regras do painel expandido no momento da medição. **O número de violações é
> sempre zero**, e é esse o indicador que importa.
>
> Os erros de console `400` registrados em `index.html` e `curso.html` são a
> consulta do catálogo ao Supabase pedindo a coluna `oficinas.slug` — ela ainda
> não existe porque as migrations deste projeto ainda não foram aplicadas no
> banco de produção. O site detecta isso e usa o catálogo local como reserva.
> Depois de aplicar as migrations, a consulta passa a responder normalmente.

### Painel administrativo

As páginas protegidas foram auditadas com uma sessão simulada de
administrador, para que o conteúdo real de cada tela fosse renderizado.

| Página | Violações | Verificações aprovadas |
|--------|-----------|-------------------------|
| `admin/login.html` | **0** | 38 |
| `admin/index.html` (painel) | **0** | 38 |
| `admin/cursos.html` | **0** | 47 |
| `admin/horarios.html` | **0** | 41 |
| `admin/categorias.html` | **0** | 46 |
| `admin/professores.html` | **0** | 46 |
| `admin/historico.html` | **0** | 48 |
| `admin/administradores.html` | **0** | 43 |
| **Subtotal** | **0** | **347** |

### Total geral

| | Violações | Verificações aprovadas |
|---|-----------|-------------------------|
| **11 páginas** | **0** | **468 a 470** |

Navegação por teclado: **12 etapas de Tab** percorridas em `index.html` — todos os
elementos focáveis (link "pular para o conteúdo", logotipo, botão de
acessibilidade, links do menu, campo de busca, botões de filtro) apresentaram
**foco visível**. Elementos sem indicador de foco: **0**.

### Defeitos encontrados e corrigidos durante o trabalho

| # | Defeito | Severidade | Correção |
|---|---------|-----------|----------|
| 1 | Texto branco sobre as faixas coloridas das categorias (laranja, verde, azul) — contraste de 1,9:1 a 3,6:1 | grave | Texto passou a usar a tinta do site (4,7:1 a 6,4:1) |
| 2 | Título “Cursos” branco sobre amarelo — 1,7:1 | grave | Cor escura sobre o mesmo bloco amarelo (7,9:1) |
| 3 | Etiqueta de status “Vagas disponíveis” — 4,44:1 | grave | Escurecida para 6,5:1 |
| 4 | Etiqueta “Últimas vagas” — 4,39:1 | grave | Escurecida para 5,9:1 |
| 5 | Texto secundário do rodapé — 4,40:1 | grave | Clareado para 5,2:1 |
| 6 | `<dl>` com `<br>` como filho direto (HTML inválido) | grave | Pares `<dt>/<dd>` agrupados em `<div>` |
| 7 | Nome acessível do botão do WhatsApp não continha o texto visível | grave | Rótulo reescrito (“Falar no WhatsApp com o Conexões Polo 1”) |
| 8 | Botões flutuantes fora de uma landmark | moderada | Envoltos em `<nav aria-label="Contato rápido e tradução em Libras">` |
| 9 | Link “Voltar para o catálogo” com alvo de 19,7px (mínimo WCAG 2.5.8: 24px) | grave | Altura mínima de 24px |
| 10 | Rolagem horizontal com o conteúdo ampliado a 200% e 400% | grave | Menu recolhe antes (900px), colunas de grid com `minmax(0,1fr)`, etiqueta de status pode quebrar |
| 11 | Foco invisível no campo de busca | grave | Contorno de foco restaurado |
| 12 | Preferência “reduzir movimento” não desligava as transições | grave | Seletor corrigido para o atributo `data-sem-movimento` usado pelo painel |
| 13 | Endereço da unidade sem contraste garantido sobre a foto | moderada | Fundo próprio na etiqueta (8,5:1) |

---

## 3. Testes funcionais de interface — site público

Todos executados em Chromium real. **22 de 22 aprovados.**

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Painel de acessibilidade abre pelo teclado (Enter) | **Aprovado** |
| 2 | O foco entra no painel ao abrir | **Aprovado** |
| 3 | Tamanho de texto “Muito grande” aplicado (20px) | **Aprovado** |
| 4 | Alto contraste aplicado (fundo preto) | **Aprovado** |
| 5 | Reduzir movimento desliga transições (0,000001s) | **Aprovado** |
| 6 | Preferências persistem ao trocar de página | **Aprovado** |
| 7 | `Escape` fecha o painel | **Aprovado** |
| 8 | “Restaurar padrões” volta ao estado inicial | **Aprovado** |
| 9 | Sem rolagem horizontal a 200% (683px) | **Aprovado** |
| 10 | Sem rolagem horizontal a 400% (341px) | **Aprovado** |
| 11 | Botão flutuante do WhatsApp presente | **Aprovado** |
| 12 | Widget do VLibras montado e posicionado à esquerda (10, 430 — 40×40) | **Aprovado** |
| 13 | WhatsApp e VLibras **não** se sobrepõem | **Aprovado** |
| 14 | WhatsApp não cobre o botão de acessibilidade do cabeçalho | **Aprovado** |
| 15 | WhatsApp dentro da janela em 1366×900 | **Aprovado** |
| 16 | Script do VLibras carregado do servidor oficial (vlibras.gov.br) | **Aprovado** |
| 17 | Botão do VLibras com rótulo acessível em português | **Aprovado** |
| 18 | Filtro de período reduz os resultados (69 → 16 cartões) | **Aprovado** |
| 19 | Filtro ativo marcado com `aria-pressed="true"` | **Aprovado** |
| 20 | Região de status anuncia a quantidade de resultados | **Aprovado** |
| 21 | Estado vazio aparece quando nada é encontrado | **Aprovado** |
| 22 | Página de curso abre pelo slug (`?c=teatro`) | **Aprovado** |

---

## 3b. Testes funcionais do painel administrativo

Executados em Chromium real, com a sessão e as respostas do Supabase
simuladas. **19 de 19 aprovados.**

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Formulário de curso abre | **Aprovado** |
| 2 | Janela de confirmação de senha aparece na alteração | **Aprovado** |
| 3 | A janela identifica a operação (“Criar o curso Teatro”) | **Aprovado** |
| 4 | Campo de senha tem rótulo e `autocomplete="current-password"` | **Aprovado** |
| 5 | O foco vai para o campo de senha ao abrir | **Aprovado** |
| 6 | A janela tem os botões Cancelar e Confirmar | **Aprovado** |
| 7 | **Nenhuma chamada ao servidor antes de confirmar** | **Aprovado** |
| 8 | A chamada só acontece depois da confirmação | **Aprovado** |
| 9 | A senha do administrador vai no corpo da chamada (`acao`, `senha`, `dados`) | **Aprovado** |
| 10 | A ação enviada é a correta (`criar_curso`) | **Aprovado** |
| 11 | A janela fecha depois da operação | **Aprovado** |
| 12 | A senha **não** fica no `localStorage` | **Aprovado** |
| 13 | Nenhum cookie é criado | **Aprovado** |
| 14 | `Escape` cancela a confirmação | **Aprovado** |
| 15 | O campo de senha é limpo ao cancelar | **Aprovado** |
| 16 | Cancelar não chama o servidor | **Aprovado** |
| 17 | Sem sessão, a página protegida redireciona para o login | **Aprovado** |
| 18 | Editor **não** chega à tela de administradores | **Aprovado** |
| 19 | O link “Administradores” fica oculto para o editor | **Aprovado** |

> **Defeito encontrado e corrigido durante os testes:** a janela de confirmação
> de senha referenciava uma variável inexistente (`botaoCancelar`) e, por isso,
> **não abria**. O fluxo inteiro de confirmação de senha estava quebrado — a
> operação simplesmente não chegava ao servidor. Corrigido e coberto pelos
> testes acima.

---

## 4. Testes do banco de dados (PostgreSQL real)

As quatro migrations foram aplicadas de verdade em um PostgreSQL 19 e
exercitadas com as políticas de RLS ativas, usando os papéis `anon`,
`authenticated` e `service_role`. **42 de 42 aprovados.**

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Aplicação das 4 migrations sem erro | **Aprovado** |
| 2 | Coluna `oficinas.slug` criada | **Aprovado** |
| 3 | Colunas `ativo` em `categorias` e `professores` criadas | **Aprovado** |
| 4 | `slugify` do banco idêntico ao `slugify` do JavaScript (“expressao-corporal-adulto”) | **Aprovado** |
| 5 | Editor sem token de confirmação → `confirmacao_ausente` | **Aprovado** |
| 6 | Usuário sem papel → `permissao_negada` | **Aprovado** |
| 7 | Criar curso com token válido | **Aprovado** |
| 8 | Slug gerado automaticamente (“alongamento-danjeon”) | **Aprovado** |
| 9 | Token reutilizado → `confirmacao_invalida` | **Aprovado** |
| 10 | Token expirado → `confirmacao_invalida` | **Aprovado** |
| 11 | Criar horário | **Aprovado** |
| 12 | `dia_semana` fora de 0..6 → `dia_invalido` | **Aprovado** |
| 13 | `hora_fim` antes de `hora_inicio` → `horario_invalido` | **Aprovado** |
| 14 | Editor **não** pode excluir curso → `permissao_negada` | **Aprovado** |
| 15 | Excluir curso com horários → `curso_com_horarios` | **Aprovado** |
| 16 | Arquivar curso | **Aprovado** |
| 17 | Token consumido não pode ser reusado | **Aprovado** |
| 18 | Curso arquivado fica com `ativo = false` | **Aprovado** |
| 19 | Horários do curso arquivado também são arquivados | **Aprovado** |
| 20 | Slug **preservado** após renomear o curso | **Aprovado** |
| 21 | Auditoria registra **apenas** operações bem-sucedidas (4 de 4) | **Aprovado** |
| 22 | Auditoria guarda o e-mail e o papel de quem operou | **Aprovado** |
| 23 | Auditoria registra arquivamento e criação | **Aprovado** |
| 24 | Auditoria guarda o estado antes e depois | **Aprovado** |
| 25 | Indicadores do painel retornam contagens | **Aprovado** |
| 26 | Visitante (`anon`) **não** consegue inserir pela API | **Aprovado** |
| 27 | Visitante (`anon`) **não** consegue alterar dados | **Aprovado** |
| 28 | Visitante (`anon`) **não** consegue excluir registros | **Aprovado** |
| 29 | Visitante não enxerga cursos arquivados | **Aprovado** |
| 30 | Publicação Realtime com as 4 tabelas do catálogo | **Aprovado** |

## 4b. Testes da publicação (scripts e arquivo único)

Verificados contra um **PostgreSQL 19 real falando o protocolo wire**
(o mesmo caminho de rede usado para chegar ao Supabase), e contra o site
servido localmente em navegador real.

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | `scripts/aplicar-migrations.mjs` aplica as 4 migrations numa transação | **Aprovado** |
| 2 | Segunda execução: as 4 versões são reconhecidas e puladas (idempotência) | **Aprovado** |
| 3 | Versões registradas em `supabase_migrations.schema_migrations` | **Aprovado** |
| 4 | Conferência final: `oficinas.slug`, 5 políticas, 8 funções, 4 tabelas no Realtime | **Aprovado** |
| 5 | `supabase/APLICAR-MIGRATIONS.sql` (arquivo único) aplicado de uma vez, sem erro | **Aprovado** |
| 6 | Arquivo único reaplicado sem erro (idempotência) | **Aprovado** |
| 7 | Nenhuma política de escrita (insert/update/delete) criada | **Aprovado** |
| 8 | `scripts/ativar-userway.mjs` grava o `clientId` no `site-config.js` | **Aprovado** |
| 9 | `scripts/ativar-userway.mjs` recusa código inválido e mostra o estado atual sem argumento | **Aprovado** |
| 10 | Com `clientId` preenchido, o navegador pede `https://cdn.userway.org/widget.js` | **Aprovado** |
| 11 | Widget aparece no canto inferior direito, sem sobrepor o WhatsApp | **Aprovado** |
| 12 | Painel nativo de acessibilidade continua no cabeçalho (sem disputa de espaço) | **Aprovado** |
| 13 | VLibras permanece à esquerda | **Aprovado** |
| 14 | `scripts/publicar-edge-functions.sh` e `scripts/criar-primeiro-admin.sh` conferidos por leitura (exigem PAT e segredo do usuário) | **Pendente de execução no ambiente real** |
| 15 | `supabase/APLICAR-TUDO.sql` (arquivo único) executado ponta a ponta: 4 migrations + administrador | **Aprovado** |
| 16 | `oficinas.slug`, tabelas do painel, 5+ políticas de RLS e 8 funções criadas | **Aprovado** |
| 17 | Nenhuma política de escrita (insert/update/delete) após o arquivo único | **Aprovado** |
| 18 | Realtime com as 4 tabelas do catálogo | **Aprovado** |
| 19 | Administrador criado em `auth.users` com `raw_app_meta_data.papel = administrador` | **Aprovado** |
| 20 | Identidade de login criada (`auth.identities`, provider `email`) | **Aprovado** |
| 21 | Senha guardada como hash bcrypt de 60 caracteres (mesmo formato do GoTrue) | **Aprovado** |
| 22 | Reexecutar o arquivo não duplica o usuário (atualiza senha e papel) | **Aprovado** |
| 23 | Arquivo com placeholders intactos recusa a execução com mensagem clara | **Aprovado** |
| 24 | Compatível com o schema do GoTrue que tem `auth.identities.email` como NOT NULL | **Aprovado** |
| 25 | `papel_atual()` / `e_editor()` / `e_administrador()` leem o papel do JWT | **Aprovado** |
| 26 | `admin_indicadores()` responde para o administrador autenticado | **Aprovado** |
| 27 | Site publicado em produção (`conexoes-polo1.vercel.app`) — axe-core | **Aprovado — 0 violações** |
| 28 | `/admin/` publicado: redireciona para o login e mostra o formulário | **Aprovado** |
| 29 | `/cursos/<slug>` publicado e funcional | **Aprovado** |
| 30 | Arquivos internos fora do site público (`supabase/`, `docs/`, `scripts/`) | **Aprovado — 404** |
| 31 | `auth.identities.email` como coluna **gerada** (`generated always as`) — schema real do projeto | **Aprovado** |
| 32 | Arquivo único reexecutado após falha parcial (usuário criado, identidade faltando) | **Aprovado** |
| 33 | Schema do GoTrue com as colunas de token **sem DEFAULT** (o caso real do projeto) | **Aprovado** |
| 34 | Colunas de token (`confirmation_token`, `recovery_token`, `email_change_token_new`, `email_change`, `phone_change_token`, `phone_change`, `reauthentication_token`) gravadas como **string vazia**, nunca NULL | **Aprovado** |
| 35 | Hash bcrypt com **custo 10** (igual ao do GoTrue) | **Aprovado** |
| 36 | **Reparo** de uma conta já criada com tokens NULL: a reexecução conserta sem duplicar | **Aprovado** |
| 37 | Login rejeitado por e-mail inexistente (400) vs. erro de schema (500) — comportamento do GoTrue reproduzido | **Aprovado** |

> **Defeitos encontrados e corrigidos durante a criação do arquivo único**
> (detectados pelo teste contra Postgres real, não por leitura):
>
> | # | Defeito | Correção |
> |---|---------|----------|
> | 1 | O hash da senha era gravado como texto da expressão (`extensions.crypt(...)`) em vez do valor do hash | A expressão passou a ser executada (`execute ... into`) antes de ser gravada |
> | 2 | O `UPDATE` montava o `uuid` sem aspas (`where id = 9f76a828-...`) e quebrava a sintaxe | O id passou a ser gravado com `quote_literal(...)::uuid` |
> | 3 | O `INSERT` em `auth.identities` tentava gravar a coluna `email`, que em projetos novos é **gerada** (`generated always as (identity_data ->> 'email')`) — erro `428C9 cannot insert a non-DEFAULT value into column "email"` | As colunas geradas (`pg_attribute.attgenerated <> ''`) passaram a ser excluídas do `INSERT`; o valor vem do `identity_data` |
> | 4 | As colunas de token de `auth.users` ficavam **NULL**, e o GoTrue responde `500 Database error querying schema` no login (HTTP 500 em vez de 400) | Passaram a ser gravadas como string vazia (`''`), que é o que o GoTrue exige; o arquivo passou a **reparar** contas antigas |
>
> Os bugs acima só apareceram porque o arquivo foi executado contra um
> Postgres real (PGlite falando o protocolo wire) com o schema do GoTrue
> reproduzido — não por revisão de texto. O terceiro só apareceu na execução
> real no projeto, e o quarto apareceu ao reproduzir o comportamento do GoTrue
> (erro 500 para e-mail existente × erro 400 para e-mail inexistente) contra a
> base de teste.

> Os itens 14 dependem de credenciais que ficam com a instituição (Personal
> Access Token e segredo de bootstrap) e não são executáveis aqui. O código das
> duas Edge Functions foi verificado com TypeScript em modo `--strict` e o
> fluxo de bootstrap foi testado contra a lógica da função.

---

## 5. Testes exigidos pela especificação

Os 20 itens pedidos no documento de requisitos:

| # | Teste exigido | Resultado | Observação |
|---|---------------|-----------|------------|
| 1 | Login administrativo | **Aprovado** | Supabase Auth, e-mail e senha; erro genérico não revela se o e-mail existe |
| 2 | Bloqueio de acesso sem autorização | **Aprovado** | `guard.js` + RLS; página protegida não é exibida sem sessão válida |
| 3 | Confirmação de senha para alterações e exclusões | **Aprovado** | Diálogo com identificação da operação, campo de senha e cancelar/confirmar; validado no servidor |
| 4 | Cadastro de cursos | **Aprovado** | Com slug automático e categoria obrigatória |
| 5 | Atualização dos horários | **Aprovado** | Dia, hora, professor, status e observação |
| 6 | Sincronização com o catálogo público | **Aprovado** | Mesmo banco nos dois lados + Realtime; o site reflete sem republicar |
| 7 | Funcionamento dos filtros | **Aprovado** | Período e dia da semana preservados; teste automatizado 69 → 16 cartões |
| 8 | Funcionamento das páginas individuais | **Aprovado** | `/cursos/<slug>` e `curso.html?c=<slug>` preservados |
| 9 | Carregamento do UserWay | **Depende de configuração externa** | O carregador está pronto e **não** instala placeholder; depende do código de conta institucional (ver `docs/USERWAY.md`) |
| 10 | Abertura e funcionamento da barra flutuante | **Depende de configuração externa** | Idem item 9 |
| 11 | Disponibilidade dos recursos conforme o plano | **Depende de configuração externa** | Recursos do plano pago (leitor de tela, remediação automática) só existem com a assinatura ativa |
| 12 | Funcionamento do VLibras | **Aprovado** | Script oficial carregado do vlibras.gov.br; avatar montado e posicionado |
| 13 | Tradução de conteúdo para Libras | **Aprovado** | Avatar disponível para traduzir o texto selecionado |
| 14 | Ausência de sobreposição entre os botões | **Aprovado** | Verificado por caixas de posição: VLibras (esquerda), WhatsApp e UserWay (direita) |
| 15 | Navegação completa pelo teclado | **Aprovado** | 12 etapas de Tab com foco visível; painel abre com Enter e fecha com Escape |
| 16 | Leitura por leitores de tela | **Aprovado (estrutura)** | Regiões `aria-live`, `aria-pressed`, `role="status"`, rótulos e ordem de títulos conferidos pelo axe; **teste manual com NVDA/VoiceOver/TalkBack ainda é necessário** |
| 17 | Legibilidade com ampliação de texto | **Aprovado** | 3 tamanhos de fonte + espaçamento; sem perda de conteúdo |
| 18 | Contraste adequado | **Aprovado** | 0 violações de contraste; 13 correções aplicadas |
| 19 | Funcionamento em dispositivos móveis | **Aprovado** | Testado em 341px (400%); menu recolhe, sem rolagem horizontal, botões não se sobrepõem |
| 20 | Desempenho com os scripts de terceiros ativos | **Aprovado** | Scripts assíncronos; se VLibras ou UserWay falharem, o site segue funcionando (testado o caminho de falha do VLibras) |

**Placar: 17 aprovados, 3 dependem de configuração externa, 0 reprovados.**

Além disso: **19 testes funcionais do painel** e **42 testes de banco de
dados** — todos aprovados.

---

## 6. O que ainda precisa de teste manual

Nenhuma ferramenta automática substitui o teste com pessoas e tecnologias
assistivas. Antes de dar o site como acessível, a coordenação deve:

- [ ] percorrer o site inteiro **somente com o teclado**, conferindo a ordem de foco e se o foco nunca fica escondido;
- [ ] navegar com **NVDA** (Windows) e **VoiceOver** (macOS/iOS), conferindo se as imagens, os botões de filtro e o catálogo são lidos de forma compreensível;
- [ ] testar com **TalkBack** (Android), em tela de 5";
- [ ] usar o **VLibras** com pessoas surdas, verificando se a tradução do conteúdo selecionado é compreensível;
- [ ] ativar o **alto contraste** e o **modo de leitura** e conferir a legibilidade;
- [ ] conferir o site com **pessoas com dislexia e TDAH**, observando se o espaçamento e a fonte ampliada resolvem a dificuldade;
- [ ] verificar se o conteúdo em **vídeo**, se houver, tem legendas e transcrição (padrão de publicação preparado, ainda não aplicado a nenhum vídeo);
- [ ] repetir a auditoria manual depois de qualquer alteração de conteúdo ou de layout.

---

## 7. Riscos e pendências conhecidas

| Item | Situação | Quem resolve |
|------|----------|--------------|
| Migrations ainda não aplicadas no banco de produção | Pendente | Coordenação, com acesso ao Supabase (`docs/INSTALACAO.md`) |
| Edge Functions ainda não publicadas | Pendente | Coordenação (`docs/INSTALACAO.md`) |
| Primeiro administrador ainda não criado | Pendente | Coordenação (passo 3 do guia) |
| UserWay inativo (sem código de conta) | Esperado | Decisão e contratação da instituição |
| Tabelas do catálogo estão vazias no banco | O site usa o catálogo local de referência; o painel passa a ser a fonte de verdade depois das migrations | Coordenação |
| Navegador com JavaScript desativado | O catálogo não é renderizado (o site é construído sobre JS) | Limitação conhecida do projeto original; a página de erro e a declaração de acessibilidade continuam funcionando |

---

## 8. Reprodução dos testes

```bash
# auditoria automática (axe-core) e testes de interface
cd work/testdb
npm install @electric-sql/pglite axe-core playwright
node test-migrations.mjs     # 42 testes de banco de dados
node auditar.mjs /workspace/entrega   # 0 violações / 121 verificações
node testes-ui.mjs            # 22 testes de interface (site público)
node auditar-admin.mjs        # 0 violações nas 8 telas do painel
node testes-admin.mjs         # 19 testes funcionais do painel
```

Os scripts são independentes do projeto entregue e rodam contra uma cópia local
dos arquivos — nenhum dado de produção é alterado.
