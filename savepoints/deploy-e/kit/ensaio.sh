#!/usr/bin/env bash
# DEPLOY E (70º) — ENSAIO (rodado de verdade na cópia local; a saída fica em ENSAIO-SAIDA.txt).
# SÓ na cópia local (127.0.0.1:54422), SÓ em banco ensaio<algo>. NUNCA produção, nunca o banco `postgres` (é a prévia 5190), nunca ~/.sistrama/.
# Sequência:
#   1 passo0 → PRE-IDA (com seg_b antes + e2) · 2 backup completo · 3a ida com o site ≠ 69º → PARE, retrato IDÊNTICO · 3 ida --sim → POS-IDA (tempo medido)
#   · 4 conferências (UPDATE de modelo_id ainda liberado; _bkp_ fechadas) · 5a chave com o site ainda no 69º → PARE · 5 chave --sim (site novo simulado + marcador) → POS-CHAVE
#   · 6 volta --sim --desfazer-acerto → VOLTOU · 7 faxina só de ensaio (_down_drop LIFO) → PRE-IDA, retrato IDÊNTICO ao do passo 1
#   · 8 ida de novo → POS-IDA, retrato IDÊNTICO ao da 1ª ida (exercita o portão da (b) com a 999800 já DEPOIS) · o banco fica em POS-IDA para o portão do site.
# Antes: o banco ensaio<algo> tem de estar no 69º (PRE-IDA) COM o "furo" das 5 _bkp_ (./gerar-estados.sh --local-copia <db> --furo) e o pins.txt gerado.
# Uso: ./ensaio.sh <banco_ensaio>
set -euo pipefail
umask 077
KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
DB="${1:-}"
[ -n "$DB" ] || { echo "uso: ./ensaio.sh <banco_ensaio>" >&2; exit 2; }
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || { echo "PARE: o banco de ensaio tem de se chamar ensaio<algo> (recebi '$DB')." >&2; exit 2; }
URL="postgresql://postgres:postgres@127.0.0.1:54422/$DB"
SAIDA="$KIT_DIR/ENSAIO-SAIDA.txt"
SP="$(mktemp -d "${TMPDIR:-/tmp}/ensaio-deploy-e.XXXXXX")"
BKP="${TMPDIR:-/tmp}/backup-deploy-e-local-$DB"
trap 'rm -rf "$SP"' EXIT
V69="45dc2f7e-e9e5-4389-90b2-ed871399cf75"
printf '{"versions":[{"version_id":"%s","percentage":100}]}\n' "$V69" > "$SP/v69.json"
printf '{"versions":[{"version_id":"11111111-2222-3333-4444-555555555555","percentage":100}]}\n' > "$SP/voutra.json"

retrato() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 "$URL" -f "$KIT_DIR/retrato.sql" > "$1"; }
sql1() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "$1"; }
igual() { if diff "$1" "$2" > "$SP/d.txt"; then echo "   CONFERE: $3 ($(wc -l < "$1" | tr -d ' ') objetos do catálogo idênticos)."; else echo "   FALHOU: $3 — diferenças:"; head -20 "$SP/d.txt"; exit 1; fi; }
sit() { grep -q "^VEREDITO ok. situacao=$2 " "$1" || { echo "FALHOU: esperado situacao=$2"; grep '^VEREDITO' "$1"; exit 1; }; echo "   CONFERE: situacao=$2"; }
passo() { echo; echo "════════ $* ════════"; }
espera_pare() { if "$@" > "$SP/pare.txt" 2>&1; then cat "$SP/pare.txt"; echo "FALHOU: deveria ter PARADO"; exit 1; else grep -E '^PARE|PARE:' "$SP/pare.txt" | head -3; echo "   [o PARE é o esperado]"; fi; }
upd_modelo_id() { sql1 "SELECT string_agg(t || '=' || has_column_privilege('authenticated', ('public.' || t)::regclass, 'modelo_id', 'UPDATE')::text, ' ' ORDER BY t) FROM unnest(ARRAY['produtos_acabados','produtos_importados']) t"; }

{
  echo "ENSAIO do Deploy E (70º) — $(date '+%Y-%m-%d %H:%M:%S') — banco $DB (cópia local, NÃO é produção)"
  echo "git: $(git -C "$KIT_DIR" rev-parse --short=8 HEAD) em $(git -C "$KIT_DIR" rev-parse --abbrev-ref HEAD); pins: $("$KIT_DIR/repin.sh" --check 2>&1 | tail -1)"

  passo "1. Passo 0 completo (esperado: PRE-IDA; seg_b momento=antes OK; e2 'OK so ANTES')"
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-1.txt" 2>&1 || { tail -20 "$SP/p0-1.txt"; echo FALHOU; exit 1; }
  grep -E '^(OK git|- \| VEREDITO|VEREDITO|  OK |  INFO |OK    )' "$SP/p0-1.txt" | cut -c1-240
  sit "$SP/p0-1.txt" PRE-IDA
  retrato "$SP/r0.tsv"

  passo "2. Backup completo (pg_dump no container)"
  "$KIT_DIR/backup.sh" --local-copia "$DB" 2>&1 | grep -v '^##' | sed "s#$BKP#<bkp>#g" | cut -c1-220

  passo "3a. Ida com o site no ar em OUTRA versão (≠ 69º) → tem de PARAR antes de gravar; retrato idêntico"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/voutra.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  retrato "$SP/r0b.tsv"; igual "$SP/r0.tsv" "$SP/r0b.tsv" "a ida recusada não mexeu no banco"

  passo "3. Ida --sim (site simulado = 69º) → POS-IDA"
  T0=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim > "$SP/ida1.txt" 2>&1 || { tail -40 "$SP/ida1.txt"; echo "FALHOU: ida"; exit 1; }
  T1=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
  grep -E '^(── PASSO|<<<|== PORT|VEREDITO e2|- \| VEREDITO|OK: |Linha 22|Linhas .acerta|Depois do acerto|>>> _e2|<<< _e2|   estado|   999800|=== OK|Tempo total|AVISO|PARTE \()' "$SP/ida1.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-220
  echo "   TEMPO DA IDA INTEIRA (34 migrations + acerto + 2 portões + 34 releituras do Passo 0, sem disputa): $(awk -v a="$T0" -v b="$T1" 'BEGIN{printf "%.1f", b-a}') s"
  echo "   Soma só das migrations: $(grep -E '^<<< 2026' "$SP/ida1.txt" | sed -E 's/.*levou ([0-9.]+) s.*/\1/' | awk '{s+=$1} END{printf "%.2f", s}') s"

  passo "4. Conferências depois da ida (POS-IDA; chave ainda NÃO: authenticated ainda pode UPDATE em modelo_id; _bkp_ fechadas)"
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-2.txt" 2>&1 || { tail -20 "$SP/p0-2.txt"; echo FALHOU; exit 1; }
  grep -E '^  (OK|INFO)  (situação|999800|acerto|dados)' "$SP/p0-2.txt" | cut -c1-220
  sit "$SP/p0-2.txt" POS-IDA
  echo "   UPDATE de modelo_id por authenticated: $(upd_modelo_id)"
  retrato "$SP/r1.tsv"

  passo "4b. _bkp_ aberta de novo com o banco em POS-IDA (a 999800 não tem volta) → portão e chave PARAM; ./ida.sh reaplica a 999800"
  "$KIT_DIR/gerar-estados.sh" --local-copia "$DB" --furo 2>&1 | grep -E '^(OK|PARE)' | cut -c1-160
  "$KIT_DIR/passo0.sh" --local-copia "$DB" --so-banco 2>&1 | grep '^VEREDITO' | cut -c1-120
  printf 'data x\nversao_no_ar 11111111-2222-3333-4444-555555555555\nmodo ensaio\nalvo 127.0.0.1:54422/%s\n' "$DB" > "$BKP/site-no-ar-conferido.txt" 2>/dev/null || { mkdir -p "$BKP"; chmod 700 "$BKP"; printf 'data x\nversao_no_ar 11111111-2222-3333-4444-555555555555\nmodo ensaio\nalvo 127.0.0.1:54422/%s\n' "$DB" > "$BKP/site-no-ar-conferido.txt"; }
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/voutra.json" "$KIT_DIR/chave.sh" --local-copia "$DB" --sim
  rm -f "$BKP/site-no-ar-conferido.txt"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/portao-site.sh" --local-copia "$DB" --sim
  env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim 2>&1 | grep -E '^(O banco JÁ|⚠️|<<<|   999800|PARE)' | cut -c1-200
  "$KIT_DIR/passo0.sh" --local-copia "$DB" --so-banco 2>&1 | grep '^VEREDITO' | cut -c1-120
  retrato "$SP/r1b.tsv"; igual "$SP/r1.tsv" "$SP/r1b.tsv" "a 999800 reaplicada não mexeu no resto do catálogo"

  passo "5a. Chave com o site ainda no 69º → tem de PARAR"
  espera_pare env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/chave.sh" --local-copia "$DB" --sim

  passo "5. Chave --sim (site novo simulado 11111111-… + marcador do portão --no-ar simulado) → POS-CHAVE"
  mkdir -p "$BKP" && chmod 700 "$BKP"
  printf 'data %s\nversao_no_ar 11111111-2222-3333-4444-555555555555\nversao_69 %s\nmodo ensaio\nalvo 127.0.0.1:54422/%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$V69" "$DB" > "$BKP/site-no-ar-conferido.txt"
  echo "   (marcador simulado gravado; no dia real quem grava é ./portao-site.sh --no-ar --versao <ID>)"
  env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/voutra.json" "$KIT_DIR/chave.sh" --local-copia "$DB" --sim 2>&1 | grep -E '^(OK|<<<|=== OK|PARE)' | sed "s#$BKP#<bkp>#g" | cut -c1-200
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-3.txt" 2>&1 || { tail -20 "$SP/p0-3.txt"; echo FALHOU; exit 1; }
  sit "$SP/p0-3.txt" POS-CHAVE
  echo "   UPDATE de modelo_id por authenticated: $(upd_modelo_id)"
  rm -f "$BKP/site-no-ar-conferido.txt"

  passo "6. Volta --sim --desfazer-acerto (site simulado = 69º) → VOLTOU"
  env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/volta.sh" --local-copia "$DB" --sim --desfazer-acerto > "$SP/volta.txt" 2>&1 || { tail -40 "$SP/volta.txt"; echo "FALHOU: volta"; exit 1; }
  grep -E '^(A volta fará|── |<<<|>>> _e2|OK: o site|=== VOLTA|AVISO)' "$SP/volta.txt" | sed "s#$BKP#<bkp>#g" | cut -c1-240
  { grep -A12 -E 'DESFAZER DO ACERTO|desfazer do acerto: o backup' "$SP/volta.txt" || true; } | grep -v '^>>>\|^<<<' | cut -c1-200 | head -10
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-4.txt" 2>&1 || { tail -20 "$SP/p0-4.txt"; echo FALHOU; exit 1; }
  sit "$SP/p0-4.txt" VOLTOU
  echo "   UPDATE de modelo_id por authenticated: $(upd_modelo_id)"

  passo "7. Faxina SÓ de ensaio (_down_drop em LIFO; o kit nunca roda) → PRE-IDA com o retrato IDÊNTICO ao do passo 1"
  "$KIT_DIR/gerar-estados.sh" --local-copia "$DB" --drops 2>&1 | grep -E '^(OK|PARE)' | cut -c1-200
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-5.txt" 2>&1 || { tail -20 "$SP/p0-5.txt"; echo FALHOU; exit 1; }
  sit "$SP/p0-5.txt" PRE-IDA
  retrato "$SP/r2.tsv"; igual "$SP/r0.tsv" "$SP/r2.tsv" "volta + faxina devolveram o catálogo do 69º"

  passo "8. Ida de novo --sim → POS-IDA idêntico ao da 1ª (a 999800 já está DEPOIS: o portão da (b) roda e libera mesmo assim)"
  env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim > "$SP/ida2.txt" 2>&1 || { tail -40 "$SP/ida2.txt"; echo "FALHOU: 2ª ida"; exit 1; }
  grep -E '^(== PORT|VEREDITO e2|- \| VEREDITO|OK: |\(999800|Linhas .acerta|Depois do acerto|=== OK|Tempo total)' "$SP/ida2.txt" | cut -c1-220
  "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-6.txt" 2>&1 || { tail -20 "$SP/p0-6.txt"; echo FALHOU; exit 1; }
  sit "$SP/p0-6.txt" POS-IDA
  retrato "$SP/r3.tsv"; igual "$SP/r1.tsv" "$SP/r3.tsv" "a 2ª ida deixou o catálogo idêntico ao da 1ª"

  passo "8b. Obrigação 3: 55P03 na 999808 = retomada SÓ da 808, sem portão (simulado: 999808_down + _down_drop deixam a posição 31)"
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -f "$KIT_DIR/../../../supabase/rollback/20261231999808_seg_b_item_recebido_produto_down.sql" > /dev/null
  psql -X -q -v ON_ERROR_STOP=1 "$URL" -c "SET app.confirmo_apagar_seg_b='sim'" -f "$KIT_DIR/../../../supabase/rollback/20261231999808_seg_b_item_recebido_produto_down_drop.sql" > /dev/null
  "$KIT_DIR/passo0.sh" --local-copia "$DB" --so-banco > "$SP/p0-8b.txt" 2>&1 || true
  grep '^VEREDITO' "$SP/p0-8b.txt" | cut -c1-120
  if grep -q '^VEREDITO ok. situacao=MEIO-IDA posicao=31 ' "$SP/p0-8b.txt"; then
    env KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/v69.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim > "$SP/ida3.txt" 2>&1 || { tail -30 "$SP/ida3.txt"; echo "FALHOU: retomada da 808"; exit 1; }
    grep -E '^(── PASSO|<<< 2026|== PORT|=== OK)' "$SP/ida3.txt" | cut -c1-160
    [ "$(grep -c '^<<< 2026' "$SP/ida3.txt")" = "1" ] && ! grep -q 'PORTÃO' "$SP/ida3.txt" && echo "   CONFERE: só a 999808 rodou, sem portão" || { echo "FALHOU: a retomada não rodou só a 808 sem portão"; exit 1; }
    "$KIT_DIR/passo0.sh" --local-copia "$DB" > "$SP/p0-8c.txt" 2>&1 || { tail -20 "$SP/p0-8c.txt"; echo FALHOU; exit 1; }
    sit "$SP/p0-8c.txt" POS-IDA
    retrato "$SP/r4.tsv"; igual "$SP/r1.tsv" "$SP/r4.tsv" "depois da retomada da 808 o catálogo é o da 1ª ida"
  else echo "   ACHADO: depois de 999808_down + _down_drop o banco NÃO está na posição 31 (veja acima); retomada não ensaiada"; exit 1; fi

  echo; echo "════════ ENSAIO DO BANCO: TUDO CONFERE (o banco $DB ficou em POS-IDA, pronto para o portão do site em modo ensaio) ════════"
} 2>&1 | tee "$SAIDA"
exit "${PIPESTATUS[0]}"
