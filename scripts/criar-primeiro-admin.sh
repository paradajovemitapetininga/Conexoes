#!/usr/bin/env bash
# =============================================================================
# criar-primeiro-admin.sh — cria o PRIMEIRO administrador do Conexões Polo 1
# -----------------------------------------------------------------------------
# O cadastro de administradores não é público. Este script usa o caminho de
# bootstrap: ele só funciona enquanto o segredo ADMIN_SETUP_TOKEN estiver
# configurado na Edge Function admin-usuarios e enquanto ainda não existir
# nenhum administrador ativo.
#
# USO
#   export ADMIN_SETUP_TOKEN='segredo-configurado-na-edge-function'
#   export NOME_ADMIN='Coordenação do Polo 1'
#   export EMAIL_ADMIN='coordenacao@instituicao.gov.br'
#   export SENHA_ADMIN='uma-senha-forte-aqui'
#   bash scripts/criar-primeiro-admin.sh
#
# Depois de criar o administrador:
#   1. apague o segredo ADMIN_SETUP_TOKEN (Supabase → Edge Functions →
#      admin-usuarios → Secrets) — o caminho de bootstrap fecha;
#   2. entre em https://conexoes-polo1.vercel.app/admin/ com o e-mail e a senha.
# =============================================================================
set -euo pipefail

SUPABASE_URL="${SUPABASE_URL:-https://cuameefomltdijuygzoy.supabase.co}"
FUNCAO="${SUPABASE_URL}/functions/v1/admin-usuarios"

: "${ADMIN_SETUP_TOKEN:?Defina ADMIN_SETUP_TOKEN (o mesmo valor que está no secret da Edge Function).}"
: "${NOME_ADMIN:?Defina NOME_ADMIN.}"
: "${EMAIL_ADMIN:?Defina EMAIL_ADMIN.}"
: "${SENHA_ADMIN:?Defina SENHA_ADMIN.}"
PAPEL="${PAPEL_ADMIN:-administrador}"
STATUS="${STATUS_ADMIN:-ativo}"

if [ "${#SENHA_ADMIN}" -lt 8 ]; then
  echo "✗ A senha precisa ter ao menos 8 caracteres."
  exit 1
fi

echo "→ Enviando cadastro para $FUNCAO ..."
RESPOSTA="$(curl -sS -w '\n%{http_code}' -X POST "$FUNCAO" \
  -H "x-admin-setup-token: ${ADMIN_SETUP_TOKEN}" \
  -H "apikey: ${SUPABASE_ACCESS_TOKEN:-}" \
  -H 'Content-Type: application/json' \
  -d "$(cat <<JSON
{
  "acao": "criar",
  "nome": "${NOME_ADMIN}",
  "email": "${EMAIL_ADMIN}",
  "senha": "${SENHA_ADMIN}",
  "papel": "${PAPEL}",
  "status": "${STATUS}"
}
JSON
)")"

CODIGO="$(printf '%s' "$RESPOSTA" | tail -n1)"
CORPO="$(printf '%s' "$RESPOSTA" | sed '$d')"

echo ""
if [ "$CODIGO" = "201" ]; then
  echo "✓ Administrador criado (${PAPEL})."
  echo "$CORPO" | head -c 600; echo
  echo ""
  echo "Próximos passos:"
  echo "  1. REMOVA o segredo ADMIN_SETUP_TOKEN:"
  echo "     Supabase → Edge Functions → admin-usuarios → Secrets → remover"
  echo "  2. Entre em https://conexoes-polo1.vercel.app/admin/ com ${EMAIL_ADMIN}"
  exit 0
fi

echo "✗ Falha no cadastro (HTTP ${CODIGO}):"
echo "$CORPO" | head -c 1200; echo
case "$CORPO" in
  *"bootstrap_encerrado"*)
    echo ""
    echo "  Já existe administrador ativo — o bootstrap está fechado de propósito."
    echo "  Crie o novo administrador entrando no painel como administrador." ;;
  *"401"*|*"Token"*)
    echo ""
    echo "  O segredo ADMIN_SETUP_TOKEN não confere com o configurado na Edge Function." ;;
  *bootstrap*)
    echo ""
    echo "  A Edge Function admin-usuarios ainda não foi publicada, ou o segredo não foi definido." ;;
esac
exit 1
