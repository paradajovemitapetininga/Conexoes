# Publicação do CMS — ordem, comandos e conferência

Este guia vale para **qualquer ambiente novo** (um projeto Supabase novo, uma
conta nova na Vercel). O banco, as Edge Functions e o bucket já estão prontos
no projeto de produção; os comandos abaixo servem para reproduzir o ambiente
ou para publicar as próximas alterações.

## Ordem obrigatória

**1. Migrations → 2. Edge Functions → 3. Bucket → 4. Site.**

Se o site novo for publicado antes das migrations, o catálogo público mostra
"O banco de dados ainda não foi atualizado". Se o bucket não existir, as
imagens não aparecem. Se as Edge Functions não existirem, o painel não salva
nada (o botão de imagem e as operações administrativas dependem delas).

## 1. Migrations

As migrations ficam em `supabase/migrations/` e são **incrementais e
idempotentes** — podem ser aplicadas em ordem, uma vez cada.

| Arquivo | O que faz |
|---|---|
| `20260101000000_admin_papeis_auditoria.sql` | Papéis (administrador/editor/leitor) e trilha de auditoria. |
| `20260101000100_colunas_e_slug.sql` | Colunas de conteúdo do curso e slug automático. |
| `20260101000200_rls_publica_e_admin.sql` | Políticas de leitura pública e de escrita restrita. |
| `20260101000300_admin_operacoes.sql` | `admin_executar`: as operações administrativas. |
| `20260201000000_cms_colunas_oficinas.sql` | Colunas do CMS em `oficinas`, `exige_agendamento`, cursos que faltavam. |
| `20260201000100_cms_campos_e_admin_operacoes.sql` | Campos novos (objetivos, orientações, cores, faixa etária) e `admin_executar` ampliado. |
| `20260201000200_cms_status_e_dia.sql` | Correção das restrições de `status`, `dia_semana` e `hora_fim`. |
| `20260201000300_storage_catalogo_cursos.sql` | Bucket `catalogo-cursos` (público só para leitura). |
| `20260201000400_cms_semente_catalogo.sql` | Semente: 3 categorias, 15 professores, 32 cursos e 66 horários. |
| `20260201000500_cms_reativar_curso.sql` | Reativar um curso traz as turmas de volta. |

Duas formas de aplicar:

**a) Pelo painel (mais simples)** — Supabase → SQL Editor → abrir cada arquivo,
colar e **Run**, na ordem da tabela. Ao fim, confira o SQL de conferência que
está no fim de `supabase/APLICAR-TUDO.sql`.

**b) Pela CLI** (precisa de `SUPABASE_ACCESS_TOKEN` no ambiente):

```bash
npm i -g supabase          # se a CLI não estiver instalada
supabase link --project-ref cuameefomltdijuygzoy
supabase db push           # aplica as migrations que faltam
```

`supabase/APLICAR-MIGRATIONS.sql` e `supabase/APLICAR-TUDO.sql` são o mesmo
conjunto em um arquivo só, para quem prefere colar tudo de uma vez.

## 2. Edge Functions

```bash
supabase functions deploy admin-ops   --project-ref cuameefomltdijuygzoy --yes
supabase functions deploy admin-midia --project-ref cuameefomltdijuygzoy --yes
```

`admin-midia` é a que envia/remove imagens; `admin-ops` faz as demais
operações. As duas exigem o token do administrador e a confirmação de senha.
A chave de serviço fica **no servidor** (a plataforma injeta
`SUPABASE_SERVICE_ROLE_KEY`); ela nunca vai para o navegador nem para o
repositório.

## 3. Bucket

O bucket é criado pela migration `20260201000300_storage_catalogo_cursos.sql`
(já aplicada em produção). Para conferir:

```bash
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/cuameefomltdijuygzoy/storage/buckets" \
  | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).map(b=>b.name+' publico='+b.public).join('\n')))"
```

O bucket precisa ser **público para leitura** e **sem nenhuma policy de
escrita**: quem escreve é a Edge Function, com a chave de serviço.

Para enviar as imagens do site antigo para o bucket:

```bash
export SUPABASE_SERVICE_ROLE_KEY="..."   # nunca versionar
export SUPABASE_PROJECT_REF=cuameefomltdijuygzoy
node scripts/migrar-imagens-curso.mjs
```

## 4. Publicar o site

O site é estático: a pasta raiz do repositório é o que vai para a Vercel.

**Caminho recomendado (histórico limpo):** branch → Pull Request → merge em
`main` → a Vercel publica sozinha (deploy automático ligado ao repositório).

```bash
git checkout -b feat/minha-mudanca
git add -A && git commit -m "descrição"
git push origin feat/minha-mudanca
# abrir o PR no GitHub e mergear por ele
```

**Caminho direto (só para quem já tem o vínculo da Vercel configurado):**

```bash
npm i -g vercel
vercel link
vercel --prod
```

Depois do deploy, confira:

1. a página inicial lista os cursos (o catálogo vem do banco);
2. uma página de curso abre e mostra a grade de horários;
3. um curso com agendamento (Violino, Informática, Flauta) mostra o botão do
   WhatsApp;
4. o painel (`/admin/`) abre e uma conta de administrador entra.

## Testes

| Script | O que cobre | Precisa de |
|---|---|---|
| `node scripts/testar-catalogo.mjs` | camada de dados (Supabase falso) | nada |
| `node scripts/testar-catalogo-dom.mjs` | tela (jsdom) | `npm i --no-save jsdom` |
| `node scripts/testar-cms-integracao.mjs` | integração real (cria e apaga curso e conta de teste) | `SUPABASE_ACCESS_TOKEN` |
| `node scripts/testar-realtime.mjs` | atualização automática real | `SUPABASE_ACCESS_TOKEN` e `npm i --no-save @supabase/supabase-js` |
| `node scripts/testar-navegador.mjs` | navegador real (Playwright/Chromium) | `npm i --no-save playwright` |

Nenhum teste apaga registro real: os que precisam escrever usam o nome
`ZZ-TESTE*` / `ZZ-REALTIME*` e removem tudo no fim.

## Variáveis de ambiente

| Variável | Para quê | Onde está |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | gerenciar o projeto (aplicar migration, deploy de função, criar conta de teste) | **fora do repositório** |
| `SUPABASE_SERVICE_ROLE_KEY` | gravar no Storage (migrar imagens) | **fora do repositório** |
| `SUPABASE_PUBLISHABLE_KEY` | chave pública, a mesma do site | `assets/js/site-config.js` e `admin/js/config.js` (pública por projeto) |
| `SUPABASE_PROJECT_REF` | projeto alvo (padrão `cuameefomltdijuygzoy`) | opcional |

A chave de serviço **nunca** deve entrar no navegador nem no Git.
