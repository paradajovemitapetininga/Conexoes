#!/usr/bin/env node
/* Teste de interação do mural público com DOM local e Supabase simulado.
 * Dependência de desenvolvimento: jsdom. Não acessa serviços remotos.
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
const conteudoSeguro = "<img src=x onerror=alert(1)> texto literal";
const registros = [
  {
    id: "evt-1", titulo: "Encontro do Polo", resumo: "Programação para a comunidade.", conteudo: conteudoSeguro,
    categoria: "evento", classificacao_visual: "informacao", status: "publicado",
    data_publicacao: data(-86400000), data_expiracao: data(86400000), destaque_semana: true, ordem_exibicao: 1
  },
  {
    id: "info-1", titulo: "Inscrições abertas", resumo: "Consulte a equipe.", conteudo: "Informações de inscrição.",
    categoria: "informacao", classificacao_visual: "aviso", status: "publicado",
    data_publicacao: data(-3600000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 2
  },
  {
    id: "aviso-1", titulo: "Alteração de horário", resumo: "Confira a atualização.", conteudo: "Novo horário divulgado.",
    categoria: "aviso", classificacao_visual: "aviso", status: "publicado",
    data_publicacao: data(-7200000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 3
  },
  {
    id: "outro-1", titulo: "Atividade comunitária", resumo: "Mais informações em breve.", conteudo: "Conteúdo da atividade.",
    categoria: "outros", classificacao_visual: "evento_festival", status: "publicado",
    data_publicacao: data(-10800000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 4
  },
  {
    id: "draft-1", titulo: "Rascunho interno secreto", resumo: "Não publicar.", conteudo: "Interno.",
    categoria: "outros", classificacao_visual: "informacao", status: "rascunho",
    data_publicacao: data(-3600000), data_expiracao: null, destaque_semana: true, ordem_exibicao: 5
  },
  {
    id: "expired-1", titulo: "Comunicado expirado", resumo: "Fora do prazo.", conteudo: "Expirado.",
    categoria: "evento", classificacao_visual: "evento_festival", status: "publicado",
    data_publicacao: data(-172800000), data_expiracao: data(-1000), destaque_semana: false, ordem_exibicao: 6
  }
];

function clienteFalso(linhas) {
  const consultas = [];
  const chamadasDetalhe = [];
  let callbackRealtime = null;
  const cliente = {
    consultas,
    chamadasDetalhe,
    canal: null,
    from(tabela) {
      const consulta = { tabela, igualdade: {}, menorIgual: {}, expressao: "", limite: Infinity, colunas: "" };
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
          const colunas = consulta.colunas.split(",");
          const resultado = linhas
            .filter((item) => Object.entries(consulta.igualdade).every(([chave, valor]) => item[chave] === valor))
            .filter((item) => Object.entries(consulta.menorIgual).every(([chave, valor]) => Date.parse(item[chave]) <= Date.parse(valor)))
            .filter((item) => !expira || item.data_expiracao == null || Date.parse(item.data_expiracao) >= Date.parse(expira))
            .slice(0, consulta.limite)
            .map((item) => Object.fromEntries(colunas.filter((chave) => chave in item).map((chave) => [chave, item[chave]])));
          return Promise.resolve({ data: resultado, error: null }).then(resolve, reject);
        }
      };
      return cadeia;
    },
    functions: {
      async invoke(nome, { body }) {
        chamadasDetalhe.push({ nome, id: body.id });
        const publicacao = linhas.find((item) => String(item.id) === String(body.id));
        if (!publicacao || publicacao.status !== "publicado") {
          return { data: { ok: false }, error: null };
        }
        const anexos = publicacao.id === "evt-1" ? [
          { id: "img-1", nome_original: "polo-1.jpg", mime_type: "image/jpeg", ordem_exibicao: 0, alt_text: "Equipe reunida", url: "https://example.invalid/polo-1.jpg" },
          { id: "img-2", nome_original: "polo-2.webp", mime_type: "image/webp", ordem_exibicao: 1, alt_text: "Atividade no Polo", url: "https://example.invalid/polo-2.webp" }
        ] : [];
        return {
          data: {
            ok: true,
            dados: {
              publicacao: {
                id: publicacao.id, titulo: publicacao.titulo, resumo: publicacao.resumo,
                conteudo: publicacao.conteudo, categoria: publicacao.categoria,
                classificacao_visual: publicacao.classificacao_visual, data_publicacao: publicacao.data_publicacao
              },
              anexos
            }
          },
          error: null
        };
      }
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
  dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  dom.window.conexoesClienteSupabase = () => cliente;
  dom.window.eval(codigo);
  await new Promise((resolve) => setTimeout(resolve, 10));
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
const aguardar = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
verificar("consulta a tabela pública sem buscar conteúdo integral", cliente.consultas[0]?.tabela === "mural_publicacoes"
  && cliente.consultas[0]?.igualdade.status === "publicado"
  && cliente.consultas[0]?.menorIgual.data_publicacao
  && cliente.consultas[0]?.expressao.includes("data_expiracao.gte.")
  && !cliente.consultas[0]?.colunas.split(",").includes("conteudo"));
verificar("mostra somente comunicados publicados dentro da validade", cartoes().length === 4
  && !document.body.textContent.includes("Rascunho interno secreto")
  && !document.body.textContent.includes("Comunicado expirado"));
verificar("a lousa mostra no máximo três destaques e pagina por bolinhas", document.querySelectorAll("#mural-lousa-publicacoes .mural-cartao").length === 3
  && document.querySelectorAll("#mural-paginacao button").length === 2);
const destaqueAntes = document.querySelector("#mural-lousa-publicacoes h4")?.textContent;
const bolinhaInicial = document.querySelector('#mural-paginacao [data-pagina-destaque="1"]');
bolinhaInicial.focus();
bolinhaInicial.click();
const bolinhaRestaurada = document.querySelector('#mural-paginacao [data-pagina-destaque="1"]');
verificar("a bolinha muda a página e mantém o foco no controle ativo", document.querySelector("#mural-lousa-publicacoes h4")?.textContent !== destaqueAntes
  && document.activeElement === bolinhaRestaurada);

for (const [categoria, titulo] of [["informacao", "Inscrições abertas"], ["evento", "Encontro do Polo"], ["aviso", "Alteração de horário"], ["outros", "Atividade comunitária"]]) {
  document.querySelector(`[data-mural-categoria="${categoria}"]`).click();
  verificar(`a aba ${categoria} filtra os comunicados`, cartoes().length === 1
    && cartoes()[0].querySelector(".mural-cartao__titulo")?.textContent === titulo
    && document.querySelector(`[data-mural-categoria="${categoria}"]`).getAttribute("aria-pressed") === "true");
}
document.querySelector('[data-mural-categoria="todos"]').click();
verificar("a aba Todos restaura os cartões sem conteúdo ou imagens", cartoes().length === 4
  && !document.querySelector("#mural-publicacoes img")
  && !document.body.textContent.includes(conteudoSeguro));

registros.push({
  id: "realtime-1", titulo: "Comunicado em tempo real", resumo: "Novo comunicado.", conteudo: "Publicado sem novo deploy.",
  categoria: "informacao", classificacao_visual: "informacao", status: "publicado",
  data_publicacao: data(-1000), data_expiracao: null, destaque_semana: false, ordem_exibicao: 0
});
cliente.canal.emitir();
await aguardar();
verificar("uma mudança Realtime recarrega o conteúdo público sem novo deploy", cartoes().length === 5
  && cartoes().some((cartao) => cartao.querySelector("h4")?.textContent === "Comunicado em tempo real"));

const cartaoEvento = cartoes().find((cartao) => cartao.dataset.publicacaoId === "evt-1");
cartaoEvento.querySelector('button[data-acao-mural="expandir"]').click();
await aguardar();
verificar("Ver mais troca para a categoria do comunicado e mostra o conteúdo como texto", document.querySelector('[data-mural-categoria="evento"]').getAttribute("aria-pressed") === "true"
  && document.querySelector("#mural-publicacoes .mural-conteudo-integral")?.textContent === conteudoSeguro
  && document.querySelector("#mural-publicacoes .mural-conteudo-integral img") === null);
verificar("a chamada de detalhe só acontece após a abertura e traz anexos apenas então", cliente.chamadasDetalhe.length === 1
  && cliente.chamadasDetalhe[0].nome === "mural-publico-detalhe"
  && document.querySelectorAll("#mural-publicacoes .mural-galeria__imagem").length === 1);
const imagem = document.querySelector("#mural-publicacoes .mural-galeria__imagem");
imagem.focus();
imagem.click();
const imagemAmpliada = document.querySelector("#mural-publicacoes .mural-galeria__imagem");
verificar("clicar na imagem alterna a ampliação e preserva o foco", imagemAmpliada?.classList.contains("is-ampliada")
  && document.activeElement === imagemAmpliada);
const controleAmpliar = document.querySelector('#mural-publicacoes button[data-acao-mural="ampliar-imagem"]');
controleAmpliar.focus();
controleAmpliar.click();
const controleRestaurado = document.querySelector('#mural-publicacoes button[data-acao-mural="ampliar-imagem"]');
verificar("o controle de ampliação mantém o foco depois de reduzir a imagem", !document.querySelector(".mural-galeria__imagem")?.classList.contains("is-ampliada")
  && document.activeElement === controleRestaurado);
document.querySelector('[data-acao-mural="imagem-proxima"]').click();
verificar("a galeria navega para a imagem seguinte", document.querySelector(".mural-galeria__contador")?.textContent === "Imagem 2 de 2");
document.querySelector("#mural-publicacoes .mural-galeria__imagem").click();
const eventoEscape = new pagina.dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true });
document.querySelector(".mural-galeria__imagem").dispatchEvent(eventoEscape);
verificar("Escape fecha a ampliação e mantém o comunicado aberto", !document.querySelector(".mural-galeria__imagem")?.classList.contains("is-ampliada")
  && Boolean(document.querySelector(".mural-conteudo-integral")));
document.querySelector('[data-acao-mural="fechar-galeria"]').click();
verificar("a galeria fecha e pode ser reaberta sem fechar o comunicado", !document.querySelector(".mural-galeria__imagem")
  && Boolean(document.querySelector('[data-acao-mural="abrir-galeria"]')));
document.querySelector('[data-acao-mural="abrir-galeria"]').click();
verificar("a galeria pode ser aberta novamente", Boolean(document.querySelector(".mural-galeria__imagem")));
document.querySelector('#mural-publicacoes button[data-acao-mural="recolher"]').click();
document.querySelector('[data-mural-categoria="todos"]').click();
document.querySelector('#mural-lousa-publicacoes [data-publicacao-id="evt-1"] button[data-acao-mural="expandir"]').click();
await aguardar(100);
const eventoAbertoPelaLousa = document.querySelector('#mural-publicacoes article[data-publicacao-id="evt-1"]');
verificar("Ver mais iniciado pela lousa abre a categoria e destaca o comunicado na lista", document.querySelector('[data-mural-categoria="evento"]').getAttribute("aria-pressed") === "true"
  && eventoAbertoPelaLousa?.classList.contains("is-grifado")
  && Boolean(document.querySelector("#mural-publicacoes .mural-conteudo-integral")));
verificar("a seção pública não inclui controles de gerenciamento", document.querySelectorAll("#mural-digital [data-acao], #mural-digital .mural-admin").length === 0);
pagina.dom.window.close();

const vazio = await abrirPagina([]);
verificar("sem publicações apresenta a mensagem amigável exata", vazio.document.getElementById("mural-status").textContent === "Ainda não há comunicados publicados no momento.");
verificar("sem destaques a lousa fica oculta", vazio.document.getElementById("mural-lousa").hidden);
vazio.dom.window.close();

console.log(`\n${passou}/${passou} testes DOM passaram.`);
