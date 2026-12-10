#!/usr/bin/env bash
# DEPLOY DAS FOTOS POR COR (10/dez) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO.
# 1) confere pelo GIT: branch, árvore limpa, o código do 56º (Exportar) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco),
#    a lista EXPECT = o que o HEAD tem além do 56º nos arquivos do site (src/, supabase/, package*.json, configs de build, public/...), e as migrations do diff = EXATAMENTE a desta entrega (+ o inverso);
# 2) roda passo0-fotos.sql (transação READ ONLY) e dá o VEREDITO. Qualquer INESPERADO = PARE e avise (exit 1, nada foi aplicado).
#    Saída: linhas "RESULTADO <chave> <valor>" e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
#
# ./passo0.sh --volta  = modo da VOLTA (emergência): NÃO confere branch/git/pins (a árvore pode ter andado depois do deploy) e NÃO trava em
#   linha fora do esperado (avisa). Só PARA se não conseguir ler o banco. Quem decide é o volta-fotos.sh, pelas linhas RESULTADO.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--volta) ;; *) die "uso: ./passo0.sh [--volta]" ;; esac

# Todo caminho de saída com erro imprime UMA linha "VEREDITO PARE ..." no stdout (além da linha "PARE: ..." no stderr).
VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
if [ "$MODO" = "--volta" ]; then
  carrega_fn_dos_pins
  carrega_md5_exportar_leniente
  echo "MODO VOLTA: sem conferência de branch/git/pins; o md5 das 2 funções novas vem do pins.txt."
else
  preflight_git
fi
echo

OUT="$(roda_passo0 2>&1)" || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

TAB="$(resultado "$OUT" tabela_fotos)"; IDX="$(resultado "$OUT" indice_uq)"; HLP="$(resultado "$OUT" helpers)"
ANT="$(resultado "$OUT" antigas)"; P56="$(resultado "$OUT" produto_core56)"; T56="$(resultado "$OUT" tecido_core56)"
NOV="$(resultado "$OUT" funcoes_novas)"; ACL="$(resultado "$OUT" acl_novas)"
[ -n "$NOV" ] && [ -n "$ANT" ] || pare "a saída do Passo 0 não trouxe as linhas RESULTADO esperadas (o SQL parou antes do fim?)"

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a volta: o inverso só apaga as 2 funções novas (DROP IF EXISTS)."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240
  fi
  echo "VEREDITO ok (modo volta). funcoes_novas=$NOV antigas=$ANT"
  exit 0
fi

# ---- modo normal: tudo tem de estar no esperado ----
[ "$TAB" = "OK" ] || pare "a tabela modelo_variante_fotos não existe em produção (a 20261206100000 não está no ar): a migration desta entrega não pode ser aplicada"
[ "$IDX" = "OK" ] || pare "o índice uq_mvf_variante não é o esperado (único, válido, NULLS NOT DISTINCT e as 5 colunas): veja a tabela acima — nada foi aplicado"
[ "$HLP" = "OK" ] || pare "falta um helper (_seg_exige_pagina / get_user_tenant_id / tenant_module_enabled): veja acima — nada foi aplicado"
[ "$ANT" = "OK" ] || pare "alguma das 3 funções antigas de foto por cor (salvar_core / salvar / fotos_listar) tem md5 diferente do esperado: a cópia local estava defasada em relação a produção. Leve o md5 REAL (coluna achado, acima) ao controlador. Nada foi aplicado."
[ "$P56" = "OK" ] || pare "_exportar_produtos_core de produção NÃO é o do 56º (Exportar): publicar este site desfaria/quebraria o Exportar. Nada foi aplicado."
[ "$T56" = "OK" ] || pare "_exportar_tecidos_core de produção NÃO é o do 56º (Exportar): publicar este site desfaria/quebraria o Exportar. Nada foi aplicado."
case "$NOV" in ANTES|DEPOIS) ;; *) pare "as 2 funções novas estão em estado fora do esperado (só uma das duas, ou md5 diferente do pins.txt): veja a tabela da seção D acima. Nada foi aplicado." ;; esac
case "$ACL" in NA|OK) ;; *) pare "ACL/configuração das 2 funções novas fora do esperado (seção E acima). Nada foi aplicado." ;; esac
if grep -q "INESPERADO" <<<"$OUT"; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-240
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima): se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi
VEREDITO_DADO=1
echo "VEREDITO ok. funcoes_novas=$NOV (ANTES = a ida aplica; DEPOIS = já aplicada, a ida pula). As 3 funções antigas intactas; o Exportar do 56º no nível esperado."
