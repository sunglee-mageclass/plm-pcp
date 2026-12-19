#!/usr/bin/env bash
# DEPLOY 64 (Loss geral + Lacrado + Corvo) — PASSO 0 (SÓ LEITURA). Pode rodar HOJE, antes da janela. Quem roda: o DONO (ou o Claude, com a liberação dele PARA ESTE deploy).
# COLE A SAÍDA INTEIRA DE VOLTA.
# 1) confere pelo GIT: branch, árvore limpa, o 63º (Deploy A2) contido, código do site = o SITE_REF do pins.txt (senão PARA aqui, antes de qualquer banco), a lista EXPECT = o que o HEAD tem além do 63º,
#    o supabase/ = EXATAMENTE as migrations do 64º, os inversos e a consulta do Loss geral (TODA migration do repositório que não está em produção; qualquer outra = PARE) — e LISTA o `git log` das migrations
#    entre o 63º e o HEAD, o md5 dos arquivos e dos objetos = pins.txt (derivados do TEXTO das migrations);
# 2) roda passo0.sql (transação READ ONLY): as 18 migrations da BASE (Deploy A + A2, já em produção) TODAS em DEPOIS, as 12 da ida em ANTES (ou DEPOIS se a ida já foi feita) e a 450000 (a que LIGA, depois do site) em ANTES;
#    funções contra a cadeia dos cabeçalhos, objetos, dependências, ACL; mais as TRAVAS do 64º: Loss geral (consulta supabase/consultas/lossg_passo0.sql), porta direta de escrita nas tabelas travadas pelo Lacrado
#    e chave de permissão do Lacrado já concedida; mais os números do dia (Lacrado, linhas vazias da Explosão, horário calmo).
#    Qualquer INESPERADO ou trava = PARE (exit 1, nada foi aplicado). Saída: o relatório do banco, um "RESUMO" em português com OK / PARAR / AVISO por item e, no fim, "VEREDITO ok ..." ou "VEREDITO PARE <motivo>".
#
# ./passo0.sh --so-banco = só o banco (sem o git; é o que a ida e a liga usam ANTES de cada passo, o git já foi conferido no início). Continua ESTRITO: trava de Loss geral/porta/chave PARAM.
# ./passo0.sh --volta    = modo da VOLTA (emergência): NÃO confere branch/git/pins-do-git, NÃO trava em linha fora do esperado de OUTRA coisa (avisa) e NÃO aplica as travas da ida (o Loss geral roda "solto": os números dele não valem).
#                          Só PARA se não conseguir ler o banco. Quem decide é o volta.sh, pelas linhas RESULTADO.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib-kit.sh"
MODO="${1:-}"
case "$MODO" in ""|--so-banco|--volta) ;; *) die "uso: ./passo0.sh [--so-banco|--volta]" ;; esac

# Todo caminho de saída com erro imprime UMA linha "VEREDITO PARE ..." no stdout (além da linha "PARE: ..." no stderr).
VEREDITO_DADO=0
pare() { echo "VEREDITO PARE $*"; VEREDITO_DADO=1; echo "PARE: $*" >&2; exit 1; }
trap '_rc=$?; kit_limpa_pgpass; if [ "$_rc" -ne 0 ] && [ "$VEREDITO_DADO" = 0 ]; then echo "VEREDITO PARE (veja a linha PARE acima; nada foi aplicado)"; fi' EXIT

db_init
case "$MODO" in
  "")          preflight_git ;;
  --so-banco)  [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO SO-BANCO: sem conferência do git (já conferido no início); pinos do pins.txt." ;;
  --volta)     [ -f "$PINS_TXT" ] || die "pins.txt ausente (rode ./repin.sh)"; echo "MODO VOLTA: sem conferência de branch/git; os pinos vêm do pins.txt." ;;
esac
[ -n "$(pins_blob)" ] || die "pins.txt sem linhas derivadas (rode ./repin.sh)"
echo

if [ "$MODO" = "--volta" ]; then PASSO0_MODO="solto"; else PASSO0_MODO="estrito"; fi
OUT="$(roda_passo0 "$PASSO0_MODO" 2>&1)" || { printf '%s\n' "$OUT"; pare "não consegui ler o estado do banco (conexão? SQL?) — nada foi aplicado"; }
printf '%s\n' "$OUT"
echo

# As linhas RESULTADO que o resto do kit lê têm de ter vindo TODAS (o SQL pode ter parado no meio).
SIT="$(resultado "$OUT" situacao)"
for _k in situacao base_total ida_total ordem lossg grants chave_lacrado lacrado_sim modelos audit_log; do
  [ -n "$(resultado "$OUT" "$_k")" ] || pare "a saída do Passo 0 não trouxe a linha RESULTADO '$_k' (o SQL parou antes do fim?)"
done
for _k in $ORDEM_DEPLOY; do
  [ -n "$(resultado "$OUT" "m$_k")" ] || pare "a saída do Passo 0 não trouxe a linha RESULTADO 'm$_k' (a migration $_k não foi lida: pins.txt desatualizado? rode ./repin.sh)"
done

estados_txt() { local k s=""; for k in $CHAVES_IDA $CHAVES_LIGA; do s="$s $k=$(resultado "$OUT" "m$k")"; done; printf '%s' "${s# }"; }

if [ "$MODO" = "--volta" ]; then
  if grep -q "INESPERADO" <<<"$OUT"; then
    echo "AVISO (modo volta): há linhas fora do esperado (abaixo). Elas NÃO impedem a leitura do estado; quem decide o que desfazer é o volta.sh, pelas linhas RESULTADO."
    grep "INESPERADO" <<<"$OUT" | cut -c1-240 | head -20 || true
  fi
  echo "VEREDITO ok (modo volta). situacao=$SIT | $(estados_txt)"
  exit 0
fi

# ---- modo normal / so-banco: tudo tem de estar no esperado ----
if [ "$SIT" = "INESPERADO" ]; then
  echo "Linhas fora do esperado:"
  grep "INESPERADO" <<<"$OUT" | cut -c1-260 | head -30 || true
  pare "algum bloco do Passo 0 saiu fora do esperado (linhas acima: md5 fora da cadeia, a base do 63º não está inteira em produção, ordem, dependência, ACL...). Se este for o banco LOCAL, a cópia está defasada em relação a produção. Nada foi aplicado."
fi

# ---- as TRAVAS do 64º (cada uma manda PARAR) ----
LOSSG="$(resultado "$OUT" lossg)"; GRANTS="$(resultado "$OUT" grants)"; CHAVE="$(resultado "$OUT" chave_lacrado)"
PARES=""
if [ "$LOSSG" = "PARE" ]; then
  _lg_nulos="$(resultado "$OUT" lossg_nulos_em_cad_cortado)"; _lg_mud="$(resultado "$OUT" lossg_baixa_mudaria)"; _lg_ant="$(resultado "$OUT" lossg_baixa_antiga)"; _lg_nov="$(resultado "$OUT" lossg_baixa_nova)"
  PARES="$PARES
  - Loss geral (a 440000 recusaria; o dono decide ANTES, nada disto é decidido pelo kit):"
  case "$_lg_nulos" in ""|0) ;; *) PARES="$PARES
      * $_lg_nulos linha(s) VAZIA(S) (NULL = ninguém conferiu) em CAD JÁ CORTADO (aviamento 'a separar' ou insumo 'a enviar'): a regra nova baixaria 0 nelas. Lista (b) do Passo 0. O DONO decide o que digitar (0 ou o número) e a equipe preenche na tela. Se a linha é de aviamento COM planejada > 0, ela também está na lista (a) e o ./manter-estoque.sh a resolve (grava a planejada = mantém o estoque de hoje, se o dono decidir manter); se a planejada é 0, ou se é insumo, o script NÃO resolve: só a tela." ;; esac
  case "$_lg_mud" in ""|0) ;; *) PARES="$PARES
      * $_lg_mud linha(s) de aviamento de CAD cortado cuja BAIXA de estoque MUDARIA (lista (a) do Passo 0). ROTEIRO (README, PASSO 1b): (1) leve a lista ao dono ANTES — ./manter-estoque.sh --lista salva a lista completa e dá o CÓDIGO dela; o padrão é MANTER o estoque de hoje, mas ELE decide; (2) na janela do deploy, depois do ./backup.sh e com ninguém usando a Explosão: ./manter-estoque.sh --aplica <CÓDIGO> (só roda se a lista for a MESMA que o dono viu); (3) rode ./passo0.sh de novo (baixa_mudaria tem de ser 0) e então ./ida.sh." ;; esac
  if [ "$_lg_ant" != "$_lg_nov" ] && { [ -z "$_lg_mud" ] || [ "$_lg_mud" = "0" ]; }; then PARES="$PARES
      * a soma da baixa de aviamento de CAD cortado pela conta antiga ($_lg_ant) é diferente da conta nova ($_lg_nov), sem linha na lista: avise o controlador (não é coisa para forçar)."; fi
fi
[ "$GRANTS" != "PARE" ] || PARES="$PARES
  - porta direta de escrita aberta ($(resultado "$OUT" portas_abertas)): quem escreve nas tabelas do Lacrado/pedido SEM passar pelo sistema contornaria a trava (anon/PUBLIC em qualquer coluna, authenticated na tabela inteira, OU authenticated numa coluna SOLTA de grade/pedido da OC; só mix_id/modelo_id de produtos_acabados/produtos_importados são aceitas): a 510000 recusaria. A lista \"Quais\" (tabela, papel, privilégio/coluna) está na seção F2 da saída do Passo 0 acima."
[ "$CHAVE" != "PARE" ]  || PARES="$PARES
  - a chave de permissão criacao_planejamento:fechar_lacrado já foi concedida ($(resultado "$OUT" chave_lacrado_linhas) linha(s)) antes de a delegação existir: a 469000 recusaria."
if [ -n "$PARES" ]; then
  echo "TRAVAS DO 64º que mandam PARAR:$PARES"
  pare "uma trava de segurança do 64º mandou parar (acima). Nada foi aplicado."
fi

# ---- RESUMO em português ----
estado_txt() { case "$1" in ANTES) echo "ANTES (a ida aplica)" ;; DEPOIS) echo "DEPOIS (já aplicada; a ida pula)" ;; NEUTRA) echo "NEUTRA (voltou; a ida aplica de novo)" ;; *) echo "$1" ;; esac; }
n() { local v; v="$(resultado "$OUT" "$1")"; printf '%s' "${v:-?}"; }
ge1() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ]; }
echo "RESUMO DO PASSO 0 (OK = como esperado; AVISO = só informação, não impede nada; PARAR = não siga):"
echo "  OK    situação do banco: $SIT   [PRE-IDA = pronto para a ida; MEIO = ida no meio (retomar); POS-IDA = ida feita, falta o SITE e depois a 450000; LIGADA = a 450000 também está aplicada; VOLTOU = a ida foi desfeita]."
echo "  OK    base do 63º (Deploy A + A2, já em produção): $(n base_depois) de $(n base_total) migrations em DEPOIS."
for k in $CHAVES_IDA; do
  echo "  OK    $(nome_mig "$k"): $(estado_txt "$(n "m$k")")"
done
for k in $CHAVES_LIGA; do
  echo "  OK    $(nome_mig "$k") (a que LIGA, só DEPOIS do site): $(estado_txt "$(n "m$k")")"
done
echo "  OK    funções fora da cadeia dos cabeçalhos: $(n funcoes_fora_da_cadeia); dependências que a entrega não toca: $(n intocadas); ACL das funções novas: $(n acl_novas); ACL padrão: $(n default_acl); ordem (prefixo): $(n ordem)."
case "$LOSSG" in
  OK)   echo "  OK    Loss geral (consulta da 440000): nenhuma linha de aviamento/insumo de CAD cortado mudaria de baixa (mudaria=$(n lossg_baixa_mudaria); nulos em CAD cortado=$(n lossg_nulos_em_cad_cortado))." ;;
  INFO) echo "  AVISO Loss geral: a 440000 já está aplicada, então esta consulta só informa (a baixa de hoje já é a regra nova): mudaria=$(n lossg_baixa_mudaria)." ;;
  *)    echo "  PARAR Loss geral: estado '$LOSSG' inesperado." ;;
esac
echo "  OK    portas diretas de escrita nas tabelas travadas: $(n portas_abertas) (esperado 0)."
if ge1 "$(n grants_outros_papeis)"; then
  echo "  AVISO $(n grants_outros_papeis) outro(s) papel(is) do banco (fora authenticated/anon/PUBLIC) têm escrita direta nas tabelas travadas: eles NÃO passam pela trava. Confira que são só postgres/service_role/serviço do sistema."
fi
if ge1 "$(n grants_coluna_authenticated)"; then
  echo "  AVISO authenticated tem escrita direta SÓ POR COLUNA em $(n grants_coluna_authenticated) coluna(s) INOFENSIVAS CONHECIDAS (mix_id/modelo_id de produtos_acabados/produtos_importados; lista \"Colunas com escrita direta SÓ POR COLUNA\" acima). Qualquer OUTRA coluna solta de authenticated nas tabelas da OC/grade já seria PARAR (porta aberta)."
fi
case "$CHAVE" in
  OK)   echo "  OK    ninguém recebeu a chave de permissão criacao_planejamento:fechar_lacrado antes da hora." ;;
  INFO) echo "  AVISO a chave criacao_planejamento:fechar_lacrado tem $(n chave_lacrado_linhas) linha(s): a 469000 já foi aplicada, então é o uso normal da delegação." ;;
esac
LAC_ROT="OK   "; ge1 "$(n lacrado_sim)" && LAC_ROT="AVISO"
echo "  $LAC_ROT Lacrado: $(n lacrado_sim) produto(s) já estão com Lacrado = Sim; $(n lacrado_antigo) deles sem autor/data (a 470000 os deixa como 'Sistema'); $(n lacrado_com_pedido) com pedido de OC (comprado) e $(n lacrado_com_pedido_aberto) com pedido ainda ABERTO (encomendado)."
if ge1 "$(n lacrado_com_pedido_aberto)"; then
  echo "        => produto Lacrado com pedido aberto: depois do 64º a grade pedida dele fica TRAVADA; confirme com o dono que é isso mesmo (lista nos dados acima)."
fi
if ge1 "$(n vazias_fora_de_cad_cortado)"; then
  echo "  AVISO linhas VAZIAS na Explosão (fora de CAD cortado): $(n vazias_fora_de_cad_cortado). Depois do 64º, enviar com linha vazia fica BLOQUEADO: quem tiver linha vazia vai ter de preencher ou apagar antes de enviar. ATENÇÃO À JANELA: a partir da 420000 (na ida) até o SITE NOVO entrar, no site ANTIGO essa linha vazia IMPEDE SALVAR e ENVIAR aquela Explosão — se este número for maior que zero, mande preencher ANTES da ida."
else
  echo "  OK    linhas vazias na Explosão (fora de CAD cortado): $(n vazias_fora_de_cad_cortado)."
fi
echo "  AVISO linhas com planejada > 0 e 'a separar' = 0 em CAD NÃO cortado: $(n lossg_zero_com_planejada_nao_cortado) (a 440000 passa a tratar o 0 como valor digitado)."
if ge1 "$(n kanban_sep_env_colunas)"; then
  echo "  AVISO kanban: $(n kanban_sep_env_lojas) loja(s) / $(n kanban_sep_env_colunas) coluna(s) (lista na seção F4 acima) usam a condição 'separar_enviar_preenchido'. Depois da 450000, o card com TUDO vazio ou 0 na Explosão NÃO cumpre essa condição: avise essas lojas (aviso à equipe no README). Só informação, não impede a ida."
else
  echo "  OK    nenhuma loja/coluna do kanban usa a condição 'separar_enviar_preenchido' (lojas=$(n kanban_sep_env_lojas); colunas=$(n kanban_sep_env_colunas))."
fi
echo "  OK    dados hoje: $(n lojas) loja(s); $(n modelos) card(s); $(n kanban_hist) movimento(s) de kanban; $(n audit_log) registro(s) de auditoria; $(n ocs_tecido) OC(s) de tecido; $(n vagas_plan_tecido) vaga(s) e $(n materiais_plan_tecido) material(is) do Plan. Tecido; $(n tenant_config) config(s) de loja; $(n modelo_grades) grade(s); $(n cad_aviamentos) aviamento(s) e $(n cad_etiquetas) insumo(s) de CAD; $(n oc_pa_itens) item(ns) de OC de revenda e $(n oc_pi_itens) de importado."
# horário calmo: as migrations 400000, 460000, 470000, 480000 e 510000 pegam trava de tabela por instantes (lock_timeout; 55P03 = nada muda, o kit repete)
CONS="$(n consultas_ativas)"; LONG="$(n transacoes_longas)"; A15="$(n auditoria_15min)"; A1H="$(n auditoria_1h)"
if ge1 "$LONG" || ge1 "$A15"; then
  echo "  AVISO HORÁRIO NÃO PARECE CALMO: $CONS consulta(s) ativa(s), $LONG transação(ões) com mais de 1 min, $(n conexoes_abertas) conexão(ões); $A15 registro(s) de auditoria nos últimos 15 min ($A1H na última hora). O 64º cria gatilhos em tabelas usadas por todos (modelos, grades, pedidos) e a ida pega trava curta nelas: rode em horário calmo."
else
  echo "  OK    horário calmo (agora): $CONS consulta(s) ativa(s), $LONG transação(ões) longa(s), $(n conexoes_abertas) conexão(ões); auditoria: $A15 em 15 min e $A1H na última hora."
fi
VEREDITO_DADO=1
echo "VEREDITO ok. situacao=$SIT | $(estados_txt) | lojas=$(n lojas) modelos=$(n modelos) kanban_hist=$(n kanban_hist) audit_log=$(n audit_log) ocs_tecido=$(n ocs_tecido)"
case "$SIT" in
  PRE-IDA) echo "  => PRONTO para a ida (./backup.sh e depois ./ida.sh)." ;;
  VOLTOU)  echo "  => a ida foi DESFEITA (volta completa): o banco está como antes; ./ida.sh aplica de novo, se for o caso." ;;
  MEIO)    echo "  => estado de RETOMADA ($SIT): ./ida.sh aplica só o que está ANTES/NEUTRA." ;;
  POS-IDA) echo "  => a ida está TODA aplicada (DEPOIS): falta só o SITE (./portao-site.sh) e, só depois dele, a 450000 (./liga.sh)." ;;
  LIGADA)  echo "  => a ida E a 450000 estão aplicadas: o deploy está completo no banco. Para desfazer: ./volta.sh." ;;
esac
