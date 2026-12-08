# Relatório — Mural Digital no painel administrativo (Conexões Polo 1)

**Publicação:** PR [#20](https://github.com/paradajovemitapetininga/Conexoes/pull/20) — merge `7a55312`
**Site:** <https://conexoes-polo1.vercel.app/admin/mural.html>
**Data:** 08/12/2026

---

## 1. O que esta entrega resolve

A nova implantação do **Mural Digital** — a SPA estática em HTML5/CSS3/JavaScript
puro entregue como anexo — passa a existir **dentro do painel administrativo**,
como uma tela a mais. O painel que já existia **não foi alterado** em nada além
de uma linha de menu: os cursos, horários, categorias, professores, histórico e
acessos continuam exatamente como estavam.

A tela reproduz o protótipo do anexo:

- cabeçalho fixo com a marca do programa;
- menu lateral retrátil (botão verde);
- grade de cards com as cores de triagem;
- **lousa** (carrossel) com os destaques da semana;
- abas **TODOS / EVENTOS / INFORMAÇÕES / AVISOS / OUTROS**;
- botão **“Ver mais” / “Ler na íntegra”**, que leva à aba do comunicado, mostra o
  texto completo, rola a tela até o card e o **grifa em amarelo**.

## 2. Arquivos

### Novos

| Arquivo | O que é |
| --- | --- |
| `admin/mural.html` | a tela do mural |
| `admin/css/mural.css` | estilo **próprio** do mural (12,6 KB) |
| `admin/js/pages/mural.js` | a lógica da tela (18,1 KB) |
| `scripts/testar-mural.mjs` | teste de navegador do mural (local e publicado) |
| `scripts/testar-painel-navegador.mjs` | E2E do painel publicado (arquivar/excluir) |

### Modificados

| Arquivo | Mudança |
| --- | --- |
| `admin/index.html`, `cursos.html`, `horarios.html`, `categorias.html`, `professores.html`, `historico.html`, `administradores.html` | **uma linha cada**: o item “Mural” no menu lateral |
| `admin/js/pages/login.js` | `mural.html` entrou na lista de páginas conhecidas (para o `?redirect=` pós-login) |
| `admin/README.md` | seção “Mural digital” (estrutura, comportamento e onde estão os dados) |
| `vercel.json` | CSP: `res.cloudinary.com` liberado no `img-src` **e** correção do padrão de cabeçalho (ver item 7) |

O `admin.css` **não** foi tocado: o mural tem folha de estilo própria, para não
haver colisão de classes entre as telas.

## 3. Decisões técnicas (e por quê)

**Guarda de sessão.** A tela usa `data-auth="required"` e o mesmo `guard.js` do
painel. Sem sessão válida, o acesso vai para o login; com sessão, o corpo só
aparece depois da validação (sem “flash” de conteúdo protegido).

**CSP do painel.** O painel bloqueia `onclick` e `style=` embutidos. Por isso:

- todos os eventos do mural são por **delegação** (`closest(".btn-ver-mais")`);
- a cor da legenda é por **classe** (`quadrado-cor--*`), sem atributo inline;
- não há nenhum `onclick`, `style=` ou `javascript:` no HTML — isso é verificado
  pelo próprio teste.

**Acessibilidade.** Link “Pular para o conteúdo”, `aria-current` no item ativo do
menu, `aria-label` nos botões de card e nas bolinhas, foco visível, e
`prefers-reduced-motion` desliga o pulso do grifo e a rolagem suave.

**Celular.** No protótipo, o menu lateral aberto cobre o conteúdo em telas
estreitas. Aqui ele **começa recolhido**, abaixo do cabeçalho; o cabeçalho foi
encolpido e a altura dele é medida por JS (`ResizeObserver`), de modo que o menu
nunca invade o topo. O botão verde continua à vista para abrir e fechar.

**Nenhuma regra por nome de curso.** O mural não conhece o catálogo: não há
`if (nome === "...")` em lugar nenhum, e nada no mural escreve no banco.

## 4. Onde estão os dados do mural

A lista de comunicados está no próprio `mural.js` (`PUBLICACOES_INICIAIS`, o
conteúdo de exemplo do anexo) e passa por **uma única função**:

```js
async function carregarPublicacoes() {
    return PUBLICACOES_INICIAIS;
}
```

Quando existir uma tabela de comunicados no banco, **troca-se só o corpo dessa
função** por uma chamada à API — o resto do mural não muda.

**Nenhuma tabela nova foi criada.** O banco de cursos não tem semântica de
“eventos / avisos / informações”, e inventar uma tabela sem definição do
responsável seria criar regra por conta própria. **Decisão pendente da
coordenação** (item 9).

## 5. Publicação

1. Branch `feat/mural-digital` criada a partir da `main`.
2. `vercel.json` e os arquivos do mural subiram em 3 commits (lotes, para não
   estourar o limite de payload do conector).
3. PR **#20** aberto contra a `main` e **mergeado** (`7a55312`).
4. A Vercel publicou sozinha, a partir do merge (conferido: `/admin/mural.html`
   deixou de responder 404 em ~30 s).

Conferência no site publicado:

```
/admin             → 200 + Content-Security-Policy
/admin/            → 200 + Content-Security-Policy   (antes: sem CSP)
/admin/index.html  → 200 + Content-Security-Policy
/admin/mural.html  → 200 + Content-Security-Policy
/admin/css/mural.css → 200 (12.649 b)
/admin/js/pages/mural.js → 200 (18.160 b)
```

## 6. Testado

### Mural — contra o site publicado (36/36)

`scripts/testar-mural.mjs` com `BASE_TESTE=https://conexoes-polo1.vercel.app`:
conta de administrador **temporária**, login de verdade, e a conta é apagada no
fim.

- a guarda de sessão liberou a tela; o cabeçalho mostra quem está conectado;
- aba TODOS: 6 cards resumidos, lousa visível, 3 destaques por página, 2 bolinhas;
- a lousa **troca os destaques sozinha a cada 6 s** e as bolinhas mudam a página;
- abas EVENTOS/AVISOS/INFORMAÇÕES/OUTROS filtram certo e mostram o **texto
  completo**, sem o botão “Ver mais”;
- pelo menu **não** há grifo; pelo “Ver mais” há: a aba muda, a tela rola até o
  card e ele fica grifado;
- o botão verde recolhe e expande o menu;
- sem `onclick`, sem `style=` inline, sem `javascript:`, sem escrita no banco;
- no celular: grade em uma coluna, sem rolagem de lado, menu começa recolhido,
  não cobre o cabeçalho e o botão continua à vista.

### Painel — contra o site publicado (8/8)

`scripts/testar-painel-navegador.mjs`: **arquivar curso, reativar curso,
arquivar horário e excluir horário** funcionam de verdade, com a senha
confirmada no diálogo. Ou seja: o **“Operação desconhecida.”** continua
corrigido (PR #19) e a correção sobreviveu a este deploy. Nada sobra no banco
no fim do teste.

### Modo local

`scripts/testar-mural.mjs` sem `BASE_TESTE`: **33/33** (o mesmo teste, com o
cliente do Supabase substituído por um stub de sessão).

### Suítes que não foram alteradas

- `testar-catalogo.mjs` — 56/56
- `testar-catalogo-dom.mjs` — 33/33
- `testar-cms-integracao.mjs` — 46/46 (Supabase real)
- `testar-realtime.mjs` — 6/6
- `testar-navegador.mjs` — 41/41 (site público publicado)
- `testar-acoes-painel.mjs` — 23/23

## 7. Achado de segurança (corrigido aqui)

A `main` ainda tinha no `vercel.json` o padrão antigo `/admin/:path*`, que **não
casa com `/admin/`** — justamente o endereço que a pessoa digita. Antes deste
PR, o site publicado respondia:

```
/admin/            → 200, SEM cabeçalho Content-Security-Policy
/admin/cursos.html → 200, com CSP
```

Ou seja: entrando pelo `/admin/`, o painel **não recebia** a CSP (nem o
`no-store`, nem o `X-Frame-Options`). Agora o `vercel.json` tem **duas
entradas** — `/admin/:path*` e `/admin/` —, e os quatro caminhos acima já
respondem com a CSP (conferido por `curl` depois do merge).

## 8. Limitações conhecidas

- **Os comunicados ainda são o conteúdo de exemplo do anexo.** Não há tela para
  cadastrar comunicado no painel, e o mural não grava no banco. A troca está
  preparada (um único ponto: `carregarPublicacoes()`).
- **O mural fica dentro do painel**, atrás da guarda de sessão. Se a ideia for
  deixar o mural **aberto ao público** (por exemplo, numa tela da recepção),
  isso é outra decisão — exige uma rota pública e pensar no que pode ser
  publicado. Não foi feito aqui.
- O mural não tem busca nem paginação: a lista é curta por desenho (até 6
  resumidos na aba TODOS).

## 9. Pendências com a coordenação

1. **Categoria da Flauta** — a oficina foi criada sem categoria e aparece em
   “Outras atividades”. Definir no painel (Categorias → Flauta →oficinas).
2. **Contraste dos títulos de categoria em branco** — laranja 3,03:1, azul
   2,26:1 e verde 2,71:1 ficam abaixo de 3:1 para texto grande; a tinta escura
   anterior passava de 4,7:1. Saídas: voltar à tinta escura ou escurecer as
   faixas azul/verde.
3. **Publicar o mural como tela pública** (item 8), se for esse o uso — e, nesse
   caso, o que pode aparecer para quem não é da equipe.