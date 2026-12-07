#!/usr/bin/env node
/**
 * Migrar as imagens dos cursos do repositório para o bucket do Supabase.
 *
 * Por que este script existe
 *   As quatro imagens do site estavam em assets/cursos/*.svg, dentro do
 *   repositório, e eram referenciadas por um arquivo JavaScript (o antigo
 *   curso-conteudo.js). Com o CMS, a imagem passa a morar no Storage: o
 *   banco guarda o CAMINHO do arquivo (oficinas.imagem_path) e o site monta
 *   a URL pública.
 *
 *   O SVG é um formato que o bucket não aceita (a lista é JPG/PNG/WEBP), então
 *   cada SVG é convertido para PNG antes de ser enviado. Os arquivos
 *   originais continuam no repositório: nada é apagado.
 *
 * O que o script faz
 *   1. Converte cada SVG em PNG (rsvg-convert, 1200x675, 16:9).
 *   2. Descobre o id do curso pelo identificador (slug).
 *   3. Envia o PNG para o bucket público "catalogo-cursos", em
 *      cursos/<id-do-curso>/<slug>.png.
 *   4. Grava o caminho em oficinas.imagem_path.
 *   5. Confere se a imagem está acessível pela URL pública.
 *
 * Variáveis de ambiente
 *   SUPABASE_URL             (padrão: o projeto do Conexões Polo 1)
 *   SUPABASE_SERVICE_ROLE_KEY  chave de serviço: só no servidor, nunca no
 *                             repositório nem no navegador.
 *
 * Uso
 *   node scripts/migrar-imagens-curso.mjs            # envia o que falta
 *   node scripts/migrar-imagens-curso.mjs --forcar    # reenvia tudo
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://cuameefomltdijuygzoy.supabase.co";
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BUCKET = "catalogo-cursos";
const LARGURA = 900;
const ALTURA = 506;
const FORCAR = process.argv.includes("--forcar");

/* Os quatro cursos que tinham imagem. O texto alternativo já está no banco
   (copiado pela migration da Parte 1) e não é alterado aqui. */
const IMAGENS = [
    { slug: "alongamento", arquivo: "assets/cursos/alongamento.svg" },
    { slug: "jazz-intermediario", arquivo: "assets/cursos/jazz-intermediario.svg" },
    { slug: "capoeira", arquivo: "assets/cursos/capoeira.svg" },
    { slug: "tenis-de-mesa", arquivo: "assets/cursos/tenis-de-mesa.svg" }
];

if (!SERVICE_ROLE) {
    console.error("Falta a variável SUPABASE_SERVICE_ROLE_KEY. Rode com a chave de serviço no ambiente.");
    process.exit(1);
}

const cabecalhos = {
    apikey: SERVICE_ROLE,
    Authorization: `Bearer ${SERVICE_ROLE}`,
    "Content-Type": "application/json"
};

async function pedir(metodo, caminho, corpo) {
    const resposta = await fetch(`${SUPABASE_URL}${caminho}`, {
        method: metodo,
        headers: cabecalhos,
        body: corpo ? JSON.stringify(corpo) : undefined
    });
    const texto = await resposta.text();
    if (!resposta.ok) {
        throw new Error(`${metodo} ${caminho} → ${resposta.status}: ${texto.slice(0, 300)}`);
    }
    return texto ? JSON.parse(texto) : null;
}

/** Reduz o peso do PNG sem perder qualidade visível.
 *  As ilustrações são de cores chapadas: uma paleta de 256 cores corta o
 *  arquivo pela metade (o PNG direto passa de 1 MB). Tenta o Pillow
 *  (Python) e, na falta dele, o ImageMagick. Sem nenhum dos dois, o PNG
 *  é enviado como está. */
const CODIGO_PILLOW = [
    "import sys",
    "from PIL import Image",
    "im = Image.open(sys.argv[1]).convert('RGBA')",
    "fundo = Image.new('RGBA', im.size, (255, 255, 255, 255))",
    "fundo.alpha_composite(im)",
    "paleta = fundo.convert('RGB').quantize(colors=256, method=Image.FASTOCTREE)",
    "paleta.save(sys.argv[2], optimize=True)"
].join("\n");

function otimizarPng(origem, destino) {
    const tentativas = [
        ["python3", ["-c", CODIGO_PILLOW, origem, destino]],
        ["convert", [origem, "-strip", "-colors", "256", "-define", "png:compression-level=9", destino]]
    ];

    for (const [comando, argumentos] of tentativas) {
        try {
            execFileSync(comando, argumentos, { stdio: "ignore" });
            return true;
        } catch (erro) {
            /* Tenta a próxima ferramenta. */
        }
    }
    return false;
}

/** Converte o SVG em PNG com rsvg-convert e reduz o peso do arquivo. */
function converterParaPng(origem, destino) {
    execFileSync("rsvg-convert", [
        "-w", String(LARGURA),
        "-h", String(ALTURA),
        "-f", "png",
        "-o", destino,
        origem
    ], { stdio: "inherit" });

    if (!otimizarPng(destino, destino + ".otimizado")) return;
    writeFileSync(destino, readFileSync(destino + ".otimizado"));
    rmSync(destino + ".otimizado", { force: true });
}

const pastaTemporaria = mkdtempSync(join(tmpdir(), "conexoes-imagens-"));
let enviadas = 0;
let ignoradas = 0;

try {
    for (const imagem of IMAGENS) {
        const cursos = await pedir(
            "GET",
            `/rest/v1/oficinas?select=id,slug,imagem_path&slug=eq.${encodeURIComponent(imagem.slug)}`
        );

        if (!cursos || !cursos.length) {
            console.error(`✗ Curso não encontrado no banco: ${imagem.slug}`);
            process.exitCode = 1;
            continue;
        }

        const curso = cursos[0];
        const caminho = `cursos/${curso.id}/${imagem.slug}.png`;

        if (curso.imagem_path === caminho && !FORCAR) {
            console.log(`• ${imagem.slug}: já está no bucket (${caminho}). Use --forcar para reenviar.`);
            ignoradas += 1;
            continue;
        }

        const pngTemporario = join(pastaTemporaria, `${imagem.slug}.png`);
        converterParaPng(imagem.arquivo, pngTemporario);
        const bytes = readFileSync(pngTemporario);

        const resposta = await fetch(
            `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${caminho}`,
            {
                method: "POST",
                headers: {
                    apikey: SERVICE_ROLE,
                    Authorization: `Bearer ${SERVICE_ROLE}`,
                    "Content-Type": "image/png",
                    "x-upsert": "true"
                },
                body: bytes
            }
        );

        if (!resposta.ok) {
            throw new Error(`Falha ao enviar ${caminho}: ${resposta.status} ${(await resposta.text()).slice(0, 200)}`);
        }

        await pedir("PATCH", `/rest/v1/oficinas?id=eq.${curso.id}`, { imagem_path: caminho });

        const urlPublica = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${caminho}`;
        const conferencia = await fetch(urlPublica);
        if (!conferencia.ok) {
            throw new Error(`A imagem foi enviada, mas não está acessível em ${urlPublica} (${conferencia.status})`);
        }

        console.log(`✓ ${imagem.slug}: ${caminho} (${Math.round(bytes.length / 1024)} KB)`);
        enviadas += 1;
    }
} finally {
    rmSync(pastaTemporaria, { recursive: true, force: true });
}

console.log(`
Concluído: ${enviadas} enviada(s), ${ignoradas} sem mudança.`);
