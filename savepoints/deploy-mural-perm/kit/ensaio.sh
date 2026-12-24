#!/usr/bin/env bash
# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — ENSAIO (rodado de verdade na cópia local; a saída está em ENSAIO-SAIDA.txt).
# SÓ na cópia local (127.0.0.1:54422), SÓ em banco chamado ensaio<algo>. NUNCA produção, nunca o banco `postgres` (é a prévia 5190), nunca ~/.sistrama/producao-db-url.
# Roda a sequência do README ("Ensaio local") e grava a saída em ENSAIO-SAIDA.txt:
#   passo0 → PRE-IDA | backup | ida recusada (site no ar ≠ 68º, banco intocado) | ida --sim → POS-IDA | volta --sim → PRE-IDA com os 14 md5 e as 6 policies do 68º (comparados com CONSTANTES deste arquivo, não com o banco)
#   | ida de novo → POS-IDA idêntico ao da 1ª ida (diff do retrato).
# Antes: o banco ensaio<algo> tem de existir e estar no estado do 68º (PRE-IDA). Como montar: README, "Como montar a base de ensaio". O pins.txt tem de estar
# gerado (./repin.sh, num clone git limpo) — sem ele os scripts PARAM em pins_ok.
# Uso: ./ensaio.sh <banco_ensaio>        (ex.: ./ensaio.sh ensaiomuralperm)
set -euo pipefail
umask 077
KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
DB="${1:-}"
[ -n "$DB" ] || { echo "uso: ./ensaio.sh <banco_ensaio>  (o nome tem de começar por 'ensaio')" >&2; exit 2; }
case "$DB" in postgres|template0|template1|_supabase) echo "PARE: '$DB' não é banco de ensaio." >&2; exit 2 ;; esac
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || { echo "PARE: o banco de ensaio tem de se chamar ensaio<algo> (recebi '$DB')." >&2; exit 2; }
URL="postgresql://postgres:postgres@127.0.0.1:54422/$DB"
SAIDA="$KIT_DIR/ENSAIO-SAIDA.txt"
SP="$(mktemp -d "${TMPDIR:-/tmp}/ensaio-mural-perm.XXXXXX")"
trap 'rm -rf "$SP"' EXIT

# ── As CONSTANTES do 68º (independentes do banco; vêm do passo0.sql do kit do 68º) e do texto da 992000 (ACCEPTED-MD5 do cabeçalho) ──
cat > "$SP/antes.esperado" <<'EOF'
W|public.mural_cancelar_troca(uuid)|80013ed28517bd5f400d91015fb511b1
W|public.mural_confirmar_resultado_troca(uuid)|d76509100864bdc5fa2acc47796b16e5
W|public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)|bad18a32841436271b63f4ec08edf1d4
W|public.mural_decidir_troca(uuid,boolean,text)|b5e5bb4f387fd40ea547ccad030fa18e
W|public.mural_excluir_adesivo(uuid)|7ba41d4f41567e96011ebb6996d48694
W|public.mural_excluir_vaga(uuid)|d97c066596cd5f6e0cc3801e98bb0e03
W|public.mural_limpar_aparencia(uuid,uuid,text,integer)|716952aec4925e7b7cacc7ec1a90c6c0
W|public.mural_pedir_troca(uuid,uuid,uuid,text,text)|4d95079eec4eebb31535c37ef0fb93fb
W|public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)|5c12cd699ecf4e1128d49886f6567b3c
W|public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)|7365d2ee522b8a2f176a0fe4f912f7e9
W|public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)|0527a7e8a6c31bec0df4c6dfa8949ef0
W|public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)|8171228415bbb5e37783651e21679a65
W|public.mural_vaga_concluir(uuid,uuid)|525186a0f5e02a0ab814be86f1e34102
W|public.mural_vaga_virar_card(uuid,uuid)|fba6f3deefe5c7809183b31cb13acb49
W|public.mural_vagas_plano(uuid,uuid)|a4d0f6175038f8cd0f4b64d03c23be3e
P|mural_adesivos|mural_adesivos_sel|(tenant_id = get_user_tenant_id())
P|mural_aparencia|mural_aparencia_sel|(tenant_id = get_user_tenant_id())
P|mural_pedidos_troca|mural_pedidos_troca_sel|(tenant_id = get_user_tenant_id())
P|mural_referencias|mural_referencias_sel|(tenant_id = get_user_tenant_id())
P|mural_referencias_arranjo|mural_referencias_arranjo_sel|(tenant_id = get_user_tenant_id())
P|mural_vagas|mural_vagas_sel|(tenant_id = get_user_tenant_id())
EOF
cat > "$SP/depois.esperado" <<'EOF'
W|public.mural_cancelar_troca(uuid)|4b089f1abe281370d71924d6be4b9657
W|public.mural_confirmar_resultado_troca(uuid)|2012e8c370fa877658f11f53d68cea47
W|public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)|d5599311aae4edff2d619808a59db4c9
W|public.mural_decidir_troca(uuid,boolean,text)|41ea104766648d92a5058c9809d07221
W|public.mural_excluir_adesivo(uuid)|56612b4875043b3fb27568a835e82562
W|public.mural_excluir_vaga(uuid)|9c316b8bb24143f44911cb68f4b3f21d
W|public.mural_limpar_aparencia(uuid,uuid,text,integer)|33edeaf324ab125847a9fc92b4aced28
W|public.mural_pedir_troca(uuid,uuid,uuid,text,text)|25beaf1f03675881ceff2ea64fe3eaa7
W|public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)|a667f71c5f574bb04aaf464f49ac00d8
W|public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)|ea9fc71b57b41f45edcb6f2b070971dd
W|public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)|2b5bbc7644b16ffaaad679424ea5869f
W|public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)|6db64b5072c7714cb13deb7944713cc1
W|public.mural_vaga_concluir(uuid,uuid)|f74174a53aea9ed04616069b766c8079
W|public.mural_vaga_virar_card(uuid,uuid)|ae98ee11bb4779783a30b4bbed9406e1
W|public.mural_vagas_plano(uuid,uuid)|a4d0f6175038f8cd0f4b64d03c23be3e
P|mural_adesivos|mural_adesivos_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
P|mural_aparencia|mural_aparencia_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
P|mural_pedidos_troca|mural_pedidos_troca_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
P|mural_referencias|mural_referencias_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
P|mural_referencias_arranjo|mural_referencias_arranjo_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
P|mural_vagas|mural_vagas_sel|((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))
EOF

# Retrato do banco de ensaio (SÓ LEITURA): md5 dos 14 wrappers + mural_vagas_plano, e o `qual` (sem `public.`) das 6 policies; mais um sha do TEXTO de todas as funções do Mural
# (para provar que a volta devolve o texto igual, não só o md5 do que a gente lista) e o de pg_policies inteiro.
retrato() {
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "
SELECT l FROM (
  SELECT 'W|public.' || regexp_replace(p.oid::regprocedure::text, '^public[.]', '') || '|' || md5(pg_get_functiondef(p.oid)) AS l
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^mural_'
  UNION ALL
  SELECT 'P|' || tablename || '|' || policyname || '|' || replace(coalesce(qual, ''), 'public.', '')
    FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'mural\_%'
) x ORDER BY l"
}
retrato_completo() {
  retrato
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "
SELECT 'TEXTO_FUNCOES|' || md5(string_agg(pg_get_functiondef(p.oid), E'\\n' ORDER BY p.oid::regprocedure::text))
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(_|fn_)?mural'"
  PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "
SELECT 'POLICIES_MURAL|' || md5(string_agg(tablename || policyname || cmd || permissive || roles::text || coalesce(qual, '') || coalesce(with_check, ''), '|' ORDER BY tablename, policyname))
  FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'mural\_%'"
}
confere() { # $1 = nome do retrato, $2 = arquivo esperado, $3 = arquivo do retrato
  if diff <(grep -E '^[WP]\|' "$3" | LC_ALL=C sort) <(LC_ALL=C sort "$2") >"$SP/diff.txt"; then echo "   CONFERE: $1 = as 15 funções e as 6 policies esperadas."
  else echo "   FALHOU: $1 diverge do esperado (< banco, > esperado):"; cat "$SP/diff.txt"; exit 1; fi
}
passo() { echo; echo "════════ $* ════════"; }
rodar() { echo "\$ $*"; "$@"; }

{
  echo "ENSAIO da permissão própria do Mural (69º) — $(date '+%Y-%m-%d %H:%M:%S') — banco $DB (cópia local, NÃO é produção)"
  echo "git: $(git -C "$KIT_DIR" rev-parse --short=8 HEAD) em $(git -C "$KIT_DIR" rev-parse --abbrev-ref HEAD)"

  passo "1. Passo 0 (esperado: VEREDITO ok, situacao=PRE-IDA)"
  rodar "$KIT_DIR/passo0.sh" --local-copia "$DB" | tee "$SP/p0-1.txt"
  grep -q '^VEREDITO ok. situacao=PRE-IDA' "$SP/p0-1.txt" || { echo "FALHOU: o banco de ensaio não está em PRE-IDA"; exit 1; }
  retrato_completo > "$SP/r-68.txt"
  confere "o estado do 68º (PRE-IDA)" "$SP/antes.esperado" "$SP/r-68.txt"

  passo "2. Backup (completo, com pg_dump; precisa do container supabase_db_banco-local)"
  rodar "$KIT_DIR/backup.sh" --local-copia "$DB"

  # Conferência do site SIMULADA (nenhum wrangler): JSON falso do Cloudflare com o 68º a 100% (a ida e a volta pedem o 68º no ar) e outro com uma versão qualquer.
  printf '{"versions":[{"version_id":"928026a4-e63a-4204-b942-90d0337caee0","percentage":100}]}\n' > "$SP/versao-ativa-falsa.json"
  printf '{"versions":[{"version_id":"11111111-2222-3333-4444-555555555555","percentage":100}]}\n' > "$SP/versao-ativa-outra.json"

  passo "3a. Ida com o site no ar em OUTRA versão (não é o 68º) → tem de PARAR ANTES de gravar; o banco segue em PRE-IDA"
  echo "\$ KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso: versão 11111111-… a 100%> ./ida.sh --local-copia $DB --sim   (esperado: PARE)"
  if KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/versao-ativa-outra.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim; then
    echo "FALHOU: a ida rodou com o site no ar em outra versão"; exit 1
  else echo "   [o PARE é o esperado]"; fi
  rodar "$KIT_DIR/passo0.sh" --local-copia "$DB" | tee "$SP/p0-1b.txt"
  grep -q '^VEREDITO ok. situacao=PRE-IDA' "$SP/p0-1b.txt" || { echo "FALHOU: a ida recusada mexeu no banco (não está mais em PRE-IDA)"; exit 1; }
  retrato_completo > "$SP/r-recusada.txt"
  if diff "$SP/r-68.txt" "$SP/r-recusada.txt" >/dev/null; then echo "   CONFERE: depois da ida recusada o retrato é IDÊNTICO ao de antes (nada foi gravado)."
  else echo "   FALHOU: a ida recusada mudou o banco:"; diff "$SP/r-68.txt" "$SP/r-recusada.txt"; exit 1; fi

  passo "3. Ida (--sim) → POS-IDA (com o site no ar simulado como o 68º)"
  echo "\$ KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso: 68º a 100%> ./ida.sh --local-copia $DB --sim"
  KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/versao-ativa-falsa.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  rodar "$KIT_DIR/passo0.sh" --local-copia "$DB" | tee "$SP/p0-2.txt"
  grep -q '^VEREDITO ok. situacao=POS-IDA' "$SP/p0-2.txt" || { echo "FALHOU: depois da ida o banco não está em POS-IDA"; exit 1; }
  retrato_completo > "$SP/r-ida1.txt"
  confere "depois da 1ª ida (POS-IDA)" "$SP/depois.esperado" "$SP/r-ida1.txt"

  passo "4. Volta (--sim) → PRE-IDA, igual ao 68º (com a conferência do site SIMULADA: um JSON falso do Cloudflare com o 68º a 100%; nenhum wrangler)"
  echo "\$ KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso: 68º a 100%> ./volta.sh --local-copia $DB --sim"
  KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/versao-ativa-falsa.json" "$KIT_DIR/volta.sh" --local-copia "$DB" --sim
  rodar "$KIT_DIR/passo0.sh" --local-copia "$DB" | tee "$SP/p0-3.txt"
  grep -q '^VEREDITO ok. situacao=PRE-IDA' "$SP/p0-3.txt" || { echo "FALHOU: depois da volta o banco não está em PRE-IDA"; exit 1; }
  retrato_completo > "$SP/r-volta.txt"
  confere "depois da volta (PRE-IDA)" "$SP/antes.esperado" "$SP/r-volta.txt"
  if diff "$SP/r-68.txt" "$SP/r-volta.txt" >/dev/null; then echo "   CONFERE: o retrato depois da volta é IDÊNTICO ao de antes da ida (texto das funções e policies inclusive)."
  else echo "   FALHOU: retrato depois da volta ≠ antes da ida:"; diff "$SP/r-68.txt" "$SP/r-volta.txt"; exit 1; fi

  passo "5. Ida de novo (--sim) → POS-IDA idêntico ao da 1ª"
  echo "\$ KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso: 68º a 100%> ./ida.sh --local-copia $DB --sim"
  KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ="$SP/versao-ativa-falsa.json" "$KIT_DIR/ida.sh" --local-copia "$DB" --sim
  rodar "$KIT_DIR/passo0.sh" --local-copia "$DB" | tee "$SP/p0-4.txt"
  grep -q '^VEREDITO ok. situacao=POS-IDA' "$SP/p0-4.txt" || { echo "FALHOU: depois da 2ª ida o banco não está em POS-IDA"; exit 1; }
  retrato_completo > "$SP/r-ida2.txt"
  confere "depois da 2ª ida (POS-IDA)" "$SP/depois.esperado" "$SP/r-ida2.txt"
  if diff "$SP/r-ida1.txt" "$SP/r-ida2.txt" >/dev/null; then echo "   CONFERE: a 2ª ida deixou o banco IDÊNTICO ao da 1ª."
  else echo "   FALHOU: 2ª ida ≠ 1ª:"; diff "$SP/r-ida1.txt" "$SP/r-ida2.txt"; exit 1; fi

  echo; echo "════════ ENSAIO DO BANCO: TUDO CONFERE ════════"
  echo "Falta, à parte (README, 'Ensaio local'): o portão do site em MODO ENSAIO (build numa cópia limpa) — ./portao-site.sh com KIT_ENSAIO=1 e o .env FALSO."
} 2>&1 | tee "$SAIDA"
exit "${PIPESTATUS[0]}"
