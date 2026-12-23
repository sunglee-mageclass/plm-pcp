#!/usr/bin/env bash
# DEPLOY DO MURAL — VOLTA (LIFO fixa, retomável; NUNCA roda _down_drop).
# Ordem fixa:
#   1) VOLTAR O SITE NO CLOUDFLARE PARA O 67º (4364e4c4-fc4f-4900-a057-1832d91cbd7c)  — o site novo chama as funções do Mural
#   2) 991000_down → 990000_down → 980000_down → 970000_down → 960000_down → 950000_down → 940000_down
# O que FICA depois da volta: tabelas do Mural, as linhas e as fotos; as funções viram "neutras" (recusam). Nenhum _down_drop roda.
# O que SE PERDE (o ÚNICO dado apagado): o TAMANHO PRÓPRIO dos adesivos (990000_down apaga as colunas largura/altura; o adesivo volta
# ao tamanho padrão). Antes de desfazer QUALQUER migration (inclusive a 991000, que vem primeiro na LIFO) o kit grava um CSV (id, largura,
# altura), CONFERE o número de linhas com o banco e só segue se o dono digitar APAGAR-TAMANHOS (o "VOLTA" genérico não vale). Qualquer
# dúvida nessa checagem = PARE antes de desfazer qualquer coisa; cancelar NÃO desfaz nada (o banco fica como estava) e a mensagem diz o estado
# REAL lido pelo Passo 0 (POS-IDA = Mural inteiro; qualquer outra situação = diz quais migrations estão em DEPOIS e manda rodar ./ida.sh antes de republicar o site do Mural).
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

# ── Tamanho próprio dos adesivos (990000_down): o ÚNICO _down que apaga dado ───────────────────────────────────────────
# Regra: qualquer dúvida = PARE ANTES do 990000_down ("nada foi apagado"). NUNCA `[ "$(psql …)" = … ]` nem `local v="$(psql …)"`:
# com `set -e` a falha do psql seria engolida e o kit seguiria para apagar as colunas sem CSV (defeito I1 da revisão). Aqui cada
# consulta vai numa atribuição própria com `|| die`, e o resultado é validado (só dígitos). Tudo só leitura (o servidor recusa escrita).
# O caminho do CSV NÃO entra no SQL (M9): os dados saem pelo stdout (COPY … TO STDOUT) e quem grava o arquivo é o shell.
TAM_OPCOES="-c default_transaction_read_only=on"
TAM_N=0; TAM_CSV=""
TAM_GUARDA_OK=0   # marca: só vira 1 DEPOIS de tam_guarda + tam_confirma terminarem (2ª camada: o laço da volta exige a marca para rodar o 990000_down)
SITE_TXT="O SITE já voltou ao 67º (sem o Mural): o Mural fica fora do ar para as pessoas até alguém decidir."   # redefinida no passo do site
tam_psql() { PGOPTIONS="$TAM_OPCOES" psql -X -At -v ON_ERROR_STOP=1 "$@"; }
tam_exporta() {
  PGOPTIONS="$TAM_OPCOES" psql -X -q -v ON_ERROR_STOP=1 -c "COPY (SELECT id, largura, altura FROM public.mural_adesivos WHERE largura IS NOT NULL OR altura IS NOT NULL ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER true)" > "$1"
}
tam_guarda() {
  local ncol n linhas cab
  ncol="$(tam_psql -c "SELECT count(*) FROM pg_attribute WHERE attrelid = to_regclass('public.mural_adesivos') AND attname IN ('largura','altura') AND attnum > 0 AND NOT attisdropped")" \
    || die "não consegui consultar o banco para saber se os tamanhos dos adesivos existem. NADA foi apagado (o 990000_down NÃO rodou). Rode ./volta.sh de novo. Log: $LOG"
  case "$ncol" in
    0) echo "── (as colunas de tamanho não existem neste banco: nada para guardar)"; return 0 ;;
    2) ;;
    *) die "só uma das 2 colunas de tamanho existe (achei '$ncol'): estado estranho. NADA foi apagado (o 990000_down NÃO rodou). Avise o coordenador. Log: $LOG" ;;
  esac
  n="$(tam_psql -c "SELECT count(*) FROM public.mural_adesivos WHERE largura IS NOT NULL OR altura IS NOT NULL")" \
    || die "não consegui contar os adesivos com tamanho próprio. NADA foi apagado (o 990000_down NÃO rodou). Rode ./volta.sh de novo. Log: $LOG"
  case "$n" in ""|*[!0-9]*) die "a contagem dos adesivos com tamanho veio inválida ('$n'). NADA foi apagado (o 990000_down NÃO rodou). Log: $LOG" ;; esac
  if [ "$n" = "0" ]; then echo "── nenhum adesivo tem tamanho próprio: nada para guardar nem confirmar."; return 0; fi
  TAM_N="$n"
  TAM_CSV="$BKP_RAIZ/mural-tamanhos-adesivos-$(date +%Y%m%d-%H%M%S).csv"
  # Um CSV que falhou na conferência NÃO fica na pasta (parece válido e não é): sai antes do PARE.
  tam_exporta "$TAM_CSV" \
    || { rm -f "$TAM_CSV"; die "não consegui gravar o CSV dos tamanhos dos adesivos. NADA foi apagado (o 990000_down NÃO rodou); o arquivo incompleto foi removido. Log: $LOG"; }
  chmod 600 "$TAM_CSV"
  cab="$(head -n 1 "$TAM_CSV")"
  [ "$cab" = "id,largura,altura" ] || { rm -f "$TAM_CSV"; die "o CSV dos tamanhos saiu com cabeçalho inesperado ('$cab'). NADA foi apagado (o 990000_down NÃO rodou); o arquivo foi removido. Log: $LOG"; }
  linhas="$(wc -l < "$TAM_CSV" | tr -d ' ')"
  [ $((linhas - 1)) -eq "$n" ] \
    || { rm -f "$TAM_CSV"; die "o CSV tem $((linhas - 1)) linha(s) de dados e o banco tem $n adesivo(s) com tamanho: NÃO confere (leitura incompleta, ou alguém redimensionou agora). NADA foi apagado (o 990000_down NÃO rodou); o CSV incompleto foi removido. Rode ./volta.sh de novo. Log: $LOG"; }
  echo "── tamanhos dos adesivos guardados e CONFERIDOS (arquivo = banco = $n linha(s)): $TAM_CSV"
}
# Frase do cancelamento sobre o BANCO, montada pelo estado REAL do Passo 0 desta rodada ($SIT e $EST), nunca por texto fixo: "Mural inteiro / todas em DEPOIS /
# não precisa de ida" só vale em POS-IDA. Em MEIO ou INESPERADO diz quais migrations estão em DEPOIS e quais não, e o caminho de desistir passa por ./ida.sh.
cancela_banco_msg() {
  local k est doe="" fora=""
  for k in $ORDEM_DEPLOY; do
    est="$(resultado "$EST" "m$k")"
    if [ "$est" = "DEPOIS" ]; then doe="$doe $k"; else fora="$fora $k=${est:-?}"; fi
  done
  doe="${doe# }"; fora="${fora# }"
  if [ "$SIT" = "POS-IDA" ]; then
    echo "  • O BANCO segue com o Mural inteiro (situação POS-IDA: as $N_MIGS migrations em DEPOIS)."
  else
    echo "  • O BANCO NÃO está com o Mural inteiro (situação $SIT). Em DEPOIS: ${doe:-nenhuma}. Fora de DEPOIS: ${fora:-nenhuma}."
  fi
}
cancela_desistir_msg() {
  if [ "$SIT" = "POS-IDA" ]; then
    echo "  • Para DESISTIR da volta: publique de novo a versão do site que tinha o Mural: rode  npx wrangler rollback <ID> --name sistrama  com o Version ID da linha 'versao_no_ar' de"
  else
    echo "  • Para DESISTIR da volta: o banco ainda NÃO está inteiro. PRIMEIRO rode ./ida.sh (até a situação POS-IDA, as $N_MIGS migrations em DEPOIS) e SÓ DEPOIS publique de novo a versão do site"
    echo "    que tinha o Mural: rode  npx wrangler rollback <ID> --name sistrama  com o Version ID da linha 'versao_no_ar' de"
  fi
}
tam_confirma() {
  local ok="" novo
  echo
  echo "══ ATENÇÃO — ESTE PASSO APAGA DADO ═════════════════════════════════════════════════════════════════════"
  echo "   $TAM_N adesivo(s) têm TAMANHO PRÓPRIO (largura e altura). O 990000_down APAGA essas colunas: o adesivo volta ao tamanho"
  echo "   padrão (176×104). Texto, cor, posição e autor do adesivo NÃO mudam."
  echo "   Os tamanhos ficam guardados (id, largura, altura; $TAM_N linha(s), já conferido contra o banco) em:"
  echo "     $TAM_CSV"
  echo "   Para devolvê-los depois de uma nova ida: README, 'Reaplicar os tamanhos depois de uma nova ida'."
  echo "════════════════════════════════════════════════════════════════════════════════════════════════════════"
  if [ "$AUTO_SIM" = "1" ]; then
    echo "   [ENSAIO --sim] confirmando automaticamente: APAGAR-TAMANHOS"
  else
    read -r -p "Digite APAGAR-TAMANHOS para apagar esses tamanhos (qualquer outra coisa cancela; NADA foi apagado até agora): " ok || ok=""
    [ "$ok" = "APAGAR-TAMANHOS" ] || {
      echo "cancelado: NADA foi apagado e NENHUMA migration foi desfeita nesta rodada. O CSV conferido ficou em $TAM_CSV."
      echo "  • $SITE_TXT"
      cancela_banco_msg
      echo "  • Para TERMINAR a volta: rode ./volta.sh de novo (o passo do site só confere que o 67º continua no ar e segue; os tamanhos são guardados de novo)."
      cancela_desistir_msg
      echo "    $BKP_RAIZ/$SITE_NO_AR_ARQ_NOME (gravada pelo portão --no-ar DEPOIS do deploy do Mural; confira a linha 'data'). Se esse arquivo não existir ou for de um deploy mais antigo,"
      echo "    pegue o ID do deploy do Mural em  npx wrangler deployments list  (o anterior ao rollback para o 67º)."
      if [ "$SIT" = "POS-IDA" ]; then
        echo "    O banco já está no estado certo para essa versão, não precisa de ida."
      else
        echo "    Com o banco inteiro (POS-IDA) ele fica no estado certo para essa versão; se o ./ida.sh PARAR por estado inesperado, não improvise: avise o coordenador."
      fi
      exit 1
    }
  fi
  # A pessoa demorou para digitar: confere de novo, byte a byte, que ninguém mudou um tamanho nesse meio-tempo.
  novo="${TAM_CSV%.csv}.reconferencia.csv"
  tam_exporta "$novo" || { rm -f "$novo"; die "não consegui reler os tamanhos antes de apagar. NADA foi apagado (o 990000_down NÃO rodou). Log: $LOG"; }
  if ! cmp -s "$TAM_CSV" "$novo"; then
    rm -f "$novo"
    die "os tamanhos dos adesivos MUDARAM depois do CSV (alguém redimensionou durante a confirmação). NADA foi apagado (o 990000_down NÃO rodou). Rode ./volta.sh de novo para guardar a versão nova. Log: $LOG"
  fi
  rm -f "$novo"
  echo "── reconferido: nada mudou desde o CSV; seguindo para o 990000_down."
}

db_init
kit_trava_escrita "volta.sh"
pins_ok

EST="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST"; die "não consegui ler o estado do banco."; }
SIT="$(resultado "$EST" situacao)"
estados=""; for k in $ORDEM_DEPLOY; do estados="$estados $k=$(resultado "$EST" "m$k")"; done
echo "Estado atual: situacao=$SIT | alvo=$(db_alvo_seguro "$DB")"
echo "  migrations:${estados}"
echo "A volta fará: SITE voltar ao 67º ($VERSAO_67) -> LIFO ($CHAVES_LIFO)."
echo "Nota: *_down_drop.sql NÃO são executados: as tabelas, as linhas e as fotos do Mural FICAM; só as funções viram neutras."
echo "      ÚNICA exceção (dado que se PERDE): o tamanho próprio dos adesivos (colunas largura/altura, 990000_down)."
# MESMA condição do laço da volta (mais abaixo): o 990000_down roda em QUALQUER estado que não seja ANTES/NEUTRO (DEPOIS, INESPERADO…).
case "$(resultado "$EST" m990000)" in
  ANTES|NEUTRO) ;;
  *)
    NT="$(resultado "$EST" mural_adesivos_com_tamanho)"
    if [ "$NT" = "0" ]; then
      echo "Tamanho dos adesivos: hoje nenhum adesivo tem tamanho próprio; a volta do 990000 só tira as colunas (sem perder dado). O kit confere de novo na hora."
    else
      echo "AVISO: a volta do 990000 APAGA o tamanho próprio dos adesivos (${NT:-?} adesivo(s) com tamanho hoje; o adesivo volta ao padrão 176×104). O kit grava um CSV (id, largura, altura), confere o número de linhas com o banco e vai pedir uma confirmação PRÓPRIA: APAGAR-TAMANHOS. O resto do adesivo não muda."
    fi ;;
esac
case "$SIT" in
  VOLTOU|PRE-IDA) echo "Nada a voltar neste banco (situação $SIT)." ;;
esac

if [ "$AUTO_SIM" = "0" ]; then
  ok=""; read -r -p "Digite VOLTA para iniciar: " ok || ok=""
  [ "$ok" = "VOLTA" ] || { echo "cancelado."; exit 1; }
fi

mkdir -p "$BKP_RAIZ" && chmod 700 "$BKP_RAIZ"
LOG="$BKP_RAIZ/volta-$(date +%Y%m%d-%H%M%S).log"

# 1) Site voltar ao 67º
if [ "$MODO_ENSAIO" = "1" ] && [ -z "${KIT_ENSAIO_VERSAO_ATIVA_ARQ:-}" ]; then
  echo "(ENSAIO local sem simulação Cloudflare: pulando conferência do site)"
  SITE_TXT="(ENSAIO: o passo do site é pulado; em produção o SITE já teria voltado ao 67º, sem o Mural, e o Mural ficaria fora do ar até alguém decidir.)"
elif [ "$SITE_PAINEL" = "1" ]; then
  echo; echo "Volte o site no painel Cloudflare para o 67º ($VERSAO_67)."
  if [ "$AUTO_SIM" = "0" ]; then
    s=""; read -r -p "Digite SITE-VOLTOU após confirmar o 67º no ar: " s || s=""
    [ "$s" = "SITE-VOLTOU" ] || die "parado no passo do site."
  fi
else
  echo; echo "== conferindo site no Cloudflare (precisa estar no 67º: $VERSAO_67) =="
  while :; do
    le_versao_ativa "$(dir_wrangler)"
    if [ "$VERSAO_ATIVA" = "$VERSAO_67" ]; then
      echo "OK: site no ar voltou ao 67º ($VERSAO_67)."
      break
    fi
    echo "Site ativo ainda é $VERSAO_ATIVA (esperado 67º $VERSAO_67)."
    echo "Rode em outro terminal:"
    echo "  cd \"$ROOT\" && npx wrangler rollback $VERSAO_67 --name sistrama"
    [ "$AUTO_SIM" = "0" ] || die "em ensaio com KIT_ENSAIO_VERSAO_ATIVA_ARQ, versão ativa não é $VERSAO_67"
    r=""; read -r -p "Pressione Enter para conferir de novo (ou digite PARAR): " r || r=""
    [ "$r" != "PARAR" ] || die "parado pelo operador no passo do site."
  done
fi

# 1b) Tamanho próprio dos adesivos: guarda (e CONFERE) o CSV e pede APAGAR-TAMANHOS ANTES de desfazer QUALQUER migration. Com a 991000 na frente da
# LIFO, se o portão ficasse só antes do 990000_down um cancelamento já teria desfeito a 991000 ("nenhuma migration foi desfeita" seria falso);
# aqui ele deixa o banco como estava (inteiro, se a situação lida era POS-IDA; senão a mensagem do cancelamento diz o estado real). A volta do 991000 é só catálogo e rápida: a janela até o 990000_down continua de segundos.
# (Arquivo só do dono: umask 077.) A guarda usa a MESMA condição do laço abaixo: o 990000_down roda em QUALQUER estado que não seja ANTES/NEUTRO
# (inclusive um estado parcial ou INESPERADO, que o Passo 0 em modo volta deixa passar), e as colunas largura/altura podem ter tamanhos nesse estado.
# `tam_guarda` já trata colunas ausentes (0 = nada a guardar) e só uma coluna (PARE). Só depois de guardar E confirmar a marca TAM_GUARDA_OK vira 1.
case "$(resultado "$EST" m990000)" in
  ANTES|NEUTRO) ;;
  *)
    tam_guarda
    if [ "$TAM_N" -gt 0 ]; then tam_confirma; fi
    TAM_GUARDA_OK=1 ;;
esac

# 2) LIFO das 7 migrations (cada _down: sem trava de tabela, exceto 990000_down em mural_adesivos e 970000_down em mural_pedidos_troca)
for k in $CHAVES_LIFO; do
  n="$(nome_mig "$k")"
  est="$(resultado "$EST" "m$k")"
  # Migration que a ida NÃO aplicou (ANTES) ou que já está neutra (NEUTRO, só 940–970): não roda o _down dela.
  # (Sem isto, o _down criaria funções neutras num banco que nunca as teve e o Passo 0 leria INESPERADO.)
  case "$est" in
    ANTES)  echo "── ${n}_down: pulado (esta migration não está aplicada; estado ANTES)."; continue ;;
    NEUTRO) echo "── ${n}_down: pulado (já está neutra; estado NEUTRO)."; continue ;;
  esac
  if [ "$k" = "980000" ]; then
    PSL="$(resultado "$EST" mural_pedidos_pendentes_sem_lancamento)"
    case "$PSL" in ""|*[!0-9]*) PSL="?" ;; esac
    if [ "$PSL" != "0" ]; then
      echo "── AVISO: $PSL pedido(s) de troca PENDENTE(S) sem lançamento de destino. Com o texto da 960000 a aprovação deles manteria a data antiga do card (aviso 'sem_data_no_destino'); como o Mural volta neutro, ninguém os decide até a nova ida. Os pedidos ficam na tabela (nada é apagado)."
    fi
  fi
  # 2ª camada (defesa em profundidade): o 990000_down é o ÚNICO que apaga dado; sem a marca da guarda dos tamanhos ele NÃO roda.
  if [ "$k" = "990000" ] && [ "$TAM_GUARDA_OK" != "1" ]; then
    die "guarda dos tamanhos não rodou (marca ausente) e o 990000_down apagaria as colunas largura/altura; nada foi apagado (o 990000_down NÃO rodou). Rode ./volta.sh de novo e avise o coordenador se repetir. Log: $LOG"
  fi
  confere_file_pin "supabase/rollback/${n}_down.sql"
  aplica_sql "$ROLL/${n}_down.sql" "${n}_down" "$LOG"; rm -f "$LOG_ULTIMO"
  echo "── ${n}_down aplicado."
done

EST2="$("$KIT/passo0.sh" --volta 2>&1)" || { mostra_falha_passo0 "$EST2"; die "erro lendo estado final da volta. Log: $LOG"; }
SIT2="$(resultado "$EST2" situacao)"
case "$SIT2" in
  VOLTOU|PRE-IDA) ;;
  *) mostra_falha_passo0 "$EST2"; die "após a volta o estado ficou '$SIT2' (esperado VOLTOU ou PRE-IDA). Log: $LOG" ;;
esac
estados2=""; for k in $ORDEM_DEPLOY; do estados2="$estados2 $k=$(resultado "$EST2" "m$k")"; done
echo
echo "=== VOLTA DO DEPLOY DO MURAL CONCLUÍDA ==="
echo "Estado final: situacao=$SIT2 |${estados2} | log: $LOG"
echo "Nota: tabelas, linhas e fotos do Mural ficaram; as funções estão neutras (nenhum _down_drop rodou). Nova ida reaplica por cima (./ida.sh)."
if [ -n "$TAM_CSV" ]; then
  echo "Os tamanhos próprios de $TAM_N adesivo(s) foram APAGADOS do banco (voltaram ao padrão 176×104) e estão guardados em $TAM_CSV"
  echo "(para devolvê-los depois de uma nova ida: README, 'Reaplicar os tamanhos depois de uma nova ida')."
else
  # N4: volta RETOMADA (o 990000_down rodou numa execução anterior): o CSV daquela execução continua na pasta; lembra onde está.
  CSVS_ANTIGOS=""
  for f in "$BKP_RAIZ"/mural-tamanhos-adesivos-*.csv; do
    [ -e "$f" ] || continue
    case "$f" in *.reconferencia.csv) continue ;; esac
    CSVS_ANTIGOS="$CSVS_ANTIGOS
    $f"
  done
  if [ -n "$CSVS_ANTIGOS" ]; then
    echo "Tamanhos dos adesivos: esta execução não apagou tamanho nenhum, mas se uma volta ANTERIOR (retomada agora) apagou o tamanho próprio de algum adesivo, o CSV com id, largura e altura está em (se houver mais de um, o MAIS RECENTE é o último da lista):$CSVS_ANTIGOS"
    echo "(para devolvê-los depois de uma nova ida: README, 'Reaplicar os tamanhos depois de uma nova ida')."
  else
    echo "Tamanhos dos adesivos: nenhum CSV em $BKP_RAIZ (o kit só grava CSV quando algum adesivo tem tamanho próprio)."
  fi
fi
