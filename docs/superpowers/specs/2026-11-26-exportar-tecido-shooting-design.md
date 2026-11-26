# Exportar / Visão Geral — Tecido + Shooting (status e data) — Design (Fase 1)

**Data:** 26/nov/2026 · **Frente:** 3 colunas novas no Exportar/Visão Geral — Tecido, Status do shooting, Data de shooting · **Branch:** `feature/plan-tecido-a1` (worktree `exportar-editavel`)
**Tipo:** arquitetural, RISCO MÉDIO (nova coluna em `modelos`; nova escrita por variante em `controle_qualidade`; agrega leitura no `_core`).
**Base:** frentes do Export já prontas (Visão Geral editável + Grade). Esta soma 3 colunas. Fase 2 (fora desta spec): renomear "Foto"→"Shooting" nas telas + Data de shooting editável no Sheet do Desenvolvimento.

## 1. Problema e objetivo
No Exportar/Visão Geral faltam 3 informações pedidas: (a) o **Tecido** (nome do tecido principal); (b) o **Status do shooting** (a foto, renomeada para "shooting") — hoje só existe como toggle por variante na tela de Lançamentos; (c) a **Data de shooting** — não existe. Sucesso = o gestor vê/edita essas 3 na tabela da Visão Geral (e as vê no Exportar dados), por produto/variante conforme o caso.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Tecido** = nome do Tecido 1 (`modelo_tecidos` tipo 'tecido' numero 1 → `artigos.nome`). Coluna SÓ-LEITURA. Grupo "Taxonomia" (ao lado de "Categoria do Tecido Principal"). |
| 2 | **Status do shooting** = POR VARIANTE (nível Cor), "Sim"/"Não" de `controle_qualidade.fotografado_variantes[variante]`. Aparece só no nível Cor (como a grade). **EDITÁVEL na Visão Geral** (marca/desmarca). |
| 3 | **Data de shooting** = coluna NOVA `modelos.data_shooting date` (por produto). **EDITÁVEL na Visão Geral**; visível no Exportar dados. Editável no Sheet do Desenvolvimento = FASE 2. |
| 4 | "Foto" → "shooting": o rótulo da coluna no Export já nasce "Shooting". O renomeio nas OUTRAS telas (Lançamentos, Sheet) = FASE 2. |
| 5 | Ritmo: FASE 1 = banco + Export/Visão Geral (as 3 colunas, com edição de status e data na Visão Geral). FASE 2 = Sheet do Dev + renomeio. |

## 3. O que já existe e é REUSADO
- **Tecido / extras:** `_integracao_extras(_modelo)` já lê o Tecido 1 para `categoria_tecido` (`20261030110000:218-231`). Acrescentar a chave `tecido` = `artigos.nome` do Tecido 1 (mesmo JOIN, retorna `a.nome`). O `_core` consome extras (`v_precisa_extras`, `WHEN 'categoria_tecido'`) — acrescentar `WHEN 'tecido'`.
- **Status do shooting:** `controle_qualidade.fotografado_variantes` jsonb `{variante_numero: true}` (1 linha de CQ por modelo/cad). A tela de Lançamentos grava via `update controle_qualidade`. A leitura por variante: no nível Cor do `_core`, para cada variante (`variante_ordem`), `fotografado_variantes ->> variante_ordem = 'true'` → "Sim"/"Não".
- **Data de shooting:** coluna NOVA `modelos.data_shooting`. Leitura: campo escalar do produto (nível 1 e repetido nos filhos como os demais escalares). Edição na Visão Geral: entra na LISTA FECHADA de `exportar_salvar_produtos` (escalar `data_shooting`, como os outros campos de produto). `DateField` no front.
- **Edição do status (por variante) na Visão Geral:** escrita NOVA — o cliente NÃO grava `controle_qualidade` direto (travas S3b). Precisa de RPC DEFINER nova (ex. `exportar_salvar_shooting(_itens)`), OU reusar/estender a RPC que a tela de Lançamentos usa. ⚠️ A tela de Lançamentos hoje faz `update controle_qualidade` direto do cliente (tem grant?). Confirmar na implementação: se o cliente já pode gravar `fotografado_variantes` (grant por coluna), a Visão Geral reusa o mesmo caminho; senão, RPC nova. (Ponto de atenção — ver §7.)

## 4. Banco
### 4a. Leitura — nova migration (CREATE OR REPLACE `_core` + `_integracao_extras`)
- `_integracao_extras`: + chave `tecido` = `a.nome` do Tecido 1 (mesmo JOIN de categoria_tecido). Revenda/importado: o tecido do produto-espelho? (hoje categoria_tecido pega do produto; para `tecido` nome, decidir — provável NULL p/ comprado, ou o nome do artigo se houver. Simplificar: só interno tem Tecido 1; comprado = vazio).
- `_core`: aceitar `tecido`, `shooting_status` (por variante, nível Cor) e `data_shooting` (escalar) no `v_catalogo`. `tecido`/`data_shooting` = escalares (nível 1 + repetidos). `shooting_status` = dinâmico no nível Cor: por variante, "Sim"/"Não" de `fotografado_variantes`. Ler `fotografado_variantes` do `controle_qualidade` do modelo (1 leitura por produto, como a grade). md5 muda (guarda + round-trip). NOTIFY pgrst.
### 4b. Coluna nova — migration própria
- `ALTER TABLE modelos ADD COLUMN IF NOT EXISTS data_shooting date;` (aditiva, sem trava longa). Grant de UPDATE ao cliente? NÃO — a edição vai pela RPC `exportar_salvar_produtos` (DEFINER). Acrescentar `data_shooting` à LISTA FECHADA de `exportar_salvar_produtos` (v_txt? é date — tratar como os demais; validar formato).
### 4c. Escrita do status do shooting (por variante)
- Avaliar: RPC nova `exportar_salvar_shooting(_itens jsonb)` `[{modelo_id, variante_numero, fotografado: bool}]` DEFINER, page-guard, grava `controle_qualidade.fotografado_variantes`. OU reusar o caminho da tela de Lançamentos. Decidir na task de banco.

## 5. Front
- `campos-export.ts`: + `{ key:"tecido", rotulo:"Tecido", grupo:"Taxonomia" }`, `{ key:"shooting_status", rotulo:"Shooting (feito?)", grupo:"Shooting" }` (ou grupo novo "Shooting"), `{ key:"data_shooting", rotulo:"Data de shooting", grupo:"Shooting" }`. Só produto.
- `colunas-editaveis.ts`: `tecido` = derivado/só-leitura; `data_shooting` = editável (entrada data); `shooting_status` = editável (por variante, nível Cor) — entrada "sim-não" (checkbox/toggle na célula).
- `PreviaTabela`: render de `data_shooting` = `DateField`; `shooting_status` = célula "Sim/Não" clicável (toggle) na Visão Geral, só-leitura no Export. Tecido = texto.
- Salvar: `data_shooting` entra no canal escalar (`exportar_salvar_produtos`); `shooting_status` no canal novo (ou Lançamentos). Relato somado.

## 6. Verificação
- Integração (cópia local): `_core` devolve `tecido` (nome do Tecido 1), `data_shooting` (escalar), `shooting_status` por variante (Sim/Não de fotografado_variantes); `exportar_salvar_produtos` grava `data_shooting`; escrita do status grava `fotografado_variantes`. Front: as 3 colunas aparecem; data editável; status toggle na Visão Geral; Tecido só-leitura.
- Deploy: banco ANTES do site; lote único.

## 7. Segurança / limites
- `data_shooting` escalar na lista fechada da RPC (DEFINER). Status do shooting: se o cliente não tem grant em `controle_qualidade.fotografado_variantes`, RPC DEFINER nova com page-guard. Tecido = só leitura. Revenda/importado: Tecido provavelmente vazio (sem Tecido 1) — aceitar.

## 8. Fora de escopo (Fase 2)
- Renomear "Foto"→"Shooting" nas telas de Lançamentos e no Sheet (labels de UI).
- Data de shooting editável no Sheet do Desenvolvimento (seção Desenvolvimento, `DateField`).
