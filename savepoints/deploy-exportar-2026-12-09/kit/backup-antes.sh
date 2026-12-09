#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — BACKUP ANTES DA IDA (só leitura em produção). Quem roda: o DONO.
# Gera uma pasta NOVA (nunca sobrescreve) em ~/backup-exportar-0912/AAAAMMDD-HHMMSS/ com:
#  1) funcoes-antes.sql — o texto EXATO (pg_get_functiondef) das 2 funções que a ida troca (_exportar_produtos_core e _exportar_tecidos_core);
#     é a prova do "ANTES" e serve de volta manual (psql -X -1 -v ON_ERROR_STOP=1 -f do funcoes-antes.sql da pasta MAIS ANTIGA; comando pronto no README). Esta ida só muda FUNÇÕES: nenhum dado/tabela muda, então este arquivo já cobre o lote.
#  2) prod-public.dump — pg_dump do schema public (custom format), pelo pg_dump do container Docker (17), porque o do Mac é 15 e recusa servidor 17.
#     Se o container/rede falhar o passo 1 já basta. (--so-funcoes pula o dump: é o que a ida usa quando não achou backup recente.)
# Rerodar NÃO apaga o anterior: o 1º backup (antes de qualquer ida) é o ANTES verdadeiro — não o apague até o deploy estar conferido E você não precisar mais da volta.
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
db_init
SO_FUNCOES=0; [ "${1:-}" = "--so-funcoes" ] && SO_FUNCOES=1

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
OUT="$BKP_RAIZ/$(date +%Y%m%d-%H%M%S)"
[ ! -e "$OUT" ] || die "$OUT já existe (rode de novo em 1 segundo)"
mkdir "$OUT" && chmod 700 "$OUT"

echo ">>> 1/2 texto das 2 funções (psql, só SELECT) -> $OUT/funcoes-antes.sql"
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "
SELECT '-- ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' em ' || now()::text || E'\n' || pg_get_functiondef(p.oid) || E';\n'
FROM pg_proc p WHERE p.oid IN (
  to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'),
  to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))
ORDER BY p.proname" > "$OUT/funcoes-antes.sql" || { rm -f "$OUT/funcoes-antes.sql"; rmdir "$OUT" 2>/dev/null || true; die "falhou o passo 1 (nada foi aplicado em produção; apaguei o arquivo e a pasta vazios)"; }
N=$(grep -c '^CREATE OR REPLACE FUNCTION' "$OUT/funcoes-antes.sql" || true)
[ "$N" -eq 2 ] || { mv "$OUT/funcoes-antes.sql" "$OUT/INCOMPLETO-funcoes-antes.sql"; die "BACKUP INCOMPLETO: achei $N de 2 funções (renomeei para $OUT/INCOMPLETO-funcoes-antes.sql: a volta manual e a ida não o usam)"; }
echo "OK 2 funções, $(wc -l < "$OUT/funcoes-antes.sql") linhas. (as linhas '-- ... md5=' do arquivo dizem em que estado estavam: ANTES ou, se for rerodada depois da ida, DEPOIS)"

if [ "$SO_FUNCOES" -eq 1 ]; then
  echo ">>> --so-funcoes: sem pg_dump."
else
  echo ">>> 2/2 pg_dump schema public (container Docker)"
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^supabase_db_banco-local$'; then
    if DBURL="$DB" docker exec -e DBURL supabase_db_banco-local sh -c 'pg_dump "$DBURL" --schema=public --no-owner -Fc' > "$OUT/prod-public.dump"; then
      echo "OK $(du -h "$OUT/prod-public.dump" | cut -f1) -> $OUT/prod-public.dump"
    else
      echo "AVISO: pg_dump falhou (rede/versão). O passo 1 já cobre este lote; siga ou pare, você decide."; rm -f "$OUT/prod-public.dump"
    fi
  else
    echo "AVISO: container supabase_db_banco-local não está rodando; pulando o dump completo (o passo 1 já cobre este lote)."
  fi
fi
chmod 600 "$OUT"/* 2>/dev/null || true
ls -la "$OUT"
echo "Apague a pasta $BKP_RAIZ SÓ depois da conferência na tela e quando não precisar mais da volta (ela É a volta manual; tem dado de produção)."
