#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — PASSO 0 (SÓ LEITURA, ESTRITO: PARA com exit 1 em qualquer trava ou estado inesperado).
# Uso: ./passo0.sh [--so-banco|--volta] [--local-copia <nome_do_banco_de_ensaio>]
#   (sem modo)  confere git + banco (é o que a IDA e o PORTÃO exigem)
#   --so-banco  só o banco (a ida usa depois da migration)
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
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; confere_file_pin "savepoints/deploy-mural-perm/kit/passo0.sql"; echo "MODO SO-BANCO: pin do passo0.sql conferido." ;;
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
for _k in situacao ordem base68 dep donos mural_tabelas mural_realtime mural_extras lojas modelos colecoes subcolecoes audit_log mural_linhas; do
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
if [ "$(resultado "$NORM" base68)" != "OK" ]; then
  pare "o 68º Deploy (Mural) NÃO está inteiro neste banco (falhas: $(resultado "$NORM" base68_falhas)): a permissão própria EXIGE o deploy anterior completo. Nada foi aplicado."
fi
if [ "$(resultado "$NORM" dep)" != "OK" ]; then
  pare "faltam dependências da permissão do Mural no banco (faltam: $(resultado "$NORM" dep_faltam)). Nada foi aplicado."
fi
if [ "$(resultado "$NORM" donos)" != "OK" ]; then
  pare "dono das tabelas do Mural, de uma função DEFINER que as lê (ou das funções dos gatilhos do pedido) ou FORCE ROW LEVEL SECURITY fora do esperado ($(resultado "$NORM" donos_falhas); dono das tabelas=$(resultado "$NORM" dono_tabelas), dono(s) dessas funções=$(resultado "$NORM" dono_funcoes)). É a mesma conferência da guarda da ida: a ida RECUSARIA. Com isso a policy nova poderia barrar as próprias funções que leem o Mural. Nada foi aplicado — avise o coordenador."
fi
if [ "$SIT" = "INESPERADO" ] || [ "$(resultado "$NORM" ordem)" != "OK" ]; then
  echo "Linhas fora do esperado:"
  grep -E "INESPERADO|PARE" <<<"$NORM" | cut -c1-420 | head -30 || true
  pare "algum wrapper, policy ou objeto do Mural está fora do esperado, ou em estado MISTO (situação=$SIT, ordem=$(resultado "$NORM" ordem), extras=$(resultado "$NORM" mural_extras)). Nada foi aplicado."
fi

# ── RESUMO HUMANO ──
n() { local v; v="$(resultado "$NORM" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
estado_txt() {
  case "$1" in
    ANTES)  echo "ANTES (a ida aplica)" ;;
    DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;;
    *)      echo "$1" ;;
  esac
}

echo "RESUMO DO PASSO 0:"
echo "  OK    deploy anterior (68º, o Mural): as 22 funções do Mural que esta migration NÃO troca estão no texto do 68º, os objetos das 940000..990000 existem, Auditoria 4d0254b7/af1eb242, chave 690000 LIGADA."
echo "  OK    dependências: user_can_view, _seg_exige_pagina, _exige_modulos e as 6 tabelas do Mural existem."
echo "  OK    donos (a mesma conferência da guarda da ida): as 6 tabelas do Mural têm o mesmo dono ($(n dono_tabelas)), toda função DEFINER que as lê e a dos gatilhos do pedido são desse dono, e nenhuma tabela tem FORCE ROW LEVEL SECURITY."
echo "  OK    situação da permissão própria: $SIT   (wrappers antes=$(n wrappers_antes)/depois=$(n wrappers_depois) de 14; policies antes=$(n policies_antes)/depois=$(n policies_depois) de 6; tabelas mural_*=$(n mural_tabelas), no Realtime=$(n mural_realtime))."
for k in $CHAVES_IDA; do echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"; done
echo "  OK    dados hoje: $(n lojas) loja(s), $(n modelos) modelo(s), $(n colecoes) coleção(ões), $(n subcolecoes) subcoleção(ões), $(n audit_log) registro(s) na audit_log, $(n mural_linhas) linha(s) nas 6 tabelas do Mural."
echo "  INFO  QUEM PERDE O QUÊ NA IDA (para o dono saber; nada disto impede o deploy):"
echo "  INFO    $(n pessoas_ativas_sem_admin) pessoa(s) ativa(s) que não administram a loja; $(n veem_planejamento) veem o Planejamento e $(n editam_planejamento) o editam. Hoje elas usam o Mural por causa disso;"
echo "  INFO    depois da ida do banco o Mural fecha para TODAS elas (e só quem administra a loja e o super admin continuam vendo) até cada pessoa receber o acesso na tela de permissões."
echo "  INFO    chave ANTIGA 'Aprovar troca de lançamento' (de Planejamento): $(n chave_antiga_pessoas) pessoa(s) a têm de verdade hoje (linhas diretas de $(n chave_antiga_usuarios) pessoa(s) e de $(n chave_antiga_papeis) papel(éis)). Deixa de valer; a opção nova de mesmo nome começa desligada para todos."
if ge1 "$(n mural_novo_usuarios)" || ge1 "$(n mural_novo_papeis)"; then
  echo "  INFO    o Mural NOVO já tem linha de permissão: $(n mural_novo_usuarios) pessoa(s) e $(n mural_novo_papeis) papel(éis) (esperado 0 ANTES da ida; depois da ida e do site novo o número sobe conforme quem administra a loja der acesso)."
else
  echo "  OK    ninguém tem permissão do Mural novo (esperado 0 antes da ida)."
fi
if ge1 "$(n mural_pedidos_pendentes)"; then
  echo "  INFO    $(n mural_pedidos_pendentes) pedido(s) de troca PENDENTE(S), de: $(sed -n 's/^QUEM_PEDIDOS //p' <<<"$NORM" | head -1 | cut -c1-220). Eles ficam esperando até alguém com a opção 'Aprovar troca de lançamento' decidir (quem administra a loja já pode)."
else
  echo "  OK    nenhum pedido de troca pendente."
fi

CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS ativa(s), $LONG longa(s) (>1 min), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min ($A1H em 1 h). A ida segura uma trava FORTE em cerca de 29 tabelas (23 de login/arquivos/atualização ao vivo + as 6 do Mural): normalmente MENOS DE 1 SEGUNDO, sem disputa (login, envio de arquivo e atualização ao vivo congelam nesse instante); com disputa, até 1 s por trava pedida, e a ida desiste sozinha sem mudar nada: prefira horário calmo."
else
  echo "  OK    horário calmo: $CONS ativa(s), $LONG longa(s), $(n conexoes_abertas) conexões, $A15 auditoria(s) em 15 min."
fi

VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | lojas=$(n lojas) modelos=$(n modelos) colecoes=$(n colecoes) subcolecoes=$(n subcolecoes) audit_log=$(n audit_log)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para backup e ida (./backup.sh e depois ./ida.sh). Lembrete: o Mural do SITE ANTIGO fica vazio para quem não administra a loja entre a ida do banco e o site novo: faça o site logo em seguida." ;;
  POS-IDA) echo "  => IDA do banco concluída ($N_MIGS/$N_MIGS DEPOIS): rode ./portao-site.sh → wrangler deploy → ./portao-site.sh --no-ar --versao <ID>. Enquanto o site novo não entrar, o Mural do site antigo está vazio para quem não administra a loja." ;;
esac
