#!/usr/bin/env bash
# =============================================================================
# publicar-edge-functions.sh — publica as Edge Functions do Conexões Polo 1
# -----------------------------------------------------------------------------
# Precisa de um Personal Access Token (PAT) do Supabase:
#   Supabase → Account Settings → Access Tokens → Generate new token
# O token permite publicar as funções pela Management API (sem Docker).
#
# USO
#   export SUPABASE_ACCESS_TOKEN='sbp_...'
#   export CONFIRMAR_PUBLICACAO_SUPABASE='cuameefomltdijuygzoy'
#   bash scripts/publicar-edge-functions.sh
#
# O script:
#   1. faz o link com o projeto (pede a senha do banco, se faltar);
#   2. publica admin-ops e admin-mural-anexos (verify_jwt LIGADO),
#      admin-usuarios (verify_jwt DESLIGADO) e mural-publico-detalhe
#      (verify_jwt DESLIGADO; endpoint público valida status/validade antes de
#      emitir URLs privadas assinadas; ver configs por função);
#   3. (opcional) define o segredo ADMIN_SETUP_TOKEN usado no 1º cadastro.
#
# SEM PAT? Use o caminho manual:
#   Supabase → Edge Functions → Deploy a new function
#     • funções: admin-ops, admin-mural-anexos, admin-usuarios,
#       mural-publico-detalhe (cole os respectivos index.ts)
#     • Verify JWT: LIGADO em admin-ops/admin-mural-anexos; DESLIGADO em
#       admin-usuarios/mural-publico-detalhe conforme config.toml por função
#       (com Verify JWT ligado, o gateway bloqueia o bootstrap antes da
#        função rodar — ver supabase/config.toml)
# =============================================================================
set -euo pipefail

PROJECT_REF="cuameefomltdijuygzoy"
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

if [ "${CONFIRMAR_PUBLICACAO_SUPABASE:-}" != "$PROJECT_REF" ]; then
  echo "✗ Publicação bloqueada: o script aponta para o projeto Supabase de produção ($PROJECT_REF)."
  echo "  Para prosseguir após aprovação, defina CONFIRMAR_PUBLICACAO_SUPABASE exatamente como o ref do projeto."
  exit 1
fi

# --- Localiza o Supabase CLI -----------------------------------------------
if command -v supabase >/dev/null 2>&1; then
  CLI="supabase"
elif [ -x "$RAIZ/../tools/node_modules/.bin/supabase" ]; then
  CLI="$RAIZ/../tools/node_modules/.bin/supabase"
elif [ -x "/workspace/work/tools/node_modules/.bin/supabase" ]; then
  CLI="/workspace/work/tools/node_modules/.bin/supabase"
else
  echo "✗ Supabase CLI não encontrado."
  echo "  Instale com: npm install -g supabase   (ou: npx supabase ...)"
  exit 1
fi

echo "→ CLI: $CLI ($("$CLI" --version))"

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  cat <<'TXT'

✗ Falta SUPABASE_ACCESS_TOKEN.

  export SUPABASE_ACCESS_TOKEN='sbp_seu_token'

  O token sai de: Supabase → Account Settings → Access Tokens → Generate new token.

  Sem token, publique pelo painel:
    Supabase → Edge Functions → Deploy a new function
      • admin-ops, admin-mural-anexos, admin-usuarios,
        mural-publico-detalhe (cole os respectivos index.ts)
      • Verify JWT por função conforme config.toml
TXT
  exit 1
fi

echo "✓ Token encontrado."

# --- 1. Link ---------------------------------------------------------------
echo ""
echo "→ Ligando ao projeto $PROJECT_REF ..."
if [ -n "${SUPABASE_DB_PASSWORD:-}" ]; then
  "$CLI" link --project-ref "$PROJECT_REF" --password "$SUPABASE_DB_PASSWORD"
else
  echo "  (sem SUPABASE_DB_PASSWORD no ambiente — o CLI vai pedir a senha do banco)"
  "$CLI" link --project-ref "$PROJECT_REF"
fi

# --- 2. Publicação das funções -------------------------------------------
echo ""
echo "→ Configurando ALLOWED_ORIGIN..."
"$CLI" secrets set "ALLOWED_ORIGIN=https://conexoes-polo1.vercel.app"

echo "→ Publicando a Edge Function admin-ops (verify_jwt ligado)..."
"$CLI" functions deploy admin-ops --use-api

echo "→ Publicando admin-mural-anexos (verify_jwt ligado)..."
"$CLI" functions deploy admin-mural-anexos --use-api

echo "→ Publicando mural-publico-detalhe (verify_jwt desligado; valida publicação antes de assinar)..."
"$CLI" functions deploy mural-publico-detalhe --use-api --no-verify-jwt

# admin-usuarios precisa rodar SEM a verificação do gateway: o caminho de
# bootstrap (primeiro administrador) não leva JWT, só o x-admin-setup-token.
# A função valida a si mesma (segredo de bootstrap ou administrador autenticado).
echo "→ Publicando a Edge Function admin-usuarios (verify_jwt desligado)..."
"$CLI" functions deploy admin-usuarios --use-api --no-verify-jwt

# --- 3. Segredo de bootstrap (opcional) -----------------------------------
if [ -n "${ADMIN_SETUP_TOKEN:-}" ]; then
  echo ""
  echo "→ Definindo o segredo ADMIN_SETUP_TOKEN..."
  "$CLI" secrets set "ADMIN_SETUP_TOKEN=${ADMIN_SETUP_TOKEN}"
  echo "  Lembre-se: remova esse segredo depois de criar o primeiro administrador."
  echo "  (Supabase → Edge Functions → admin-usuarios → Secrets → remover)"
else
  echo ""
  echo "→ Segredo ADMIN_SETUP_TOKEN não definido."
  echo "  Para criar o primeiro administrador, defina-o antes de rodar:"
  echo "    export ADMIN_SETUP_TOKEN=\$(openssl rand -hex 24)"
  echo "    bash scripts/publicar-edge-functions.sh   (a secret é reaplicada)"
  echo "  ou, pelo painel: Edge Functions → admin-usuarios → Secrets"
fi

echo ""
echo "✓ Edge Functions publicadas."
echo "  Confira em: Supabase → Edge Functions (as duas devem aparecer como 'Deployed')"
