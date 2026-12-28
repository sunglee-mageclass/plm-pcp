#!/bin/zsh
# Roda medida-semente.sql na COPIA LOCAL, na loja do palco atual (debugger/palco/atual.json). Nao le senha: so tenant_id e o id do dbg-editor-a.
set -uo pipefail
DB_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
[[ "$DB_URL" =~ '@(127\.0\.0\.1|localhost):' ]] || { echo "GUARDA: banco nao e local" >&2; exit 2; }
ATUAL="/Users/sunglee/PLM + Criação/debugger/palco/atual.json"
AQUI="${0:A:h}"
TENANT="$(jq -r .tenant_id "$ATUAL")"
UID_A="$(jq -r '.usuarios[] | select(.chave=="dbg-editor-a") | .id' "$ATUAL")"
[[ -n "$TENANT" && -n "$UID_A" ]] || { echo "sem palco/atual.json" >&2; exit 1; }
# uso: medida-semente.sh [nome da colecao]   (sem nome = "Coleção Medida Setas")
if [[ -n "${1:-}" ]]; then psql "$DB_URL" -X -v tenant="$TENANT" -v uid="$UID_A" -v nome="$1" -f "$AQUI/medida-semente.sql"; else psql "$DB_URL" -X -v tenant="$TENANT" -v uid="$UID_A" -f "$AQUI/medida-semente.sql"; fi
