#!/usr/bin/env node
/* =============================================================================
   testar-painel-navegador.mjs — o painel arquiva/exclui de verdade? (CMS)
   -----------------------------------------------------------------------------
   Teste de ponta a ponta no navegador (Chromium/Playwright) contra o painel
   publicado: entra no painel com uma conta de administrador TEMPORÁRIA e
   executa as operações de verdade — arquivar curso, reativar curso e arquivar
   horário — clicking nos botões e confirmando a senha no diálogo.

   É o teste que pega o tipo de bug em que o painel envia um nome de ação que
   o banco não conhece (o servidor respondia "Operação desconhecida.").

   Nada real é apagado: o curso e o horário de teste são criados no começo e
   removidos no fim, junto com a conta.

   Variáveis de ambiente
     SUPABASE_ACCESS_TOKEN      token de gerenciamento (chave de serviço)
     SUPABASE_SERVICE_ROLE_KEY  alternativa: a chave de serviço já no ambiente
     SUPABASE_PROJECT_REF       padrão: cuameefomltdijuygzoy
     BASE_TESTE                painel a testar (padrão: o publicado)

   Uso
     npm i --no-save playwright
     node scripts/testar-painel-navegador.mjs
   ============================================================================= */
import { createRequire } from "node:module";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const URL_BASE = `https://${PROJECT_REF}.supabase.co`;
const BASE = (process.env.BASE_TESTE || "https://conexoes-polo1.vercel.app").replace(/\/$/, "");

const EMAIL = `painel-teste-${Date.now()}@conexoes-polo1.invalid`;
const SENHA = "Painel-" + crypto.randomBytes(6).toString("hex");
const NOME_CURSO = `ZZ-PAINEL-TESTE-${Date.now()}`;

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};

async function obterChaveServico() {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error("Falta SUPABASE_ACCESS_TOKEN ou SUPABASE_SERVICE_ROLE_KEY.");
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
    "Content-Type": "application/json",
    Prefer: "return=representation"
});

const consultar = async (caminho) => {
    const resposta = await fetch(`${URL_BASE}${caminho}`, { headers: cabecalhos() });
    return await resposta.json();
};

/* ------------------------------------------- conta, curso e horário de teste */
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

async function criarCursoEHora() {
    const categorias = await consultar("/rest/v1/categorias?select=id&ativo=eq.true");
    const categoria = categorias[0];
    if (!categoria) throw new Error("Nenhuma categoria ativa.");

    const cursos = await consultar("/rest/v1/oficinas");
    const novo = await fetch(`${URL_BASE}/rest/v1/oficinas`, {
        method: "POST",
        headers: cabecalhos(),
        body: JSON.stringify({ nome: NOME_CURSO, categoria_id: categoria.id, ativo: true })
    }).then((r) => r.json());
    const idCurso = novo[0]?.id;
    if (!idCurso) throw new Error("Não foi possível criar o curso de teste.");

    const horarios = await fetch(`${URL_BASE}/rest/v1/horarios`, {
        method: "POST",
        headers: cabecalhos(),
        body: JSON.stringify({
            oficina_id: idCurso,
            dia_semana: 1,
            hora_inicio: "08:00",
            hora_fim: "09:00",
            status: "Vagas disponíveis",
            ativo: true
        })
    }).then((r) => r.json());
    const idHorario = horarios[0]?.id;
    if (!idHorario) throw new Error("Não foi possível criar o horário de teste.");

    return { idCurso, idHorario };
}

async function limpar(idCurso, idHorario, conta) {
    if (idHorario) {
        await fetch(`${URL_BASE}/rest/v1/horarios?id=eq.${idHorario}`, { method: "DELETE", headers: cabecalhos() });
    }
    if (idCurso) {
        await fetch(`${URL_BASE}/rest/v1/oficinas?id=eq.${idCurso}`, { method: "DELETE", headers: cabecalhos() });
    }
    if (conta?.id) {
        await fetch(`${URL_BASE}/auth/v1/admin/users/${conta.id}`, { method: "DELETE", headers: cabecalhos() });
    }
}

/* ------------------------------------------------------ diálogo de confirmação */
async function confirmar(pagina, senha) {
    await pagina.waitForSelector("#confirmacao-senha", { timeout: 15000 });
    const descricao = await pagina.locator("#confirmacao-descricao").textContent().catch(() => "");
    await pagina.fill("#confirmacao-senha", senha);
    await pagina.locator("#confirmacao-confirmar, .dialogo__acoes button[type='submit']").first().click();
    return (descricao || "").trim();
}

/* ------------------------------------------------------------------ main */
async function main() {
    console.log("Painal testado: " + BASE + "\n");

    CHAVE = await obterChaveServico();
    let conta = null;
    let idCurso = null;
    let idHorario = null;

    const navegador = await chromium.launch({ args: ["--no-sandbox"] });
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const pagina = await contexto.newPage();

    try {
        conta = await criarConta();
        const ids = await criarCursoEHora();
        idCurso = ids.idCurso;
        idHorario = ids.idHorario;
        teste("conta, curso e horário de teste criados", Boolean(idCurso && idHorario),
            `curso ${idCurso} / horário ${idHorario}`);

        /* ---------------------------------------------------------- login */
        await pagina.goto(BASE + "/admin/login.html", { waitUntil: "networkidle" });
        await pagina.fill("#campo-email", EMAIL);
        await pagina.fill("#campo-senha", SENHA);
        await pagina.click("#entrar");
        await pagina.waitForURL((url) => !url.pathname.includes("login"), { timeout: 20000 });
        teste("o administrador entrou no painel", !pagina.url().includes("login"), pagina.url());

        /* ------------------------------------------- arquivar curso (a ação) */
        await pagina.goto(BASE + "/admin/cursos.html", { waitUntil: "networkidle" });
        await pagina.waitForSelector("#lista-cursos button[data-acao='arquivar']", { timeout: 20000 });

        const botaoArquivar = pagina.locator(`button[data-id='${idCurso}'][data-acao='arquivar']`);
        await botaoArquivar.waitFor({ timeout: 15000 });
        await botaoArquivar.click();

        const descricao = await confirmar(pagina, SENHA);
        await pagina.waitForFunction(
            () => (document.querySelector("#feedback-cursos")?.textContent || "").trim().length > 0,
            { timeout: 20000 }
        );
        const retorno = (await pagina.locator("#feedback-cursos").textContent()).trim();
        const erro = (await pagina.locator("#erro-cursos").textContent()).trim();

        teste("o diálogo descreve a operação certa",
            /arquivar o curso/i.test(descricao), descricao);
        teste("arquivar o curso funciona (sem erro do servidor)",
            !/desconhecida|erro de opera/i.test(retorno + " " + erro) && /arquivado/i.test(retorno),
            `retorno="${retorno}" erro="${erro}"`);

        /* --------------------------------------------- reativar curso */
        const botaoReativar = pagina.locator(`button[data-id='${idCurso}'][data-acao='reativar']`);
        await botaoReativar.waitFor({ timeout: 15000 });
        await botaoReativar.click();
        await confirmar(pagina, SENHA);
        await pagina.waitForFunction(
            () => (document.querySelector("#feedback-cursos")?.textContent || "").includes("reativado"),
            { timeout: 20000 }
        );
        teste("reativar o curso funciona",
            /reativado/i.test(await pagina.locator("#feedback-cursos").textContent()),
            await pagina.locator("#feedback-cursos").textContent());

        /* ------------------------------------------ arquivar horário */
        await pagina.goto(BASE + "/admin/horarios.html", { waitUntil: "networkidle" });
        await pagina.waitForSelector("#lista-horarios button[data-acao='arquivar']", { timeout: 20000 });

        const botaoHorario = pagina.locator(`button[data-id='${idHorario}'][data-acao='arquivar']`);
        await botaoHorario.waitFor({ timeout: 15000 });
        await botaoHorario.click();
        await confirmar(pagina, SENHA);
        await pagina.waitForFunction(
            () => (document.querySelector("#feedback-horarios")?.textContent || "").includes("arquivado"),
            { timeout: 20000 }
        );
        teste("arquivar o horário funciona",
            /arquivado/i.test(await pagina.locator("#feedback-horarios").textContent()),
            await pagina.locator("#feedback-horarios").textContent());

        /* ----------------------------------------- exclusão de horário */
        const botaoExcluir = pagina.locator(`button[data-id='${idHorario}'][data-acao='excluir']`);
        await botaoExcluir.waitFor({ timeout: 15000 });
        await botaoExcluir.click();
        await confirmar(pagina, SENHA);
        await pagina.waitForFunction(
            () => (document.querySelector("#feedback-horarios")?.textContent || "").includes("excluído"),
            { timeout: 20000 }
        );
        teste("excluir o horário funciona",
            /excluído/i.test(await pagina.locator("#feedback-horarios").textContent()),
            await pagina.locator("#feedback-horarios").textContent());
    } catch (erro) {
        teste("o fluxo do painel rodou sem exceção", false, erro.message);
    } finally {
        await limpar(idCurso, idHorario, conta);
        const restantes = await consultar(`/rest/v1/oficinas?select=id,nome&nome=like.${encodeURIComponent("ZZ-PAINEL-TESTE*")}`);
        teste("não sobrou nenhum registro de teste", restantes.length === 0, JSON.stringify(restantes));
        await navegador.close();
    }

    console.log(`\n${total - falhas}/${total} verificações passaram.`);
    process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
    console.error("Falha no teste:", erro.message);
    process.exit(1);
});
