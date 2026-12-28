#!/bin/zsh
# registrador leve do A/B: a cada 5 s grava hora, loadavg e os 5 processos com mais CPU
LOG="$1"
while true; do
  echo "== $(date '+%F %T') load=$(sysctl -n vm.loadavg | tr -d '{}')" >> "$LOG"
  ps -Ao pcpu=,pid=,command= 2>/dev/null | sort -rn | head -5 | cut -c1-150 >> "$LOG"
  sleep 5
done
