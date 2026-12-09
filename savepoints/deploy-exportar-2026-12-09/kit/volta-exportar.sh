#!/usr/bin/env bash
# DEPLOY DO EXPORTAR DADOS (09/dez) — VOLTA (LIFO). 1º o SITE (Version ID anterior no painel Cloudflare), depois o banco.
# Desfaz SÓ as 2 migrations deste kit, na ordem inversa da ida: tecido (20261226110000_down) e depois produto (20261226100000_down).
# Cada inverso devolve o texto de ANTES da função com guarda md5 (aceita o DEPOIS ou o próprio ANTES; idempotente) e só mexe em FUNÇÃO:
# nenhum dado gravado muda. A 20261224200000 (CQ do tecido, 55º) NÃO é desfeita aqui: este kit não toca nela (o inverso do tecido roda ANTES dela, LIFO).
# O SITE precisa ter voltado ANTES: o site novo marca colunas que o banco antigo recusa (exportar_campo_invalido) — a tela de Exportar quebraria.
set -euo pipefail
. "$(dirname "$0")/lib-kit.sh"
db_init
carrega_md5s   # M1_ANTES/DEPOIS e M2_ANTES/DEPOIS lidos das migrations + cada inverso tem de fechar com a sua ida (senão PARA)
echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > o Worker > Deployments > Version ID do 55º: $VERSAO_55)."
echo "         Site novo + banco antigo = a tela de Exportar dá 'coluna não disponível'. Site antigo + banco novo = inofensivo."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { printf '%s\n' "$SAIDA" | tail -n 40; die "o Passo 0 não está limpo (veja acima): não desfaço no escuro. Avise. (Se o motivo for 'migration regerada depois do deploy', a saída é a volta MANUAL com o backup mais antigo: README, bloco Volta, ou o painel.)"; }
grep -E '^(OK git|     md5|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
EP="$(resultado "$SAIDA" produto_core)"; ET="$(resultado "$SAIDA" tecido_core)"
if [ "$EP" = "ANTES" ] && [ "$ET" = "ANTES" ]; then
  echo "As 2 funções já estão no texto de ANTES: nada a desfazer."
  exit 0
fi
read -r -p "Site já voltado? Digite SIM para desfazer o banco ($( [ "$ET" = "DEPOIS" ] && echo "tecido" ) $( [ "$EP" = "DEPOIS" ] && echo "produto" )): " ok
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
if [ "$ET" = "DEPOIS" ]; then aplica_sql "$ROLL/${M2}_down.sql" "${M2}_down" "$LOG"; fi
if [ "$EP" = "DEPOIS" ]; then aplica_sql "$ROLL/${M1}_down.sql" "${M1}_down" "$LOG"; fi

echo
echo "== estado depois da volta (as 2 funções têm de estar ANTES) =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { printf '%s\n' "$SAIDA2" | tail -n 40; die "o Passo 0 pós-volta não está limpo. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" produto_core)" = "ANTES" ] || die "produto_core não voltou ao ANTES (md5 esperado ${M1_ANTES})"
[ "$(resultado "$SAIDA2" tecido_core)" = "ANTES" ] || die "tecido_core não voltou ao ANTES (md5 esperado ${M2_ANTES})"
echo
echo "BANCO VOLTOU: as 2 funções estão no texto de antes (md5 produto ${M1_ANTES}, tecido ${M2_ANTES}). Nenhum dado mudou; o CQ do 55º segue intocado."
