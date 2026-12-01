#!/usr/bin/env node
/* =============================================================================
   reparar-admin.mjs — diagnóstico e reparo da conta administrativa do
   Conexões Polo 1 (painel administrativo).
   -----------------------------------------------------------------------------
   POR QUE ESTE SCRIPT EXISTE
     O painel administrativo falhava ao entrar com a mensagem "E-mail ou senha
     inválidos.". A causa era a CONTA, não o código do painel: o usuário
     administrativo não existia no projeto Supabase que o painel usa
     (cuameefomltdijuygzoy), ondeasy que a conta criada/reparada por SQL
     direto tinha ficado em outro projeto.

     Este script usa EXCLUSIVAMENTE a API oficial do Supabase:
       • Management API  → descobre as chaves do projeto e lê o estado real;
       • Admin API       → cria/repara/atualiza/exclui usuários com auth.admin.*.
     Ele NÃO grava em auth.users nem em auth.identities por SQL.

   ONDE RODAR
     Em ambiente seguro (servidor/CI), nunca no navegador. As credenciais
     ficam em variáveis de ambiente e nunca são gravadas em arquivo nem
     impressas em log.

   CREDENCIAIS (escolha uma)
     1) Personal Access Token do Supabase (recomendado):
          export SUPABASE_ACCESS_TOKEN='sbp_...'
        A Management API devolve a service_role do projeto — não é preciso ter
        a senha do banco.

     2) Service role do projeto (menos privilégios para o Management API):
          export SUPABASE_SERVICE_ROLE_KEY='sb_secret_...'
          export SUPABASE_ANON_KEY='sb_publishable_...'   # só para o teste final

   USO
     # relatório (somente leitura): quem existe, com qual papel, e o estado
     # bruto da linha em auth.users
     node scripts/reparar-admin.mjs --diagnostico

     # cria ou repara a conta do administrador e confere o login de verdade
     export SENHA_ADMIN='a-senha-nova-aqui'
     node scripts/reparar-admin.mjs --reparar

     # remove contas duplicadas/sem papel do MESMO e-mail (use --simular antes)
     node scripts/reparar-admin.mjs --remover-duplicados --simular
     node scripts/reparar-admin.mjs --reparar --remover-duplicados

   OPÇÕES
     --email=<e-mail>      conta alvo (padrão: paradajovemitapetininga@gmail.com)
     --papel=<papel>       administrador | editor | leitor (padrão: administrador)
     --diagnostico         relatório somente leitura
     --reparar             cria/repara a conta pela Admin API
     --remover-duplicados  exclui contas duplicadas do mesmo e-mail
     --simular            mostra o que faria, sem executar
     --ajuda              esta ajuda
   ============================================================================= */

import process from "node:process";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "cuameefomltdijuygzoy";
const PROJECT_URL = `https://${PROJECT_REF}.supabase.co`;
const EMAIL_PADRAO = "paradajovemitapetininga@gmail.com";
const PAPEIS = ["administrador", "editor", "leitor"];

const args = process.argv.slice(2);
const opcoes = {
  email: process.env.EMAIL_ADMIN || EMAIL_PADRAO,
  papel: process.env.PAPEL_ADMIN || "administrador",
  diagnostico: false,
  reparar: false,
  removerDuplicados: false,
  simular: false,
  ajuda: false
};

for (const arg of args) {
  if (arg === "--diagnostico") opcoes.diagnostico = true;
  else if (arg === "--reparar") opcoes.reparar = true;
  else if (arg === "--remover-duplicados") opcoes.removerDuplicados = true;
  else if (arg === "--simular") opcoes.simular = true;
  else if (arg === "--ajuda" || arg === "-h" || arg === "--help") opcoes.ajuda = true;
  else if (arg.startsWith("--email=")) opcoes.email = arg.slice(8).trim();
  else if (arg.startsWith("--papel=")) opcoes.papel = arg.slice(8).trim();
  else {
    console.error(`Opção desconhecida: ${arg}`);
    process.exit(2);
  }
}

function titulo(texto) {
  console.log(`\n\x1b[1m${texto}\x1b[0m`);
}

function linha(texto = "") {
  console.log(texto);
}

/* ------------------------------------------------------------------ chaves */

async function obterChaves() {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  let serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  let anonKey = process.env.SUPABASE_ANON_KEY?.trim() || "";

  if (token) {
    const resposta = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }
    });

    if (!resposta.ok) {
      const corpo = await resposta.text();
      throw new Error(`Management API respondeu HTTP ${resposta.status}: ${corpo.slice(0, 300)}`);
    }

    const lista = await resposta.json();
    const normalizado = Array.isArray(lista) ? lista : lista.api_keys ?? [];

    for (const chave of normalizado) {
      const nome = (chave.name ?? chave.type ?? "").toLowerCase();
      const valor = chave.api_key ?? chave.value ?? chave.key ?? "";

      if (nome.includes("service_role") || nome.includes("secret")) serviceRole = serviceRole || valor;
      if (nome.includes("anon") || nome.includes("publishable")) anonKey = anonKey || valor;
    }
  }

  return { serviceRole, anonKey };
}

/** Chama a Admin API do Supabase (exige service_role). */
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
  let dados = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = texto;
  }

  if (!resposta.ok) {
    const mensagem = dados?.msg || dados?.message || dados?.error_description || texto;
    throw new Error(`Admin API HTTP ${resposta.status}: ${String(mensagem).slice(0, 300)}`);
  }

  return dados;
}

/** Lê o estado real em auth.users (somente leitura, via Management API). */
async function lerAuthUsers(token, email) {
  const consulta = `
    select u.id,
           u.email,
           u.aud::text          as aud,
           u.instance_id::text  as instance_id,
           u.is_sso_user,
           (u.email_confirmed_at is not null) as email_confirmado,
           coalesce(u.raw_app_meta_data ->> 'papel', '') as papel,
           left(u.encrypted_password, 7)          as hash_prefixo,
           (select count(*) from auth.identities i where i.user_id = u.id) as identidades,
           u.created_at
      from auth.users u
     where lower(u.email) = lower('${email.replace(/'/g, "''")}')
     order by u.created_at;
  `;

  const resposta = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ query: consulta })
  });

  if (!resposta.ok) {
    throw new Error(`Consulta no banco respondeu HTTP ${resposta.status}: ${(await resposta.text()).slice(0, 300)}`);
  }

  return resposta.json();
}

/** Lista os usuários pela Admin API (paginado). */
async function listarUsuarios(chave) {
  const usuarios = [];
  let pagina = 1;

  for (;;) {
    const dados = await adminApi(chave, `users?page=${pagina}&per_page=200`);
    const itens = dados?.users ?? [];

    usuarios.push(...itens);

    const total = dados?.total ?? usuarios.length;
    if (!itens.length || usuarios.length >= total || pagina > 50) break;
    pagina += 1;
  }

  return usuarios;
}

/* ------------------------------------------------------------- diagnóstico */

function resumirUsuario(usuario) {
  const papel = usuario?.app_metadata?.papel ?? "(sem papel)";
  return {
    id: usuario?.id,
    email: usuario?.email,
    papel,
    confirmado: Boolean(usuario?.email_confirmed_at),
    identidades: (usuario?.identities ?? []).length,
    providers: (usuario?.identities ?? []).map((i) => i.provider).join(",") || "(nenhuma)",
    ultimo_acesso: usuario?.last_sign_in_at ?? null,
    criado_em: usuario?.created_at ?? null
  };
}

async function diagnostico(chaves) {
  titulo("Diagnóstico da conta administrativa");

  linha(`Projeto: ${PROJECT_REF}`);
  linha(`E-mail alvo: ${opcoes.email}`);
  linha(`Service role disponível: ${chaves.serviceRole ? "sim" : "NÃO"}`);

  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();

  if (token) {
    linha("");
    titulo("auth.users (leitura direta, via Management API)");
    try {
      const linhas = await lerAuthUsers(token, opcoes.email);
      if (!linhas?.length) {
        linha("  Nenhuma conta com este e-mail existe neste projeto.");
      } else {
        for (const registro of linhas) {
          linha(`  • ${registro.email} (id ${registro.id})`);
          linha(`      aud=${registro.aud} instance_id=${registro.instance_id} is_sso_user=${registro.is_sso_user}`);
          linha(`      confirmado=${registro.email_confirmado} papel=${registro.papel || "(sem papel)"} identidades=${registro.identidades}`);
          linha(`      hash=${registro.hash_prefixo || "(vazio)"}...`);
        }
      }
    } catch (erro) {
      linha(`  Não foi possível ler: ${erro.message}`);
    }
  } else {
    linha("");
    linha("  (defina SUPABASE_ACCESS_TOKEN para ler o estado bruto em auth.users)");
  }

  if (!chaves.serviceRole) {
    linha("");
    linha("Sem service role: não é possível listar os usuários pela Admin API.");
    return;
  }

  linha("");
  titulo("Usuários do projeto (Admin API)");

  const usuarios = await listarUsuarios(chaves.serviceRole);
  const porEmail = new Map();

  for (const usuario of usuarios) {
    const resumo = resumirUsuario(usuario);
    linha(`  • ${resumo.email} | papel=${resumo.papel} | confirmado=${resumo.confirmado} | identidades=${resumo.identidades} (${resumo.providers})`);
    const lista = porEmail.get((resumo.email ?? "").toLowerCase()) ?? [];
    lista.push(resumo);
    porEmail.set((resumo.email ?? "").toLowerCase(), lista);
  }

  const doAlvo = porEmail.get(opcoes.email.toLowerCase()) ?? [];

  linha("");
  titulo("Situação");
  if (doAlvo.length === 0) {
    linha(`  A conta ${opcoes.email} NÃO existe neste projeto.`);
    linha("  É preciso criá-la com a Admin API (--reparar).");
    return;
  }

  linha(`  Contas com este e-mail: ${doAlvo.length}`);
  for (const conta of doAlvo) {
    linha(`    - ${conta.id} | papel=${conta.papel} | confirmado=${conta.confirmado} | identidades=${conta.identidades}`);
  }

  const comPapel = doAlvo.filter((conta) => conta.papel === opcoes.papel);
  linha(`  Contas com o papel "${opcoes.papel}": ${comPapel.length}`);
}

/* ------------------------------------------------------------------ reparo */

async function reparar(chaves) {
  const senha = process.env.SENHA_ADMIN;

  if (!senha) {
    throw new Error("Defina SENHA_ADMIN com a nova senha do administrador (variável de ambiente).");
  }
  if (senha.length < 8) {
    throw new Error("A senha precisa ter ao menos 8 caracteres.");
  }
  if (!PAPEIS.includes(opcoes.papel)) {
    throw new Error(`Papel inválido: ${opcoes.papel}. Use: ${PAPEIS.join(", ")}`);
  }

  const usuarios = await listarUsuarios(chaves.serviceRole);
  const doAlvo = usuarios.filter((u) => (u.email ?? "").toLowerCase() === opcoes.email.toLowerCase());

  titulo("Reparo da conta administrativa");

  const comPapel = doAlvo.find((u) => (u.app_metadata?.papel ?? "") === opcoes.papel);

  if (comPapel) {
    linha(`  Conta encontrada (id ${comPapel.id}). Atualizando senha, e-mail confirmado e papel…`);

    const atualizado = await adminApi(chaves.serviceRole, `users/${comPapel.id}`, {
      metodo: "PUT",
      corpo: {
        email: opcoes.email,
        email_confirm: true,
        password: senha,
        user_metadata: { nome: comPapel.user_metadata?.nome ?? "Coordenação do Polo 1" },
        app_metadata: { ...(comPapel.app_metadata ?? {}), papel: opcoes.papel }
      }
    });

    linha(`  ✓ Conta atualizada (id ${atualizado?.id}).`);
    return;
  }

  if (doAlvo.length) {
    linha(`  Existe ${doAlvo.length} conta(s) com este e-mail, mas nenhuma com o papel "${opcoes.papel}".`);

    // Contas "casca" do mesmo e-mail (sem confirmação, sem papel, sem
    // identidade e sem histórico de acesso) são sobras de tentativas de
    // cadastro. Sem a limpeza, a busca do GoTrue pode cair nelas e recusar
    // o login com "e-mail não confirmado".
    const cascas = doAlvo.filter((u) => ehContaVazia(u));
    for (const casca of cascas) {
        if (opcoes.simular) {
            linha(`  · (simulação) removeria a conta vazia ${casca.id}`);
            continue;
        }
        await adminApi(chaves.serviceRole, `users/${casca.id}`, { metodo: "DELETE" });
        linha(`  ✓ conta vazia removida: ${casca.id}`);
    }

    const restantes = doAlvo.filter((u) => !ehContaVazia(u));

    if (restantes.length === 0) {
      // Todas as contas deste e-mail eram sobras vazias e acabaram de ser
      // removidas: a conta do administrador é criada do zero.
      linha("  Todas as contas deste e-mail eram sobras vazias: criando a conta do administrador.");

      const criado = await adminApi(chaves.serviceRole, "users", {
        metodo: "POST",
        corpo: {
          email: opcoes.email,
          password: senha,
          email_confirm: true,
          user_metadata: { nome: "Coordenação do Polo 1" },
          app_metadata: { provider: "email", providers: ["email"], papel: opcoes.papel }
        }
      });

      linha(`  ✓ Conta criada (id ${criado?.id}).`);
      return;
    }

    linha("  A conta será promovida (mantendo o id e o histórico de acesso).");

    const alvo = restantes[0];
    const promovido = await adminApi(chaves.serviceRole, `users/${alvo.id}`, {
      metodo: "PUT",
      corpo: {
        email: opcoes.email,
        email_confirm: true,
        password: senha,
        user_metadata: { nome: alvo.user_metadata?.nome ?? "Coordenação do Polo 1" },
        app_metadata: { ...(alvo.app_metadata ?? {}), papel: opcoes.papel }
      }
    });

    linha(`  ✓ Conta promovida (id ${promovido?.id}).`);
    return;
  }

  linha("  Conta não encontrada: criando com a Admin API oficial…");

  const criado = await adminApi(chaves.serviceRole, "users", {
    metodo: "POST",
    corpo: {
      email: opcoes.email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome: "Coordenação do Polo 1" },
      app_metadata: { provider: "email", providers: ["email"], papel: opcoes.papel }
    }
  });

  linha(`  ✓ Conta criada (id ${criado?.id}).`);
}

/* ------------------------------------------------------------- duplicados */

/**
 * true quando a conta é uma "casca": mesmo e-mail, mas sem confirmação de
 * e-mail, sem papel, sem identidade e sem histórico de acesso.
 * São sobras de tentativas de cadastro — nunca contas em uso.
 */
function ehContaVazia(usuario) {
    return !usuario?.email_confirmed_at
        && !(usuario?.app_metadata?.papel)
        && (usuario?.identities ?? []).length === 0
        && !usuario?.last_sign_in_at;
}

async function removerDuplicados(chaves) {
  const usuarios = await listarUsuarios(chaves.serviceRole);
  const doAlvo = usuarios.filter((u) => (u.email ?? "").toLowerCase() === opcoes.email.toLowerCase());

  titulo("Contas duplicadas do mesmo e-mail");

  if (doAlvo.length <= 1) {
    linha("  Nenhuma duplicata encontrada.");
    return;
  }

  // Mantém a conta que tem o papel esperado (ou a mais antiga) eremove o resto.
  const ordenada = [...doAlvo].sort((a, b) => {
    const papelA = (a.app_metadata?.papel ?? "") === opcoes.papel ? 0 : 1;
    const papelB = (b.app_metadata?.papel ?? "") === opcoes.papel ? 0 : 1;
    if (papelA !== papelB) return papelA - papelB;
    return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
  });

  const manter = ordenada[0];
  const remover = ordenada.slice(1);

  linha(`  Mantendo: ${manter.email} (id ${manter.id}, papel=${manter.app_metadata?.papel ?? "(sem papel)"})`);

  for (const conta of remover) {
    linha(`  Removendo: ${conta.email} (id ${conta.id}, papel=${conta.app_metadata?.papel ?? "(sem papel)"}, confirmado=${Boolean(conta.email_confirmed_at)})`);

    if (opcoes.simular) continue;

    await adminApi(chaves.serviceRole, `users/${conta.id}`, { metodo: "DELETE" });
    linha("    ✓ removida");
  }

  if (opcoes.simular) {
    linha("");
    linha("  (simulação: nada foi removido — rode sem --simular para executar)");
  }
}

/* -------------------------------------------------------------- verificação */

async function verificarLogin(chaves) {
  titulo("Verificação do login (requisição real ao Supabase Auth)");

  if (!chaves.anonKey) {
    linha("  Chave anônima/publishable indisponível: pulando o teste de login.");
    return;
  }

  const resposta = await fetch(`${PROJECT_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: chaves.anonKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ email: opcoes.email, password: process.env.SENHA_ADMIN })
  });

  const corpo = await resposta.json().catch(() => ({}));

  if (!resposta.ok) {
    linha(`  ✗ Login falhou (HTTP ${resposta.status}): ${corpo.msg || corpo.error_code || JSON.stringify(corpo)}`);
    process.exitCode = 1;
    return;
  }

  const papel = corpo?.user?.app_metadata?.papel ?? "(sem papel)";
  linha(`  ✓ Login OK — usuário ${corpo?.user?.email} | papel=${papel} | id=${corpo?.user?.id}`);

  if (papel !== opcoes.papel) {
    linha(`  ✗ O papel esperado era "${opcoes.papel}".`);
    process.exitCode = 1;
    return;
  }

  // Fecha a sessão de teste.
  if (corpo?.access_token) {
    await fetch(`${PROJECT_URL}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: chaves.serviceRole || chaves.anonKey,
        Authorization: `Bearer ${corpo.access_token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ scope: "local" })
    }).catch(() => {});
  }
}

/* -------------------------------------------------------------------- main */

async function main() {
  if (opcoes.ajuda) {
    linha("Uso: node scripts/reparar-admin.mjs [--diagnostico] [--reparar] [--remover-duplicados] [--simular]");
    linha("Variáveis: SUPABASE_ACCESS_TOKEN | SUPABASE_SERVICE_ROLE_KEY | SUPABASE_ANON_KEY | SENHA_ADMIN");
    return;
  }

  if (!opcoes.diagnostico && !opcoes.reparar && !opcoes.removerDuplicados) {
    opcoes.diagnostico = true;
  }

  const chaves = await obterChaves();

  if (!chaves.serviceRole) {
    throw new Error(
      "Sem service role. Defina SUPABASE_ACCESS_TOKEN (Personal Access Token do Supabase) " +
      "ou SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  if (opcoes.diagnostico) await diagnostico(chaves);
  if (opcoes.reparar) await reparar(chaves);
  if (opcoes.removerDuplicados) await removerDuplicados(chaves);
  if (opcoes.reparar) await verificarLogin(chaves);

  titulo("Fim");
}

main().catch((erro) => {
  console.error(`\n✗ ${erro.message}`);
  process.exit(1);
});
