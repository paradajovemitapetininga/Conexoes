#!/usr/bin/env bash
# =============================================================================
# criar-primeiro-admin.sh — cria o PRIMEIRO administrador do Conexões Polo 1
# -----------------------------------------------------------------------------
# Usa a Edge Function admin-usuarios. Nunca grava em auth.users por SQL.
# O bootstrap só funciona enquanto o segredo estiver configurado e não existir
# administrador ativo. Execute em ambiente seguro e não versiona credenciais.
#
# USO
#   export ADMIN_SETUP_TOKEN='segredo-configurado-na-edge-function'
#   export SUPABASE_PUBLISHABLE_KEY='sb_publishable_...'
#   export NOME_ADMIN='Coordenação do Polo 1'
#   export EMAIL_ADMIN='coordenacao@instituicao.gov.br'
#   export SENHA_ADMIN='uma-senha-forte-aqui'
#   bash scripts/criar-primeiro-admin.sh
#
# Depois de criar o administrador, remova ADMIN_SETUP_TOKEN dos Secrets da
# Edge Function. SUPABASE_ACCESS_TOKEN é uma credencial da Management API e
# nunca deve ser usado como apikey de uma requisição ao projeto.
# =============================================================================
set -euo pipefail

SUPABASE_URL="${SUPABASE_URL:-https://cuameefomltdijuygzoy.supabase.co}"
FUNCAO="${SUPABASE_URL}/functions/v1/admin-usuarios"
CHAVE_PUBLICA="${SUPABASE_PUBLISHABLE_KEY:-${SUPABASE_ANON_KEY:-}}"

: "${ADMIN_SETUP_TOKEN:?Defina ADMIN_SETUP_TOKEN (o mesmo valor que está no Secret da Edge Function).}"
: "${NOME_ADMIN:?Defina NOME_ADMIN.}"
: "${EMAIL_ADMIN:?Defina EMAIL_ADMIN.}"
: "${SENHA_ADMIN:?Defina SENHA_ADMIN.}"
: "${CHAVE_PUBLICA:?Defina SUPABASE_PUBLISHABLE_KEY (ou SUPABASE_ANON_KEY), nunca SUPABASE_ACCESS_TOKEN.}"
PAPEL="${PAPEL_ADMIN:-administrador}"
STATUS="${STATUS_ADMIN:-ativo}"

if [ "${#SENHA_ADMIN}" -lt 8 ]; then
  echo "✗ A senha precisa ter ao menos 8 caracteres."
  exit 1
fi

export NOME_ADMIN EMAIL_ADMIN SENHA_ADMIN
export PAPEL STATUS

echo "→ Enviando cadastro para a Edge Function admin-usuarios ..."
# A senha é serializada por Python e transmitida por stdin do curl, não por
# argumento de processo; o valor não é impresso nem gravado em arquivo.
RESPOSTA="$(python3 -c 'import json, os; print(json.dumps({"acao":"criar","nome":os.environ["NOME_ADMIN"],"email":os.environ["EMAIL_ADMIN"],"senha":os.environ["SENHA_ADMIN"],"papel":os.environ["PAPEL"],"status":os.environ["STATUS"]}))' \
  | curl -sS -w '\n%{http_code}' -X POST "$FUNCAO" \
      -H "x-admin-setup-token: ${ADMIN_SETUP_TOKEN}" \
      -H "apikey: ${CHAVE_PUBLICA}" \
      -H 'Content-Type: application/json' \
      --data-binary @- )"

CODIGO="$(printf '%s' "$RESPOSTA" | tail -n1)"
CORPO="$(printf '%s' "$RESPOSTA" | sed '$d')"

if [ "$CODIGO" = "201" ]; then
  echo "✓ Administrador criado (${PAPEL})."
  echo "$CORPO" | head -c 600; echo
  echo "Próximos passos: remova ADMIN_SETUP_TOKEN dos Secrets e acesse o painel."
  exit 0
fi

echo "✗ Falha no cadastro (HTTP ${CODIGO}):"
echo "$CORPO" | head -c 1200; echo
case "$CORPO" in
  *"bootstrap_encerrado"*)
    echo "Já existe administrador ativo; crie acessos com uma sessão de administrador." ;;
  *"401"*|*"Token"*)
    echo "O segredo ADMIN_SETUP_TOKEN não confere com o configurado na função." ;;
  *bootstrap*)
    echo "A Edge Function admin-usuarios não foi publicada ou o segredo não foi definido." ;;
esac
exit 1
