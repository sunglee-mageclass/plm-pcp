# DEPLOY DO LOTE — 09/dez (Direcionamento rework + distribuir sem card + PDF→imagem + CQ do tecido)

Branch `lote/direcionamento-pdf-cq-2026-12-09` (worktree `lote-0912`, `.env` copiado). **Quem publica é o DONO** (nunca o agente).
Prévia 5190 aprovada pelo dono em 09/dez.

## O que sobe
- **Site:** tela do Direcionamento refeita (bloco por cor com proporção no cabeçalho, "Recalcular pelas regras", planejado ao lado de cada célula, "Imprimir Romaneio" ao lado do Salvar, romaneio com destino em 2 linhas); fix "distribuir sem card"; PDF→imagem nos imprimíveis (+ admin `/admin/manutencao-pdf`); CQ do tecido (selo na OC, 3 colunas CQ no Estoque).
- **Banco (3 migrations, todas só FUNÇÕES/colunas aditivas, com guarda md5 e volta):**
  1. `20261223100000_dist_pa_pi` — **idempotente**. É o conserto do incidente do 54º (faltou no kit). Se o hotfix já foi aplicado, o Passo 0 mostra `DEPOIS` e a ida só repassa sem mudar nada.
  2. `20261224200000_cq_tecido_estoque_buckets` — DROP+CREATE de `_estoque_tecido_core` e `estoque_tecido()` (3 colunas novas de metros por CQ; nada existente muda — a pós-condição compara antes/depois em TODAS as lojas).
  3. `20261225100000_direcionamento_plano_comprado` — `_direcionamento_plano_modelo_core` passa a dar o plano também do produto comprado (revenda/importado).
- **Fora do lote (já no ar):** reforma do Direcionamento `20261224100000..140000` (54º) e markup `20261222*` (51º) — o Passo 0 só confirma que estão lá. O bloco **G** do Passo 0 sonda por EXISTÊNCIA os objetos que cada migration de `20261215` a `20261223` CRIA (coluna/tabela/função nova; 39 de 41 migrations, 117 objetos) e o **G2** sonda os 10 gatilhos das 2 migrations só-gatilho do fechamento. Isso pega "migration inteira faltando" (o erro do 54º); NÃO prova texto novo de funções que a migration só substitui (`CREATE OR REPLACE`). Base provada: o 54º saiu do HEAD `76231228`, ancestral deste lote.
- ⚠️ **Preço do conjunto (`20261219140000/150000/160000`) está ARQUIVADO por decisão do dono (03/dez) e NÃO entra no kit.** O bloco G vai mostrá-las como ausentes: é esperado. Mas o front (`ProdutoRelacionadoSetor`, coluna de conjunto no Exportar) já está no código do 54º — ver aviso no painel.

## Ordem (banco ANTES do site)
1. Backup de produção (padrão da casa).
2. `psql "$(cat /tmp/dburl.txt)" -f passo0-lote.sql` (**só leitura — pode rodar HOJE, antes da janela**) → conferir: A e B "esperado"; C/D/E sem `INESPERADO`; G com TOTAL de 4 ausentes (só as 2 linhas do conjunto) e G2 com 10/10 presentes; F sem transação longa. **Qualquer INESPERADO ou ausência fora do esperado = PARE e avise.**
1b. `cd` para a pasta do kit (`savepoints/deploy-lote-2026-12-09/kit`) e rode `./backup-antes.sh`.
3. `./ida-lote.sh` (horário calmo; pede SIM). 55P03/40P01 = nada mudou naquela migration → rode de novo.
4. `./portao-site.sh` (build limpo + mede o Worker + `wrangler deploy --dry-run`; PARA se passar de 2900 KiB). O número que vale é a linha `gzip:` do `wrangler deploy --dry-run` (comparar com 3072); o KiB do script é só uma estimativa. Esperado ≈ **2505 KiB gzip** (limite do plano Free 3072; último deploy 2499).
5. Volte à RAIZ da worktree (`cd ../../..`) e `npx wrangler deploy` (só o dono). Anotar o **Version ID** novo e o antigo (rollback = Version ID no painel Cloudflare).
6. Conferir: Direcionamento de um produto (célula com número pequeno à esquerda; "Recalcular pelas regras"; Imprimir Romaneio), Estoque de tecido (colunas CQ), uma OC de tecido recebida (selo CQ), Produto Acabado carrega.

## Volta (LIFO)
SITE primeiro (Version ID anterior no painel) → `./volta-lote.sh` (desfaz plano do comprado e CQ do tecido; NÃO desfaz `dist_pa_pi`, pois o site do 54º lê a coluna).

## Avisos ao dono
- ~1,08 M m de tecido da Ave Rara aparecem como **"CQ Pendente"** (legado sem `cq_ok`) — não é bug; é o estado real do dado.
- A coluna "CQ" da OC de tecido não depende de migration; as 3 colunas de metros do Estoque dependem da `20261224200000`.
- O romaneio impresso agora mostra a proporção "recebido → lido" por cor e o destino sempre em 2 linhas (conferir uma impressão).
- No celular o botão Imprimir Romaneio segue oculto (só desktop).
- A 5190 usa o Supabase de **produção**: Salvar/Confirmar na prévia gravam de verdade.

## Provas feitas (09/dez, cópia local)
- Passo 0 roda limpo (sintaxe) e reconhece ANTES/DEPOIS; ida repetida = idempotente; ciclo `_down` → ida volta aos md5 esperados (CQ 9140c253→f0090afb; comprado f7d64d00→274161a5).
- Build limpo: Worker 2505 KiB gzip (pdf.js fora do bundle do servidor). tsc limpo. Vitest unit: só as 26 falhas pré-existentes (idênticas à base).
- ⚠️ O md5 ANTES do `_direcionamento_plano_modelo_core` (f7d64d00) vem da cópia local; se a produção diferir, a guarda aborta SEM mudar nada e o Passo 0 mostra `INESPERADO`.

> Não use o README do kit do hotfix antigo (`hotfix-dist-pa-pi-2026-12-08`): ele cita md5 velhos de antes da regeração. Vale só este kit.
