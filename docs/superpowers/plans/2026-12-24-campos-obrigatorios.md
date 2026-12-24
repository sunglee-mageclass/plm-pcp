# Campos obrigatórios em 2 níveis — Plano de implementação (Deploy E, item a)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o super admin escolhe quais campos podem ser obrigatórios; a Config da Loja escolhe a coluna do kanban a partir da qual cada um é exigido; dali em diante o banco recusa o Salvar das telas que editam dados do produto enquanto houver campo exigido vazio, o card não avança de coluna (D9), o envio à Explosão e ao PCP confere de novo (D6), e a tela avisa antes.

**Architecture:** a regra mora em funções SQL puras (`_obrig_exigidos`, `_obrig_veredito`, `_obrig_limite_puro`) espelhadas em TypeScript com a mesma fixture. A trava do Salvar tem duas portas: (1) as RPCs de salvar das telas de D5 tiram um "retrato" do card antes de gravar e conferem como **última instrução** (um `RAISE` ali desfaz a chamada inteira); (2) um gatilho por instrução em `modelos`/`produtos_acabados`/`produtos_importados` confere toda gravação **direta** do navegador. Função `SECURITY DEFINER` que não chama o conferente (Lançar, CQ, Mural…) nunca é travada. A saída da coluna (D9) é um **teto de avanço** aplicado em três pontos: na derivação do kanban automático (teto silencioso, nunca erro), no `kanban_mover` e no gatilho das gravações diretas.

**Tech Stack:** Postgres (plpgsql, RLS, gatilho com tabelas de transição), Supabase/PostgREST, React + TanStack Query, Vitest (unit + integração transacional na cópia local).

**Spec:** `docs/superpowers/specs/2026-12-24-campos-obrigatorios-design.md` (D1–D9 e R1–R3 do dono e C1–C14 valem como estão; este plano só resolve a seção 7).

**Revisão:** esta versão responde a `PLM + Criação/estudos/deploy-e/revisao-plano.md` (C-1, C-2, I-1 a I-11, M-1 a M-17) e aplica as decisões do dono de 24/dez (R1, R2, R3 e D9). A lista "achado → onde foi corrigido" está no fim do arquivo.

## Global Constraints

- Trabalhar SÓ em `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e` (branch `deploy-e/integra`). Commit: `git add -- <arquivos> && git commit --only -m "<msg>" -m "Co-Authored-By: <nome do modelo que executa a tarefa> <noreply@anthropic.com>" -- <arquivos>` (o nome vem do aviso de atribuição da sessão de quem executa; nunca copiar o de outra sessão). Nunca `stash`, `add -A`, `reset`, `amend`, `push`.
- Banco: só a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Proibido `/tmp/dburl.txt`, `~/.sistrama/producao-db-url` e o `.env`. Migration aplicada com `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` dentro de transação de teste). Vitest: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <caminho literal>`.
- Toda migration tem cabeçalho (o que faz, guardas, md5 ANTES/DEPOIS, volta) e inverso em `supabase/rollback/<mesmo nome>_down.sql` (neutraliza/restaura texto, sem `DROP TRIGGER`) e, quando cria gatilho/tabela/coluna/função nova, `<mesmo nome>_down_drop.sql` (separado, opcional, horário calmo). Função existente redefinida: partir do texto da ÚLTIMA migration que a definiu (`grep -ln "FUNCTION public.<nome>" supabase/migrations | tail -1`), guarda de md5 do estado de antes, diff `pg_get_functiondef` antes/depois só com as linhas previstas. Se o md5 vivo não bater com o texto do arquivo, o texto base é o `pg_get_functiondef` da cópia local e o cabeçalho registra os dois.
- RPC = wrapper + `_core`; todo `_core` e todo helper `_obrig_*` com `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (invariante 9), salvo o único helper marcado "concedido" na Task 4. Wrapper: `REVOKE … FROM PUBLIC, anon` + `GRANT … TO authenticated`. Toda função nova `SECURITY DEFINER` leva `SET search_path = public`.
- Mensagem de `RAISE` só ASCII; código `P0001` (nunca `P0409`: o Sheet tem caminho de conflito/retry nesse código). Tradução em `src/lib/erro-mensagem.ts`.
- Comentário de função não cita nome de função/tabela/coluna que ela não usa (os `_down_drop` varrem o texto).
- Config gravada deixa autor e hora na Auditoria. Staging: nada grava antes do Salvar. Linguagem neutra nos textos ("quem administra a loja").
- Antes de cada commit de tela: `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (vazio).
- Ninguém passa por cima da trava, nem super admin (C14). Criar card não passa pela trava (C13).
- **Regra para toda prévia de tela:** a prévia nunca recusa algo que o banco aceitaria. Na dúvida, a tela envia e o banco decide.
- **Posição no cliente:** toda posição usada na tela para decidir `exigidos`, para liberar/bloquear algo ou para avisar vem de `posicaoParaObrig` (Task 7), que parte da derivação já com o teto da D9 — a mesma conta de `_kanban_status_gate` no banco. Só o corvo (`src/lib/corvo/`, cosmético) segue com a derivação sem teto.
- Freio geral: o `_down` da 994000 faz `_obrig_ativo` devolver `false`; com isso retrato, gatilho direto, envio e teto de avanço ficam todos sem efeito, sem tocar nas outras funções.

## Decisões do construtor (seção 7 do desenho)

**7.1 Lista do super admin** — tabela nova `tenant_config_obrig_permitidos` (uma linha por loja; o prefixo `tenant_config` faz a Auditoria classificar a tabela na área `configuracoes` sem mexer em `_auditoria_area`), RLS ligada, só `SELECT` para a loja, **sem** policy de escrita e com `INSERT/UPDATE/DELETE` revogados de `anon`/`authenticated`; grava só a RPC `obrig_definir_permitidos` (exige `is_super_admin()`). Não fica em `tenant_config`, então a RLS `tenant_update` e a `salvar_config_loja` não alcançam. A escolha da loja (nível 2) fica em `tenant_config.obrig_colunas` e `tenant_config.obrig_exige_envio`; a exigência efetiva é sempre a **interseção** calculada na hora (tirar da lista desliga sem apagar a coluna escolhida).

**7.2 Mecanismo da trava**
- *Quem é "pessoa editando dados do produto":* (a) RPC de salvar das telas de D5, que chama `_obrig_antes`/`_obrig_depois` (lista fechada, com teste anti-drift); (b) instrução `UPDATE` executada com `current_user = 'authenticated'` (PostgREST direto) nas 3 tabelas. Todo o resto roda como dono da função e nem é olhado. `app.explosao_sistema = 'on'` (a única INVOKER da Explosão) também passa.
- *Estado depois:* o conferente lê `_avaliar_condicoes_kanban_core` no fim da RPC (ou no gatilho AFTER por instrução), então vê tudo o que a chamada gravou, inclusive tabelas-filhas.
- *Posição:* a de **antes** da gravação (D4: o card entra na coluna normalmente; a gravação que o faz avançar não é julgada pela coluna nova). RPC: posição calculada dentro de `_obrig_antes` (mesma conta de `_kanban_status_gate`, em lote). Gravação direta: `status_desenvolvimento` da linha antiga, e não a posição derivada que a seção 6.4 do desenho cita (com o kanban automático ligado, o gravado é a posição derivada do último commit; os dois só diferem para card fixado numa coluna manual, e ali vale a coluna em que ele está). O motivo fica anotado em `docs/regras/campos-obrigatorios.md`.
- *Régua própria (`_obrig_exigidos`):* sem etapa, Reprovado (Dev ou Planejamento) ou status fora do fluxo → nada exigido. **Sem etapa = status vazio OU card sem Ordem de Criação enviada** (mesma régua de `_kanban_derivar_lote`: card que voltou ao Planejamento por "Cancelar a Ordem" guarda o status antigo, mas não está no kanban). Coluna escolhida que não está no fluxo → aquela exigência não vale (C7; **não** usa `_ref_exibir_gate`, que cai para "aprovado").
- *O que mudou ("unidades"):* lista FECHADA de colunas digitadas pela pessoa (`col:<coluna>`), de tabelas-filhas (`tab:<tabela>`, comparadas por conteúdo, não por id) e de colunas do produto comprado (`pa:<coluna>` em `produtos_acabados`, `pi:<coluna>` em `produtos_importados`). Texto compara com `nullif(btrim(x), '')`, número com `nullif(x, 0)` e lista vazia como NULL (vazio = NULL). Coluna derivada pelo sistema fica FORA da lista (REF, markup, custos, flags, `rev`, datas técnicas) para nunca virar "outra mudança".
- *Recusa inteira:* `RAISE` como última instrução da RPC desfaz a chamada. O núcleo do Sheet já é uma chamada só (`salvar_card_planejamento`). Editar em massa passa a ser UMA RPC (`editar_cards_em_massa`). Os passos de fora do núcleo (preço do comprado, Peça Teste, SKU, criação automática do PA/PI) **não levam a trava**; os passos de criação do card usam as portas de criação da Task 3C. Assim nenhuma recusa chega depois de um commit anterior. PA/PI salvam produto a produto (como hoje): o produto recusado fica como "editado", os outros gravam.
- *Travas de linha (ordem):* `_obrig_antes` faz `SELECT … FROM modelos WHERE id = ANY(ids) ORDER BY id FOR UPDATE` antes de tirar o retrato, para nenhuma gravação do sistema cair entre o "antes" e o "depois". No núcleo do Sheet a chamada vem DEPOIS da conferência do `rev`; nas RPCs de PA/PI, depois do `FOR UPDATE` do produto (ordem produto → card, a mesma do `_core`); na massa, antes do 1º `UPDATE`. A ordem card → CAD → blocos do invariante 8 não muda.
- *Cabeçalho reenviado:* o Sheet reenvia o cabeçalho inteiro já normalizado, e o valor pode diferir do gravado (medida arredondada, NCM formatado, `tecidos_planejados` em texto antigo). Com exigido vazio, o Sheet manda SÓ as chaves que mudaram em relação ao carregado (Task 9), para um valor regravado não virar "outra mudança".

**7.3 Regra D8 (`_obrig_veredito`)** — com `exigidos` = campos exigidos na posição, `depois` = mapa de condições depois da gravação, `unidades` = o que mudou:
1. nenhum exigido vazio em `depois` → passa;
2. `unidades` vazio (nada de dado do produto mudou) → passa;
3. toda unidade mudada pertence a pelo menos uma condição **exigida** que está **cumprida depois** → passa: a gravação só mexeu em campo obrigatório. Vale para preencher o que estava vazio E para corrigir um obrigatório que já tinha valor (**R3, dono 24/dez**). Não se encaixa aqui: esvaziar um obrigatório (a condição não fica cumprida), preencher só uma das três Dimensões (idem) e mexer em qualquer coisa que não seja campo obrigatório;
4. senão → recusa, devolvendo todos os exigidos vazios.

Consequência registrada de R3: com "Aviamento" exigido e já cumprido, trocar o consumo de um aviamento salva mesmo com outro obrigatório vazio (a unidade é a tabela inteira de aviamentos, que é campo obrigatório).

A regra 3 vale nas RPCs das telas de D5 (Sheet, PA, PI, Editar em massa, grade do comprado, M.O.). Na gravação direta ela **não** vale, por decisão do dono (**R2, 24/dez**): a Lista tipo Excel tem trava dura, só salva se nenhum exigido ficar vazio (regras 1, 2 e 4).

**7.4 Lista final do C2 — 39 condições** (catálogo = `_obrig_catalogo()` no SQL ≡ `OBRIG_CAMPOS` no TS). Rótulo = nome do campo na tela. As unidades `pa:`/`pi:` só aparecem onde o Salvar do produto copia o valor para o card (o avaliador lê só o card): no Produto Acabado, categoria, subcategorias e linha; no Importado, só a linha.

| Condição | Rótulo | Unidades que a preenchem |
|---|---|---|
| `categoria_definida` | Categoria | `col:categoria_principal_id`, `pa:categoria_id` |
| `subcategoria1_definida` | Subcategoria 1 | `col:subcategoria1_id`, `pa:subcategoria1_id` |
| `subcategoria2_definida` | Subcategoria 2 | `col:subcategoria2_id`, `pa:subcategoria2_id` |
| `estilista_definido` | Estilista | `col:estilista_id` |
| `linha_definida` | Linha | `col:linha_id`, `pa:linha_id`, `pi:linha_id` |
| `colecao_preenchida` | Coleção | `col:colecao`, `col:colecao_id`, `col:data_lancamento` |
| `subcolecao_preenchida` | Subcoleção | `col:subcolecao`, `col:data_lancamento` |
| `lancamento_semana_preenchido` | Lançamento | `col:semana`, `col:data_lancamento` |
| `mes_definido` | Mês | `col:mes_id` |
| `ano_definido` | Ano | `col:ano_id` |
| `ncm_preenchido` | NCM | `col:ncm` |
| `titulo_pagina_preenchido` | Título para a página | `col:titulo_pagina` |
| `keywords_preenchidas` | Keywords (SEO) | `col:keywords` |
| `descricao_produto_preenchida` | Descrição do produto | `col:descricao_produto` |
| `peso_preenchido` | Peso | `col:peso_kg` |
| `dimensoes_preenchidas` | Dimensões (C × L × A) | `col:comprimento_cm`, `col:largura_cm`, `col:altura_cm` |
| `fornecedor_definido` | Fornecedor | `tab:modelo_tecidos`, `col:tecidos_planejados`, `pa:empresa_id`, `pi:empresa_id` |
| `tecido_planejado` | Tecido planejado | `col:tecidos_planejados`, `tab:modelo_tecidos` |
| `preco_venda_preenchido` | Preço para venda | `col:preco_venda`, `pa:preco_varejo_fixo`, `pa:markup_varejo`, `pi:preco_varejo_fixo`, `pi:markup_varejo` |
| `preco_atacado_preenchido` | Preço de atacado | `col:preco_atacado`, `pa:preco_atacado_fixo`, `pa:markup_atacado`, `pi:preco_atacado_fixo`, `pi:markup_atacado` |
| `preco_anterior_preenchido` | Preço anterior | `col:preco_anterior` |
| `data_lancamento_preenchida` | Data de Lançamento (planejada) | `col:data_lancamento` |
| `data_lancamento_real_preenchida` | Data de Lançamento Real | `col:data_lancamento_real` |
| `servico_mo_preenchido` | Mão de obra (valor) | `tab:modelo_servico_mo` |
| `modelista_definido` | Modelista | `tab:modelo_colaboradores` |
| `molde_preenchido` | Molde | `col:molde` |
| `piloteiro_definido` | Piloteiro | `tab:modelo_colaboradores` |
| `data_desenho_tecnico` | Data do Desenho Técnico | `col:data_desenho_tecnico` |
| `data_aprovacao` | Data de Aprovação | `col:data_aprovacao` |
| `grade_preenchida` | Grade | `tab:modelo_grades` |
| `grade_todas_variantes` | Grade (todas as cores) | `tab:modelo_grades`, `tab:modelo_tecidos`, `col:tecidos_planejados` |
| `tecido_com_variante` | Tecido com cor | `tab:modelo_tecidos`, `col:tecidos_planejados` |
| `aviamento_definido` | Aviamento | `tab:modelo_aviamentos` |
| `insumo_definido` | Insumo | `tab:modelo_etiquetas` |
| `anexo_croqui` | Croqui | `col:croqui_url` |
| `desenho_tecnico_anexado` | Desenho Técnico (anexo) | `col:desenho_tecnico_url` |
| `anexo_modelo` | Foto do Modelo | `col:fotos_modelo`, `pa:foto_url`, `pi:foto_url` |
| `fotos_referencia_anexadas` | Fotos de referência | `col:fotos_referencia` |
| `ficha_medida_anexada` | Ficha de Medida | `col:ficha_medida_url` |

Unidades sem condição ("outra mudança"): `col:nome`, `col:origem`, `col:versao`, `col:tamanho_tipo`, `col:observacoes_gerais`, `col:observacoes_tecnicas`, `col:observacoes_mao_obra`, `col:custos_adicionais`, `col:conjunto_id`; `tab:produto_acabado_variantes(ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)` e `tab:produto_importado_variantes(…mesmas colunas)` (não alimentam a condição Grade, que lê `modelo_grades`); nas duas tabelas de produto (`pa:` e `pi:`): `nome`, `ref_fornecedor`, `composicao`, `grupo_id`, `representante_id`, `grade_proporcao`, `valor_unitario`, `desconto_pct`, `tamanho_tipo`, `categoria_tecido_id`, `material_aviamento_id`, `colecao_id`, `subcolecao`, `semana` (o produto não copia coleção, subcoleção nem lançamento para o card); só no importado: `pi:categoria_id`, `pi:subcategoria1_id`, `pi:subcategoria2_id` (o Importado não copia a categoria para o card), `pi:data_pedido`, `pi:data_prevista`, `pi:data_entrega`, `pi:moeda_compra`, `pi:moeda_intermediaria`, `pi:valor_unitario_m1`, `pi:cotacao_ref`, `pi:transporte_m2`, `pi:cotacao_final`, `pi:peso_kg`.
Em card comprado, `col:preco_venda` e `col:preco_atacado` NÃO entram no retrato (lá são derivados pelo servidor).
**Consequência para comprados:** Coleção, Subcoleção e Lançamento (e, no Importado, Categoria e Subcategorias) só se preenchem pelo Sheet do card; mexer nesses campos pela tela do produto, com obrigatório vazio, é "outra mudança". O Manual diz isso (Task 11).

**Isentas (a pessoa digita, mas nunca são julgadas)** — exceção registrada à frase do dono na D8, levada ao painel como informação: `ref` (REF manual; o gatilho da REF reescreve a coluna), `markup_editado`, `custo_simulado`, `status_planejamento`, `modelo_base_id`, `motivo_cancelamento`, `lacrado` e **`proporcoes`** (não alimenta nenhuma condição: a Grade lê só `modelo_grades`; e é gravada também pelo Salvar do CAD no PCP, `salvar_cad_completo`, que a D5 manda continuar funcionando). O bloco `_cad` do núcleo do Sheet também não é unidade.

**Comprados (PA/PI):** `_obrig_na_comprado()` = as 7 de `_kanban_cond_na_comprado()` + `aviamento_definido`, `insumo_definido`, `servico_mo_preenchido`, `modelista_definido`, `piloteiro_definido`, `data_desenho_tecnico`, `data_aprovacao`, `anexo_croqui`, `desenho_tecnico_anexado`, `fotos_referencia_anexadas`, `ficha_medida_anexada` (o card comprado não usa o BOM fabricado nem a equipe, e as seções do Dev dependem de `revenda_campos`). Essas nunca são exigidas no fluxo de comprados e não aparecem no seletor dele. Sobram 24 para comprados: os campos de cadastro, preço, datas de lançamento, Fornecedor, Grade e Foto do Modelo. Critério de conferência (Task 2, Step 6): para cada uma das 24, num card PA e num PI da cópia local, existe um caminho de tela que preenche a condição e salva (Sheet do card ou tela do produto, conforme a coluna "Unidades" acima)? A que não tiver caminho entra em `_obrig_na_comprado()` e a contagem do teste `comprado_24` é ajustada no mesmo commit; a lista só pode AUMENTAR.

Ficam de FORA do catálogo (13), com o motivo: `lacrado_fechado`, `ordem_criacao_enviada`, `lancado`, `enviado_cad`, `custo_fechado`, `preco_varejo_fechado`, `preco_atacado_fechado` (são ações com botão e RPC próprios, não campo); `servico_aprovado`, `servico_mo_decidido`, `peca_teste_aprovada` (aprovação de outra pessoa); `ref_preenchida` (a REF automática nasce pelo sistema; exigir forçaria REF manual, invariante 11); `skus_gerados` (o SKU é gerado DEPOIS do núcleo do Salvar: exigir travaria para sempre); `shooting_feito` (mora no CQ). Os módulos `cad`, `explosao`, `servicos`, `cq`, `direcionamento` ficam fora inteiros (C2). PA/PI: as 7 de `_kanban_cond_na_comprado()` já voltam cumpridas do avaliador.

**7.5 Caminhos de gravação de dados do produto** (teste = nome do caso na tarefa indicada)

| Caminho | Como grava | Decisão | Teste |
|---|---|---|---|
| Sheet do Planejamento e do Desenvolvimento (mesmo `PlanejamentoDetail`) — Salvar | RPC `salvar_card_planejamento` (núcleo atômico) | **trava** | T3 `nucleo_*` |
| Produto Acabado — Salvar | RPC `salvar_produto_acabado` (2 assinaturas), uma chamada por produto | **trava** | T3B `pa_*` |
| Produto Importado — Salvar | RPC `salvar_produto_importado` (2 assinaturas), uma chamada por produto | **trava** | T3B `pi_*` |
| M.O. nos cartões do PA/PI (`useMaoObraModelo.ts:72`, de `ProdutoCard.tsx:202` e `ProdutoImportadoCard.tsx:228`) | RPC `salvar_modelo_servico_mo` | **trava** | T3C `mo_*` |
| Editar em massa | hoje `UPDATE` direto por grupo → RPC nova `editar_cards_em_massa` | **trava** (tudo ou nada) | T5 `massa_*` |
| Lista tipo Excel do Planejamento (`src/lib/produto-grade/salvar.ts`) | `UPDATE` direto em `modelos` | **trava dura**, sem a regra 3 (R2, dono 24/dez) | T4 `direto_lista_excel` |
| `ModeloDetailPanel` (Sheet antigo do Dev, oculto e só leitura) | `UPDATE` direto + `salvar_modelo_bom` + `salvar_cad_completo` + `salvar_modelo_servico_mo` | trava pelo gatilho e pelas RPCs abaixo, sem trabalho de tela | T4 `direto_outra_mudanca`, T3C `bom_com_linhas_trava` |
| Qualquer `UPDATE` direto novo/esquecido em `modelos`, `produtos_*` | PostgREST | **trava** | T4 `direto_*` |
| Grade do comprado na Lista tipo Excel | RPC `salvar_grade_revenda` (no Sheet a grade vai pelo núcleo) | **trava** | T3B `grade_revenda_*` |
| `salvar_modelo_bom` em card que JÁ tem BOM; `salvar_colaboradores_iniciais` em card que JÁ tem equipe (chamada direta à API ou painel oculto) | RPC | **trava** | T3C `bom_com_linhas_trava`, `equipe_com_linhas_trava` |
| Passos de criação do card novo: `salvar_modelo_bom` e `salvar_colaboradores_iniciais` em card ainda SEM linhas, `salvar_insumos_iniciais` (já recusa card com linhas), `salvar_modelo_servico_mo_inicial` (nova), `salvar_grade_revenda_inicial` (nova; hoje o caminho não é alcançado — comentário em `usePlanejamentoSave.ts:784-788` — e fica pronto para o E4) | RPC | passa (C13) | T3C `criacao_em_coluna_exigida` |
| Duplicar: cópia do BOM (`persistir-bom.ts:202-229`, `gravarBomCompletoDuplicado`) | hoje `salvar_card_planejamento` com `_header:{}` → RPC nova `salvar_card_planejamento_inicial` | passa (C13) | T3C `duplicar_em_coluna_exigida_passa` |
| Criar card (Dialog de novo, criar em massa, Duplicar, vaga do Mural, Importar, `criar_card(s)_produto_*`) | `INSERT` / RPC | passa (C13; o gatilho é só de `UPDATE`) | T4 `insert_passa` |
| Preço do comprado (`salvar_precos_fixo_produto_acabado/importado`, `salvar_markups_produto_acabado`) | RPC, passo fora do núcleo; roda ANTES do núcleo/lote quando o preço é exigido e está vazio (Tasks 9 e 10) | passa (C12) | T3C `passa_preco_comprado` |
| Preço de venda na lista do Planejamento | `UPDATE {preco_venda}` direto | passa (C12: só `col:preco_venda`) | T4 `direto_so_preco_lista` |
| Mix (lista, Plan. Tecido, PA/PI) | `UPDATE {mix_id}` direto | passa (não é unidade) | T4 `direto_so_mix` |
| Enviar/Cancelar Ordem de Criação; Reprovar no Plan. Tecido | `UPDATE` direto de status/ordem | passa (não é unidade) | T4 `direto_so_ordem` |
| Vínculo produto ↔ card (`update {modelo_id}`) | direto | passa | T4 `direto_so_vinculo` |
| Exportar dados (`exportar_salvar_produtos(_itens jsonb)`, tela `src/components/exportar/*`): grava nome, preços, peso, NCM, título, descrição, coleção, subcoleção, keywords e taxonomia | RPC `SECURITY DEFINER` | passa (D5: não é uma das 5 telas). Informado ao dono no painel | T3C `passa_exportar` |
| Salvar do CAD no PCP (`salvar_cad_completo`) | RPC | passa (D5; `proporcoes` é isenta e as tabelas `cad_*` não são unidade) | T3C `passa_sistema` |
| Peça Teste, `aprovar_servico_mo`, `salvar_grade_programada`, Ajustes na Prova (`modelo_observacoes`), SKU | RPC / direto em tabela não rastreada | passa | T3C `passa_sistema` |
| Lançar, Lacrado (Fechar/Reabrir), fechamento de custo/preço, Mural (troca: `mural_decidir_troca`), Plan. Tecido (`salvar_plan_tecido_cards`), Replicar PA/PI, Salvar da Explosão sem enviar, PCP, CQ, Direcionamento, `fn_colab_bump_*` | RPC `SECURITY DEFINER` / gatilho | passa (D5, C12, anti-meta) | T3C `passa_sistema` |
| "Enviar à Explosão" (`enviar_modelo_para_cad`) | RPC | exige só com o liga/desliga (D6/R1) | T6 `envio_*` |
| "Enviar para PCP" na Explosão (`salvar_explosao` com `_enviar = true`, 1º envio) | RPC | exige só com o liga/desliga (D6/R1) | T6 `pcp_*` |

**7.5b Caminhos que MOVEM o card de coluna (D9)** — o card não passa do **limite** (definido em 7.7) enquanto houver obrigatório vazio.

| Caminho | Como move | Decisão | Teste |
|---|---|---|---|
| Kanban automático: fila do recálculo, `_kanban_aplicar` (`'auto'` e `'config'`), ligar a chave (`kanban_definir_automatico`) | `_kanban_derivar_lote` | **teto silencioso**: o card para no limite; nunca erro (a fila não pode derrubar o COMMIT) | T6B `auto_para_no_limite`, `auto_nao_recua`, `auto_avanca_ao_preencher` |
| Prévia "N cards vão mudar" (`kanban_previa_recalculo`) | lê `_kanban_derivar_lote` | herda o teto: tem de bater com o aplicar | T6B `previa_bate_com_aplicar` |
| Posição para os gates (`_kanban_status_gate`: REF automática, Enviar à Explosão, régua dos obrigatórios) | lê o `alvo` de `_kanban_derivar_lote` | herda o teto (o card não "está" numa coluna a que não pôde chegar) | T6B `gate_segue_o_limite` |
| Arraste e "Mover para…" com a chave LIGADA | RPC `kanban_mover` | **bloqueia** com `acao = 'bloquear_obrigatorio'` e a lista (resposta normal da RPC, sem erro); o "soltar" vai só até o limite | T6B `mover_bloqueia`, `mover_auto_alem_do_limite`, `soltar_vai_ate_o_limite`, `mover_ate_o_limite`, `mover_para_tras_livre`, `mover_reprovado_livre` |
| Arraste, seletor de etapa e "Mover para…" com a chave DESLIGADA (`criacao.desenvolvimento.tsx:666`, `planoMoverEtapa` tipo `update`) | `UPDATE {status_desenvolvimento}` direto | **recusa** `obrigatorios_faltando_mover` (gatilho da Task 4) | T4 `mover_direto_*` |
| `UPDATE` direto com a chave LIGADA (o `fn_kanban_status_guard` pode reescrever o destino; o gatilho AFTER vê o valor final) | direto | **recusa** pelo mesmo gatilho | T4 `mover_direto_chave_ligada` |
| Mover vários cards de uma vez (hoje não existe botão; qualquer `UPDATE` em lote de `status_desenvolvimento`) | direto | **recusa** uma vez, listando todos | T4 `mover_lote_lista_todos` |
| Voltar para coluna anterior (qualquer caminho), `_kanban_regredir_modelo`, `voltar_modelo_desenvolvimento` | — | passa (D9: voltar é livre) | T4 `mover_direto_para_tras`, T6B `mover_para_tras_livre` |
| Mover PARA Reprovado; Enviar Ordem de Criação (entra na 1ª coluna) | direto / RPC | passa | T4 `mover_direto_reprovado`, `direto_so_ordem` |
| Desligar a chave (`kanban_restaurar`: devolve cada card à coluna do retrato guardado ao ligar) | RPC, GUC `restauracao` | passa (restauração do sistema; não é avanço decidido por ninguém) | T6B `restaurar_passa` |

**7.6 Erro** — `P0001`. Salvar: `obrigatorios_faltando: <modelo_id>=<chave>,<chave>;<modelo_id>=<chave>` (até 40 cards; depois `;+<n>`). Envio (Explosão e PCP): `obrigatorios_faltando_envio: <modelo_id>=<chave>,…`. Mover (gravação direta): `obrigatorios_faltando_mover: <modelo_id>=<chave>,…;…` (mesmo corte em 40). A tela troca chave por rótulo (`OBRIG_CAMPOS`).

**7.7 Saída da coluna (D9)** — "obrigatório a partir da coluna X" vira, sozinho, requisito para sair dela; não se configura duas vezes e NÃO entra em `kanban_requisitos` (coluna com requisito vira automática; injetar ali mudaria o modo das colunas e misturaria os mecanismos que a D3 manda separar).
- **Teto** = a 1ª coluna do fluxo do card (na ordem do board) em que existe campo exigido vazio. Sem campo exigido vazio = sem teto.
- **Limite** = a coluna mais adiantada entre o teto e a coluna em que o card está. O card pode ir para qualquer coluna até o limite e para Reprovado; não passa dele. Efeitos: card antes da coluna exigida anda até ela e para (D4 segue valendo: entra normalmente); card não pula por cima da coluna exigida; card que já está adiante **não é puxado para trás** (só não avança mais, e cai na trava do Salvar na próxima edição, como a D4 já dizia); voltar é sempre livre.
- Card sem status gravado (mostrado na 1ª coluna), fora do fluxo ou saindo de Reprovado conta como "na 1ª coluna" para o limite. Card sem Ordem de Criação ou já lançado não está no kanban: nada a conferir (mesma elegibilidade do motor). C6 e C11 seguem valendo para o Salvar.
- O estado conferido é o de DEPOIS da gravação (preencher o campo e mover na mesma gravação passa).
- No automático usa-se o status GRAVADO do card (não a posição derivada, que daria recursão) e o teto é silencioso. Nas ações de pessoa a recusa traz a lista dos campos.
- Chamadas do construtor (levadas ao dono como informação, não bloqueiam): (a) com a chave DESLIGADA o servidor hoje não exige requisito nenhum para mover (regra P-234); a D9 passa a valer no banco também ali, pela D7; (b) tirar uma exigência ou mudar a coluna não move ninguém na hora: o card anda no próximo recálculo dele (qualquer edição) ou por arraste; (c) card que sai de Reprovado volta para uma coluna até o teto.

## Decisões do dono de 24/dez aplicadas neste plano

- **R1 (D6, qual botão): os DOIS.** O liga/desliga trava no "Enviar à Explosão" do Sheet (`enviar_modelo_para_cad`) E confere de novo no "Enviar para PCP" da tela Explosão (`salvar_explosao`). Objetivo: nada chega ao PCP incompleto. → Tasks 6, 8 (texto do interruptor) e 9.
- **R2 (Lista tipo Excel): trava dura.** Ali só salva se nenhum obrigatório ficar vazio; preencher aos poucos é pelo Sheet. No Sheet e nas outras telas de D5 continua a D8 (salva quem só mexe em obrigatórios, mesmo que não todos). → 7.3, Task 4.
- **R3 (corrigir obrigatório que já tinha valor, com outro vazio): salva.** → regra 3 de 7.3, fixture da Task 2, testes das Tasks 3 e 9.
- **D9 (não sai da coluna sem preencher).** → 7.5b, 7.7, Tasks 2, 4, 6B, 7 e 10B.

## Pontos para o dono (informação pelo painel; nenhum bloqueia a construção)

1. "Composição" (citada no desenho, seção 1) não existe no catálogo de condições; não entra (C1 proíbe catálogo novo).
2. Preço dos comprados grava por RPC própria que não trava. Quando "Preço para venda" é obrigatório e está vazio, a tela grava o preço primeiro e só depois o resto, para o preço digitado nunca ser cobrado de novo.
3. "Fornecedor" no produto interno vem do cadastro do Tecido 1 (não se digita no card); a Config avisa isso ao lado do campo.
4. "Dimensões" só conta preenchida com as três medidas; preencher uma só, com outro obrigatório faltando, não salva.
5. Nos comprados (PA/PI) só dá para exigir 24 dos 39 campos (cadastro, preço, datas, Fornecedor, Grade, Foto); aviamento, insumo, mão de obra, equipe e anexos do Desenvolvimento ficam "não se aplica". Coleção, Subcoleção e Lançamento do comprado (e a Categoria do Importado) se preenchem pelo Sheet do card.
6. A tela **Exportar dados** edita NCM, título, peso, preços e coleção e NÃO trava (não é uma das 5 telas da D5). Se o dono quiser, vira item à parte.
7. Campos que a pessoa digita e que nunca são julgados: REF manual, markup editado, custo simulado, status do Planejamento, proporções do CAD (lista "Isentas" de 7.4).
8. D9, três escolhas do construtor para o dono confirmar quando puder: vale também com o kanban automático desligado; tirar uma exigência não move os cards na hora; card que sai de Reprovado volta até a coluna exigida (7.7).
9. **Pergunta ao dono (a R1 não fala do reenvio):** "Enviar para PCP" confere só no 1º envio do produto, por escolha do construtor. O "Reenviar para PCP" (produto que já está no PCP, refazendo a baixa) não confere, para não parar a operação da Explosão (D5).

## Review Focus

1. Campo que muda sozinho junto de um obrigatório (REF automática ao escolher a Categoria, data planejada que acompanha o Lançamento, `tecidos_planejados` derivado do BOM, preço derivado e espelho do comprado) não pode contar como "outra mudança" → T3 `nucleo_acoplados_passam`, T3B `pa_espelho_nao_conta`.
2. O Sheet reenvia o cabeçalho inteiro normalizado (`''`, NULL, espaços, array igual): preencher só o obrigatório tem de passar → T3 `nucleo_header_reenviado`, T9 `header_legado_so_mudancas`.
3. Gravação que faz o card AVANÇAR para a coluna exigida (kanban automático) é julgada pela posição de antes → T3 `nucleo_posicao_de_antes`.
4. Config velha guardada (coluna apagada do board, campo tirado da lista do super admin, chave que saiu do catálogo, JSON mal formado) fica sem efeito e sem erro → T2 `regua_orfa`, `regua_fora_da_lista`, `cfg_lixo_nao_quebra`.
5. Editar em massa com centenas de cards e vários bloqueados: nada gravado, mensagem cabe (corte em 40), a tela lista todos e o tempo é medido → T5 `massa_muitos_bloqueados` e Step de medição, T10 `lista_todos_os_bloqueados`.
6. A prévia da tela nunca recusa o que o banco aceitaria (condição que o cliente não sabe calcular = decide o banco) → T9 `tecido_com_fornecedor_preenche_fornecedor_passa`, `grade_todas_cores_passa`, T10 `pa_markup_preenche_preco_passa`.
7. O teto da D9 nunca vira erro no motor nem recuo em massa → T6B `auto_nao_recua`, `fila_nao_quebra_commit`.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/20261231993000_obrig_config.sql` | catálogo, tabela do nível 1, RPC do super admin, 2 colunas do nível 2, `salvar_config_loja` |
| `supabase/migrations/20261231994000_obrig_regua_veredito.sql` | funções puras: unidades, config, régua, veredito, limite da D9 |
| `supabase/migrations/20261231995000_obrig_trava_rpcs.sql` | retrato, `_obrig_antes/_depois`, núcleo do Sheet |
| `supabase/migrations/20261231995500_obrig_trava_pa_pi.sql` | RPCs de salvar do Produto Acabado, do Importado e da grade do comprado |
| `supabase/migrations/20261231995700_obrig_portas_criacao.sql` | M.O., BOM e equipe (trava fora da criação) e as 3 portas de criação |
| `supabase/migrations/20261231996000_obrig_trava_direta.sql` | gatilho por instrução nas 3 tabelas (dados e mover) |
| `supabase/migrations/20261231997000_obrig_editar_em_massa.sql` | RPC do Editar em massa |
| `supabase/migrations/20261231998000_obrig_envio.sql` | D6/R1 no `enviar_modelo_para_cad` e no `salvar_explosao` |
| `supabase/migrations/20261231998500_obrig_saida_coluna.sql` | D9 no `_kanban_derivar_lote` e no `kanban_mover` |
| `supabase/rollback/<cada uma>_down.sql` | volta (neutraliza/restaura) |
| `supabase/rollback/<nome>_down_drop.sql` em 993000, 994000, 995000, 995700, 996000, 997000, 998000 | limpeza opcional (995500 e 998500 só redefinem funções que já existiam: não têm o que apagar) |
| `tests/fixtures/obrigatorios-casos.json` | casos da régua, do veredito e do limite, lidos pelo SQL e pelo TS |
| `tests/integration/obrig-*.test.ts` | config, régua, trava RPC, PA/PI, portas, passa, trava direta, massa, envio, saída da coluna, anti-drift |
| `src/lib/obrigatorios/catalogo.ts`, `regra.ts`, `saida.ts`, `saida-kanban.ts`, `erro.ts`, `previa-massa.ts`, `previa-produto.ts` | catálogo, régua/veredito, limite da D9 (puro e ligado ao kanban), leitura do erro, prévias da massa e do produto |
| `src/hooks/useObrigConfig.ts` | leitura da config dos 2 níveis para as telas |
| `src/components/admin/CamposObrigatoriosSuperAdminCard.tsx`, `CamposObrigatoriosCard.tsx` | nível 1 e nível 2 na Config da Loja |
| `src/components/shared/AvisoObrigatorios.tsx` | aviso "preencha: …" junto do Salvar |
| `src/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha.ts` | previsão do Salvar do Sheet a partir do rascunho |
| `docs/regras/campos-obrigatorios.md` + linha no mapa de `CLAUDE.md` | regra da área |

---

### Task 1: Banco — catálogo e configuração nos 2 níveis

**Files:**
- Create: `supabase/migrations/20261231993000_obrig_config.sql`, `supabase/rollback/20261231993000_obrig_config_down.sql`, `supabase/rollback/20261231993000_obrig_config_down_drop.sql`
- Test: `tests/integration/obrig-config.test.ts`
- Ler antes: `docs/regras/seguranca.md`, `config-da-loja.md`, `auditoria.md`, `deploys-e-volta.md`; modelo de chave nova na config: `supabase/migrations/20261231400000_loss_padrao_config.sql`; texto base de `salvar_config_loja`: `supabase/migrations/20261231460000_corvo_transicoes.sql` (md5 ANTES `75dc8381110529fe3300f4d0e87c2c6f`).

**Interfaces — Produces:**
- `public._obrig_catalogo() RETURNS text[]` (IMMUTABLE; as 39 chaves de 7.4, nesta ordem).
- Tabela `public.tenant_config_obrig_permitidos(id uuid PK default gen_random_uuid(), tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE, campos text[] NOT NULL DEFAULT '{}', atualizado_em timestamptz NOT NULL DEFAULT now())`; RLS ligada; policy única `obrig_permitidos_select` (`FOR SELECT USING (tenant_id = get_user_tenant_id() OR is_super_admin())`); `REVOKE INSERT, UPDATE, DELETE, TRUNCATE … FROM anon, authenticated`; gatilho `audit_tenant_config_obrig_permitidos` (`fn_audit`, INSERT/UPDATE/DELETE).
- `public.obrig_definir_permitidos(_tenant_id uuid, _campos text[]) RETURNS text[]` (wrapper: sem login ou sem `is_super_admin()` → `RAISE 'obrigatorios_so_super_admin' USING ERRCODE='42501'`) + `public._obrig_definir_permitidos_core(_tenant_id uuid, _campos text[]) RETURNS text[]` (loja inexistente → `P0002 'nao_encontrado: loja'`; chave fora do catálogo → `P0001 'obrigatorios_campo_desconhecido: <chave>'`; grava sem repetição, na ordem do catálogo, por `INSERT … ON CONFLICT (tenant_id) DO UPDATE`; devolve o gravado).
- `tenant_config.obrig_colunas jsonb NOT NULL DEFAULT '{"proprio":{},"comprado":{}}'::jsonb` — forma `{"proprio": {"<condição>": "<status_key>"}, "comprado": {…}}` (C3, C4), com `CHECK (jsonb_typeof(obrig_colunas) = 'object')` (o `authenticated` tem `UPDATE` de tabela em `tenant_config`; o CHECK barra o pior lixo e os leitores normalizam o resto — Task 2); `tenant_config.obrig_exige_envio boolean NOT NULL DEFAULT true` (C5).
- `salvar_config_loja` (mesma assinatura): as 2 chaves entram em `c_permitidas`; validação — `obrig_colunas`: objeto só com as chaves `proprio`/`comprado`, cada uma objeto, toda chave ∈ `_obrig_catalogo()`, todo valor texto não vazio (a coluna NÃO é conferida contra o board: C7), senão `P0001 'obrigatorios_config_invalida: <motivo ASCII>'`; `obrig_exige_envio`: booleano, com mensagem nova e ASCII `obrigatorios_config_invalida: exige_envio` (as frases herdadas das outras chaves booleanas têm acento; não reutilizar).

- [ ] **Step 1: Escrever o teste que falha** — `tests/integration/obrig-config.test.ts` (padrão `withTx`/`comoUsuario` de `tests/integration/db.ts`; modelo: `config-loja-salvar.test.ts`), casos:
  - `catalogo_39_chaves`: `cardinality(_obrig_catalogo()) = 39`, sem repetição, e toda chave existe no mapa de `_avaliar_condicoes_kanban_core`.
  - `super_admin_grava`: como super admin, `obrig_definir_permitidos(loja, ARRAY['ncm_preenchido','categoria_definida','ncm_preenchido'])` devolve `{categoria_definida,ncm_preenchido}` e a linha existe.
  - `admin_da_loja_nao_grava_rpc`: como admin da loja → `42501` e mensagem `obrigatorios_so_super_admin`.
  - `admin_da_loja_nao_grava_direto`: `SET LOCAL ROLE authenticated` + claims do admin da loja; `INSERT`, `UPDATE` e `DELETE` em `tenant_config_obrig_permitidos` → cada um falha com `42501`.
  - `salvar_config_loja_nao_alcanca`: `_mudancas = {"tenant_config_obrig_permitidos": […]}` e `{"campos": […]}` → recusado ("não pode ser salvo pela Configuração da Loja").
  - `chave_desconhecida`: `ARRAY['lancado']` → `P0001` começando por `obrigatorios_campo_desconhecido: lancado`.
  - `nivel2_grava`: `salvar_config_loja` com `obrig_colunas = {"proprio":{"ncm_preenchido":"aprovado"},"comprado":{}}` e `obrig_exige_envio = false` grava as duas colunas.
  - `nivel2_invalido`: chave `interno`, valor numérico, condição fora do catálogo, `obrig_exige_envio = "sim"` → `P0001` começando por `obrigatorios_config_invalida`; toda mensagem nova é ASCII (`/^[\x20-\x7E]+$/`).
  - `nivel2_check_cru`: como `authenticated`, `UPDATE tenant_config SET obrig_colunas = '[]'` → falha pelo CHECK.
  - `auditoria`: depois de `super_admin_grava` e de `nivel2_grava`, `audit_log` tem linha de cada um com o autor (`user_id` do chamador) e a hora; `_auditoria_area('tenant_config_obrig_permitidos') = 'configuracoes'`.
  - `execute_revogado`: `has_function_privilege` de `anon`, `authenticated` e `PUBLIC` em `_obrig_definir_permitidos_core(uuid, text[])` = false; `anon` em `obrig_definir_permitidos` = false.
- [ ] **Step 2: Rodar e ver falhar** — `DATABASE_URL=… npx vitest run tests/integration/obrig-config.test.ts` → FAIL (`function public._obrig_catalogo() does not exist`).
- [ ] **Step 3: Escrever a migration e os dois inversos.** Guardas no topo: md5 de `salvar_config_loja` = `75dc8381…` (senão `RAISE` e nada muda); idempotente (`IF NOT EXISTS`). O `CHECK` da tabela nova NÃO referencia função (a validação é do `_core`). `_down`: restaura o texto `75dc8381…` de `salvar_config_loja` (guarda: recusa se o md5 vivo não for o DEPOIS desta migration) e troca o `_core` por um que recusa. `_down_drop`: `DROP` da RPC, do `_core`, da tabela, das 2 colunas e de `_obrig_catalogo` (recusa se alguma função de `public` ainda citar `_obrig_catalogo(`, isto é, enquanto o `_down_drop` da 994000 não tiver rodado).
- [ ] **Step 4: Aplicar na cópia local e diff-validar** — `psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/20261231993000_obrig_config.sql`; conferir que o diff de `pg_get_functiondef('salvar_config_loja')` antes/depois tem só as linhas das 2 chaves; anotar o md5 DEPOIS no cabeçalho.
- [ ] **Step 5: Rodar e ver passar** — o arquivo da Step 2 + `tests/integration/config-loja-salvar.test.ts` → PASS.
- [ ] **Step 6: Inventários do projeto** — ler `docs/regras/modulos-e-papeis.md` e registrar a RPC nova no anti-drift `DONOS` (`grep -rn "DONOS" tests/integration | head`); conferir se há inventário de tabelas por loja que precise da tabela nova (`grep -rn "_wipe_tenant_core\|tabelas_por_loja" supabase/migrations tests | tail -5`) e acrescentá-la; rodar `tests/integration/audg-*.test.ts` (por caminho literal) e os testes que conferem EXECUTE (`grep -ln "has_function_privilege" tests/integration`) → PASS.
- [ ] **Step 7: Ensaiar a volta** — aplicar `_down`, conferir md5 `75dc8381…`, reaplicar a migration, testes PASS.
- [ ] **Step 8: Commit** — `feat(db): campos obrigatorios - catalogo e config em 2 niveis`.

### Task 2: Banco — régua, veredito e limite da D9 (funções puras)

**Files:**
- Create: `supabase/migrations/20261231994000_obrig_regua_veredito.sql`, `supabase/rollback/20261231994000_obrig_regua_veredito_down.sql`, `supabase/rollback/20261231994000_obrig_regua_veredito_down_drop.sql`, `tests/fixtures/obrigatorios-casos.json`
- Test: `tests/integration/obrig-regua.test.ts`
- Ler antes: `docs/regras/kanban.md`; `_kanban_fluxo`, `_kanban_norm`, `_kanban_status_rows_raw`, `_kanban_derivar_puro` na cópia local.

**Interfaces — Consumes:** `_obrig_catalogo()`, `tenant_config_obrig_permitidos`, `tenant_config.obrig_colunas/obrig_exige_envio` (Task 1).
**Produces:**
- `public._obrig_unidades() RETURNS jsonb` (IMMUTABLE) — `{"<unidade>": ["<condição>", …]}` exatamente como a coluna "Unidades" de 7.4 invertida, mais as unidades "outra mudança" com `[]`.
- `public._obrig_cfg(_tenant uuid) RETURNS jsonb` (STABLE, DEFINER) — `{"permitidos": text[], "colunas": {"proprio":{},"comprado":{}}, "exige_envio": bool}`; loja sem linha = `permitidos: []`. **Normaliza e nunca lança:** `obrig_colunas` que não for objeto vira `{}`; `proprio`/`comprado` que não for objeto vira `{}`; par cujo valor não for texto não vazio é ignorado; chave fora do catálogo é ignorada.
- `public._obrig_ativo(_tenant uuid) RETURNS boolean` — existe chave em `permitidos` com coluna escolhida em algum fluxo.
- `public._obrig_na_comprado() RETURNS text[]` (IMMUTABLE) — a lista "Comprados" de 7.4.
- `public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL) RETURNS jsonb` (STABLE, DEFINER) — `{"<condição>": "<coluna>"}` só com as chaves de `permitidos ∩ catálogo` (no fluxo `comprado`, menos `_obrig_na_comprado()`) cuja coluna escolhida, normalizada por `_kanban_norm`, está no fluxo do card. O fluxo é `_fluxo` quando informado (a derivação passa o fluxo da config que recebeu, para a prévia de uma config proposta bater com o aplicar); senão `_kanban_fluxo(jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas), _comprado)`. Coluna fora do fluxo = chave ausente (C7).
- `public._obrig_exigidos(_tenant uuid, _comprado boolean, _status text) RETURNS text[]` (STABLE, DEFINER) — `_status` normalizado por `_kanban_norm`; NULL, vazio, `'reprovado'` ou fora do fluxo → `'{}'`; senão as chaves de `_obrig_colunas_efetivas` com `array_position(fluxo, status) >= array_position(fluxo, coluna)`. Devolve na ordem do catálogo. (Quem chama passa `_status` NULL para card sem Ordem de Criação — ver `_obrig_antes`, Task 3.)
- `public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean) RETURNS text[]` (IMMUTABLE) — a regra 7.3 (`_regra3 = false` = trava dura da gravação direta); unidade que não está em `_obrig_unidades()` conta como "outra mudança"; devolve `'{}'` (passa) ou os exigidos vazios na ordem do catálogo.
- `public._obrig_limite_puro(_fluxo text[], _colunas jsonb, _cond jsonb, _status text) RETURNS jsonb` (IMMUTABLE) — a conta de 7.7. `_colunas` = saída de `_obrig_colunas_efetivas`. Teto = 1ª coluna de `_fluxo` com alguma chave `k` de `_colunas` tal que `array_position(_fluxo, _colunas->>k) <= posição da coluna` e `(_cond -> k) IS DISTINCT FROM 'true'`. Sem teto → `{"limite": null, "faltam": []}`. Posição atual = `array_position(_fluxo, _kanban_norm(_status))`, ou 1 quando o status é vazio, `'reprovado'` ou fora do fluxo. `limite` = `_fluxo[greatest(posição do teto, posição atual)]`; `faltam` = as chaves vazias com coluna até o limite, na ordem do catálogo.
- `public._obrig_destino_ok(_fluxo text[], _limite text, _para text) RETURNS boolean` (IMMUTABLE) — `true` quando `_limite` é NULL, quando `_kanban_norm(_para)` é `'reprovado'`, vazio ou não está no fluxo (outras guardas cuidam disso), ou quando `array_position(_fluxo, para) <= array_position(_fluxo, _limite)`.
- `public._obrig_capar_derivacao(_d jsonb, _fluxo text[], _lim jsonb) RETURNS jsonb` (IMMUTABLE) — `_d` = saída de `_kanban_derivar_puro`. Sem mudança se `_d->>'derivavel'` não for `true`, se `_lim->>'limite'` for NULL ou se `array_position(_fluxo, _d->>'alvo') <= array_position(_fluxo, limite)`. Senão: `alvo := limite`; `resultado := limite` quando `fixado` é false (com `fixado` true fica o que estava); `primeiraFalha := _fluxo[posição do limite + 1]`; `faltando := _lim->'faltam'`.

- [ ] **Step 1: Escrever a fixture** `tests/fixtures/obrigatorios-casos.json` com três listas:
  - `regua`: `{nome, fluxo: string[], status, permitidos, colunas: {cond: coluna}, esperado: string[]}` — casos: `na_coluna`, `depois_da_coluna`, `antes_da_coluna` (→ `[]`), `sem_etapa` (`status: ""` → `[]`), `status_nulo` (`status: null` → `[]`), `reprovado` (→ `[]`), `regua_orfa` (coluna fora do fluxo → `[]`), `regua_fora_da_lista` (coluna escolhida, chave fora de `permitidos` → `[]`), `status_fora_do_fluxo` (→ `[]`), `duas_chaves_colunas_diferentes`, `comprado_nao_se_aplica` (campo `comprado: true`, coluna escolhida para `aviamento_definido` → `[]`).
  - `veredito`: `{nome, exigidos, depois, unidades, regra3, esperado}` — `tudo_preenchido_passa`; `nada_mudou_passa` (`unidades: []`); `so_preenche_obrigatorio_passa` (exigidos `[ncm_preenchido, categoria_definida]`, depois `{ncm_preenchido: true, categoria_definida: false}`, unidades `["col:ncm"]` → `[]`); `corrigir_obrigatorio_ja_preenchido_passa` (mesmo caso: a função não distingue "estava vazio" de "já tinha valor" — R3); `filha_ja_cumprida_passa` (exigidos `[aviamento_definido, ncm_preenchido]`, depois `aviamento_definido: true`, `ncm_preenchido: false`, unidades `["tab:modelo_aviamentos"]` → `[]`); `filha_nao_exigida_recusa` (exigido só `[ncm_preenchido]` vazio, unidades `["tab:modelo_aviamentos"]` → `["ncm_preenchido"]`); `direto_sem_regra3_recusa` (`regra3: false`, mesmo caso de `so_preenche_obrigatorio_passa` → `["categoria_definida"]`); `direto_sem_regra3_tudo_preenchido_passa`; `outra_mudanca_recusa` (exigido `[ncm_preenchido]`, depois `{ncm_preenchido: false}`, unidades `["col:nome"]` → `["ncm_preenchido"]`); `obrigatorio_mais_outra_recusa` (`["col:ncm","col:nome"]` com categoria vazia → `["categoria_definida"]`); `esvaziar_obrigatorio_recusa` (`["col:ncm"]`, depois `ncm_preenchido: false` → `["ncm_preenchido"]`); `dimensao_parcial_recusa` (`["col:largura_cm"]`, `dimensoes_preenchidas: false`); `acoplado_passa` (`["col:semana","col:data_lancamento"]`, exigidos `lancamento_semana_preenchido` (true depois) e `ncm_preenchido` (false) → `[]`); `so_data_com_lancamento_cumprido_passa` (`["col:data_lancamento"]`, `lancamento_semana_preenchido` exigido e true, `ncm_preenchido` false → `[]`); `data_sem_condicao_exigida_recusa` (`["col:data_lancamento"]`, exigido só `ncm_preenchido` vazio → `["ncm_preenchido"]`); `unidade_desconhecida_recusa` (`["col:xyz"]`); `duas_pessoas` (cada uma com uma unidade obrigatória diferente → ambas `[]`).
  - `saida`: `{nome, fluxo, colunas, cond, status, para?, limite, faltam, destinoOk?}` com fluxo `["a","b","c","d","e"]` e NCM exigido a partir de `c` — `sem_teto_livre` (NCM cumprido → `limite: null`); `antes_do_teto_anda_ate_ele` (status `a` → limite `c`; para `c` ok, para `d` não); `pula_coluna_exigida_para_nela` (status `a`, para `e` → não); `no_teto_nao_sai` (status `c`, para `d` → não); `ja_adiante_nao_recua` (status `e` → limite `e`; para `e` ok); `ja_adiante_nao_avanca` (status `d`, para `e` → não); `recuo_livre` (status `d`, para `b` → ok); `para_reprovado_livre`; `saindo_de_reprovado_ate_o_teto` (status `reprovado` → limite `c`); `sem_status_conta_como_primeira` (status `""` → limite `c`); `avanca_ao_preencher` (mesmo card com NCM cumprido → `limite: null`); `dois_campos_tetos_diferentes` (NCM em `c`, Categoria em `b`, ambos vazios → limite `b` a partir de `a`; `faltam` = só Categoria); `capar_derivacao` (derivação com `alvo: "e"`, status `a` → `alvo` e `resultado` = `c`, `primeiraFalha` = `d`, `faltando` = `["ncm_preenchido"]`); `capar_nao_mexe_em_recuo` (`alvo: "b"`, status `d` → igual).
- [ ] **Step 2: Escrever o teste que falha** — `obrig-regua.test.ts`: para cada caso de `regua`, monta `tenant_config`/lista da Loja Teste dentro da transação e compara `_obrig_exigidos`; para cada caso de `veredito`, compara `_obrig_veredito`; para cada caso de `saida`, compara `_obrig_limite_puro`, `_obrig_destino_ok` e `_obrig_capar_derivacao`; mais `unidades_cobrem_catalogo` (toda chave do catálogo aparece em pelo menos uma unidade; nenhuma unidade aponta para chave fora do catálogo), `comprado_24` (catálogo menos `_obrig_na_comprado()` = 24 chaves; `_obrig_na_comprado()` contém as 7 de `_kanban_cond_na_comprado()`), `cfg_lixo_nao_quebra` (com `obrig_colunas` gravado como `{"proprio": []}`, `{"proprio": {"ncm_preenchido": 5}}` e `{"x": 1}`, as funções `_obrig_cfg`, `_obrig_ativo`, `_obrig_colunas_efetivas` e `_obrig_exigidos` devolvem vazio sem erro) e `execute_revogado` (as 10 funções sem EXECUTE para PUBLIC/anon/authenticated).
- [ ] **Step 3: Rodar e ver falhar** — FAIL (`_obrig_exigidos does not exist`).
- [ ] **Step 4: Escrever a migration e os inversos.** `_down` troca as funções por versões neutras: `_obrig_ativo` → `false`, `_obrig_exigidos` e `_obrig_veredito` → `'{}'`, `_obrig_colunas_efetivas` → `'{}'::jsonb`, `_obrig_limite_puro` → `{"limite": null, "faltam": []}` (é o freio geral; não recusa por causa das migrations seguintes, porque as neutraliza). `_down_drop`: `DROP` das 10 funções; recusa se alguma função de `public` fora delas ainda citar `_obrig_` (isto é, só roda depois dos `_down_drop` de 998000, 997000, 996000, 995700, 995000 e dos `_down` de 998500 e 995500).
- [ ] **Step 5: Aplicar na cópia local, rodar e ver passar.**
- [ ] **Step 6: Conferir as 24 dos comprados** pelo critério escrito em 7.4 ("Comprados"), num card PA e num PI da cópia local, só leitura; ajustar `_obrig_na_comprado()` e `comprado_24` se alguma não tiver caminho de tela, e anotar no cabeçalho da migration quais foram conferidas.
- [ ] **Step 7: Commit** — `feat(db): campos obrigatorios - regua, veredito e limite de saida`.

### Task 3: Banco — retrato, conferente e trava no núcleo do Sheet

**Files:**
- Create: `supabase/migrations/20261231995000_obrig_trava_rpcs.sql`, `supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-trava-rpc.test.ts`, `tests/integration/obrig-helpers.ts`
- Ler antes: `docs/regras/planejamento-sheet.md`, `produto-acabado-importado.md`, `colaboracao-e-carga.md`, `lacrado.md`. Texto base: `salvar_card_planejamento` em `20261231840000_modelos_data_lancamento_real.sql` (md5 ANTES `f00b92ca43be2f2141087abe18eaecfc`).

**Interfaces — Consumes:** Task 2 inteira; `_avaliar_condicoes_kanban_core(uuid, uuid[])`; `_kanban_derivar_lote(uuid, uuid[])`; `_kanban_ligado(uuid)`.
**Produces:**
- `public._obrig_retrato(_modelo_id uuid) RETURNS jsonb` (STABLE, DEFINER) — `{"<unidade>": <valor>}` com: cada `col:` de 7.4 (texto por `nullif(btrim(x),'')`, o resto por `to_jsonb`; em card comprado sem `col:preco_venda`/`col:preco_atacado`); cada `tab:` como md5 do agregado ordenado SÓ destas colunas — `modelo_tecidos(numero, tipo, artigo_id, consumo, loss_percent)` + suas `modelo_tecido_variantes(ordem, variante_tecido_id, multiplicador, complementa_variante_ids)`; `modelo_aviamentos(numero, aviamento_id, variante_aviamento_id, consumo, loss_percent)`; `modelo_etiquetas(numero, etiqueta_id, cor_id, consumo, loss_percent)`; `modelo_grades(variante_numero, grades, grade_total, grades_programada)`; `modelo_colaboradores(tipo, colaborador_id, data, ordem)`; `modelo_servico_mo(categoria_terceirizado_id, empresa_id, valor, observacoes)`; e, do produto ligado ao card (sem produto = ausentes), `tab:produto_acabado_variantes` ou `tab:produto_importado_variantes` `(ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)` e cada `pa:`/`pi:` de 7.4 da tabela daquele produto.
- `public._obrig_posicoes(_tenant uuid, _ids uuid[]) RETURNS jsonb` (STABLE, DEFINER) — `{"<id>": <posição | null>}` em lote, com a mesma conta de `_kanban_status_gate`: card sem Ordem de Criação enviada → NULL (sem etapa, 7.2); `status_desenvolvimento` ou `status_planejamento` Reprovado → NULL; chave do kanban desligada → o status gravado; chave ligada → UMA chamada `_kanban_derivar_lote(_tenant, _ids)` e, por card, o `alvo` quando `derivavel`, senão o status gravado.
- `public._obrig_antes(_modelo_ids uuid[]) RETURNS jsonb` — ignora NULL, id inexistente e o id igual à GUC de transação `app.obrig_criacao` (porta de criação, Task 3C); `'{}'` quando a loja dos cards não tem `_obrig_ativo`; senão trava os cards (`SELECT … FROM modelos WHERE id = ANY(ids) ORDER BY id FOR UPDATE`) e devolve `{"<id>": {"t": tenant, "c": comprado, "pos": <de _obrig_posicoes>, "r": _obrig_retrato(id)}}`. Não avalia condições (a regra 3 só precisa do "depois").
- `public._obrig_depois(_antes jsonb) RETURNS void` — `'{}'` → sai. Agrupa os ids por loja e chama o avaliador UMA vez por loja (`_avaliar_condicoes_kanban_core(t, ids)`). Para cada id: `unidades` = chaves cujo valor em `_obrig_retrato(id)` `IS DISTINCT FROM` o de antes; `exigidos` = `_obrig_exigidos(t, c, pos)`; `faltam` = `_obrig_veredito(exigidos, cond do id, unidades, true)`; junta todos e, se houver algum, `PERFORM _obrig_recusar(…)`.
- `public._obrig_recusar(_faltas jsonb, _prefixo text DEFAULT 'obrigatorios_faltando') RETURNS void` — `RAISE EXCEPTION '%: %', _prefixo, <texto de 7.6> USING ERRCODE = 'P0001'` (`_prefixo` só aceita os 3 de 7.6).
- `salvar_card_planejamento` passa a conferir, com duas linhas: `v_obrig := public._obrig_antes(ARRAY[_modelo_id]);` logo DEPOIS da conferência do `rev` (o `FOR UPDATE` + `rev` das linhas 289-291 do arquivo base) e ANTES do 1º `UPDATE` (bloco "3. cabecalho", linha 299); `PERFORM public._obrig_depois(v_obrig);` como última instrução antes do `RETURN`.

- [ ] **Step 1: Escrever os helpers de teste** em `obrig-helpers.ts`: `prepararLoja(c, {permitidos, colunas, exigeEnvio?})` (grava nível 1 e 2 direto, sem JWT), `criarCard(c, {origem?, status, campos?, ordemEnviada?})` (devolve id; por padrão card com Ordem enviada e `status_desenvolvimento` dado), `salvarNucleo(c, id, {header?, bom?, etiquetas?, colaboradores?})` (chama `salvar_card_planejamento` com o `rev` atual), `esperaRecusa(promessa, idCard, chaves[], prefixo = 'obrigatorios_faltando')` (confere `code === 'P0001'` e a mensagem `<prefixo>: <id>=<chaves na ordem do catálogo>`). Reaproveitar criação de card/BOM de `corvo2-helpers.ts`.
- [ ] **Step 2: Escrever os testes que falham** — `obrig-trava-rpc.test.ts`, um `it` por nome:
  - `nucleo_sem_config_salva`; `nucleo_antes_da_coluna_salva`.
  - `nucleo_outra_mudanca_recusa`: NCM exigido e vazio, muda `nome` → recusa com `ncm_preenchido`; `nome` no banco continua o de antes.
  - `nucleo_so_obrigatorio_salva`: NCM e Categoria exigidos e vazios; salva só o NCM → passa, Categoria segue vazia.
  - `nucleo_tudo_mais_outra_salva`: preenche os dois e muda `nome` → passa.
  - `nucleo_esvaziar_recusa`: NCM preenchido, manda `ncm: ''` → recusa.
  - `nucleo_header_reenviado`: reenvia o cabeçalho inteiro lido do banco com espaço no fim dos textos e, SÓ nas colunas de texto, NULL trocado por `''` (em coluna uuid, data ou número `''` quebra o `jsonb_populate_record`: essas seguem como vieram), lista vazia por NULL nas colunas de lista, mudando só o NCM → passa.
  - `nucleo_corrigir_obrigatorio_salva` (R3): NCM já preenchido, Categoria exigida vazia; troca o NCM por outro válido → passa e o NCM novo está gravado.
  - `nucleo_filha_obrigatoria_salva`: Aviamento exigido; bloco do BOM acrescenta o 1º aviamento com NCM exigido vazio → passa. `nucleo_filha_cumprida_salva` (R3): Aviamento exigido e já cumprido, muda só o consumo, NCM exigido vazio → passa. `nucleo_filha_nao_exigida_recusa`: Aviamento NÃO exigido, muda só o consumo, NCM exigido vazio → recusa com `ncm_preenchido`.
  - `nucleo_bom_regravado_igual`: bloco do BOM enviado idêntico ao gravado + NCM preenchido → passa (regravar igual não é mudança).
  - `nucleo_acoplados_passam`: (a) Lançamento exigido: `semana` + `data_lancamento` juntos, com NCM exigido vazio → passa; (b) Categoria exigida numa loja com REF automática: preencher a Categoria (a REF muda sozinha) → passa; (c) Tecido com cor exigido: acrescentar tecido e cor (muda `tecidos_planejados`) → passa.
  - `nucleo_posicao_de_antes`: kanban automático ligado, requisito de entrada da coluna B = Grade; NCM exigido a partir de B e vazio; card em A; salvar a grade → passa e o card vai para B; o Salvar seguinte mudando `nome` → recusa.
  - `nucleo_reprovado_salva`; `nucleo_sem_etapa_salva`; `nucleo_coluna_orfa_salva`.
  - `ordem_cancelada_nao_trava`: card com `status_desenvolvimento = 'em_modelagem'` e `ordem_criacao_enviada = false` (voltou ao Planejamento), NCM exigido a partir de `em_modelagem` e vazio; muda `nome` → passa.
  - `nucleo_proporcoes_isenta`: NCM exigido vazio; manda só `proporcoes` no cabeçalho → passa.
  - `nucleo_super_admin_tambem` (C14): mesmo caso de `nucleo_outra_mudanca_recusa` como super admin → recusa.
  - `nucleo_duas_pessoas`: A salva só o NCM, B salva só a Categoria (cada um com o `rev` recarregado) → ambos passam.
  - `posicao_lote_igual_gate` (anti-drift): para 6 cards (um reprovado no Dev, um reprovado no Planejamento, um sem Ordem, um fixado em coluna manual, dois comuns), com a chave ligada e desligada, `_obrig_posicoes` = `_kanban_status_gate` card a card (salvo o sem Ordem, que é NULL).
  - `lista_fechada` (anti-drift): as funções de `public` cujo texto contém `_obrig_depois(`, tirando a própria `_obrig_depois`, são exatamente `salvar_card_planejamento` (a Task 3B acrescenta `salvar_produto_acabado` ×2, `salvar_produto_importado` ×2 e `salvar_grade_revenda`; a Task 3C, `salvar_modelo_servico_mo`, `salvar_modelo_bom` e `salvar_colaboradores_iniciais`; a Task 5, `_editar_cards_em_massa_core`); cada uma delas também contém `_obrig_antes(`.
  - `header_coberto` (anti-drift): toda chave de `c_header_ok` de `salvar_card_planejamento` é uma unidade `col:` de `_obrig_unidades()` ou está na lista de isentas, que é exatamente `ref`, `markup_editado`, `status_planejamento`, `modelo_base_id`, `custo_simulado`, `motivo_cancelamento`, `lacrado`, `proporcoes`; coluna nova fora das duas listas faz o teste falhar.
  - `retrato_normaliza`: `''` × NULL, `0` × NULL, `{}` × NULL e espaço no fim dão o mesmo retrato; BOM apagado e regravado igual dá o mesmo retrato.
  - `execute_revogado`: os 5 helpers novos sem EXECUTE para PUBLIC/anon/authenticated.
- [ ] **Step 3: Rodar e ver falhar** — FAIL (`_obrig_antes does not exist`).
- [ ] **Step 4: Escrever a migration e os inversos.** Guarda de md5 de `salvar_card_planejamento`. `_down`: restaura o texto de antes (guarda pelo md5 DEPOIS) e deixa `_obrig_antes` devolvendo `'{}'`. `_down_drop`: `DROP` dos 5 helpers (recusa se alguma função de `public` fora deles ainda os citar).
- [ ] **Step 5: Aplicar na cópia local e diff-validar** (só as 2 linhas + a declaração `v_obrig jsonb;`); anotar o md5 DEPOIS no cabeçalho.
- [ ] **Step 6: Rodar e ver passar** — este arquivo + regressão: `tests/integration/corvo-transicoes.test.ts`, `kanban-auto.test.ts`, `requisitos-pa-pi.test.ts` e os testes que cobrem `salvar_card_planejamento` (`grep -ln "salvar_card_planejamento" tests/integration`), todos por caminho literal → PASS.
- [ ] **Step 7: Ensaiar a volta** (`_down`, md5 de antes conferidos, reaplicar, PASS).
- [ ] **Step 8: Commit** — `feat(db): campos obrigatorios - retrato, conferente e trava no nucleo do Sheet`.

### Task 3B: Banco — trava no Produto Acabado, no Importado e na grade do comprado

**Files:**
- Create: `supabase/migrations/20261231995500_obrig_trava_pa_pi.sql`, `supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql`
- Test: `tests/integration/obrig-trava-pa-pi.test.ts`
- Ler antes: `docs/regras/produto-acabado-importado.md` e `supabase/migrations/20261223100000_dist_pa_pi.sql` (o que o Salvar do produto copia para o card: no Acabado, nome, categoria, sub1, sub2 — linha 347 — e a linha — 363; no Importado, só a linha — 741 — e o nome pelo gatilho `fn_espelho_modelo_nome_ref`). Textos base em `20261101190000_seg_s3d_gates_planejamento.sql`: `salvar_produto_acabado` (3 args md5 ANTES `b5c221a6ed46d43da732e411d523dd98`, 4 args `0c49981e9b459662cc2c6eda97de66d1`), `salvar_produto_importado` (4 args `6fa4c5eeb72d6464d4b89a4027613c63`, 5 args `22232a0b47eb0a23e3b464029fc84bbe`), `salvar_grade_revenda` (`c994305f2f9b4045a7631f4835f75602`).

**Interfaces — Consumes:** `_obrig_antes`, `_obrig_depois` (Task 3).
**Produces:** as 2 `salvar_produto_acabado`, as 2 `salvar_produto_importado` e `salvar_grade_revenda` (id = `_modelo_id`) com as mesmas duas linhas. Nos produtos: o id do card é o `modelo_id` do produto `_id` (produto novo ou sem card = `ARRAY[]::uuid[]`, nada a conferir); antes de `_obrig_antes`, o wrapper trava o produto (`PERFORM 1 FROM public.produtos_acabados WHERE id = _id FOR UPDATE;`, idem importado), para a ordem das travas ser produto → card, a mesma do `_core` (o executor confere a ordem no `_core` e a registra no cabeçalho; se o `_core` travar o card primeiro, segue a ordem dele). Os `_core` NÃO mudam (Replicar, criar cards e o servidor chamam o `_core` e passam).

- [ ] **Step 1: Testes que falham** — `obrig-trava-pa-pi.test.ts`:
  - Produto Acabado: `pa_fornecedor_salva` (Fornecedor exigido; `salvar_produto_acabado` preenchendo `empresa_id`); `pa_outra_mudanca_recusa` (muda `composicao` com Fornecedor vazio); `pa_espelho_nao_conta` (Categoria exigida vazia: preencher só a Categoria no produto, que o servidor copia para o card → passa); `pa_colecao_e_outra_mudanca` (Coleção exigida vazia: mudar `colecao_id` no produto → recusa com `colecao_preenchida`, porque o produto não copia a coleção para o card); `pa_sem_card_salva`; `pa_nao_se_aplica` (Molde exigido não trava comprado).
  - Produto Importado: `pi_fornecedor_salva`; `pi_outra_mudanca_recusa`; `pi_linha_espelho_nao_conta` (Linha exigida vazia: preencher a Linha no produto → passa); `pi_categoria_e_outra_mudanca` (Categoria exigida vazia: mudar `categoria_id` no importado → recusa com `categoria_definida`; o Importado não copia a categoria); `pi_sem_card_salva`; `pi_nao_se_aplica`.
  - `grade_revenda_salva_grade_exigida`; `grade_revenda_recusa_com_outro_faltando`.
  - `variantes_do_produto_sao_outra_mudanca`: Grade exigida vazia; mudar só as variantes do produto → recusa com `grade_preenchida`.
  - atualização de `lista_fechada` (Task 3).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration + `_down`** (guardas de md5 das 5; o `_down` restaura os 5 textos; não há `_down_drop`, porque nada novo é criado).
- [ ] **Step 4: Aplicar, diff-validar as 5** (em cada uma: a declaração, a trava do produto e as 2 linhas), **rodar e ver passar** (+ `requisitos-pa-pi.test.ts` e os testes que exercitam `salvar_produto_*`: `grep -ln "salvar_produto_" tests/integration`).
- [ ] **Step 5: Commit** — `feat(db): campos obrigatorios - trava no Produto Acabado e no Importado`.

### Task 3C: Banco — M.O., BOM e equipe; portas de criação; o que tem de passar

**Files:**
- Create: `supabase/migrations/20261231995700_obrig_portas_criacao.sql`, `supabase/rollback/20261231995700_obrig_portas_criacao_down.sql`, `supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql`
- Test: `tests/integration/obrig-portas.test.ts`, `tests/integration/obrig-passa.test.ts`
- Ler antes: `salvar_insumos_iniciais` na cópia local (modelo de "recusa card que já tem linhas"). md5 ANTES na cópia local: `salvar_modelo_servico_mo(uuid, jsonb)` `3afb7fd75fdf4c8e12751d804b2861b1`; `salvar_modelo_bom(uuid, jsonb, jsonb, jsonb, integer)` `42d05bcf0f41a517ab73c7beb37d5c99`; `salvar_colaboradores_iniciais(uuid, jsonb)` `b4c4971b9e0090994641704b34316b6c`.

**Interfaces — Consumes:** `_obrig_antes`, `_obrig_depois` (Task 3); `_salvar_modelo_servico_mo_core`, `_salvar_grade_revenda_core`.
**Produces:**
- `salvar_modelo_servico_mo` (wrapper, mesma assinatura): as duas linhas em volta do `_core`, sempre (é o caminho da M.O. nos cartões do PA/PI, telas de D5).
- `salvar_modelo_bom` e `salvar_colaboradores_iniciais` (wrappers, mesmas assinaturas): `v_obrig := CASE WHEN <card já tem linha> THEN public._obrig_antes(ARRAY[_modelo_id]) ELSE '{}'::jsonb END;` antes do `_core` e `PERFORM public._obrig_depois(v_obrig);` no fim. "Já tem linha": para o BOM, existe linha do card em `modelo_tecidos`, `modelo_aviamentos` ou `modelo_grades`; para a equipe, em `modelo_colaboradores`. Card ainda sem linhas = passo de criação, passa (C13); card com linhas = edição, leva a trava. Nenhuma das duas muda de comportamento para o card novo.
- RPC nova `public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb) RETURNS void`: mesmas conferências de módulo/permissão do wrapper `salvar_modelo_servico_mo`; card de outra loja → `P0002 'nao_encontrado: modelo'`; card que já tem linha em `modelo_servico_mo` → `P0001 'mo_inicial_ja_existe'`; chama `_salvar_modelo_servico_mo_core` e NÃO confere obrigatórios. `usePlanejamentoSave.ts:803` (M.O. logo depois do `INSERT` do card novo) passa a chamá-la (troca feita na Task 9).
- RPC nova `public.salvar_grade_revenda_inicial(<mesmos argumentos de salvar_grade_revenda>)`: mesmas conferências de posse/permissão do wrapper atual, recusa com `P0001 'grade_inicial_ja_existe'` se o card já tem linha em `modelo_grades`, chama `_salvar_grade_revenda_core` e NÃO confere obrigatórios; `usePlanejamentoSave.ts:790` passa a chamá-la (Task 9). Hoje esse ramo não é alcançado (comentário em `usePlanejamentoSave.ts:784-788`); fica pronto para o E4 e o cabeçalho da migration diz isso.
- RPC nova `public.salvar_card_planejamento_inicial(<mesmos argumentos de salvar_card_planejamento>)` (porta do Duplicar): card de outra loja → `P0002`; `_header` diferente de `{}`/NULL → `P0001 'card_inicial_so_bom'`; card que já tem linha em `modelo_tecidos`, `modelo_aviamentos` ou `modelo_grades` → `P0001 'card_inicial_ja_existe'` (é o mesmo critério de "modelo novo ainda sem BOM" que o núcleo já usa na exceção "BOM inicial" da migration `20261119100000`; o executor lê aquele trecho e usa exatamente a mesma conta. Insumos e equipe ficam de fora da guarda de propósito: o card novo pode já ter recebido insumo padrão ou equipe antes desta chamada); senão `PERFORM set_config('app.obrig_criacao', _modelo_id::text, true)`, chama `public.salvar_card_planejamento(…)` com os mesmos argumentos (que faz as próprias conferências de login, módulo e página), limpa a GUC (`''`) e devolve o resultado. A GUC é de transação e só é escrita aqui (o navegador não tem como chamar `set_config`; mesmo padrão de `app.explosao_sistema`). `gravarBomCompletoDuplicado` passa a chamá-la (Task 9).
- As 3 RPCs novas entram no anti-drift `DONOS` e os 3 erros novos são traduzidos em `erro-mensagem.ts` (Task 7).

- [ ] **Step 1: Testes que falham** — `obrig-portas.test.ts`:
  - `mo_outra_mudanca_recusa` (card PA numa coluna exigida, NCM exigido vazio, M.O. não exigível em comprado: mudar a M.O. → recusa com `ncm_preenchido`); `mo_exigida_salva` (card interno, M.O. exigida vazia: gravar a 1ª linha com valor → passa); `mo_sem_config_salva`.
  - `bom_com_linhas_trava` (card com BOM, NCM exigido vazio, Aviamento não exigido: `salvar_modelo_bom` mudando o consumo → recusa); `equipe_com_linhas_trava` (idem com `salvar_colaboradores_iniciais`).
  - `criacao_em_coluna_exigida`: card comprado e card interno inseridos JÁ numa coluna exigida, com NCM vazio: o `INSERT` e os passos de criação — `salvar_modelo_bom`, `salvar_colaboradores_iniciais`, `salvar_insumos_iniciais`, `salvar_modelo_servico_mo_inicial`, `salvar_grade_revenda_inicial` — gravam; o 1º Salvar do núcleo mudando `nome` é recusado.
  - `duplicar_em_coluna_exigida_passa`: card novo numa coluna exigida, NCM vazio; `salvar_card_planejamento_inicial` com `_header: {}` e o BOM completo (tecidos, aviamentos, grade e insumos, como `gravarBomCompletoDuplicado` manda) → grava, também quando o card novo já tem uma linha de insumo e uma de equipe; a 2ª chamada → `card_inicial_ja_existe`; com `_header: {"nome": "x"}` → `card_inicial_so_bom`; depois da chamada, `current_setting('app.obrig_criacao', true)` está vazio.
  - `mo_inicial_so_sem_mo` (2ª chamada → `mo_inicial_ja_existe`); `grade_inicial_so_sem_grade` (2ª chamada → `grade_inicial_ja_existe`); `iniciais_outra_loja` (as 3 portas recusam card de outra loja).
  - atualização de `lista_fechada` (Task 3).
  `obrig-passa.test.ts` (o que NÃO pode travar; todos com NCM exigido vazio e o card numa coluna exigida):
  - `passa_preco_comprado`: `salvar_precos_fixo_produto_acabado`, `salvar_precos_fixo_produto_importado` e `salvar_markups_produto_acabado` → gravam.
  - `passa_exportar`: `exportar_salvar_produtos(_itens jsonb)` mudando o título → grava (D5).
  - `passa_sistema`: cada um grava sem erro — `lancar_modelo`, fechar e reabrir custo, fechar e reabrir Lacrado, `aprovar_servico_mo`, `salvar_peca_teste`, `salvar_grade_programada`, `salvar_plan_tecido_cards`, `mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text)` aprovando uma troca de lançamento, `replicar_produtos_acabados`, `salvar_cad_completo(_modelo_id, _tecidos, _grades, _aviamentos, _etiquetas, _proporcoes, _observacoes_molde, _data_previsao_corte)` mudando as proporções, `salvar_explosao(_cad_id, _variantes, _aviamentos, _etiquetas, _rev_base, _enviar)` com `_enviar = false`, `salvar_cq`. Assinatura das que não estão escritas aqui: copiar a chamada do teste de integração que já exercita a função (`grep -ln "<nome>" tests/integration | head -1`); se nenhum teste a chama, ler `\df public.<nome>` na cópia local.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration + inversos** (guardas de md5 das 3 redefinidas; `_down`: restaura os 3 textos e deixa as 3 portas novas recusando sempre com `P0001 'porta_inicial_indisponivel'` — a tela do deploy revertido não as chama; `_down_drop`: `DROP` das 3 portas).
- [ ] **Step 4: Aplicar, diff-validar as 3, rodar e ver passar** — os dois arquivos + `tests/integration/obrig-trava-rpc.test.ts` + os testes que exercitam `salvar_modelo_bom`, `salvar_colaboradores_iniciais` e `salvar_modelo_servico_mo` (`grep -ln "salvar_modelo_bom\|salvar_colaboradores_iniciais\|salvar_modelo_servico_mo" tests/integration`).
- [ ] **Step 5: Commit** — `feat(db): campos obrigatorios - M.O., BOM, equipe e portas de criacao`.

### Task 4: Banco — trava nas gravações diretas (dados e mover)

**Files:**
- Create: `supabase/migrations/20261231996000_obrig_trava_direta.sql`, `…_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-trava-direta.test.ts`
- Ler antes: `fn_seg_pagina_modelos` (idioma `current_user`), `fn_kanban_fila_por_modelo` (tabelas de transição) e `fn_kanban_status_guard` na cópia local; como os testes `seg-*` simulam o PostgREST (`SET LOCAL ROLE authenticated` + claims); `_seg_exige_pagina` (precedente de helper `_` concedido a `authenticated`).

**Interfaces — Consumes:** `_obrig_ativo`, `_obrig_unidades`, `_obrig_exigidos`, `_obrig_veredito`, `_obrig_colunas_efetivas`, `_obrig_limite_puro`, `_obrig_destino_ok`, `_obrig_recusar`, `_avaliar_condicoes_kanban_core`, `_kanban_fluxo`.
**Produces:**
- `public._obrig_conferir_direto(_tabela text, _antigas jsonb, _novas jsonb) RETURNS boolean` (DEFINER, `SET search_path = public`; **concedido** a `authenticated`, revogado de PUBLIC/anon — o gatilho roda como quem chamou; é a ÚNICA `_obrig_*` concedida). `auth.uid()` nulo → devolve `false` sem olhar nada.
  - Modo sonda (`_antigas` e `_novas` NULL): devolve se a loja de `get_user_tenant_id()` tem `_obrig_ativo` (super admin: `true`). Não lê nenhuma linha.
  - Modo conferência: `_tabela` ∈ `modelos`, `produtos_acabados`, `produtos_importados` (outra → `false`); `_antigas`/`_novas` = listas de `to_jsonb(linha)` pareadas por `id`. Só olha linhas da loja de `get_user_tenant_id()` (ou qualquer uma, se super admin; linha de outra loja é pulada em silêncio). É ELA quem calcula as unidades de cada linha, com `_obrig_unidades()` e a mesma normalização do retrato (`col:` em `modelos`; `pa:`/`pi:` nas de produto, onde o card é o `modelo_id` e NULL = pula).
  - Dados: descarta linha sem unidade e linha cuja única unidade é `col:preco_venda`; posição = `status_desenvolvimento` da linha ANTIGA (produto: o status atual do card), NULL quando a linha antiga está sem Ordem de Criação ou com `status_planejamento` Reprovado; avalia TODOS os ids numa chamada só do avaliador; `_obrig_veredito(exigidos, cond, unidades, false)` (R2: sem a regra 3); havendo falta, uma recusa única `obrigatorios_faltando` com todos os cards.
  - Mover (só `modelos`, linhas em que `status_desenvolvimento` mudou, com Ordem enviada e não lançadas na linha nova): `lim := _obrig_limite_puro(fluxo do card, _obrig_colunas_efetivas(t, comprado), cond, status ANTIGO)`; se `NOT _obrig_destino_ok(fluxo, lim->>'limite', status NOVO)` → entra na recusa única `obrigatorios_faltando_mover` com `lim->'faltam'`.
  - Ordem: primeiro a recusa de dados, depois a de mover. Devolve `true` quando nada foi recusado. Quem chamar por fora só recebe a mesma recusa que receberia ao gravar.
- `public.fn_obrig_trava_direta() RETURNS trigger` (INVOKER) — sai sem fazer nada se `current_user NOT IN ('authenticated','anon')` ou `current_setting('app.explosao_sistema', true) = 'on'`; `IF NOT public._obrig_conferir_direto(TG_TABLE_NAME, NULL, NULL) THEN RETURN NULL; END IF;`; monta `jsonb_agg(to_jsonb(a))` e `jsonb_agg(to_jsonb(n))` só das linhas em que `to_jsonb(a) IS DISTINCT FROM to_jsonb(n)` e chama `_obrig_conferir_direto(TG_TABLE_NAME, antigas, novas)`. **O gatilho não chama nenhuma outra `_obrig_*`, não tem lista de colunas e não normaliza nada** (não existe 2ª cópia da regra para se afastar da 1ª).
- Gatilhos `trg_zz_obrig_trava_direta` em `public.modelos`, `public.produtos_acabados`, `public.produtos_importados`: `AFTER UPDATE … REFERENCING OLD TABLE AS antigas NEW TABLE AS novas FOR EACH STATEMENT`.

- [ ] **Step 1: Escrever os testes que falham** (todos como `authenticated` com claims, salvo o indicado; NCM exigido a partir da coluna `c` do fluxo `a..e` e vazio no card A, que está em `c`; card B completo):
  - `direto_outra_mudanca`: `UPDATE modelos SET nome = … WHERE id = A` → recusa `obrigatorios_faltando: A=ncm_preenchido`.
  - `direto_preenche_tudo`: `SET ncm = '61091000'` (o único exigido vazio) → passa. `direto_sem_regra_3` (R2): NCM e Categoria exigidos vazios, `SET ncm = …` → recusa com `categoria_definida`.
  - `direto_lote_lista_todos`: um `UPDATE … WHERE id IN (A, B, C)` mudando `estilista_id`, com A e C faltando → uma recusa com A e C, e nenhum dos 3 mudou.
  - `direto_lista_excel`: `UPDATE` com `.eq(rev)` de `descricao_produto` + `peso_kg` (o formato de `salvarProduto`) → recusa.
  - `direto_so_mix`, `direto_so_ordem` (`ordem_criacao_enviada`, `ordem_criacao_enviada_at`, `status_planejamento`), `direto_so_preco_lista` (`preco_venda`), `direto_so_vinculo` (`produtos_acabados.modelo_id`) → passam.
  - `direto_produto_recusa` (`UPDATE produtos_acabados SET composicao`), `direto_produto_mix_passa`.
  - `direto_como_dono_passa`: o mesmo `UPDATE` de `direto_outra_mudanca` sem `SET ROLE` (como uma função DEFINER) → passa. `direto_explosao_passa`: com `set_config('app.explosao_sistema','on',true)` → passa.
  - `insert_passa`: `INSERT` de card novo na coluna exigida com NCM vazio → passa.
  - `direto_reprovado_passa`; `direto_loja_sem_config_passa`; `direto_ordem_cancelada_passa` (card sem Ordem com status antigo gravado).
  - Mover (D9), chave do kanban DESLIGADA: `mover_direto_recusa` (A de `c` para `d` → `obrigatorios_faltando_mover: A=ncm_preenchido`, status segue `c`); `mover_direto_ate_o_limite` (card em `a` com NCM vazio: para `c` passa; para `d` recusa); `mover_direto_para_tras` (A de `c` para `b` → passa); `mover_direto_reprovado` (A para `reprovado` → passa); `mover_direto_ja_adiante` (card gravado em `d` com NCM vazio: mover para `e` recusa, mover para `b` passa, e o card segue em `d` depois da recusa); `mover_direto_preenche_e_move` (um `UPDATE` com `ncm` + `status_desenvolvimento = 'd'` → passa); `mover_direto_completo_livre` (B de `c` para `e` → passa); `mover_lote_lista_todos` (um `UPDATE` de status em A, B e outro card bloqueado → uma recusa com os 2 bloqueados, nenhum movido); `mover_direto_sem_ordem_passa`.
  - `mover_direto_chave_ligada`: com o kanban automático ligado, `UPDATE` direto que fixaria A numa coluna manual adiante → recusa.
  - `conferente_nao_vaza`: como usuário da loja X, `_obrig_conferir_direto('modelos', <linha de card da loja Y>, <idem alterada>)` → devolve `true`, sem erro e sem dado; sem login → `false`.
  - `gatilho_sem_outra_copia` (anti-drift): o texto de `fn_obrig_trava_direta` contém `_obrig_conferir_direto(` e nenhuma outra ocorrência de `_obrig_`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Escrever a migration e os inversos.** Cabeçalho avisa: `CREATE TRIGGER` pega `SHARE ROW EXCLUSIVE` nas 3 tabelas (ida em horário calmo, como a 480000). `_down`: `fn_obrig_trava_direta` vira `RETURN NULL` (freio, sem trava de tabela) e `_obrig_conferir_direto` passa a devolver `false`. `_down_drop`: `DROP TRIGGER` nas 3 + `DROP FUNCTION` das duas.
- [ ] **Step 4: Aplicar, rodar e ver passar** — este arquivo + `tests/integration/obrig-trava-rpc.test.ts` + os testes que conferem EXECUTE de funções `_` (`grep -ln "has_function_privilege" tests/integration`; registrar a exceção de `_obrig_conferir_direto` onde o teste pedir) + os `seg-*` que gravam `modelos` (`grep -ln "fn_seg_pagina_modelos\|SET LOCAL ROLE authenticated" tests/integration`) + `tests/integration/kanban-auto.test.ts`.
- [ ] **Step 5: Medir** — `EXPLAIN ANALYZE` de um `UPDATE modelos SET mix_id = mix_id` em 300 cards, antes e depois do gatilho, em três situações: como dono; como `authenticated` em loja sem config; como `authenticated` em loja com config ativa. Registrar os tempos no cabeçalho (esperado: as duas primeiras com diferença desprezível; a terceira anotada como está).
- [ ] **Step 6: Commit** — `feat(db): campos obrigatorios - trava nas gravacoes diretas`.

### Task 5: Banco — Editar em massa numa transação só

**Files:**
- Create: `supabase/migrations/20261231997000_obrig_editar_em_massa.sql`, `…_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-massa.test.ts`
- Ler antes: `src/components/planejamento/BulkEditDialog.tsx:95-160` (as chaves do `patch`) e `gravarPlano`/`planejarDatasEmMassa`; `docs/regras/lacrado.md:5-13`.

**Interfaces — Consumes:** `_obrig_antes`, `_obrig_depois` (Task 3); `_seg_exige_pagina`.
**Produces:**
- `public.editar_cards_em_massa(_grupos jsonb) RETURNS integer` (wrapper: login, módulo `criacao`, `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`).
- `public._editar_cards_em_massa_core(_grupos jsonb) RETURNS integer` — `_grupos = [{"ids": [uuid…], "patch": {coluna: valor}}]`. Colunas aceitas — **lista fechada, já conferida contra `BulkEditDialog.tsx:100-123`**: `colecao_id`, `colecao`, `subcolecao`, `categoria_principal_id`, `subcategoria1_id`, `subcategoria2_id`, `estilista_id`, `linha_id`, `origem`, `semana`, `mes_id`, `ano_id`, `status_planejamento`, `versao`, `data_lancamento`, `data_lancamento_real`; outra chave → `P0001 'massa_campo_invalido: <chave>'`. Todo id tem de ser da loja de quem chama, senão `P0002 'nao_encontrado: modelo'`. Ordem: `v_obrig := _obrig_antes(todos os ids)` (que trava os cards por ordem de id e calcula as posições em lote; as condições são avaliadas uma vez só, no `_obrig_depois`) → um `UPDATE` por grupo, só com as chaves presentes no `patch` (valores via `jsonb_populate_record(NULL::public.modelos, patch)`, nomes via `format('%I')`) → `PERFORM _obrig_depois(v_obrig)` → devolve o total de linhas. Os gatilhos de `modelos` (Lacrado, Integração, espelho, REF) seguem valendo. ⚠️ A RPC roda como dono: as duas guardas de `modelos` que saem cedo para quem não é `authenticated` deixam de agir e são repostas assim — `fn_seg_pagina_modelos` (permissão de página e proteção do `lancado`): o wrapper exige a página e `lancado` não está na lista de colunas; `fn_seg_fechamento_direto` (colunas de fechamento): nenhuma está na lista. A RLS é reposta pela conferência de loja de todos os ids. `status_desenvolvimento` não está na lista: a massa não move card (D9 não se aplica aqui). Registrar a RPC no anti-drift `DONOS` (`docs/regras/modulos-e-papeis.md`).

- [ ] **Step 1: Testes que falham** — `massa_feliz` (2 grupos, 3 cards, tudo gravado, devolve 3); `massa_tudo_ou_nada` (grupo 1 ok, grupo 2 com card bloqueado → recusa e o grupo 1 NÃO ficou gravado); `massa_muitos_bloqueados` (60 cards bloqueados → mensagem com 40 ids e `;+20`, nada gravado); `massa_so_obrigatorio_passa` (o patch preenche o Estilista exigido em cards com NCM também vazio → passa); `massa_corrige_obrigatorio_passa` (R3: troca o Estilista exigido que já tinha valor, NCM vazio → passa); `massa_categoria_zera_sub` (patch de Categoria com `subcategoria1_id: null` e Subcategoria 1 exigida → recusa); `massa_outra_loja` (`P0002`); `massa_campo_invalido` (`preco_venda`); `massa_sem_pagina` (`42501`); `massa_somente_leitura` (usuário que só vê o Planejamento → `42501`); `massa_loja_inativa` (recusa); `massa_colunas_protegidas` (`lancado`, `custo_fechado_em`, `lacrado`, `status_desenvolvimento` → `massa_campo_invalido`); `massa_card_lacrado_grava_e_grade_intacta` (o Lacrado trava só a grade e a massa não toca a grade: card fechado aceita o patch de `estilista_id` e as linhas de `modelo_grades` ficam idênticas); atualizar `lista_fechada` da Task 3.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration + inversos** (`_down`: o `_core` passa a recusar com `P0001 'massa_indisponivel'`; `_down_drop`: `DROP` das duas).
- [ ] **Step 4: Aplicar, rodar e ver passar.**
- [ ] **Step 5: Medir** — `editar_cards_em_massa` com 300 cards num grupo só, patch de `estilista_id`, com a config ativa (um campo exigido, todos os cards completos), kanban automático ligado e desligado: `EXPLAIN ANALYZE` (ou `clock_timestamp()` antes/depois) na cópia local; anotar os dois tempos no cabeçalho. Se passar de 5 s, PARE e relate (não otimizar por conta própria).
- [ ] **Step 6: Commit** — `feat(db): editar em massa em uma transacao com a trava dos obrigatorios`.

### Task 6: Banco — liga/desliga no "Enviar à Explosão" e no "Enviar para PCP" (D6, R1)

**Files:**
- Create: `supabase/migrations/20261231998000_obrig_envio.sql`, `…_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-envio.test.ts`
- Ler antes: `docs/regras/explosao-cad-loss.md`; `tests/integration/f6-explosao-requisitos.test.ts` (modelo de teste do envio) e o teste que exercita `salvar_explosao` com `_enviar` (`grep -ln "salvar_explosao" tests/integration | head -3`). Textos base: `enviar_modelo_para_cad` em `20261103100000_mod_gates_rpcs.sql` (md5 ANTES `55a928b741d40435535382ed9e03a5ec`); `salvar_explosao(_cad_id uuid, _variantes jsonb, _aviamentos jsonb, _etiquetas jsonb, _rev_base integer, _enviar boolean)` na última migration que a definiu (md5 ANTES na cópia local `220e8dc770609975faa51f15d21a226b`).

**Interfaces — Produces:**
- `public._obrig_faltas_envio(_tenant uuid, _modelo_id uuid) RETURNS text[]` (STABLE, DEFINER) — `'{}'` se a loja não tem `_obrig_ativo` ou `exige_envio` = false; senão os exigidos (`_obrig_exigidos` com a posição de AGORA, de `_obrig_posicoes` — C10) que estão vazios no avaliador.
- `public._obrig_exigir_envio(_tenant uuid, _modelo_id uuid) RETURNS void` — havendo falta, `PERFORM _obrig_recusar(<id → faltas>, 'obrigatorios_faltando_envio')`.
- `enviar_modelo_para_cad` (wrapper, mesma assinatura): depois dos portões e antes do `_core`, `PERFORM public._obrig_exigir_envio(<loja>, _modelo_id);`. O `_core` não muda.
- `salvar_explosao` (mesma assinatura): uma instrução nova, logo depois da leitura que vale do `enviado_corte` com a linha trancada (a variável `v_env` do texto atual) e ANTES dos 3 gravadores: `IF coalesce(_enviar, false) AND NOT v_env THEN PERFORM public._obrig_exigir_envio(<loja>, <modelo_id do CAD>); END IF;`. Confere só no **1º envio** (produto ainda não enviado ao PCP). Salvar sem enviar e "Reenviar para PCP" (produto já enviado, refazendo a baixa) não conferem — D5: a Explosão continua funcionando. Usar os nomes reais das variáveis de loja e de modelo do texto base; se o texto não tiver o `modelo_id` em variável, lê-lo de `cad` na mesma instrução.

- [ ] **Step 1: Testes que falham** — `envio_ligado_recusa` (NCM exigido vazio, card apto ao envio → `P0001` `obrigatorios_faltando_envio`, `enviado_cad` segue false); `envio_desligado_envia`; `envio_ligado_completo_envia`; `envio_padrao_ligado_sem_config_envia` (C5: ligado de nascença não muda nada sem campo configurado); `envio_antes_da_coluna_envia`; `pcp_ligado_recusa` (card já na Explosão, NCM exigido vazio, `salvar_explosao` com `_enviar = true` no 1º envio → `obrigatorios_faltando_envio`; `cad.enviado_corte` segue false e nada dos 3 blocos ficou gravado); `pcp_desligado_envia`; `pcp_ligado_completo_envia`; `pcp_salvar_sem_enviar_passa` (`_enviar = false` com NCM vazio → grava); `pcp_reenviar_passa` (produto já enviado, NCM passa a ser exigido e está vazio, `_enviar = true` → grava); `execute_revogado` (os 2 helpers).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration + inversos** (guardas de md5 das 2; `_down` restaura `55a928b7…` e `220e8dc7…`; `_down_drop`: `DROP` dos 2 helpers).
- [ ] **Step 4: Aplicar, diff-validar as 2** (uma linha em cada), **rodar e ver passar** (+ `f6-explosao-requisitos.test.ts` e os testes de `salvar_explosao` achados no "Ler antes").
- [ ] **Step 5: Commit** — `feat(db): campos obrigatorios no envio a Explosao e ao PCP (liga/desliga)`.

### Task 6B: Banco — o card não sai da coluna com obrigatório vazio (D9)

**Files:**
- Create: `supabase/migrations/20261231998500_obrig_saida_coluna.sql`, `supabase/rollback/20261231998500_obrig_saida_coluna_down.sql`
- Test: `tests/integration/obrig-saida.test.ts`
- Ler antes: `docs/regras/kanban.md` (bloco "Kanban AUTOMÁTICO"); `tests/integration/kanban-auto.test.ts` (como forçar o processamento da fila e como montar board/requisitos); 7.5b e 7.7 deste plano. Textos base, na última migration que definiu cada uma: `_kanban_derivar_lote(_tenant uuid, _ids uuid[], _cfg jsonb)` (md5 ANTES na cópia local `0755d9ad499379295ba24c7a669daa76`) e `kanban_mover(_modelo_id uuid, _para text)` (`3359a79f9aa0594c2906d2fcc0341d88`).

**Interfaces — Consumes:** `_obrig_ativo`, `_obrig_colunas_efetivas`, `_obrig_limite_puro`, `_obrig_destino_ok`, `_obrig_capar_derivacao` (Task 2).
**Produces:**
- `_kanban_derivar_lote` (mesma assinatura e mesmas colunas de retorno): duas variáveis novas, calculadas uma vez por chamada — `v_ob_int jsonb := CASE WHEN public._obrig_ativo(_tenant) THEN public._obrig_colunas_efetivas(_tenant, false, v_fluxo_int) END` e `v_ob_cmp` (idem com `true` e `v_fluxo_cmp`), atribuídas depois de `v_fluxo_int`/`v_fluxo_cmp` — os fluxos da config RECEBIDA em `_cfg`, não da gravada; na junção final, a saída de `_kanban_derivar_puro` passa por `public._obrig_capar_derivacao(d, e.fl, public._obrig_limite_puro(e.fl, CASE WHEN e.cmp THEN v_ob_cmp ELSE v_ob_int END, e.cd, e.st))` quando a variável da vez não é NULL. Usa o status GRAVADO (`e.st`), nunca `_kanban_status_gate` (recursão). `_kanban_derivar_puro` NÃO muda (o espelho TS `statusDerivado` e as fixtures de `kanban-auto` ficam como estão). Loja sem obrigatório ativo: nenhum custo e nenhuma diferença de resultado. Com isso herdam o teto, sem serem redefinidas: `_kanban_aplicar`, `fn_kanban_processar_fila`, `kanban_definir_automatico`, `kanban_previa_recalculo` e `_kanban_status_gate`.
- `kanban_mover` (mesma assinatura e mesma forma de resposta), só quando `_obrig_ativo(v_tenant)`, com `lim := _obrig_limite_puro(v_d.fluxo, _obrig_colunas_efetivas(v_tenant, <comprado>, v_d.fluxo), v_d.cond, v_d.status_atual)`. A função pura `_kanban_destino_drop_puro` decide com o alvo SEM teto, então a conferência do limite vem ANTES de ler o resultado dela, em dois pontos:
  1. **Avanço além do limite:** se a posição de `_para` no fluxo é maior que a posição atual (status vazio ou fora do fluxo = 1) e `NOT _obrig_destino_ok(v_d.fluxo, lim->>'limite', _para)` → a resposta é `acao = 'bloquear_obrigatorio'`, `status` = o atual, `faltando` = `lim->'faltam'`; nada é gravado e `v_drop` nem é consultado. Vale para coluna de destino manual OU automática (sem isso, arrastar para uma automática adiante devolveria `bloquear_ja_cumprida` sem o nome do campo).
  2. **Soltar:** quando `v_acao = 'soltar'`, o destino gravado é `v_d.alvo` (que já vem com o teto do lote), não o `status` de `v_drop`; se `v_d.alvo` for igual ao status atual, a ação vira `nada`. Assim o card fixado numa coluna manual antes do teto, quando solto, anda até o limite e para.
  Nos demais casos (`fixar` até o limite, voltar, Reprovado, `bloquear_faltando`, `bloquear_ja_cumprida`, `fora_do_fluxo`) a resposta é a de hoje. Sem erro: `bloquear_obrigatorio` tem a mesma forma das recusas que a RPC já devolve.
- `fn_kanban_status_guard` NÃO muda: a gravação direta com a chave ligada é conferida pelo gatilho da Task 4, que vê o valor final. `kanban_restaurar` e `_kanban_regredir_modelo` NÃO mudam (7.5b).

- [ ] **Step 1: Testes que falham** — `obrig-saida.test.ts` (fluxo `a..e`; NCM exigido a partir de `c`; salvo indicação, chave do kanban LIGADA e todas as colunas com requisito de entrada já cumprido pelo card, para a derivação pura levar a `e`):
  - `auto_para_no_limite`: card em `a` com NCM vazio; forçar a fila → o card vai para `c` e fica; `modelo_kanban_historico` tem a linha `auto` para `c`.
  - `auto_nao_recua`: card gravado em `e` com NCM vazio; forçar a fila → continua em `e`.
  - `auto_avanca_ao_preencher`: mesmo card de `auto_para_no_limite`; gravar o NCM pelo núcleo do Sheet → no COMMIT o card vai para `e`.
  - `auto_recuo_normal_segue`: card em `d` que perde um requisito de entrada de `b` → recua para `a` como hoje (o teto não interfere em recuo).
  - `fila_nao_quebra_commit`: com NCM vazio, um Salvar que só preenche outro obrigatório passa e o COMMIT não levanta erro nem WARNING novo.
  - `previa_bate_com_aplicar`: `kanban_previa_recalculo(cfg)` lista para o card de `auto_para_no_limite` o destino `c`, igual ao que `_kanban_aplicar` grava.
  - `gate_segue_o_limite`: `_kanban_status_gate` do card parado em `c` devolve `c` (não `e`).
  - `mover_bloqueia`: coluna `d` manual; `kanban_mover(card em c, 'd')` → `acao = 'bloquear_obrigatorio'`, `faltando = ['ncm_preenchido']`, status segue `c`.
  - `mover_auto_alem_do_limite`: coluna `d` AUTOMÁTICA; `kanban_mover(card parado em c, 'd')` → `bloquear_obrigatorio` com `['ncm_preenchido']` (não `bloquear_ja_cumprida`).
  - `soltar_vai_ate_o_limite`: coluna `b` manual; card fixado em `b` com NCM vazio; `kanban_mover(…, 'c')` → `soltar` e o status gravado é `c` (não `e`); com o NCM preenchido, o mesmo gesto leva a `e`.
  - `mover_ate_o_limite`: coluna `c` manual, card em `a` → `kanban_mover(…, 'c')` fixa em `c`.
  - `mover_para_tras_livre` e `mover_reprovado_livre`: de `c` para `b` (manual) e para `reprovado` → gravam.
  - `mover_completo_livre`: card com NCM preenchido → `fixar` em `d`.
  - `comprado_usa_fluxo_proprio`: card PA com a exigência escolhida só no fluxo `comprado` → teto na coluna do fluxo de comprados; card interno da mesma loja não é afetado.
  - `restaurar_passa`: desligar a chave (`kanban_restaurar`) devolve o card à coluna do retrato mesmo que ela fique além do limite.
  - `sem_config_nada_muda`: sem obrigatório ativo, `_kanban_derivar_lote` devolve exatamente o mesmo que devolvia antes da migration para 20 cards da cópia (comparar com o resultado guardado antes de aplicar).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration + `_down`** (guardas de md5 das 2; `_down` restaura os 2 textos; não há `_down_drop`, porque nada novo é criado).
- [ ] **Step 4: Aplicar e diff-validar** (`_kanban_derivar_lote`: as 2 declarações, as 2 atribuições e a linha da junção final; `kanban_mover`: a declaração de `lim`, o bloco do avanço além do limite e o destino do `soltar`); anotar os md5 DEPOIS.
- [ ] **Step 5: Rodar e ver passar** — este arquivo + `tests/integration/kanban-auto.test.ts` + `corvo-transicoes.test.ts` + `obrig-trava-rpc.test.ts` + `obrig-envio.test.ts` + os testes que citam `kanban_mover` ou `_kanban_derivar_lote` (`grep -ln "kanban_mover\|_kanban_derivar_lote" tests/integration`), por caminho literal → PASS.
- [ ] **Step 6: Medir** — `kanban_previa_recalculo` da loja inteira da cópia com a config ativa, antes e depois; anotar os tempos no cabeçalho.
- [ ] **Step 7: Ensaiar a volta** (`_down`, md5 de antes conferidos, reaplicar, PASS).
- [ ] **Step 8: Commit** — `feat(db): card nao sai da coluna com campo obrigatorio vazio`.

### Task 7: Tela — biblioteca pura (catálogo, régua, veredito, limite, erro)

**Files:**
- Create: `src/lib/obrigatorios/catalogo.ts`, `src/lib/obrigatorios/regra.ts`, `src/lib/obrigatorios/saida.ts`, `src/lib/obrigatorios/saida-kanban.ts`, `src/lib/obrigatorios/erro.ts`
- Modify: `src/lib/erro-mensagem.ts` (ramo novo antes do genérico de `P0001`), `src/lib/kanban-auto.ts` (só o tipo: `AcaoDrop` ganha `"bloquear_obrigatorio"`)
- Test: `tests/unit/obrigatorios-regra.test.ts`, `tests/unit/obrigatorios-saida.test.ts`, `tests/unit/obrigatorios-saida-kanban.test.ts`, `tests/unit/erro-mensagem-obrigatorios.test.ts`, `tests/integration/obrig-anti-drift.test.ts`

**Interfaces — Produces:**
```ts
// catalogo.ts
export type CampoObrigatorio = { key: string; rotulo: string; aviso?: string };
export const OBRIG_CAMPOS: readonly CampoObrigatorio[];            // 39, ordem e rótulos de 7.4
export const OBRIG_ROTULO: ReadonlyMap<string, string>;
export const OBRIG_UNIDADES: Readonly<Record<string, readonly string[]>>; // ≡ _obrig_unidades()
// regra.ts
export type Fluxo = "proprio" | "comprado";
export type ObrigConfig = { permitidos: string[]; colunas: Record<Fluxo, Record<string, string>>; exigeEnvio: boolean };
export function lerObrigConfig(tenantConfig: unknown, permitidos: unknown): ObrigConfig; // forma inválida = vazio, nunca lança
export function fluxoDaOrigem(origem: string | null | undefined): Fluxo;
export function colunasEfetivas(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[]): Record<string, string>; // ≡ _obrig_colunas_efetivas
export function exigidosNaPosicao(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[], statusGate: string | null | undefined): string[];
export const OBRIG_NA_COMPRADO: readonly string[];                 // ≡ _obrig_na_comprado()
export function veredito(exigidos: string[], depois: Record<string, boolean>, unidades: string[], regra3: boolean): string[]; // [] = pode salvar
export function colunasOrfas(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[]): string[]; // chaves cuja coluna sumiu (C7)
// saida.ts (D9)
export type LimiteObrig = { limite: string | null; faltam: string[] };
export function limiteObrig(fluxo: string[], colunas: Record<string, string>, cond: Record<string, boolean>, status: string | null | undefined): LimiteObrig; // ≡ _obrig_limite_puro
export function destinoOk(fluxo: string[], limite: string | null, para: string): boolean;                       // ≡ _obrig_destino_ok
export function caparDerivacao(d: Derivacao, fluxo: string[], lim: LimiteObrig): Derivacao;                     // ≡ _obrig_capar_derivacao
// saida-kanban.ts (D9 ligada ao kanban; puro)
export function limiteDoModelo(modelo: ModeloKanban, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): LimiteObrig; // { limite: null, faltam: [] } sem obrigatório ativo, card sem Ordem ou lançado
export function derivarComObrig(modelo: ModeloKanban, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): Derivacao; // caparDerivacao(derivarModelo(...))
export function posicaoParaObrig(modelo: ModeloKanban, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): string | null; // ≡ _obrig_posicoes: statusParaGate sobre derivarComObrig; null = Reprovado ou sem Ordem
export function destinoDropComObrig(modelo: ModeloKanban, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>, para: string): DestinoDrop; // mesma ordem do kanban_mover (Task 6B)
export function moverDiretoPermitido(modelo: ModeloKanban, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>, para: string): { ok: true } | { ok: false; faltam: string[] }; // chave desligada
// erro.ts
export type FaltasObrigatorios = { tipo: "salvar" | "envio" | "mover"; porCard: Record<string, string[]>; aMais: number };
export function faltasDoErro(e: unknown): FaltasObrigatorios | null;
export function rotulosDasFaltas(chaves: string[]): string[];
```
`statusGate` é SEMPRE o de `posicaoParaObrig` (null = Reprovado ou card sem Ordem de Criação: nada exigido); nenhuma tela desta frente passa para `exigidosNaPosicao` uma posição tirada de `statusParaGate` sem o teto. `destinoDropComObrig` segue a mesma ordem do `kanban_mover`: (1) destino adiante da posição atual e além do limite → `{ acao: "bloquear_obrigatorio", status: atual, faltando: faltam }`, sem consultar `destinoDrop`; (2) senão `destinoDrop(...)`; (3) se a ação for `soltar`, o `status` é o `alvo` de `derivarComObrig` e, se for igual ao atual, a ação vira `nada`. `aviso` de `fornecedor_definido`: "No produto interno, o fornecedor vem do cadastro do Tecido 1."; de `dimensoes_preenchidas`: "Conta só com as três medidas."; de `subcategoria2_definida`: o aviso que já existe em `CONDICOES` (`kanban-condicoes.ts:61`), repetido também em `subcategoria1_definida`.
Textos de `mensagemErro` (todos os erros novos do banco têm tradução aqui):
- `obrigatorios_faltando`, 1 card → `Para salvar nesta etapa, preencha: NCM, Categoria.`; vários → `N card(s) estão com campos obrigatórios vazios. Nada foi alterado.`
- `obrigatorios_faltando_envio` → `Para enviar, preencha: NCM, Categoria.` (a tela da Explosão acrescenta "no card do produto" — Task 9).
- `obrigatorios_faltando_mover`, 1 card → `Para sair desta etapa, preencha: NCM, Categoria.`; vários → `N card(s) não podem avançar: há campos obrigatórios vazios. Nada foi movido.`
- `grade_inicial_ja_existe`, `mo_inicial_ja_existe`, `card_inicial_ja_existe`, `card_inicial_so_bom`, `porta_inicial_indisponivel` → `Este card já tinha dados gravados. Recarregue a página e tente de novo.`
- `massa_campo_invalido` → `Um dos campos escolhidos não pode ser alterado em massa.`; `massa_indisponivel` → `A edição em massa está indisponível no momento.`
- `obrigatorios_config_invalida` → `A configuração dos campos obrigatórios está inválida. Recarregue a página e tente de novo.`; `obrigatorios_campo_desconhecido` → `Um dos campos escolhidos não existe mais na lista. Recarregue a página.`; `obrigatorios_so_super_admin` → `Só o super admin altera a lista de campos que a loja pode exigir.`

- [ ] **Step 1: Testes que falham** — `obrigatorios-regra.test.ts` roda TODOS os casos `regua` e `veredito` de `tests/fixtures/obrigatorios-casos.json` em `exigidosNaPosicao` e `veredito` (mesmos esperados do SQL) + `lerObrigConfig` com lixo (`null`, lista no lugar de objeto, `{"proprio": []}`, valor numérico) devolve vazio; `obrigatorios-saida.test.ts` roda TODOS os casos `saida` em `limiteObrig`, `destinoOk` e `caparDerivacao`; `obrigatorios-saida-kanban.test.ts`: `sem_config_igual_a_hoje` (as funções devolvem o mesmo que `derivarModelo`/`destinoDrop`/`statusParaGate` para os casos de `tests/fixtures/kanban-auto-casos.ts`); `derivacao_para_no_limite`; `posicao_segue_o_limite`; `drop_alem_do_limite_bloqueia` (destino manual) e `mover_auto_alem_do_limite` (destino automático: `bloquear_obrigatorio` com os campos, não `bloquear_ja_cumprida`); `soltar_vai_ate_o_limite`; `drop_ate_o_limite_segue`; `drop_para_tras_e_reprovado_livres`; `direto_alem_do_limite_nao_ok`; `card_sem_ordem_livre`; `comprado_usa_colunas_do_fluxo_comprado`; `erro-mensagem-obrigatorios.test.ts`: `faltasDoErro` lê `obrigatorios_faltando: a=ncm_preenchido,categoria_definida;b=ncm_preenchido;+3` e as formas `_envio` e `_mover` (com o `tipo` certo), devolve `null` para outro `P0001`, e `mensagemErro` dá cada um dos textos acima; `obrig-anti-drift.test.ts` (banco): `_obrig_catalogo()` = chaves de `OBRIG_CAMPOS` na ordem, `_obrig_unidades()` = `OBRIG_UNIDADES`, `_obrig_na_comprado()` = `OBRIG_NA_COMPRADO`, toda chave está em `CONDICOES` com módulo `planejamento` ou `desenvolvimento`, e `posicao_cliente_igual_banco` (kanban automático ligado; para um card parado no teto, um já adiante, um fixado em coluna manual, um Reprovado e um sem Ordem: `posicaoParaObrig`, alimentada com a config e as condições lidas do banco, = `_obrig_posicoes` e, salvo o sem Ordem, = `_kanban_status_gate`; e `destinoDropComObrig` = a resposta de `kanban_mover` nos casos `mover_auto_alem_do_limite` e `soltar_vai_ate_o_limite`).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** (os 5 arquivos, por caminho literal) + `tests/unit` do kanban (`grep -ln "kanban-auto" tests/unit`), build e tsc.
- [ ] **Step 5: Commit** — `feat(obrigatorios): catalogo, regua, veredito e limite no cliente`.

### Task 8: Tela — Config da Loja (nível 1 e nível 2)

**Files:**
- Create: `src/components/admin/CamposObrigatoriosSuperAdminCard.tsx`, `src/components/admin/CamposObrigatoriosCard.tsx`, `src/hooks/useObrigConfig.ts`
- Modify: `src/routes/_authenticated/admin/configuracoes.tsx` (estado `cfg`, leitura, mapas `cfg:*`, descrição das mudanças, montagem dos 2 cards), `src/lib/config-loja-colab.ts` (`COLUNAS_PAGINA` 30 → 32, `rotuloColuna`, `serializarColuna`), `src/lib/audit-legivel.ts` e `src/lib/auditoria/mascara.ts` (rótulos e lista permitida de `tenant_config.obrig_colunas`, `tenant_config.obrig_exige_envio`, `tenant_config_obrig_permitidos.campos`)
- Test: `tests/unit/config-loja-obrigatorios.test.ts` (+ os anti-drift de UI que já existem)
- Ler antes: `docs/regras/config-da-loja.md`, `ui-edicao.md`, `colaboracao-e-carga.md`; como `explosao_requisitos` e `loss_padrao` entraram na página (`configuracoes.tsx:204-207, 292-294, 376-399, 1476-1487, 1778`).

**Interfaces — Consumes:** `OBRIG_CAMPOS`, `lerObrigConfig`, `colunasOrfas` (Task 7); RPC `obrig_definir_permitidos`; `salvar_config_loja` com as 2 chaves.
**Produces:** query `["obrig-permitidos", tenantId]` (`select campos from tenant_config_obrig_permitidos`, lança erro de leitura) usada também pelas Tasks 9, 10 e 10B via `useObrigConfig(tenantId): { cfg: ObrigConfig; pronto: boolean; erro: boolean }` em `src/hooks/useObrigConfig.ts`.

Comportamento:
- **Nível 1** (`CamposObrigatoriosSuperAdminCard`, só renderiza com `isSuperAdmin`): título "Campos que a loja pode exigir"; lista dos 39 por grupo (Planejamento / Desenvolvimento) com caixa de marcar e o `aviso`; rascunho local; botão **Salvar lista** próprio (chama a RPC; nada grava antes dele); texto de ajuda: "Tirar um campo daqui desliga a exigência dele na loja. A coluna escolhida fica guardada."
- **Nível 2** (`CamposObrigatoriosCard`, para quem abre a Config da Loja): título "Campos obrigatórios"; texto de ajuda: "A partir da coluna escolhida, o card só salva com o campo preenchido e não avança para a coluna seguinte enquanto ele estiver vazio."; só os campos marcados no nível 1; por campo, um seletor "A partir de" com as colunas do board + "Não exigir" e, se a loja usa Produto Acabado/Importado, um segundo seletor "Comprados: a partir de" com as colunas de `revenda_kanban_colunas` (campo de `OBRIG_NA_COMPRADO` aparece como "não se aplica", sem seletor); interruptor `Exigir também ao enviar à Explosão e ao enviar para PCP` (R1); aviso âmbar por campo cuja coluna sumiu do board ("A coluna escolhida não existe mais: este campo não está sendo exigido."); lista vazia = "Nenhum campo liberado para esta loja." Entra no rascunho `cfg` da página e grava no Salvar da página (compare-and-set por coluna); `data-colab-path="cfg:obrig_colunas"` e `"cfg:obrig_exige_envio"`.

- [ ] **Step 1: Teste que falha** — `config-loja-obrigatorios.test.ts`: `COLUNAS_PAGINA` contém as 2 chaves; `montarMudancas` manda `obrig_colunas` só quando mudou e com `_base` do valor carregado; "Não exigir" REMOVE a chave do mapa (não grava string vazia); trocar a coluna do fluxo próprio não toca o mapa `comprado`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** os 2 cards, o hook e a ligação na página.
- [ ] **Step 4: Rodar e ver passar** + `npm run build` + `npx tsc --noEmit 2>&1 | grep TS2304` (vazio) + os testes anti-drift de UI (`grep -ln "ui-padroes\|anti-drift" tests/unit | head`).
- [ ] **Step 5: Conferir na cópia local** (prévia do coordenador): super admin marca 2 campos e salva; admin da loja não vê o card do nível 1, vê os 2 campos, escolhe coluna, salva; Auditoria mostra as duas gravações com autor e hora, na área Configurações.
- [ ] **Step 6: Commit** — `feat(config-loja): campos obrigatorios em 2 niveis`.

### Task 9: Tela — Sheet do Planejamento/Desenvolvimento, "Enviar à Explosão" e "Enviar para PCP"

**Files:**
- Create: `src/components/shared/AvisoObrigatorios.tsx`, `src/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha.ts`
- Modify: `src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts` (pré-checagem antes de `salvarCardPlanejamento`; ramo do `onError`; passo do preço do comprado; portas de criação nas linhas 790 e 803), `src/components/planejamento/planejamento-detail/ficha/persistir-bom.ts` (`gravarBomCompletoDuplicado`, linhas 202-229: passa a chamar `salvar_card_planejamento_inicial`), `src/components/planejamento/PlanejamentoDetail.tsx` (aviso junto da barra de ações), `src/components/planejamento/planejamento-detail/ficha/envio-explosao.ts` e `src/components/planejamento/planejamento-detail/useEnviarExplosao.ts` (faltas do envio), `src/components/producao/explosao/ExplosaoDetail.tsx` (aviso e erro do "Enviar para PCP", em torno das linhas 1174, 1259 e 1668)
- Test: `tests/unit/obrigatorios-ficha.test.ts`, `tests/unit/envio-explosao-obrigatorios.test.ts`
- Ler antes: `docs/regras/planejamento-sheet.md`, `explosao-cad-loss.md`, `ui-edicao.md`; `usePlanejamentoSave.ts:560-720` (ordem do Salvar; a pré-checagem da Categoria é o modelo de "recusa antes de gravar") e `:983-1042` (passo do preço do comprado); `ficha/useFichaKanban.ts` (mapa de condições e `statusGate`).

**Interfaces — Consumes:** Task 7; `useObrigConfig` (Task 8); o mapa de condições salvo do card (`useFichaKanban`); `avaliar_condicoes_kanban(_ids)` (Explosão).
**Produces:**
```ts
// obrigatorios-ficha.ts (puro)
export type EntradaPrevisao = {
  exigidos: string[];                       // exigidosNaPosicao com posicaoParaObrig do card salvo
  condSalva: Record<string, boolean>;       // avaliar_condicoes_kanban do card
  header: Record<string, unknown>;          // o payload que o Salvar vai mandar
  base: Record<string, unknown>;            // o cabeçalho carregado do servidor
  blocos: { tecidos?: boolean; aviamentos?: boolean; insumos?: boolean; grade?: boolean; colaboradores?: boolean; mo?: boolean }; // o que este Salvar regrava E mudou
  rascunho: { aviamentos: number; insumos: number; tecidosComCor: number; gradeTotal: number; modelistas: number; piloteiros: number; moComValor: number };
  comprado: boolean;
};
export const COND_INDETERMINADAS: readonly string[];                  // as que o cliente NÃO sabe calcular
export function unidadesDoSalvar(e: EntradaPrevisao): string[];       // col:* por diferença normalizada ('' = null, texto aparado) + tab:* dos blocos
export function condicoesDepois(e: EntradaPrevisao): Record<string, boolean>; // condSalva sobreposta pelas que o rascunho decide e pelas indeterminadas tocadas
export function preverSalvar(e: EntradaPrevisao): string[];           // veredito(exigidos, condicoesDepois, unidadesDoSalvar, true); [] = pode
export function headerSoMudancas(header: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown>; // só as chaves cujo valor normalizado difere da base
// AvisoObrigatorios.tsx
export function AvisoObrigatorios(props: { faltam: string[]; titulo?: string }): JSX.Element | null; // role="alert"; lista os rótulos
```
`condicoesDepois` decide pelo rascunho, com a mesma conta do banco: as de coluna do cabeçalho (texto aparado ≠ vazio; número > 0; lista com ≥ 1; Dimensões = as três > 0; Coleção = texto OU id); `aviamento_definido` = `rascunho.aviamentos > 0`; `insumo_definido`; `tecido_com_variante`; `grade_preenchida` = `gradeTotal > 0`; `modelista_definido`; `piloteiro_definido`; `servico_mo_preenchido`.
**Condições indeterminadas (o cliente não calcula):** `COND_INDETERMINADAS` = `fornecedor_definido`, `grade_todas_variantes`, `tecido_planejado` e, em card comprado, `preco_venda_preenchido` e `preco_atacado_preenchido`. Regra: se alguma unidade mudada neste Salvar pertence a uma indeterminada (pelo mapa `OBRIG_UNIDADES`), `condicoesDepois` a devolve como **cumprida** (otimista) e a decisão fica com o banco; se nenhuma unidade dela mudou, vale o valor salvo. Assim a prévia nunca recusa o que o banco aceitaria (exemplo: Fornecedor exigido e vazio; a pessoa escolhe um Tecido 1 cujo artigo tem fornecedor → a prévia deixa passar e o banco, que reavalia depois de gravar, aceita). O banco continua sendo quem decide: se a previsão deixar passar e o banco recusar, o mesmo aviso aparece com a lista do banco.

Comportamento:
- Com card numa posição com exigidos vazios, o Sheet mostra o aviso fixo logo acima da barra de ações, junto do Salvar: "Campos obrigatórios nesta etapa: NCM, Categoria." (sai quando tudo estiver preenchido no rascunho). É a leitura adotada de "aviso no lugar do Salvar" (seção 6.5 do desenho): o botão Salvar continua no lugar, porque preencher só o obrigatório tem de poder salvar.
- Com exigido vazio na posição do card, o cabeçalho que vai para `salvar_card_planejamento` é `headerSoMudancas(payload, base)` (a RPC só grava as chaves presentes); sem exigido vazio, o payload segue como hoje.
- **Preço do comprado antes do núcleo:** em card comprado, quando `preco_venda_preenchido` ou `preco_atacado_preenchido` é exigido e está vazio no salvo e o rascunho traz preço/markup novo, o passo do preço (`salvar_precos_fixo_*`/`salvar_markups_*`, hoje em `usePlanejamentoSave.ts:983-1042`, depois do núcleo) roda ANTES do núcleo. Gravar só o preço sempre passa (C12), então nada fica pela metade; se o núcleo for recusado em seguida, o preço já está salvo e o aviso não o cobra de novo. Nos demais casos a ordem fica como hoje.
- No card novo, a grade do comprado (`usePlanejamentoSave.ts:790`) passa a chamar `salvar_grade_revenda_inicial` e a M.O. (`:803`) passa a chamar `salvar_modelo_servico_mo_inicial`; o Duplicar (`gravarBomCompletoDuplicado`) passa a chamar `salvar_card_planejamento_inicial` (Task 3C).
- Clique em Salvar com `preverSalvar` ≠ `[]`: nenhuma chamada ao servidor; o aviso passa a "Para salvar, preencha: …" e um toast repete; o rascunho fica intacto.
- Recusa do banco (`faltasDoErro(e)` ≠ null) no `onError`: mesmo aviso, sem cair no merge/retry de conflito e sem toast genérico.
- "Enviar à Explosão": `pendenciasEnvioExplosao` ganha a entrada `obrigFaltando: string[]` (rótulos dos exigidos vazios, só com `cfg.exigeEnvio`) e as soma à lista "Para enviar, falta"; `useEnviarExplosao` trata `obrigatorios_faltando_envio` com `mensagemErro`.
- "Enviar para PCP" (tela da Explosão, R1): com `cfg.exigeEnvio` e produto ainda não enviado, a tela lê as condições do card e calcula a posição por `posicaoParaObrig` (`avaliar_condicoes_kanban` com o `modelo_id` do CAD; falha de leitura = não bloqueia, o banco decide) e, havendo exigido vazio, mostra junto do botão "Para enviar para PCP, preencha no card do produto: NCM, Categoria." e não chama o servidor; a recusa do banco (`obrigatorios_faltando_envio`) mostra o mesmo texto e não cai no caminho de conflito. Salvar sem enviar e "Reenviar para PCP" não mudam.

- [ ] **Step 1: Testes que falham** — `obrigatorios-ficha.test.ts`: `so_ncm_passa`; `nome_mais_ncm_faltando_categoria_recusa`; `header_reenviado_igual_nao_e_mudanca` (`''` × null, espaço no fim, array igual); `header_legado_so_mudancas` (base com medida de 3 casas, `0` no peso, NCM sem máscara e `tecidos_planejados` em texto antigo diferente do derivado; o payload montado pelo construtor real do Salvar mudando só o NCM → `headerSoMudancas` devolve só `ncm`); `corrigir_ncm_com_categoria_faltando_passa` (R3); `primeiro_aviamento_passa`; `consumo_mudou_com_aviamento_exigido_passa` (R3) × `consumo_mudou_sem_aviamento_exigido_recusa`; `semana_e_data_juntas_passam`; `tecido_com_fornecedor_preenche_fornecedor_passa` (Fornecedor exigido vazio; bloco de tecidos mudou → `[]`); `grade_todas_cores_passa` ("Grade (todas as cores)" exigida vazia; bloco da grade mudou → `[]`); `indeterminada_nao_tocada_vale_o_salvo` (Fornecedor exigido vazio; muda só `nome` → `["fornecedor_definido"]`); `comprado_ignora_preco_no_header`; `sem_exigidos_passa`. `envio-explosao-obrigatorios.test.ts`: com `exigeEnvio` e NCM vazio a lista ganha "NCM"; com `exigeEnvio=false` não ganha; a função pura que decide o aviso do "Enviar para PCP" (extraída de `ExplosaoDetail.tsx` para `obrigatorios-ficha.ts` como `faltasEnvioPcp(cfg, exigidos, cond, jaEnviado)`) devolve `[]` para produto já enviado e para leitura de condições ausente.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** (a pré-checagem entra logo antes do bloco `if (isEdit && modeloId)` que chama o núcleo; card novo não confere — C13).
- [ ] **Step 4: Rodar e ver passar** + regressão `tests/unit` do Salvar do Sheet e da Explosão (`grep -ln "usePlanejamentoSave\|save-ficha\|ExplosaoDetail\|persistir-bom" tests/unit`), build e tsc.
- [ ] **Step 5: Conferir na cópia local** nos dois quadros (Planejamento e Desenvolvimento): os casos `so_ncm`, `nome_mais_ncm`, `corrigir_ncm` e `tecido_com_fornecedor` em tela, mais Reprovado e card antes da coluna (salvam); comprado com Preço exigido vazio: digitar o preço e mudar o nome → o preço fica salvo e o aviso não pede o preço; Duplicar um card numa coluna exigida (a cópia nasce com o BOM); Explosão: 1º "Enviar para PCP" com NCM vazio (avisa e não envia) e "Reenviar para PCP" (envia).
- [ ] **Step 6: Commit** — `feat(sheet): aviso e trava dos campos obrigatorios no Salvar e nos envios`.

### Task 10: Tela — Produto Acabado, Produto Importado, Editar em massa e Lista tipo Excel

**Files:**
- Modify: `src/components/produto-acabado/ProdutoAcabadoSheet.tsx` (em torno de `:868` e do passo do preço em `:912-913`), `src/components/produto-importado/ProdutoImportadoSheet.tsx` (`:1078` e o passo do preço em `:700`), `src/hooks/useMaoObraModelo.ts` (`:72`, erro da M.O.), `src/components/planejamento/BulkEditDialog.tsx` (`:95-175`), `src/lib/produto-grade/salvar.ts` (`textoErroSalvar`), `src/lib/produto-grade/grade-revenda.ts` (erro do `salvar_grade_revenda`)
- Create: `src/lib/obrigatorios/previa-massa.ts`, `src/lib/obrigatorios/previa-produto.ts`
- Test: `tests/unit/obrigatorios-previa-massa.test.ts`, `tests/unit/obrigatorios-produto.test.ts`
- Ler antes: `docs/regras/produto-acabado-importado.md`, `ui-edicao.md`.

**Interfaces — Consumes:** Tasks 7 e 8; RPC `editar_cards_em_massa(_grupos)`; `avaliar_condicoes_kanban(_ids)`.
**Produces:**
```ts
// previa-massa.ts (puro)
export type CardMassa = { id: string; nome: string; ref: string | null; origem: string | null; statusGate: string | null; cond: Record<string, boolean> }; // statusGate = posicaoParaObrig do card
export type BloqueioMassa = { id: string; nome: string; ref: string | null; faltam: string[] };
export function previaMassa(i: { cards: CardMassa[]; patchPorCard: (id: string) => Record<string, unknown>; cfg: ObrigConfig; ordem: (origem: string | null) => string[] }): BloqueioMassa[];
// previa-produto.ts (puro)
export type TipoProduto = "pa" | "pi";
export function unidadesDoProduto(tipo: TipoProduto, rascunho: Record<string, unknown>, base: Record<string, unknown>, variantesMudaram: boolean): string[]; // pa:*/pi:* + tab:produto_*_variantes
export function previaProduto(i: { tipo: TipoProduto; exigidos: string[]; cond: Record<string, boolean>; rascunho: Record<string, unknown>; base: Record<string, unknown>; variantesMudaram: boolean }): string[]; // [] = pode enviar
```
(`patchPorCard` já traz a data do grupo de cada card; as condições de coluna são sobrepostas pelo patch; as unidades são as chaves do patch cujo valor muda, como `col:*`; a regra 3 vale — `veredito(…, true)`.)
`previaProduto` decide pelo rascunho só as condições que o Salvar do produto de fato preenche no card (7.4): no Acabado, Categoria, Subcategoria 1 e 2, Linha, Fornecedor e Foto do Modelo; no Importado, Linha, Fornecedor e Foto do Modelo. Preço para venda e Preço de atacado são **indeterminadas** nos dois (o servidor recalcula o preço do card a partir do markup/preço fixo na mesma chamada): com unidade de preço mudada, contam como cumpridas e o banco decide. Coleção, Subcoleção e Lançamento (e, no Importado, Categoria e Subcategorias) são "outra mudança" nesta tela, igual ao banco: a prévia e o banco dão o mesmo veredito.

Comportamento:
- **Editar em massa (C9):** ao aplicar, lê as condições dos cards escolhidos (falha de leitura = erro, nada gravado), calcula `previaMassa`; havendo bloqueio, não chama o servidor e mostra no próprio diálogo "N card(s) ficariam com campo obrigatório vazio. Nada foi alterado." com a lista (nome/REF → campos); sem bloqueio, chama `editar_cards_em_massa` com os grupos de `planejarDatasEmMassa` (uma chamada; sai o `gravarPlano` por grupo e o ramo de gravação parcial). Recusa do banco → mesma lista, com os nomes dos cards da seleção.
- **PA/PI:** o Salvar grava produto a produto (uma chamada por produto, como hoje). Antes de `salvar_produto_*`, para cada produto ligado a card, calcula `previaProduto` com o mapa `pa-kanban-cond`/`pi-kanban-cond` e `exigidos` = `exigidosNaPosicao` com `posicaoParaObrig` do card; bloqueado → aquele produto não é enviado, fica como "editado" e o `AvisoObrigatorios` na barra do Sheet diz o produto e os campos (quando o campo que falta só se preenche pelo Sheet do card, o aviso diz "preencha no card do produto"); os demais produtos gravam. Recusa do banco → mesmo aviso.
- **Preço do comprado antes do lote:** quando Preço para venda/atacado é exigido e está vazio no salvo e o rascunho do produto traz preço fixo novo, `salvar_precos_fixo_produto_acabado` (`ProdutoAcabadoSheet.tsx:912-913`) e `salvar_precos_fixo_produto_importado` (`ProdutoImportadoSheet.tsx:700`) rodam ANTES de `salvar_produto_*` daquele produto (produto já existente; em produto novo a ordem não muda, porque não há card a conferir). Nos demais casos a 2ª chamada segue depois e não roda quando a 1ª foi recusada (já é assim: a 1ª lança).
- **M.O. nos cartões do PA/PI:** `useMaoObraModelo` traduz a recusa (`faltasDoErro`) e mostra "Para salvar nesta etapa, preencha no card do produto: …"; o rascunho da M.O. fica intacto.
- **Lista tipo Excel e grade do comprado:** só a tradução — a linha recusada mostra "Para salvar nesta etapa, preencha: …" (resultado parcial por linha continua como hoje). Na Lista tipo Excel a trava é dura (R2): o texto acrescenta "Nesta lista é preciso preencher todos de uma vez; para preencher aos poucos, abra o card."

- [ ] **Step 1: Testes que falham** — `obrigatorios-previa-massa.test.ts`: `sem_bloqueio_lista_vazia`; `lista_todos_os_bloqueados` (3 de 5); `patch_que_preenche_o_exigido_libera`; `patch_que_corrige_o_exigido_libera` (R3); `categoria_zera_subcategoria_bloqueia`; `data_por_grupo` (card cujo grupo recebe data e tem Data planejada exigida passa). `obrigatorios-produto.test.ts`: `fornecedor_preenchido_passa`, `composicao_com_fornecedor_vazio_recusa`, `pa_categoria_preenchida_passa`, `pi_categoria_e_outra_mudanca_recusa`, `colecao_no_produto_e_outra_mudanca_recusa`, `pa_markup_preenche_preco_passa` (Preço para venda exigido vazio; só o markup muda → `[]`), `produto_sem_card_passa`, `textoErroSalvar` traduz a recusa.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** + testes existentes do diálogo em massa (`grep -ln "BulkEdit\|planejarDatasEmMassa" tests/unit`), build e tsc.
- [ ] **Step 5: Conferir na cópia local** — Editar em massa com 1 bloqueado entre 3 (nada muda, lista aparece); PA e PI com Fornecedor exigido; PA com Preço exigido vazio (digitar o preço e mudar a composição → preço salvo, aviso sem o preço); M.O. num cartão de PA com NCM exigido vazio (recusa com o texto); Lista tipo Excel com NCM exigido.
- [ ] **Step 6: Commit** — `feat(obrigatorios): PA, PI, editar em massa e lista tipo Excel`.

### Task 10B: Tela — o card não sai da coluna com obrigatório vazio (D9)

**Files:**
- Modify: `src/lib/kanban-auto-ui.ts` (`dropBloqueado`, `textoFaixaDrop`, `notaMoverPara`, `toastDoMover`, `proximaFalta`), `src/routes/_authenticated/criacao.desenvolvimento.tsx` (arraste: `:297`, `:666`, `:699-715`, `:982`), `src/components/planejamento/planejamento-detail/ficha/etapa-mover.ts`, `etapa-kanban.ts`, `useMoverEtapa.ts`, `useFichaKanban.ts` e `envio-explosao.ts` ("Mover para…", seletor de etapa, selo e gate do envio no Sheet), `src/hooks/useSeloMover.ts` ("Mover para…" dos cartões de PA/PI), `src/components/manual/OQueFaltaPanel.tsx`, `src/lib/kanban-status.ts`, `src/lib/etapas-pl-config.ts`, `src/components/desenvolvimento/ModeloDetailPanel.tsx` (só a troca de chamada)
- Test: `tests/unit/obrigatorios-ui-mover.test.ts`
- Ler antes: `docs/regras/kanban.md`, `ui-edicao.md`; 7.5b e 7.7 deste plano; os chamadores de `derivarModelo(`, `destinoDrop(` e `statusParaGate(` (`grep -rn "derivarModelo(\|destinoDrop(\|statusParaGate(" src --include="*.ts" --include="*.tsx"`).

**Interfaces — Consumes:** `saida-kanban.ts` inteiro (Task 7); `useObrigConfig` (Task 8).
**Produces:** nenhuma função nova. TODO chamador de `derivarModelo(`, `destinoDrop(` e `statusParaGate(` fora de `src/lib/kanban-auto.ts`, de `src/lib/obrigatorios/` e de `src/lib/corvo/` passa a usar `derivarComObrig`, `destinoDropComObrig` e `posicaoParaObrig` (regra "Posição no cliente" das Global Constraints). Onde o chamador é função pura sem acesso à config (caso de `kanban-status.ts` e `etapas-pl-config.ts`), ela ganha o parâmetro `obrig: ObrigConfig` e quem a chama passa `useObrigConfig(...).cfg`. Anti-drift no teste: fora das 3 pastas acima, `grep` por `derivarModelo(`, `destinoDrop(` e `statusParaGate(` em `src` não acha nada.

Comportamento:
- **Quadro do Desenvolvimento, arraste:** a faixa do arraste e o toast usam `destinoDropComObrig` (chave ligada) ou `moverDiretoPermitido` (chave desligada). Bloqueado → a coluna de destino mostra "Para sair desta etapa, preencha: NCM, Categoria." e o solte não chama o servidor. Resposta `bloquear_obrigatorio` do `kanban_mover` e erro `obrigatorios_faltando_mover` do `UPDATE` direto → o mesmo texto, e o card volta para a coluna de origem na tela.
- **"Mover para…"** (Sheet e cartões de PA/PI) e **seletor de etapa do Sheet:** as colunas além do limite aparecem desabilitadas com a nota "Preencha antes: NCM, Categoria."; voltar e Reprovado ficam livres.
- **Selo "próxima etapa / o que falta":** com o card parado no limite, `proximaFalta` mostra os campos obrigatórios que faltam (vêm em `faltando` da derivação com o teto; os rótulos já existem em `CONDICOES`).
- Leitura de `useObrigConfig` ainda não pronta ou com erro: a tela não bloqueia nada e usa a derivação sem teto (o banco decide).

- [ ] **Step 1: Testes que falham** — `obrigatorios-ui-mover.test.ts`: `textos` (`textoFaixaDrop`, `notaMoverPara` e `toastDoMover` dão "Para sair desta etapa, preencha: …" para a ação `bloquear_obrigatorio`; `dropBloqueado` = true); `proxima_falta_no_limite` (mostra os campos obrigatórios); `plano_mover_direto_bloqueado` (`planoMoverEtapa` com a chave desligada e destino além do limite não devolve plano de `update`); `sem_chamador_sem_teto` (o anti-drift do `grep` descrito acima).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar** + `tests/unit` do kanban (`grep -ln "kanban-auto\|etapa-mover\|useSeloMover\|kanban-status\|etapas-pl" tests/unit`), build e tsc.
- [ ] **Step 5: Conferir na cópia local**, com a chave do kanban LIGADA e depois DESLIGADA: card na coluna exigida com NCM vazio não avança por arraste nem por "Mover para…" (texto com o nome do campo), inclusive para uma coluna automática adiante; volta para a coluna anterior e vai para Reprovado; preenche o NCM e avança (com a chave ligada, sozinho ao salvar); card duas colunas antes para na coluna exigida; card fixado numa coluna manual antes da exigida, quando solto, para na exigida; card que já estava adiante não recua; o aviso "Campos obrigatórios nesta etapa" do Sheet mostra só os campos da coluna em que o card parou.
- [ ] **Step 6: Commit** — `feat(kanban): card nao sai da coluna com campo obrigatorio vazio (tela)`.

### Task 11: Manual, regras da área e ordem do deploy

**Files:**
- Create: `docs/regras/campos-obrigatorios.md`
- Modify: `CLAUDE.md` (uma linha no mapa: "Campos obrigatórios, `obrig_*`, `_obrig_*`, `src/lib/obrigatorios/` → `campos-obrigatorios.md` + `kanban.md` + `config-da-loja.md`"), `docs/regras/kanban.md` (o teto da D9 na derivação e no `kanban_mover`; exceção à regra P-234 do modo manual), `config-da-loja.md` (32 colunas), `planejamento-sheet.md`, `produto-acabado-importado.md`, `explosao-cad-loss.md` (o envio ao PCP confere os obrigatórios no 1º envio), `seguranca.md` (`_obrig_conferir_direto` é a única `_obrig_*` concedida a `authenticated`, e por quê), `auditoria.md` (tabela `tenant_config_obrig_permitidos`, área Configurações), `colaboracao-e-carga.md` (ramo novo do `onError` do Sheet: recusa de obrigatório não é conflito), `deploys-e-volta.md` (uma frase cada, apontando para o arquivo novo), `src/lib/manual/conteudo/criacao.ts` (seção nova) e o conteúdo da Config da Loja no Manual (`grep -rn "Requisitos" src/lib/manual/conteudo/ | head`)
- Test: os testes do Manual que já existem (`grep -ln "manual" tests/unit | head`)

- [ ] **Step 1: Escrever `docs/regras/campos-obrigatorios.md`** (até 80 linhas, estado atual): os 2 níveis e onde cada um mora; a régua (posição de antes, sem etapa = sem status ou sem Ordem, Reprovado, coluna órfã) e por que a gravação direta usa o status gravado da linha antiga; a regra D8 em 4 linhas, com R2 e R3; as duas portas da trava e a lista fechada de RPCs; as portas de criação e a GUC `app.obrig_criacao`; as tabelas 7.5 e 7.5b resumidas (trava/passa); a D9 (teto, limite, as 3 chamadas de 7.7); o envio (D6/R1, só no 1º envio ao PCP); catálogo, isentas e exclusões de 7.4; como acrescentar um campo (catálogo SQL + `OBRIG_CAMPOS` + unidade nos dois mapas + retrato + fixture); como cobrir uma tela nova (RPC chama `_obrig_antes/_depois` e entra em `lista_fechada`); md5 ANTES/DEPOIS das 14 funções redefinidas (`salvar_config_loja`, `salvar_card_planejamento`, `salvar_produto_acabado` ×2, `salvar_produto_importado` ×2, `salvar_grade_revenda`, `salvar_modelo_servico_mo`, `salvar_modelo_bom`, `salvar_colaboradores_iniciais`, `enviar_modelo_para_cad`, `salvar_explosao`, `_kanban_derivar_lote`, `kanban_mover`); ordem de ida `993000 → 994000 → 995000 → 995500 → 995700 → 996000 → 997000 → 998000 → 998500 → SITE`; volta `SITE → 998500_down → 998000_down → 997000_down → 996000_down → 995700_down → 995500_down → 995000_down → 994000_down → 993000_down`; freio rápido sem voltar tudo: só o `994000_down` (desliga a exigência inteira); os `_down_drop` depois, opcionais, em LIFO: `998000 → 997000 → 996000 → 995700 → 995000 → 994000 → 993000`; quem redefinir qualquer uma das 14 parte do texto destas migrations.
- [ ] **Step 2: Manual** — seção "Campos obrigatórios" (linguagem neutra): quem escolhe os campos, quem escolhe a coluna, o que acontece ao salvar (o card entra na coluna normalmente; dali em diante só salva preenchendo o que falta; mexer só em campo obrigatório sempre salva, inclusive corrigir um que já tinha valor); o card não avança de coluna enquanto faltar obrigatório (voltar e Reprovado são livres; card que já estava adiante não recua); o que NÃO trava (Explosão sem enviar, PCP, CQ, Lançar, preço na lista, Exportar dados); o interruptor dos envios (Explosão e PCP); a Lista tipo Excel (só salva com tudo preenchido); nos comprados, Coleção/Subcoleção/Lançamento (e a Categoria do Importado) se preenchem pelo Sheet do card; os campos que nunca são julgados (lista "Isentas"); a diferença para os requisitos do kanban e para os obrigatórios da Integração; e "o que fazer quando o Salvar recusar", com as saídas que ficam fora do Sheet: campo exigido travado pela Integração → destravar na Integração; M.O. com custo fechado → reabrir o custo; grade de card Lacrado → reabrir o Lacrado; Fornecedor do produto interno → preencher no cadastro do Tecido; Subcategoria 2 em categoria que não usa → o aviso da própria Config.
- [ ] **Step 3: Lista para o kit do Deploy E** — em `docs/regras/campos-obrigatorios.md`, seção "Para o kit": as 9 migrations na ordem de ida, os 9 `_down` na ordem de volta, o aviso de horário calmo da 996000 e os md5 esperados depois de cada passo. O kit em si é montado pelo coordenador depois da prévia aprovada (regra do projeto: prévia antes do kit); esta lista é o que ele copia.
- [ ] **Step 4: Verificação final da frente** — `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` (vazio); `DATABASE_URL=… npx vitest run tests/integration/obrig-config.test.ts tests/integration/obrig-regua.test.ts tests/integration/obrig-trava-rpc.test.ts tests/integration/obrig-trava-pa-pi.test.ts tests/integration/obrig-portas.test.ts tests/integration/obrig-passa.test.ts tests/integration/obrig-trava-direta.test.ts tests/integration/obrig-massa.test.ts tests/integration/obrig-envio.test.ts tests/integration/obrig-saida.test.ts tests/integration/obrig-anti-drift.test.ts tests/integration/kanban-auto.test.ts` → PASS; `npx vitest run tests/unit` → sem falha nova em relação à linha de base do início da frente.
- [ ] **Step 5: Commit** — `docs: campos obrigatorios - manual, regras e ordem do deploy`.

---

## Cobertura do desenho

| Desenho | Onde |
|---|---|
| D1, 6.2, 6.3, C3, C4, C5, anti-meta da RLS | Tasks 1 e 8 |
| D2, D4, 6.4, C6, C7, C11 | Task 2 (régua) + Task 3 (`nucleo_posicao_de_antes`, `ordem_cancelada_nao_trava`) |
| D5, D7, 6.5, C12, C13, C14 | Tasks 3, 3B, 3C, 4, 5 (tabela 7.5) |
| D8 + R3 | Task 2 (veredito) + Tasks 3/3B/3C/5 (retrato de antes × estado de depois) |
| R2 (Lista tipo Excel, trava dura) | Task 4 (`direto_sem_regra_3`, `direto_lista_excel`) + Task 10 (texto) |
| C9 | Tasks 5 e 10 |
| D6 + R1, 6.6, C10 | Tasks 6, 8 (interruptor) e 9 |
| D9 | 7.5b e 7.7 + Task 2 (limite) + Task 4 (mover direto) + Task 6B (motor e `kanban_mover`) + Task 7 (`saida.ts`, `saida-kanban.ts`, `posicao_cliente_igual_banco`) + Task 10B (tela) |
| C1, C2 | 7.4 + Tasks 1, 2, 7 (anti-drift) |
| "Tela avisa antes", mensagem com o nome do campo | Tasks 7, 9, 10, 10B |
| Anti-meta "card sem saída" | regra global da prévia + Task 9 (`COND_INDETERMINADAS`) + Task 10 (`previaProduto`) |
| 6.7 Manual e regras | Task 11 |
| D3 (separado de requisitos e Integração) | nenhuma tabela/coluna deles é tocada; a D9 não entra em `kanban_requisitos` (7.7); Task 11 explica a diferença |

## Revisão de 24/dez — achado → onde foi corrigido

| Achado | Onde |
|---|---|
| C-1 prévia bloqueia sem saber | regra global "a prévia nunca recusa o que o banco aceitaria"; Task 9 (`COND_INDETERMINADAS` + 3 testes); Task 10 (`previaProduto`, `pa_markup_preenche_preco_passa`) |
| C-2 caminhos esquecidos | 7.5 (linhas de M.O., BOM, equipe, CAD, portas); Task 3C inteira; `proporcoes` isenta (7.4, `header_coberto`, `nucleo_proporcoes_isenta`) |
| I-1 unidades do produto | 7.4 (`pa:`/`pi:` só onde há cópia para o card); Task 3B (`pa_colecao_e_outra_mudanca`, `pi_categoria_e_outra_mudanca`); Task 10 (`previaProduto`) |
| I-2 `produto_variantes` | 7.4 e Task 3 (`tab:produto_acabado_variantes`, `tab:produto_importado_variantes`, "outra mudança") |
| I-3 Duplicar | 7.5; Task 3C (`salvar_card_planejamento_inicial`, GUC `app.obrig_criacao`); Task 9 |
| I-4 retrato antes das travas | 7.2 "Travas de linha"; Task 3 (`_obrig_antes` trava os cards; posição no núcleo depois do `rev`); Task 3B (produto → card) |
| I-5 2ª cópia no gatilho | Task 4 (gatilho só monta JSON; `gatilho_sem_outra_copia`; `search_path`, `auth.uid()`, `conferente_nao_vaza`) |
| I-6 config mal formada | Task 1 (CHECK, `nivel2_check_cru`); Task 2 (`_obrig_cfg` normaliza, `cfg_lixo_nao_quebra`) |
| I-7 três pontos do dono | respondidos: R1, R2, R3 (seção "Decisões do dono de 24/dez") |
| I-8 Exportar | 7.5 + Task 3C `passa_exportar` + ponto 6 para o dono |
| I-9 preço do comprado | Tasks 9 e 10 (passo do preço antes do núcleo/lote) |
| I-10 volta | Estrutura de arquivos (quais têm `_down_drop`); Tasks 2, 3C, 6; Task 11 (LIFO completo) |
| I-11 custo da massa | `_obrig_posicoes` e avaliador em lote (Task 3); medição com 300 cards (Task 5 Step 5) |
| M-1 a M-17 | M-1 Task 8 Files; M-2 Task 7 (textos); M-3 `lista_fechada`; M-4 `massa_card_lacrado_grava_e_grade_intacta`; M-5 `nucleo_header_reenviado`; M-6 tabela renomeada para `tenant_config_obrig_permitidos`; M-7 Task 5 (lista fechada), 7.4 (critério das 24), Task 3C (nomes e assinaturas; `passa_*` só em `obrig-passa`), passos separados; M-8 7.2 "Posição"; M-9 7.4 "Isentas" + ponto 7; M-10 Task 11 (3 arquivos de regras + lista para o kit); M-11 Task 9 Files; M-12 Global Constraints; M-13 `header_legado_so_mudancas`; M-14 Task 3C; M-15 Task 11 Step 2; M-16 Task 9 (leitura registrada); M-17 7.2 "Régua" + `ordem_cancelada_nao_trava` |
