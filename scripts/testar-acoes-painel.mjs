#!/usr/bin/env node
/* =============================================================================
   testar-acoes-painel.mjs — o painel envia o nome de ação que o banco aceita?
   -----------------------------------------------------------------------------
   O painel chama a Edge Function admin-ops com um "acao" (por exemplo
   "arquivar_curso"). O banco só aceita os nomes que existem em
   admin_executar; qualquer outro devolve "Operação desconhecida.".

   Este teste confere, de forma estática, que TODA ação que o painel pode
   enviar existe em admin_executar. É o que pega o tipo de bug em que o botão
   da tabela manda "arquivar" e o banco espera "arquivar_curso".

   A resolução das ações olha só para dentro da função onde a chamada
   acontece: é por isso que uma variável "acao" declarada no formulário não
   mascara a ação que a tabela realmente envia.

   Usa só arquivos do repositório: não precisa de rede nem de banco.

   Uso
     node scripts/testar-acoes-painel.mjs
   ============================================================================= */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA_MIGRATIONS = path.join(RAIZ, "supabase", "migrations");
const PASTA_PAGINAS = path.join(RAIZ, "admin", "js", "pages");

const VERBOS_DA_TABELA = ["arquivar", "reativar", "excluir"];

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};

/* --------------------------------------------------- ações do banco (SQL) */
/* O executor versionado mais recente mantém as ações anteriores por meio de
   admin_executar_legado e despacha as ações do mural para uma função própria. */
function acoesDoBanco() {
    const arquivos = fs.readdirSync(PASTA_MIGRATIONS)
        .filter((n) => n.endsWith(".sql"))
        .sort();

    const acoes = new Set();
    let arquivo = null;
    for (const nome of arquivos) {
        const texto = fs.readFileSync(path.join(PASTA_MIGRATIONS, nome), "utf8");
        if (/create or replace function public\.admin_executar(?:_legado)?\s*\(/i.test(texto)) {
            arquivo = nome;
            const reAcao = /p_acao\s*=\s*'([a-z_]+)'/g;
            let achado;
            while ((achado = reAcao.exec(texto)) !== null) acoes.add(achado[1]);

            const blocos = texto.matchAll(/p_acao\s+in\s*\(([^)]*)\)/gi);
            for (const bloco of blocos) {
                for (const acao of bloco[1].matchAll(/'([a-z_]+)'/g)) acoes.add(acao[1]);
            }
        }
    }
    return { acoes: [...acoes].sort(), arquivo };
}

/* --------------------------------------------- corpo de cada função JS */
/* Devolve [{ nome, inicio, fim }] para resolver "const X = ..." dentro da
   função em que a chamada acontece (e não no arquivo inteiro). */
function corposDeFuncoes(texto) {
    const corpos = [];
    const re = /function\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g;
    let achado;
    while ((achado = re.exec(texto)) !== null) {
        const abre = texto.indexOf("{", achado.index + achado[0].length);
        if (abre < 0) continue;
        let nivel = 0;
        let fim = abre;
        for (let i = abre; i < texto.length; i += 1) {
            if (texto[i] === "{") nivel += 1;
            else if (texto[i] === "}") {
                nivel -= 1;
                if (nivel === 0) { fim = i + 1; break; }
            }
        }
        corpos.push({ nome: achado[1], inicio: abre, fim });
    }
    return corpos;
}

function corpoQueContem(corpos, posicao) {
    let escolhido = null;
    for (const corpo of corpos) {
        if (corpo.inicio <= posicao && posicao <= corpo.fim) {
            if (!escolhido || (corpo.fim - corpo.inicio) < (escolhido.fim - escolhido.inicio)) {
                escolhido = corpo;
            }
        }
    }
    return escolhido;
}

/* ------------------------------------------------------- ações do painel */
function acoesDeArgumento(argumento, corpo, verbos) {
    const achados = new Set();

    if (argumento === "acaoApi") {
        return new Set(["publicar_publicacao", "despublicar_publicacao", "arquivar_publicacao", "excluir_publicacao"]);
    }

    const literal = /^['"`]([a-z_]+)['"`]$/.exec(argumento);
    if (literal) {
        achados.add(literal[1]);
        return achados;
    }

    const ternario = /\?\s*['"`]([a-z_]+)['"`]\s*:\s*['"`]([a-z_]+)['"`]$/.exec(argumento);
    if (ternario) {
        achados.add(ternario[1]);
        achados.add(ternario[2]);
        return achados;
    }

    /* `${acaoTela}_curso` → os três verbos da tabela com o sufixo. */
    const modelo = /^\`\$\{([a-zA-Z_]+)\}([a-z_]*)\`$/.exec(argumento);
    if (modelo) {
        for (const verbo of VERBOS_DA_TABELA) achados.add(verbo + modelo[2]);
        return achados;
    }

    /* Identificador: procura a declaração DENTRO da função da chamada. */
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(argumento)) {
        const reDeclaracao = new RegExp("const\\s+" + argumento + "\\s*=\\s*([^;\\n]+);", "g");
        let declaracao;
        while ((declaracao = reDeclaracao.exec(corpo)) !== null) {
            for (const acao of acoesDeArgumento(declaracao[1].trim(), corpo, verbos)) achados.add(acao);
        }
        if (achados.size) return achados;
    }

    /* O gerenciador do mural compõe `${acao}_publicacao` depois de tratar
       `despublicar` como ação distinta; valide todas as possibilidades reais. */
    if (/^`\$\{acao\s*===\s*["']despublicar["']\s*\?\s*["']despublicar["']\s*:\s*acao\}_publicacao`$/.test(argumento)) {
        for (const acao of ["publicar_publicacao", "despublicar_publicacao", "arquivar_publicacao", "excluir_publicacao"]) {
            achados.add(acao);
        }
        return achados;
    }

    /* Não deu para resolver: o valor vem de fora (por exemplo o atributo
       data-acao do botão). Nesse caso a ação enviada é o verbo cru —
       exatamente o que o banco não aceita. */
    for (const verbo of verbos) achados.add(verbo);
    return achados;
}

function acoesDoPainel() {
    const resultado = [];
    for (const nome of fs.readdirSync(PASTA_PAGINAS).filter((n) => n.endsWith(".js"))) {
        const texto = fs.readFileSync(path.join(PASTA_PAGINAS, nome), "utf8");
        const corpos = corposDeFuncoes(texto);

        /* Verbos comparados na página (o que o botão pode mandar). */
        const verbos = new Set();
        const reVerbo = /===\s*['"]([a-z]+)['"]/g;
        let v;
        while ((v = reVerbo.exec(texto)) !== null) {
            if (VERBOS_DA_TABELA.includes(v[1])) verbos.add(v[1]);
        }
        const listaVerbos = [...verbos].length ? [...verbos] : VERBOS_DA_TABELA;

        const re = /api\.executar\(\s*([^,]+),/g;
        let achado;
        while ((achado = re.exec(texto)) !== null) {
            const argumento = achado[1].trim();
            const corpo = corpoQueContem(corpos, achado.index);
            const trecho = corpo ? texto.slice(corpo.inicio, corpo.fim) : texto;
            const acoes = acoesDeArgumento(argumento, trecho, listaVerbos);
            resultado.push({ pagina: nome, argumento, acoes: [...acoes] });
        }
    }
    return resultado;
}

/* ------------------------------------------------------------------ main */
const { acoes: acoesBanco, arquivo } = acoesDoBanco();

console.log("Ações aceitas por admin_executar (" + arquivo + "): " + acoesBanco.length);
teste("a migration com admin_executar foi encontrada", Boolean(arquivo), String(arquivo));
teste("o banco aceita as ações básicas de arquivar e excluir",
    ["arquivar_curso", "reativar_curso", "excluir_curso",
     "arquivar_horario", "reativar_horario", "excluir_horario",
     "arquivar_categoria", "reativar_categoria", "excluir_categoria",
     "arquivar_professor", "reativar_professor", "excluir_professor"]
        .every((a) => acoesBanco.includes(a)),
    acoesBanco.join(", "));

const painel = acoesDoPainel();
console.log("\nChamadas de api.executar() no painel: " + painel.length + "\n" + "-".repeat(46));

let desconhecidas = [];
const vistas = new Set();

for (const chamada of painel) {
    for (const acao of chamada.acoes) {
        const chave = chamada.pagina + ":" + acao;
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        const ok = acoesBanco.includes(acao);
        if (!ok) desconhecidas.push(chamada.pagina + " → " + acao);
        teste(chamada.pagina + ": a ação \"" + acao + "\" existe em admin_executar", ok,
            "ações do banco: " + acoesBanco.join(", "));
    }
}

teste("nenhuma ação do painel é desconhecida pelo banco", desconhecidas.length === 0,
    desconhecidas.join(" | "));

console.log(`\n${total - falhas}/${total} verificações passaram.`);
process.exit(falhas ? 1 : 0);
