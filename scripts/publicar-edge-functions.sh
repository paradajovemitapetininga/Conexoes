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
#   bash scripts/publicar-edge-functions.sh
#
# O script:
#   1. faz o link com o projeto (pede a senha do banco, se faltar);
#   2. publica admin-ops (verify_jwt LIGADO) e admin-usuarios (verify_jwt
#      DESLIGADO — a função autoriza a si mesma; ver supabase/config.toml);
#   3. (opcional) define o segredo ADMIN_SETUP_TOKEN usado no 1º cadastro.
#
# SEM PAT? Use o caminho manual:
#   Supabase → Edge Functions → Deploy a new function
#     • nome: admin-ops        → cole supabase/functions/admin-ops/index.ts
#     • nome: admin-usuarios  → cole supabase/functions/admin-usuarios/index.ts
#     • Verify JWT: LIGADO em admin-ops, DESLIGADO em admin-usuarios
#       (com Verify JWT ligado, o gateway bloqueia o bootstrap antes da
#        função rodar — ver supabase/config.toml)
# =============================================================================
set -euo pipefail

PROJECT_REF="cuameefomltdijuygzoy"
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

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
      • admin-ops        ← cole supabase/functions/admin-ops/index.ts
      • admin-usuarios  ← cole supabase/functions/admin-usuarios/index.ts
      • Verify JWT: LIGADO em admin-ops, DESLIGADO em admin-usuarios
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
