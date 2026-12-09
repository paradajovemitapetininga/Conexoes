#!/usr/bin/env node
/** Testes locais e sem rede para invariantes de autenticação e segurança do painel. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const carregar = async (relativo) => readFile(path.join(raiz, relativo), "utf8");
let aprovados = 0;
async function teste(nome, fn) {
    await fn();
    aprovados += 1;
    console.log(`PASS ${nome}`);
}

const authSource = await carregar("admin/js/authService.js");
let requisicaoLogin;
let requisicaoRecuperacao;
let requisicaoSenha;
let requisicaoSessao;
let codigoTroca;
const contextoAuth = {
    window: {
        supabaseClient: {
            auth: {
                signInWithPassword: async (payload) => {
                    requisicaoLogin = payload;
                    return { data: { user: { id: "teste" } }, error: null };
                },
                resetPasswordForEmail: async (...args) => {
                    requisicaoRecuperacao = args;
                    return { error: null };
                },
                updateUser: async (payload) => {
                    requisicaoSenha = payload;
                    return { data: { user: { id: "teste" } }, error: null };
                },
                setSession: async (payload) => {
                    requisicaoSessao = payload;
                    return { data: { session: { access_token: "sessao-teste" } }, error: null };
                },
                exchangeCodeForSession: async (code) => {
                    codigoTroca = code;
                    return { data: { session: { access_token: "sessao-pkce" } }, error: null };
                }
            }
        }
    },
    Object,
    Number,
    String,
    RegExp
};
const auth = vm.runInNewContext(`${authSource}\nauthService;`, contextoAuth);
await auth.signIn("  PESSOA@EXEMPLO.COM ", "senha-de-teste");

await teste("signIn envia email normalizado e a chave password", () => {
    assert.deepEqual(JSON.parse(JSON.stringify(requisicaoLogin)), {
        email: "pessoa@exemplo.com",
        password: "senha-de-teste"
    });
    assert.equal(Object.hasOwn(requisicaoLogin, "senha"), false);
});

await auth.solicitarRecuperacao("  PESSOA@EXEMPLO.COM ", "https://conexoes-polo1.vercel.app/admin/login.html");
await auth.definirNovaSenha("senha-nova-de-teste");
await auth.instalarSessaoRecuperacao("access-teste", "refresh-teste");
await auth.trocarCodigoRecuperacao("codigo-unico-teste");

await teste("recuperação envia redirect de produção e email normalizado", () => {
    assert.deepEqual(JSON.parse(JSON.stringify(requisicaoRecuperacao)), [
        "pessoa@exemplo.com",
        { redirectTo: "https://conexoes-polo1.vercel.app/admin/login.html" }
    ]);
});

await teste("troca de senha e callback usam as operações Auth esperadas", () => {
    assert.deepEqual(JSON.parse(JSON.stringify(requisicaoSenha)), { password: "senha-nova-de-teste" });
    assert.deepEqual(JSON.parse(JSON.stringify(requisicaoSessao)), {
        access_token: "access-teste",
        refresh_token: "refresh-teste"
    });
    assert.equal(codigoTroca, "codigo-unico-teste");
});

await teste("tela implementa recuperação com confirmação e mensagem anti-enumeração", async () => {
    const html = await carregar("admin/login.html");
    const login = await carregar("admin/js/pages/login.js");
    assert.match(html, /id="form-recuperacao"/);
    assert.match(html, /id="form-nova-senha"/);
    assert.match(html, /id="campo-confirmar-senha"/);
    assert.match(login, /Se houver uma conta para esse e-mail/);
    assert.match(login, /REDIRECT_RECUPERACAO\s*=\s*"https:\/\/conexoes-polo1\.vercel\.app\/admin\/login\.html"/);
    assert.match(login, /limparURLRecuperacao\(\)/);
    assert.doesNotMatch(login, /diagnostico\.registrar\([^\n]*(?:access_token|refresh_token|email)/i);
});

await teste("rótulos e chaves internas são únicos e alinhados às Edge Functions", async () => {
    const usuarios = await carregar("supabase/functions/admin-usuarios/index.ts");
    const ops = await carregar("supabase/functions/admin-ops/index.ts");
    assert.deepEqual([...auth.PAPEIS].sort(), ["administrador", "editor", "leitor"]);
    assert.equal(auth.ROTULOS_PAPEL.administrador, "Administrador");
    assert.equal(auth.ROTULOS_PAPEL.editor, "Operador");
    assert.equal(auth.ROTULOS_PAPEL.leitor, "Usuário");
    for (const fonte of [usuarios, ops]) {
        const achado = fonte.match(/const PAPEIS\s*=\s*\[([^\]]+)\]/);
        assert.ok(achado, "lista PAPEIS explícita na Edge Function");
        const papeis = [...achado[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]).sort();
        assert.deepEqual(papeis, [...auth.PAPEIS].sort());
    }
});

await teste("autorização nega papel vazio, inválido e páginas restritas", () => {
    for (const papel of ["", "root", null, undefined]) {
        assert.equal(auth.permitido("index.html", papel), false);
    }
    assert.equal(auth.permitido("administradores.html", "editor"), false);
    assert.equal(auth.permitido("historico.html", "leitor"), false);
    assert.equal(auth.permitido("historico.html", "editor"), true);
    assert.equal(auth.permitido("mural.html", "leitor"), false);
    assert.equal(auth.permitido("mural.html", "editor"), true);
    assert.equal(auth.permitido("mural.html", "administrador"), true);
    assert.equal(auth.permitido("index.html", "leitor"), true);
    assert.equal(auth.papelDe({ user_metadata: { papel: "administrador" } }), "");
    assert.equal(auth.papelDe({ app_metadata: { papel: "editor" } }), "editor");
});

await teste("HTML do painel fixa uma versão única com SRI e crossorigin", async () => {
    const arquivos = ["administradores.html", "categorias.html", "cursos.html", "historico.html", "horarios.html", "index.html", "login.html", "mural.html", "professores.html"];
    const tags = [];
    for (const arquivo of arquivos) {
        const html = await carregar(`admin/${arquivo}`);
        const tag = html.match(/<script[^>]+supabase-js[^>]+><\/script>/);
        assert.ok(tag, `${arquivo} carrega o SDK`);
        assert.match(tag[0], /@2\.118\.0\/dist\/umd\/supabase\.min\.js/);
        assert.match(tag[0], /integrity="sha384-[A-Za-z0-9+/=]+"/);
        assert.match(tag[0], /crossorigin="anonymous"/);
        tags.push(tag[0]);
    }
    assert.equal(new Set(tags).size, 1, "mesma tag nas nove páginas");
});

await teste("Vercel limita headers de segurança à área /admin", async () => {
    const config = JSON.parse(await carregar("vercel.json"));
    const regra = config.headers.find((item) => item.source === "/admin/:path*");
    assert.ok(regra);
    const mapa = Object.fromEntries(regra.headers.map(({ key, value }) => [key.toLowerCase(), value]));
    assert.equal(mapa["cache-control"], "no-store");
    assert.equal(mapa["x-frame-options"], "DENY");
    assert.equal(mapa["x-content-type-options"], "nosniff");
    assert.equal(mapa["referrer-policy"], "no-referrer");
    assert.match(mapa["content-security-policy"], /https:\/\/cdn\.jsdelivr\.net/);
    assert.match(mapa["content-security-policy"], /wss:\/\/\*\.supabase\.co/);
    assert.equal(config.headers.some((item) => item.source === "/:path*"), false);
});

await teste("Edge Functions fixam CORS sem wildcard e não mostram perfil vazio como Usuário", async () => {
    const usuarios = await carregar("supabase/functions/admin-usuarios/index.ts");
    const ops = await carregar("supabase/functions/admin-ops/index.ts");
    for (const fonte of [usuarios, ops]) {
        assert.match(fonte, /Deno\.env\.get\("ALLOWED_ORIGIN"\)/);
        assert.match(fonte, /"http:\/\/localhost:8000"/);
        assert.match(fonte, /ORIGENS_PERMITIDAS\.has\(origem\)/);
        assert.doesNotMatch(fonte, /Access-Control-Allow-Origin"\s*:\s*"\*"/);
    }
    assert.match(usuarios, /papel: typeof user\.app_metadata\?\.papel === "string" \? user\.app_metadata\.papel : ""/);
    assert.match(usuarios, /!PAPEIS\.includes\(papel as Papel\)/);
    assert.match(usuarios, /viaSetup && acao !== "criar"/);
});

await teste("E2E exige opt-in e não duplica contas temporárias", async () => {
    const script = await carregar("scripts/testar-painel.mjs");
    assert.match(script, /if \(!opcoes\.criarContasTeste\) return "";\s+const token = process\.env\.SUPABASE_ACCESS_TOKEN/);
    assert.match(script, /Colisão no e-mail aleatório de teste; nenhuma conta existente foi removida/);
    assert.doesNotMatch(script, /await criarConta\([^\n]+\);\s*\n\s*contasCriadas\.push\(await criarConta/);
});

console.log(`\n${aprovados} testes passaram.`);
