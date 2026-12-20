# DEPLOY B — Auditoria Global + Baixa ao Salvar a Explosão — Kit de Deploy

> **Pré-requisito obrigatório:** o **64º Deploy** (`savepoints/deploy-64-loss-lacrado-corvo/kit/`, incluindo a `520000` e a `450000`) **precisa já estar em produção** antes deste kit rodar. Nunca misturar o 64º e o Deploy B no mesmo passo.

## Para o dono — o que vai acontecer (em palavras simples)

1. **Passo 0 (só leitura):** o kit confere se ninguém recebeu a permissão `auditoria` antes da hora, mostra o tamanho atual da `audit_log` e lista os produtos já enviados ao corte cuja baixa atual não bate com a metragem (para você já saber quais ganharão o aviso amarelo "Baixa diferente da metragem" — nada é corrigido sozinho).
2. **Backup completo** antes de tocar no banco.
3. **Banco antes do site (10 passos pequenos):** `600000` a `700000` (exceto a `690000`, que só liga depois do site novo no ar). A ordem coloca a `650000` (máscara de custo e leitura) **antes** da `630000`/`640000` (novos gatilhos de preço/custo), garantindo proteção desde o primeiro registro novo.
4. **Preencher o passado em lotes** (`_audit_passado_rodar(2000)`): preenche verbo, produto e origem nas linhas antigas da Auditoria sem alterar os dados antigos e sem travar tabela.
5. **Subir o site novo** (`wrangler deploy`, a partir de uma cópia limpa da branch `deploy-b/auditoria-e-baixa`).
6. **Ligar a trava final (`./liga690.sh`):** só depois de conferir o site novo no ar. A partir daí, ações críticas vindas do servidor exigem o cabeçalho do autor (`_audit_exige_ator() = true`).

### O que a equipe percebe depois do Deploy B
- **Auditoria global (`/admin/auditoria`):** nova tela com lupa única, filtros por Pessoa (inclui removidas e "Sistema"), Ação, Área, Período e Loja (super admin), agrupamento por clique, ficha do excluído, atalhos ("ver tudo deste produto / desta pessoa neste dia") e Exportar Excel (até 5.000 linhas, registrando a própria exportação).
- **Permissão "Ver Auditoria":** continua restrita a super admin e admin da loja; o super admin pode liberar para outros usuários da loja. Quem não pode ver custos enxerga quem fez e quando, mas os valores de dinheiro ficam ocultos ("sem permissão para ver valores").
- **Ações críticas protegidas:** pagar/despagar parcela, alterar baixa de estoque, fechar/reabrir custo/preço/lacrado e mexer em usuários/permissões não concluem se o registro da Auditoria falhar.
- **Explosão depois de enviada:** ao clicar em **Salvar** com mudança em tecido, aviamento ou insumo, abre a janela **"Isto muda a baixa de estoque"** listando cada mudança e avisos pós-corte; ao confirmar, refaz a baixa sem somar e registra na Auditoria. Produtos antigos com divergência mostram o aviso **"Baixa diferente da metragem"** com botão **"Reenviar para PCP"**.

### Como voltar atrás (`./volta.sh`)
Ordem fixa (LIFO):
1. `690000_down` (desliga a exigência do cabeçalho do autor)
2. **Voltar o site no Cloudflare** para o Version ID do 64º Deploy
3. `700000_down` → `680000_down` → `670000_down` → `660000_down` → `640000_down` → `630000_down` → `650000_down` → `620000_down` → `610000_down`

> **Regras de segurança da volta:**
> - A **`600000` NÃO é desfeita** (Decisão D2: protege a chave `auditoria` e é inerte para o site do 64º).
> - Os arquivos `*_down_drop.sql` **nunca rodam automaticamente** (colunas/tabelas/gatilhos novos ficam inertes; remoção definitiva só por decisão explícita do dono em horário calmo).
> - Linhas já gravadas em `audit_log` nunca são apagadas.

---

## === PARTE TÉCNICA ===

### Ordem única de IDA (validada em ensaio completo ida → volta → re-ida)

| # | Chave | Arquivo | Tipo / Trava |
|---|---|---|---|
| 1 | `600000` | `20261231600000_auditoria_permissao_guarda.sql` | Só catálogo (protege chave `auditoria`) |
| 2 | `610000` | `20261231610000_auditoria_base.sql` | **Horário calmo** (`ALTER TABLE audit_log ADD COLUMN` nulo + `audit_falhas`, `lock_timeout 1500ms`) |
| 3 | `620000` | `20261231620000_auditoria_gravadores.sql` | Só catálogo (`fn_audit`, `_audit_evento_secao`) |
| 4 | `650000` | `20261231650000_auditoria_leitura.sql` | Só catálogo + `pg_trgm` (leitura + máscara antes dos gatilhos novos) |
| 5 | `630000` | `20261231630000_auditoria_gatilhos.sql` | **Horário calmo** (gatilhos nas tabelas novas, `lock_timeout 1500ms`) |
| 6 | `640000` | `20261231640000_auditoria_acoes.sql` | Só catálogo (ações com verbo + seções) |
| 7 | `660000` | `20261231660000_auditoria_indices.sql` | **Fora de transação** (`CREATE INDEX CONCURRENTLY`) |
| 8 | `670000` | `20261231670000_auditoria_passado.sql` | Só catálogo (`_audit_passado_rodar`) |
| 9 | `680000` | `20261231680000_admin_trocar_acesso.sql` | Só catálogo (troca de acesso de admin) |
| 10 | `700000` | `20261231700000_explosao_baixa_ao_salvar.sql` | Só catálogo (`salvar_explosao` + `explosao_baixa_divergencias`) |
| — | **PASSADO** | `SELECT public._audit_passado_rodar(2000);` (em loop até `faltam = 0`) | Lotes sem trava (`SKIP LOCKED`) |
| — | **SITE** | Build em cópia limpa + `npx wrangler deploy` | Somente após os 10 passos acima |
| 11 | `690000` | `20261231690000_auditoria_exige_ator.sql` (`./liga690.sh`) | Só catálogo — **SÓ depois do site novo conferido no ar** |

### Credenciais
- Produção: lê **exclusivamente** `$HOME/.sistrama/producao-db-url` (exige permissão `600`; recusa `/tmp/dburl.txt`).
- Ensaio local: `./ida.sh --local-copia <nome_do_banco>` (ex.: `--local-copia deployb5`), rodando contra `127.0.0.1:54422`.
