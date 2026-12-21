# DEPLOY D — Kit de Deploy (molde endurecido do Deploy B / Deploy C)

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **66º Deploy (Deploy C)** (`e40f8812-a084-491b-9253-6a090e38b366`, commit `6e1760f3`, com `800000..850000` ativas e `690000` LIGADA) tem de estar no ar. Se faltar qualquer parte do 66º, o `./passo0.sh` **PARA**.

## O que entra no Deploy D (6 itens)
0. **Códigos SKU automáticos de 2 caracteres + unicidade nos 3 cadastros (`920000`):** geração automática na sequência `00..99 → A0..Z9 → AA..ZZ → 0A..9Z` (1.296 combinações, sem pular zero) para **Fornecedor** e **Cor apelido** (máx. 2 caracteres nos novos/alterados; legados de 3 caracteres preservados sem travar edição de outros campos). Bloqueia duplicidade por loja indicando quem já usa o código nos 3 cadastros (**Fornecedor**, **Cor apelido** e **Cor base** manual). **Sem** botão de reorganizar/regerar e **sem** preenchimento automático de registros antigos.
1. **Exportar Tecido "Base plana" + filtro por Entrada (`900000`):** nível `Base plana` (1 linha por variante × OC, sem linha pai/subtotal/total, cadastro completo repetido em cada linha, Recebido/A receber/Cancelado/CQ por pedido, sem colunas de estoque físico) + filtro por **Entrada** (exclusivo da Base plana).
2. **Nome padronizado dos arquivos exportados (E6, só site):** `<tipo>-AAAAMMDD-HHMM.<ext>` (fuso da loja) em todos os downloads do sistema.
3. **Requisitos dos comprados (PA/PI) com todos os campos do Sheet (`910000`):** 23 novas condições (total de 61) configuráveis em Configurações › Kanban; campos impossíveis para PA/PI (7 chaves) aparecem como "não se aplica" na tela e passam automaticamente no banco para produtos comprados (`revenda` / `importado`).
4. **Tempo por etapa e Movimentações no Exportar Produtos (E3, `930000`):** nível `Movimentações` (1 linha por passagem do card pela etapa, dias corridos contando até o momento na etapa atual, quem moveu via auditoria, tipo manual/automático) + resumo no nível Produto (`Tempo total nas etapas (dias)` e `Qtd. movimentações`).
5. **SLA por etapa × produto no Dashboard › Leadtime + Excel (E2, só site):** reaproveita os dias ideais já configurados em Config da Loja › Leadtime (+ SLA da Subcategoria 1 na etapa Serviço), tabela por produto × etapa em dias corridos com destaque de atraso, bloco de resumo/média destacando etapas com maior desvio e botão **Exportar Excel** (`leadtime-sla-AAAAMMDD-HHMM.xlsx`, 2 abas).

## Para o dono — o que vai acontecer (em palavras simples)

1. **Passo 0 (`./passo0.sh`):** só leitura (`BEGIN TRANSACTION READ ONLY`). Confere que o 66º está inteiro e valida todos os md5s vivos das funções alteradas, novas funções e 16 gatilhos (`910000` + `920000`). Qualquer divergência = **PARE**.
2. **Backup completo (`./backup.sh`):** `pg_dump` PG 17 (Docker) dos schemas `public` + `auth`, com sumário, leitura inteira, tamanho e sha256 gravados no marcador `OK-COMPLETO` (exigido pela ida por 6 h).
3. **Ida do banco (`./ida.sh`):** 4 passos pequenos na ordem fixa (`900000 → 910000 → 920000 → 930000`), cada um pede **SIM** (com nova tentativa automática até 3× em `55P03`/`40P01`). Sem backfill e sem chave pós-site.
4. **Portão e publicação do site (`./portao-site.sh` → `wrangler deploy` → `./portao-site.sh --no-ar --versao <ID>`):** build em cópia limpa `~/deploy-build/deploy-d` (não mexe na prévia `5190`), exige versão ativa = **66º `e40f8812-a084-491b-9253-6a090e38b366`**, confere `/assets/…` com `grep -aEo` após subir e grava o marcador `site-no-ar-conferido.txt`.

### Como voltar atrás (`./volta.sh`)
Ordem fixa (LIFO), retomável:
1. **Volta o site no Cloudflare** para o **66º** (`e40f8812-a084-491b-9253-6a090e38b366`): `npx wrangler rollback e40f8812-a084-491b-9253-6a090e38b366 --name sistrama`
2. `930000_down` → `920000_down` → `910000_down` → `900000_down`

> **Regras de segurança:** `*_down_drop.sql` **nunca** rodam pelo kit (gatilhos aditivos das `910000` e `920000` ficam neutralizados e nenhum dado gravado é apagado).

---

## === PARTE TÉCNICA ===

### Ordem única de IDA
`900000` *(só catálogo)* → `910000` *(horário calmo — 13 gatilhos)* → `920000` *(horário calmo — 3 gatilhos)* → `930000` *(só catálogo)* → **SITE**.

### Comandos na pasta do kit
```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-d/savepoints/deploy-d/kit"
./passo0.sh                                            # 1. Conferência só leitura (tem de terminar em VEREDITO ok, PRE-IDA)
./backup.sh                                            # 2. Backup completo (pg_dump PG 17 + verificação inteira)
./ida.sh                                               # 3. Ida do banco (4 passos; termina em POS-IDA)
./portao-site.sh                                       # 4. Portão do site (cópia limpa ~/deploy-build/deploy-d)
( cd ~/deploy-build/deploy-d && npx wrangler deploy )  # 5. Publicar (com liberação do dono) — anotar Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>    # 6. Conferir site no ar e gravar marcador SITE-NO-AR
```
**Volta de emergência:** `./volta.sh` (Version ID do 66º = `e40f8812-a084-491b-9253-6a090e38b366`).
**Ensaio local:** qualquer script aceita `--local-copia <nome_do_banco>` (ex.: `./passo0.sh --local-copia ensaiod`, `./ida.sh --local-copia ensaiod --so-passo0`), ou os ganchos explícitos `KIT_ENSAIO=1`.
**Repin (após qualquer mudança revisada):** `./repin.sh` e commitar apenas `pins.txt`.
