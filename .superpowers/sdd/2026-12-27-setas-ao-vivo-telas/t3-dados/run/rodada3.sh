#!/bin/zsh
# uso: rodada3.sh <2|3> <prefixo da rodada, ex. t3-2-r1>
# 1 rodada = subir -> prova do codigo -> aquecimento (--rapido, descartado) -> 8c completa -> 6c/9c (--campos) -> copiar log do vite -> descer (so se o servidor for MEU)
set -u
SP=/private/tmp/claude-501/s/466887887068/scratchpad/t3
DBG="/Users/sunglee/PLM + Criação/debugger"
V="$1"; PRE="$2"; WT="$SP/wt-$V"; WTREAL="$(cd "$WT" && pwd -P)"
LOG="$SP/logs/$PRE-rodada.log"
exec > >(tee -a "$LOG") 2>&1
echo "##### $PRE (versao $V) inicio $(date '+%F %T')  HEAD da worktree: $(git -C "$WT" rev-parse HEAD)  loadavg: $(sysctl -n vm.loadavg)"
cd "$DBG" || exit 1
echo "--- status antes:"; ./servidor.sh status
if lsof -nP -iTCP:5199 -sTCP:LISTEN >/dev/null 2>&1; then echo "ABORTA: 5199 ocupada antes de eu subir"; exit 3; fi
./servidor.sh subir "$WT" || { echo "ABORTA: subir falhou"; exit 4; }
echo "worktree servida: $(cat "$DBG/servidor.worktree")  (esperada $WTREAL)"
[[ "$(cat "$DBG/servidor.worktree")" == "$WTREAL" ]] || { echo "ABORTA: servidor serve outra worktree; NAO desco"; exit 5; }
A1=$(curl -s --max-time 60 http://localhost:5199/src/lib/colab/ancora-dom.ts)
A2=$(curl -s --max-time 60 http://localhost:5199/src/components/shared/CursoresDoRegistro.tsx)
I1=$(print -r -- "$A1" | grep -c indiceDosCampos); I2=$(print -r -- "$A2" | grep -c indiceDosCampos)
M1=$(print -r -- "$A1" | grep -c MAX_PONTOS_DO_TIQUE); M2=$(print -r -- "$A2" | grep -c MAX_PONTOS_DO_TIQUE)
P2=$(print -r -- "$A2" | grep -c "new Map")
echo "PROVA DO CODIGO SERVIDO: indiceDosCampos ancora-dom=$I1 CursoresDoRegistro=$I2 ; MAX_PONTOS_DO_TIQUE ancora-dom=$M1 CursoresDoRegistro=$M2 ; 'new Map' em CursoresDoRegistro=$P2   (2: indice>0,>0 e MAX=0,0 ; 3: indice>0,>0 e MAX>0,>0)"
OK=0
if [[ "$V" == "2" && "$I1" != 0 && "$I2" != 0 && "$M1" == 0 && "$M2" == 0 ]]; then OK=1; fi
if [[ "$V" == "3" && "$I1" != 0 && "$I2" != 0 && "$M1" != 0 ]]; then OK=1; fi   # MAX_PONTOS_DO_TIQUE em CursoresDoRegistro: so informativo (o transformador pode tirar a linha)
if [[ "$OK" != 1 ]]; then echo "ABORTA: codigo servido nao e o esperado"; ./servidor.sh descer; exit 6; fi
cd "$SP/run"
echo "--- aquecimento (--rapido, descartado) $(date +%T)"
AB_PREFIX=t3-warm node t3-medida-8c.mjs --rapido > "$SP/logs/$PRE-aquecimento.log" 2>&1; RCW=$?; echo "aquecimento exit=$RCW $(date +%T)"
L0=$(wc -l < "$DBG/logs/vite-5199.log"); echo "vite.log linhas apos aquecimento: $L0"
echo "--- 8c completa $(date +%T)  loadavg: $(sysctl -n vm.loadavg)"
AB_PREFIX=$PRE node t3-medida-8c.mjs > "$SP/logs/$PRE-8c.log" 2>&1; RC8=$?; echo "8c exit=$RC8 $(date +%T)"
echo "--- 6c/9c (--campos) $(date +%T)  loadavg: $(sysctl -n vm.loadavg)"
AB_PREFIX=$PRE node t3-medida-campos.mjs --campos > "$SP/logs/$PRE-campos.log" 2>&1; RCC=$?; echo "campos exit=$RCC $(date +%T)"
cp "$DBG/logs/vite-5199.log" "$SP/logs/vite-$PRE.log"; echo "vite.log linhas no fim: $(wc -l < "$DBG/logs/vite-5199.log") (apos aquecimento: $L0)"
echo "worktree servida ao fim: $(cat "$DBG/servidor.worktree" 2>/dev/null)"
cd "$DBG"
if [[ "$(cat "$DBG/servidor.worktree" 2>/dev/null)" == "$WTREAL" ]]; then ./servidor.sh descer; else echo "NAO DESCO: servidor.worktree=$(cat "$DBG/servidor.worktree" 2>/dev/null) nao e o meu"; fi
./servidor.sh status
echo "##### $PRE fim $(date '+%F %T')  (exit aquecimento=$RCW 8c=$RC8 campos=$RCC)"
[[ "$RCW" == 0 && "$RC8" == 0 && "$RCC" == 0 ]] || { echo "RODADA INVALIDA: um script saiu com erro"; exit 7; }
