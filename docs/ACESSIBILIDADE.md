# Acessibilidade — o que foi implementado

Documento para a coordenação do Conexões Polo 1.
Referência adotada: **WCAG 2.2, nível AA**.

---

## Como o site foi construído

A acessibilidade deste site **não depende de uma barra de terceiros**. O que
foi entregue são alterações no próprio código — HTML semântico, CSS com foco
visível, contraste corrigido, marcações para leitores de tela e um painel de
preferências próprio, que funciona mesmo com todas as integrações externas
desligadas.

Isso significa duas coisas:

- Os recursos funcionam **sem internet** (exceto o que depende de serviço
  externo) e **sem custo de licença**.
- As correções valem para todo o site: página inicial, página de curso,
  página de erro e declaração de acessibilidade.

O UserWay e o VLibras são **complementos**: vêm para dar mais opções ao
visitante, não para tapar falhas do código. Detalhes em `USERWAY.md` e
`VLIBRAS.md`.

## Os quatro princípios do WCAG

### 1. Perceptível — a informação pode ser percebida

| Recurso | Onde está no código |
| --- | --- |
| Contraste do bloco "Cursos" corrigido: era texto branco sobre amarelo (1,7:1, abaixo do AA) e passou a ser tinta escura (cerca de 7,9:1) | `styles.css` → `.catalog-header-block h2` |
| Alto contraste opcional: fundo preto, texto branco, bordas reforçadas | `assets/css/acessibilidade.css` → `html[data-alto-contraste="sim"]` |
| Três tamanhos de texto (100%, 112%, 125%) | `assets/css/acessibilidade.css` → `html[data-texto="1..3"]` |
| Fonte de leitura ampliada (OpenDyslexic, Atkinson Hyperlegible, Comic Sans MS, Verdana, Tahoma — o navegador usa a primeira instalada, sem baixar fontes) | `assets/css/acessibilidade.css` → `html[data-fonte-dislexia="sim"]` |
| Espaçamento de linha, letra e palavra ampliável | `assets/css/acessibilidade.css` → `html[data-espaco-linha="sim"]`, `html[data-espaco-letra="sim"]` |
| Modo de leitura: esconde imagens decorativas e amplia o texto, deixando o conteúdo direto | `assets/css/acessibilidade.css` → `html[data-modo-leitura="sim"]` |
| Texto alternativo em todas as imagens com conteúdo | `index.html`, `curso.html`, `declaracao-de-acessibilidade.html` |
| Link "Pular para o conteúdo principal" no início de cada página | `index.html`, `curso.html`, `404.html`, `declaracao-de-acessibilidade.html` |
| Avatar do VLibras para o conteúdo escrito | `assets/js/vlibras.js` |

### 2. Operável — a informação pode ser operada

| Recurso | Onde está no código |
| --- | --- |
| Foco sempre visível: contorno laranja de 3 px com deslocamento de 2 px, aplicado só na navegação por teclado (`:focus-visible`), sem atrapalhar quem usa o mouse | `styles.css` → `:focus-visible` |
| Link de pulo ao conteúdo principal, com foco próprio | `styles.css` → `.skip-link` |
| Botão "Acessibilidade" no cabeçalho, com `aria-haspopup="dialog"` e `aria-label` | `index.html`, `curso.html`, `404.html`, `declaracao-de-acessibilidade.html` |
| Painel de preferências em diálogo nativo (`<dialog>`), com foco no primeiro controle ao abrir, fechamento por `Esc` e devolução do foco ao botão de origem | `assets/js/acessibilidade.js` → `criarPainel()`, `iniciar()` |
| Alvos de toque com no mínimo 24 px (referência WCAG 2.2, critério 2.5.8), sem depender só do espaçamento entre elementos | `styles.css` → `.curso-voltar` (e demais botões com `min-height: 44px`) |
| Filtros de período como botões com `aria-pressed`, agrupados em `role="group"` | `index.html` → `.period-filters`; `app.js` |
| Menu móvel com `aria-expanded` e `aria-controls` | `index.html` → `.menu-toggle` |
| Movimento reduzido: transições e animações desligadas | `assets/css/acessibilidade.css` → `html.a11y-sem-movimento` |

### 3. Compreensível — a informação é compreensível

| Recurso | Onde está no código |
| --- | --- |
| Idioma declarado: `lang="pt-BR"` em todas as páginas | todas as páginas |
| Título de página único e descritivo | todas as páginas |
| Campos de busca com rótulo (rótulo visível apenas para leitores de tela, via `.sr-only`) | `index.html` → `.search-field` |
| Hierarquia de títulos em ordem, do `h1` ao `h4`, sem saltos (os títulos de categoria e de curso são gerados em tempo de execução) | `index.html`, `curso.html`, `app.js` |
| Cartões de curso com marcação de lista de definição (`<dl>`, `<dt>`, `<dd>`) para dia, horário e professor — antes esses dados eram apenas parágrafos | `app.js` → `renderCourseCard()` |
| Mensagens de estado visíveis (por exemplo, "Nenhum curso encontrado") e publicadas também para leitores de tela | `index.html` → `#empty-state` |
| Aviso de resultado da busca anunciado por leitor de tela, com texto como "3 cursos encontrados" | `index.html` → `#resultados-status` (`role="status"`, `aria-live="polite"`) |
| Painel com rótulos em português simples e descrição curta de cada opção | `assets/js/acessibilidade.js` |

### 4. Robusto — funciona em diferentes tecnologias

| Recurso | Onde está no código |
| --- | --- |
| Regiões de página (`header`, `nav`, `main`, `footer`) com rótulos | todas as páginas |
| Conteúdo principal com `id="conteudo"` e `tabindex="-1"`, para receber o foco do link de pulo | todas as páginas |
| Anúncios de mudança de preferências por `aria-live="polite"` (`role="status"`) | `assets/js/acessibilidade.js` → `announce()` |
| Botões com `type="button"`, sem dependência de JavaScript de terceiros | `assets/js/acessibilidade.js` |
| Estrutura de HTML semântico: listas para listas, listas de definição para pares de dado e valor, tabelas apenas para dados tabulares | todas as páginas |
| Scripts de terceiros carregados de forma assíncrona: se algum falhar, a página continua funcionando | `assets/js/userway.js`, `assets/js/vlibras.js` |

## O painel de acessibilidade nativo

Botão **"Acessibilidade"** no cabeçalho do site, à direita do logo, em todas as
páginas. Ele abre um diálogo com as preferências abaixo. As escolhas são
aplicadas **antes da primeira pintura da página** (o script é carregado no
`<head>`), ou seja, o texto grande não "pisca" ao carregar, e ficam salvas no
navegador.

| Controle | O que faz |
| --- | --- |
| Tamanho do texto — Normal / Grande / Muito grande | Amplia todo o texto do site em 12% ou 25% |
| Linhas mais espaçadas | Aumenta o espaço entre as linhas |
| Letras e palavras mais afastadas | Melhora a leitura de textos longos |
| Fonte de leitura ampliada | Usa uma fonte de letras mais largas e legíveis |
| Modo de leitura | Esconde imagens e amplia o texto, deixando o conteúdo mais direto |
| Alto contraste | Fundo preto, texto branco, bordas reforçadas |
| Destacar links e botões | Sublinhado mais visível e contorno em botões |
| Reduzir movimento | Desliga animações e transições do site |
| Restaurar padrões | Volta todas as preferências ao estado inicial |

### Relação com o UserWay

Há sobreposição proposital entre os dois: tamanho de texto, contraste, fonte
de leitura e pausa de animações existem nas duas ferramentas. O painel
próprio tem a vantagem de **funcionar sem servidor externo** e de ter textos em
português escritos para o público do projeto.

Se a instituição contratar o UserWay e quiser que o visitante use **apenas** o
widget, o painel nativo pode ser desligado em um único lugar:

```js
// assets/js/site-config.js
acessibilidade: {
  painelNativo: false,   // ← desliga o botão e o diálogo do cabeçalho
  rotuloBotao: 'Acessibilidade'
}
```

Nenhuma outra alteração é necessária.

## Compatibilidade com tecnologias assistivas

| Tecnologia | Situação |
| --- | --- |
| **Teclado apenas** | Todo o conteúdo é alcançável e acionável por teclado, na ordem lógica de leitura. O foco é sempre visível (contorno de 3 px). O `Tab` percorre os elementos; `Enter` e `Espaço` acionam botões e links; `Esc` fecha o painel de preferências |
| **NVDA (Windows)** | Ordem de leitura, regiões, anúncios de resultado da busca e rótulos do painel funcionam com o leitor de tela |
| **VoiceOver (macOS e iOS)** | Mesma estrutura de regiões e rótulos; navegação por rolo do dedo funciona com os alvos de toque de no mínimo 44 px nos botões |
| **TalkBack (Android)** | A navegação por toque encontra os mesmos alvos; o botão do VLibras já vem com `aria-label` em português |
| **Alto contraste pedido pelo sistema operacional** | O site **não** implementa a regra `prefers-contrast`; o alto contraste fica sob controle do visitante, pelo painel (`assets/css/acessibilidade.css` → `html[data-alto-contraste="sim"]`) |

O botão flutuante do VLibras é reposicionado dentro da própria shadow root
para não cobrir o UserWay nem o WhatsApp — ver `VLIBRAS.md`.

## Zoom e reflow (200% e 400%)

- A meta tag de viewport é `width=device-width, initial-scale=1.0`, sem
  bloqueio de zoom. O visitante **não** é impedido de ampliar a página.
- O layout usa colunas com `grid-template-columns` que colapsam para uma
  coluna nos pontos de quebra (900 px, 760 px, 640 px e 420 px), em vez de
  rolagem horizontal.
- A 200% de zoom em uma tela de 1280 px, o conteúdo equivale a 640 px de
  largura: o site refaz o layout em coluna única, sem barra de rolagem
  horizontal e sem corte de conteúdo.
- A 400% de zoom, o site continua operável: o conteúdo fica em uma coluna, o
  rodapé reserva espaço para os botões flutuantes e nenhum item é escondido
  atrás de sobreposição.
- O painel de preferências amplia o texto em 12% e 25% **somando** ao zoom do
  navegador — as duas ferramentas se somam, não se anulam.

## Movimento reduzido

- O site respeita a preferência do sistema operacional
  (`prefers-reduced-motion: reduce`): quando ela está ativa, animações e
  transições são desligadas automaticamente, sem depender de ação do visitante.
- Pelo painel, o visitante pode desligar o movimento **independentemente** da
  configuração do sistema.
- Não há animações automáticas, contagens regressivas, elementos piscando nem
  conteúdo em movimento contínuo no site.
- A preferência do sistema tem precedência: se o sistema pede menos movimento,
  o site entrega menos movimento, mesmo que o visitante tenha pedido o
  contrário.

## Como o visitante usa cada recurso

| Objetivo do visitante | O que fazer |
| --- | --- |
| Ler com letra maior | Clicar em "Acessibilidade" → Tamanho do texto → Grande ou Muito grande |
| Ler com mais espaço entre linhas | Painel → Linhas mais espaçadas |
| Ler um texto longo com dificuldade | Painel → Letras e palavras mais afastadas e/ou Fonte de leitura ampliada |
| Precisar de máximo contraste | Painel → Alto contraste |
| Saber onde é possível clicar | Painel → Destacar links e botões |
| Ficar só no essencial | Painel → Modo de leitura |
| Não suportar animações | Painel → Reduzir movimento (ou o sistema já faz isso) |
| Entender o conteúdo em Libras | Clicar no avatar do VLibras, à esquerda, e selecionar o texto |
| Pular direto ao conteúdo | Teclar `Tab` logo após abrir a página e ativar "Pular para o conteúdo principal" |
| Falar com a unidade | Botão flutuante do WhatsApp, no canto inferior direito |

As preferências são lembradas no navegador. Em outro dispositivo, é preciso
escolher de novo — nada é enviado para servidor.

## O que a auditoria automatizada **não** prova

Foi executada uma auditoria automática com **axe-core 4.14.1**, via
Playwright/Chromium, nas três páginas públicas principais (inicial, detalhe de
curso e página de erro). Resultado:

| Verificação | Resultado |
| --- | --- |
| Violações do axe-core | **0** |
| Verificações aprovadas | **118** |
| Passos de foco por teclado com anel de foco visível | **12 de 12** |
| Elementos sem indicador de foco visível | **0** |

**Isso não prova que o site é acessível.** Uma auditoria automática verifica
regras que a máquina consegue checar. Ela não percebe:

- se a ordem de leitura faz sentido para uma pessoa real;
- se o texto alternativo descreve a imagem de forma útil;
- se o site é compreensível por quem tem deficiência intelectual;
- se o VLibras traduz corretamente o conteúdo do projeto;
- se o contraste funciona em telas ruins, sob sol forte ou com degeneração de
  cor;
- se o contraste do painel nativo é suficiente para quem o utiliza.

### Checklist do teste manual que ainda falta

| # | O que testar | Com quem / como |
| --- | --- | --- |
| 1 | Percorrer a página inicial só com o teclado, do início ao fim | Avaliador, com teclado |
| 2 | Navegar pelo catálogo com NVDA, VoiceOver e TalkBack | Avaliador, com leitor de tela |
| 3 | Confirmar que a busca é anunciada ("N cursos encontrados") | Avaliador, com leitor de tela |
| 4 | Conferir o foco dentro do painel de preferências e sua devolução ao botão de origem | Avaliador, com teclado |
| 5 | Ampliar a 200% e 400% e procurar rolagem horizontal ou conteúdo cortado | Avaliador, com zoom do navegador |
| 6 | Testar o modo de alto contraste em tela de brilho baixo | Avaliador, em hardware real |
| 7 | Testar o avatar do VLibras com o texto real do site (nome de curso, professor, horário) | Pessoa fluente em Libras |
| 8 | Testar a fonte ampliada e o modo de leitura com pessoas com dislexia | Pessoas com dislexia |
| 9 | Verificar o contraste do bloco "Cursos" e do rodapé em telas de baixo contraste | Avaliador |
| 10 | Testar o site em celular com TalkBack, incluindo os botões flutuantes | Avaliador, em aparelho real |

Este checklist não substitui uma avaliação de acessibilidade formal, mas é o
mínimo para afirmar que o recurso foi conferido com pessoas reais.
