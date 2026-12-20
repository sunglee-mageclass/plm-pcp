# DEPLOY C — Kit de Deploy (molde endurecido do Deploy B)

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **65º Deploy (Deploy B)** (`d7791a28-1e22-4d94-aa40-ffb2256194e8`, com `690000` **LIGADA** e `700000`/`520000` ativas) tem de estar no ar. Se faltar qualquer parte do 65º, o `./passo0.sh` **PARA**.

## O que entra no Deploy C (5 itens)
1. **Código de fornecedor no SKU (`800000` + `810000`):** campo `sigla_sku` em Fornecedores e nova parte `Fornecedor` no Formato do SKU (geração, prévia, regerar loja, Exportar, Armário, Integração, Fotos por cor).
2. **Tonalidade em Cor apelido (`820000` + `830000`):** campo `Claro / Médio / Escuro` (obrigatório em novos cadastros), coluna no Exportar (Produtos/Tecidos/Aviamentos) e dimensão + filtro em Relatórios.
3. **Preço e Custos sem linha "Consumo de tecido" (só site):** remove a linha redundante da tabela de Preço e Custos no card do produto.
4. **Data de lançamento real (`840000` + `850000`):** separa Data de lançamento planejada (`data_lancamento`) da real (`data_lancamento_real`) no Sheet, Edição em massa, Grade, Lançamentos, Kanban Automático/Corvo, Exportar Produtos e Relatórios.
5. **Importar — Fase B (reimportar Exportar com comparação) + Fase C (shooting por cor) (só site):** a migration histórica `20261219100000_importar_campos_produto_modelo.sql` já está viva em produção e **não** entra neste kit.

## Para o dono — o que vai acontecer (em palavras simples)

1. **Passo 0 (`./passo0.sh`):** só leitura (`BEGIN TRANSACTION READ ONLY`). Confere que o 65º está inteiro com a `690000` LIGADA e valida **todos os 17 md5s vivos** (+ 2 funções novas, 3 colunas, 1 constraint e 3 gatilhos) das migrations `800000..850000`. Qualquer divergência = **PARE**.
2. **Backup completo (`./backup.sh`):** `pg_dump` PG 17 (Docker) dos schemas `public` + `auth`, com sumário, leitura inteira, tamanho e sha256 gravados no marcador `OK-COMPLETO` (exigido pela ida por 6 h).
3. **Ida do banco (`./ida.sh`):** 6 passos pequenos na ordem fixa (`800000 → 810000 → 820000 → 830000 → 840000 → 850000`), cada um pede **SIM** (com nova tentativa automática até 3× em `55P03`/`40P01`). Sem backfill e sem chave pós-site.
4. **Portão e publicação do site (`./portao-site.sh` → `wrangler deploy` → `./portao-site.sh --no-ar --versao <ID>`):** build em cópia limpa `~/deploy-build/deploy-c` (não mexe na prévia `5190`), exige versão ativa = **65º `d7791a28-1e22-4d94-aa40-ffb2256194e8`**, confere `/assets/…` com `grep -aEo` após subir e grava o marcador `site-no-ar-conferido.txt`.

### Como voltar atrás (`./volta.sh`)
Ordem fixa (LIFO), retomável:
1. **Volta o site no Cloudflare** para o **65º** (`d7791a28-1e22-4d94-aa40-ffb2256194e8`): `npx wrangler rollback d7791a28-1e22-4d94-aa40-ffb2256194e8 --name sistrama`
2. `850000_down` → `840000_down` → `830000_down` → `820000_down` → `810000_down` → `800000_down`

> **Regras de segurança:** `*_down_drop.sql` **nunca** rodam pelo kit (colunas e gatilhos aditivos ficam inertes e nenhum dado gravado é apagado); a `810000_down` recusa enquanto alguma loja usar `'fornecedor'` em `tenant_config.sku_config->'partes'`.

---

## === PARTE TÉCNICA ===

### Ordem única de IDA
`800000` *(horário calmo)* → `810000` → `820000` *(horário calmo)* → `830000` → `840000` *(horário calmo)* → `850000` → **SITE**.

### Comandos na pasta do kit
```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-c/savepoints/deploy-c/kit"
./passo0.sh                                            # 1. Conferência só leitura (tem de terminar em VEREDITO ok, PRE-IDA)
./backup.sh                                            # 2. Backup completo (pg_dump PG 17 + verificação inteira)
./ida.sh                                               # 3. Ida do banco (6 passos; termina em POS-IDA)
./portao-site.sh                                       # 4. Portão do site (cópia limpa ~/deploy-build/deploy-c)
( cd ~/deploy-build/deploy-c && npx wrangler deploy )  # 5. Publicar (com liberação do dono) — anotar Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>    # 6. Conferir site no ar e gravar marcador SITE-NO-AR
```
**Volta de emergência:** `./volta.sh` (Version ID do 65º = `d7791a28-1e22-4d94-aa40-ffb2256194e8`).
**Ensaio local:** qualquer script aceita `--local-copia <nome_do_banco>` (ex.: `./passo0.sh --local-copia ensaioc`, `./ida.sh --local-copia ensaioc --so-passo0`), ou os ganchos explícitos `KIT_ENSAIO=1`.
**Repin (após qualquer mudança revisada):** `./repin.sh` e commitar apenas `pins.txt`.
