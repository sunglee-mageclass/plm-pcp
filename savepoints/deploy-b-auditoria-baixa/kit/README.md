# DEPLOY B — Auditoria Global + Baixa ao Salvar a Explosão — Kit de Deploy (molde do 64º)

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **64º Deploy** (`52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29`, inclusive a `520000` e a `450000` **LIGADA**) tem de estar no ar. Se faltar qualquer parte do 64º, o `./passo0.sh` **PARA**.

## Para o dono — o que vai acontecer (em palavras simples)

1. **Passo 0 (`./passo0.sh`):** só leitura. Confere que o 64º está inteiro e ligado, que ninguém recebeu a permissão `auditoria` antes da hora, mostra o tamanho da `audit_log` e lista eventuais produtos já enviados cuja baixa difere da metragem (só aviso — nada muda sozinho). Qualquer problema = **PARE**.
2. **Backup completo (`./backup.sh`):** `pg_dump` PG 17 (Docker) dos schemas `public` + `auth`, com leitura inteira + tamanho + md5 gravados no marcador `OK-COMPLETO` (exigido pela ida por 6 h).
3. **Ida do banco (`./ida.sh`):** 10 passos pequenos, cada um pede **SIM** (com nova tentativa automática até 3× em `55P03`/`40P01`). A `650000` (leitura e máscara de custo) sobe **antes** da `630000`/`640000` (gatilhos novos). Para antes da `690000` (`POS-IDA`).
4. **Preencher o passado (`./passado.sh`):** roda `_audit_passado_rodar(2000)` em lotes curtos (`SKIP LOCKED`, sem trava) até `faltam = 0`.
5. **Portão e publicação do site (`./portao-site.sh` → `wrangler deploy` → `./portao-site.sh --no-ar --versao <ID>`):** build em cópia limpa `~/deploy-build/deploy-b` (não mexe na prévia `5190`), exige versão ativa = **64º `52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29`**, confere `/assets/…` com `grep -a` após subir e grava o marcador `site-no-ar-conferido.txt`.
6. **Ligar a trava final (`./liga690.sh`):** só depois de você abrir e conferir o site novo no ar. Liga `_audit_exige_ator() = true` (`LIGADA`).

### Como voltar atrás (`./volta.sh`)
Ordem fixa (LIFO), retomável:
1. `690000_down` (desliga `_audit_exige_ator`)
2. **Volta o site no Cloudflare** para o **64º** (`52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29`): `npx wrangler rollback 52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29 --name sistrama`
3. `700000_down` → `680000_down` → `670000_down` → `660000_down` → `640000_down` → `630000_down` → `650000_down` → `620000_down` → `610000_down`

> **Regras de segurança:** `600000` **fica** na volta (D2: protege a chave `auditoria`); `*_down_drop.sql` **nunca** rodam pelo kit; nenhum registro de `audit_log` é apagado.

---

## === PARTE TÉCNICA ===

### Ordem única de IDA
`600000` → `610000` *(horário calmo)* → `620000` → **`650000`** → `630000` *(horário calmo)* → `640000` → `660000` *(CONCURRENTLY)* → `670000` → `680000` → `700000` → **`./passado.sh`** → **SITE** → **`690000`** (`./liga690.sh`).

### Comandos na pasta do kit
```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-b/savepoints/deploy-b-auditoria-baixa/kit"
./passo0.sh                                            # 1. Conferência só leitura (tem de terminar em VEREDITO ok, PRE-IDA)
./backup.sh                                            # 2. Backup completo (pg_dump PG 17 + verificação inteira)
./ida.sh                                               # 3. Ida do banco (10 passos; termina em POS-IDA)
./passado.sh                                           # 4. Backfill histórico em lotes até faltam = 0
./portao-site.sh                                       # 5. Portão do site (cópia limpa ~/deploy-build/deploy-b)
( cd ~/deploy-build/deploy-b && npx wrangler deploy )  # 6. Publicar (com liberação do dono) — anotar Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>    # 7. Conferir site no ar e gravar marcador SITE-NO-AR
./liga690.sh                                           # 8. Ligar 690000 (situação final: LIGADA)
```
**Volta de emergência:** `./volta.sh` (Version ID do 64º = `52e4b2d4-8014-4cb2-a01a-fe5ee51e6d29`).
**Ensaio local:** qualquer script aceita `--local-copia <nome_do_banco>` (ex.: `./passo0.sh --local-copia ensaiob`, `./ida.sh --local-copia ensaiob --so-passo0`), ou os ganchos explícitos `KIT_ENSAIO=1`.
**Repin (controlador após qualquer mudança revisada):** `./repin.sh` e commitar apenas `pins.txt`.
