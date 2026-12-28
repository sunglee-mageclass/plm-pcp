#!/bin/zsh
# B C B C: 2 r1, 3 r1, 2 r2, 3 r2 (para na primeira falha)
SP=/private/tmp/claude-501/s/466887887068/scratchpad/t3
cd "$SP/run" || exit 1
for par in "2 t3-2-r1" "3 t3-3-r1" "2 t3-2-r2" "3 t3-3-r2"; do
  set -- ${=par}
  ./rodada3.sh "$1" "$2" || { echo "PAROU em $2 (exit $?)" | tee -a "$SP/logs/todas.log"; exit 1; }
  echo "ok $2 $(date '+%F %T')" >> "$SP/logs/todas.log"
done
echo "TODAS CONCLUIDAS $(date '+%F %T')" >> "$SP/logs/todas.log"
