#!/usr/bin/env bash
# DEPLOY F (71º) — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]
#   (sem modo)  confere git + banco (tudo abaixo); em PRE-IDA/VOLTOU roda também a contagem INFORMATIVA da trava (exp_trava_passo0.sql, nunca para o kit);
#               em POS-IDA roda a segurança pós-ida. É o que a IDA exige.
#   --so-banco  só o passo0.sql e as travas dele (a ida usa depois de CADA migration)
#   --volta     só LÊ o estado (não trava em nada; a volta decide pelo plano: as migrations vivas, em LIFO)
# O passo0.sql diz em que POSIÇÃO da cadeia o banco está (RESULTADO cadeia_casa); este script escolhe 1 posição (escolhe_pos, lib-kit.sh) e grava:
#   RESULTADO situacao  PRE-IDA | MEIO-IDA | POS-IDA | VOLTANDO | VOLTOU | INESPERADO      (0 = 70º; 1..3 = ida no meio; 4 = banco pronto; 5..7 = volta no meio; 8 = voltou)
#   RESULTADO posicao   0..8 (vazio se INESPERADO)
#   RESULTADO direcao   ida | volta | desconhecida   (só importa nas posições 5..7, que a volta e a RE-ida por cima do NEUTRO alcançam; vem do arquivo de andamento)
#   RESULTADO m<chave>  ANTES | DEPOIS | VOLTADA (por chave da cadeia)
# Cada trava (PARE) é só ANOTADA e o veredito sai no fim: o Passo 0 mostra TODOS os motivos de uma vez (fail-closed: qualquer motivo = exit 1).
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
  *)           [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "$KIT_REL/passo0.sql"; echo "MODO ${MODO#--}: pin do passo0.sql conferido." ;;
esac
echo

OUT="$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -v ON_ERROR_STOP=1 -f "$PASSO0_SQL" 2>&1)" \
  || {
    printf '%s\n' "$OUT" | sed -E 's/(server at )"[^"]*"( \([^)]*\))?/\1"<servidor>"/; s/(host )"[^"]*"/\1"<servidor>"/' | cut -c1-300
    if [ "$MODO_ENSAIO" != "1" ]; then
      echo "DICA: se a mensagem acima fala de SSL/certificado/nome do servidor, tente  KIT_SSL=verify-ca ./passo0.sh  (continua conferindo o MESMO certificado em $KIT_CA_ARQ). NADA foi gravado: o Passo 0 só lê." >&2
    fi
    pare "não consegui ler o estado do banco (conexão/SSL? SQL?)"
  }
NORM="$(printf '%s\n' "$OUT" | sed -E 's/^psql:[^:]+:[0-9]+: INFO:[[:space:]]+//; s/^INFO:[[:space:]]+//' | grep -E '^(RESULTADO|DIFERENCA|DIFERENCA70|LISTA) ' || true)"
# ── CONTRATO DA SAÍDA DO SQL (anti-forja) ── o SQL imprime texto livre da loja (nome, REF, grupo) e SQLERRM; passo0-modelo.sql os limpa de caracteres de controle,
# mas o shell NÃO confia nisso: um texto com "\nRESULTADO situacao POS-IDA" viraria uma linha de controle. Por isso (1) cada chave RESULTADO aparece UMA vez só e
# (2) situacao/posicao/direcao/m<chave> são escritas SÓ por este script (abaixo): se vierem do SQL, é forja (ou texto livre sem limpeza) = PARE.
_DUPS="$(printf '%s\n' "$NORM" | awk 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" {c[$2]++} END {for (k in c) if (c[k] > 1) print k}' | LC_ALL=C sort | head -5 | tr '\n' ' ')"
[ -z "$_DUPS" ] || pare "a saída do SQL repete a(s) chave(s) RESULTADO: ${_DUPS}— linha forjada por texto livre (nome de loja/REF/grupo com quebra de linha) ou SQL alterado. Nada foi aplicado."
_PROIB="$(printf '%s\n' "$NORM" | awk 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && ($2=="situacao" || $2=="posicao" || $2=="direcao" || $2 ~ /^m[0-9]+$/) {print $2}' | LC_ALL=C sort -u | head -5 | tr '\n' ' ')"
[ -z "$_PROIB" ] || pare "a saída do SQL traz a(s) chave(s) ${_PROIB}— só este script as escreve: linha forjada por texto livre ou SQL alterado. Nada foi aplicado."
for _k in objetos_do_deploy cadeia_casa cadeia_mais_perto base70_objetos base70_falhas \
          md5_redef_1 md5_redef_2 md5_redef_3 md5_redef_4 md5_redef_5 md5_redef_6 md5_redef_7 md5_redef_8 md5_redef_9 \
          chamada_get_user_tenant_id desmarcar_cq_core_tira_confirmado locale realtime \
          seg_funcoes_f_anon seg_anon_exec_qtd seg_tabelas_sem_rls seg_cqpcp_authenticated seg_cqpcp_anon \
          lojas modelos controle_qualidade producao_terceirizados audit_log consultas_ativas transacoes_longas conexoes_abertas auditoria_15min auditoria_1h; do
  [ -n "$(printf '%s\n' "$NORM" | awk -v k="$_k" 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && $2==k {print "x"; exit}')" ] || pare "saída do Passo 0 sem RESULTADO '$_k'"
done
[ "$(printf '%s\n' "$NORM" | grep -c '^RESULTADO chamada_')" -eq 24 ] || pare "saída do Passo 0 sem EXATAMENTE 24 linhas 'chamada_' (esperadas 23 funções + get_user_tenant_id)"

# resto da linha RESULTADO depois do nome (linhas com vários valores)
resto() { awk -v k="$2" 'index($0, "RESULTADO ") == 1 && $1=="RESULTADO" && $2==k { $1=""; $2=""; sub(/^ +/, ""); print; exit }' <<<"$1"; }

# ── posição, situação, sentido e estado de cada chave ──
POS="$(escolhe_pos "$(resultado "$NORM" cadeia_casa)")"
SIT="$(situacao_da_pos "$POS")"
DIR=""
case "$SIT" in
  VOLTANDO) DIR="$(direcao_em_andamento)"; [ -n "$DIR" ] || DIR="desconhecida" ;;
  *) DIR="" ;;
esac
EXTRA="RESULTADO situacao $SIT
RESULTADO posicao ${POS:-nenhuma}
RESULTADO direcao ${DIR:--}"
i=0; VIVAS=""; [ -z "$POS" ] || VIVAS="$(vivas_da_pos "$POS")"
for k in $CADEIA; do
  i=$((i + 1))
  if [ -z "$POS" ]; then e="?"
  elif [ "$POS" -le "$POS_BANCO" ]; then if [ "$i" -le "$VIVAS" ]; then e="DEPOIS"; else e="ANTES"; fi
  else if [ "$i" -le "$VIVAS" ]; then e="DEPOIS"; else e="VOLTADA"; fi
  fi
  EXTRA="$EXTRA
RESULTADO m$k $e"
done
NORM="$NORM
$EXTRA"
printf '%s\n' "$NORM"
echo

n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }

if [ "$MODO" = "--volta" ]; then
  [ "$SIT" != "INESPERADO" ] || echo "AVISO (modo volta): o banco não casa com nenhuma posição da cadeia (mais perto: $(n cadeia_mais_perto) = posição:objetos diferentes). A volta.sh decide."
  VEREDITO_DADO=1
  echo "VEREDITO ok (modo volta). situacao=$SIT posicao=${POS:-nenhuma} direcao=${DIR:--}"
  exit 0
fi

# ── TRAVAS (cada uma é só ANOTADA; o veredito sai no fim) ──
MOTIVOS=""; N_MOTIVOS=0; AVISOS=""
anota_pare() { MOTIVOS="${MOTIVOS}  PARE: $1
"; N_MOTIVOS=$((N_MOTIVOS + 1)); echo "PARE (anotado; as outras conferências continuam): $1"; }
anota_aviso() { AVISOS="${AVISOS}  AVISO: $1
"; echo "AVISO: $1"; }

# (1) posição na cadeia
if [ "$SIT" = "INESPERADO" ]; then
  echo "O banco não casa com NENHUM ponto da ida nem da volta do Deploy F. Mais perto: posição $(n cadeia_mais_perto) (posição:objetos diferentes). Diferenças:"
  grep '^DIFERENCA ' <<<"$NORM" | cut -c1-300 | head -30 || true
  anota_pare "estado INESPERADO (objeto do Deploy F com texto/contagem que nenhum passo da ida/volta produz). Mais perto: $(n cadeia_mais_perto)."
fi
# (2) o 70º inteiro
if [ "$(n base70_falhas)" != "0" ]; then
  echo "Objetos do 70º FORA do valor esperado ($(n base70_falhas) de $(n base70_objetos)):"
  grep '^DIFERENCA70 ' <<<"$NORM" | cut -c1-300 | head -30 || true
  anota_pare "o 70º NÃO está inteiro neste banco ($(n base70_falhas) de $(n base70_objetos) objetos do 70º com valor diferente; lista DIFERENCA70 acima). O Deploy F parte do 70º (Version ID $VERSAO_70). Nada foi aplicado."
fi
# (3) as 9 funções que o F redefine
j=0
while [ "$j" -lt 9 ]; do
  j=$((j + 1)); l="$(resto "$NORM" "md5_redef_$j")"; est="${l%% *}"
  case "$est" in
    ANTES|DEPOIS) ;;
    AUSENTE) anota_pare "a função que o F redefine (${l#* }) NÃO existe neste banco." ;;
    *) anota_pare "a função que o F redefine tem md5 DESCONHECIDO (nem o de antes nem o de depois do F): $l. Leia o texto vivo antes de seguir." ;;
  esac
done
if [ "$(resultado "$NORM" md5_redef_1 | head -1)" = "OUTRO" ]; then
  echo "NOTA: a 1ª (_explosao_check_rev) só foi medida na cópia local (md5 de ANTES 8ebef8fd…); em produção ela NUNCA foi fixada em outro kit: diferente = PARE e leia."
fi
# (4) funções que o F chama (ou cujas escritas disparam os gatilhos) e não redefine
while IFS= read -r l; do
  [ -n "$l" ] || continue
  set -- $l   # RESULTADO chamada_<nome> <OK|OUTRO|AUSENTE> <nivel> <md5>
  nome="${2#chamada_}"; est="$3"; nivel="$4"; md5v="${5:-}"
  case "$nivel:$est" in
    *:OK) ;;
    PARE:*)  anota_pare "função que o F chama (${nome}) está $est (md5 vivo ${md5v:--}): o texto aceito pelo kit é outro. Leia o texto vivo e leve ao coordenador." ;;
    LER:AUSENTE) anota_pare "função que o F usa como única saída da trava (${nome}) NÃO existe neste banco." ;;
    LER:OUTRO)
      if [ "${KIT_LI_DESMARCAR_CQ_CORE_MD5:-}" = "$md5v" ] && [ -n "$md5v" ]; then
        anota_aviso "${nome} com md5 $md5v diferente do medido na cópia local, ACEITO porque KIT_LI_DESMARCAR_CQ_CORE_MD5 traz o md5 lido (tira o status 'confirmado' do CQ: $(n desmarcar_cq_core_tira_confirmado))."
      else
        anota_pare "${nome} (a ÚNICA saída da trava: desconfirma o CQ) tem md5 $md5v, diferente do medido na cópia local. LEIA o texto antes de seguir:  psql -c \"SELECT pg_get_functiondef('public._desmarcar_cq_core(uuid)'::regprocedure)\"  (a função tem de continuar tirando controle_qualidade.status de 'confirmado'; 'tira_confirmado' lido agora: $(n desmarcar_cq_core_tira_confirmado)). Se o texto servir, rode de novo com  KIT_LI_DESMARCAR_CQ_CORE_MD5=$md5v  (isto é a sua leitura registrada; nunca um 'sim' automático)."
      fi ;;
    AVISO:*) anota_aviso "função ${nome} está $est (md5 vivo ${md5v:--}): a produção pode ter comentário diferente; o que importa é a ordem dos comandos dentro dela (ver o README)." ;;
    *) anota_pare "linha de chamada fora do formato: $l" ;;
  esac
done < <(printf '%s\n' "$NORM" | grep '^RESULTADO chamada_' | grep -v '^RESULTADO chamada_get_user_tenant_id ')
l="$(resto "$NORM" chamada_get_user_tenant_id)"
[ "${l%% *}" = "OK" ] || anota_pare "get_user_tenant_id() $l: a função que dá a loja do usuário não existe."
# (5) locale (6 valores = PARE; só lower_uni_md5 = INFO) e papéis da publicação do Realtime
LOCALE_ESPERADO="provider=i collate=en_US.UTF-8 ctype=en_US.UTF-8 datlocale=en-US lower_pt_md5=556185b559c72ade78d83e38b64deb7e trad_md5=1b6e42d8ba339fb7cba787388a8badfc"
LOCALE_UNI_ESPERADO="ff3ca2fc9af7ee37381c980b37fc405d"
l="$(resto "$NORM" locale)"
l6="$(printf '%s' "$l" | sed -E 's/ lower_uni_md5=[0-9a-f]+//')"
uni="$(printf '%s' "$l" | sed -n 's/.*lower_uni_md5=\([0-9a-f]*\).*/\1/p')"
if [ "$l6" != "$LOCALE_ESPERADO" ]; then
  anota_pare "o locale do banco difere do da cópia local em algum dos 6 valores que importam (provider, collate, ctype, datlocale, lower_pt_md5, trad_md5). Vivo: $l6 | esperado: $LOCALE_ESPERADO. A normalização do rótulo e _grupo_eh_acessorio usam lower(): LEIA antes de seguir (decisão T8)."
elif [ "$uni" != "$LOCALE_UNI_ESPERADO" ]; then
  echo "INFO  locale: só o lower_uni_md5 (letras fora do português) difere da cópia ($uni); não bloqueia."
else
  echo "OK    locale: igual ao da cópia local (7 valores)."
fi
l="$(resto "$NORM" realtime)"
case "$l" in
  AUSENTE*) anota_pare "a publicação supabase_realtime NÃO existe (a 999900 só adiciona a tabela se ela existir; sem ela a tela não atualiza ao vivo, e o ALTER PUBLICATION não é testado). Leve ao coordenador." ;;
  *)
    r_dono="$(printf '%s' "$l" | sed -n 's/.*dono=\([^ ]*\).*/\1/p')"; r_papel="$(printf '%s' "$l" | sed -n 's/.*papel_do_kit=\([^ ]*\).*/\1/p')"
    r_super="$(printf '%s' "$l" | sed -n 's/.*superusuario=\([^ ]*\).*/\1/p')"; r_membro="$(printf '%s' "$l" | sed -n 's/.*membro_do_dono=\([^ ]*\).*/\1/p')"
    if [ "$r_super" = "true" ] || [ "$r_membro" = "true" ] || { [ -n "$r_dono" ] && [ "$r_dono" = "$r_papel" ]; }; then
      echo "OK    realtime: o papel do kit ($r_papel) pode alterar a publicação ($l)."
    else
      anota_pare "o papel do kit ($r_papel) NÃO é superusuário, NÃO é o dono da publicação supabase_realtime ($r_dono) nem é membro dele: o ALTER PUBLICATION da 999900 falharia (nada gravaria, mas o kit tem de saber ANTES). $l"
    fi ;;
esac
# (6) divergência "Acessório" — só INFO
l="$(resto "$NORM" acessorio_PA)"; l2="$(resto "$NORM" acessorio_PI)"
if [ -n "$l" ] || [ -n "$l2" ]; then
  echo "INFO  'Acessório' (servidor × grupo próprio do produto): PA ${l:-—} | PI ${l2:-—}  (nunca para o kit; a lista das divergências, se houver, está nas linhas LISTA acima — quem decide é o coordenador, nunca o kit)."
elif [ -n "$(resto "$NORM" acessorio)" ]; then echo "INFO  'Acessório': $(resto "$NORM" acessorio) (consulta não rodada; só informativa)."
fi
# (7) segurança: antes de gravar, nenhuma tabela de public sem RLS
if [ "$SIT" = "PRE-IDA" ] || [ "$SIT" = "MEIO-IDA" ] || [ "$SIT" = "VOLTOU" ]; then
  [ "$(n seg_tabelas_sem_rls)" = "0" ] || anota_pare "há $(n seg_tabelas_sem_rls) tabela(s) de public SEM RLS ANTES da ida (esperado 0): a segurança pós-ida não poderia fechar. Leve ao coordenador."
fi
# Em POS-IDA (modo completo): a segurança pós-ida inteira
if [ -z "$MODO" ] && [ "$SIT" = "POS-IDA" ]; then
  seguranca_pos_ida "$NORM" || anota_pare "a segurança pós-ida FALHOU (motivos acima, em PARE:)."
fi

# ── Contagem INFORMATIVA da trava (nunca para o kit): antes da ida, mostra ao dono quantos modelos a trava passaria a prender ──
if [ -z "$MODO" ] && { [ "$SIT" = "PRE-IDA" ] || [ "$SIT" = "VOLTOU" ]; }; then
  echo "== exp_trava_passo0.sql (INFORMATIVA — o dono VÊ estes números antes da ida; nunca bloqueia o kit) =="
  roda_consulta "$EXPTRAVA_PASSO0_REL" ""
  if [ "$CONS_RC" != "0" ]; then
    printf '%s\n' "$CONS_SAIDA" | tail -n 8 | cut -c1-260 | sed 's/^/    /'
    anota_aviso "exp_trava_passo0.sql falhou com código $CONS_RC (erro de SQL/conexão): a contagem informativa não saiu; a ida pode seguir, mas o dono não viu os números."
  else
    # texto livre (nome de loja/modelo): cada linha sai RECUADA (4 espaços). O que impede a forja é (1) resultado()/resto() só aceitarem "RESULTADO " na COLUNA 0 (index==1; o awk sozinho ignora
    # espaço à esquerda) e (2) este bloco vir DEPOIS do NORM, com os leitores pegando a 1ª ocorrência. O recuo sozinho NÃO protegeria.
    printf '%s\n' "$CONS_SAIDA" | grep -E 'TOTAL|internos|pre_nao|cortado|salvar_sem|loja|\|' | cut -c1-260 | head -40 | sed 's/^/    /' || true
  fi
  echo
fi

if [ "$N_MOTIVOS" -gt 0 ]; then
  echo "PASSO 0 ($SIT): $N_MOTIVOS motivo(s) de PARE:"
  printf '%s' "$MOTIVOS"
  pare "$N_MOTIVOS motivo(s) de PARE (lista acima). Nada foi gravado; leve ao coordenador."
fi

# ── RESUMO HUMANO ──
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
echo "RESUMO DO PASSO 0:"
echo "  OK    70º no ar neste banco: $(n base70_objetos) objetos do 70º conferidos (nenhum fora do valor)."
echo "  OK    situação: $SIT (posição ${POS} de 0..$POS_VOLTOU na cadeia$( [ -z "$DIR" ] || echo "; sentido: $DIR" ); $(n objetos_do_deploy) objetos do Deploy F conferidos)."
echo "  OK    as 9 funções que o F redefine: todas com md5 de ANTES ou de DEPOIS (nenhuma desconhecida); as funções que o F chama: conferidas."
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n controle_qualidade) CQ(s), $(n producao_terceirizados) Serviço(s) terceirizado(s), $(n audit_log) na Auditoria."
[ -z "$AVISOS" ] || { echo "  AVISOS (não bloqueiam):"; printf '%s' "$AVISOS"; }
CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
TRAVAS_TXT="a ida pega, só na 999900, ACCESS EXCLUSIVE (trava que para até leitura) em tenant_config, na tabela nova producao_cq_pcp e em 23 tabelas de login/arquivos/ao vivo (auth, storage, realtime: o hook de policy segura até o COMMIT); a 999920 e a 999930 pegam só SHARE ROW EXCLUSIVE (bloqueia gravação, não leitura) em controle_qualidade, cad, producao_terceirizados, modelos e modelo_etiquetas; a 999910 não pega trava de tabela. No ensaio cada migration levou 0,2 a 0,7 s sem disputa (travas.txt). Com disputa a migration desiste sozinha (55P03, nada muda) e o kit repete até 3 vezes. JANELA CURTA: faça a ida e o site de seguida (quem estiver com a tela de Expedição, Serviços ou Desenvolvimento aberta precisa recarregar a página depois do site)."
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). $TRAVAS_TXT"
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min. (Lembrete: $TRAVAS_TXT)"
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT posicao=$POS | lojas=$(n lojas) modelos=$(n modelos) controle_qualidade=$(n controle_qualidade) producao_terceirizados=$(n producao_terceirizados) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA)   echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh)." ;;
  MEIO-IDA)  echo "  => IDA NO MEIO ($POS de $POS_BANCO migrations): rode ./ida.sh de novo (continua de onde parou) — ou ./volta.sh, se o coordenador mandar." ;;
  POS-IDA)   echo "  => BANCO PRONTO: ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID> → conferências do README (recarregar as abas)." ;;
  VOLTANDO)
    case "$DIR" in
      ida)   echo "  => RE-IDA NO MEIO (por cima do NEUTRO): rode ./ida.sh de novo (continua de onde parou) — ou ./volta.sh, se o coordenador mandar." ;;
      volta) echo "  => VOLTA NO MEIO: rode ./volta.sh de novo (continua de onde parou)." ;;
      *)     echo "  => NO MEIO, SENTIDO DESCONHECIDO (nenhum arquivo de andamento deste banco): ./volta.sh é seguro (desfaz só as migrations vivas); a ida de novo por cima é DECISÃO DO COORDENADOR." ;;
    esac ;;
  VOLTOU)    echo "  => VOLTA FEITA (só com _down: NEUTRO; gatilhos em passa-direto, funções do F sem efeito). Ida de novo por cima é DECISÃO DO COORDENADOR (README, 'Depois de uma volta')." ;;
esac
