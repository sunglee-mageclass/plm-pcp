# Exportar dados › Produto — campos do FLUXO completo — Design

**Data:** 25/nov/2026 · **Frente:** aba lateral "Exportar dados", tipo Produto · **Branch:** `feature/plan-tecido-a1`
**Tipo:** arquitetural (banco: redefine a RPC `exportar_produtos`/`_exportar_produtos_core` + front: catálogo de campos).
**Base:** Exportar dados por TIPO já NO AR (40º deploy); RPC viva em `supabase/migrations/20261122100000_exportar_dados.sql`.

## 1. Problema e objetivo
O Exportar dados › Produto exporta hoje só **cadastro** (identidade, preço, cor/tamanho, taxonomia, SEO) — 27 campos em
`src/lib/integracao/campos-export.ts`. O dono quer o **fluxo inteiro** do produto no mesmo CSV/XLSX: quais serviços estão em uso,
preço e status de cada serviço, etapa do kanban, se foi lançado, datas do fluxo, CQ/direcionamento e custo previsto/real.
Sucesso = o gestor baixa uma planilha que descreve o produto do planejamento à produção, sem multiplicar linhas de forma confusa.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Serviços = colunas-resumo achatadas** por produto (NÃO expande em 1 linha por serviço). Mantém 1 linha por produto/cor/tamanho (níveis 1/2/3 atuais). |
| 2 | Incluir os 4 grupos: **Serviços**, **Fluxo/kanban**, **Datas do fluxo**, **Custo (previsto/real)**. |
| 3 | **Status dos serviços**: resumo por produto + detalhe por serviço (nomes, fornecedor, status por serviço, status geral, total R$). |
| 4 | **Máscara de custo**: na export, quem NÃO tem permissão de ver custos NÃO vê NENHUM campo de custo — os NOVOS (preço serviço, custo previsto/real, MO) **E o `preco_custo` que já existe**. Muda (de propósito) o comportamento do `preco_custo` atual, para coerência. |
| 5 | Todos os campos novos são `soVariante:false` (saem na linha do pai, herdam nas filhas — como grupo/categoria). |

## 3. O que já existe e é REUSADO
- **RPC:** `_exportar_produtos_core(_tenant,_colecao,_subcolecao,_campos,_niveis,_limite)` (`20261122100000_exportar_dados.sql`):
  catálogo (whitelist) + CASE por chave no "pai" + loops de variante (níveis 2/3). Adicionar campo = acrescentar a chave no
  catálogo + um `WHEN 'chave' THEN …` no CASE do pai (+ pré-carga em lote quando 1:N). Assinatura NÃO muda → grants intactos.
- **Serviços:** `modelo_servico_mo` (`categoria_terceirizado_id`, `valor`, `aprovado` null/true/false, `motivo_reprovacao`,
  `empresa_id`). Nome do serviço via `categorias_terceirizado.nome` (NULL → "Geral (legado)"); fornecedor via
  `empresas.nome_fantasia`. Status geral derivado já existe em `_modelo_mo_resumo_core` (sem_servico/pendente/reprovada/aprovada).
- **Etapa do kanban:** a lógica canônica (rótulo da etapa pelo board da loja, `tenant_config`) já está em
  `_relatorio_dim_sql('etapa_kanban')` (`20261125105000_relatorio_personalizavel.sql`). Espelhar essa expressão (NÃO reinventar).
  Lançado = `modelos.lancado`; Planejamento quando `ordem_criacao_enviada` é falso.
- **Custo:** `_custo_unitario_modelos_core(ids)` — a RPC já pré-carrega para `preco_custo` (`v_custos`); reusar para
  `custo_previsto`/`custo_real`. MO total via `modelo_mo_resumo`/Σ `modelo_servico_mo.valor`.
- **CQ/Direcionamento:** `controle_qualidade` (status Pré/Pós) + `_cq_liberado`; `cad.direcionamento_status`.
- **Datas:** `modelos.data_desenho_tecnico`, `data_piloto*`, `data_aprovacao`, `data_lancamento` (campos já existentes do card).
- **Máscara:** `_pode_ver_custos()` (o helper canônico; admin fura custo). Hoje o export NÃO o usa (decisão antiga); a decisão 4
  passa a usá-lo para os campos de custo.
- **Front:** `CAMPOS_EXPORT` (array; ordem = ordem das colunas; `KEYS_VALIDAS`/`CAMPO_EXPORT_BY_KEY`/`POSICAO` derivados). O driver
  `drivers/produto.tsx` manda `_campos` cru — não tem lógica por campo; só expõe o catálogo. Adicionar campo no front = +1 objeto no array.

## 4. Campos novos (chaves, rótulos, fonte)
Ordem no arquivo: logo DEPOIS dos campos atuais, agrupados. `soVariante:false` em todos.

### 4a. Serviços (achatado; sep. `"; "`, ordenado por nome; vazio → null)
| key | rótulo | fonte / valor |
|-----|--------|---------------|
| `servicos` | Serviços | `string_agg(ct.nome, '; ')` de `modelo_servico_mo`+`categorias_terceirizado` (NULL→"Geral (legado)") |
| `servicos_fornecedores` | Serviços e fornecedores | `string_agg(ct.nome || ': ' || coalesce(e.nome_fantasia,'—'), '; ')` |
| `servicos_status` | Status por serviço | `string_agg(ct.nome || ': ' || <aprovado→texto>, '; ')` (aprovado/pendente/reprovado) |
| `servico_status_geral` | Status geral dos serviços | `_modelo_mo_resumo_core` estado: sem serviço/pendente/reprovada/aprovada |
| `servicos_total` | Total serviços (R$) | Σ `modelo_servico_mo.valor` · **CUSTO → mascarado** |

### 4b. Fluxo / kanban
| key | rótulo | fonte |
|-----|--------|-------|
| `status_kanban` | Etapa (kanban) | espelho de `_relatorio_dim_sql('etapa_kanban')` (rótulo pelo board da loja; Lançado/Planejamento) |
| `lancado` | Lançado | `modelos.lancado` → "Sim"/"Não" |
| `status_cq` | Status CQ | Pré/Pós de `controle_qualidade` (ex.: "Pré: confirmado; Pós: pendente"; "sem acabamento" quando `cad.sem_acabamento`) |
| `direcionamento` | Direcionamento | `cad.direcionamento_status` → "separado"/"pendente"/vazio |

### 4c. Datas do fluxo (dd/mm/aaaa no fuso da loja; vazio honesto)
| key | rótulo | fonte |
|-----|--------|-------|
| `data_desenho_tecnico` | Data do desenho técnico | `modelos.data_desenho_tecnico` |
| `data_piloto` | Data do piloto | `modelos.data_piloto1` (1º preenchido) |
| `data_aprovacao` | Data de aprovação | `modelos.data_aprovacao` |
| `data_lancamento` | Data de lançamento | `modelos.data_lancamento` |

### 4d. Custo (TODOS mascarados por `_pode_ver_custos()` — decisão 4)
| key | rótulo | fonte |
|-----|--------|-------|
| `custo_previsto` | Custo previsto (peça) | `_custo_unitario_modelos_core` previsto |
| `custo_real` | Custo real (peça) | `_custo_unitario_modelos_core` real |
| `mao_obra_total` | Mão de obra total | Σ `modelo_servico_mo.valor` aprovado (ou `modelo_mo_resumo.total`) |
| `preco_custo` (EXISTENTE) | Preço de custo | passa a ser mascarado também (decisão 4) |

## 5. Banco — nova migration `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- **CREATE OR REPLACE `_exportar_produtos_core`** (assinatura IDÊNTICA — `_tenant,_colecao,_subcolecao,_campos,_niveis,_limite`;
  grants/REVOKE intactos, pós-condição IDOR mantida):
  - Acrescenta as chaves novas ao `v_catalogo` (whitelist).
  - **Pré-carga em lote** (1:N e custo), ANTES do loop, só quando a chave correspondente está em `_campos`:
    - serviços: 1 jsonb por `modelo_id` com `{servicos, fornecedores, status_por, status_geral, total}` — 1 agregação sobre
      `modelo_servico_mo` + joins, por todos os `v_ids` (como o `v_custos` já faz p/ custo).
    - custo: reusa `v_custos := _custo_unitario_modelos_core(v_ids)` (já existe); MO do resumo.
    - etapa kanban: carrega o board da loja 1× (de `tenant_config`) e deriva o rótulo por modelo (espelho do `_relatorio_dim_sql`).
    - CQ/direcionamento/datas: colunas do próprio `modelos`/`controle_qualidade`/`cad` no join base (ou pré-carga leve).
  - **CASE do pai:** +1 `WHEN 'chave' THEN to_jsonb(<valor já pronto da pré-carga>)` por campo.
  - **Máscara:** `v_pode_custo := public._pode_ver_custos();` no início; para TODA chave de custo
    (`servicos_total`,`custo_previsto`,`custo_real`,`mao_obra_total`,`preco_custo`), o `WHEN` devolve `null` quando `NOT v_pode_custo`.
  - Teto/segurança: igual ao de hoje (sem teto de linhas novo; portão `_integracao_exige` no wrapper; `_core` REVOKE dos 3).
- **Rollback** `supabase/rollback/20261213100000_..._down.sql`: CREATE OR REPLACE devolvendo o corpo EXATO da 20261122100000
  (incl. `preco_custo` SEM máscara). Guarda md5 do corpo vivo antes/depois (gerador sobre `pg_get_functiondef`).
- **Só catálogo** (CREATE OR REPLACE de função): NÃO prende auth/storage; `lock_timeout` defensivo. Banco ANTES do site.

## 6. Front
- `src/lib/integracao/campos-export.ts`: +16 objetos `{key, rotulo, soVariante:false}` (4a+4b+4c+4d-novos) na ordem dos grupos,
  depois dos 27 atuais. `preco_custo` continua onde está (só muda a máscara, no banco). `KEYS_VALIDAS`/`POSICAO` derivam sozinhos.
- `drivers/produto.tsx`: nenhuma mudança de lógica (manda `_campos` cru); as novas keys passam a aparecer no seletor de campos.
- **Agrupamento visual (opcional, se o seletor suportar):** se o `ExportarDadosPage`/driver hoje lista campos chapado, manter
  chapado (ordem do array já agrupa). Se já houver grupos, encaixar nos grupos "Serviços"/"Fluxo"/"Datas"/"Custo". (decidir no plano
  olhando o componente do seletor — não inventar grupo se não existir.)

## 7. Segurança / limites
- Injeção: nenhuma string do cliente entra no SQL — `_campos` continua validado por whitelist (`v_catalogo`); valores por
  agregação/`to_jsonb`. Multi-tenant: todas as pré-cargas filtram por `_tenant`/loja do modelo (IDOR fechado como hoje).
- Máscara de custo no SERVIDOR (`_pode_ver_custos`), nunca só na tela — espelha a invariante #12 do projeto.
- Serviços 1:N achatados: 1 agregação por lote de `v_ids` (custo O(n) como o custo já é); sem 4º eixo de expansão (decisão 1).

## 8. Verificação
- **Integração (cópia local 54422, txn revertida):** `exportar_produtos` com os campos novos devolve as colunas certas;
  serviços achatados corretos (nomes/status/total); `status_kanban` = rótulo do board; custo MASCARADO (`null`) quando o usuário
  não vê custos e PREENCHIDO quando vê (inclusive `preco_custo` agora mascarado); multi-tenant (id de outra loja não vaza);
  campo inválido → `exportar_campo_invalido`.
- **Unit:** `campos-export.ts` ganha os campos (contagem/ordem); nenhum consumidor quebra.
- **Front:** build + tsc; prévia 5190 — marcar os campos novos, baixar CSV/XLSX, conferir as colunas; testar como usuário SEM
  permissão de custos (campos de custo vazios).
- **Deploy:** banco ANTES do site; `vite build` antes do `wrangler deploy`. Pode ir em LOTE com a frente do relatório composto
  (ambas em `feature/plan-tecido-a1`) OU sozinha — decidir no plano/deploy.

## 9. Entregas / fora de escopo
- **Esta entrega:** os 16 campos novos + máscara de custo coerente. Serviços achatados.
- **Fora (futuro):** nível "1 linha por serviço" (4º eixo de expansão — descartado agora, decisão 1); lead time por etapa em dias
  (existe no motor do relatório, não no export); datas de CQ/direcionamento individuais.

## 10. Riscos / limites aceitos
- Mudar a máscara do `preco_custo` atual altera levemente um campo já no ar (decisão 4, consciente) — quem exporta sem permissão
  de custos deixa de ver o preço de custo que via antes.
- Serviços achatados num texto podem ficar longos para produtos com muitos serviços (aceitável; é resumo).
- `status_kanban` espelha a regra do relatório; se o board da loja mudar, o rótulo acompanha (lido de `tenant_config`).
