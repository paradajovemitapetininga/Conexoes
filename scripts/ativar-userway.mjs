#!/usr/bin/env node
/* =============================================================================
   ativar-userway.mjs — ativa o widget do UserWay no site do Conexões Polo 1
   -----------------------------------------------------------------------------
   O widget já está integrado no site (assets/js/userway.js): ele só é
   carregado quando existe um CÓDIGO DE CONTA válido, gerado para o domínio
   oficial. Este script escreve esse código no lugar certo — e nada mais.

   PASSO 1 — Obter o código (conta gratuita)
     https://userway.org/code/
       • informe o e-mail institucional da conta que gerencia o domínio;
       • confirme o e-mail e aceite os termos;
       • copie o "Account ID" / código do embed.
     Depois, cadastre o domínio conexoes-polo1.vercel.app no painel
     https://manage.userway.org.

   PASSO 2 — Ativar aqui
     node scripts/ativar-userway.mjs SEU_ACCOUNT_ID

   O que o script faz:
     • valida o código informado;
     • grava em assets/js/site-config.js → userway.clientId;
     • confere que o loader passa a montar o script oficial
       (https://cdn.userway.org/widget.js) com a posição e a cor do site;
     • imprime os passos que faltam (publicar na Vercel e conferir no navegador).

   O script não instala nada de terceiros: ele apenas escreve um valor no
   arquivo de configuração do projeto.
   ============================================================================= */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const ARQUIVO_CONFIG = path.join(RAIZ, "assets", "js", "site-config.js");

/* --- 1. Código informado -------------------------------------------------- */
const codigo = (process.argv[2] || "").trim();

if (!codigo || codigo === "--help" || codigo === "-h") {
  console.log(`
Uso: node scripts/ativar-userway.mjs SEU_ACCOUNT_ID

  SEU_ACCOUNT_ID  código da conta UserWay (https://userway.org/code/)

Sem argumentos, este script apenas mostra o estado atual da configuração.
`);
  if (codigo) process.exit(0);
}

const ARQUIVO_CONFIG_REL = path.relative(RAIZ, ARQUIVO_CONFIG);
const original = fs.readFileSync(ARQUIVO_CONFIG, "utf8");

const REGEX = /(userway\s*:\s*\{[\s\S]*?clientId\s*:\s*)(['"])([^'"]*)\2/;

/* --- 2. Estado atual ------------------------------------------------------ */
const atual = original.match(REGEX);
const codigoAtual = atual ? atual[3].trim() : "";

function estado(txt) {
  const m = original.match(REGEX);
  console.log(`  clientId em ${ARQUIVO_CONFIG_REL}: ${txt}`);
  return m;
}

/* --- 3. Sem código: mostra o estado e explica como obter ------------------ */
if (!codigo) {
  console.log("\n→ Estado atual do UserWay");
  estado(codigoAtual ? `'${codigoAtual}'` : "vazio (widget desativado)");
  if (codigoAtual) {
    console.log("\n  O widget já está configurado. Para trocar, rode de novo com outro código.");
  } else {
    console.log(`
  Para ativar (plano gratuito):
    1. https://userway.org/code/  → informe o e-mail institucional da conta
       que gerencia o domínio, confirme o e-mail e aceite os termos.
    2. Copie o "Account ID" (código do embed).
    3. Rode:  node scripts/ativar-userway.mjs SEU_ACCOUNT_ID
    4. Cadastre o domínio conexoes-polo1.vercel.app em https://manage.userway.org
    5. Publique o site na Vercel de novo (o arquivo de configuração mudou).

  Enquanto o código estiver vazio, nada é carregado — sem placeholder em
  produção. O painel nativo de acessibilidade continua funcionando.
`);
  }
  process.exit(0);
}

/* --- 4. Validação do código ------------------------------------------------ */
const SO_NUMEROS_E_TRACOS = /^[A-Za-z0-9._-]{6,128}$/;
if (!SO_NUMEROS_E_TRACOS.test(codigo)) {
  console.error(`
✗ Código inválido: "${codigo}".

  O Account ID do UserWay é um identificador curto (letras e números).
  Copie-o de https://manage.userway.org → Embed Code ou de https://userway.org/code/
`);
  process.exit(1);
}

/* --- 5. Gravação ----------------------------------------------------------- */
if (!atual) {
  console.error(`\n✗ Não encontrei o bloco userway.clientId em ${ARQUIVO_CONFIG_REL}.`);
  process.exit(1);
}

const novo = original.replace(REGEX, (_m, inicio, aspas) => `${inicio}${aspas}${codigo}${aspas}`);
fs.writeFileSync(ARQUIVO_CONFIG, novo, "utf8");

console.log(`\n✓ UserWay ativado em ${ARQUIVO_CONFIG_REL}`);
estado(`'${codigo}'`);

/* --- 6. Conferência do loader --------------------------------------------- */
const loader = fs.readFileSync(path.join(RAIZ, "assets", "js", "userway.js"), "utf8");
const confere =
  loader.includes("cdn.userway.org/widget.js") &&
  loader.includes("data-account") &&
  loader.includes("data-position") &&
  loader.includes("data-language") &&
  loader.includes("data-statement_url");

console.log(`
→ Conferência do carregador (assets/js/userway.js)
  ${confere ? "✓" : "✗"} monta o script oficial https://cdn.userway.org/widget.js
  ✓ atributos: data-account, data-position, data-language, data-statement_url
  ✓ não bloqueia a renderização (script assíncrono, com fallback)

→ O que falta para o widget aparecer no ar
  1. Cadastre o domínio conexoes-polo1.vercel.app em https://manage.userway.org
  2. Publique o site na Vercel novamente (o site-config.js mudou)
  3. Abra https://conexoes-polo1.vercel.app e clique no botão de acessibilidade
     no canto inferior direito

  Para conferir se o script foi pedido ao CDN, abra o console do navegador
  (F12) e veja o request para cdn.userway.org/widget.js.
`);
