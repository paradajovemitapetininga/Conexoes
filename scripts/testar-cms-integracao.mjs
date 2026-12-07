#!/usr/bin/env node
/* =============================================================================
   testar-cms-integracao.mjs — teste de integração REAL (CMS, parte 4)
   -----------------------------------------------------------------------------
   Este script conversa com o Supabase de verdade e passa pelo MESMO caminho do
   painel administrativo:
     1. cria uma conta de ADMINISTRADOR DE TESTE (papel "administrador");
     2. entra no painel (login real, com senha);
     3. executa as operações pela Edge Function admin-ops (com a confirmação de
        senha, como o painel faz) e pela Edge Function admin-midia;
     4. confere o resultado no BANCO e no SITE PÚBLICO (leitura anônima);
     5. remove o curso de teste e a conta de teste no final.

   O curso de teste chama-se ZZ-TESTE-CMS e NENHUM registro real é apagado.
   A conta de teste é criada com e-mail claramente marcado e removida no fim.

   Variáveis de ambiente
     SUPABASE_ACCESS_TOKEN     token de gerenciamento (para criar/remover a
                               conta de teste e obter a chave de serviço)
     SUPABASE_SERVICE_ROLE_KEY  alternativa: a chave de serviço já no ambiente
     SUPABASE_PROJECT_REF      padrão: cuameefomltdijuygzoy

   Uso
     node scripts/testar-cms-integracao.mjs
   ============================================================================= */
import crypto from "node:crypto";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const URL_BASE = `https://${PROJECT_REF}.supabase.co`;
const URL_GERENCIA = "https://api.supabase.com/v1/projects";
const URL_PUBLICA = process.env.SUPABASE_URL || URL_BASE;
const CHAVE_PUBLICA = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu";

/* O nome do curso de teste leva um carimbo de tempo: cada execução usa um
   curso diferente. Assim uma execução nunca colide com o resíduo de outra
   (o nome do curso é único no banco). */
const NOME_TESTE = `ZZ-TESTE-CMS-${Date.now()}`;
const EMAIL_TESTE = `cms-teste-${Date.now()}@conexoes-polo1.invalid`;
const SENHA_TESTE = "T3st3-" + crypto.randomBytes(6).toString("hex");

let falhas = 0;
let total = 0;
const teste = (nome, ok, detalhe = "") => {
    total += 1;
    if (!ok) falhas += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${nome}${!ok && detalhe ? "  → " + detalhe : ""}`);
};
const titulo = (texto) => console.log("\n" + texto + "\n" + "-".repeat(texto.length));

/* ------------------------------------------------------------------ chaves */
async function obterChaveServico() {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error("Falta SUPABASE_ACCESS_TOKEN ou SUPABASE_SERVICE_ROLE_KEY.");

    const resposta = await fetch(`${URL_GERENCIA}/${PROJECT_REF}/api-keys`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const chaves = await resposta.json();
    const servico = chaves.find((c) => c.id === "service_role");
    if (!servico) throw new Error("Chave de serviço não encontrada.");
    return servico.api_key;
}

let CHAVE = "";

async function api(chave, metodo, caminho, corpo, cabecalhosExtras = {}) {
    const resposta = await fetch(`${URL_BASE}${caminho}`, {
        method: metodo,
        headers: {
            apikey: chave,
            Authorization: `Bearer ${chave}`,
            "Content-Type": "application/json",
            ...cabecalhosExtras
        },
        body: corpo ? JSON.stringify(corpo) : undefined
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
    return { status: resposta.status, dados };
}

/* ------------------------------------------------- conta de teste (admin) */
async function criarContaDeTeste() {
    const resposta = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
        method: "POST",
        headers: {
            apikey: CHAVE,
            Authorization: `Bearer ${CHAVE}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            email: EMAIL_TESTE,
            password: SENHA_TESTE,
            email_confirm: true,
            user_metadata: { nome: "Teste automatizado do CMS" },
            app_metadata: { papel: "administrador", provider: "email", providers: ["email"] }
        })
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error("Falha ao criar a conta de teste: " + JSON.stringify(dados));
    return dados;
}

async function entrar(email, senha) {
    const resposta = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: CHAVE, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: senha })
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error("Falha no login de teste: " + JSON.stringify(dados));
    return dados.access_token;
}

async function removerContaDeTeste(usuarioId) {
    const resposta = await fetch(`${URL_BASE}/auth/v1/admin/users/${usuarioId}`, {
        method: "DELETE",
        headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}` }
    });
    return resposta.ok;
}

/* --------------------------------------------- operações do painel (Edge) */
async function funcao(nome, corpo, token) {
    const resposta = await fetch(`${URL_BASE}/functions/v1/${nome}`, {
        method: "POST",
        headers: {
            apikey: CHAVE,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
    return { status: resposta.status, dados };
}

/* O painel chama assim: operação + senha (a função confere a senha no
   servidor e emite o token de uso único). */
const executar = (acao, dados, token) =>
    funcao("admin-ops", { acao, senha: SENHA_TESTE, dados }, token);

/* ------------------------------------------------------------- leitura pública */
const lerPublico = async (caminho) => {
    const resposta = await fetch(`${URL_PUBLICA}${caminho}`, {
        headers: { apikey: CHAVE_PUBLICA }
    });
    if (!resposta.ok) throw new Error("Falha na leitura pública: " + resposta.status);
    const texto = await resposta.text();
    return texto ? JSON.parse(texto) : null;
};

/* ------------------------------------- leitura autenticada (administrador) */
/* O administrador enxerga também as linhas arquivadas (a política de leitura
   do banco abre a visão para editores e administradores). A limpeza do teste
   precisa dessa visão: um horário arquivado continua no banco. */
const lerComoAdministrador = async (caminho, token) => {
    const resposta = await fetch(`${URL_BASE}${caminho}`, {
        headers: { apikey: CHAVE_PUBLICA, Authorization: `Bearer ${token}` }
    });
    if (!resposta.ok) throw new Error("Falha na leitura autenticada: " + resposta.status);
    const texto = await resposta.text();
    return texto ? JSON.parse(texto) : null;
};

/* ------------------------------------------------------- arquivos do bucket */
/* A URL pública do Storage continua respondendo depois que o arquivo é
   apagado (o serviço serve uma cópia em cache). Por isso a conferência de
   "o arquivo saiu?" é feita pela listagem do bucket, que reflete o que
   está gravado de verdade. */
const listarArquivos = async (prefixo) => {
    const resposta = await fetch(`${URL_BASE}/storage/v1/object/list/catalogo-cursos`, {
        method: "POST",
        headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: prefixo, limit: 1000 })
    });
    if (!resposta.ok) return [];
    return await resposta.json();
};

/* --------------------------------------------------------------- imagem PNG */
function pngDeTeste() {
    /* PNG 1x1 vermelho, gerado na hora (nada de arquivo no repositório). */
    return Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64"
    );
}

/* ========================================================================== */
titulo("1. Criar conta de teste e entrar no painel");

let conta;
let token;
let cursoId = null;
let slugTeste = "";

try {
    CHAVE = await obterChaveServico();
    conta = await criarContaDeTeste();
    token = await entrar(EMAIL_TESTE, SENHA_TESTE);
    teste("conta de teste criada e login no painel funciona", Boolean(token), EMAIL_TESTE);
} catch (erro) {
    teste("conta de teste criada e login no painel funciona", false, erro.message);
}

if (token) {
    /* --------------------------------------------------------------------- */
    titulo("2. Criar curso pelo painel (criar_curso com os campos novos)");

    /* A categoria é obrigatória na criação: o painel exige e o servidor
       recusa. O teste confirma as duas coisas. */
    const categorias = await lerPublico("/rest/v1/categorias?select=id,nome&ativo=eq.true");
    const categoria = categorias[0];

    const semCategoria = await executar("criar_curso", { nome: NOME_TESTE + "-SEM-CATEGORIA", ativo: true }, token);
    teste("criar_curso SEM categoria é recusado pelo servidor", semCategoria.status >= 400, String(semCategoria.status));

    const criacao = await executar("criar_curso", {
        nome: NOME_TESTE,
        categoria_id: categoria?.id,
        descricao_curta: "Descrição curta do curso de teste.",
        descricao: "Descrição completa do curso de teste, usada para conferir o painel.",
        publico_alvo: "Público de teste",
        faixa_etaria: "7 a 10 anos",
        objetivos: "Objetivos de teste",
        diferencial: "Diferencial de teste",
        o_que_levar: "Leve um lápis",
        orientacoes: "Orientações de teste",
        imagem_alt: "Imagem de teste",
        exige_agendamento: false,
        ativo: true,
        cor_destaque: "#123456",
        cor_periodo: "#654321",
        cor_vagas: "#111111",
        cor_vagas_destaque: "#222222"
    }, token);

    teste("criar_curso aceitou os campos novos", criacao.status === 200 && criacao.dados?.ok === true, JSON.stringify(criacao.dados));
    cursoId = criacao.dados?.dados?.id || criacao.dados?.id || null;
    slugTeste = criacao.dados?.dados?.slug || criacao.dados?.slug || "";
    teste("o curso de teste recebeu um id", Boolean(cursoId), String(cursoId));
    teste("o curso de teste recebeu um slug", Boolean(slugTeste), slugTeste);

    /* --------------------------------------------------------------------- */
    titulo("3. O curso aparece no site público, com descrição e sem horário");

    let publicos = await lerPublico(`/rest/v1/oficinas?select=id,nome,slug,descricao_curta,descricao,publico_alvo,faixa_etaria,objetivos,diferencial,o_que_levar,orientacoes,exige_agendamento,ativo,cor_destaque&nome=eq.${encodeURIComponent(NOME_TESTE)}`);
    teste("o curso criado aparece na leitura pública", publicos.length === 1, JSON.stringify(publicos));
    const pub = publicos[0] || {};
    teste("descrição curta e completa foram gravadas", pub.descricao_curta === "Descrição curta do curso de teste." && pub.descricao?.startsWith("Descrição completa"));
    teste("público-alvo, faixa etária, objetivos, diferencial, o que levar e orientações foram gravados",
        pub.publico_alvo === "Público de teste" && pub.faixa_etaria === "7 a 10 anos" && pub.objetivos === "Objetivos de teste"
        && pub.diferencial === "Diferencial de teste" && pub.o_que_levar === "Leve um lápis" && pub.orientacoes === "Orientações de teste");
    teste("as cores do tema foram gravadas", pub.cor_destaque === "#123456");
    teste("o curso sem horário continua visível no catálogo", publicos.length === 1);

    /* --------------------------------------------------------------------- */
    titulo("4. Enviar imagem pelo painel e vê-la na página pública");

    const upload = await funcao("admin-midia", {
        acao: "enviar",
        senha: SENHA_TESTE,
        curso_id: cursoId,
        arquivo: { nome: "teste.png", tipo: "image/png", conteudo_base64: pngDeTeste().toString("base64") }
    }, token);

    teste("admin-midia aceitou a imagem", upload.status === 200 && upload.dados?.ok === true, JSON.stringify(upload.dados));
    const caminhoImagem = upload.dados?.dados?.imagem_path;
    teste("o banco guarda o caminho da imagem (não Base64)", typeof caminhoImagem === "string" && caminhoImagem.startsWith("cursos/"), String(caminhoImagem));

    if (caminhoImagem) {
        const urlImagem = `${URL_BASE}/storage/v1/object/public/catalogo-cursos/${caminhoImagem}`;
        const respostaImagem = await fetch(urlImagem);
        teste("a imagem está acessível pela URL pública", respostaImagem.ok, String(respostaImagem.status));
    }

    publicos = await lerPublico(`/rest/v1/oficinas?select=imagem_path,imagem_alt&id=eq.${cursoId}`);
    teste("o registro do curso aponta para a imagem enviada", publicos[0]?.imagem_path === caminhoImagem);
    teste("o texto alternativo da imagem foi gravado", publicos[0]?.imagem_alt === "Imagem de teste");

    /* --------------------------------------------------------------------- */
    titulo("5. Adicionar horários e conferir");

    const horario = await executar("criar_horario", {
        oficina_id: cursoId,
        professor_id: null,
        dia_semana: 1,
        hora_inicio: "08:00",
        hora_fim: "09:00",
        status: "Vagas disponíveis"
    }, token);
    teste("criar_horario funciona (o painel estava quebrado por causa da restrição de status)", horario.status === 200 && horario.dados?.ok === true, JSON.stringify(horario.dados));

    const horarios = await lerPublico(`/rest/v1/horarios?select=id,dia_semana,hora_inicio,hora_fim,status&oficina_id=eq.${cursoId}`);
    teste("o horário aparece na leitura pública", horarios.length === 1 && horarios[0].hora_inicio === "08:00:00", JSON.stringify(horarios));

    /* --------------------------------------------------------------------- */
    titulo("6. Editar nome, categoria, descrição e trocar a imagem");

    const edicao = await executar("atualizar_curso", {
        id: cursoId,
        nome: NOME_TESTE + "-EDITADO",
        categoria_id: categoria?.id,
        descricao_curta: "Descrição curta editada.",
        descricao: "Descrição completa editada."
    }, token);
    teste("atualizar_curso funciona", edicao.status === 200 && edicao.dados?.ok === true, JSON.stringify(edicao.dados));

    const depoisDaEdicao = await lerPublico(`/rest/v1/oficinas?select=nome,descricao_curta,categoria_id&slug=eq.${slugTeste}`);
    teste("a edição aparece no site", depoisDaEdicao[0]?.descricao_curta === "Descrição curta editada." && depoisDaEdicao[0]?.nome === NOME_TESTE + "-EDITADO", JSON.stringify(depoisDaEdicao));
    teste("a categoria editada foi gravada", depoisDaEdicao[0]?.categoria_id === categoria?.id);

    const troca = await funcao("admin-midia", {
        acao: "enviar",
        senha: SENHA_TESTE,
        curso_id: cursoId,
        arquivo: { nome: "teste2.png", tipo: "image/png", conteudo_base64: pngDeTeste().toString("base64") }
    }, token);
    teste("a troca de imagem é aceita", troca.status === 200 && troca.dados?.ok === true, JSON.stringify(troca.dados));
    teste("o caminho da imagem mudou", troca.dados?.dados?.imagem_path !== caminhoImagem);
    if (troca.dados?.dados?.imagem_path) {
        const pasta = caminhoImagem.slice(0, caminhoImagem.lastIndexOf("/") + 1);
        const arquivos = await listarArquivos(pasta);
        const aindaExiste = arquivos.some((a) => a.name === caminhoImagem);
        teste("a imagem anterior foi removida do bucket depois da troca", !aindaExiste,
            JSON.stringify(arquivos.map((a) => a.name)));
    }

    /* --------------------------------------------------------------------- */
    titulo("7. Curso com agendamento: apresentação e botão de WhatsApp");

    const agendamento = await executar("criar_curso", {
        nome: NOME_TESTE + "-AGENDAMENTO",
        categoria_id: categoria?.id,
        descricao_curta: "Curso que funciona mediante agendamento.",
        exige_agendamento: true,
        ativo: true
    }, token);
    const agendamentoId = agendamento.dados?.dados?.id;
    teste("criar_curso com exige_agendamento funciona", agendamento.status === 200 && Boolean(agendamentoId), JSON.stringify(agendamento.dados));

    const cursosAgendamento = await lerPublico(`/rest/v1/oficinas?select=nome,exige_agendamento&id=eq.${agendamentoId}`);
    teste("o curso de agendamento está publicado com exige_agendamento = true", cursosAgendamento[0]?.exige_agendamento === true);

    /* --------------------------------------------------------------------- */
    titulo("8b. Nome repetido: o banco recusa e o painel entende");

    const repetido = await executar("atualizar_curso", { id: cursoId, nome: NOME_TESTE + "-AGENDAMENTO" }, token);
    teste("um nome já usado é recusado pelo banco", repetido.status === 409, String(repetido.status));
    teste("a recusa vem com uma mensagem clara para o painel",
        Boolean(repetido.dados?.erro) && !/Não foi possível/.test(repetido.dados?.erro ?? ""),
        JSON.stringify(repetido.dados));

    /* --------------------------------------------------------------------- */
    titulo("8 e 9. Arquivar e reativar");

    const arquivar = await executar("arquivar_curso", { id: cursoId }, token);
    teste("arquivar_curso funciona", arquivar.status === 200 && arquivar.dados?.ok === true, JSON.stringify(arquivar.dados));

    const aposArquivar = await lerPublico(`/rest/v1/oficinas?select=id&slug=eq.${slugTeste}`);
    teste("o curso arquivado some do site público", aposArquivar.length === 0, JSON.stringify(aposArquivar));

    const reativar = await executar("reativar_curso", { id: cursoId }, token);
    teste("reativar_curso funciona", reativar.status === 200 && reativar.dados?.ok === true, JSON.stringify(reativar.dados));

    const aposReativar = await lerPublico(`/rest/v1/oficinas?select=id&slug=eq.${slugTeste}`);
    teste("o curso reativado volta para o site público", aposReativar.length === 1);

    /* --------------------------------------------------------------------- */
    titulo("10. Segurança: visitante e leitor não alteram nada");

    const anon = await fetch(`${URL_BASE}/rest/v1/oficinas`, {
        method: "POST",
        headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "HACK-VISITANTE" })
    });
    teste("visitante não consegue criar curso", anon.status === 401 || anon.status === 403, String(anon.status));

    const anonPatch = await fetch(`${URL_BASE}/rest/v1/oficinas?id=eq.${cursoId}`, {
        method: "PATCH",
        headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ nome: "HACK-VISITANTE" })
    });
    const depoisDoPatch = await lerPublico(`/rest/v1/oficinas?select=nome&id=eq.${cursoId}`);
    teste("visitante não consegue alterar curso (o dado continua igual)", depoisDoPatch[0]?.nome === NOME_TESTE + "-EDITADO", JSON.stringify(depoisDoPatch));

    const anonStorage = await fetch(`${URL_BASE}/storage/v1/object/catalogo-cursos/hack.png`, {
        method: "POST",
        headers: { apikey: CHAVE_PUBLICA, "Content-Type": "image/png" },
        body: pngDeTeste()
    });
    teste("visitante não consegue gravar no bucket", anonStorage.status === 400 || anonStorage.status === 403, String(anonStorage.status));

    const anonFuncao = await fetch(`${URL_BASE}/functions/v1/admin-ops`, {
        method: "POST",
        headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "criar_curso", senha: "qualquer", dados: { nome: "HACK" } })
    });
    teste("visitante não consegue chamar a Edge Function de escrita", anonFuncao.status === 401 || anonFuncao.status === 403, String(anonFuncao.status));

    const semSenha = await funcao("admin-ops", { acao: "criar_curso", senha: "", dados: { nome: "HACK", categoria_id: categoria?.id } }, token);
    teste("sem a senha de confirmação a operação é recusada", semSenha.status >= 400, String(semSenha.status));

    const senhaErrada = await funcao("admin-ops", { acao: "criar_curso", senha: "senha-errada", dados: { nome: "HACK", categoria_id: categoria?.id } }, token);
    teste("com a senha errada a operação é recusada", senhaErrada.status >= 400, String(senhaErrada.status));

    /* --------------------------------------------------------------------- */
    titulo("11. Adendo: cursos de agendamento e cursos regulares no mesmo catálogo");

    const Todos = await lerPublico("/rest/v1/oficinas?select=nome,slug,exige_agendamento,ativo&ativo=eq.true&order=nome");
    const comAgendamento = Todos.filter((c) => c.exige_agendamento);
    const regulares = Todos.filter((c) => !c.exige_agendamento);
    teste("existem cursos que exigem agendamento no catálogo público", comAgendamento.length >= 3, "quantidade: " + comAgendamento.length);
    teste("existem cursos regulares no mesmo catálogo", regulares.length >= 30, "quantidade: " + regulares.length);
    teste("todos os cursos de agendamento têm página própria (identificador único)", new Set(Todos.map((c) => c.slug)).size === Todos.length);

    const comTurmas = await lerPublico("/rest/v1/horarios?select=oficina_id,dia_semana,hora_inicio&ativo=eq.true");
    const periodos = new Set(comTurmas.map((h) => {
        const hora = Number(String(h.hora_inicio).slice(0, 2));
        return hora < 12 ? "manha" : hora < 18 ? "tarde" : "noite";
    }));
    teste("o catálogo tem turmas de manhã, à tarde e à noite", periodos.has("manha") && periodos.has("tarde") && periodos.has("noite"), [...periodos].join(","));

    const semTurmas = Todos.filter((c) => !comTurmas.some((h) => String(h.oficina_id) === String(c.id)));
    teste("existem cursos publicados sem nenhuma turma", semTurmas.length >= 1, "quantidade: " + semTurmas.length);
}

/* --------------------------------------------------------------- limpeza */
titulo("12. Limpeza: remover o curso e a conta de teste");

if (token && cursoId) {
    const removerImagem = await funcao("admin-midia", { acao: "remover", senha: SENHA_TESTE, curso_id: cursoId }, token);
    teste("admin-midia remove a imagem (limpa o caminho e apaga o arquivo)", removerImagem.status === 200, JSON.stringify(removerImagem.dados));

    /* A leitura vai com o token do administrador: um horário arquivado
       continua no banco e precisa sair também. */
    const horariosDoTeste = await lerComoAdministrador(`/rest/v1/horarios?select=id&oficina_id=eq.${cursoId}`, token);
    for (const h of horariosDoTeste) {
        await executar("excluir_horario", { id: h.id }, token);
    }

    const excluir = await executar("excluir_curso", { id: cursoId }, token);
    teste("o curso de teste foi excluído", excluir.status === 200 && excluir.dados?.ok === true, JSON.stringify(excluir.dados));

    const agendamentoId = (await lerComoAdministrador(`/rest/v1/oficinas?select=id&nome=eq.${encodeURIComponent(NOME_TESTE + "-AGENDAMENTO")}`, token))[0]?.id;
    if (agendamentoId) {
        await executar("excluir_curso", { id: agendamentoId }, token);
    }

    const restantes = await lerComoAdministrador(`/rest/v1/oficinas?select=id,nome&nome=like.${encodeURIComponent("ZZ-TESTE*")}`, token);
    teste("não sobrou nenhum registro de teste", restantes.length === 0, JSON.stringify(restantes));
}

if (conta?.id) {
    const removido = await removerContaDeTeste(conta.id);
    teste("a conta de teste foi removida", removido);
}

console.log(`\n${total - falhas}/${total} verificações passaram.`);
process.exit(falhas ? 1 : 0);
