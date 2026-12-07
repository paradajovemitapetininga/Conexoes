#!/usr/bin/env node
/* =============================================================================
   testar-realtime.mjs — o catálogo se atualiza sozinho? (CMS, parte 4)
   -----------------------------------------------------------------------------
   Este script prova, contra o Supabase REAL, que uma mudança no banco chega ao
   navegador que está com o site aberto (Realtime). É o que permite ao
   administrador publicar um curso e ver o site mudar sem novo deploy.

   Como funciona
     1. Abre um canal Realtime com a chave pública (o mesmo caminho do site).
     2. Cria um curso de teste, altera e apaga — cada passo é um evento.
     3. Confere se os três eventos chegaram ao canal.
     4. Apaga o curso de teste e fecha o canal. Nenhum registro real é tocado.

   Variáveis de ambiente
     SUPABASE_ACCESS_TOKEN        token de gerenciamento (chave de serviço)
     SUPABASE_PUBLISHABLE_KEY     chave pública (padrão: a que está no site)
     SUPABASE_PROJECT_REF         padrão: cuameefomltdijuygzoy

   Uso
     npm i --no-save @supabase/supabase-js
     node scripts/testar-realtime.mjs
   ============================================================================= */
import { createClient } from "@supabase/supabase-js";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const URL_BASE = `https://${PROJECT_REF}.supabase.co`;
const CHAVE_PUBLICA = process.env.SUPABASE_PUBLISHABLE_KEY
    || "sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu";

const NOME_TESTE = `ZZ-REALTIME-${Date.now()}`;

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function main() {
    CHAVE = await obterChaveServico();

    const categorias = await consultar("/rest/v1/categorias?select=id&ativo=eq.true");
    const categoria = categorias[0];
    if (!categoria) throw new Error("Nenhuma categoria ativa no banco.");

    /* 1) Canal Realtime, como o site abre. */
    const anon = createClient(URL_BASE, CHAVE_PUBLICA, { auth: { persistSession: false } });
    const eventos = [];
    let estadoCanal = "";

    const canal = anon
        .channel("teste-catalogo-conexoes")
        .on("postgres_changes", { event: "*", schema: "public", table: "oficinas" },
            (p) => eventos.push({ tabela: "oficinas", evento: p.eventType }))
        .on("postgres_changes", { event: "*", schema: "public", table: "horarios" },
            (p) => eventos.push({ tabela: "horarios", evento: p.eventType }))
        .subscribe((estado) => { estadoCanal = estado; });

    for (let i = 0; i < 20 && estadoCanal !== "SUBSCRIBED"; i += 1) await esperar(500);
    teste("o canal Realtime abriu com a chave pública", estadoCanal === "SUBSCRIBED", estadoCanal);

    /* 2) Mudanças de verdade no banco. */
    const criacao = await fetch(`${URL_BASE}/rest/v1/oficinas`, {
        method: "POST",
        headers: cabecalhos(),
        body: JSON.stringify({ nome: NOME_TESTE, categoria_id: categoria.id, ativo: true })
    });
    const novo = (await criacao.json())[0] || {};
    teste("o curso de teste foi criado", Boolean(novo.id), JSON.stringify(novo).slice(0, 160));
    await esperar(2500);

    await fetch(`${URL_BASE}/rest/v1/oficinas?id=eq.${novo.id}`, {
        method: "PATCH",
        headers: cabecalhos(),
        body: JSON.stringify({ descricao_curta: "Alterado pelo teste de Realtime." })
    });
    await esperar(2500);

    await fetch(`${URL_BASE}/rest/v1/oficinas?id=eq.${novo.id}`, {
        method: "DELETE",
        headers: cabecalhos()
    });
    await esperar(2500);

    /* 3) O que chegou no canal. */
    const office = eventos.filter((e) => e.tabela === "oficinas").map((e) => e.evento);
    teste("o navegador recebe o INSERT de um curso novo", office.includes("INSERT"), office.join(","));
    teste("o navegador recebe o UPDATE de uma edição", office.includes("UPDATE"), office.join(","));
    teste("o navegador recebe o DELETE de uma exclusão", office.includes("DELETE"), office.join(","));

    /* 4) Limpeza. */
    const antes = await consultar(`/rest/v1/oficinas?select=id,nome&nome=like.${encodeURIComponent("ZZ-REALTIME*")}`);
    for (const registro of antes) {
        await fetch(`${URL_BASE}/rest/v1/oficinas?id=eq.${registro.id}`, {
            method: "DELETE",
            headers: cabecalhos()
        });
    }
    const depois = await consultar(`/rest/v1/oficinas?select=id,nome&nome=like.${encodeURIComponent("ZZ-REALTIME*")}`);
    teste("não sobrou nenhum registro de teste", depois.length === 0, JSON.stringify(depois));

    await anon.removeChannel(canal);

    console.log(`\n${total - falhas}/${total} verificações passaram.`);
    process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
    console.error("Falha no teste:", erro.message);
    process.exit(1);
});
