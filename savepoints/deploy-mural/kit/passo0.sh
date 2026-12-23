#!/usr/bin/env bash
# DEPLOY DO MURAL — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]
#   (sem modo)  confere git + banco (é o que a IDA e o PORTÃO exigem)
#   --so-banco  só o banco (a ida usa depois de cada migration)
#   --volta     só LÊ o estado (não trava em nada; a volta decide pelos RESULTADO)
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

MODO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --so-banco|--volta) [ -z "$MODO" ] || die "use apenas um modo (--so-banco ou --volta)"; MODO="$1"; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    *) die "uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]" ;;
  esac
done

VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; kit_limpa_pgpass; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "savepoints/deploy-mural/kit/passo0.sql"; echo "MODO SO-BANCO: pin do passo0.sql conferido." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de git." ;;
esac
echo

OUT="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -v ON_ERROR_STOP=1 -f "$PASSO0_SQL" 2>&1)" \
  || {
    # Não imprime o endereço do servidor que o psql põe na mensagem de erro de conexão.
    printf '%s\n' "$OUT" | sed -E 's/(server at )"[^"]*"( \([^)]*\))?/\1"<servidor>"/; s/(host )"[^"]*"/\1"<servidor>"/' | cut -c1-300
    if [ "$MODO_ENSAIO" != "1" ]; then
      echo "DICA: se a mensagem acima fala de SSL/certificado/nome do servidor, o verify-full não passou (o nome do servidor pode não casar com o certificado, ex.: pooler). Tente  KIT_SSL=verify-ca ./passo0.sh  (continua conferindo o MESMO certificado em $KIT_CA_ARQ). NADA foi gravado: o Passo 0 só lê." >&2
    fi
    pare "não consegui ler o estado do banco (conexão/SSL? SQL?)"
  }
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//')"
printf '%s\n' "$NORM"
echo

SIT="$(resultado "$NORM" situacao)"
for _k in situacao ordem base67 dep storage mural_tabelas mural_realtime mural_extras lojas modelos colecoes subcolecoes audit_log; do
  [ -n "$(resultado "$NORM" "$_k")" ] || pare "saída do Passo 0 sem RESULTADO '$_k'"
done
for _k in $ORDEM_DEPLOY; do
  [ -n "$(resultado "$NORM" "m$_k")" ] || pare "saída do Passo 0 sem RESULTADO 'm$_k'"
done

estados_txt() { local k s=""; for k in $ORDEM_DEPLOY; do s="$s $k=$(resultado "$NORM" "m$k")"; done; printf '%s' "${s# }"; }

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$NORM"; then
    echo "AVISO (modo volta): há linhas INESPERADO (não impedem a volta; volta.sh decide pelos RESULTADO)."
  fi
  VEREDITO_DADO=1
  echo "VEREDITO ok (modo volta). situacao=$SIT | $(estados_txt)"
  exit 0
fi

# ── TRAVAS ESTRITAS (cada uma PARA com exit 1) ──
if [ "$(resultado "$NORM" base67)" != "OK" ]; then
  pare "o 67º Deploy (Deploy D) NÃO está inteiro neste banco (falhas: $(resultado "$NORM" base67_falhas)): o Mural EXIGE o deploy anterior completo. Nada foi aplicado."
fi
if [ "$(resultado "$NORM" dep)" != "OK" ]; then
  pare "faltam dependências do Mural no banco (faltam: $(resultado "$NORM" dep_faltam)). Nada foi aplicado."
fi
if [ "$SIT" = "INESPERADO" ] || [ "$(resultado "$NORM" ordem)" != "OK" ]; then
  echo "Linhas fora do esperado:"
  grep -E "INESPERADO|PARE" <<<"$NORM" | cut -c1-320 | head -30 || true
  pare "alguma migration, função ou tabela do Mural está fora do esperado (situação=$SIT, ordem=$(resultado "$NORM" ordem), extras=$(resultado "$NORM" mural_extras)). Nada foi aplicado."
fi
if [ "$(resultado "$NORM" storage)" != "OK" ]; then
  grep -E "^INESPERADO storage" <<<"$NORM" | cut -c1-420 || true
  pare "STORAGE do bucket 'modelos' não está como o Mural precisa: policy de INSERT e de DELETE por pasta da loja e allowed_mime_types NULO (insert=$(resultado "$NORM" storage_insert), delete=$(resultado "$NORM" storage_delete), bucket=$(resultado "$NORM" bucket_modelos), mime=$(resultado "$NORM" bucket_mime)). Sem isso a foto de referência não sobe nem apaga. Nada foi aplicado — avise o coordenador."
fi

# ── RESUMO HUMANO ──
n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
estado_txt() {
  case "$1" in
    ANTES)  echo "ANTES (a ida aplica)" ;;
    NEUTRO) echo "NEUTRO (a volta já passou; a ida reaplica por cima)" ;;
    DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;;
    *)      echo "$1" ;;
  esac
}

echo "RESUMO DO PASSO 0:"
echo "  OK    deploy anterior (67º Deploy D, que herda o 66º Deploy C): 17 md5 vivos conferidos, 16 gatilhos do 910000/920000, 690000 LIGADA."
echo "  OK    dependências do Mural: tabelas e funções de base, colunas de modelos, loop do _wipe_tenant_core, _plan_tecido_criar_card_core $(n dep_criar_card | cut -c1-8), _auditoria_area=$(n dep_auditoria_area)."
echo "  OK    situação do Mural: $SIT   (ordem=$(n ordem); tabelas mural_*=$(n mural_tabelas), no Realtime=$(n mural_realtime))."
for k in $CHAVES_IDA; do echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"; done
echo "  OK    storage do bucket modelos: INSERT=$(n storage_insert) | DELETE=$(n storage_delete) | allowed_mime_types=$(n bucket_mime) | tamanho máximo=$(n bucket_tamanho_max) | restritivas no storage=$(n storage_restritivas)."
if [ "$(n storage_nomes_de_producao)" != "SIM" ]; then
  echo "  AVISO as policies achadas NÃO têm os nomes de produção ('modelos tenant insert' / 'modelos tenant delete'): conferi pelo CONTEÚDO (bucket modelos + pasta da loja). Confirme que são as certas."
fi
case "$(n bucket_tamanho_max)" in NENHUM|AUSENTE) ;; *) echo "  AVISO o bucket 'modelos' tem limite de tamanho por arquivo ($(n bucket_tamanho_max) bytes): foto WebP comprimida passa; arquivo grande não." ;; esac
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n colecoes) coleção(ões), $(n subcolecoes) subcoleção(ões), $(n audit_log) registro(s) na audit_log."
if ge1 "$(n secao_nova_pessoas)"; then
  echo "  AVISO $(n secao_nova_pessoas) pessoa(s) JÁ têm a seção nova 'Aprovar troca de lançamento' (esperado 0): usuário(s)=$(n secao_nova_usuarios), papel(éis)=$(n secao_nova_papeis). Quem for admin da loja aprova sem precisar da seção."
else
  echo "  OK    ninguém tem a seção nova 'Aprovar troca de lançamento' (esperado 0): só admins aprovam até o dono dar a seção a alguém."
fi
echo "  INFO  produtos comprados cuja subcoleção JÁ difere da do card: $(n comprados_acabados_divergem_subcolecao) de $(n comprados_acabados) Acabados ($(n comprados_acabados_divergem_de_verdade) com texto realmente diferente; o resto é vazio × nulo) e $(n comprados_importados_divergem_subcolecao) de $(n comprados_importados) Importados. Depois do Mural, a troca APROVADA move o produto junto (D19); o Sheet segue como hoje. Para o dono saber."

CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). 940000/950000/960000 criam policy e gatilho (prendem login/upload/Realtime por milissegundos): prefira horário calmo."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min."
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | lojas=$(n lojas) modelos=$(n modelos) colecoes=$(n colecoes) subcolecoes=$(n subcolecoes) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  VOLTOU)  echo "  => VOLTA aplicada (funções neutras; tabelas e dados do Mural ficaram): pronto para nova ida se desejado." ;;
  MEIO)    echo "  => RETOMADA: ./ida.sh aplica apenas o que NÃO está DEPOIS." ;;
  POS-IDA) echo "  => IDA do banco concluída ($N_MIGS/$N_MIGS DEPOIS): rode ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>." ;;
esac
