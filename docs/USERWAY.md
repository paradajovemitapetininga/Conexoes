# UserWay — barra flutuante de acessibilidade

Documento para a coordenação do Conexões Polo 1.
Situação atual: **integrado, porém inativo**. Nenhum serviço pago foi contratado.

---

## O que é

O UserWay é um serviço de terceiros que adiciona ao site uma barra flutuante
com opções de acessibilidade — tamanho de texto, contraste, fonte alternativa
para dislexia, pausa de animações e outros ajustes. O visitante clica no botão
flutuante e escolhe o que precisa; as preferências ficam guardadas no navegador
dele.

O UserWay é uma empresa dos EUA. O script dele é carregado do CDN do fornecedor
(`cdn.userway.org`) e roda fora do site.

## Estado atual: integrado, mas inativo

O que já está pronto no projeto:

- A configuração do widget existe em `assets/js/site-config.js`, no bloco
  `userway` (posição, tamanho, idioma, cor, tipo de ícone, link para a
  declaração de acessibilidade).
- O carregador `assets/js/userway.js` monta o `<script>` oficial do UserWay com
  os atributos de configuração e o `data-account`.
- Enquanto `userway.clientId` estiver vazio, o script **não é carregado
  nenhuma vez**: não existe botão de exemplo, não existe espaço reservado e
  nada aparece em produção. O painel de acessibilidade nativo continua
  funcionando normalmente.

O que ainda depende da instituição:

- **Nenhum plano pago foi contratado.** Não há assinatura ativa, nem
  desbloqueio de recursos Pro, nem código de conta gerado.
- O `clientId` está vazio, e o valor precisa ser gerado pela conta
  institucional que administra o domínio. Um código gerado para outro domínio
  provoca o aviso "Account ID Mismatch" e pode fazer o site exibir a versão
  gratuita em vez da Pro.
- A decisão de contratar (ou não) é da instituição, e a contratação é paga por
  ela. Este projeto não tem relação de pagamento com o UserWay.

## Passo a passo para ativar

1. **Gerar o código no site do UserWay.**
   Acesse <https://userway.org/code/> e informe o e-mail da conta institucional
   que gerencia o domínio. A alternativa é entrar no painel
   (<https://manage.userway.org>) e usar **Embed Code**. O código gerado tem o
   formato de um identificador de conta, por exemplo `PTR1249toR`.

2. **Gerar para o domínio oficial.**
   O código tem de ser gerado especificamente para `conexoes-polo1.vercel.app`.
   Códigos gerados em homologação ou para outro endereço não sincronizam com o
   painel e não liberam os recursos contratados.

3. **Cadastrar o domínio no painel.**
   No painel da conta, o domínio `conexoes-polo1.vercel.app` precisa estar
   registrado como domínio autorizado. Sem isso, o widget pode ser tratado como
   instalação não autorizada e funcionar em versão reduzida.

4. **Colar o identificador no projeto.**
   Em `assets/js/site-config.js`, dentro do bloco `userway`, troque:

   ```js
   userway: {
     clientId: '',        // ← cole aqui o identificador gerado no passo 1
     ...
   }
   ```

   O restante dos campos (posição, cor, idioma, link da declaração) já está
   preenchido e não precisa ser alterado.

   **Ou, pelo script** (ele valida o código, grava no lugar certo e confere o
   carregador):

   ```bash
   node scripts/ativar-userway.mjs PTR1249toR
   ```

   Rodando sem argumento, o script mostra o estado atual da configuração.

5. **Publicar e testar.**
   Publique o site e abra `https://conexoes-polo1.vercel.app`. Confira:
   - o botão flutuante aparece no canto inferior direito;
   - o console do navegador não mostra aviso de "Account ID Mismatch";
   - no painel do UserWay, o domínio aparece como instalado e os recursos do
     plano contratado aparecem liberados;
   - o widget não cobre o botão do WhatsApp nem o avatar do VLibras.

## Plano gratuito × planos pagos

O UserWay possui um widget gratuito e planos pagos. A documentação oficial
informa que o widget gratuito **não tem foco em conformidade**.

| Item | Gratuito | Pro ($49/mês ou $490/ano) | Pro Plus ($119/mês ou $1.190/ano) | Ultimate ($249/mês ou $2.490/ano) | Medium ($1.490/ano) | Large (sob medida) |
| --- | --- | --- | --- | --- | --- | --- |
| Preço | US$ 0 | US$ 49/mês ou US$ 490/ano | US$ 119/mês ou US$ 1.190/ano | US$ 249/mês ou US$ 2.490/ano | US$ 1.490/ano | Sob consulta |
| Visitas por mês | — | até 100 mil | — | — | até 1 milhão | Sob consulta |
| Recursos de acessibilidade | ~12 | 50+ | 50+ | 50+ | 50+ | 50+ |
| Personalização pelo visitante | Sim | Sim | Sim | Sim | Sim | Sim |
| Leitor de tela integrado | Não | Sim | Sim | Sim | Sim | Sim |
| Remediação automática | Não | Sim | Sim | Sim | Sim | Sim |
| Contraste inteligente | Não | Sim | Sim | Sim | Sim | Sim |
| Monitoramento de páginas | Não | 10 páginas | 50 páginas | 100 páginas | — | — |
| Declaração de acessibilidade | Não | Sim | Sim | Sim | Sim | Sim |
| Suporte em caso de litígio | Não | Não | Não | Não | Sim (plano anual) | Sob consulta |
| Foco em conformidade (documentação oficial) | Não | Sim | Sim | Sim | Sim | Sim |

Observações sobre a tabela:

- **Recursos que só existem no plano pago:** leitor de tela integrado,
  remediação automática de problemas de acessibilidade, contraste inteligente,
  monitoramento contínuo de páginas, geração de declaração de acessibilidade e
  suporte jurídico em caso de litígio.
- O suporte a litígio é oferecido apenas nos **planos anuais** — por isso não
  aparece nos planos mensais de Pro, Pro Plus e Ultimate.
- A linha de foco em conformidade reflete o que a documentação oficial destaca:
  o widget gratuito "não tem foco em conformidade".
- Auditoria manual de acessibilidade e emissão de VPAT são serviços adicionais,
  cobrados à parte, **sem preço publicado**.
- Valores em dólares, conferidos em 2026. A cobrança é feita pelo UserWay,
  direto no cartão da instituição.

## O que fazer se a instituição contratar

Depois da contratação e da liberação do pagamento:

1. **Revisar a lista de recursos do plano.** Mesmo no Pro há recursos que não
   estão implementados no site. Leia a lista de recursos da conta e decida o que
   será usado pela equipe e o que será pelos visitantes.
2. **Verificar o que já foi resolvido no código.** Não é necessário implementar
   de novo o que o site já faz por conta própria:
   - link "Pular para o conteúdo principal" em todas as páginas;
   - foco sempre visível (`:focus-visible` com contorno de 3 px);
   - regiões (landmarks) de cabeçalho, navegação, conteúdo e rodapé;
   - anúncios de resultado de busca por `aria-live`;
   - filtros de período com `aria-pressed`;
   - contraste do bloco "Cursos" corrigido (de 1,7:1 para cerca de 7,9:1);
   - alvos de toque com no mínimo 24 px (referência WCAG 2.2);
   - marcação `<dl>` corrigida nos cards de curso.
   Esses itens são código do próprio site e não dependem do UserWay.
3. **Decidir sobre o painel nativo.** O painel próprio e o UserWay cobrem
   recursos parecidos (tamanho de texto, contraste, fonte de leitura, pausa de
   animações). Se a instituição preferir que o visitante use só o widget do
   UserWay, o painel nativo pode ser desligado — veja a seção
   "O que já foi feito no código".
4. **Atualizar a declaração de acessibilidade** (`declaracao-de-acessibilidade.html`)
   para mencionar o widget contratado e os recursos realmente disponíveis.
5. **Conferir a política de privacidade** da instituição, incluindo a menção
   a cookies de terceiros — veja `PRIVACIDADE-LGPD.md`.

## Limitações

- **O widget não corrige o código do site.** Ele ajusta a apresentação do
  conteúdo que já está no HTML. Problemas de HTML semântico, rótulos
  incorretos, ordem de leitura ruim ou imagens sem texto alternativo
  continuam existindo e precisam de correção no código ou em auditoria.
- **Não substitui auditoria de acessibilidade.** Uma auditoria manual (humana)
  e testes com pessoas usuárias continuam sendo necessários. O plano pago
  oferece monitoramento automático e auditoria como serviço adicional, mas
  isso não é o mesmo que validar o site com pessoas reais.
- **Cookies e dados de uso.** O widget roda em servidor de terceiros e pode
  gravar cookies e coletar dados de uso. A LGPD exige que a instituição informe
  esse uso aos visitantes — o site já tem o ponto de ligação
  (`statementUrl` / `statementText` na configuração), mas a institucionalização
  do aviso é responsabilidade da instituição.

## O que já foi feito no código para o widget não quebrar o site

- **Posição:** `position: 3` (canto inferior direito), de acordo com a
  documentação oficial. Tabelas com as oito posições possíveis estão nos
  comentários de `assets/js/site-config.js` e de `assets/js/userway.js`.
- **Cor:** `#0d4d70`, o tom azul do site.
- **Idioma:** `pt`, para que a interface do widget apareça em português.
- **Ícone:** `type: 1` (figura humana).
- **Tamanho:** `large`.
- **Link da declaração:** `statementText: 'Declaração de acessibilidade'` e
  `statementUrl: 'declaracao-de-acessibilidade.html'`, para que o botão de
  declaração apareça dentro do widget.
- **Carregamento assíncrono:** o script usa `async`, não bloqueia a
  renderização da página e, se o CDN do UserWay estiver fora do ar, o site
  continua funcionando normalmente.
- **Sem sobreposição:** o botão do WhatsApp fica 84 px acima da borda inferior
  direita, exatamente acima do widget, e o avatar do VLibras fica à esquerda.
- **Posicionamento junto ao VLibras:** o botão do VLibras é reposicionado por
  uma folha de estilo injetada dentro do shadow root do próprio widget, para
  que as duas ferramentas nunca se sobreponham.

## Verificação feita em navegador real

Com um `clientId` preenchido (código de teste, não de produção), a página foi
aberta em navegador de verdade e o comportamento observado foi:

- o navegador pede `https://cdn.userway.org/widget.js` ao CDN oficial, além do
  pacote de localização em português (`locales/pt.json`) e da folha de estilo do
  widget;
- o botão do widget aparece no **canto inferior direito**;
- o **painel nativo de acessibilidade** continua no cabeçalho — os dois não
  disputam o mesmo espaço;
- o botão do **WhatsApp** fica logo acima do widget, sem sobreposição;
- o **VLibras** aparece à esquerda, como planejado;
- nenhuma mensagem de erro do site; o widget não bloqueia a renderização.

Como a conta de teste não existe no painel do UserWay, a API de configurações
respondeu com erro 400 — esperado, e sem efeito sobre o site. Com a conta real
da instituição, o widget carrega as configurações do plano contratado.

## Plano gratuito: o que ele já resolve

O plano gratuito do UserWay (sem custo, sem cartão) traz cerca de **12
recursos** de acessibilidade — tamanho de texto, contraste, fonte de leitura
para dislexia, pausa de animações, entre outros. Ele **não** inclui leitor de
tela integrado, remediação automática, contraste inteligente nem monitoramento
de páginas, e a documentação oficial diz que **não tem foco em conformidade**.

Por isso o projeto já vem com um **painel nativo de acessibilidade**
(`assets/js/acessibilidade.js`), que cobre o mesmo terreno sem depender de
serviço de terceiros: tamanho do texto, espaçamento de linhas, letras e
palavras, fonte de leitura ampliada, modo de leitura, alto contraste,
destaque de links e redução de movimento. As duas ferramentas podem conviver
— e o site continua acessível mesmo que o UserWay seja desativado.

## Referências

- Código do widget e opções: <https://help.userway.org>
- Gerador de código: <https://userway.org/code/>
- Painel da conta: <https://manage.userway.org>
- Comparativo de planos: <https://userway.org/compare/>
