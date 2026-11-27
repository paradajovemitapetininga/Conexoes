# VLibras — avatar 3D em Libras

Documento para a coordenação do Conexões Polo 1.
Situação atual: **ativo** — o widget oficial está carregado no site público.

---

## O que é

O VLibras é a ferramenta oficial do Governo Federal que traduz o conteúdo das
páginas web para Libras por meio de um avatar 3D. O visitante ativa o avatar,
seleciona o texto que quer entender e o avatar reproduz a tradução.

O serviço é gratuito e não depende de contrato com a instituição.

## Como usar

1. Acesse qualquer página do site (`index.html`, `curso.html`, página de erro ou
   a declaração de acessibilidade).
2. Clique no botão flutuante do VLibras, do lado esquerdo da tela. O botão tem
   40 × 40 px e cresce para 200 px ao receber o foco ou o cursor, para ficar
   mais fácil de alcançar.
3. Selecione o texto da página que deseja ouvir/ver em Libras.
4. O avatar traduz. Para sair, feche a janela do avatar.

O botão já vem com texto alternativo em português e com `aria-label`, de modo
que leitores de tela anunciam corretamente a função.

## O que foi instalado

- **Script oficial:** `https://vlibras.gov.br/app/vlibras-plugin.js`, carregado
  por `assets/js/vlibras.js` de forma assíncrona.
- **Posição:** à esquerda (`position: 'L'`), para não disputar espaço com o
  UserWay e o WhatsApp, que ficam à direita.
- **Avatar:** Icaro (`avatar: 'icaro'`). As opções disponíveis no serviço são
  Icaro, Hosana, Guga e aleatório; a escolha está em
  `assets/js/site-config.js` → `vlibras.avatar`.
- **Personalização:** usa o arquivo oficial de personalização do VLibras
  (`https://vlibras.gov.br/config/default_logo.json`).
- **Ajuste responsivo dentro do shadow root:** o widget oficial cria o botão
  dentro de uma shadow root aberta, ou seja, o CSS do site não alcança o botão
  por padrão. Por isso, `assets/js/vlibras.js` injeta uma pequena folha de
  estilo **dentro** da própria shadow root, reposicionando o botão conforme a
  largura da tela:
  - telas largas (a partir de 1229 px): lateral esquerda, na altura média —
    a faixa lateral fica fora do conteúdo, que tem no máximo 1180 px
    centralizados;
  - telas menores: canto inferior esquerdo, na mesma linha dos demais
    controles flutuantes, que ficam à direita.
- **Integração com o site:** o botão do VLibras é movido para a região de
  atalhos (`#flutuantes`), que é uma landmark com rótulo, para que todo o
  conteúdo da página continue dentro de uma região identificável.
- **Sem transição desnecessária:** quando o sistema pede "reduzir movimento", a
  animação do botão é desligada.

A configuração está toda em um único lugar, `assets/js/site-config.js`:

```js
vlibras: {
  enabled: true,
  rootPath: 'https://vlibras.gov.br/app',
  personalization: 'https://vlibras.gov.br/config/default_logo.json',
  avatar: 'icaro',   // 'icaro' | 'hosana' | 'guga' | 'random'
  position: 'L'      // 'L' (esquerda) | 'R' (direita)
}
```

## Organização com as outras ferramentas

Nenhuma ferramenta cobre outra. Este é o arranjo:

| Ferramenta | Onde fica | Como foi configurado |
| --- | --- | --- |
| Painel de acessibilidade nativo | No cabeçalho do site, à direita do logo | Botão "Acessibilidade", abre um diálogo (`assets/js/acessibilidade.js`) |
| WhatsApp | Canto inferior direito, 84 px acima da borda | `assets/js/whatsapp.js` + `assets/css/acessibilidade.css` |
| UserWay | Canto inferior direito | `userway.position: 3` (baixo-direita) |
| VLibras | Lateral esquerda em telas largas; canto inferior esquerdo em telas pequenas | `vlibras.position: 'L'` |

Em telas pequenas, o rodapé reserva espaço (`padding-bottom` adicional) para
que nenhum botão flutuante cubra o conteúdo nem o rodapé.

## Disponibilidade

O script é servido por `vlibras.gov.br`, que redireciona para o CDN do
jsDelivr. **Se o serviço do Governo Federal estiver fora do ar, o site
continua funcionando normalmente**: o carregamento é assíncrono, o erro é
tratado e apenas o botão do avatar deixa de aparecer. Nenhuma página, nenhum
formulário e nenhum recurso do site depende do VLibras para funcionar.

## Limites

- **O avatar não substitui intérprete humano.** Ele traduz o texto escrito da
  página. Não traduz fala, não atende ligação, não substitui um profissional
  de Libras em atendimento presencial.
- **Eventos com fala ao vivo:** quando houver atividade com fala ao vivo (aula,
  oficina, atendimento por vídeo), o ideal é **fornecer intérprete de Libras
  presencial ou remoto e providenciar texto alternativo** do que for dito —
  por exemplo, slides com legendas ou um resumo escrito distribuído
  antecipadamente. O avatar do site serve de apoio, não de alternativa ao
  intérprete.
- **Símbolos e imagens:** o avatar traduz o texto, não descreve o sentido de
  uma fotografia ou de uma ilustração. Por isso, todas as imagens do site têm
  texto alternativo.
- **Conteúdo dinâmico:** se a equipe publicar textos no painel administrativo
  (cursos, horários), vale conferir se o texto aparece na página pública —
  é o texto publicado que o avatar traduz.

## Privacidade

O VLibras é um serviço do **Governo Federal**, publicado em `vlibras.gov.br` e
redistribuído pelo CDN do jsDelivr. Não é um serviço contratado pela
instituição e não há contrato entre a instituição e o fornecedor.

- O widget pode gravar cookies próprios no navegador do visitante.
- O site não controla esses cookies: não há como desligar o serviço de dentro
  do painel administrativo sem retirar o script.
- Se a instituição quiser remover o VLibras, basta desligar a opção em
  `assets/js/site-config.js` → `vlibras.enabled` (colocar `false`).
- A política de privacidade da instituição deve citar o VLibras como serviço
  de terceiros — veja `PRIVACIDADE-LGPD.md`.

## Checklist para a coordenação

Antes de publicar o site e depois de qualquer alteração nos textos:

- [ ] O avatar abre em todas as páginas (inicial, detalhe de curso, erro e
      declaração de acessibilidade).
- [ ] O avatar traduz o nome de um curso, o dia e o horário — os textos que a
      equipe publica pelo painel administrativo.
- [ ] O botão do VLibras não cobre o botão do WhatsApp nem o botão do
      UserWay, em tela larga e em tela de celular.
- [ ] O botão do VLibras é alcançável por teclado e anuncia o que faz.
- [ ] Em tela de celular, nenhum botão flutuante cobre o conteúdo nem o
      rodapé.
- [ ] Se a instituição contratar o UserWay, a sobreposição entre os dois
      botões continua resolvida (o UserWay fica à direita, o VLibras à
      esquerda).

## Referências

- Widget e documentação: <https://www.vlibras.gov.br/doc/widget/>
- Script oficial: `https://vlibras.gov.br/app/vlibras-plugin.js`
