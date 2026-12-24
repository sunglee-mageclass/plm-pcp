#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — VOLTA (LIFO fixa, retomável).
# Ordem fixa:
#   1) VOLTAR O SITE NO CLOUDFLARE PARA O 68º (928026a4-e63a-4204-b942-90d0337caee0)  — o site novo usa as permissões novas; o 68º, as de Planejamento
#   2) 992000_down  (devolve os 14 wrappers `mural_*` ao texto EXATO do 68º e as 6 policies de leitura ao `USING (tenant_id = get_user_tenant_id())`)
# NENHUM DADO MUDA nem se perde: o `_down` da 992000 só troca texto de função e de policy. NÃO há CSV, NÃO há confirmação para apagar nada (isso era do tamanho
# do adesivo, na volta do 68º, e não existe aqui). Não há `_down_drop` desta migration. NÃO roda inversos de outras migrations: a 992000 é a única coisa desfeita.
# O que a volta MUDA para as pessoas: o Mural REABRE a quem VÊ o Planejamento de Produto (volta a valer `criacao_planejamento`, como no 68º: abrir exige VER o Planejamento;
# mexer exige EDITAR o Planejamento); as permissões `criacao_mural*` dadas no site novo ficam guardadas no banco, sem efeito; e quem tinha a permissão ANTIGA de aprovar
# troca e teve as permissões salvas no site NOVO — como PESSOA ou como PAPEL — perdeu essa linha (o Salvar de permissões do site novo a apaga nos dois casos): depois da
# volta não aprova mais, até quem administra a loja marcar de novo no site antigo.
# Uso: ./volta.sh [--site-voltou-no-painel] [--local-copia <nome_do_banco>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

SITE_PAINEL=0; AUTO_SIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --site-voltou-no-painel) SITE_PAINEL=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; ativa_local_copia "$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./volta.sh [--site-voltou-no-painel] [--local-copia <nome_do_banco>]" ;;
  esac
done
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só em modo ensaio"

db_init
kit_trava_escrita "volta.sh"
pins_ok

EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco."; }
SIT="$(resultado "$EST" situacao)"
estados=""; for k in $ORDEM_DEPLOY; do estados="$estados $k=$(resultado "$EST" "m$k")"; done
echo "Estado atual: situacao=$SIT | alvo=$(db_alvo_seguro "$DB")"
echo "  migration:${estados}   (wrappers antes=$(resultado "$EST" wrappers_antes)/depois=$(resultado "$EST" wrappers_depois) de 14; policies antes=$(resultado "$EST" policies_antes)/depois=$(resultado "$EST" policies_depois) de 6)"
echo "A volta fará: SITE voltar ao 68º ($VERSAO_68) -> LIFO ($CHAVES_LIFO)."
echo "Nota: nenhum dado muda. O Mural REABRE a quem VÊ o Planejamento de Produto (mexer nele volta a exigir EDITAR o Planejamento); as permissões do Mural dadas no site novo ficam guardadas, sem efeito."
echo "      Quem tinha a permissão ANTIGA de aprovar troca e teve as permissões salvas no site NOVO (de uma pessoa OU de um papel) perdeu essa linha: não aprova mais até quem administra a loja marcar de novo."
echo "      Entre o site voltar e o banco voltar (instantes), quem não administra a loja vê o Mural vazio; é o mesmo efeito da ida, ao contrário."
case "$SIT" in
  PRE-IDA) echo "Nada a voltar neste banco (situação $SIT: a migration já está ANTES)." ;;
  INESPERADO) echo "AVISO: a situação lida é INESPERADO (um pouco ANTES, um pouco DEPOIS, ou texto desconhecido). O _down da 992000 aceita estado misto e termina o resto, mas RECUSA texto de outra frente (nada muda)." ;;
esac

if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""
  [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

# 1) Site voltar ao 68º
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
elif [ "$SITE_PAINEL" = "1" ]; then
  echo; echo "Volte o site no painel Cloudflare para o 68º ($VERSAO_68)."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 68º no ar: " s || s=""
    [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site."
  fi
else
  echo; echo "== conferindo site no Cloudflare (precisa estar no 68º: $VERSAO_68) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_68" ]; then
      echo "OK: site no ar voltou ao 68º ($VERSAO_68)."
      break
    fi
    echo "Site ativo ainda é $VERSAO_ATIVA (esperado 68º $VERSAO_68)."
    echo "Rode em outro terminal:"
    echo "  cd \"$ROOT\" && npx wrangler rollback $VERSAO_68 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio com KIT_ENSAIO_VERSAO_ATIVA_ARQ, versão ativa não é $VERSAO_68"
    r=""; read -r -p "Pressione Enter para conferir de novo (ou digite PARAR): " r || r=""
    [ "$r" != "PARAR" ] || die "parado pelo operador no passo do site."
  done
fi

# 2) LIFO (1 migration). Roda o `_down` em QUALQUER estado que não seja ANTES (DEPOIS ou INESPERADO/misto: a guarda do próprio `_down` recusa texto desconhecido).
for k in $CHAVES_LIFO; do
  n="$(nome_mig "$k")"
  est="$(resultado "$EST" "m$k")"
  case "$est" in
    ANTES) echo "── ${n}_down: pulado (esta migration não está aplicada; estado ANTES)."; continue ;;
  esac
  confere_file_pin "supabase/rollback/${n}_down.sql"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
  echo "── ${n}_down aplicado."
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo estado final da volta. Log: $LOG"; }
SIT2="$(resultado "$EST2" situacao)"
case "$SIT2" in
  PRE-IDA) ;;
  *) mostra_falha_passo0 "$EST2"; die "após a volta o estado ficou '$SIT2' (esperado PRE-IDA). Log: $LOG" ;;
esac
estados2=""; for k in $ORDEM_DEPLOY; do estados2="$estados2 $k=$(resultado "$EST2" "m$k")"; done
echo
echo "=== VOLTA DA PERMISSÃO PRÓPRIA DO MURAL CONCLUÍDA ==="
echo "Estado final: situacao=$SIT2 |${estados2} | log: $LOG"
echo "O Mural voltou ao que era no 68º: quem VÊ o Planejamento de Produto volta a abrir o Mural (e só quem EDITA o Planejamento volta a mexer nele); as permissões do Mural dadas no site novo ficaram guardadas no banco, sem efeito."
echo "Quem tinha a permissão antiga de 'Aprovar troca de lançamento' e teve as permissões salvas no site NOVO (de uma pessoa OU de um papel) NÃO aprova mais até quem administra a loja marcar de novo."
echo "(a lista de quem tinha essa permissão ANTES da ida está no backup: arquivo quem-tinha-aprovar-troca.txt na pasta indicada em $BKP_RAIZ/backup-usado-na-ida.txt)."
echo "Nenhum dado mudou. Nova ida: ./ida.sh (reaplica por cima)."
