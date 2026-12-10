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

SAIDA="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 (--volta) não conseguiu ler o banco (veja acima): não desfaço no escuro. Avise."; }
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

# O --volta não passa pelo preflight do git (a árvore pode ter andado): por isso o inverso, que está prestes a rodar no banco de PRODUÇÃO, é conferido aqui
# contra o md5 aprovado no pins.txt (FILE). Se não bater, NÃO aplico SQL que ninguém revisou: a volta manual é só os 2 DROPs abaixo (wrapper primeiro, depois o core).
REL_DOWN="supabase/rollback/${M}_down.sql"
if ! ( confere_file_pin "$REL_DOWN" ) ; then
  echo "VOLTA MANUAL (cole como está; só apaga as 2 funções novas, nada mais):" >&2
  echo "  psql \"\$(cat /tmp/dburl.txt)\" -X -v ON_ERROR_STOP=1 -c 'DROP FUNCTION IF EXISTS public.modelo_variante_foto_preencher(uuid, uuid, uuid, text)' -c 'DROP FUNCTION IF EXISTS public._modelo_variante_foto_preencher_core(uuid, uuid, uuid, text)'" >&2
  die "o inverso $REL_DOWN difere do aprovado em pins.txt (acima): NÃO o aplico. Use a volta manual acima ou peça o repin ao controlador."
fi
echo
echo "O que o inverso vai rodar no banco (confira os 2 DROP; é só isto):"
echo "-----------------------------------------------------------------"
cat "$ROLL/${M}_down.sql"
echo "-----------------------------------------------------------------"
ok=""; read -r -p "Site já voltado? Digite SIM para desfazer o banco (apagar as 2 funções novas; nenhuma foto é apagada): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado"; exit 1; }
confere_file_pin "$REL_DOWN"   # de novo, depois da espera do SIM (o arquivo pode ter mudado enquanto você lia)

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"
aplica_sql "$ROLL/${M}_down.sql" "${M}_down" "$LOG"

echo
echo "== estado depois da volta (as 2 funções novas têm de estar ausentes e as 3 antigas intactas) =="
SAIDA2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-volta não conseguiu ler o banco. Avise."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
[ "$(resultado "$SAIDA2" funcoes_novas)" = "ANTES" ] || die "as 2 funções novas NÃO ficaram ausentes (veja a seção D do Passo 0). Avise."
[ "$(resultado "$SAIDA2" antigas)" = "OK" ] || die "as 3 funções antigas de foto por cor NÃO estão com o md5 esperado depois da volta (a volta não mexe nelas: pode ter sido assim antes). Avise com a saída acima."
echo
echo "BANCO VOLTOU: as 2 funções novas saíram; as 3 antigas estão intactas. Nenhuma foto foi apagada (as já gravadas em modelo_variante_fotos e os arquivos no bucket 'modelos' ficam)."
