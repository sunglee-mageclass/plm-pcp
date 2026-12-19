#!/usr/bin/env bash
# DEPLOY 64 — LIGA (a 450000): o ÚLTIMO passo do banco, DEPOIS do site novo no ar. Quem roda: o DONO (ou o Claude, com a liberação EXPLÍCITA dele PARA ESTE deploy).
# A 450000 liga a chave public._explosao_semente_vazia() (`SELECT false` -> `SELECT true`): daí em diante o card NOVO chega VAZIO à Explosão e o envio sem conferência é barrado. SÓ catálogo (1 CREATE OR REPLACE), nenhum dado muda.
# Por que DEPOIS do site: a tela nova é quem sabe preencher/mostrar a Explosão vazia; site VELHO + chave ligada = o site velho não salva a Explosão em card com linha vazia (explosao_versao_antiga) e o Salvar do Sheet
# troca o vazio pela planejada. Por isso a ida (./ida.sh) PARA antes dela e este script só roda quando TODAS as condições abaixo valem — qualquer uma falhando = PARE e nada é aplicado:
#   (a) o marcador $SITE_NO_AR_ARQ_NOME existe, é de HOJE (< 24 h), é deste modo/alvo e do MESMO pins.txt, ARQUIVO INTEIRO (md5 do pins.txt; gravado por ./portao-site.sh --no-ar, que só grava depois de conferir que os arquivos servidos pelo site no ar são os da cópia do portão);
#   (a2) o backup que a ida usou (backup-usado-na-ida.txt) ainda existe e o dump bate com o marcador dele (tamanho e md5);
#   (b) o Version ID ATIVO no Cloudflare, lido AGORA, é o do marcador (única versão a 100%) e NÃO é o do 63º;
#   (c) o Passo 0 inteiro (git + banco, estrito) dá EXATAMENTE a situação POS-IDA: base do 63º + as 12 da ida em DEPOIS, a 450000 em ANTES, md5 de todas as funções batendo, travas do 64º livres;
#   (d) o SQL da 450000 tem o md5 do pins.txt; digitar SIM.
# Depois dela o Passo 0 tem de dar situação LIGADA. Retomável/idempotente: se já está LIGADA, só confere e sai.
#   ./liga.sh
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
[ $# -eq 0 ] || die "uso: ./liga.sh   (sem argumentos)"
db_init
kit_trava_escrita "liga.sh"
K="$CHAVES_LIGA"; N450="$(nome_mig "$K")"

echo "== (a) marcador do site no ar =="
M="$BKP_RAIZ/$SITE_NO_AR_ARQ_NOME"
[ -s "$M" ] || die "não achei o marcador do site no ar ($M): a 450000 só roda DEPOIS do site novo no ar e conferido. Publique o site e rode ./portao-site.sh --no-ar --versao <Version ID novo>. Nada foi aplicado."
marcador_confere "$M" "$(modo_atual)" "$(alvo_para_marca)" || die "o marcador $M é de OUTRO modo/alvo (esperado modo $(modo_atual), alvo $(alvo_para_marca)): refaça ./portao-site.sh --no-ar neste banco. Nada foi aplicado."
[ -n "$(find "$M" -mmin -1440 2>/dev/null)" ] || die "o marcador $M tem mais de 24 h: o site pode ter mudado desde então. Refaça ./portao-site.sh --no-ar. Nada foi aplicado."
V_MARCA="$(sed -n 's/^versao_no_ar //p' "$M" | head -1)"; PM_MARCA="$(sed -n 's/^pins_txt_md5 //p' "$M" | head -1)"; V63_MARCA="$(sed -n 's/^versao_63 //p' "$M" | head -1)"
[ -n "$V_MARCA" ] || die "o marcador $M não tem a linha versao_no_ar. Refaça ./portao-site.sh --no-ar."
[ "$V63_MARCA" = "$VERSAO_63" ] || die "o marcador foi gravado com outro VERSAO_63 ($V63_MARCA): o kit mudou desde então. Refaça ./portao-site.sh --no-ar."
pins_ok
[ -n "$PM_MARCA" ] || die "o marcador $M não traz o md5 do pins.txt (pins_txt_md5): foi gravado por uma versão antiga do portão. Refaça ./portao-site.sh --no-ar --versao <Version ID novo>. Nada foi aplicado."
[ "$PM_MARCA" = "$(pins_arquivo_md5)" ] || die "o pins.txt mudou DEPOIS de o site ser conferido (md5 do marcador $PM_MARCA ≠ $(pins_arquivo_md5)): refaça ./portao-site.sh --no-ar --versao <Version ID novo>. Nada foi aplicado."
echo "marcador: $(sed -n 's/^data //p' "$M" | head -1) | site no ar $V_MARCA | head $(sed -n 's/^head //p' "$M" | head -1) | arquivos do site conferidos: $(sed -n 's/^assets_conferidos //p' "$M" | head -1)"

echo; echo "== (a2) o backup que a ida usou (o dump tem de bater com o marcador) =="
USADO="$BKP_RAIZ/backup-usado-na-ida.txt"
SAIDA_REG="rode ./backup.sh (um backup NOVO, conferido) e depois ./ida.sh: com a ida já aplicada ela não aplica nada, só REFAZ este registro (marcado como REFEITO depois da ida) — e então rode ./liga.sh de novo"
[ -s "$USADO" ] || die "não achei $USADO (o registro de qual backup a ida usou). Sem ele não há como provar que o backup existe. Nada foi aplicado. SAÍDA: $SAIDA_REG."
BK_USADO="$(sed -n 's/^pasta //p' "$USADO" | head -1)"
[ -n "$BK_USADO" ] && [ -d "$BK_USADO" ] || die "o backup registrado em $USADO ($BK_USADO) NÃO existe mais. Nada foi aplicado. SAÍDA: $SAIDA_REG. (Se a pasta ainda existir em outro lugar, não a apague: ela é a volta manual dos dados.)"
confere_dump_do_backup "$BK_USADO" || die "o backup da ida ($BK_USADO) NÃO confere com o marcador dele (motivo acima). Nada foi aplicado. SAÍDA: $SAIDA_REG."
backup_da_pasta_confere_alvo "$BK_USADO" || die "$(msg_backup_outro_alvo "$BK_USADO"). Registro: $USADO. Nada foi aplicado. PARE e avise o controlador (se o registro é de uma ida ANTIGA em outro banco: MOVER $USADO para outro lugar — não apagar —, rodar ./ida.sh de novo, que refaz o registro com um backup DESTE banco de menos de 6 h, e então ./liga.sh)."
echo "backup da ida: $BK_USADO — dump conferido (existe, tamanho e md5 = marcador; mesmo modo e alvo)."
if grep -q '^situacao_na_ida .*REFEITO' "$USADO"; then
  echo "AVISO: o registro do backup foi REFEITO depois da ida: o kit não sabe se este dump é de antes ou de depois dela (rede de segurança para a 450000; não conte com ele como o estado de antes da ida). A volta ao 63º é o ./volta.sh."
fi

echo; echo "== (b) o site novo continua no ar (lido AGORA no Cloudflare; só leitura) =="
le_versao_ativa "$(dir_wrangler)"
confere_site_novo_no_ar
[ "$VERSAO_ATIVA" = "$V_MARCA" ] || die "o Version ID ATIVO ($VERSAO_ATIVA) não é o do marcador ($V_MARCA): o site mudou depois da conferência (voltou? outra publicação?). Nada foi aplicado. Refaça ./portao-site.sh --no-ar."
echo "versão ATIVA: $VERSAO_ATIVA (única, 100%; ≠ do 63º $VERSAO_63)."

echo; echo "== (c) Passo 0 inteiro (git + banco, só leitura, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  AVISO|  PARAR|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-300 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/liga-$(date +%Y%m%d-%H%M%S).log"
case "$SIT" in
  LIGADA) echo; echo "A 450000 JÁ está aplicada (situação LIGADA): nada a fazer."; exit 0 ;;
  POS-IDA) ;;
  *) die "a situação do banco é '$SIT': a 450000 só roda com a ida TODA aplicada e ela ainda ANTES (POS-IDA). Nada foi aplicado." ;;
esac
[ "$(resultado "$SAIDA" "m$K")" = "ANTES" ] || die "a 450000 não está em ANTES ($(resultado "$SAIDA" "m$K")). Nada foi aplicado."

echo; echo "== (d) o SQL e o SIM =="
confere_file_pin "supabase/migrations/$N450.sql"
echo "VAI APLICAR: $N450 — liga a chave da Explosão VAZIA (só catálogo; sem trava de tabela; nenhum dado muda)."
echo "   Daqui em diante: card NOVO chega vazio à Explosão; envio com linha vazia é BLOQUEADO; quem não preencher não envia."
echo "   Para desfazer (SEMPRE o PRIMEIRO passo da volta): ./volta.sh   (450000_down primeiro, depois o site antigo, depois o resto)."
echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | site novo no ar e conferido? Digite SIM para LIGAR (qualquer outra coisa PARA; nada foi aplicado): " ok || ok=""
[ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
pins_ok   # de novo, depois da espera do SIM
aplica_sql "$MIG/$N450.sql" "$N450" "$LOG"; rm -f "$LOG_ULTIMO"

echo; echo "== estado DEPOIS (Passo 0 só banco, estrito) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 depois da 450000 NÃO está limpo (veja acima). Avise o controlador; NÃO rode a volta sem falar com ele. Log: $LOG"; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" | cut -c1-200 || true
[ "$(resultado "$SAIDA2" "m$K")" = "DEPOIS" ] || die "depois de aplicar a 450000 o estado dela é '$(resultado "$SAIDA2" "m$K")', não DEPOIS. Avise. Log: $LOG"
[ "$(resultado "$SAIDA2" situacao)" = "LIGADA" ] || die "a situação final não é LIGADA ($(resultado "$SAIDA2" situacao)). Avise. Log: $LOG"
echo
echo "LIGADA: a 450000 está DEPOIS (levou ${DURACAO_ULTIMA} s). Deploy 64 completo no banco e no site. (log: $LOG)"
echo "Confira na tela (roteiro no painel): card novo chega vazio à Explosão; enviar com linha vazia é bloqueado. Se algo estiver errado: ./volta.sh (450000_down primeiro)."
