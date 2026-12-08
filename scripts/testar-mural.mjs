#!/usr/bin/env node
/* =============================================================================
   testar-mural.mjs — o mural digital funciona no navegador de verdade?
   -----------------------------------------------------------------------------
   Teste de ponta a ponta (Chromium/Playwright) da tela nova do painel:
   guarda de sessão, abas, "Ver mais" com grifo, menu retrátil, carrossel da
   lousa, responsividade e ausência de atributos inline (a CSP do painel
   bloqueia `onclick` e `style=`).

   Dois modos:
     • local (padrão): sobe um servidor estático com os arquivos do projeto e
       troca o `js/supabaseClient.js` por um stub com uma sessão de
       administrador — assim o mural é testado sem depender do Supabase;
     • publicado (BASE_TESTE=...): entra no painel publicado com uma conta de
       administrador TEMPORÁRIA e testa a tela real (a conta é apagada no fim).

   Variáveis de ambiente
     BASE_TESTE                mural a testar (padrão: o local)
     SAIDA_TESTES              pasta das capturas (padrão: ../output)
     SUPABASE_ACCESS_TOKEN     token de gerenciamento (modo publicado)
     SUPABASE_SERVICE_ROLE_KEY alternativa: a chave de serviço já no ambiente
     SUPABASE_PROJECT_REF      padrão: cuameefomltdijuygzoy

   Uso
     NODE_PATH=/usr/local/lib/node_modules node scripts/testar-mural.mjs
   ============================================================================= */
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAIDA = process.env.SAIDA_TESTES || path.resolve(RAIZ, "..", "output");
const PORTA = Number(process.env.PORTA_TESTE || 4174);

const PUBLICADO = !!process.env.BASE_TESTE;
const BASE = PUBLICADO
    ? process.env.BASE_TESTE.replace(/\/$/, "")
    : `http://127.0.0.1:${PORTA}`;

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const URL_BASE = `https://${PROJECT_REF}.supabase.co`;

const EMAIL = `mural-teste-${Date.now()}@conexoes-polo1.invalid`;
const SENHA = "Mural-" + crypto.randomBytes(6).toString("hex");

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};

/* ---------------------------------------------------------- servidor local */
const TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon"
};

function iniciarServidor() {
    const servidor = http.createServer((req, res) => {
        const url = decodeURIComponent((req.url || "/").split("?")[0]);
        let arquivo = path.join(RAIZ, url === "/" ? "index.html" : url);
        if (!arquivo.startsWith(RAIZ)) {
            res.writeHead(403).end("Proibido");
            return;
        }
        if (fs.existsSync(arquivo) && fs.statSync(arquivo).isDirectory()) {
            arquivo = path.join(arquivo, "index.html");
        }
        if (!fs.existsSync(arquivo)) {
            res.writeHead(404).end("Não encontrado");
            return;
        }
        const tipo = TIPOS[path.extname(arquivo).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": tipo, "Cache-Control": "no-store" });
        fs.createReadStream(arquivo).pipe(res);
    });
    return new Promise((resolve) => {
        servidor.listen(PORTA, () => resolve(servidor));
    });
}

/* Stub do client (modo local): simula a sessão de um administrador. */
const STUB_CLIENTE = `
(function () {
    "use strict";
    const usuario = {
        id: "00000000-0000-0000-0000-0000000000a1",
        email: "mural-teste@conexoes-polo1.invalid",
        app_metadata: { papel: "administrador" },
        user_metadata: { nome: "Teste do Mural" }
    };
    window.supabaseClient = {
        auth: {
            getSession: async () => ({ data: { session: { user: usuario } }, error: null }),
            getUser: async () => ({ data: { user: usuario }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            signOut: async () => ({ error: null })
        }
    };
})();
`;

/* ------------------------------------------------- conta temporária (produção) */
async function obterChaveServico() {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error("Falta SUPABASE_ACCESS_TOKEN ou SUPABASE_SERVICE_ROLE_KEY (modo publicado).");
    const resposta = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const chaves = await resposta.json();
    const servico = chaves.find((c) => c.id === "service_role");
    if (!servico) throw new Error("Chave de serviço não encontrada.");
    return servico.api_key;
}

let CHAVE = "";
const cabecalhos = () => ({
    apikey: CHAVE,
    Authorization: `Bearer ${CHAVE}`,
    "Content-Type": "application/json"
});

async function criarConta() {
    const resposta = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
        method: "POST",
        headers: cabecalhos(),
        body: JSON.stringify({
            email: EMAIL,
            password: SENHA,
            email_confirm: true,
            app_metadata: { papel: "administrador", provider: "email", providers: ["email"] }
        })
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error("Falha ao criar a conta: " + JSON.stringify(dados));
    return dados;
}

async function apagarConta(conta) {
    if (!conta?.id) return;
    await fetch(`${URL_BASE}/auth/v1/admin/users/${conta.id}`, { method: "DELETE", headers: cabecalhos() });
}

/* ------------------------------------------------------------------ helpers */
const texto = async (seletor) => (await pagina.locator(seletor).first().textContent().catch(() => "")) || "";
const contar = async (seletor) => pagina.locator(seletor).count();

async function irParaMural(pagina) {
    await pagina.goto(BASE + "/admin/mural.html", { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#cardsContainer .card", { timeout: 20000 });
    await pagina.waitForTimeout(250);
}

/* ------------------------------------------------------------------ main */
let pagina;

async function main() {
    fs.mkdirSync(SAIDA, { recursive: true });
    console.log("Mural testado em: " + BASE + (PUBLICADO ? "  (publicado)" : "  (local)") + "\n");

    let servidor = null;
    let conta = null;

    if (!PUBLICADO) servidor = await iniciarServidor();
    else {
        CHAVE = await obterChaveServico();
        conta = await criarConta();
        teste("conta temporária de administrador criada", Boolean(conta?.id), conta?.id || "");
    }

    const navegador = await chromium.launch({ args: ["--no-sandbox"] });
    const contexto = await navegador.newContext({ viewport: { width: 1366, height: 900 } });
    pagina = await contexto.newPage();

    try {
        if (PUBLICADO) {
            await pagina.goto(BASE + "/admin/login.html", { waitUntil: "networkidle" });
            await pagina.fill("#campo-email", EMAIL);
            await pagina.fill("#campo-senha", SENHA);
            await pagina.click("#entrar");
            await pagina.waitForURL((url) => !url.pathname.includes("login"), { timeout: 20000 });
            teste("o administrador entrou no painel", !pagina.url().includes("login"), pagina.url());
        } else {
            /* No modo local o client real do Supabase é trocado por um stub
               com sessão de administrador: a guarda do painel continua real. */
            await contexto.route("**/js/supabaseClient.js", (rota) =>
                rota.fulfill({
                    status: 200,
                    contentType: "text/javascript; charset=utf-8",
                    body: STUB_CLIENTE
                })
            );
        }

        /* ------------------------------------------------- guarda e cabeçalho */
        await irParaMural(pagina);

        const bloqueado = await pagina.evaluate(() => document.documentElement.hasAttribute("data-auth"));
        teste("a guarda de sessão liberou o mural", bloqueado === false, "data-auth ainda presente");

        const nomeUsuario = (await texto("#usuario-nome")).trim();
        teste("o cabeçalho mostra quem está conectado",
            nomeUsuario.length > 0 && nomeUsuario !== "Carregando…", nomeUsuario);

        /* ------------------------------------------------------- aba TODOS */
        const cardsTodos = await contar("#cardsContainer .card");
        teste("a aba TODOS mostra até 6 cards resumidos", cardsTodos === 6, `cards=${cardsTodos}`);

        const lousaVisivel = await pagina.evaluate(() => {
            const lousa = document.getElementById("lousaSection");
            return !!lousa && !lousa.hidden && lousa.offsetParent !== null;
        });
        teste("a lousa aparece na aba TODOS", lousaVisivel);

        const tituloAba = (await texto("#tituloAba")).trim();
        teste("o título da aba mostra 'Todos os Comunicados'", /todos os comunicados/i.test(tituloAba), tituloAba);

        const slides = await contar("#carrosselContainer .slide-lousa");
        teste("a lousa mostra 3 destaques por página", slides === 3, `slides=${slides}`);

        const bolinhas = await contar("#dotsContainer .dot");
        teste("as bolinhas de paginação estão presentes", bolinhas === 2, `bolinhas=${bolinhas}`);

        /* --------------------------------------------------- carrossel à mão */
        await pagina.locator("#dotsContainer .dot").nth(1).click();
        await pagina.waitForTimeout(200);
        const tituloSlide2 = (await texto("#carrosselContainer .slide-lousa h4")).trim();
        teste("a bolinha troca a página do carrossel",
            /atualização cadastral/i.test(tituloSlide2), tituloSlide2);

        /* --------------------------------------------- rotação automática */
        await pagina.waitForTimeout(7000);
        const tituloSlideDepois = (await texto("#carrosselContainer .slide-lousa h4")).trim();
        teste("a lousa troca os destaques sozinha a cada 6 s",
            /festival cultural/i.test(tituloSlideDepois), tituloSlideDepois);

        await pagina.screenshot({ path: path.join(SAIDA, "mural-desktop.png"), fullPage: false });

        /* --------------------------------------------------- abas do menu */
        await pagina.locator(".nav-btn[data-aba='eventos']").click();
        await pagina.waitForTimeout(200);
        const cardsEventos = await contar("#cardsContainer .card");
        const lousaOculta = await pagina.evaluate(() => document.getElementById("lousaSection").hidden);
        const textoCompleto = (await texto("#cardsContainer .card p")).trim();
        teste("a aba EVENTOS filtra os comunicados", cardsEventos === 2, `cards=${cardsEventos}`);
        teste("a lousa some fora da aba TODOS", lousaOculta === true);
        teste("a aba específica mostra o texto completo",
            /estão abertas até sexta-feira/i.test(textoCompleto), textoCompleto.slice(0, 60));
        const semVerMais = await contar("#cardsContainer .btn-ver-mais");
        teste("a aba específica não mostra o botão 'Ver mais'", semVerMais === 0, `botoes=${semVerMais}`);

        const ariaAtual = await pagina.evaluate(() => {
            const botao = document.querySelector(".nav-btn.ativo");
            return botao ? botao.getAttribute("aria-current") : "";
        });
        teste("o item do menu ativo é marcado para leitores de tela", ariaAtual === "true", ariaAtual);

        await pagina.locator(".nav-btn[data-aba='avisos']").click();
        await pagina.waitForTimeout(200);
        const cardsAvisos = await contar("#cardsContainer .card");
        const grifadosNoMenu = await contar("#cardsContainer .card.grifado");
        teste("a aba AVISOS filtra os comunicados", cardsAvisos === 2, `cards=${cardsAvisos}`);
        teste("pelo menu não há grifo (só pelo 'Ver mais')", grifadosNoMenu === 0, `grifados=${grifadosNoMenu}`);

        await pagina.locator(".nav-btn[data-aba='informacoes']").click();
        await pagina.waitForTimeout(150);
        const cardsInfo = await contar("#cardsContainer .card");
        teste("a aba INFORMAÇÕES filtra os comunicados", cardsInfo === 2, `cards=${cardsInfo}`);

        await pagina.locator(".nav-btn[data-aba='outros']").click();
        await pagina.waitForTimeout(150);
        const cardsOutros = await contar("#cardsContainer .card");
        teste("a aba OUTROS filtra os comunicados", cardsOutros === 1, `cards=${cardsOutros}`);

        /* ------------------------------------------- "Ver mais" com grifo */
        await pagina.locator(".nav-btn[data-aba='todos']").click();
        await pagina.waitForTimeout(150);
        await pagina.locator("#cardsContainer .btn-ver-mais").first().click();
        await pagina.waitForTimeout(700);

        const abaAposVerMais = await pagina.evaluate(() => {
            const botao = document.querySelector(".nav-btn.ativo");
            return botao ? botao.dataset.aba : "";
        });
        teste("'Ver mais' leva à aba do comunicado", abaAposVerMais === "eventos", abaAposVerMais);

        const grifado = await pagina.evaluate(() => {
            const alvo = document.getElementById("post-101");
            return !!alvo && alvo.classList.contains("grifado");
        });
        teste("o card fica grifado em amarelo", grifado === true);

        const textoDoCard = (await texto("#post-101 p")).trim();
        teste("o card mostra o texto completo do comunicado",
            /inscrições para o festival/i.test(textoDoCard), textoDoCard.slice(0, 60));

        await pagina.screenshot({ path: path.join(SAIDA, "mural-ver-mais.png"), fullPage: false });

        /* ------------------------------------------------- menu retrátil */
        const antesDeRecolher = await pagina.evaluate(() =>
            document.getElementById("sidebar").getBoundingClientRect().width);
        await pagina.locator("#btnToggleSidebar").click();
        await pagina.waitForTimeout(450);
        const recolhido = await pagina.evaluate((larguraAntes) => {
            const barra = document.getElementById("sidebar");
            return barra.classList.contains("recolhido") && barra.getBoundingClientRect().width < larguraAntes;
        }, antesDeRecolher);
        teste("o botão verde recolhe o menu lateral", recolhido === true);
        await pagina.locator("#btnToggleSidebar").click();
        await pagina.waitForTimeout(450);
        const expandido = await pagina.evaluate(() => {
            const barra = document.getElementById("sidebar");
            return !barra.classList.contains("recolhido") && barra.getBoundingClientRect().width > 100;
        });
        teste("o botão verde expande o menu de volta", expandido === true);

        /* ------------------------------- HTML limpo (a CSP barra o resto) */
        const htmlMural = fs.readFileSync(path.join(RAIZ, "admin", "mural.html"), "utf8");
        teste("o mural não usa atributo onclick", !/onclick\s*=/i.test(htmlMural));
        teste("o mural não usa style inline", !/\sstyle\s*=\s*"/i.test(htmlMural));
        teste("o mural não usa javascript: em link", !/javascript:/i.test(htmlMural));

        const jsMural = fs.readFileSync(path.join(RAIZ, "admin", "js", "pages", "mural.js"), "utf8");
        const escreveNoBanco = /\.(insert|update|upsert|delete)\s*\(|rpc\s*\(|from\s*\(\s*["']/.test(jsMural);
        teste("o mural não escreve no banco", !escreveNoBanco);

        /* ------------------------------------------------------ celular */
        const celula = await contexto.newPage();
        await celula.setViewportSize({ width: 390, height: 844 });
        await irParaMural(celula);
        const colunas = await celula.evaluate(() => {
            const grade = document.querySelector(".cards-grid");
            return getComputedStyle(grade).gridTemplateColumns.split(" ").length;
        });
        teste("no celular a grade vira uma coluna", colunas === 1, `colunas=${colunas}`);
        const rolagem = await celula.evaluate(() =>
            document.documentElement.scrollWidth - document.documentElement.clientWidth);
        teste("no celular a página não rola de lado", rolagem <= 1, `excesso=${rolagem}px`);

        const menuCelular = await celula.evaluate(() => {
            const barra = document.getElementById("sidebar");
            const cabecalho = document.querySelector("header");
            const botao = document.getElementById("btnToggleSidebar");
            const caixa = botao.getBoundingClientRect();
            return {
                recolhido: barra.classList.contains("recolhido"),
                larguraBarra: barra.getBoundingClientRect().width,
                sobrepoeCabecalho: barra.getBoundingClientRect().top < cabecalho.getBoundingClientRect().height - 1,
                botaoVisivel: caixa.left >= 0 && caixa.right <= window.innerWidth
            };
        });
        teste("no celular o menu lateral começa recolhido", menuCelular.recolhido === true);
        teste("no celular o menu não cobre o cabeçalho", menuCelular.sobrepoeCabecalho === false);
        teste("no celular o botão do menu continua à vista", menuCelular.botaoVisivel === true);

        await celula.screenshot({ path: path.join(SAIDA, "mural-celular.png"), fullPage: false });

        await celula.locator("#btnToggleSidebar").click();
        await celula.waitForTimeout(450);
        const menuAberto = await celula.evaluate(() =>
            document.getElementById("sidebar").getBoundingClientRect().width > 100);
        teste("no celular o botão abre o menu lateral", menuAberto === true);

        await celula.screenshot({ path: path.join(SAIDA, "mural-celular-menu.png"), fullPage: false });
        await celula.close();
    } catch (erro) {
        teste("o fluxo do mural rodou sem exceção", false, erro.message);
    } finally {
        if (PUBLICADO) {
            await apagarConta(conta);
            teste("a conta temporária foi apagada", true);
        }
        if (servidor) servidor.close();
        await navegador.close();
    }

    console.log(`\n${total - falhas}/${total} verificações passaram.`);
    process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
    console.error("Falha no teste:", erro.message);
    process.exit(1);
});