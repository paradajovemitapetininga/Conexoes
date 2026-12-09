# Painel administrativo — Conexões Polo 1

Front-end do painel administrativo do site **Conexões Polo 1** (centro comunitário de
Itapetininga/SP). O painel cuida do catálogo de cursos, horários, categorias e
professores, do histórico de alterações e do cadastro de acessos.

Tecnologia: **HTML5 + CSS3 + JavaScript puro (vanilla)**. Sem frameworks, sem
bundler, sem `npm install` e sem etapa de build. Tudo o que o navegador
precisa está nos próprios arquivos desta pasta.

---

## 1. Como rodar localmente

O painel precisa ser servido por HTTP (o SDK do Supabase não funciona em
`file://`). Qualquer servidor estático serve:

```bash
cd /workspace/entrega          # a pasta que contém admin/
python3 -m http.server 8000   # ou: npx serve .  |  php -S localhost:8000
```

Depois abra:

- painel inicial: <http://localhost:8000/admin/>
- login: <http://localhost:8000/admin/login.html>

O painel espera ser publicado no caminho **`/admin/`** do site (é de lá que a
barra de navegação e o botão “Voltar para o site” fazem referência).

> O SDK do `supabase-js` vem do CDN (`cdn.jsdelivr.net`). Em ambientes sem
> internet, baixe o arquivo `supabase.min.js` e troque a tag `<script>` nas
> páginas por um caminho local.

## 2. Configuração

As credenciais públicas ficam em **`js/config.js`**:

```js
const SUPABASE_URL = "https://cuameefomltdijuygzoy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu";
```

A `SUPABASE_ANON_KEY` é a chave *publishable* do projeto: ela pode ficar no
navegador (só concede leitura pública e acesso ao RLS). **A `service_role key`
nunca aparece aqui nem em qualquer outro arquivo do painel** — as escritas
passam pelas Edge Functions `admin-ops` e `admin-usuarios`, que rodam no
servidor do Supabase.

Antes de usar o painel, é preciso ter no Supabase:

1. as migrations aplicadas (`supabase/migrations/`): colunas, RLS, auditoria e
   a função `admin_executar`;
2. as Edge Functions `admin-ops` e `admin-usuarios` publicadas;
3. pelo menos um usuário com `app_metadata.papel` = `administrador`
   (o primeiro administrador pode ser criado pelo bootstrap da função, usando o
   segredo `ADMIN_SETUP_TOKEN`).

## 3. Estrutura

```
admin/
├── login.html            entrada no painel (sem guarda de sessão)
├── index.html            painel inicial: indicadores e últimas alterações
├── cursos.html           cursos (busca, filtros, slug, arquivar/excluir)
├── horarios.html         horários agrupados por curso
├── categorias.html       categorias
├── professores.html      professores
├── mural.html            mural digital (tela de comunicados)
├── historico.html        auditoria (paginação, filtros, antes/depois)
├── administradores.html   acessos ao painel (só administrador)
├── css/admin.css         folha de estilo do painel
├── css/mural.css         folha de estilo do mural (tela própria)
└── js/
    ├── config.js           URL e chave pública do Supabase
    ├── supabaseClient.js   cria o client único (window.supabaseClient)
    ├── authService.js      login/sessão + regras de papel
    ├── diagnostico.js       registro de diagnóstico (sem segredos)
    ├── guard.js            proteção das páginas (redireciona e esconde o body)
    ├── api.js              leituras (PostgREST) e escritas (Edge Functions)
    ├── ui.js               utilidades de DOM, formatação e diálogos
    ├── confirmarSenha.js   diálogo de confirmação de senha
    └── pages/*.js          um script por página
```

Os scripts são *scripts clássicos* (sem `import`/`export`), carregados na
ordem: `config` → `supabaseClient` → `authService` → `diagnostico` → `guard`
no `<head>` e `ui` → `api` → `confirmarSenha` → `pages/<página>` no fim do
`<body>`.

### Gerenciador do mural (`mural.html`)

A página usa o layout compartilhado do CMS e a folha própria `css/mural.css`.
Ela lista comunicados do Supabase com busca e filtros por categoria e situação.
O formulário cria e edita publicações com resumo, conteúdo, classificação,
datas de publicação e expiração, destaque e ordem de exibição. Há prévia antes
de salvar.

Rascunho, publicado e arquivado são estados persistidos em
`mural_publicacoes`. As ações de criar, editar, publicar, despublicar, arquivar
e excluir passam por `api.executar()` → `admin-ops` → `admin_executar()` e pedem
confirmação de senha. O servidor valida o papel, consome um token de uso único
e registra as alterações na auditoria. O guard e o menu restringem o
gerenciador a editores e administradores.

### Mural público (`index.html`)

A seção `#mural-digital` fica entre `#sobre` e `#cursos`. Seus estilos e lógica
estão em `assets/css/mural-publico.css` e `assets/js/mural-publico.js`. O site
reutiliza o cliente Supabase existente, apresenta apenas publicações válidas e
publicadas, oferece filtros, destaques e leitura integral, e recarrega dados
por Realtime. Não há lista fictícia de reserva. A interface tem layout
responsivo, foco visível e respeito a `prefers-reduced-motion`.

Para colocar a integração no ar, aplique a migration
`20261209000000_mural_publicacoes.sql` e publique a versão atualizada de
`supabase/functions/admin-ops/index.ts`, além dos arquivos do site. Veja
`docs/RELATORIO-MURAL-DIGITAL.md` e `docs/INSTALACAO.md`.

### Diagnóstico

O `diagnostico.js` registra o que aconteceu em cada login e em cada
validação de sessão, **sem expor segredos** (senha, token e chave são
substituídos por `[oculto]`). Para consultar:

```js
diagnostico.resumo()   // histórico da sessão, pronto para colar num chamado
diagnostico.limpar()   // apaga o histórico
```

O código real do erro do Supabase Auth (`invalid_credentials`,
`email_not_confirmed`, falha de rede…) fica no `console` com o prefixo
`[diagnostico]`. Ver `docs/LOGIN-ADMINISTRATIVO.md`.

## 4. Papéis

O papel vem de `user.app_metadata.papel` (gravado **só pelo servidor**):

| Chave em `app_metadata.papel` | Rótulo na tela | Acesso |
| --- | --- | --- |
| `administrador` | Administrador | Catálogo, exclusões, indicadores, histórico e `administradores.html` (Acessos) |
| `editor` | Operador | Criar/editar/arquivar/reativar catálogo, indicadores e `historico.html`; sem exclusões nem Acessos |
| `leitor` | Usuário | Consulta das listas; sem ações, indicadores, histórico nem Acessos |

O `guard.js` cuida disso:

- sem sessão salva → `login.html?redirect=<página>` sem consultar a rede;
- **sem papel válido** em `app_metadata` → encerra a sessão local e vai a
  `login.html?motivo=sem-permissao`;
- papel insuficiente para a página → vai ao login com `motivo=sem-permissao`;
  o destino pós-login é validado de novo e, se não permitido, cai em `index.html`;
- falha de rede na validação → mantém a navegação com o usuário da sessão local;
- sessão encerrada em outra aba → volta ao login com aviso;
- o `<body>` fica invisível (`html[data-auth="required"]`) até a sessão ser
  validada, para não piscar conteúdo protegido.

## 5. Confirmação de senha

Toda alteração (criar, editar, arquivar, reativar e excluir) de curso,
horário, categoria ou professor passa por `js/confirmarSenha.js`:

- `<dialog>` nativo, com foco preso dentro dele;
- foco inicial no campo de senha (`type="password"`, `autocomplete="current-password"`);
- `Esc` cancela e limpa o campo;
- o botão entra em estado de carregamento durante o envio;
- em caso de erro o diálogo **continua aberto** e a mensagem do servidor
  aparece ao lado do campo (`aria-invalid` + `role="alert"`);
- a senha é enviada **uma vez** por HTTPS para a Edge Function `admin-ops` e
  nunca é gravada em `localStorage`, `sessionStorage`, cookie ou log;
- ao fechar, o foco volta para o botão que abriu o diálogo.

No servidor a senha é conferida pelo GoTrue e trocada por um token de uso
único (válido por 5 minutos) que é consumido dentro de `admin_executar`.

## 6. Acessibilidade

O painel foi construído para passar no axe-core (WCAG 2.2 AA):

- link “Pular para o conteúdo” como primeiro elemento focável de cada página;
- `<label for>` em todos os campos, dica “obrigatório” visível, erros com
  `aria-describedby` + `aria-invalid="true"` e `role="alert"`;
- tabelas com `<caption>`, `<th scope="col">` e `<th scope="row">` na coluna do nome;
- regiões vivas (`role="status"`) para “X registros encontrados” e para o
  resultado das ações; `role="alert"` para os erros;
- foco visível em todos os elementos (contorno de 2px com deslocamento);
- alvos de clique com no mínimo 24×24 px, texto do corpo a partir de 16px e
  entrelinha 1,5;
- contraste ≥ 4,5:1 no texto e ≥ 3:1 nas bordas de controles;
- `prefers-reduced-motion` desliga transições e rolagem suave;
- a navegação por teclado é completa (inclusive o diálogo de confirmação).

## 7. Limitações conhecidas

- O painel **não cria** dados: ele mostra o que o banco devolve e apresenta
  estados vazios claros quando não há registros.
- `admin_indicadores` e `admin_auditoria` só podem ser lidos por
  administrador/editor (RLS). Para o papel `leitor` o painel mostra “—” nos
  indicadores e um aviso explicando a restrição.
- A Edge Function `admin-usuarios` não recebe a senha do administrador (ela já
  exige sessão com papel de administrador). Por isso, em `administradores.html` a
  confirmação de exclusão é a confirmação simples, **sem reautenticação** —
  diferente das demais páginas.
- O `slug` do curso é gerado pelo servidor e não pode ser editado pelo painel
  (por isso ele é exibido em modo somente leitura, com botão de cópia).
- A exclusão de um curso exige que ele não tenha horários; a exclusão de um
  professor exige que ele não esteja ligado a horários — o painel apenas
  mostra a mensagem do servidor.
