# Relatório — CMS, Parte 1: `oficinas` como fonte do catálogo

Data: 07/12/2026

## O que esta parte resolve
1. O curso passa a existir no site por estar em `oficinas`, não por ter horário.
2. Acaba o fallback silencioso: a lista fixa de ~70 horários foi removida.
3. Acabam as regras fixas por nome (`BOOKING_WORKSHOPS`, `isBookingWorkshop`, `STATUS_OVERRIDES`).
4. Cada falha de carregamento mostra uma mensagem própria.

## Arquivos
| Arquivo | O que mudou |
|---|---|
| `supabase/migrations/20260201000000_cms_colunas_oficinas.sql` | NOVO. Colunas de conteúdo em `oficinas`, `exige_agendamento`, cadastro de Violino/Informática/Flauta se faltarem, cópia dos textos de `curso-conteudo.js` para o banco (sem sobrescrever o que já estiver preenchido). |
| `dados.js` | Reescrito: `buscarCatalogo()` (oficinas + horarios, agrupados por `oficina_id`), `classificarErro()`, estados, sem lista local. |
| `app.js` | Usa `buscarCatalogo()`; curso sem horário aparece com a mensagem; a seção "Oficinas com agendamento" vem do banco; mensagens por estado. |
| `curso.js` | Acha o curso por slug em `oficinas`; sem horário mostra a mensagem; falha ≠ "não encontrado". |
| `index.html` / `styles.css` | Elemento `#catalog-message`; estilo `.curso-aviso`. |
| `scripts/testar-catalogo.mjs`, `scripts/testar-catalogo-dom.mjs` | NOVOS testes automatizados. |

## Estados de carregamento
`ok`, `vazio`, `conexao`, `permissao`, `migracao` (migration não aplicada), `consulta`.

## Testes executados (sandbox, Supabase FALSO)
- `node scripts/testar-catalogo.mjs`: 37/37 passaram.
- `node scripts/testar-catalogo-dom.mjs` (jsdom): 15/15 passaram.
  Cobre curso sem horário no catálogo e filtro de período, seção de agendamento vinda do banco, mensagens de cada falha, página por slug com e sem horário, slug inexistente.

## NÃO verificado (depende de você ou de partes futuras)
- A migration NÃO foi executada em nenhum banco. Não havia PostgreSQL disponível para validar a sintaxe; revisei à mão.
- Nada foi testado contra o Supabase real nem no navegador real.
- Realtime não foi testado (o Supabase falso não tem `channel`; o código antigo foi mantido).

## O que depende de execução manual
1. Supabase → SQL Editor → rodar `20260201000000_cms_colunas_oficinas.sql`. Se `oficinas` tiver outra coluna `NOT NULL` sem valor padrão, o `insert` de Violino/Informática/Flauta vai falhar: me mande o erro.
2. Conferir com a consulta do fim do arquivo.
3. Publicar o site na Vercel (push no GitHub).
**Ordem:** aplique a migration ANTES de publicar o site. Com o site novo e o banco antigo, o catálogo mostra "O banco de dados ainda não foi atualizado".

## Limitações conhecidas desta parte
- Flauta é criada SEM categoria (não inventei); defina no painel.
- O painel ainda NÃO edita os campos novos nem `exige_agendamento` (Parte 2).
- Os cartões ainda são um por horário; viram um por curso na Parte 3.
- Violino/Informática/Flauta continuam na seção separada, sem "Saiba mais" (Parte 3).
- `curso-conteudo.js` ainda completa textos faltantes, e as imagens e cores do template continuam nele (as 4 imagens são SVG, formato fora da lista permitida para o Storage: decidir na Parte 2).
- O WhatsApp da seção usa a configuração central; a mensagem do adendo vem na Parte 3.
