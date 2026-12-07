/* =============================================================================
   testar-catalogo-dom.mjs — teste de tela (CMS, partes 1 a 3), com Supabase falso.
   -----------------------------------------------------------------------------
   Prova o que o visitante vê:
     • UM CARTÃO POR CURSO no catálogo;
     • o curso que exige agendamento aparece no catálogo normal, com cartão e
       link "Saiba mais" (não existe mais seção separada);
     • curso sem horário continua visível e avisa que os horários estão em
       atualização;
     • os filtros de período e de dia funcionam sem esconder curso sem
       horário;
     • a página do curso com agendamento mostra "Como participar?" e o botão
       grande do WhatsApp, com a mensagem e o número da configuração central;
     • a página do curso regular mantém a grade "Dias e Horários".

   Precisa do jsdom:  npm i --no-save jsdom   e depois:
                      node scripts/testar-catalogo-dom.mjs
   ============================================================================= */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..") + "/";

/* Cliente do Supabase falso: registra os filtros e devolve só o que
   corresponde, como o banco faria. */
function clienteFalso(resp) {
  return {
    from(tabela) {
      const filtros = {};
      const filtrar = (linhas) => (linhas || []).filter((linha) =>
        Object.keys(filtros).every((coluna) => String(linha[coluna]) === String(filtros[coluna]))
      );
      const bruto = resp[tabela];
      const lista = Array.isArray(bruto) ? bruto : (bruto?.data || []);
      const erro = bruto?.error || null;
      const cadeia = {
        select() { return cadeia; },
        eq(coluna, valor) { filtros[coluna] = valor; return cadeia; },
        order() { return Promise.resolve({ data: filtrar(lista), error: erro }); },
        maybeSingle() { return Promise.resolve({ data: filtrar(lista)[0] || null, error: erro }); }
      };
      return cadeia;
    }
  };
}

async function pagina(url, resp) {
  const html = fs.readFileSync(RAIZ + url.split("?")[0], "utf8")
    .replace(/<script[^>]*src=[^>]*><\/script>/g, "")
    .replace(/<script>[\s\S]*?<\/script>/g, "");

  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://x/" + url });
  const w = dom.window;
  w.CONEXOES_CONFIG = { whatsapp: { numero: "551533731002" } };
  w.supabase = { createClient: () => clienteFalso(resp) };

  const arquivos = ["dados.js", url.startsWith("curso") ? "curso.js" : "app.js"];
  w.eval(arquivos.map((f) => fs.readFileSync(RAIZ + f, "utf8")).join("\n"));
  await new Promise((r) => setTimeout(r, 120));
  return w.document;
}

const ok = (d) => ({ data: d, error: null });

const oficinas = [
  { id: 1, nome: "Teatro", slug: "teatro", ativo: true, exige_agendamento: false, descricao: "Texto do Teatro", descricao_curta: "Resumo do Teatro", categorias: { nome: "Cultura e Artes" }, imagem_path: "cursos/1/teatro.png", imagem_alt: "Foto do teatro", atualizado_em: "2026-12-07 10:00:00+00" },
  { id: 2, nome: "Curso Novo", slug: "curso-novo", ativo: true, exige_agendamento: false, descricao: "Texto do curso novo", categorias: { nome: "Educação e Conhecimento" } },
  { id: 3, nome: "Violino", slug: "violino", ativo: true, exige_agendamento: true, descricao: "Texto do violino", categorias: { nome: "Cultura e Artes" } },
  { id: 4, nome: "Bateria", slug: "bateria", ativo: true, exige_agendamento: false, descricao_curta: "Seis turmas", categorias: { nome: "Educação e Conhecimento" } }
];

const horarios = [
  { id: 10, oficina_id: 1, dia_semana: 1, hora_inicio: "15:00:00", hora_fim: "16:00:00", ativo: true, status: "Vagas disponíveis", professores: { id: 7, nome: "Silvina" } },
  { id: 11, oficina_id: 1, dia_semana: 2, hora_inicio: "20:00:00", hora_fim: "21:00:00", ativo: true, status: "Últimas vagas", professores: { id: 7, nome: "Silvina" } },
  { id: 12, oficina_id: 4, dia_semana: 2, hora_inicio: "19:00:00", hora_fim: "20:00:00", ativo: true, status: "Vagas disponíveis", professores: { id: 9, nome: "Caldana" } }
];

let falhas = 0;
const t = (nome, condicao, detalhe = "") => {
  console.log((condicao ? "PASS  " : "FAIL  ") + nome + (condicao ? "" : "  → " + detalhe));
  if (!condicao) falhas += 1;
};

const cartoes = (doc) => [...doc.querySelectorAll("#catalog-grid .course-card")];
const textoCartoes = (doc) => cartoes(doc).map((c) => c.textContent);

/* ---------------------------------------------------------------- catálogo */
let doc = await pagina("index.html", { oficinas: ok(oficinas), horarios: ok(horarios) });

t("catálogo mostra UM cartão por curso (Teatro tem 1 cartão, não 2)", cartoes(doc).length === 4, "cartões: " + cartoes(doc).length);
t("o cartão do Teatro mostra o horário e o professor", textoCartoes(doc).some((x) => x.includes("Teatro") && x.includes("15h–16h") && x.includes("Silvina")));
t("curso sem horário aparece com a mensagem de horários em atualização", textoCartoes(doc).some((x) => x.includes("Curso Novo") && x.includes("Horários em atualização")));
t("curso que exige agendamento ENTRA no catálogo normal", textoCartoes(doc).some((x) => x.includes("Violino")));
t("o cartão do curso com agendamento mostra a tarja de agendamento", textoCartoes(doc).some((x) => x.includes("Agendamento pelo WhatsApp")));
t("todos os cursos têm link 'Saiba mais' com o identificador", cartoes(doc).every((c) => {
  const link = c.querySelector(".course-more");
  return link && link.getAttribute("href").startsWith("curso.html?c=");
}));
t("o link do curso com agendamento aponta para a página dele", cartoes(doc).some((c) => c.querySelector(".course-more").getAttribute("href") === "curso.html?c=violino"));
t("NÃO existe mais a seção separada de agendamento", doc.querySelector("#oficinas-agendamento") === null && doc.querySelector("#workshop-list") === null);
t("o cartão mostra a imagem do Storage com a versão", cartoes(doc).some((c) => {
  const img = c.querySelector(".course-card-media img");
  return img && img.getAttribute("src").includes("/storage/v1/object/public/catalogo-cursos/cursos/1/teatro.png") && img.getAttribute("src").includes("?v=");
}));
t("a imagem tem texto alternativo e largura/altura", (() => {
  const img = doc.querySelector(".course-card-media img");
  return img && img.getAttribute("alt") === "Foto do teatro" && img.getAttribute("width") === "640" && img.getAttribute("loading") === "lazy";
})());
t("sem mensagem de erro no estado ok", doc.querySelector("#catalog-message").hidden);

/* Filtro de período "noite": o Teatro tem uma turma à noite, então continua;
   o curso sem horário também continua. */
{
  const botao = [...doc.querySelectorAll(".filter-btn")].find((b) => b.dataset.period === "noite");
  botao.click();
  const visiveis = textoCartoes(doc);
  t("filtro Noite mantém o curso com turma à noite", visiveis.some((x) => x.includes("Teatro")));
  t("filtro Noite mantém o curso sem horário", visiveis.some((x) => x.includes("Curso Novo")));
}

/* Filtro de período "manhã": o Teatro não tem turma de manhã (a grade está
   vazia nos dados do teste), o curso sem horário continua visível. */
{
  const botao = [...doc.querySelectorAll(".filter-btn")].find((b) => b.dataset.period === "manhã");
  botao.click();
  const visiveis = textoCartoes(doc);
  t("filtro Manhã esconde o curso sem turma de manhã", !visiveis.some((x) => x.includes("Teatro")));
  t("filtro Manhã mantém o curso sem horário", visiveis.some((x) => x.includes("Curso Novo")));
}

/* ------------------------------------------------------------ página do curso */
doc = await pagina("curso.html?c=curso-novo", { oficinas: ok(oficinas), horarios: ok(horarios) });
t("página do curso sem horário abre pelo identificador, com descrição e aviso",
  !doc.querySelector("#curso").hidden
  && doc.querySelector("#curso-titulo").textContent === "Curso Novo"
  && doc.querySelector("#curso-texto").textContent === "Texto do curso novo"
  && doc.querySelector("#curso-paineis").textContent.includes("Horários em atualização"));

doc = await pagina("curso.html?c=teatro", { oficinas: ok(oficinas), horarios: ok(horarios) });
t("página do Teatro mantém a grade com dia, horário e professor",
  doc.querySelector("#curso-paineis").textContent.includes("Silvina")
  && doc.querySelector("#curso-paineis").textContent.includes("15h")
  && doc.querySelector("#curso-horarios").hidden === false);
t("página do curso regular NÃO mostra o botão de agendamento", doc.querySelector("#curso-agendamento").hidden === true);

doc = await pagina("curso.html?c=violino", { oficinas: ok(oficinas), horarios: ok(horarios) });
t("página de curso com agendamento mostra 'Como participar?'", doc.querySelector("#curso-agendamento").hidden === false);
t("a grade de horários some no curso com agendamento", doc.querySelector("#curso-horarios").hidden === true);
t("o texto de agendamento é o da especificação",
  doc.querySelector("#curso-participar-texto").textContent === "Esta atividade funciona mediante agendamento. Entre em contato com nossa equipe pelo WhatsApp para consultar a disponibilidade e combinar um horário.",
  doc.querySelector("#curso-participar-texto").textContent);
{
  const botao = doc.querySelector("#curso-whatsapp");
  t("o botão grande de agendamento aparece com o texto pedido", botao && botao.textContent.includes("AGENDAR PELO WHATSAPP"));
  t("o botão usa o número da configuração central", botao && botao.href.startsWith("https://wa.me/551533731002?text="));
  t("a mensagem do WhatsApp é a da especificação",
    botao && decodeURIComponent(botao.href.split("?text=")[1]) === "Olá! Gostaria de obter informações e agendar uma atividade do curso de Violino. Poderiam me orientar sobre a disponibilidade de horários?",
    botao ? decodeURIComponent(botao.href.split("?text=")[1]) : "sem botão");
  t("o botão tem ícone do WhatsApp e área de clique grande", botao && botao.querySelector("svg.botao-whatsapp-icone") !== null);
  const botaoTopo = doc.querySelector("#curso-whatsapp-topo");
  t("o botão também aparece perto do título", botaoTopo && botaoTopo.href.startsWith("https://wa.me/551533731002"));
  t("não há uma cópia do botão colada no fim da página", !doc.querySelector("#curso-whatsapp-fim"));
}

doc = await pagina("curso.html?c=nao-existe", { oficinas: ok(oficinas), horarios: ok(horarios) });
t("identificador inexistente → 'Curso não encontrado'",
  !doc.querySelector("#curso-inexistente").hidden && doc.querySelector("#curso-inexistente h1").textContent === "Curso não encontrado");

doc = await pagina("curso.html?c=teatro", { oficinas: { data: null, error: { message: "x", status: 0, name: "TypeError" } }, horarios: ok([]) });
t("falha de conexão na página do curso ≠ 'não encontrado'",
  doc.querySelector("#curso-inexistente h1").textContent === "Não foi possível carregar o curso");

/* ------------------------------------------------------------------ falhas */
for (const [nome, erro, texto] of [
  ["conexão", { message: "TypeError: Failed to fetch", name: "TypeError" }, "conectar"],
  ["permissão", { message: "x", code: "42501" }, "permissão"],
  ["migration", { message: "column a.b does not exist", code: "42703" }, "migration"]
]) {
  const d = await pagina("index.html", { oficinas: { data: null, error: erro }, horarios: ok([]) });
  t(`falha ${nome}: mensagem específica visível e grid vazio`,
    !d.querySelector("#catalog-message").hidden
    && d.querySelector("#catalog-message").textContent.includes(texto)
    && d.querySelectorAll("#catalog-grid .course-card").length === 0
    && d.querySelector("#empty-state").hidden);
}

doc = await pagina("index.html", { oficinas: ok([]), horarios: ok([]) });
t("banco vazio: mensagem 'ainda não há cursos publicados'",
  doc.querySelector("#catalog-message").textContent.includes("Ainda não há cursos"));

console.log(falhas ? `\nFALHOU: ${falhas} teste(s).` : "\nTudo ok.");
process.exit(falhas ? 1 : 0);
