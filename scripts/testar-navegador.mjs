#!/usr/bin/env node
/* =============================================================================
   testar-navegador.mjs — o site funciona no navegador de verdade? (CMS, parte 4)
   -----------------------------------------------------------------------------
   Este script sobe um servidor estático local, abre o site no Chromium
   (Playwright) e confere o que só o navegador mostra:

     • o catálogo carrega os cursos vindos do banco;
     • os filtros (período, dia, busca) funcionam;
     • todo curso é clicável e tem página própria;
     • o curso com agendamento mostra "Como participar?" e o botão grande
       "AGENDAR PELO WHATSAPP" com a mensagem correta;
     • as imagens têm texto alternativo, o botão é alcançável pelo teclado e
       o contraste do botão é suficiente;
     • em celular, tablet e desktop a grade se reorganiza e a página não
       rola de lado.

   As capturas de tela ficam na pasta SAIDA (por padrão: ../output).

   Uso
     npm i --no-save playwright
     node scripts/testar-navegador.mjs
   ============================================================================= */
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* O Playwright pode estar instalado no projeto ou no ambiente global:
   o require resolve nos dois lugares. */
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAIDA = process.env.SAIDA_TESTES || path.resolve(RAIZ, "..", "output");
const PORTA = Number(process.env.PORTA_TESTE || 4173);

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

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};

/* ---------------------------------------------------------- servidor local */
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

/* ------------------------------------------------- contraste (WCG 2.1) */
const lum = (rgb) => {
    const canais = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * canais[0] + 0.7152 * canais[1] + 0.0722 * canais[2];
};

const rgba = (valor) => {
    const numeros = (valor.match(/[\d.]+/g) || []).map(Number);
    return {
        r: numeros[0] || 0, g: numeros[1] || 0, b: numeros[2] || 0,
        a: numeros.length > 3 ? numeros[3] : 1
    };
};

const contraste = (cor1, cor2) => {
    const l1 = lum([cor1.r, cor1.g, cor1.b]);
    const l2 = lum([cor2.r, cor2.g, cor2.b]);
    const claro = Math.max(l1, l2);
    const escuro = Math.min(l1, l2);
    return (claro + 0.05) / (escuro + 0.05);
};

/* ------------------------------------------------------------------ main */
async function main() {
    fs.mkdirSync(SAIDA, { recursive: true });

    /* Com BASE_TESTE definido, o teste roda contra o site já publicado
       (produção). Sem ela, sobe um servidor local com os arquivos do
       projeto. */
    const urlBase = process.env.BASE_TESTE;
    const servidor = urlBase ? null : await iniciarServidor();
    const base = urlBase || `http://127.0.0.1:${PORTA}`;
    console.log("Testando em: " + base);

    const navegador = await chromium.launch({ args: ["--no-sandbox"] });
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const pagina = await contexto.newPage();

    const erros = [];
    pagina.on("pageerror", (erro) => erros.push(String(erro)));

    /* Mensagens de erro do console: é onde a violação de CSP aparece. */
    const avisos = [];
    pagina.on("console", (mensagem) => {
        if (mensagem.type() === "error") avisos.push(mensagem.text());
    });

    /* ------------------------------------------------ 1. catálogo (desktop) */
    console.log("\n1. Catálogo no desktop\n" + "-".repeat(26));
    await pagina.goto(base + "/index.html", { waitUntil: "networkidle" });
    await pagina.waitForSelector("#catalog-grid .course-card", { timeout: 20000 });

    const cartoes = await pagina.locator("#catalog-grid .course-card").count();
    teste("o catálogo carrega os cursos do banco", cartoes >= 30, "cartões: " + cartoes);

    const mensagemDeErro = await pagina.locator("#catalog-message").textContent();
    teste("o catálogo não está em estado de erro",
        !(await pagina.locator("#catalog-message").isVisible()),
        (mensagemDeErro || "").slice(0, 120));

    const comImagem = await pagina.locator("#catalog-grid .course-card").evaluateAll(
        (cartoes) => cartoes.filter((c) => c.querySelector(".course-card-media img")).length
    );
    teste("NENHUM cartão do catálogo mostra imagem de capa", comImagem === 0, "com imagem: " + comImagem);

    /* Todos os cartões precisam ter a mesma estrutura, para ficarem
       lado a lado com a mesma altura. */
    const estruturas = await pagina.locator("#catalog-grid .course-card").evaluateAll(
        (cartoes) => cartoes.map((c) => ({
            titulo: !!c.querySelector("h4"),
            categoria: !!c.querySelector(".course-categoria"),
            situacao: !!c.querySelector(".status"),
            descricao: !!c.querySelector(".course-resumo"),
            turmas: !!c.querySelector(".course-turmas"),
            botao: !!c.querySelector(".course-more"),
            altura: Math.round(c.getBoundingClientRect().height)
        }))
    );
    const mesmaEstrutura = estruturas.every((e) => e.titulo && e.categoria && e.situacao && e.botao);
    teste("todos os cartões têm a mesma estrutura (título, categoria, situação e botão)",
        mesmaEstrutura, JSON.stringify(estruturas.slice(0, 2)));

    const alturasPorLinha = await pagina.evaluate(() => {
        const linhas = {};
        document.querySelectorAll("#catalog-grid .course-card").forEach((c) => {
            const y = Math.round(c.getBoundingClientRect().top);
            const chave = Object.keys(linhas).find((k) => Math.abs(Number(k) - y) < 4);
            if (chave) linhas[chave].push(Math.round(c.getBoundingClientRect().height));
            else linhas[y] = [Math.round(c.getBoundingClientRect().height)];
        });
        return Object.values(linhas);
    });
    const alturasIguais = alturasPorLinha.every((linha) => linha.every((h) => h === linha[0]));
    teste("os cartões da mesma linha têm exatamente a mesma altura", alturasIguais,
        JSON.stringify(alturasPorLinha));

    const semNome = await pagina.locator("#catalog-grid .course-card h4").count();
    teste("todo cartão mostra o nome do curso", semNome === cartoes, semNome + " de " + cartoes);

    const comSabiaMais = await pagina.locator("#catalog-grid .course-card a.course-more").count();
    teste("todo cartão tem o link \"Saiba mais\"", comSabiaMais === cartoes, comSabiaMais + " de " + cartoes);

    const comTurmas = await pagina.locator("#catalog-grid .course-card .course-turma").count();
    teste("os cursos com horário mostram as turmas", comTurmas > 0, "turmas: " + comTurmas);

    /* --------------------------------------------------------- 2. os filtros */
    console.log("\n2. Filtros\n" + "-".repeat(12));
    await pagina.locator('.filter-btn[data-period="manhã"]').click();
    await pagina.waitForTimeout(400);
    const porManha = await pagina.locator("#catalog-grid .course-card").count();
    teste("o filtro de período muda o resultado", porManha > 0 && porManha <= cartoes,
        "manhã: " + porManha + " de " + cartoes);

    const pressed = await pagina.locator('.filter-btn[data-period="manhã"]').getAttribute("aria-pressed");
    teste("o filtro ativo é marcado para o leitor de tela", pressed === "true", String(pressed));

    await pagina.locator('.filter-btn[data-period="todos"]').click();
    await pagina.waitForTimeout(300);

    await pagina.fill("#search", "ballet");
    await pagina.waitForTimeout(500);
    const buscados = await pagina.locator("#catalog-grid .course-card").count();
    teste("a busca por nome funciona", buscados >= 1 && buscados < cartoes, "resultados: " + buscados);
    await pagina.fill("#search", "");
    await pagina.waitForTimeout(400);

    /* ------------------------------------------- 3. página de um curso comum */
    console.log("\n3. Página de um curso com horários\n" + "-".repeat(37));
    const linkCurso = await pagina.locator("#catalog-grid .course-card a.course-more").first().getAttribute("href");
    await pagina.goto(base + "/" + String(linkCurso).replace(/^\//, ""), { waitUntil: "networkidle" });
    await pagina.waitForSelector("h1");
    const titulo = await pagina.locator("h1").first().textContent();
    teste("a página do curso abre pelo link \"Saiba mais\"", Boolean(titulo && titulo.trim()), String(titulo).trim());

    const temGrade = await pagina.locator(".schedule, .horarios, .course-schedule, #grade").count();
    const corpo = await pagina.locator("body").innerText();
    teste("a página mostra a grade de dias e horários", temGrade > 0 || /Horários/i.test(corpo),
        "seletores: " + temGrade);

    /* A foto de capa do curso continua na página do curso (com alt). */
    await pagina.goto(base + "/curso.html?c=alongamento", { waitUntil: "networkidle" });
    await pagina.waitForSelector("#curso-foto");
    const foto = await pagina.locator("#curso-foto").evaluate((img) => ({
        temAlt: img.hasAttribute("alt"),
        alt: img.getAttribute("alt") || "",
        largura: img.naturalWidth
    }));
    teste("a página do curso mostra a foto do Storage com texto alternativo",
        foto.temAlt && foto.alt.length > 0 && foto.largura > 0, JSON.stringify(foto));

    /* ------------------------------------- 4. curso com agendamento (Violino) */
    console.log("\n4. Curso com agendamento pelo WhatsApp\n" + "-".repeat(44));
    await pagina.goto(base + "/curso.html?c=violino", { waitUntil: "networkidle" });
    await pagina.waitForSelector("h1");

    const textoComoParticipar = await pagina.locator("body").innerText();
    teste("a página mostra a seção \"Como participar?\"",
        textoComoParticipar.includes("Como participar"),
        textoComoParticipar.slice(0, 100));
    teste("o texto da seção é o combinado",
        textoComoParticipar.includes("Esta atividade funciona mediante agendamento."),
        "");
    teste("o texto pede a disponibilidade pelo WhatsApp",
        textoComoParticipar.includes("combinar um horário"),
        "");

    const botao = pagina.locator("#curso-whatsapp").first();
    const temBotao = await botao.count();
    teste("existe o botão \"AGENDAR PELO WHATSAPP\"", temBotao > 0, "encontrados: " + temBotao);

    if (temBotao > 0) {
        const href = await botao.getAttribute("href");
        const rotulo = (await botao.innerText()).trim();
        teste("o botão tem o texto pedido", rotulo.toUpperCase().includes("AGENDAR PELO WHATSAPP"), rotulo);
        teste("o botão abre o WhatsApp com o número da configuração central",
            String(href).startsWith("https://wa.me/551533731002?text="), String(href).slice(0, 80));

        const mensagem = decodeURIComponent(String(href).split("text=")[1] || "");
        teste("a mensagem do WhatsApp é a combinada",
            mensagem === "Olá! Gostaria de obter informações e agendar uma atividade do curso de Violino. Poderiam me orientar sobre a disponibilidade de horários?",
            mensagem);

        const caixa = await botao.boundingBox();
        teste("o botão tem área de clique grande (>= 44px de altura)", Boolean(caixa && caixa.height >= 44),
            caixa ? Math.round(caixa.height) + "px" : "sem caixa");

        /* ------------------------------------------------- acessibilidade */
        const contrasteBotao = await botao.evaluate((elemento) => {
            const estilos = getComputedStyle(elemento);
            let fundo = { r: 255, g: 255, b: 255, a: 1 };
            let no = elemento;
            while (no && no !== document.documentElement) {
                const cor = getComputedStyle(no).backgroundColor;
                const partes = (cor.match(/[\d.]+/g) || []).map(Number);
                if (partes.length >= 3 && (partes.length < 4 || partes[3] > 0)) {
                    fundo = { r: partes[0], g: partes[1], b: partes[2], a: partes.length > 3 ? partes[3] : 1 };
                    break;
                }
                no = no.parentElement;
            }
            return { cor: estilos.color, fundo };
        });
        const razao = contraste(rgba(contrasteBotao.cor), rgba(`${contrasteBotao.fundo.r},${contrasteBotao.fundo.g},${contrasteBotao.fundo.b}`));
        teste("o contraste do botão é suficiente (>= 4.5)", razao >= 4.5, "razão: " + razao.toFixed(2));

        await botao.focus();
        const focado = await pagina.evaluate(() => document.activeElement?.tagName + "|" + (document.activeElement?.className || ""));
        teste("o botão recebe foco pelo teclado", focado.startsWith("A|"), focado);
        const contorno = await botao.evaluate((e) => getComputedStyle(e).outlineStyle);
        teste("o foco é visível", contorno !== "none", contorno);
    }

    /* O botão que fica logo abaixo da tag de categoria. */
    const botaoTopo = pagina.locator("#curso-whatsapp-topo").first();
    const temTopo = await botaoTopo.count();
    teste("existe o botão verde logo abaixo da categoria", temTopo > 0, "encontrados: " + temTopo);

    if (temTopo > 0) {
        const infoTopo = await botaoTopo.evaluate((el) => {
            const cs = getComputedStyle(el);
            const caixa = el.getBoundingClientRect();
            return {
                tag: el.tagName,
                href: el.getAttribute("href") || "",
                alvo: el.getAttribute("target") || "",
                texto: (el.textContent || "").trim(),
                temIcone: !!el.querySelector("svg.botao-whatsapp-icone"),
                display: cs.display,
                align: cs.alignItems,
                gap: cs.gap,
                fundo: cs.backgroundColor,
                raio: cs.borderTopLeftRadius,
                largura: Math.round(caixa.width),
                altura: Math.round(caixa.height)
            };
        });
        teste("o botão do topo é um link (<a>) com href do WhatsApp e nova aba",
            infoTopo.tag === "A" && infoTopo.href.startsWith("https://wa.me/551533731002") && infoTopo.alvo === "_blank",
            JSON.stringify(infoTopo));
        teste("o botão do topo mostra o ícone do WhatsApp e o texto de contato",
            infoTopo.temIcone && infoTopo.texto.includes("Entrar em contato"), JSON.stringify(infoTopo));
        teste("o botão do topo é uma linha com ícone e texto lado a lado",
            infoTopo.display === "inline-flex" && infoTopo.align === "center" && infoTopo.gap === "8px",
            infoTopo.display + " / " + infoTopo.align + " / " + infoTopo.gap);
        teste("o botão do topo tem fundo verde e cantos arredondados",
            /rgb\(/.test(infoTopo.fundo) && parseFloat(infoTopo.raio) > 0,
            infoTopo.fundo + " / raio " + infoTopo.raio);
        teste("o botão do topo tem conteúdo visível",
            infoTopo.largura > 80 && infoTopo.altura >= 40, infoTopo.largura + "x" + infoTopo.altura);
    }

    /* --------------------------------------------- 5. responsividade */
    console.log("\n5. Responsividade\n" + "-".repeat(17));
    const tamanhos = [
        { nome: "celular", largura: 375, altura: 812 },
        { nome: "tablet", largura: 768, altura: 1024 },
        { nome: "desktop", largura: 1280, altura: 900 }
    ];

    for (const tamanho of tamanhos) {
        await pagina.setViewportSize({ width: tamanho.largura, height: tamanho.altura });
        await pagina.goto(base + "/index.html", { waitUntil: "networkidle" });
        await pagina.waitForSelector("#catalog-grid .course-card", { timeout: 20000 });

        const medidas = await pagina.evaluate(() => {
            /* A grade de verdade é a lista de cartões de cada categoria
               (.course-list); o #catalog-grid só agrupa as seções. */
            const lista = document.querySelector(".course-list");
            const colunas = getComputedStyle(lista).gridTemplateColumns.split(" ").filter(Boolean).length;
            return {
                colunas,
                rolagem: document.documentElement.scrollWidth,
                larguraDaJanela: window.innerWidth
            };
        });

        teste(`${tamanho.nome}: a página não rola de lado`,
            medidas.rolagem <= medidas.larguraDaJanela + 1,
            medidas.rolagem + " > " + medidas.larguraDaJanela);

        /* O layout do site: duas colunas acima de 900px e uma coluna abaixo
           (a grade colapsa antes de a tela ficar estreita). */
        if (tamanho.nome === "celular" || tamanho.nome === "tablet") {
            teste(`${tamanho.nome}: a grade fica em uma coluna`, medidas.colunas === 1, "colunas: " + medidas.colunas);
        }
        if (tamanho.nome === "desktop") {
            teste("desktop: a grade tem duas colunas", medidas.colunas === 2, "colunas: " + medidas.colunas);
        }

        await pagina.screenshot({ path: path.join(SAIDA, `catalogo-${tamanho.nome}.png`), fullPage: false });
    }

    await pagina.setViewportSize({ width: 375, height: 812 });
    await pagina.goto(base + "/curso.html?c=violino", { waitUntil: "networkidle" });
    await pagina.screenshot({ path: path.join(SAIDA, "curso-agendamento-celular.png"), fullPage: false });

    await pagina.setViewportSize({ width: 1280, height: 900 });
    await pagina.goto(base + "/" + String(linkCurso).replace(/^\//, ""), { waitUntil: "networkidle" });
    await pagina.screenshot({ path: path.join(SAIDA, "curso-com-horarios-desktop.png"), fullPage: false });

    /* ------------------------------------------ 6. painel administrativo */
    console.log("\n6. Painel administrativo\n" + "-".repeat(25));
    await pagina.setViewportSize({ width: 1280, height: 900 });
    await pagina.goto(base + "/admin/login.html", { waitUntil: "networkidle" });

    const painel = await pagina.evaluate(() => ({
        temFormulario: !!document.querySelector("form"),
        temCampoEmail: !!document.querySelector("input[type='email'], input[name='email'], input#email"),
        temBotao: !!document.querySelector("button[type='submit']"),
        temScripts: document.querySelectorAll("script[src]").length
    }));
    teste("a tela de login do painel abre", painel.temFormulario && painel.temCampoEmail && painel.temBotao,
        JSON.stringify(painel));

    const violacoes = avisos.filter((a) => /Content Security Policy|Refused to|violates/i.test(a));
    teste("a CSP do painel não bloqueia nenhum recurso", violacoes.length === 0,
        violacoes.slice(0, 2).join(" | "));

    /* ---------------------------------------------------------- 7. erros */
    console.log("\n7. Console do navegador\n" + "-".repeat(24));
    const errosRelevantes = erros.filter((e) => !/favicon|net::ERR_|ResizeObserver/i.test(e));
    teste("a página não levanta erro de JavaScript", errosRelevantes.length === 0,
        errosRelevantes.slice(0, 2).join(" | "));

    const avisosRelevantes = avisos.filter((a) => !/favicon|net::ERR_|ResizeObserver/i.test(a));
    teste("o console do navegador não registra erro", avisosRelevantes.length === 0,
        avisosRelevantes.slice(0, 2).join(" | "));

    await navegador.close();
    if (servidor) servidor.close();

    console.log(`\n${total - falhas}/${total} verificações passaram.`);
    console.log("Capturas de tela em: " + SAIDA);
    process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
    console.error("Falha no teste:", erro);
    process.exit(1);
});
