#!/bin/zsh
# ciclo de regeracao da 999740 (so copia local 54422): _down do disco -> _down_drop (GUC) -> gerar-e2.mjs 740 -> ida 2x -> confere md5 vivo -> troca os md5 antigos nos testes
set -e
RAIZ="/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e"
cd "$RAIZ"
DBU=postgresql://postgres:postgres@127.0.0.1:54422/postgres
MIGD=.superpowers/sdd/2026-12-26-grade-pa-pi/mig
cp $MIGD/md5-740.txt /private/tmp/claude-501/s/466887887068/scratchpad/md5-740.antigo
psql "$DBU" -v ON_ERROR_STOP=1 -q -f supabase/rollback/20261231999740_e2_grade_oc_down.sql > /dev/null
psql "$DBU" -v ON_ERROR_STOP=1 -q -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql > /dev/null
node $MIGD/gerar-e2.mjs 740 | tail -12
psql "$DBU" -v ON_ERROR_STOP=1 -q -f supabase/migrations/20261231999740_e2_grade_oc.sql > /dev/null
psql "$DBU" -v ON_ERROR_STOP=1 -q -f supabase/migrations/20261231999740_e2_grade_oc.sql > /dev/null
# md5 vivo x md5-740.txt
while IFS=$'\t' read -r sig a b; do
  want=${${b:-$a}#depois=}
  [[ "$sig" == "" ]] && continue
  live=$(psql "$DBU" -Atc "select md5(pg_get_functiondef(to_regprocedure('$sig')))")
  [[ "$live" == "$want" ]] && echo "ok   $sig $live" || { echo "DIFF $sig live=$live want=$want"; exit 1; }
done < $MIGD/md5-740.txt
# troca os md5 que mudaram nos testes
paste -d' ' <(awk -F'\t' '{print $NF}' /private/tmp/claude-501/s/466887887068/scratchpad/md5-740.antigo | sed 's/depois=//') <(awk -F'\t' '{print $NF}' $MIGD/md5-740.txt | sed 's/depois=//') | while read old new; do
  if [[ "$old" != "$new" ]]; then echo "md5 $old -> $new"; grep -rl "$old" tests supabase/rollback 2>/dev/null | while read f; do echo "   troca em $f"; sed -i '' "s/$old/$new/g" "$f"; done; fi
done
git status --short | head -20
