#!/usr/bin/env node
/* =============================================================================
   testar-painel.mjs — testes de ponta a ponta do login do painel administrativo
   -----------------------------------------------------------------------------
   Executa a matriz de testes obrigatória do acesso administrativo:

     1. login com o administrador existente
     2. verificação do papel administrador
     3. acesso à página principal do painel
     4. atualização da página mantendo a sessão
     5. navegação entre páginas administrativas
     6. logout
     7. bloqueio de acesso administrativo sem autenticação
     8. bloqueio de acesso para usuário sem permissão
     9. (produção) o mesmo fluxo no endereço publicado

   COMO RODAR
     # painel local
     python3 -m http.server 8000
     node scripts/testar-painel.mjs --base=http://localhost:8000 \
       --email=conta@exemplo --senha=senha

     # produção
     node scripts/testar-painel.mjs --base=https://conexoes-polo1.vercel.app \
       --email=conta@exemplo --senha=senha

   CONTAS DE TESTE
     O script precisa de uma conta COM PAPEL e de uma conta SEM PERMISSÃO.
     A criação de contas pela Admin API é opcional e exige --criar-contas-teste
     além de SUPABASE_ACCESS_TOKEN. Contas existentes nunca são apagadas.

   SAÍDA
     Uma linha por teste (PASS / FAIL / SKIP) e código de saída 1 se
     algum teste falhar.
   ============================================================================= */

import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import process from "node:process";

const require = createRequire(import.meta.url);

function carregarPlaywright() {
    for (const caminho of ["playwright", "/usr/local/lib/node_modules/playwright", "playwright-core"]) {
        try {
            return require(caminho);
        } catch {
            // tenta o próximo
        }
    }
    throw new Error("Playwright não encontrado. Instale com: npm install -D playwright");
}

/* ------------------------------------------------------------- argumentos */

const args = process.argv.slice(2);
const opcoes = {
    base: process.env.PAINEL_BASE_URL || "http://localhost:8000",
    email: process.env.EMAIL_ADMIN || "",
    senha: process.env.SENHA_ADMIN || "",
    emailLeitor: process.env.EMAIL_LEITOR || "",
    senhaLeitor: process.env.SENHA_LEITOR || "",
    criarContasTeste: false,
    ajuda: false
};

for (const arg of args) {
    if (arg === "--base=") continue;
    if (arg.startsWith("--base=")) opcoes.base = arg.slice(7).replace(/\/$/, "");
    else if (arg.startsWith("--email=")) opcoes.email = arg.slice(8);
    else if (arg.startsWith("--senha=")) opcoes.senha = arg.slice(8);
    else if (arg.startsWith("--email-leitor=")) opcoes.emailLeitor = arg.slice(15);
    else if (arg.startsWith("--senha-leitor=")) opcoes.senhaLeitor = arg.slice(15);
    else if (arg === "--criar-contas-teste") opcoes.criarContasTeste = true;
    else if (arg === "--ajuda" || arg === "-h") opcoes.ajuda = true;
    else {
        console.error(`Opção desconhecida: ${arg}`);
        process.exit(2);
    }
}

/* ------------------------------------------------------------- resultado */

const resultados = [];

function registrar(nome, estado, detalhe = "") {
    resultados.push({ nome, estado, detalhe });
    const marca = estado === "PASS" ? "\x1b[32mPASS\x1b[0m" : estado === "FAIL" ? "\x1b[31mFAIL\x1b[0m" : "\x1b[33mSKIP\x1b[0m";
    console.log(`${marca}  ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
}

/* ------------------------------------------------- contas de teste (API) */

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const PROJECT_URL = `https://${PROJECT_REF}.supabase.co`;

async function serviceRole() {
    if (!opcoes.criarContasTeste) return "";
    const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
    if (!token) return "";

    const resposta = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    if (!resposta.ok) return "";

    const lista = await resposta.json();
    const normalizado = Array.isArray(lista) ? lista : lista.api_keys ?? [];

    for (const chave of normalizado) {
        const nome = (chave.name ?? chave.type ?? "").toLowerCase();
        if (nome.includes("service_role") || nome.includes("secret")) {
            return chave.api_key ?? chave.value ?? chave.key ?? "";
        }
    }
    return "";
}

async function adminApi(chave, caminho, { metodo = "GET", corpo } = {}) {
    const resposta = await fetch(`${PROJECT_URL}/auth/v1/admin/${caminho}`, {
        method: metodo,
        headers: {
            apikey: chave,
            Authorization: `Bearer ${chave}`,
            "Content-Type": "application/json"
        },
        body: corpo ? JSON.stringify(corpo) : undefined
    });

    const texto = await resposta.text();
    if (!resposta.ok) {
        throw new Error(`HTTP ${resposta.status}: ${texto.slice(0, 200)}`);
    }
    return texto ? JSON.parse(texto) : null;
}

async function criarConta(chave, email, senha, papel) {
    const appMetadata = { provider: "email", providers: ["email"] };
    if (papel) appMetadata.papel = papel;

    // Falha fechada em colisão: nunca apaga uma conta que o script não criou.
    const lista = await adminApi(chave, "users?page=1&per_page=200");
    for (const usuario of lista?.users ?? []) {
        if ((usuario.email ?? "").toLowerCase() === email.toLowerCase()) {
            throw new Error("Colisão no e-mail aleatório de teste; nenhuma conta existente foi removida.");
        }
    }

    const criado = await adminApi(chave, "users", {
        metodo: "POST",
        corpo: {
            email,
            password: senha,
            email_confirm: true,
            user_metadata: { nome: "Conta de teste" },
            app_metadata: appMetadata
        }
    });

    return criado?.id ?? "";
}

async function excluirConta(chave, id) {
    await adminApi(chave, `users/${encodeURIComponent(id)}`, { metodo: "DELETE" });
}

/* ------------------------------------------------------------- auxiliares */

async function entrar(page, email, senha) {
    // Cada cenário começa SEM sessão: se sobrar sessão do cenário anterior,
    // a página de login reencontra o usuário e redireciona antes do formulário
    // ser enviado — o teste passaria a medir a sessão velha, não a conta nova.
    await page.goto(`${opcoes.base}/admin/login.html`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
        try { window.localStorage.clear(); } catch {}
    });
    await page.goto(`${opcoes.base}/admin/login.html`, { waitUntil: "domcontentloaded" });
    await page.fill("#campo-email", email);
    await page.fill("#campo-senha", senha);
    await page.click("#entrar");

    // Entra no painel OU mostra a mensagem de recusa: qualquer um dos dois
    // é um desfecho válido do login.
    await page.waitForFunction(
        () =>
            !window.location.pathname.endsWith("login.html") ||
            ((document.querySelector("#login-erro")?.textContent || "").trim().length > 0),
        null,
        { timeout: 20000 }
    ).catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(400);
}

async function codigoDiagnostico(page) {
    return page.evaluate(() => {
        try {
            const bruto = sessionStorage.getItem("conexoes-polo1:diagnostico");
            const lista = bruto ? JSON.parse(bruto) : [];
            const ultimo = lista[lista.length - 1];
            return ultimo?.dados?.codigo ?? "";
        } catch {
            return "";
        }
    });
}

/** Último evento registrado pelo módulo de diagnóstico (ex.: "login.sem-papel"). */
async function eventoDiagnostico(page) {
    return page.evaluate(() => {
        try {
            const bruto = sessionStorage.getItem("conexoes-polo1:diagnostico");
            const lista = bruto ? JSON.parse(bruto) : [];
            return lista[lista.length - 1]?.evento ?? "";
        } catch {
            return "";
        }
    });
}

/* ------------------------------------------------------------------ testes */

async function executar() {
    const { chromium } = carregarPlaywright();
    const navegador = await chromium.launch({ args: ["--no-sandbox"] });
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await contexto.newPage();

    const chaves = await serviceRole();
    const contasCriadas = [];

    try {
        /* -- 7. Bloqueio de acesso administrativo sem autenticação --------- */
        await page.goto(`${opcoes.base}/admin/cursos.html`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(800);
        const semSessao = page.url().includes("login.html");
        registrar(
            "Bloqueio de acesso sem autenticação",
            semSessao ? "PASS" : "FAIL",
            semSessao ? `redirecionou para ${page.url()}` : `ficou em ${page.url()}`
        );

        /* -- 2. Credenciais inválidas -------------------------------------- */
        await page.goto(`${opcoes.base}/admin/login.html`, { waitUntil: "domcontentloaded" });
        let corpoTemPassword = false;
        const observarToken = (request) => {
            if (!request.url().includes("/auth/v1/token") || !request.postData()) return;
            try {
                const corpo = JSON.parse(request.postData());
                corpoTemPassword = Object.hasOwn(corpo, "password");
            } catch {
                corpoTemPassword = false;
            }
        };
        page.on("request", observarToken);
        await page.fill("#campo-email", opcoes.email || "inexistente@example.com");
        await page.fill("#campo-senha", "senha-errada-de-teste");
        await page.click("#entrar");
        await page.waitForTimeout(1200);
        page.off("request", observarToken);

        const mensagemErro = (await page.textContent("#login-erro").catch(() => ""))?.trim() ?? "";
        const codigo = await codigoDiagnostico(page);
        const erroCoberto = mensagemErro.length > 0;
        registrar(
            "Senha incorreta mostra mensagem de credencial inválida",
            erroCoberto && mensagemErro.includes("inválidos") ? "PASS" : "FAIL",
            `"${mensagemErro}" (código registrado: ${codigo || "nenhum"})`
        );

        registrar(
            "Diagnóstico registra o código real do erro",
            codigo ? "PASS" : "FAIL",
            codigo ? `código "${codigo}"` : "nenhum registro em sessionStorage"
        );
        registrar(
            "Corpo de /auth/v1/token contém password",
            corpoTemPassword ? "PASS" : "FAIL",
            corpoTemPassword ? "campo presente; valor não exibido" : "campo ausente na requisição observada"
        );

        /* -- 1, 2, 3. Login do administrador ------------------------------- */
        if (!opcoes.email || !opcoes.senha) {
            registrar("Login do administrador", "SKIP", "informe --email e --senha");
            registrar("Papel administrador reconhecido", "SKIP", "sem conta");
            registrar("Sessão mantida na atualização da página", "SKIP", "sem conta");
            registrar("Navegação entre páginas administrativas", "SKIP", "sem conta");
            registrar("Logout encerra a sessão", "SKIP", "sem conta");
        } else {
            await entrar(page, opcoes.email, opcoes.senha);
            const noPainel = page.url().includes("/admin/") && !page.url().includes("login.html");
            registrar(
                "Login do administrador",
                noPainel ? "PASS" : "FAIL",
                noPainel ? page.url() : `não entrou no painel (url: ${page.url()})`
            );

            if (noPainel) {
                const papel = (await page.textContent("#usuario-papel").catch(() => ""))?.trim() ?? "";
                registrar(
                    "Papel administrador reconhecido",
                    papel === "Administrador" ? "PASS" : "FAIL",
                    `cabeçalho mostra "${papel}"`
                );

                /* -- 4. Atualização mantendo a sessão ------------------------ */
                await page.reload({ waitUntil: "domcontentloaded" });
                await page.waitForTimeout(1200);
                const sessaoMantida = !page.url().includes("login.html");
                registrar(
                    "Sessão mantida na atualização da página",
                    sessaoMantida ? "PASS" : "FAIL",
                    sessaoMantida ? `continua em ${page.url()}` : `voltou para ${page.url()}`
                );

                /* -- 5. Navegação entre páginas ------------------------------ */
                await page.click('a[href="cursos.html"]');
                await page.waitForTimeout(1200);
                const navegou = page.url().includes("cursos.html") && !page.url().includes("login.html");
                registrar(
                    "Navegação entre páginas administrativas",
                    navegou ? "PASS" : "FAIL",
                    navegou ? page.url() : `não navegou (url: ${page.url()})`
                );

                /* -- 5b. Tela de administradores (Edge Function admin-usuarios) */
                await page.goto(`${opcoes.base}/admin/administradores.html`, { waitUntil: "domcontentloaded" });
                await page.waitForTimeout(2500);
                const telaAdministradores =
                    page.url().includes("administradores.html") && !page.url().includes("login.html");
                registrar(
                    "Administrador abre a tela de Administradores",
                    telaAdministradores ? "PASS" : "FAIL",
                    telaAdministradores ? page.url() : `não abriu (url: ${page.url()})`
                );

                /* -- 6. Logout --------------------------------------------- */
                await page.goto(`${opcoes.base}/admin/index.html`, { waitUntil: "domcontentloaded" });
                await page.waitForTimeout(1000);
                await page.click("#logout");
                await page.waitForTimeout(1200);
                const saiuParaLogin = page.url().includes("login.html");
                registrar(
                    "Logout encerra a sessão",
                    saiuParaLogin ? "PASS" : "FAIL",
                    saiuParaLogin ? page.url() : `não voltou ao login (url: ${page.url()})`
                );

                await page.goto(`${opcoes.base}/admin/index.html`, { waitUntil: "domcontentloaded" });
                await page.waitForTimeout(900);
                const bloqueadoDepois = page.url().includes("login.html");
                registrar(
                    "Painel bloqueado depois do logout",
                    bloqueadoDepois ? "PASS" : "FAIL",
                    bloqueadoDepois ? "redirecionou para o login" : `ainda acessa ${page.url()}`
                );
            }
        }

        /* -- 8. Bloqueio para usuário sem permissão ------------------------ */
        let emailSemPermissao = opcoes.emailLeitor;
        let senhaSemPermissao = opcoes.senhaLeitor;

        if (!emailSemPermissao && chaves) {
            const aleatorio = randomUUID().slice(0, 12);
            emailSemPermissao = `teste-leitor-${aleatorio}@conexoes-polo1.teste`;
            senhaSemPermissao = `Leitor-${aleatorio}-9f2a`;

            contasCriadas.push(await criarConta(chaves, emailSemPermissao, senhaSemPermissao, "leitor"));
        }

        if (!emailSemPermissao || !senhaSemPermissao) {
            registrar("Usuário sem permissão não abre páginas restritas", "SKIP",
                "informe --email-leitor/--senha-leitor ou defina SUPABASE_ACCESS_TOKEN");
        } else {
            await entrar(page, emailSemPermissao, senhaSemPermissao);
            const entrou = !page.url().includes("login.html");
            registrar(
                "Usuário com papel leitor entra no painel",
                entrou ? "PASS" : "FAIL",
                entrou ? page.url() : `não entrou (url: ${page.url()})`
            );

            if (entrou) {
                const linkAdmin = await page.locator('a[href="administradores.html"]').first();
                const escondido = (await linkAdmin.count()) === 0 || !(await linkAdmin.isVisible());
                registrar(
                    "Link de Administradores oculto para papel leitor",
                    escondido ? "PASS" : "FAIL",
                    escondido ? "link não aparece" : "link visível"
                );

                await page.goto(`${opcoes.base}/admin/administradores.html`, { waitUntil: "domcontentloaded" });
                await page.waitForTimeout(1500);
                // O painel pode devolver o leitor para o login (com aviso) ou
                // direto para a página inicial. O que NÃO pode acontecer é
                // entregar a página restrita.
                const bloqueado = !page.url().includes("administradores.html");
                registrar(
                    "Usuário sem permissão não abre páginas restritas",
                    bloqueado ? "PASS" : "FAIL",
                    bloqueado ? `redirecionado para ${page.url()}` : `abriu ${page.url()}`
                );
            }
        }

        /* -- 8b. Usuário autenticado SEM papel ---------------------------- */
        let emailSemPapel = process.env.EMAIL_SEM_PAPEL || "";
        let senhaSemPapel = process.env.SENHA_SEM_PAPEL || "";

        if (!emailSemPapel && chaves) {
            const aleatorio = randomUUID().slice(0, 12);
            emailSemPapel = `teste-sem-papel-${aleatorio}@conexoes-polo1.teste`;
            senhaSemPapel = `SemPapel-${aleatorio}-9f2a`;

            contasCriadas.push(await criarConta(chaves, emailSemPapel, senhaSemPapel, null));
        }

        if (!emailSemPapel || !senhaSemPapel) {
            registrar("Usuário sem papel é barrado", "SKIP",
                "defina EMAIL_SEM_PAPEL/SENHA_SEM_PAPEL ou SUPABASE_ACCESS_TOKEN");
        } else {
            await entrar(page, emailSemPapel, senhaSemPapel);
            const barrado = page.url().includes("login.html");
            const mensagem = (await page.textContent("#login-erro").catch(() => ""))?.trim() ?? "";
            // Barrado de verdade = autenticou e foi NEGADO por falta de papel.
            // Se o evento for "login.falha", a credencial nem chegou a ser
            // conferida — o teste não pode passar por acidente.
            const evento = await eventoDiagnostico(page);
            const barradoPorPapel = barrado && evento === "login.sem-papel";
            registrar(
                "Usuário sem papel é barrado",
                barradoPorPapel ? "PASS" : "FAIL",
                barradoPorPapel
                    ? `permissão negada: "${mensagem}"`
                    : barrado
                        ? `foi barrado, mas o evento do diagnóstico foi "${evento || "(nenhum)"}" (esperado login.sem-papel)`
                        : `entrou no painel (url: ${page.url()})`
            );
        }
    } finally {
        if (chaves) {
            for (const id of contasCriadas) {
                try {
                    await excluirConta(chaves, id);
                    try {
                        await adminApi(chaves, `users/${encodeURIComponent(id)}`);
                        registrar("Limpeza de conta E2E", "FAIL", "a conta ainda existe após exclusão");
                    } catch (erro) {
                        if (!String(erro?.message ?? erro).includes("HTTP 404")) {
                            registrar("Limpeza de conta E2E", "FAIL", "não foi possível confirmar a exclusão");
                        } else {
                            registrar("Limpeza de conta E2E", "PASS", "conta de teste removida e verificada");
                        }
                    }
                } catch {
                    registrar("Limpeza de conta E2E", "FAIL", "falha ao remover uma conta criada pelo teste");
                }
            }
        }
        await contexto.close();
        await navegador.close();
    }

    console.log("");
    const falhas = resultados.filter((r) => r.estado === "FAIL").length;
    const pulos = resultados.filter((r) => r.estado === "SKIP").length;
    console.log(`${resultados.length - falhas - pulos} passaram, ${falhas} falharam, ${pulos} pulados.`);

    if (falhas) process.exitCode = 1;
}

if (opcoes.ajuda) {
    console.log("Uso: node scripts/testar-painel.mjs [--base=URL] [--email=E] [--senha=S] [--email-leitor=E] [--senha-leitor=S] [--criar-contas-teste]");
    console.log("Contas temporárias só são criadas com --criar-contas-teste e SUPABASE_ACCESS_TOKEN; contas preexistentes nunca são removidas.");
} else {
    executar().catch((erro) => {
        console.error(`\n✗ ${erro.message}`);
        process.exit(1);
    });
}
