#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — IDA DO BANCO (roda ANTES do site; molde endurecido do kit do Mural, 68º).
# ORDEM ÚNICA (1 migration pré-site): 992000. Pede o SIM; é conferida pelo Passo 0 logo depois; se já está DEPOIS é pulada (retomável).
# Estado MISTO (um pouco ANTES, um pouco DEPOIS) é INESPERADO: o Passo 0 PARA e nada é aplicado (a migration, sozinha, aceitaria; o kit não).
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

# ── Aviso quando a ida PARA ──────────────────────────────────────────────────────────────────────────────────────────
# A migration é gravada inteira (BEGIN…COMMIT): ou está toda no banco, ou nada mudou. A mensagem do erro em si (lib-kit, aplica_sql) também serve à
# volta e não sabe disso; por isso o aviso nasce aqui, num trap de saída: relê o estado real no banco (Passo 0 --volta, só leitura) e, se não
# conseguir (ex.: a conexão caiu), usa o que ESTE script sabe que gravou/encontrou.
IDA_FASE="antes"          # antes -> aplicando (a migration roda) -> gravada (a migration terminou com COMMIT; só restam as conferências) -> fim (só no sucesso)
IDA_PARADA_PELO_DONO=0    # 1 = o dono respondeu algo diferente de SIM (não é erro)
IDA_GRAVADAS=""           # DEPOIS ao começar + o que ESTE script aplicou (reserva, se a releitura falhar)
ida_aviso_parada() {
  local rc="$1" lido fonte lista="" k
  set +e
  [ "$rc" -ne 0 ] || return 0
  case "$IDA_FASE" in aplicando|gravada) ;; *) return 0 ;; esac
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
  if [ "$IDA_FASE" = "gravada" ]; then
    # A migration JÁ terminou com COMMIT: o que parou foi uma conferência feita DEPOIS dela. Mensagem única, sem "A IDA PAROU" nem "Para SEGUIR" (a
    # mensagem de quem parou o script, logo acima, é a que manda: ela pode pedir para NÃO publicar o site).
    echo "=== A IDA FOI GRAVADA, MAS UMA CONFERÊNCIA FEITA DEPOIS DELA PAROU O SCRIPT (código de saída $rc) ==="
    if [ -n "$lista" ]; then
      echo "O banco JÁ MUDOU: a permissão própria do Mural está GRAVADA ($fonte): $lista. A migration terminou inteira; o que parou foi só a conferência de depois."
    else
      echo "Este script gravou a migration (a transação terminou com COMMIT), mas a releitura do banco NÃO a mostrou em DEPOIS ($fonte). Isto não era esperado: NÃO publique o site e avise o coordenador."
    fi
    echo "⚠️ Com o banco novo e o site ANTIGO (68º) no ar, quem não administra a loja vê o Mural VAZIO e recebe 'sem permissão' ao mexer. Os dados não correm perigo,"
    echo "   mas não deixe assim por muito tempo. O que fazer depende da mensagem logo acima (a que parou o script):"
    echo "  • Se ela fala de conexão que caiu ou de leitura do banco que falhou: rode ./ida.sh de novo. Ele vê que já está gravado, confirma e mostra os próximos passos."
    echo "  • Se ela fala que uma contagem DIMINUIU, ou que o estado ficou diferente do esperado: NÃO publique o site e avise o coordenador."
    echo "  • Para DESFAZER (só se o coordenador mandar): ./volta.sh (o site fica no 68º e o banco volta ao texto do 68º; nenhum dado muda)."
    return 0
  fi
  if [ "$IDA_PARADA_PELO_DONO" = "1" ]; then echo "=== IDA PARADA POR VOCÊ (nada deste passo foi aplicado) ==="; else echo "=== A IDA PAROU (código de saída $rc) ==="; fi
  if [ -n "$lista" ]; then
    echo "O banco JÁ MUDOU: a permissão própria do Mural está GRAVADA ($fonte): $lista"
    echo "⚠️ Com o banco novo e o site ANTIGO (68º) no ar, quem não administra a loja vê o Mural VAZIO e recebe 'sem permissão' ao mexer. Os dados não correm perigo,"
    echo "   mas não deixe assim por muito tempo:"
    echo "  • Para SEGUIR: ./portao-site.sh → publicar o site novo → ./portao-site.sh --no-ar --versao <ID> (ou ./ida.sh de novo, se faltou só a conferência)."
    echo "  • Para DESFAZER: ./volta.sh (o site fica no 68º e o banco volta ao texto do 68º; nenhum dado muda)."
  else
    echo "Nada deste deploy foi gravado no banco ($fonte): a permissão própria do Mural NÃO está em DEPOIS. O Mural segue como estava. Pode rodar ./ida.sh de novo quando resolver."
    if [ "$IDA_PARADA_PELO_DONO" != "1" ]; then
      echo "  • Se foi só trava (55P03/40P01), conexão ou outra falha passageira (a mensagem acima diz): é isso mesmo, rode ./ida.sh de novo."
      echo "  • Se foi erro de SQL ou estado inesperado: a migration roda numa transação só, então NADA foi gravado. NÃO corrija no escuro e NÃO rode ./volta.sh; avise o coordenador (correção só testada na cópia local e com nova liberação do dono)."
    fi
  fi
}
trap 'ida_aviso_parada "$?"; kit_limpa_pgpass' EXIT

desc_mig() {
  case "$1" in
    992000) echo "Permissão PRÓPRIA do Mural: as 14 funções do Mural passam a conferir o Ver e as opções do Mural (Mover card, Aprovar troca, Vagas, Adesivos, Fotos, Aparência) e as 6 regras de LEITURA das tabelas do Mural passam a exigir o Ver do Mural. Nenhum dado muda; ninguém ganha nem perde linha de permissão. O Mural nasce FECHADO para todos menos quem administra a loja e o super admin." ;;
    *) die "desc_mig: chave desconhecida $1" ;;
  esac
}
# A trava é a medida do cabeçalho da migration (bloco TRAVAS, já com o LOCK TABLE das tabelas do Mural antes das policies); este texto foi conferido com o cabeçalho FINAL da 992000 (29 tabelas = 23 + 6; 1 s no bloco, 1,5 s no arquivo, teto de 30 s).
trava_mig() {
  case "$1" in
    992000) echo "HORÁRIO CALMO — as 14 funções só mexem no catálogo; as 6 regras de leitura (ALTER POLICY) seguram uma trava FORTE em cerca de 29 tabelas (23 de login/arquivos/atualização ao vivo + as 6 do Mural) até o fim da transação: normalmente MENOS DE 1 SEGUNDO (sem disputa); com disputa, até 1 s por trava pedida (teto de 30 s); login, envio de arquivo e atualização ao vivo congelam nesse instante. ANTES do 1º ALTER a migration pede (LOCK TABLE, lock_timeout de 1 s) as tabelas do Mural que ainda têm policy a trocar, para desistir sem ter prendido o login; o arquivo roda com lock_timeout de 1,5 s; 55P03/40P01 = NADA mudou, o kit repete (até 3×)" ;;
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
  # Daqui em diante a migration JÁ terminou com COMMIT (aplica_sql só volta com sucesso se o psql saiu com 0): qualquer parada abaixo é de CONFERÊNCIA, não da migration.
  IDA_FASE="gravada"
  IDA_GRAVADAS="${IDA_GRAVADAS:+$IDA_GRAVADAS }$k"
  rm -f "$LOG_ULTIMO"
  TEMPOS="$TEMPOS
   $n: ${DURACAO_ULTIMA} s"
  le_estado
  [ "$(resultado "$OUTV" "m$k")" = "DEPOIS" ] || { mostra_falha_passo0 "$OUTV"; die "após aplicar $n o estado ficou '$(resultado "$OUTV" "m$k")'. Log: $LOG"; }
  [ "$(resultado "$OUTV" ordem)" = "OK" ] || { mostra_falha_passo0 "$OUTV"; die "ordem fora do esperado após $n. Log: $LOG"; }
  echo "   estado: m$k = DEPOIS ✔"
}

echo "== estado ANTES da ida (Passo 0 inteiro, estrito) =="
SAIDA="$("$KIT/passo0.sh" 2>&1)" || { mostra_falha_passo0 "$SAIDA"; die "Passo 0 não está limpo. Nada foi aplicado."; }
grep -E '^(OK git|RESUMO|  OK |  INFO |  AVISO|  =>|RESULTADO situacao|VEREDITO)' <<<"$SAIDA" | cut -c1-420 || true
SIT="$(resultado "$SAIDA" situacao)"
mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/ida-$(date +%Y%m%d-%H%M%S).log"

case "$SIT" in
  POS-IDA)
    echo; echo "A migration da ida JÁ está em DEPOIS (idempotente)."
    garante_registro_do_backup
    echo "Próximos passos: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>"
    exit 0 ;;
  PRE-IDA) ;;
  *) die "situação '$SIT' inesperada para ida." ;;
esac

# O site no ar TEM de ser o 68º ANTES de gravar (a ordem é banco ANTES do site, e este kit parte do 68º): confere aqui, antes do backup e do SIM.
# Se parar aqui, NADA foi gravado no banco. Em ensaio sem o JSON falso do Cloudflare (KIT_ENSAIO_VERSAO_ATIVA_ARQ) a conferência é pulada, dizendo isso.
echo; echo "== site no ar no Cloudflare (tem de ser o 68º: $VERSAO_68) — conferido ANTES de gravar =="
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
else
  le_versao_ativa "$(dir_wrangler)"
  [ "$VERSAO_ATIVA" = "$VERSAO_68" ] || die "o site ATIVO no Cloudflare ($VERSAO_ATIVA) NÃO é o 68º ($VERSAO_68). NADA foi gravado no banco. Se o site novo já foi publicado, ou se outro deploy entrou antes deste, avise o coordenador: o banco só vai ANTES do site, e este kit parte do 68º."
  echo "OK: o site no ar é o 68º ($VERSAO_ATIVA)."
fi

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
MURAL_ANTES="$(resultado "$OUTV" mural_linhas)"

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
# As linhas do Mural NÃO são conferidas como as de cima: as pessoas apagam adesivo, vaga e foto de referência no uso normal, e a migration não apaga nada.
# Diminuir aqui é só AVISO (nunca para a ida, que já está gravada e conferida).
avisa_contagem "o total de linhas das 6 tabelas do Mural" "$MURAL_ANTES" "$(resultado "$OUTV" mural_linhas)"

IDA_FASE="fim"
echo
echo "=== OK: IDA DA PERMISSÃO PRÓPRIA DO MURAL CONCLUÍDA (a migration está em DEPOIS | situação POS-IDA) ==="
echo "Tempos:$TEMPOS"
echo "Log: $LOG"
echo "⚠️ A PARTIR DE AGORA o Mural está FECHADO para quem não administra a loja. Com o site ANTIGO (68º) ainda no ar, essas pessoas veem o quadro VAZIO e recebem 'sem permissão' ao mexer."
echo "   Não é perigoso para os dados, mas faça o site logo em seguida (minutos), sem pausa."
echo "Próximos passos:"
echo "  1) Portão do site (cópia limpa):         ./portao-site.sh"
echo "  2) Publicar site (wrangler deploy) e:    ./portao-site.sh --no-ar --versao <ID>"
echo "  3) Quem administra a loja dá o acesso, pessoa por pessoa (README, 'Depois do deploy: dar o acesso')."
