# Importar — Fase C: Shooting por cor na reimportação — Design

**Data:** 30/nov/2026 · **Tela:** Cadastro › Importar Dados · **Branch:** worktree `exportar-editavel` (feature/plan-tecido-a1)
**Tipo:** front puro (sem migration — a RPC `shooting_definir` já existe). Risco BAIXO. Fase C da série (Tecido 1 ficou de fora — decisão do dono).

## 1. Problema / objetivo
A planilha do Exportar traz, por cor, "Shooting" (foto Sim/Não) e "Data de shooting". Hoje, ao reimportar (Fase B), esses campos caem em "não alterável". O dono quer que a reimportação GRAVE o shooting por cor nos itens que já têm Controle de Qualidade, e AVISE nos que não têm.

## 2. Decisões do dono (travadas)
1. Importar shooting (foto + data, por cor) onde há CQ; item sem CQ → não grava, avisa "shooting ignorado: sem Controle de Qualidade" (no relato e na planilha de fora).
2. **Tecido 1 fica FORA** (é BOM, só modelo interno, sem RPC simples, colide com "importação não mexe em BOM de modelo existente"). Segue só-leitura no Export; edita-se no Desenvolvimento.

## 3. Fatos (do mapeamento)
- Escrita: RPC `shooting_definir(_modelo_id uuid, _por_variante jsonb={"<ordem>":{"foto":bool,"data":"yyyy-mm-dd"|null}})` — já no ar (migration `20261216160000`). Gate `_seg_exige_pagina('criacao_planejamento','producao_lancamentos')` (quem edita Planejamento OU Lançamentos; admin fura). Merge estado-completo por cor; `FOR UPDATE`; tenant por `get_user_tenant_id`. Erros ASCII: `sem_cq` (não cria CQ), `nao_encontrado_nesta_loja`, `data_invalida`, `por_variante_invalido`.
- ⚠️ CQ só existe após CAD/recebimento. Item NOVO da importação não tem CQ → `sem_cq`. Logo shooting via importação SÓ atualiza item já com CQ.
- A RPC indexa por `ordem` da variante (não por cor). O Export já emite `_variante_ordem` por linha de cor (atalho: a planilha reimportada carrega a ordem de volta). As colunas do Export: "Shooting" (`shooting_status` Sim/Não) e "Data de shooting" (`shooting_data` ISO), nível cor, com `_cq_id`/`_variante_ordem` reservados.

## 4. Design (front)
### 4.1 Adapter / descritor
- No `export-adapter.ts`: as colunas "Shooting" e "Data de shooting" (hoje em `_exportSoLeitura`) passam a ser capturadas POR COR, junto com `_variante_ordem` (que o adapter já tem da linha de cor do Export). Monta, por entidade de produto, um mapa `shootingPorCor: { ordem: { foto: bool, data: string|null } }` só com as cores presentes.
- "Shooting" Sim/Não → `foto` bool; "Data de shooting" dd/mm/aaaa (ou ISO) → `data` ISO (ou null se vazio). (Reusar a conversão de data já usada.)
- Isso só se aplica ao **formato Export** (a planilha-template não tem essas colunas por cor hoje — fora de escopo; se quiser no template, é extensão futura).

### 4.2 Envio (canal shooting, separado do `_cabecalho`)
- O shooting NÃO vai no `_cabecalho` da `importar_produto_linha` (não é campo de `modelos`/produto). É um 2º canal, como a Visão Geral já faz: depois de gravar o produto/card (ou mesmo para item que casa), chamar `shooting_definir(modelo_id, shootingPorCor)` por entidade que tenha shooting na planilha.
- `modelo_id` = o do card (do `ItemCadastro` do alvo, ou do produto recém-criado). A `ordem` vem do `_variante_ordem` da planilha (reimportação do Export) — não precisa recomputar cor→ordem.
- Resultado por entidade: sucesso (N cores) / `sem_cq` (avisa) / outro erro ASCII (avisa). Entra no relato e, se não gravou, o motivo entra na planilha de fora como "shooting ignorado: <motivo>".

### 4.3 Comparação / tela
- A comparação antes→depois (Fase B) ganha os campos de shooting por cor quando o item casa e tem CQ: mostrar, por cor, "Shooting: Não → Sim", "Data de shooting: — → 05/12/2026". Item sem CQ: shooting aparece como "não alterável (sem Controle de Qualidade)".
- Só para itens que casam (existe/complementar) — item novo não tem CQ, então shooting não grava (aparece como ignorado).

### 4.4 Decisão de ENVIAR (só o que muda)
- Como na Fase B, só enviar ao `shooting_definir` as cores cujo foto/data DIFEREM do atual do CQ (evita bump à toa). O `shooting_variantes` atual pode vir do `_cq_id` (a reimportação tem a ordem; o atual precisa ser lido — ver 4.5).

### 4.5 Ler o shooting atual (para o diff e o "só o que muda")
- `analisarBanco` do produto passa a carregar, junto, o `shooting_variantes` atual do CQ do card (1 leitura em lote de `controle_qualidade` por `cad.modelo_id`, como o Export faz). Sem CQ → ausente (→ item "sem CQ"). Isso alimenta o `de` da comparação e o "só envia o que muda".

## 5. Fora de escopo
- Tecido 1 (BOM) — decisão do dono.
- Shooting no formato TEMPLATE (só no formato Export, que traz as colunas por cor com a ordem).
- Criar CQ na importação (nunca — item sem CQ só avisa).

## 6. Verificação
- Unit: adapter captura shooting por cor + `_variante_ordem`; o envio monta `shootingPorCor`; só cores que mudam vão; data dd/mm↔ISO.
- Integração (cópia): reimportar Export de um produto COM CQ → `shooting_definir` grava foto+data por cor (casando pela ordem); produto SEM CQ → `sem_cq`, nada grava, aviso; reimportar sem editar → nada muda.
- Prévia 5191: exportar com Shooting/Data → editar → reimportar → ver no diff e no relato; item sem CQ avisado.
- Deploy: SÓ FRONT (sem migration). Vai no mesmo lote (ou depois).
