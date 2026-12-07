# Relatório — CMS, Parte 2: painel com campos novos, imagens e agendamento

Data: 07/12/2026

## O que esta parte resolve

1. O painel passa a editar **todo** o conteúdo do curso — inclusive os campos que
   antes só existiam no código (`publico_alvo`, `faixa_etaria`, `diferencial`,
   `o_que_levar`, `objetivos`, `orientacoes`, `descricao_curta`, cores do tema).
2. A imagem do curso entra pelo painel: enviar, pré-visualizar, trocar e remover,
   sem sair do navegador e sem `SERVICE_ROLE` no cliente.
3. `exige_agendamento` vira um campo do formulário (Sim/Não), sem mexer em código.
4. Três bugs que impediam o painel de funcionar em produção foram corrigidos:
   - o banco recusava os rótulos de status usados pelo painel (`dia_semana`,
     `status`, `hora_fim`), então **criar horário pelo painel estava quebrado**;
   - a confirmação de senha derrubava a sessão do administrador (logout do GoTrue);
   - arquivar um curso e reativá-lo não trazia as turmas de volta.

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `supabase/migrations/20260201000100_cms_campos_e_admin_operacoes.sql` | NOVO. Colunas novas em `oficinas` (`objetivos`, `orientacoes`, `cor_destaque`, `cor_periodo`, `cor_vagas`, `cor_vagas_destaque`), `horarios.faixa_etaria`; `admin_executar` aceita os campos novos em `criar_curso`/`atualizar_curso`, com tamanho máximo conferido **no servidor**, texto vazio = `null`, cor no formato `#rrggbb` e caminho de imagem `cursos/<pasta>/<arquivo>.<ext>`; a auditoria aceita `motivo`. |
| `supabase/migrations/20260201000200_cms_status_e_dia.sql` | NOVO. Corrige as restrições que impediam o painel de salvar horários: `dia_semana` passa a 0=domingo … 6=sábado (antes só acceptava 2..6, o que bloqueava segunda-feira), `status` passa a aceitar os 5 rótulos em português que o painel usa, e `hora_fim >= hora_inicio` (a turma "10h45", sem término, passa a ser aceita). |
| `supabase/migrations/20260201000300_storage_catalogo_cursos.sql` | NOVO. Bucket público `catalogo-cursos` (5 MB, `image/jpeg`, `image/png`, `image/webp`) com policy **apenas de SELECT**. Não há policy de escrita: nobody grava no bucket pelo navegador. |
| `supabase/functions/admin-midia/index.ts` | NOVO. Edge Function de mídia: confere o token e o papel, exige a senha do administrador, valida tamanho e **assinatura do arquivo (magic bytes)**, grava em `cursos/<id>/<uuid>.<ext>`, atualiza o registro e **só então** apaga a imagem anterior; se a gravação do registro falhar, o arquivo novo é removido (não sobra órfão). |
| `supabase/functions/admin-ops/index.ts` | Corrigido: o `logout` que derrubava a sessão do administrador foi removido (a sessão de conferência morre sozinha); e erros que chegam sem `hint` (por exemplo `23505`, nome repetido) agora viram mensagem clara em vez de "Não foi possível concluir a operação". |
| `admin/cursos.html` | Formulário reorganizado em 4 grupos: informações principais, conteúdo, informações complementares e cores do tema. Inclui radio Sim/Não para agendamento, campo de texto alternativo, miniatura atual e pré-visualização do arquivo escolhido. |
| `admin/js/pages/cursos.js` | Lógica do formulário: montagem, envio, troca de imagem, remoção, listagem com miniatura e contagem de horários ativos. |
| `admin/js/api.js` | `listarCursos` traz os campos novos, a contagem de horários ativos e a URL pública da imagem; `enviarImagem`/`removerImagem` talking com a Edge Function. |
| `admin/css/admin.css` | Estilos dos grupos do formulário, da miniatura e da pré-visualização. |
| `scripts/migrar-imagens-curso.mjs` | NOVO. Converte os 4 SVG de `assets/cursos/` em PNG (900×506), otimiza e envia ao bucket em `cursos/<id>/<slug>.png`, grava `imagem_path` e confere a URL pública. Os SVG originais **foram preservados**. |
| `vercel.json` | CSP de `/admin/*` liberando `img-src 'self' https://*.supabase.co data: blob:` (a miniatura e a pré-visualização vêm do Storage). |
| `supabase/APLICAR-MIGRATIONS.sql`, `supabase/APLICAR-TUDO.sql` | Regenerados com as 9 migrations (a parte do primeiro administrador foi preservada). |

## O que foi aplicado em produção

| Item | Estado |
|---|---|
| Migrations `20260201000000` … `20260201000500` | **Aplicadas** (HTTP 201 na Management API). |
| Bucket `catalogo-cursos` | **Criado**, público para leitura, sem escrita. |
| `admin-midia` | **Publicada** (ACTIVE). |
| `admin-ops` | **Republicada** com a correção de sessão e as mensagens por código. |
| 4 imagens (Alongamento, Capoeira, Jazz intermediário, Tênis de mesa) | **Convertidas para PNG e enviadas** (228–285 KB cada), todas respondendo 200. |

## Testado (de verdade, contra o Supabase de produção)

`node scripts/testar-cms-integracao.mjs` — **46/46**:

- criar curso pelo painel (com e sem categoria), com todos os campos novos;
- descrição curta/completa, público-alvo, faixa etária, objetivos, diferencial,
  o que levar, orientações e cores gravados e lidos pela API pública;
- enviar imagem pelo painel, gravar o caminho (não Base64) e ver a imagem pela
  URL pública;
- **criar horário (estava quebrado) e vê-lo na leitura pública**;
- editar nome, categoria e descrição; trocar a imagem e conferir que a anterior
  saiu do bucket;
- nome repetido: o banco recusa (409) e o painel recebe uma mensagem clara;
- curso com agendamento publicado com `exige_agendamento = true`;
- arquivar → some do site público; reativar → volta (com as turmas);
- **segurança**: visitante não cria nem altera curso (REST), não grava no bucket
  (403), não chama a Edge Function de escrita (401); sem senha e com senha errada
  a operação é recusada;
- limpeza: a conta e o curso de teste são removidos no fim (conferido: sobrou
  zero registro `ZZ-TESTE*`).

## NÃO verificado

- **O painel não foi aberto no navegador.** As operações foram exercitadas pela
  mesma API que o painel usa (Edge Function + `admin_executar`), mas o formulário
  em si (pré-visualização, miniatura, ergonomia do agrupamento) só foi conferido
  por leitura de código.
- **A confirmação de senha dentro do painel** não foi testada com um navegador
  real (a parte do servidor foi testada: senha errada e senha ausente são
  recusadas).
- A auditoria (`admin_auditoria`) foi conferida por leitura do código; não há
  teste automatizado que leia a trilha de auditoria.
- O editor (papel `editor`) gerenciando conteúdo **sem** poder de conta
  administrativa não foi exercitado de ponta a ponta (a checagem de papel no
  servidor existe e é a mesma de antes).

## Depende de execução manual

1. Abrir o painel com uma conta de administrador e cadastrar um curso de ponta a
   ponta (imagem, descrição, cores, agendamento) — é o critério final de aceite.
2. Conferir a trilha de auditoria em **Supabase → Authentication → Audit Log**
   depois de uma alteração.
3. Definir a **categoria da Flauta** (hoje está sem categoria; o painel permite
   definir). Enquanto isso ela aparece agrupada com as outras atividades.
4. Conferir o texto de **objetivos/orientações de Violino, Informática e Flauta**:
   não há conteúdo editorial para esses três, e nada foi inventado.

## Limitações conhecidas desta parte

- O upload pelo painel aceita no máximo 5 MB e os formatos JPG/PNG/WEBP; SVG não
  entra (os 4 SVG do site antigo foram convertidos para PNG).
- Trocar a imagem apaga a anterior depois de confirmar o registro; se a exclusão
  do arquivo falhar, o arquivo antigo **fica** no bucket (não quebra o site, mas
  ocupa espaço).
- A chave de serviço (`SERVICE_ROLE`) nunca vai para o navegador: a gravação no
  Storage acontece só na Edge Function.
