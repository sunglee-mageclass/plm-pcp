#!/bin/zsh
# uso: rodada.sh <1b|2> <prefixo da rodada, ex. ab-1b-r1>
# 1 rodada = subir -> prova do codigo -> aquecimento (--rapido, descartado) -> 8c completa -> 6c/9c (--campos) -> copiar log do vite -> descer (so se o servidor for MEU)
set -u
SP=/private/tmp/claude-501/s/466887887068/scratchpad/ab
DBG="/Users/sunglee/PLM + Criação/debugger"
V="$1"; PRE="$2"; WT="$SP/wt-$V"; WTREAL="$(cd "$WT" && pwd -P)"
LOG="$SP/logs/$PRE-rodada.log"
exec > >(tee -a "$LOG") 2>&1
echo "##### $PRE ($V) inicio $(date '+%F %T')  HEAD da worktree: $(git -C "$WT" rev-parse HEAD)"
cd "$DBG" || exit 1
echo "--- status antes:"; ./servidor.sh status
if lsof -nP -iTCP:5199 -sTCP:LISTEN >/dev/null 2>&1; then echo "ABORTA: 5199 ocupada antes de eu subir"; exit 3; fi
./servidor.sh subir "$WT" || { echo "ABORTA: subir falhou"; exit 4; }
echo "worktree servida: $(cat "$DBG/servidor.worktree")  (esperada $WTREAL)"
[[ "$(cat "$DBG/servidor.worktree")" == "$WTREAL" ]] || { echo "ABORTA: servidor serve outra worktree; NAO desco"; exit 5; }
N=$(curl -s --max-time 60 http://localhost:5199/src/lib/colab/ancora-dom.ts | grep -c indiceDosCampos)
N2=$(curl -s --max-time 60 http://localhost:5199/src/components/shared/CursoresDoRegistro.tsx | grep -c indiceDosCampos)
echo "PROVA DO CODIGO SERVIDO: ancora-dom.ts indiceDosCampos=$N ; CursoresDoRegistro.tsx indiceDosCampos=$N2   (esperado: 0 e 0 na 1b; >0 e >0 na 2)"
if [[ "$V" == "1b" && ( "$N" != 0 || "$N2" != 0 ) ]] || [[ "$V" == "2" && ( "$N" == 0 || "$N2" == 0 ) ]]; then echo "ABORTA: codigo servido nao e o esperado"; ./servidor.sh descer; exit 6; fi
cd "$SP/run"
echo "--- aquecimento (--rapido, descartado) $(date +%T)"
AB_PREFIX=ab-warm node ab-medida-8c.mjs --rapido > "$SP/logs/$PRE-aquecimento.log" 2>&1; echo "aquecimento exit=$? $(date +%T)"
L0=$(wc -l < "$DBG/logs/vite-5199.log"); echo "vite.log linhas apos aquecimento: $L0"
echo "--- 8c completa $(date +%T)"
AB_PREFIX=$PRE node ab-medida-8c.mjs > "$SP/logs/$PRE-8c.log" 2>&1; echo "8c exit=$? $(date +%T)"
echo "--- 6c/9c (--campos) $(date +%T)"
AB_PREFIX=$PRE node ab-medida-campos.mjs --campos > "$SP/logs/$PRE-campos.log" 2>&1; echo "campos exit=$? $(date +%T)"
cp "$DBG/logs/vite-5199.log" "$SP/logs/vite-$PRE.log"; echo "vite.log linhas no fim: $(wc -l < "$DBG/logs/vite-5199.log") (apos aquecimento: $L0)"
cd "$DBG"
if [[ "$(cat "$DBG/servidor.worktree" 2>/dev/null)" == "$WTREAL" ]]; then ./servidor.sh descer; else echo "NAO DESCO: servidor.worktree=$(cat "$DBG/servidor.worktree" 2>/dev/null) nao e o meu"; fi
./servidor.sh status
echo "##### $PRE fim $(date '+%F %T')"
