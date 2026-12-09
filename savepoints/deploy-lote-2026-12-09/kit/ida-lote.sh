#!/usr/bin/env bash
# DEPLOY DO LOTE 09/dez — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO, em horário calmo.
# Ordem: dist_pa_pi (idempotente; só muda algo se o hotfix ainda não foi aplicado) -> CQ do tecido -> plano do comprado.
# Cada migration tem BEGIN/COMMIT próprio e guarda md5 (aborta sem mudar nada se o banco tem outro texto).
# 55P03 (lock_timeout) / 40P01 (deadlock) = NADA mudou naquela migration: rode o script de novo (as já aplicadas passam, são idempotentes).
# Qualquer outro erro = PARE e avise (não tente de novo no escuro).
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(git -C "$KIT" rev-parse --show-toplevel)"
MIG="$ROOT/supabase/migrations"
DB="$(cat /tmp/dburl.txt)"
BRANCH_ESPERADA="lote/direcionamento-pdf-cq-2026-12-09"

md5f() { if command -v md5 >/dev/null 2>&1; then md5 -q "$1"; else md5sum "$1" | cut -d' ' -f1; fi; }

[ "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" = "$BRANCH_ESPERADA" ] || { echo "PARE: checkout fora da branch $BRANCH_ESPERADA"; exit 1; }
[ -z "$(git -C "$ROOT" status --porcelain -- supabase/migrations)" ] || { echo "PARE: supabase/migrations com alteração local"; exit 1; }
# md5 aprovado de cada migration (portavel: bash 3.2 do macOS nao tem array associativo)
while read -r m pin; do
  [ "$(md5f "$MIG/$m.sql")" = "$pin" ] || { echo "PARE: $m.sql difere da versao aprovada (md5 esperado $pin)"; exit 1; }
done <<'PINS'
20261223100000_dist_pa_pi 5a1f3900ad52451112af3d8566b1d6c2
20261224200000_cq_tecido_estoque_buckets 921e738a79afffa37ef00023f8039e11
20261225100000_direcionamento_plano_comprado 8cca25b0b5f4da5de5f678b93f036848
PINS
# /tmp/dburl.txt e a convencao do projeto; avisa se estiver legivel por outros usuarios da maquina
perm=$(stat -f '%Lp' /tmp/dburl.txt 2>/dev/null || stat -c '%a' /tmp/dburl.txt 2>/dev/null || echo "?")
case "$perm" in 600|400) ;; *) echo "AVISO: /tmp/dburl.txt com permissao $perm (ideal 600: chmod 600 /tmp/dburl.txt)";; esac

echo "== estado ANTES da ida =="
ESTADO="$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$KIT/passo0-lote.sql")" || { echo "PARE: nao consegui ler o estado (conexao?)"; exit 1; }
printf '%s\n' "$ESTADO" | grep -E "estado_|ANTES|DEPOIS|INESPERADO|consultas_ativas|^ +[0-9]+ +\|" || true
printf '%s\n' "$ESTADO" | grep -q "INESPERADO" && { echo "PARE: algum bloco deu INESPERADO (outra frente mexeu no banco). Nada foi aplicado."; exit 1; } || true
read -r -p "Estado conferido (nenhum INESPERADO)? Digite SIM para aplicar: " ok
[ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }

for m in 20261223100000_dist_pa_pi 20261224200000_cq_tecido_estoque_buckets 20261225100000_direcionamento_plano_comprado; do
  echo; echo ">>> aplicando $m"
  psql "$DB" -X -v ON_ERROR_STOP=1 -f "$MIG/$m.sql"
  echo "<<< $m OK"
done

echo; echo "== estado DEPOIS da ida (esperado: os 3 'DEPOIS') =="
psql "$DB" -X -q -f "$KIT/passo0-lote.sql" | grep -E "ANTES|DEPOIS|INESPERADO" || true
echo "Banco pronto. PROXIMO: portao-site.sh -> wrangler deploy (roteiro no painel)."
