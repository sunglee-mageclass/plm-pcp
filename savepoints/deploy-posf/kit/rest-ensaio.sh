#!/usr/bin/env bash
# DEPLOY PÓS-F (72º) — PostgREST PRÓPRIO do ensaio (SÓ ENSAIO; NUNCA produção). Sobe um container que lê o banco de ENSAIO <ensaio…> (e não a `postgres` da prévia do dono) com a
# MESMA configuração do PostgREST da cópia local (papéis, esquemas, segredo do JWT DE DEMONSTRAÇÃO da Supabase local), numa porta do próprio computador (127.0.0.1:54398 por padrão).
# Serve ao passo 5 do ensaio: provar o NOTIFY pgrst de verdade (a RPC some do cache antes da ida, aparece depois, e some de novo depois da volta) e provar o HTTP 200 de um usuário que exporta.
# Uso: ./rest-ensaio.sh <ensaio…> --subir [--porta N]   (imprime a URL; espera o servidor responder)
#      ./rest-ensaio.sh <ensaio…> --parar               (remove SÓ o container que este script criou para esse banco)
# Nunca imprime o segredo: a configuração é copiada do container da cópia local para um arquivo temporário (umask 077) que é apagado em seguida.
set -euo pipefail
umask 077
DB="${1:-}"; shift || true
ACAO=""; PORTA="${KIT_ENSAIO_REST_PORTA:-54398}"
while [ $# -gt 0 ]; do
  case "$1" in
    --subir|--parar) ACAO="$1"; shift ;;
    --porta) [ $# -ge 2 ] || { echo "--porta exige N" >&2; exit 2; }; PORTA="$2"; shift 2 ;;
    *) echo "uso: ./rest-ensaio.sh <ensaio…> --subir [--porta N] | --parar" >&2; exit 2 ;;
  esac
done
die() { echo "PARE: $*" >&2; exit 1; }
[ -n "$DB" ] && [ -n "$ACAO" ] || die "uso: ./rest-ensaio.sh <ensaio…> --subir [--porta N] | --parar"
LC_ALL=C grep -Eq '^ensaio[a-z0-9_]*$' <<<"$DB" || die "o banco tem de se chamar ensaio<algo> (recebi '$DB'): nunca a prévia (postgres)."
case "$PORTA" in ""|*[!0-9]*) die "porta inválida: $PORTA" ;; esac
case "$PORTA" in 5173|5190|5191|5199|54321|54422) die "a porta $PORTA é de outro serviço (dev/prévia/Debugger/API/banco local): use outra." ;; esac
NOME="posf-rest-$DB"
if [ "$ACAO" = "--parar" ]; then
  if docker inspect "$NOME" > /dev/null 2>&1; then docker rm -f "$NOME" > /dev/null && echo "OK: container $NOME removido."; else echo "container $NOME não existe (nada a fazer)."; fi
  exit 0
fi
docker inspect "$NOME" > /dev/null 2>&1 && die "o container $NOME já existe: rode --parar antes."
lsof -nP -iTCP:"$PORTA" -sTCP:LISTEN > /dev/null 2>&1 && die "a porta $PORTA já está em uso (não vou mexer em quem usa)."
ENVF="$(mktemp "${TMPDIR:-/tmp}/posf-rest-env.XXXXXX")"; trap 'rm -f "$ENVF"' EXIT
# configuração do PostgREST da cópia local (container supabase_rest_banco-local); só troca o nome do banco no final da URI
docker inspect supabase_rest_banco-local --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^PGRST_' > "$ENVF" || die "não achei a configuração do PostgREST local (container supabase_rest_banco-local parado?)"
python3 -I - "$ENVF" "$DB" <<'PY'
import sys, re
f, db = sys.argv[1], sys.argv[2]
linhas = open(f, encoding='utf-8').read().splitlines()
out, ok = [], False
for l in linhas:
    if l.startswith('PGRST_DB_URI='):
        novo = re.sub(r'/[^/?]+(\?.*)?$', lambda m: '/' + db + (m.group(1) or ''), l)
        if novo == l: raise SystemExit('PGRST_DB_URI sem nome de banco no final')
        l, ok = novo, True
    if l.startswith('PGRST_ADMIN_SERVER_PORT='): continue
    out.append(l)
if not ok: raise SystemExit('PGRST_DB_URI ausente')
open(f, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
PY
IMG="$(docker inspect supabase_rest_banco-local --format '{{.Config.Image}}')"
REDE="supabase_network_banco-local"
docker run -d --name "$NOME" --network "$REDE" -p "127.0.0.1:$PORTA:3000" --env-file "$ENVF" "$IMG" postgrest > /dev/null || die "não consegui subir o container"
rm -f "$ENVF"
URL="http://127.0.0.1:$PORTA"
for i in $(seq 1 30); do
  c="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$URL/" 2>/dev/null || true)"
  case "$c" in 200|401|403|404) echo "OK: PostgREST do ensaio ($DB) respondendo em $URL (HTTP $c; container $NOME)."; exit 0 ;; esac
  sleep 1
done
docker logs "$NOME" 2>&1 | tail -5 | cut -c1-200 >&2 || true
docker rm -f "$NOME" > /dev/null 2>&1 || true
die "o PostgREST do ensaio não respondeu em 30 s (container removido)."
