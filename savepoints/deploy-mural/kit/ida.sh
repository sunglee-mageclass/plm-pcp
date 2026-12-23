#!/usr/bin/env bash
# DEPLOY DO MURAL — IDA DO BANCO (roda ANTES do site; molde endurecido do Deploy D / Deploy C / Deploy B).
# ORDEM ÚNICA (7 migrations pré-site): 940000 → 950000 → 960000 → 970000 → 980000 → 990000 → 991000.
# Cada migration pede o seu SIM; cada uma é conferida pelo Passo 0 logo depois; o que já está DEPOIS é pulado (retomável).
# Um estado NEUTRO (depois de uma volta) é reaplicado por cima; o 970000 NÃO reaplica com o 980000 vivo (a própria migration recusa).
# Uso: ./ida.sh [--aceito-sem-dump] [--so-passo0] [--local-copia <db>] [--sim (só em KIT_ENSAIO=1)]
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"

ACEITA_SEM_DUMP=0
SO_PASSO0=0
AUTO_SIM=0
LOCAL_DB_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --aceito-sem-dump) ACEITA_SEM_DUMP=1; shift ;;
    --so-passo0) SO_PASSO0=1; shift ;;
    --local-copia) [ $# -ge 2 ] || die "--local-copia exige <nome_do_banco>"; LOCAL_DB_ARG="$2"; shift 2 ;;
    --sim) AUTO_SIM=1; shift ;;
    *) die "uso: ./ida.sh [--aceito-sem-dump] [--so-passo0] [--local-copia <nome_do_banco>]" ;;
  esac
done

if [ "$SO_PASSO0" = "1" ]; then
  if [ -n "$LOCAL_DB_ARG" ]; then exec "$KIT/passo0.sh" --local-copia "$LOCAL_DB_ARG"; else exec "$KIT/passo0.sh"; fi
fi
[ -z "$LOCAL_DB_ARG" ] || ativa_local_copia "$LOCAL_DB_ARG"
[ "$AUTO_SIM" = "0" ] || [ "$MODO_ENSAIO" = "1" ] || die "--sim só é permitido em modo ensaio (KIT_ENSAIO=1 / --local-copia)"

db_init
kit_trava_escrita "ida.sh"

# ── Aviso quando a ida PARA no meio (M1 da revisão) ────────────────────────────────────────────────────────────────────
# Cada migration é gravada inteira (BEGIN…COMMIT): ao parar na 3ª, a 1ª e a 2ª JÁ estão no banco. A mensagem do erro em si (lib-kit,
# aplica_sql) também serve à volta e não sabe disso; por isso o aviso nasce aqui, num trap de saída: relê o estado real no banco
# (Passo 0 --volta, só leitura) e, se não conseguir (ex.: a conexão caiu), usa a lista que ESTE script sabe que gravou/encontrou.
IDA_FASE="antes"          # antes -> aplicando (loop das migrations) -> fim (só no sucesso)
IDA_PARADA_PELO_DONO=0    # 1 = o dono respondeu algo diferente de SIM (não é erro)
IDA_GRAVADAS=""           # DEPOIS ao começar o loop + as que ESTE script aplicou (reserva, se a releitura falhar)
ida_aviso_parada() {
  local rc="$1" lido fonte lista="" k
  set +e
  [ "$rc" -ne 0 ] || return 0
  [ "$IDA_FASE" = "aplicando" ] || return 0
  # N2: Ctrl-C/TERM durante a releitura NÃO pode pular a limpeza (arquivo temporário com a senha + trava do kit). O `trap 'exit 130' INT` da
  # lib-kit, disparado AQUI DENTRO do trap de saída, sairia sem rodar a limpeza (o bash não repete o trap de EXIT): troca por handlers que
  # limpam e saem. NÃO usar `trap '' INT`: o processo filho (passo0.sh) herdaria "ignorar" e o Ctrl-C não o pararia. A limpeza NÃO vem antes
  # da releitura: no ensaio o arquivo temporário da URL local é um dos que ela apaga, e o passo0.sh filho precisa dele.
  trap 'kit_limpa_pgpass; exit 130' INT; trap 'kit_limpa_pgpass; exit 143' TERM; trap 'kit_limpa_pgpass; exit 131' QUIT; trap 'kit_limpa_pgpass; exit 129' HUP
  echo
  echo "(relendo o estado real do banco para dizer o que já foi gravado; só leitura, pode levar alguns segundos…)"
  lido="$("$KIT/passo0.sh" --volta 2>&1)"
  if [ $? -eq 0 ] && [ -n "$(resultado "$lido" situacao)" ]; then
    for k in $ORDEM_DEPLOY; do [ "$(resultado "$lido" "m$k")" = "DEPOIS" ] && lista="$lista $k"; done
    fonte="estado relido agora no banco"
  else
    lista="$IDA_GRAVADAS"
    fonte="NÃO consegui reler o banco; esta é a lista que este script gravou/encontrou"
  fi
  lista="${lista# }"
  echo
  if [ "$IDA_PARADA_PELO_DONO" = "1" ]; then echo "=== IDA PARADA POR VOCÊ (nada deste passo foi aplicado) ==="; else echo "=== A IDA PAROU (código de saída $rc) ==="; fi
  if [ -n "$lista" ]; then
    echo "O banco JÁ MUDOU: migrations do Mural gravadas ($fonte): $lista"
    echo "O site ANTIGO segue funcionando (nada dele chama o Mural): não há pressa."
    echo "  • Para CONTINUAR: ./ida.sh de novo (lê o estado real e segue de onde parou)."
    if [ "$IDA_PARADA_PELO_DONO" != "1" ]; then
      echo "  • Se o motivo foi só trava, conexão ou outra falha passageira (a mensagem acima diz): é isso mesmo, rode ./ida.sh de novo."
      echo "  • Se foi erro de SQL, estado inesperado ou algo que exija CORRIGIR alguma coisa: NÃO corrija no escuro. Rode ./volta.sh PRIMEIRO"
      echo "    (a ordem do README: erro depois de gravar = volta primeiro); correção só testada na cópia local e com nova liberação do dono."
    fi
    echo "  • Para DESFAZER: ./volta.sh."
  else
    echo "Nada deste deploy foi gravado no banco ($fonte): nenhuma migration do Mural está em DEPOIS. Pode rodar ./ida.sh de novo quando resolver."
  fi
}
trap 'ida_aviso_parada "$?"; kit_limpa_pgpass' EXIT

desc_mig() {
  case "$1" in
    940000) echo "Mural: tabela de VAGAS (card branco do quadro) + 11 funções (criar, mover, excluir vaga etc.), com permissão e auditoria." ;;
    950000) echo "Mural: ADESIVOS, REFERÊNCIAS (fotos) e APARÊNCIA por coleção/subcoleção — 4 tabelas, 12 funções; redefine _auditoria_area (e961103c → 4d0254b7)." ;;
    960000) echo "Mural: PEDIDOS DE TROCA de lançamento (tabela + gatilho em modelos) + 8 funções (pedir, aprovar, recusar, cancelar)." ;;
    970000) echo "Mural: resultado da troca 'já visto' (3 colunas + índice + gatilho + 3 funções) — o aviso some depois que a pessoa vê." ;;
    980000) echo "Mural: ajustes do dono na troca (lacrado não bloqueia mais; motivo obrigatório; destino sem lançamento/subcoleção) — reescreve só 2 funções." ;;
    990000) echo "Mural: TAMANHO do adesivo (colunas largura/altura + trava de valores + 2 funções)." ;;
    991000) echo "Mural: AUDITORIA passa a mostrar posição e tamanho do adesivo e as listas das fotos de referência a quem não vê custo (redefine SÓ _auditoria_numjson_ok, 174c19ff → d5137cad; nenhum dado muda)." ;;
    *) die "desc_mig: chave desconhecida $1" ;;
  esac
}
trava_mig() {
  case "$1" in
    940000) echo "HORÁRIO CALMO — CREATE TABLE com chave estrangeira (trava curta em tenants/colecoes/colecao_subcolecoes) + CREATE POLICY (trava curta em tabelas de login/arquivos/Realtime até o COMMIT); lock_timeout 1,5 s; 55P03 repete" ;;
    950000) echo "HORÁRIO CALMO — 4 tabelas novas com chave estrangeira + CREATE POLICY (mesma trava curta do 940000); lock_timeout 1,5 s; 55P03 repete" ;;
    960000) echo "HORÁRIO CALMO — tabela nova + GATILHO em modelos (trava curta em modelos) + CREATE POLICY; lock_timeout 1,5 s; 55P03 repete" ;;
    970000) echo "trava curta SÓ na tabela mural_pedidos_troca (colunas novas + gatilho); lock_timeout 1,5 s; 55P03 repete" ;;
    980000) echo "só catálogo (reescreve 2 funções; sem trava de tabela)" ;;
    990000) echo "trava curta SÓ na tabela mural_adesivos (colunas novas + CHECK); lock_timeout 1,5 s; 55P03 repete" ;;
    991000) echo "só catálogo (CREATE OR REPLACE de 1 função; sem trava de tabela; qualquer hora)" ;;
    *) die "trava_mig: chave desconhecida $1" ;;
  esac
}
for _k in $CHAVES_IDA; do desc_mig "$_k" >/dev/null; trava_mig "$_k" >/dev/null; done

mostra_atividade() {
  local r
  r="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) || ' ativa(s); ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active','idle in transaction') AND pid <> pg_backend_pid()) || ' longa(s) >1min'" 2>/dev/null)" || r=""
  echo "   Atividade AGORA: ${r:-indisponível}"
}
pede_sim() {
  if [ "$AUTO_SIM" = "1" ]; then echo "   [ENSAIO --sim] confirmando automaticamente: $1"; return 0; fi
  local ok=""
  read -r -p "$1 Digite SIM para aplicar (Enter para parar; retomável): " ok || ok=""
  [ "$ok" = "SIM" ] || { echo "parado por você. Nada deste passo foi aplicado."; IDA_PARADA_PELO_DONO=1; exit 1; }
}

OUTV=""; TEMPOS=""
le_estado() {
  OUTV="$("$KIT/passo0.sh" --so-banco 2>&1)" || { mostra_falha_passo0 "$OUTV"; die "Passo 0 (só banco) falhou. Log: ${LOG:-}"; }
}
aplica_mig() {
  local k="$1" n; n="$(nome_mig "$k")"
  confere_file_pin "supabase/migrations/$n.sql"
  aplica_sql "$MIG/$n.sql" "$n" "$LOG"
  rm -f "$LOG_ULTIMO"
  TEMPOS="$TEMPOS
   $n: ${DURACAO_ULTIMA} s"
  le_estado
  [ "$(resultado "$OUTV" "m$k")" = "DEPOIS" ] || { mostra_falha_passo0 "$OUTV"; die "após aplicar $n o estado ficou '$(resultado "$OUTV" "m$k")'. Log: $LOG"; }
  [ "$(resultado "$OUTV" ordem)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "ordem fora do esperado após $n. Log: $LOG"; }
  IDA_GRAVADAS="${IDA_GRAVADAS:+$IDA_GRAVADAS }$k"
  echo "   estado: m$k = DEPOIS ✔"
}

echo "== estado ANTES da ida (Passo 0 inteiro, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  AVISO|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-300 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

case "$SIT" in
  POS-IDA)
    echo; echo "As $N_MIGS migrations da ida JÁ estão em DEPOIS (idempotente)."
    garante_registro_do_backup
    echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>"
    exit 0 ;;
  PRE-IDA|MEIO|VOLTOU) ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac

OUTV="$SAIDA"
BK="$(backup_recente)"
if [ -z "$BK" ] && [ "$ACEITA_SEM_DUMP" = "1" ]; then
  BACKUP_ACEITA_SEM_DUMP=1 BK="$(backup_recente)"
  [ -n "$BK" ] || die "sem backup recente (< 6 h) deste modo/alvo. Rode ./backup.sh primeiro."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "ATENÇÃO: seguindo SEM pg_dump (--aceito-sem-dump). Digite SEM-DUMP para confirmar: " s || s=""
    [ "$s" = "SEM-DUMP" ] || die "cancelado."
  fi
fi
[ -n "$BK" ] || {
  if tem_backup_sem_dump; then die "só há backup OK-SEM-DUMP: a ida EXIGE ./backup.sh completo (ou decisão do dono: ./ida.sh --aceito-sem-dump)."; fi
  die "não há backup CONFERIDO < 6 h para $(modo_atual) / $(alvo_para_marca). Rode ./backup.sh primeiro."
}
confere_dump_do_backup "$BK" || die "backup $BK não confere com o marcador. Refaça ./backup.sh."
printf 'pasta %s\nsituacao_na_ida %s\nmodo %s\nalvo %s\ngravado em %s\n' "$BK" "$SIT" "$(modo_atual)" "$(alvo_para_marca)" "$(date '+%Y-%m-%d %H:%M:%S')" > "$BKP_RAIZ/backup-usado-na-ida.txt"
echo "Backup conferido: $BK"

MOD_ANTES="$(resultado "$OUTV" modelos)"
COL_ANTES="$(resultado "$OUTV" colecoes)"
SUB_ANTES="$(resultado "$OUTV" subcolecoes)"
AUDIT_ANTES="$(resultado "$OUTV" audit_log)"

IDA_FASE="aplicando"
for k in $CHAVES_IDA; do
  n="$(nome_mig "$k")"
  est="$(resultado "$OUTV" "m$k")"
  if [ "$est" = "DEPOIS" ]; then
    echo "   ($n já está DEPOIS: pulo)"
    IDA_GRAVADAS="${IDA_GRAVADAS:+$IDA_GRAVADAS }$k"
    continue
  fi
  echo; echo "── PASSO: $n   [estado $est]"
  echo "   O que faz: $(desc_mig "$k")"
  echo "   Trava    : $(trava_mig "$k")"
  case "$(trava_mig "$k")" in "HORÁRIO CALMO"*) mostra_atividade ;; esac
  pede_sim "Aplicar $n?"
  aplica_mig "$k"
done

le_estado
[ "$(resultado "$OUTV" situacao)" = "POS-IDA" ] || die "situação final não é POS-IDA ($(resultado "$OUTV" situacao)). Log: $LOG"
confere_contagem "modelos" "$MOD_ANTES" "$(resultado "$OUTV" modelos)"
confere_contagem "colecoes" "$COL_ANTES" "$(resultado "$OUTV" colecoes)"
confere_contagem "subcolecoes" "$SUB_ANTES" "$(resultado "$OUTV" subcolecoes)"
confere_contagem "audit_log" "$AUDIT_ANTES" "$(resultado "$OUTV" audit_log)"

IDA_FASE="fim"
echo
echo "=== OK: IDA DO DEPLOY DO MURAL CONCLUÍDA ($N_MIGS/$N_MIGS DEPOIS | situação POS-IDA) ==="
echo "Tempos:$TEMPOS"
echo "Log: $LOG"
echo "Próximos passos:"
echo "  1) Portão do site (cópia limpa):         ./portao-site.sh"
echo "  2) Publicar site (wrangler deploy) e:    ./portao-site.sh --no-ar --versao <ID>"
echo "  (o banco do Mural já está no ar: o site ANTIGO continua funcionando — as funções novas só são chamadas pelo site novo)"
