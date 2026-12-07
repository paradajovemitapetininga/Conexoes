# Relatório — CMS, Parte 3: catálogo unificado e agendamento pelo WhatsApp

Data: 07/12/2026

## O que esta parte resolve

1. O catálogo público passa a mostrar **um cartão por curso** (não mais um cartão
   por horário), com imagem, categoria, descrição curta, turmas, professor e
   situação das vagas.
2. **Todos** os cursos são clicáveis e têm página própria — inclusive os que
   funcionam mediante agendamento. A seção separada "Oficinas com agendamento"
   foi eliminada: não existe mais seção especial no catálogo.
3. O curso que funciona mediante agendamento ganha a seção **"Como participar?"**
   com o texto combinado e um botão grande **"AGENDAR PELO WHATSAPP"**.
4. O conteúdo que vivia no código (`curso-conteudo.js`: textos, imagens e cores
   por curso) foi para o **banco** e o arquivo foi **apagado**. Não há mais
   nenhuma regra por nome de curso no JavaScript.
5. O banco de produção, que estava vazio, foi populado com os 32 cursos e 66
   horários que já estavam no ar — sem isso, publicar esta parte deixaria o site
   público vazio.

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `dados.js` | URL da imagem no Storage com `?v=<atualizado_em>` (trocar a foto não exige apagar cache à mão), `buscarCurso`, `statusDoCurso`, `professoresDoCurso`, `numeroWhatsapp`/`urlWhatsapp`, fim de `linhasDoCatalogo`/`agendamento`. |
| `app.js` | Um cartão por curso: nome, etiqueta de situação, categoria, descrição curta, turmas (dia, horário e professor), tags de período e "Saiba mais". O filtro de período/dia **nunca oculta um curso sem horário**. |
| `curso.js` | Página do curso completa (descrição, objetivos, público-alvo, faixa etária, diferencial, o que levar, orientações, horários, professores e vagas). Para curso com agendamento: seção "Como participar?" + botão grande de WhatsApp **perto do título** e na seção. |
| `index.html` | Fim da seção de agendamento e dos blocos que apontavam para ela; a navegação continua apontando para o catálogo único. |
| `curso.html` | Blocos da seção "Como participar?" e do botão perto do título. |
| `styles.css` | Cartão com mídia, lista de turmas, seção de agendamento e botão do WhatsApp (verde escurecido, 56px de altura, ícone oficial, foco visível). |
| `curso-conteudo.js` | **APAGADO.** As chamadas `buscarConteudoCurso` e os fallbacks que o usavam saíram junto. |
| `supabase/migrations/20260201000400_cms_semente_catalogo.sql` | NOVO. Semente idempotente: 3 categorias, 15 professores, 32 cursos (texto editorial + as 4 cores do tema) e 66 horários. Também registra os 3 cursos que faltavam (Violino, Informática, Flauta). |

## Ajustes visuais (sem mexer na lógica)

Três mudanças só de aparência, com o conteúdo e o comportamento intactos:

1. **Cartões iguais**: a foto de capa saiu do cartão (continua na página do
   curso). Todo cartão tem a mesma estrutura — título e etiqueta de situação no
   topo, categoria, descrição, barra de horário/instrutor, tag de período e
   "Saiba mais" embaixo — e a mesma altura na linha.
2. **Botão do WhatsApp**: o link que fica logo abaixo da tag de categoria passou
   a ter o ícone e o texto **no HTML** (o JavaScript só troca o endereço). Antes,
   se o `curso.js` demorasse a carregar, o botão aparecia como um retângulo
   verde vazio. Continua sendo um `<a>` com `href` do WhatsApp e
   `target="_blank"`.
3. **Título da categoria em branco**: `#fff` no título de cada faixa
   ("Esporte e Lazer", "Educação e Conhecimento", "Cultura e Artes").

### Contraste medido dos títulos brancos

| Faixa | Fundo | Contraste do branco | Situação |
|---|---|---|---|
| Esporte e Lazer | laranja `#f36b21` | 3,03:1 | passa do mínimo de 3:1 (texto grande) |
| Educação e Conhecimento | azul `#5bb7df` | 2,26:1 | **abaixo de 3:1** |
| Cultura e Artes | verde `#72ad32` | 2,71:1 | **abaixo de 3:1** |
| Outras atividades | azul `#5bb7df` | 2,26:1 | **abaixo de 3:1** |

Antes these títulos usavam a tinta escura do site, que passa de 4,7:1 em todas as
faixas. A cor branca foi mantida conforme pedido; se a legibilidade for o
objetivo, voltar à tinta escura ou escurecer o azul e o verde das faixas
(resolve o 3:1 sem mexer no texto) são as duas saídas.

## O que foi aplicado em produção

| Item | Estado |
|---|---|
| Migration da semente (`20260201000400`) | **Aplicada** (HTTP 201). |
| Banco de produção | 35 oficinas (32 + Violino + Informática + Flauta), todas ativas; 66 horários, todos ativos; 3 categorias; 15 professores; 3 cursos com `exige_agendamento`; 4 com imagem; 4 com cores do tema. |
| As 4 imagens do site antigo | Convertidas para PNG, enviadas ao bucket e apontadas pelo banco (`imagem_path`). |

Antes da semente o banco tinha **0 linhas** em todas as tabelas e o site servia
uma lista fixa de 66 horários do `dados.js` legado.

## Testado

`node scripts/testar-catalogo.mjs` — **56/56** (camada de dados).
`node scripts/testar-catalogo-dom.mjs` — **33/33** (tela, com jsdom).
`node scripts/testar-navegador.mjs` — **31/31** (Chromium real, site local):

- o catálogo carrega os cursos do banco e não fica em estado de erro;
- as imagens do Storage carregam mesmo (largura natural > 0) e todas têm `alt`;
- todo cartão tem nome, turmas e link "Saiba mais";
- os filtros de período, dia e busca funcionam, e o filtro ativo é marcado para
  o leitor de tela (`aria-pressed`);
- a página do curso abre pelo "Saiba mais" e mostra a grade de dias e horários;
- a página do Violino mostra "Como participar?" com o texto exato, e o botão
  tem o texto pedido, a URL `https://wa.me/551533731002?text=…` com a mensagem
  exata (nome do curso incluído), 56px de área de clique, foco visível pelo
  teclado e contraste medido em 5,09:1 (acima dos 4,5:1 da WCAG AA);
- responsividade: 375px (uma coluna), 768px (uma coluna) e 1280px (duas
  colunas) sem rolagem horizontal.

## NÃO verificado

- **Não há verificação visual humana** das telas: as capturas de tela foram
  conferidas por mim, não por um revisor humano.
- Não foi conferido o comportamento com o JavaScript desligado (o site precisa
  de JavaScript para ler o banco — como antes).
- O **filtro por dia da semana** foi exercitado no DOM, mas não no Chromium
  (no navegador só o filtro de período e a busca foram clicados).
- A página do curso **sem** horários (fora do caso de agendamento) não foi aberta
  no navegador; o caso é coberto pelo teste de DOM.
- Não foi testado o site em navegador real de celular (Safari/iOS) nem com
  leitor de tela de verdade — a verificação foi por atributo, foco e contraste.

## Depende de execução manual

1. Abrir o site publicado e navegar por alguns cursos de cada categoria.
2. Clicar no botão do WhatsApp a partir de um celular de verdade e conferir que o
   WhatsApp abre com a mensagem correta.
3. Conferir a página dos três cursos com agendamento (Violino, Informática,
   Flauta) — são os que ficaram sem imagem e sem texto editorial.
4. **Definir a categoria da Flauta** no painel (hoje está sem categoria).
5. Conferir se as 4 imagens convertidas ficaram como o esperado (o site antigo
   usava SVG; agora são PNG).

## Limitações conhecidas desta parte

- A grade é sempre de **duas colunas** acima de 900px e de uma coluna abaixo —
  é o layout do site original, que foi preservado.
- A página de um curso sem imagem mostra a marca da Conexões no lugar da foto
  (comportamento do template original).
- A semente copiou o conteúdo editorial do `curso-conteudo.js` antigo; para os
  32 cursos com texto, a origem é o site que estava no ar.
- O texto da página do curso vem do banco: enquanto o painel não for preenchido,
  a página mostra só o que existe lá.
