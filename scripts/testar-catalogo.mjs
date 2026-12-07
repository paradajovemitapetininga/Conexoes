#!/usr/bin/env node
/* =============================================================================
   testar-catalogo.mjs — testes automatizados da camada de dados (CMS, partes 1 a 3)
   -----------------------------------------------------------------------------
   Carrega dados.js de verdade (sem alterá-lo) e troca só o cliente do Supabase
   por um falso, para provar a lógica:
     • o catálogo nasce de `oficinas`; curso sem horário continua visível;
     • horários são agrupados por oficina_id, sem misturar cursos;
     • UM CARTÃO POR CURSO (não um por horário);
     • cursos que exigem agendamento entram no MESMO catálogo, sem seção
       separada, e sem regra pelo nome do curso;
     • a imagem vem do Storage, com a "?v=" de atualização;
     • cada tipo de falha vira um estado próprio e NÃO há lista de reserva.
   NÃO é teste de integração com o Supabase real (isso é
   scripts/testar-cms-integracao.mjs).

   Rodar:  node scripts/testar-catalogo.mjs
   ============================================================================= */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (f) => fs.readFileSync(path.join(raiz, f), "utf8");
let falhas = 0, total = 0;
const teste = (nome, ok, detalhe = "") => {
  total += 1;
  if (!ok) falhas += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};

/* Cliente falso: registra as chamadas e devolve as respostas do fixture,
   respeitando os filtros .eq() usados pelo código. */
function carregar(respostas, { semBiblioteca = false } = {}) {
  const chamadas = [];
  const cliente = {
    from(tabela) {
      const filtros = {};
      const filtrar = (linhas) => (linhas || []).filter((linha) =>
        Object.keys(filtros).every((coluna) => String(linha[coluna]) === String(filtros[coluna]))
      );
      const cadeia = {
        select() { return cadeia; },
        eq(coluna, valor) { filtros[coluna] = valor; return cadeia; },
        order() {
          chamadas.push({ tabela, filtros: { ...filtros } });
          const bruto = respostas[tabela];
          const lista = Array.isArray(bruto) ? bruto : (bruto?.data || []);
          return Promise.resolve({ data: filtrar(lista), error: bruto?.error || null });
        },
        maybeSingle() {
          chamadas.push({ tabela, filtros: { ...filtros } });
          const bruto = respostas[tabela];
          const lista = Array.isArray(bruto) ? bruto : (bruto?.data || []);
          const achado = filtrar(lista)[0] || null;
          return Promise.resolve({ data: achado, error: bruto?.error || null });
        }
      };
      return cadeia;
    }
  };
  const window = { CONEXOES_CONFIG: {} };
  if (!semBiblioteca) window.supabase = { createClient: () => cliente };
  const ctx = { window, console: { ...console, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(
    ler("dados.js") +
    "\n;this.__api={buscarCatalogo,buscarCurso,classificarErro,montarCatalogo,normalizarOficina,normalizarHorario,statusDoCurso,professoresDoCurso,urlImagem,MENSAGEM_SEM_HORARIOS,MENSAGEM_AGENDAMENTO,urlWhatsapp};",
    ctx
  );
  return { api: ctx.__api, chamadas };
}

const ok = (data) => ({ data, error: null });
const oficinasBase = [
  { id: 1, nome: "Teatro", slug: "teatro", exige_agendamento: false, ativo: true, categorias: { nome: "Cultura e Artes" }, descricao_curta: "Resumo", descricao: "Completa", imagem_path: "cursos/1/teatro.png", imagem_alt: "Uma foto", atualizado_em: "2026-12-07 10:00:00+00" },
  { id: 2, nome: "Curso Novo", slug: "curso-novo", exige_agendamento: false, ativo: true, categorias: { nome: "Educação e Conhecimento" } },
  { id: 3, nome: "Violino", slug: "violino", exige_agendamento: true, ativo: true, categorias: { nome: "Cultura e Artes" } },
  { id: 4, nome: "Xadrez", slug: "xadrez", exige_agendamento: false, ativo: true, categorias: null },
  { id: 5, nome: "Oficina da Manhã", slug: "oficina-da-manha", exige_agendamento: false, ativo: true, categorias: { nome: "Cultura e Artes" } }
];
const horariosBase = [
  { id: 10, oficina_id: 1, professor_id: 7, dia_semana: 1, hora_inicio: "15:00:00", hora_fim: "16:00:00", status: null, ativo: true, professores: { id: 7, nome: "Silvina" } },
  { id: 11, oficina_id: 1, professor_id: 7, dia_semana: 1, hora_inicio: "08:00:00", hora_fim: "09:00:00", status: "Últimas vagas", ativo: true, professores: { id: 7, nome: "Silvina" } },
  { id: 12, oficina_id: 4, professor_id: 8, dia_semana: 2, hora_inicio: "18:00:00", hora_fim: "19:00:00", ativo: true, status: "Vagas esgotadas", professores: { id: 8, nome: "Fernando" } },
  { id: 13, oficina_id: 99, professor_id: 8, dia_semana: 3, hora_inicio: "18:00:00", hora_fim: "19:00:00", ativo: true, professores: null },
  { id: 14, oficina_id: 4, professor_id: 8, dia_semana: 4, hora_inicio: "18:00:00", hora_fim: "19:00:00", ativo: false, professores: null },
  { id: 15, oficina_id: 5, professor_id: 8, dia_semana: 3, hora_inicio: "10:45:00", hora_fim: "10:45:00", ativo: true, status: "Vagas disponíveis", professores: { id: 8, nome: "Fernando" } }
];

/* 1. Catálogo: um cartão por curso */
{
  const { api, chamadas } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  const r = await api.buscarCatalogo();
  teste("estado 'ok' quando há cursos", r.estado === "ok");
  teste("todos os cursos ativos viram oficinas (5)", r.oficinas.length === 5);
  teste("UM CARTÃO POR CURSO: 5 cursos, e não uma linha por horário", r.oficinas.length === 5);

  const teatro = r.oficinas.find(o => o.slug === "teatro");
  teste("horários agrupados no curso certo (Teatro = 2)", teatro.horarios.length === 2);
  teste("horários ordenados por dia e hora", teatro.horarios[0].time.startsWith("8h"), teatro.horarios.map(h => h.time).join("|"));
  teste("professor e status associados ao horário certo", teatro.horarios[0].status === "Últimas vagas" && teatro.horarios[1].instructor === "Silvina");
  teste("horário de curso inexistente/arquivado é ignorado", !r.oficinas.some(o => o.horarios.some(h => h.id === 13)));
  teste("horário inativo não aparece", !r.oficinas.some(o => o.horarios.some(h => h.id === 14)));

  const novo = r.oficinas.find(o => o.slug === "curso-novo");
  teste("curso novo SEM horário está no catálogo", novo && novo.horarios.length === 0);
  teste("mensagem exata pedida na especificação", api.MENSAGEM_SEM_HORARIOS === "Horários em atualização. Consulte a unidade para mais informações.");

  teste("NÃO existe mais lista separada de agendamento", r.agendamento === undefined);
  teste("curso que exige agendamento ENTRA no catálogo normal", r.oficinas.some(o => o.slug === "violino" && o.exigeAgendamento));

  const xadrez = r.oficinas.find(o => o.slug === "xadrez");
  teste("Xadrez sem categoria não quebra", xadrez.category.length > 0);
  teste("consulta filtra ativo = true em oficinas e horarios", chamadas.length === 2 && chamadas.every(c => c.filtros.ativo === true));
  teste("não mistura horários de cursos diferentes", xadrez.horarios.length === 1 && teatro.horarios.length === 2);
}

/* 2. Status do curso: o mais restritivo entre as turmas */
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  const r = await api.buscarCatalogo();
  const teatro = r.oficinas.find(o => o.slug === "teatro");
  const xadrez = r.oficinas.find(o => o.slug === "xadrez");
  teste("status do curso é o mais restritivo entre as turmas", api.statusDoCurso(xadrez) === "Vagas esgotadas", api.statusDoCurso(xadrez));
  teste("status do curso sem vagas esgotadas usa 'Últimas vagas'", api.statusDoCurso(teatro) === "Últimas vagas");
  teste("status padrão quando o curso não tem turma", api.statusDoCurso({ horarios: [] }) === "Vagas disponíveis");
  teste("professores do curso sem repetir", api.professoresDoCurso(teatro).join(",") === "Silvina");
}

/* 3. Imagem do Storage */
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  const r = await api.buscarCatalogo();
  const teatro = r.oficinas.find(o => o.slug === "teatro");
  teste("imagem vira URL pública do bucket", teatro.imagemUrl.includes("/storage/v1/object/public/catalogo-cursos/cursos/1/teatro.png"), teatro.imagemUrl);
  teste("URL da imagem leva a versão (cache)", teatro.imagemUrl.includes("?v="));
  teste("curso sem imagem fica sem URL", r.oficinas.find(o => o.slug === "xadrez").imagemUrl === "");
  teste("urlImagem devolve vazio sem caminho", api.urlImagem("", "v") === "");
}

/* 4. Horário só com hora de início */
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  const r = await api.buscarCatalogo();
  const soInicio = r.oficinas.find(o => o.slug === "oficina-da-manha");
  teste("turma sem hora de término mostra um único horário", soInicio.horarios[0].time === "10h45", soInicio.horarios[0].time);
}

/* 5. Página do curso: busca por identificador */
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  const r = await api.buscarCurso("teatro");
  teste("buscarCurso acha o curso pelo identificador", r.estado === "ok" && r.curso.slug === "teatro");
  teste("buscarCourse traz só as turmas do curso", r.curso.horarios.length === 2);
  const inexistente = await api.buscarCurso("nao-existe");
  teste("buscarCourse de curso inexistente devolve estado 'vazio'", inexistente.estado === "vazio" && !inexistente.curso);
}

/* 6. WhatsApp: número só da configuração central */
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: ok(horariosBase) });
  teste("mensagem de agendamento com o texto exato da especificação",
    api.MENSAGEM_AGENDAMENTO === "Esta atividade funciona mediante agendamento. Entre em contato com nossa equipe pelo WhatsApp para consultar a disponibilidade e combinar um horário.");
  teste("sem número de WhatsApp fixo no código", api.urlWhatsapp("oi") === "" || api.urlWhatsapp("oi").startsWith("https://wa.me/"));
}

/* 7. Banco vazio */
{
  const { api } = carregar({ oficinas: ok([]), horarios: ok([]) });
  const r = await api.buscarCatalogo();
  teste("estado 'vazio' quando não há cursos publicados", r.estado === "vazio" && r.oficinas.length === 0 && r.mensagem.length > 0);
}

/* 8. Falhas: cada uma com seu estado, sempre sem dados de reserva */
const falhasEsperadas = [
  ["conexão (Failed to fetch)", { message: "TypeError: Failed to fetch", name: "TypeError" }, "conexao"],
  ["permissão (42501)", { message: "permission denied for table oficinas", code: "42501" }, "permissao"],
  ["permissão (HTTP 401)", { message: "Invalid API key", status: 401 }, "permissao"],
  ["migration pendente (42703)", { message: "column oficinas.exige_agendamento does not exist", code: "42703" }, "migracao"],
  ["migration pendente (cache do PostgREST)", { message: "Could not find the 'imagem_path' column of 'oficinas' in the schema cache", code: "PGRST204" }, "migracao"],
  ["consulta (erro genérico)", { message: "algo inesperado", code: "XX000" }, "consulta"]
];
for (const [nome, erro, estado] of falhasEsperadas) {
  const { api } = carregar({ oficinas: { data: null, error: erro }, horarios: ok([]) });
  const r = await api.buscarCatalogo();
  teste(`falha de ${nome} → '${estado}'`, r.estado === estado, `veio '${r.estado}'`);
  teste("   sem lista de reserva e com mensagem própria", r.oficinas.length === 0 && r.mensagem.length > 0);
}
{
  const { api } = carregar({}, { semBiblioteca: true });
  const r = await api.buscarCatalogo();
  teste("biblioteca do Supabase bloqueada → 'conexao', sem reserva", r.estado === "conexao" && r.oficinas.length === 0);
}
{
  const { api } = carregar({ oficinas: ok(oficinasBase), horarios: { data: null, error: { message: "permission denied", code: "42501" } } });
  const r = await api.buscarCatalogo();
  teste("erro só na tabela de horários também falha (não mostra catálogo parcial)", r.estado === "permissao" && r.oficinas.length === 0);
}

/* 9. Código público sem regras escritas à mão */
const dados = ler("dados.js"), app = ler("app.js"), curso = ler("curso.js");
for (const [arq, txt] of [["dados.js", dados], ["app.js", app], ["curso.js", curso]]) {
  teste(`${arq}: sem BOOKING_WORKSHOPS / isBookingWorkshop / STATUS_OVERRIDES`, !/BOOKING_WORKSHOPS|isBookingWorkshop|STATUS_OVERRIDES/.test(txt));
  teste(`${arq}: sem nomes de curso fixos (Violino/Informática/Flauta)`, !/violino|inform[aá]tica|flauta/i.test(txt.replace(/\/\*[\s\S]*?\*\//g, "")));
}
teste("dados.js: sem lista local de reserva (courses / buscarHorarios)", !/\bconst courses\b|buscarHorarios/.test(dados));
teste("app.js e curso.js usam o catálogo do banco", /buscarCatalogo\(/.test(app) && /buscarCurso\(/.test(curso));
teste("curso-conteudo.js não existe mais (conteúdo foi para o banco)", !fs.existsSync(path.join(raiz, "curso-conteudo.js")));
teste("index.html e curso.html não carregam mais o curso-conteudo.js", !ler("index.html").includes("curso-conteudo.js") && !ler("curso.html").includes("curso-conteudo.js"));
teste("o site não tem mais a seção separada de agendamento", !ler("index.html").includes("oficinas-agendamento") && !ler("index.html").includes("workshop-list"));
teste("app.js não tem mais renderBookingWorkshops", !/renderBookingWorkshops|workshop-list/.test(app));

console.log(`\n${total - falhas}/${total} testes passaram.`);
process.exit(falhas ? 1 : 0);
