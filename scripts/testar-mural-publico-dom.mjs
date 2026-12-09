#!/usr/bin/env node
/* Teste de interação do mural público com DOM local e Supabase simulado.
 * Dependência de desenvolvimento: jsdom (não acessa serviços remotos).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(raiz, "index.html"), "utf8");
const codigo = fs.readFileSync(path.join(raiz, "assets/js/mural-publico.js"), "utf8");
const agora = Date.now();
const data = (deslocamento) => new Date(agora + deslocamento).toISOString();
const confiavel = '<img src=x onerror="alert(1)"> texto literal';
const registros = [
  {
    id: "evt-1", titulo: "Encontro do Polo", resumo: "Programação para a comunidade.", conteudo: confiavel,
    categoria: "evento", classificacao_visual: "informacao", status: "publicado",
    data_publicacao: data(-86400000), data_expiracao: data(86400000), destaque_semana: true, ordem_exibicao: 1
  },
  {
    id: "info-1", titulo: "Inscrições abertas", resumo: "Consulte a equipe.", conteudo: "Informações de inscrição.",
    categoria: "informacao", classificacao_visual: "aviso", status: "publicado",
    data_publicacao: data(-3600000), data_expiracao: null, destaque_semana: false, ordem_exibicao: 2
  },
  {
    id: "aviso-1", titulo: "Alteração de horário", resumo: "Confira a atualização.", conteudo: "Novo horário divulgado.",
    categoria: "aviso", classificacao_visual: "aviso", status: "publicado",
    data_publicacao: data(-7200000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 3
  },
  {
    id: "draft-1", titulo: "Rascunho interno secreto", resumo: "Não publicar.", conteudo: "Interno.",
    categoria: "outros", classificacao_visual: "informacao", status: "rascunho",
    data_publicacao: data(-3600000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 4
  },
  {
    id: "expired-1", titulo: "Comunicado expirado", resumo: "Fora do prazo.", conteudo: "Expirado.",
    categoria: "evento", classificacao_visual: "evento_festival", status: "publicado",
    data_publicacao: data(-172800000), data_expiracao: data(-1000), destaque_semana: false, ordem_exibicao: 5
  }
];

function clienteFalso(linhas) {
  const consultas = [];
  let callbackRealtime = null;
  const cliente = {
    consultas,
    canal: null,
    from(tabela) {
      const consulta = { tabela, igualdade: {}, menorIgual: {}, expressao: "", limite: Infinity };
      consultas.push(consulta);
      const cadeia = {
        select(colunas) { consulta.colunas = colunas; return cadeia; },
        eq(coluna, valor) { consulta.igualdade[coluna] = valor; return cadeia; },
        lte(coluna, valor) { consulta.menorIgual[coluna] = valor; return cadeia; },
        or(expressao) { consulta.expressao = expressao; return cadeia; },
        order() { return cadeia; },
        limit(valor) { consulta.limite = valor; return cadeia; },
        then(resolve, reject) {
          const expira = consulta.expressao.match(/data_expiracao\.gte\.(.+)$/)?.[1] || "";
          const resultado = linhas
            .filter((item) => Object.entries(consulta.igualdade).every(([chave, valor]) => item[chave] === valor))
            .filter((item) => Object.entries(consulta.menorIgual).every(([chave, valor]) => Date.parse(item[chave]) <= Date.parse(valor)))
            .filter((item) => !expira || item.data_expiracao == null || Date.parse(item.data_expiracao) >= Date.parse(expira))
            .slice(0, consulta.limite);
          return Promise.resolve({ data: resultado, error: null }).then(resolve, reject);
        }
      };
      return cadeia;
    },
    channel(nome) {
      const canal = {
        nome,
        on(_evento, _filtro, callback) { callbackRealtime = callback; return canal; },
        subscribe() { return canal; },
        emitir() { callbackRealtime?.({ eventType: "INSERT" }); }
      };
      cliente.canal = canal;
      return canal;
    }
  };
  return cliente;
}

async function abrirPagina(linhas) {
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost/" });
  const cliente = clienteFalso(linhas);
  dom.window.conexoesClienteSupabase = () => cliente;
  dom.window.eval(codigo);
  await new Promise((resolve) => dom.window.addEventListener("DOMContentLoaded", resolve, { once: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { dom, cliente, document: dom.window.document };
}

let passou = 0;
function verificar(nome, condicao) {
  assert.ok(condicao, nome);
  passou += 1;
  console.log(`PASS  ${nome}`);
}

const pagina = await abrirPagina(registros);
const { document, cliente } = pagina;
const cartoes = () => [...document.querySelectorAll("#mural-publicacoes .mural-cartao")];
verificar("consulta a tabela pública do mural com filtros de publicação e validade", cliente.consultas[0]?.tabela === "mural_publicacoes"
  && cliente.consultas[0]?.igualdade.status === "publicado"
  && cliente.consultas[0]?.menorIgual.data_publicacao
  && cliente.consultas[0]?.expressao.includes("data_expiracao.gte."));
verificar("mostra somente os três comunicados publicados dentro da validade", cartoes().length === 3
  && !document.body.textContent.includes("Rascunho interno secreto")
  && !document.body.textContent.includes("Comunicado expirado"));
verificar("identifica o cartão pela categoria escolhida", cartoes()[0].querySelector(".mural-etiqueta")?.textContent === "Evento");
verificar("renderiza destaques válidos e mostra navegação quando há mais de um", !document.getElementById("mural-destaques").hidden
  && !document.getElementById("mural-destaques-controles").hidden);
const destaqueAntes = document.querySelector("#mural-destaque-atual h4")?.textContent;
document.getElementById("mural-destaque-proximo").click();
verificar("o controle Próximo avança o destaque", document.querySelector("#mural-destaque-atual h4")?.textContent !== destaqueAntes);

document.querySelector('[data-mural-categoria="informacao"]').click();
verificar("o filtro Informações exibe somente a categoria correspondente", cartoes().length === 1
  && cartoes()[0].querySelector("h3")?.textContent === "Inscrições abertas"
  && document.querySelector('[data-mural-categoria="informacao"]').getAttribute("aria-pressed") === "true");
document.querySelector('[data-mural-categoria="evento"]').click();
verificar("o filtro Eventos exibe somente a categoria correspondente", cartoes().length === 1
  && cartoes()[0].querySelector("h3")?.textContent === "Encontro do Polo");
document.querySelector('[data-mural-categoria="aviso"]').click();
verificar("o filtro Avisos exibe somente a categoria correspondente", cartoes().length === 1
  && cartoes()[0].querySelector("h3")?.textContent === "Alteração de horário");
document.querySelector('[data-mural-categoria="outros"]').click();
verificar("o filtro Outros mostra seu estado vazio quando não há resultados", cartoes().length === 0
  && document.getElementById("mural-status").textContent === "Não há comunicados nesta categoria no momento.");
document.querySelector('[data-mural-categoria="todos"]').click();
verificar("o filtro Todos restaura a lista completa", cartoes().length === 3);

registros.push({
  id: "realtime-1", titulo: "Comunicado em tempo real", resumo: "Novo comunicado.", conteudo: "Publicado sem novo deploy.",
  categoria: "informacao", classificacao_visual: "informacao", status: "publicado",
  data_publicacao: data(-1000), data_expiracao: null, destaque_semana: false, ordem_exibicao: 0
});
cliente.canal.emitir();
await new Promise((resolve) => setTimeout(resolve, 5));
verificar("uma mudança Realtime recarrega o conteúdo público sem novo deploy", cartoes().length === 4
  && cartoes().some((cartao) => cartao.querySelector("h3")?.textContent === "Comunicado em tempo real"));

document.querySelector('[data-mural-categoria="evento"]').click();
cartoes()[0].querySelector("button").click();
verificar("o conteúdo completo abre no diálogo como texto, sem interpretar HTML", document.getElementById("mural-dialogo").hasAttribute("open")
  && document.getElementById("mural-dialogo-conteudo").textContent === confiavel
  && document.getElementById("mural-dialogo-conteudo").querySelector("img") === null);
verificar("o diálogo identifica a categoria do comunicado", document.getElementById("mural-dialogo-categoria").textContent === "Evento");
document.getElementById("mural-dialogo-fechar").click();
verificar("o diálogo pode ser fechado", !document.getElementById("mural-dialogo").hasAttribute("open"));
verificar("a seção pública não inclui controles de gerenciamento", document.querySelectorAll("#mural-digital [data-acao], #mural-digital .mural-admin").length === 0);
pagina.dom.window.close();

const vazio = await abrirPagina([]);
verificar("sem publicações apresenta a mensagem amigável exata", vazio.document.getElementById("mural-status").textContent === "Ainda não há comunicados publicados no momento.");
verificar("sem destaques a área de destaque fica oculta", vazio.document.getElementById("mural-destaques").hidden);
vazio.dom.window.close();

console.log(`\n${passou}/${passou} testes DOM passaram.`);
