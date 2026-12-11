#!/usr/bin/env bash
# DEPLOY 59º (NCM só com 8 números + Expedição) — IDA DO BANCO (roda ANTES do site). Quem roda: o DONO. HORÁRIO CALMO.
# Aplica, NESTA ORDEM, as 4 migrations (cada uma com BEGIN/COMMIT próprio e guarda md5 dentro dela):
#   1) 20261229100000_ncm_oito_digitos          função + 3 gatilhos trg_ncm_digitos (modelos, artigos, aviamentos). CREATE TRIGGER pega ShareRowExclusive nas 3 tabelas (bloqueia ESCRITA nelas
#                                               por alguns ms; leitura passa), lock_timeout 1500ms. NÃO toca auth/storage/realtime.
#   2) 20261229110000_ncm_oito_digitos_limpeza  correção ÚNICA: grava o NCM só com números onde fecha 8 (modelos, artigos, aviamentos; todas as lojas), com backup em public._bkp_ncm_digitos.
#                                               Só trava de LINHA (UPDATE) + o rev dos cards sobe 1 vez (quem está com o Sheet aberto leva "outra pessoa salvou" uma vez). NÃO mexe nos travados da Integração.
#   3) 20261229120000_ncm_exemplo_api           _integracao_exemplo (modo teste da API): NCM do exemplo sem ponto. Só catálogo.
#   4) 20261229130000_ncm_replicar_so_valido    _replicar_cards_plan_tecido_core: Replicar copia o NCM só se válido. Só catálogo. (Não depende das outras; a ordem é convenção.)
# 55P03/40P01 (trava de tempo / deadlock) = NADA mudou naquela migration: rode o script de novo (o que já está DEPOIS ele pula) — e a reexecução também em horário calmo.
# O que este script faz: Passo 0 (aborta em qualquer INESPERADO) -> exige backup conferido de menos de 6h (./backup.sh) -> pede SIM -> reconfere os md5 dos SQL -> aplica só o que está
# ANTES (ou NEUTRA, na 100000) -> depois de CADA migration confere o estado pelo Passo 0 e imprime o NOTICE/resultado (a limpeza relata limpos/travados/curtos/vazios por tabela e é
# CONFRONTADA com o que o Passo 0 previu) -> no fim exige as 4 DEPOIS, 0 NCM por limpar e o backup com exatamente os registros limpos -> "BANCO PRONTO".
# Qualquer outro erro = PARE e avise (não tente de novo no escuro). Smoke de ESCRITA não existe aqui (nada de UPDATE de teste em produção): a prova de comportamento está no ensaio
# na cópia local; aqui só se confere o catálogo (gatilhos, ACL, md5) e os dados (nada com ponto sobrou fora os travados).
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
db_init

echo "== estado ANTES da ida (Passo 0 inteiro, só leitura) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; echo; die "o Passo 0 não está limpo (veja acima). Nada foi aplicado."; }
grep -E '^(OK git|     md5|RESULTADO|VEREDITO|ATENÇÃO|AVISO)' <<<"$SAIDA" || true
E1="$(resultado "$SAIDA" m100000)"; E2="$(resultado "$SAIDA" m110000)"; E3="$(resultado "$SAIDA" m120000)"; E4="$(resultado "$SAIDA" m130000)"
LIM0="$(resultado "$SAIDA" limpaveis)"; TRAV0="$(resultado "$SAIDA" travados)"; BKP0="$(resultado "$SAIDA" backup_linhas)"
LIM_MOD="$(resultado "$SAIDA" limpaveis_modelos)"; LIM_ART="$(resultado "$SAIDA" limpaveis_artigos)"; LIM_AVI="$(resultado "$SAIDA" limpaveis_aviamentos)"
CUR_MOD="$(resultado "$SAIDA" curtos_modelos)"; CUR_ART="$(resultado "$SAIDA" curtos_artigos)"; CUR_AVI="$(resultado "$SAIDA" curtos_aviamentos)"

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

if [ "$E1" = "DEPOIS" ] && [ "$E2" = "DEPOIS" ] && [ "$E3" = "DEPOIS" ] && [ "$E4" = "DEPOIS" ]; then
  echo
  echo "As 4 migrations JÁ estão aplicadas (DEPOIS) e não há NCM com ponto por limpar: nada a aplicar (rodar a ida de novo é seguro — idempotente)."
else
  BK="$(backup_recente)"
  [ -n "$BK" ] || die "não achei backup CONFERIDO de menos de 6h, do MESMO modo ($(modo_atual)) e do MESMO alvo ($(alvo_para_marca)) desta ida, em $BKP_RAIZ (marcador OK-COMPLETO; backup de outro banco/modo não vale). Esta ida muda dado: rode ./backup.sh e volte. Nada foi aplicado."
  echo; echo "Backup usado (mais recente, conferido, < 6h, modo $(modo_atual), alvo $(alvo_para_marca)): $BK ($( [ -f "$BK/OK-COMPLETO" ] && echo "completo, com pg_dump" || echo "SEM dump completo: escolha sua" ))"
  echo
  echo "VAI APLICAR (em ordem):"
  [ "$E1" = "DEPOIS" ] && echo "   1) $M_GATILHO        (já aplicada: pulo)" || echo "   1) $M_GATILHO        [estado $E1] função + 3 gatilhos (trava de escrita por ms em modelos/artigos/aviamentos)"
  [ "$E2" = "DEPOIS" ] && echo "   2) $M_LIMPEZA   (já aplicada: pulo)" || echo "   2) $M_LIMPEZA   [estado $E2] limpa $LIM0 NCM com ponto ($LIM_MOD modelos, $LIM_ART artigos, $LIM_AVI aviamentos); $TRAV0 travado(s) ficam; o rev desses cards sobe 1x"
  [ "$E3" = "DEPOIS" ] && echo "   3) $M_EXEMPLO        (já aplicada: pulo)" || echo "   3) $M_EXEMPLO        [estado $E3] exemplo da API sem ponto (só catálogo)"
  [ "$E4" = "DEPOIS" ] && echo "   4) $M_REPLICAR  (já aplicada: pulo)" || echo "   4) $M_REPLICAR  [estado $E4] Replicar copia o NCM só se válido (só catálogo)"
  echo
  echo "ALVO (sem senha): $(db_alvo_seguro "$DB")"
  echo "ESPERADO HOJE (diagnóstico de produção do dono, 11/dez): limpos $((ESPERADO_LIMPOS_MODELOS + ESPERADO_LIMPOS_ARTIGOS + ESPERADO_LIMPOS_AVIAMENTOS)) = modelos $ESPERADO_LIMPOS_MODELOS + artigos $ESPERADO_LIMPOS_ARTIGOS + aviamentos $ESPERADO_LIMPOS_AVIAMENTOS; travados $ESPERADO_TRAVADOS; nao_fecha_8: $ESPERADO_CURTOS_MODELOS em modelos e $ESPERADO_CURTOS_AVIAMENTOS em aviamentos."
  echo "PASSO 0 DE AGORA:                                       limpos $LIM0 = modelos $LIM_MOD + artigos $LIM_ART + aviamentos $LIM_AVI; travados $TRAV0; nao_fecha_8: $CUR_MOD em modelos, $CUR_ART em artigos e $CUR_AVI em aviamentos."
  if [ "$LIM_MOD" = "$ESPERADO_LIMPOS_MODELOS" ] && [ "$LIM_ART" = "$ESPERADO_LIMPOS_ARTIGOS" ] && [ "$LIM_AVI" = "$ESPERADO_LIMPOS_AVIAMENTOS" ] && [ "$TRAV0" = "$ESPERADO_TRAVADOS" ] \
     && [ "$CUR_MOD" = "$ESPERADO_CURTOS_MODELOS" ] && [ "$CUR_ART" = "$ESPERADO_CURTOS_ARTIGOS" ] && [ "$CUR_AVI" = "$ESPERADO_CURTOS_AVIAMENTOS" ]; then
    echo "  => CONFERE com o esperado de hoje."
  else
    echo "  => DIFERENTE do esperado de hoje: se NÃO foi você que mudou dado (ou se não é uma reexecução depois de um 55P03), responda NÃO e avise antes de aplicar."
  fi
  echo
  echo "HORÁRIO CALMO. Logo depois: ./portao-site.sh e PUBLIQUE O SITE sem demora (site velho + banco novo por muito tempo: uma célula de NCM só com espaço numa importação de tecido/aviamento apagaria o NCM existente)."
  ok=""; read -r -p "Alvo $(db_alvo_seguro "$DB") | esperado hoje: limpos $((ESPERADO_LIMPOS_MODELOS + ESPERADO_LIMPOS_ARTIGOS + ESPERADO_LIMPOS_AVIAMENTOS)) ($ESPERADO_LIMPOS_MODELOS/$ESPERADO_LIMPOS_ARTIGOS/$ESPERADO_LIMPOS_AVIAMENTOS), travados $ESPERADO_TRAVADOS | estado conferido, backup feito e horário calmo? Digite SIM para aplicar: " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "cancelado, nada foi aplicado"; exit 1; }
  # Confere DE NOVO, depois da espera do SIM, que os 4 SQL (e o pins.txt) ainda são os aprovados: o arquivo pode ter mudado enquanto você lia a tela.
  pins_ok

  estado_de() { case "$1" in m100000) echo "$E1" ;; m110000) echo "$E2" ;; m120000) echo "$E3" ;; m130000) echo "$E4" ;; esac; }
  for par in "m100000:$M_GATILHO" "m110000:$M_LIMPEZA" "m120000:$M_EXEMPLO" "m130000:$M_REPLICAR"; do
    chave="${par%%:*}"; mig="${par#*:}"
    if [ "$(estado_de "$chave")" = "DEPOIS" ]; then continue; fi
    confere_file_pin "supabase/migrations/$mig.sql"
    aplica_sql "$MIG/$mig.sql" "$mig" "$LOG"
    NOTICES="$(notices_de "$LOG_ULTIMO" 'ncm_(limpeza|exemplo_api|replicar|oito_digitos)')"
    rm -f "$LOG_ULTIMO"
    # estado depois DESTA migration (só banco): a migration tem de estar DEPOIS
    R="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$R"; die "o Passo 0 depois de $mig não está limpo. PARE: NÃO aplique mais nada nem publique o site; avise (a volta: cd \"$KIT\" && ./volta.sh). Log: $LOG"; }
    [ "$(resultado "$R" "$chave")" = "DEPOIS" ] || die "depois de aplicar $mig o estado dela é '$(resultado "$R" "$chave")', não DEPOIS. PARE e avise. Log: $LOG"
    echo "   estado: $chave = DEPOIS"
    if [ "$chave" = "m110000" ]; then
      echo "   --- resultado da limpeza (NOTICE da migration) ---"
      printf '%s\n' "$NOTICES" | sed 's/^/   /'
      # confronto: o "limpos=" de cada tabela tem de ser o "limpaveis" que o Passo 0 previu
      for t in modelos artigos aviamentos; do
        previsto=0; case "$t" in modelos) previsto="$LIM_MOD" ;; artigos) previsto="$LIM_ART" ;; aviamentos) previsto="$LIM_AVI" ;; esac
        got="$(printf '%s\n' "$NOTICES" | sed -n -E "s/.*ncm_limpeza: $t limpos=([0-9]+) .*/\1/p" | head -1)"
        [ -n "$got" ] || die "a limpeza não imprimiu a linha de $t (NOTICE ausente). PARE e avise. Log: $LOG"
        [ "$got" = "$previsto" ] || die "a limpeza de $t gravou $got, mas o Passo 0 previu $previsto: alguém gravou NCM no meio, ou algo divergiu. PARE e avise (nada mais foi aplicado). Log: $LOG"
      done
      echo "   (confere: limpos por tabela = o que o Passo 0 previu: $LIM_MOD / $LIM_ART / $LIM_AVI)"
    elif [ -n "$NOTICES" ]; then
      printf '%s\n' "$NOTICES" | sed 's/^/   /'
    fi
  done
fi

echo
echo "== estado DEPOIS da ida (Passo 0 de novo: as 4 têm de estar DEPOIS, sem NCM por limpar) =="
SAIDA2="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$SAIDA2"; die "o Passo 0 pós-ida não está limpo. NÃO publique o site; avise (a volta: cd \"$KIT\" && ./volta.sh)."; }
grep -E '^(RESULTADO|VEREDITO)' <<<"$SAIDA2" || true
for k in m100000 m110000 m120000 m130000; do
  [ "$(resultado "$SAIDA2" "$k")" = "DEPOIS" ] || die "$k não ficou DEPOIS ('$(resultado "$SAIDA2" "$k")'). NÃO publique o site."
done
[ "$(resultado "$SAIDA2" limpaveis)" = "0" ] || die "ainda há $(resultado "$SAIDA2" limpaveis) NCM com ponto por limpar depois da ida (a limpeza não pegou?). NÃO publique o site; avise."
[ "$(resultado "$SAIDA2" travados)" = "$TRAV0" ] || die "o número de travados mudou ($TRAV0 -> $(resultado "$SAIDA2" travados)) durante a ida. Avise."
BKP1="$(resultado "$SAIDA2" backup_linhas)"
[ "$BKP1" = "$(( BKP0 + LIM0 ))" ] || die "o backup da limpeza (public._bkp_ncm_digitos) tem $BKP1 linha(s); esperado $(( BKP0 + LIM0 )) ($BKP0 de antes + $LIM0 desta ida). Avise."
echo "OK: 4 migrations DEPOIS | limpaveis = 0 | travados = $TRAV0 (inalterado) | backup da limpeza = $BKP1 linha(s) (= $BKP0 de antes + $LIM0 desta ida)."

echo
echo "BANCO PRONTO — aguarde ~10 s (o PostgREST recarrega o esquema) e rode ./portao-site.sh; publique o SITE logo em seguida (roteiro no painel)."
echo "Quem estiver com o Sheet de um desses cards aberto vai ver 'outra pessoa salvou' UMA vez (o rev subiu na limpeza): pedir para recarregar (Cmd+Shift+R)."
[ "$TRAV0" = "0" ] || echo "LEMBRETE: $TRAV0 produto(s) Integrável/Integrado ficaram com NCM com ponto (lista no Passo 0, bloco B2): 2º passo com o dono."
