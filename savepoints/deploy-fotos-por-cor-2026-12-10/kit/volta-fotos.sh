#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — VOLTA (LIFO). 1º o SITE (Version ID do 56º no painel Cloudflare), depois o banco.
# Desfaz SÓ a migration deste kit: 20261227100000_modelo_variante_foto_preencher_down = DROP FUNCTION IF EXISTS das 2 funções novas (wrapper e depois o _core).
# Só catálogo: nenhum dado muda. NÃO apaga nenhuma foto: as linhas já gravadas em modelo_variante_fotos e os arquivos no bucket "modelos" FICAM
# (o site antigo continua lendo/gravando foto por cor pelas funções de sempre, que esta entrega nunca tocou).
# LIFO com o resto: este inverso roda ANTES do 20261206100000_down (o _down antigo derruba a tabela modelo_variante_fotos; com ele aplicado primeiro, as
# 2 funções novas ficariam no banco falhando com 42P01). O SITE precisa ter voltado ANTES: o site novo chama a função que a volta apaga
# (site novo + banco antigo = toda foto falha em "Falha ao gravar a foto."; site antigo + banco novo = inofensivo).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init
[ -f "$ROLL/${M}_down.sql" ] || die "$ROLL/${M}_down.sql ausente neste checkout"
echo "ATENCAO: o SITE deve ter voltado ANTES (painel Cloudflare > Workers > sistrama > Deployments > Version ID do 56º: $VERSAO_56)."
echo "         Site novo + banco antigo = a aba 'Fotos por cor' falha em toda foto (PGRST202 = função inexistente: recusa definitiva, nada é sobrescrito)."

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { printf '%s\n' "$SAIDA" | tail -n 40; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
grep -E '^(banco alvo|MODO|AVISO|RESULTADO|VEREDITO)' <<<"$SAIDA" || true
EN="$(resultado "$SAIDA" funcoes_novas)"; EA="$(resultado "$SAIDA" antigas)"

# "Nada a desfazer" SÓ quando as 2 funções novas estão ausentes (ANTES). Estado parcial ou md5 diferente = o inverso (DROP IF EXISTS) ainda limpa.
if [ "$EN" = "ANTES" ]; then
  echo "As 2 funções novas já estão ausentes: nada a desfazer."
  [ "$EA" = "OK" ] || echo "AVISO: as 3 funções antigas de foto por cor NÃO estão com o md5 esperado (linhas acima). Esta volta não mexe nelas; avise o controlador."
  exit 0
fi
[ "$EN" = "DEPOIS" ] || echo "AVISO: as 2 funções novas estão em estado fora do esperado (só uma delas, ou md5 diferente do pins.txt): o inverso apaga as que existirem (DROP IF EXISTS). Confira a tabela da seção D acima."
[ "$EA" = "OK" ] || echo "AVISO: as 3 funções antigas NÃO estão com o md5 esperado (linhas acima): esta volta NÃO mexe nelas."

ok=""; read -r -p "Site já voltado? Digite SIM para desfazer o banco (apagar as 2 funções novas; nenhuma foto é apagada): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
aplica_sql "$ROLL/${M}_down.sql" "${M}_down" "$LOG"

echo
echo "== estado depois da volta (as 2 funções novas têm de estar ausentes e as 3 antigas intactas) =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { printf '%s\n' "$SAIDA2" | tail -n 40; die "o Passo 0 pós-volta não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" funcoes_novas)" = "ANTES" ] || die "as 2 funções novas NÃO ficaram ausentes (veja a seção D do Passo 0). Avise."
[ "$(resultado "$SAIDA2" antigas)" = "OK" ] || die "as 3 funções antigas de foto por cor NÃO estão com o md5 esperado depois da volta (a volta não mexe nelas: pode ter sido assim antes). Avise com a saída acima."
echo
echo "BANCO VOLTOU: as 2 funções novas saíram; as 3 antigas estão intactas. Nenhuma foto foi apagada (as já gravadas em modelo_variante_fotos e os arquivos no bucket 'modelos' ficam)."
