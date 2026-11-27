# Privacidade, cookies e LGPD

Documento para a coordenação do Conexões Polo 1.
Situação atual: **o site público não coleta dados pessoais de visitantes**.

---

## O que o site coleta

**Nada.** Em relação ao visitante anônimo, o site público:

- não pede nome, e-mail, telefone, CPF ou qualquer outro dado;
- não tem formulário de inscrição, cadastro ou contato que grave informações;
- não instala cookies de rastreamento, de publicidade ou de análise de
  audiência;
- não transmite a quantidade de visitas, o caminho percorrido ou o dispositivo
  a nenhum servidor próprio.

A única interação do visitante com o site é a busca no catálogo
(`index.html`). O termo digitado é processado **no próprio navegador**, para
filtrar a lista de cursos; nada é enviado a servidor nenhum.

O painel administrativo (`/admin/`) é outra história: ali o login é feito por
e-mail e senha через o Supabase Auth, e os dados cadastrados (cursos,
horários, categorias, professores) ficam guardados no banco do Supabase. Isso
não afeta o visitante do site público, mas a instituição precisa ter a
responsabilidade sobre essa base — vide a parte sobre o encarregado de dados.

## Armazenamento local (no navegador do visitante)

O site guarda algumas preferências **apenas no navegador de quem visita**, de
acesso local. Esses dados não são enviados para nenhum servidor, não saem do
aparelho e não identificam a pessoa.

| Chave no localStorage | O que guarda | Origem |
| --- | --- | --- |
| `conexoes-acessibilidade` | As preferências do painel de acessibilidade: tamanho do texto (1, 2 ou 3), espaçamento entre linhas, espaçamento entre letras e palavras, alto contraste, modo de leitura, movimento reduzido, links e botões destacados, fonte de leitura ampliada | `assets/js/acessibilidade.js` |
| `conexoes-polo1-images` | Endereços das imagens usadas na página (logo e fotos), para reaplicar o visual localmente | `app.js` |

### Como apagar esse armazenamento

- **Pelo painel do site:** botão "Restaurar padrões" no painel de
  acessibilidade — volta as preferências ao estado inicial, mas o registro
  continua existindo no navegador com os valores padrão.
- **Pela configuração do navegador:** em Chrome e Edge, `chrome://settings/content/all`
  → localizar o domínio `conexoes-polo1.vercel.app` → apagar os dados do
  site. No Firefox: `about:storage` → mesma operação. No Safari: *Ajustes →
  Privacidade → Gerenciar dados de sites*.
- **Pelo console do navegador (F12):**

  ```js
  localStorage.removeItem('conexoes-acessibilidade');
  localStorage.removeItem('conexoes-polo1-images');
  ```

## Serviços de terceiros em uso

Todos os scripts de terceiros são carregados de forma **assíncrona**: se algum
deles estiver indisponível, o site continua funcionando normalmente.

| Serviço | Finalidade | Dados / cookies | Base legal sugerida | Como desativar |
| --- | --- | --- | --- | --- |
| Supabase (`cdn.jsdelivr.net` + API do Supabase) | Banco de dados e autenticação; o site público apenas **lê** o catálogo de cursos | A "publishable key" é pública por projeto; na área administrativa há sessão de login do Supabase Auth | Execução de contrato e legítimo interesse (operação do serviço) | Não desativável — é a base técnica do site; o acesso anônimo é só de leitura |
| Cloudinary (`res.cloudinary.com`) | Hospedagem das imagens da instituição (logo e fotos) — **preexistente**, não introduzido por este trabalho | Requisições ao CDN (IP e user-agent visíveis ao fornecedor); o CDN pode gravar cookies próprios | Legítimo interesse (exibição do conteúdo) | Não desativável sem trocar as URLs das imagens |
| Google Fonts (`fonts.googleapis.com`) | Fonte Baloo 2 — usada **apenas** na página de detalhe do curso (`curso.html`) | Requisições ao Google (IP e user-agent); cookies do Google | Consentimento | Removendo a tag `<link>` de `curso.html` |
| VLibras (`vlibras.gov.br`, redireciona para o CDN do jsDelivr) | Avatar 3D que traduz o texto da página para Libras | O avatar processa o texto selecionado pelo visitante; o serviço pode gravar cookies próprios | Consentimento | `assets/js/site-config.js` → `vlibras.enabled = false` |
| UserWay (`cdn.userway.org`) | Widget de acessibilidade — **apenas carregado se a instituição configurar o Account ID** | Cookies próprios e coleta de dados de uso; hoje **não é carregado** | Consentimento | `assets/js/site-config.js` → `userway.clientId = ''` |
| WhatsApp (`wa.me`) | Atalho para o atendimento da unidade | **Link comum, sem script de terceiro e sem cookie**; abre o WhatsApp do visitante em outra aba | Não se aplica | Removendo o botão flutuante |

Observações:

- A chave pública do Supabase pode ser vista por qualquer visitante — é o
  comportamento previsto do modelo "publishable key". A chave secreta
  (service role) **não** está no site; ela vive somente nas Edge Functions do
  servidor.
- O botão do WhatsApp é um link comum. Ele não instala nada, não manda nada
  para servidor de terceiro e não grava cookies.

## O que não foi adicionado — e por quê

Nenhum serviço de análise, rastreamento ou publicidade foi instalado, por três
motivos:

1. **O site público não tem finalidade de marketing.** Ele apresenta cursos,
   horários e o endereço da unidade. Não há meta de conversão a medir.
2. **Dados de navegação de pessoas com deficiência são dados sensíveis.**
   Coleta de audiência sobre quem usa recurso de acessibilidade pode revelar
   informação sobre saúde, o que exige cuidado adicional e, na maioria dos
   casos, consentimento.
3. **Menos terceiros, menos cookies.** Cada serviço externo é uma porta de
   entrada para o navegador do visitante. Com menos integrações, menos
   exposição e menos trabalho de manutenção.

Se a instituição quiser, no futuro, medir o alcance do site (por exemplo, com
uma ferramenta de análise sem cookies), isso deve ser decidido com o
encarregado de dados e não por conta própria no código, e precisa constar no
aviso de privacidade.

## Recomendações para o aviso de privacidade da instituição

O site já está pronto no que depende do código; falta a parte jurídica. Para o
aviso de privacidade (que pode ser uma página nova, por exemplo
`privacidade.html`, ou uma seção no rodapé), sugiro que conste:

1. **Identificação do controlador**: Conexões Polo 1, unidade de Itapetininga –
   SP, com endereço e canal de contato (WhatsApp da unidade).
2. **Encarregado de dados (DPO)**: nome, e-mail e canal de atendimento — a
   ANPD exige um encarregado designado e publicamente identificável.
3. **Dados dos visitantes**: a informação de que o site público não coleta
   dados pessoais e que o único armazenamento é local, no navegador, na chave
   `conexoes-acessibilidade`.
4. **Serviços de terceiros**: a tabela desta página, com finalidade, tipos de
   cookie e como recusar.
5. **Base legal** para cada cookies de terceiros (a tabela sugere as bases;
   a escolha final é da instituição).
6. **Direitos do titular**: confirmação de tratamento, acesso, correção,
   anonimização/bloqueio/eliminação de dados, portabilidade, informação sobre
   compartilhamento e revogação do consentimento — e o canal para exercer
   esses direitos.
7. **Alterações**: como a instituição avisa sobre mudanças neste aviso.
8. **Observação específica**: o VLibras é um serviço do Governo Federal e o
   UserWay, se ativado, é de terceiros — nesses casos, quem responde ao
   titular é a instituição, mesmo sem relação contratual com o fornecedor.

Para publicar um aviso de privacidade em página própria, o padrão do site é o
mesmo dos demais documentos: uma página em `index.html`-style com `lang="pt-BR"`,
link no rodapé e, se for o caso, entrada no menu.

## Como mudar ou remover o UserWay

O UserWay está **integrado e inativo**: o código está pronto, mas o widget só
é carregado quando existe um identificador de conta válido.

| Situação | O que fazer em `assets/js/site-config.js` |
| --- | --- |
| Manter desativado (situação atual) | `userway.clientId = ''` — nada é carregado |
| Ativar com a conta institucional | `userway.clientId = '<identificador gerado em userway.org/code>'` |
| Remover de vez | Apagar o bloco `userway` e a tag `<script src="assets/js/userway.js">` das páginas |

Enquanto o `clientId` estiver vazio, o site não carrega o script em nenhuma
página — nem em produção. Detalhes em `USERWAY.md`.

## O que fazer se um serviço de terceiros estiver indisponível

Nada quebra. Os scripts são assíncronos e os erros são tratados:

| Serviço fora do ar | Consequência para o visitante | Ação sugerida |
| --- | --- | --- |
| VLibras | O botão do avatar não aparece. Todo o conteúdo do site continua legível em texto | Nenhuma ação imediata. Se persistir, avisar a equipe técnica e verificar o status do serviço em `vlibras.gov.br` |
| UserWay | O widget não aparece. O painel de acessibilidade nativo continua disponível no cabeçalho | Nenhuma ação imediata; o painel próprio cobre tamanho de texto, contraste e demais preferências |
| Supabase / CDN do jsDelivr | O catálogo de cursos não carrega; a página principal continua abrindo | Verificar o status do Supabase e se a tag do CDN está correta no `index.html` |
| Cloudinary (imagens) | Logotipo e fotos não aparecem; o texto continua legível | Verificar a disponibilidade do CDN do Cloudinary |
| Google Fonts | Na página de detalhe do curso, a fonte cai para a do sistema — o layout continua correto | Nenhuma ação; o site foi construído para funcionar sem a fonte |

Observação: o painel de acessibilidade nativo é a garantia de que o visitante
não fica sem ajustes de leitura caso qualquer serviço de terceiros falhe.
