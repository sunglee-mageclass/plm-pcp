# Campos obrigatórios em 2 níveis — Plano de implementação (Deploy E, item a)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o super admin escolhe quais campos podem ser obrigatórios; a Config da Loja escolhe a coluna do kanban a partir da qual cada um é exigido; dali em diante o banco recusa o Salvar das telas que editam dados do produto enquanto houver campo exigido vazio, e a tela avisa antes.

**Architecture:** a regra mora em funções SQL puras (`_obrig_exigidos`, `_obrig_veredito`) espelhadas em TypeScript com a mesma fixture. A trava tem duas portas: (1) as RPCs de salvar das telas de D5 tiram um "retrato" do card antes de gravar e conferem como **última instrução** (um `RAISE` ali desfaz a chamada inteira); (2) um gatilho por instrução em `modelos`/`produtos_acabados`/`produtos_importados` confere toda gravação **direta** do navegador. Função `SECURITY DEFINER` que não chama o conferente (motor do kanban, Lançar, CQ, Explosão, Mural…) nunca é travada.

**Tech Stack:** Postgres (plpgsql, RLS, gatilho com tabelas de transição), Supabase/PostgREST, React + TanStack Query, Vitest (unit + integração transacional na cópia local).

**Spec:** `docs/superpowers/specs/2026-12-24-campos-obrigatorios-design.md` (D1–D8 do dono e C1–C14 valem como estão; este plano só resolve a seção 7).

## Global Constraints

- Trabalhar SÓ em `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e` (branch `deploy-e/integra`). Commit: `git add -- <arquivos> && git commit --only -m "<msg>" -m "Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" -- <arquivos>`. Nunca `stash`, `add -A`, `reset`, `amend`, `push`.
- Banco: só a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Proibido `/tmp/dburl.txt`, `~/.sistrama/producao-db-url` e o `.env`. Migration aplicada com `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` dentro de transação de teste). Vitest: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <caminho literal>`.
- Toda migration tem cabeçalho (o que faz, guardas, md5 ANTES/DEPOIS, volta) e inverso em `supabase/rollback/<mesmo nome>_down.sql` (neutraliza/restaura texto, sem `DROP TRIGGER`) e, quando cria gatilho/tabela/coluna, `<mesmo nome>_down_drop.sql` (separado, opcional, horário calmo). Função existente redefinida: partir do texto da ÚLTIMA migration que a definiu, guarda de md5 do estado de antes, diff `pg_get_functiondef` antes/depois só com as linhas previstas.
- RPC = wrapper + `_core`; todo `_core` e todo helper `_obrig_*` com `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (invariante 9), salvo o único helper marcado "concedido" na Task 4. Wrapper: `REVOKE … FROM PUBLIC, anon` + `GRANT … TO authenticated`.
- Mensagem de `RAISE` só ASCII; código `P0001` (nunca `P0409`: o Sheet tem caminho de conflito/retry nesse código). Tradução em `src/lib/erro-mensagem.ts`.
- Comentário de função não cita nome de função/tabela/coluna que ela não usa (os `_down_drop` varrem o texto).
- Config gravada deixa autor e hora na Auditoria. Staging: nada grava antes do Salvar. Linguagem neutra nos textos ("quem administra a loja").
- Antes de cada commit de tela: `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (vazio).
- Ninguém passa por cima da trava, nem super admin (C14). Criar card não passa pela trava (C13).

## Decisões do construtor (seção 7 do desenho)

**7.1 Lista do super admin** — tabela nova `obrig_campos_permitidos` (uma linha por loja), RLS ligada, só `SELECT` para a loja, **sem** policy de escrita e com `INSERT/UPDATE/DELETE` revogados de `anon`/`authenticated`; grava só a RPC `obrig_definir_permitidos` (exige `is_super_admin()`). Não fica em `tenant_config`, então a RLS `tenant_update` e a `salvar_config_loja` não alcançam. A escolha da loja (nível 2) fica em `tenant_config.obrig_colunas` e `tenant_config.obrig_exige_envio`; a exigência efetiva é sempre a **interseção** calculada na hora (tirar da lista desliga sem apagar a coluna escolhida).

**7.2 Mecanismo da trava**
- *Quem é "pessoa editando dados do produto":* (a) RPC de salvar das telas de D5, que chama `_obrig_antes`/`_obrig_depois` (lista fechada, com teste anti-drift); (b) instrução `UPDATE` executada com `current_user = 'authenticated'` (PostgREST direto) nas 3 tabelas. Todo o resto roda como dono da função e nem é olhado. `app.explosao_sistema = 'on'` (a única INVOKER da Explosão) também passa.
- *Estado depois:* o conferente lê `_avaliar_condicoes_kanban_core` no fim da RPC (ou no gatilho AFTER por instrução), então vê tudo o que a chamada gravou, inclusive tabelas-filhas.
- *Posição:* a de **antes** da gravação (D4: o card entra na coluna normalmente; a gravação que o faz avançar não é julgada pela coluna nova). RPC: `_kanban_status_gate` chamado dentro de `_obrig_antes`. Gravação direta: `status_desenvolvimento` da linha antiga (com o kanban automático ligado, é a posição derivada do último commit; as duas só diferem para card fixado numa coluna manual, e ali vale a coluna em que ele está).
- *Régua própria (`_obrig_exigidos`):* sem etapa, Reprovado (Dev ou Planejamento) ou status fora do fluxo → nada exigido. Coluna escolhida que não está no fluxo → aquela exigência não vale (C7; **não** usa `_ref_exibir_gate`, que cai para "aprovado").
- *O que mudou ("unidades"):* lista FECHADA de colunas digitadas pela pessoa (`col:<coluna>`), de tabelas-filhas (`tab:<tabela>`, comparadas por conteúdo, não por id) e de colunas do produto comprado (`prod:<coluna>`). Texto compara com `nullif(btrim(x), '')`, número com `nullif(x, 0)` e lista vazia como NULL (vazio = NULL). Coluna derivada pelo sistema fica FORA da lista (REF, markup, custos, flags, `rev`, datas técnicas) para nunca virar "outra mudança".
- *Recusa inteira:* `RAISE` como última instrução da RPC desfaz a chamada. O núcleo do Sheet já é uma chamada só (`salvar_card_planejamento`). Editar em massa passa a ser UMA RPC (`editar_cards_em_massa`). Os passos de fora do núcleo (preço do comprado, Peça Teste, SKU, criação automática do PA/PI) e os passos de criação do card **não levam a trava**, então nenhuma recusa chega depois de um commit anterior. PA/PI salvam produto a produto (como hoje): o produto recusado fica como "editado", os outros gravam.
- *Cabeçalho reenviado:* o Sheet reenvia o cabeçalho inteiro já normalizado, e o valor pode diferir do gravado (medida arredondada, NCM formatado). Com exigido vazio, o Sheet manda SÓ as chaves que mudaram em relação ao carregado (Task 9), para um valor regravado não virar "outra mudança".

**7.3 Regra D8 (`_obrig_veredito`)** — com `exigidos` = campos exigidos na posição, `antes`/`depois` = mapa de condições antes e depois da gravação, `unidades` = o que mudou:
1. nenhum exigido vazio em `depois` → passa;
2. `unidades` vazio (nada de dado do produto mudou) → passa;
3. toda unidade mudada pertence a pelo menos uma condição exigida que estava **vazia antes** e está **cumprida depois** → passa (a gravação só preencheu obrigatório). Corrigir um obrigatório já preenchido, esvaziar um obrigatório ou mexer em qualquer outra coisa não se encaixa aqui;
4. senão → recusa, devolvendo todos os exigidos vazios.

A regra 3 vale nas RPCs (que têm o "antes"). Na gravação direta (`antes` = NULL) só valem 1, 2 e 4: fora das RPCs cobertas, só salva quem não deixa exigido vazio.

**7.4 Lista final do C2 — 39 condições** (catálogo = `_obrig_catalogo()` no SQL ≡ `OBRIG_CAMPOS` no TS). Rótulo = nome do campo na tela.

| Condição | Rótulo | Unidades que a preenchem |
|---|---|---|
| `categoria_definida` | Categoria | `col:categoria_principal_id`, `prod:categoria_id` |
| `subcategoria1_definida` | Subcategoria 1 | `col:subcategoria1_id`, `prod:subcategoria1_id` |
| `subcategoria2_definida` | Subcategoria 2 | `col:subcategoria2_id`, `prod:subcategoria2_id` |
| `estilista_definido` | Estilista | `col:estilista_id` |
| `linha_definida` | Linha | `col:linha_id`, `prod:linha_id` |
| `colecao_preenchida` | Coleção | `col:colecao`, `col:colecao_id`, `col:data_lancamento`, `prod:colecao_id` |
| `subcolecao_preenchida` | Subcoleção | `col:subcolecao`, `col:data_lancamento`, `prod:subcolecao` |
| `lancamento_semana_preenchido` | Lançamento | `col:semana`, `col:data_lancamento`, `prod:semana` |
| `mes_definido` | Mês | `col:mes_id` |
| `ano_definido` | Ano | `col:ano_id` |
| `ncm_preenchido` | NCM | `col:ncm` |
| `titulo_pagina_preenchido` | Título para a página | `col:titulo_pagina` |
| `keywords_preenchidas` | Keywords (SEO) | `col:keywords` |
| `descricao_produto_preenchida` | Descrição do produto | `col:descricao_produto` |
| `peso_preenchido` | Peso | `col:peso_kg` |
| `dimensoes_preenchidas` | Dimensões (C × L × A) | `col:comprimento_cm`, `col:largura_cm`, `col:altura_cm` |
| `fornecedor_definido` | Fornecedor | `tab:modelo_tecidos`, `col:tecidos_planejados`, `prod:empresa_id` |
| `tecido_planejado` | Tecido planejado | `col:tecidos_planejados`, `tab:modelo_tecidos` |
| `preco_venda_preenchido` | Preço para venda | `col:preco_venda`, `prod:preco_varejo_fixo`, `prod:markup_varejo` |
| `preco_atacado_preenchido` | Preço de atacado | `col:preco_atacado`, `prod:preco_atacado_fixo`, `prod:markup_atacado` |
| `preco_anterior_preenchido` | Preço anterior | `col:preco_anterior` |
| `data_lancamento_preenchida` | Data de Lançamento (planejada) | `col:data_lancamento` |
| `data_lancamento_real_preenchida` | Data de Lançamento Real | `col:data_lancamento_real` |
| `servico_mo_preenchido` | Mão de obra (valor) | `tab:modelo_servico_mo` |
| `modelista_definido` | Modelista | `tab:modelo_colaboradores` |
| `molde_preenchido` | Molde | `col:molde` |
| `piloteiro_definido` | Piloteiro | `tab:modelo_colaboradores` |
| `data_desenho_tecnico` | Data do Desenho Técnico | `col:data_desenho_tecnico` |
| `data_aprovacao` | Data de Aprovação | `col:data_aprovacao` |
| `grade_preenchida` | Grade | `tab:modelo_grades`, `col:proporcoes`, `tab:produto_variantes` |
| `grade_todas_variantes` | Grade (todas as cores) | `tab:modelo_grades`, `tab:modelo_tecidos`, `col:proporcoes`, `col:tecidos_planejados` |
| `tecido_com_variante` | Tecido com cor | `tab:modelo_tecidos`, `col:tecidos_planejados` |
| `aviamento_definido` | Aviamento | `tab:modelo_aviamentos` |
| `insumo_definido` | Insumo | `tab:modelo_etiquetas` |
| `anexo_croqui` | Croqui | `col:croqui_url` |
| `desenho_tecnico_anexado` | Desenho Técnico (anexo) | `col:desenho_tecnico_url` |
| `anexo_modelo` | Foto do Modelo | `col:fotos_modelo`, `prod:foto_url` |
| `fotos_referencia_anexadas` | Fotos de referência | `col:fotos_referencia` |
| `ficha_medida_anexada` | Ficha de Medida | `col:ficha_medida_url` |

Unidades sem condição ("outra mudança"): `col:nome`, `col:origem`, `col:versao`, `col:tamanho_tipo`, `col:observacoes_gerais`, `col:observacoes_tecnicas`, `col:observacoes_mao_obra`, `col:custos_adicionais`, `col:conjunto_id`; `prod:nome`, `prod:ref_fornecedor`, `prod:composicao`, `prod:grupo_id`, `prod:representante_id`, `prod:grade_proporcao`, `prod:valor_unitario`, `prod:desconto_pct`, `prod:tamanho_tipo`, `prod:categoria_tecido_id`, `prod:material_aviamento_id` e, só no importado, `prod:data_pedido`, `prod:data_prevista`, `prod:data_entrega`, `prod:moeda_compra`, `prod:moeda_intermediaria`, `prod:valor_unitario_m1`, `prod:cotacao_ref`, `prod:transporte_m2`, `prod:cotacao_final`, `prod:peso_kg`.
Em card comprado, `col:preco_venda` e `col:preco_atacado` NÃO entram no retrato (lá são derivados pelo servidor).

**Comprados (PA/PI):** `_obrig_na_comprado()` = as 7 de `_kanban_cond_na_comprado()` + `aviamento_definido`, `insumo_definido`, `servico_mo_preenchido`, `modelista_definido`, `piloteiro_definido`, `data_desenho_tecnico`, `data_aprovacao`, `anexo_croqui`, `desenho_tecnico_anexado`, `fotos_referencia_anexadas`, `ficha_medida_anexada` (o card comprado não usa o BOM fabricado nem a equipe, e as seções do Dev dependem de `revenda_campos`). Essas nunca são exigidas no fluxo de comprados e não aparecem no seletor dele. Sobram 24 para comprados: os campos de cadastro, preço, datas de lançamento, Fornecedor, Grade e Foto do Modelo. Quem construir a Task 2 confere cada uma das 24 num card PA e num PI (dá para preencher e salvar pela tela?) e só pode AUMENTAR a lista de não-se-aplica.

Ficam de FORA do catálogo (13), com o motivo: `lacrado_fechado`, `ordem_criacao_enviada`, `lancado`, `enviado_cad`, `custo_fechado`, `preco_varejo_fechado`, `preco_atacado_fechado` (são ações com botão e RPC próprios, não campo); `servico_aprovado`, `servico_mo_decidido`, `peca_teste_aprovada` (aprovação de outra pessoa); `ref_preenchida` (a REF automática nasce pelo sistema; exigir forçaria REF manual, invariante 11); `skus_gerados` (o SKU é gerado DEPOIS do núcleo do Salvar: exigir travaria para sempre); `shooting_feito` (mora no CQ). Os módulos `cad`, `explosao`, `servicos`, `cq`, `direcionamento` ficam fora inteiros (C2). PA/PI: as 7 de `_kanban_cond_na_comprado()` já voltam cumpridas do avaliador.

**7.5 Caminhos de gravação** (teste = nome do caso na tarefa indicada)

| Caminho | Como grava | Decisão | Teste |
|---|---|---|---|
| Sheet do Planejamento e do Desenvolvimento (mesmo `PlanejamentoDetail`) — Salvar | RPC `salvar_card_planejamento` (núcleo atômico) | **trava** | T3 `nucleo_*` |
| Produto Acabado — Salvar | RPC `salvar_produto_acabado` (2 assinaturas), uma chamada por produto | **trava** | T3B `pa_*` |
| Produto Importado — Salvar | RPC `salvar_produto_importado` (2 assinaturas), uma chamada por produto | **trava** | T3B `pi_*` |
| Editar em massa | hoje `UPDATE` direto por grupo → RPC nova `editar_cards_em_massa` | **trava** (tudo ou nada) | T5 `massa_*` |
| Lista tipo Excel do Planejamento (`src/lib/produto-grade/salvar.ts`) | `UPDATE` direto em `modelos` | **trava** sem a regra 3 (gatilho; fora de D5 e de C12 — ver "Pontos para o dono") | T4 `direto_lista_excel` |
| `ModeloDetailPanel` (Sheet antigo do Dev, oculto e só leitura) | `UPDATE` direto | trava pelo gatilho, sem trabalho de tela | T4 `direto_outra_mudanca` |
| Qualquer `UPDATE` direto novo/esquecido em `modelos`, `produtos_*` | PostgREST | **trava** | T4 `direto_*` |
| Preço do comprado (`salvar_precos_fixo_produto_acabado/importado`, `salvar_markups_produto_acabado`) | RPC, passo fora do núcleo | passa (C12) | T3B `passa_preco_comprado` |
| Preço de venda na lista do Planejamento | `UPDATE {preco_venda}` direto | passa (C12: só `col:preco_venda`) | T4 `direto_so_preco_lista` |
| Mix (lista, Plan. Tecido, PA/PI) | `UPDATE {mix_id}` direto | passa (não é unidade) | T4 `direto_so_mix` |
| Mover no kanban / arraste / `kanban_mover` | `UPDATE {status_desenvolvimento}` / RPC | passa | T4 `direto_so_status`, T3B `passa_sistema` |
| Enviar/Cancelar Ordem de Criação; Reprovar no Plan. Tecido | `UPDATE` direto de status/ordem | passa (não é unidade) | T4 `direto_so_ordem` |
| Vínculo produto ↔ card (`update {modelo_id}`) | direto | passa | T4 `direto_so_vinculo` |
| Criar card (Dialog de novo, criar em massa, Duplicar, vaga do Mural, Importar, `criar_card(s)_produto_*`) | `INSERT` / RPC | passa (C13; o gatilho é só de `UPDATE`) | T4 `insert_passa` |
| Passos de criação do card: `salvar_modelo_bom`, `salvar_colaboradores_iniciais`, `salvar_modelo_servico_mo`, `salvar_insumos_iniciais`, `salvar_grade_revenda_inicial` (nova; só grava em card ainda sem grade) | RPC | passa (C13) | T3B `criacao_em_coluna_exigida` |
| Grade do comprado na Lista tipo Excel | RPC `salvar_grade_revenda` (no Sheet a grade vai pelo núcleo) | **trava** | T3B `grade_revenda_*` |
| Peça Teste, `aprovar_servico_mo`, `salvar_grade_programada`, Ajustes na Prova (`modelo_observacoes`), SKU | RPC / direto em tabela não rastreada | passa | T3B `passa_sistema` |
| Lançar, Lacrado (Fechar/Reabrir), fechamento de custo/preço, Mural (troca), Plan. Tecido (`salvar_plan_tecido_cards`), Replicar PA/PI, Explosão, PCP, CQ, Direcionamento, motor/fila do kanban, `fn_colab_bump_*` | RPC `SECURITY DEFINER` / gatilho | passa (D5, C12, anti-meta) | T3B `passa_sistema` |
| "Enviar à Explosão" (`enviar_modelo_para_cad`) | RPC | exige só com o liga/desliga (D6) | T6 `envio_*` |

**7.6 Erro** — `P0001`, mensagem `obrigatorios_faltando: <modelo_id>=<chave>,<chave>;<modelo_id>=<chave>` (até 40 cards; depois `;+<n>`). No envio: `obrigatorios_faltando_envio: <modelo_id>=<chave>,…`. A tela troca chave por rótulo (`OBRIG_CAMPOS`).

## Pontos para o dono (não bloqueiam a construção, salvo o 1º)

1. **D6 — qual botão.** O desenho diz `"Enviar para PCP" (envio à Explosão)`. No sistema são dois botões: "Enviar à Explosão" (no Sheet, `enviar_modelo_para_cad`) e "Enviar para PCP" (na tela da Explosão, `salvar_explosao`). Este plano segue o texto do desenho (6.6/C10): o liga/desliga vale no **"Enviar à Explosão"**. Se o dono quis o botão da Explosão, só as Tasks 6 e 9 (passo do envio) mudam. O "Enviar à Explosão" já tem hoje uma lista própria de requisitos (`explosao_requisitos`); o liga/desliga novo soma os campos obrigatórios a ela.
2. "Composição" (citada no desenho, seção 1) não existe no catálogo de condições; não entra (C1 proíbe catálogo novo).
3. Lista tipo Excel do Planejamento também trava (edita NCM, título, peso… direto no card), e de forma mais dura: ali só salva se nenhum obrigatório ficar vazio; preencher aos poucos é pelo Sheet.
4. Preço dos comprados grava por RPC própria que não trava; se "Preço para venda" for obrigatório e estiver vazio num comprado, as outras mudanças só salvam depois de salvar o preço.
5. "Fornecedor" no produto interno vem do cadastro do Tecido 1 (não se digita no card); a Config avisa isso ao lado do campo.
6. "Dimensões" só conta preenchida com as três medidas; preencher uma só, com outro obrigatório faltando, não salva.
7. Leitura de D8 adotada: "só preenche obrigatório" = o campo estava vazio e ficou preenchido. Corrigir um obrigatório que já tinha valor, com outro obrigatório faltando, não salva.
8. Nos comprados (PA/PI) só dá para exigir 24 dos 39 campos (cadastro, preço, datas, Fornecedor, Grade, Foto); aviamento, insumo, mão de obra, equipe e anexos do Desenvolvimento ficam "não se aplica".

## Review Focus

1. Campo que muda sozinho junto de um obrigatório (REF automática ao escolher a Categoria, data planejada que acompanha o Lançamento, `tecidos_planejados` derivado do BOM, preço derivado e espelho do comprado) não pode contar como "outra mudança" → T3 `nucleo_acoplados_passam`, T3B `pa_espelho_nao_conta`.
2. O Sheet reenvia o cabeçalho inteiro normalizado (`''`, NULL, espaços, array igual): preencher só o obrigatório tem de passar → T3 `nucleo_header_reenviado`, T9 `header_legado_so_mudancas`.
3. Gravação que faz o card AVANÇAR para a coluna exigida (kanban automático) é julgada pela posição de antes → T3 `nucleo_posicao_de_antes`.
4. Config velha guardada (coluna apagada do board, campo tirado da lista do super admin, chave que saiu do catálogo) fica sem efeito e sem erro → T2 `regua_orfa`, `regua_fora_da_lista`.
5. Editar em massa com centenas de cards e vários bloqueados: nada gravado, mensagem cabe (corte em 40) e a tela lista todos → T5 `massa_muitos_bloqueados`, T10 `lista_todos_os_bloqueados`.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `supabase/migrations/20261231993000_obrig_config.sql` | catálogo, tabela do nível 1, RPC do super admin, 2 colunas do nível 2, `salvar_config_loja` |
| `supabase/migrations/20261231994000_obrig_regua_veredito.sql` | funções puras: unidades, config, régua, veredito |
| `supabase/migrations/20261231995000_obrig_trava_rpcs.sql` | retrato, `_obrig_antes/_depois`, núcleo do Sheet |
| `supabase/migrations/20261231995500_obrig_trava_pa_pi.sql` | RPCs de salvar do Produto Acabado e do Importado |
| `supabase/migrations/20261231996000_obrig_trava_direta.sql` | gatilho por instrução nas 3 tabelas |
| `supabase/migrations/20261231997000_obrig_editar_em_massa.sql` | RPC do Editar em massa |
| `supabase/migrations/20261231998000_obrig_envio.sql` | D6 no `enviar_modelo_para_cad` |
| `supabase/rollback/<cada uma>_down.sql` (+ `_down_drop.sql` em 993000, 995000, 996000, 997000) | volta |
| `tests/fixtures/obrigatorios-casos.json` | casos da régua e do veredito, lidos pelo SQL e pelo TS |
| `tests/integration/obrig-*.test.ts` | config, régua, trava RPC, trava direta, massa, envio, anti-drift |
| `src/lib/obrigatorios/catalogo.ts`, `regra.ts`, `erro.ts` | catálogo, régua/veredito puros, leitura do erro |
| `src/components/admin/CamposObrigatoriosSuperAdminCard.tsx`, `CamposObrigatoriosCard.tsx` | nível 1 e nível 2 na Config da Loja |
| `src/components/shared/AvisoObrigatorios.tsx` | aviso "preencha: …" no lugar do Salvar |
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
- Tabela `public.obrig_campos_permitidos(id uuid PK default gen_random_uuid(), tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE, campos text[] NOT NULL DEFAULT '{}', atualizado_em timestamptz NOT NULL DEFAULT now())`; RLS ligada; policy única `obrig_permitidos_select` (`FOR SELECT USING (tenant_id = get_user_tenant_id() OR is_super_admin())`); `REVOKE INSERT, UPDATE, DELETE, TRUNCATE … FROM anon, authenticated`; gatilho `audit_obrig_campos_permitidos` (`fn_audit`, INSERT/UPDATE/DELETE).
- `public.obrig_definir_permitidos(_tenant_id uuid, _campos text[]) RETURNS text[]` (wrapper: sem login ou sem `is_super_admin()` → `RAISE 'obrigatorios_so_super_admin' USING ERRCODE='42501'`) + `public._obrig_definir_permitidos_core(_tenant_id uuid, _campos text[]) RETURNS text[]` (loja inexistente → `P0002 'nao_encontrado: loja'`; chave fora do catálogo → `P0001 'obrigatorios_campo_desconhecido: <chave>'`; grava sem repetição, na ordem do catálogo, por `INSERT … ON CONFLICT (tenant_id) DO UPDATE`; devolve o gravado).
- `tenant_config.obrig_colunas jsonb NOT NULL DEFAULT '{"proprio":{},"comprado":{}}'::jsonb` — forma `{"proprio": {"<condição>": "<status_key>"}, "comprado": {…}}` (C3, C4); `tenant_config.obrig_exige_envio boolean NOT NULL DEFAULT true` (C5).
- `salvar_config_loja` (mesma assinatura): as 2 chaves entram em `c_permitidas`; validação — `obrig_colunas`: objeto só com as chaves `proprio`/`comprado`, cada uma objeto, toda chave ∈ `_obrig_catalogo()`, todo valor texto não vazio (a coluna NÃO é conferida contra o board: C7), senão `P0001 'obrigatorios_config_invalida: <motivo ASCII>'`; `obrig_exige_envio`: booleano (mesma frase das outras chaves booleanas).

- [ ] **Step 1: Escrever o teste que falha** — `tests/integration/obrig-config.test.ts` (padrão `withTx`/`comoUsuario` de `tests/integration/db.ts`; modelo: `config-loja-salvar.test.ts`), casos:
  - `catalogo_39_chaves`: `cardinality(_obrig_catalogo()) = 39`, sem repetição, e toda chave existe no mapa de `_avaliar_condicoes_kanban_core`.
  - `super_admin_grava`: como super admin, `obrig_definir_permitidos(loja, ARRAY['ncm_preenchido','categoria_definida','ncm_preenchido'])` devolve `{categoria_definida,ncm_preenchido}` e a linha existe.
  - `admin_da_loja_nao_grava_rpc`: como admin da loja → `42501` e mensagem `obrigatorios_so_super_admin`.
  - `admin_da_loja_nao_grava_direto`: `SET LOCAL ROLE authenticated` + claims do admin da loja; `INSERT`, `UPDATE` e `DELETE` em `obrig_campos_permitidos` → cada um falha com `42501`.
  - `salvar_config_loja_nao_alcanca`: `_mudancas = {"obrig_campos_permitidos": […]}` → recusado ("não pode ser salvo pela Configuração da Loja").
  - `chave_desconhecida`: `ARRAY['lancado']` → `P0001` começando por `obrigatorios_campo_desconhecido: lancado`.
  - `nivel2_grava`: `salvar_config_loja` com `obrig_colunas = {"proprio":{"ncm_preenchido":"aprovado"},"comprado":{}}` e `obrig_exige_envio = false` grava as duas colunas.
  - `nivel2_invalido`: chave `interno`, valor numérico, condição fora do catálogo → `P0001` começando por `obrigatorios_config_invalida`.
  - `auditoria`: depois de `super_admin_grava` e de `nivel2_grava`, `audit_log` tem linha de cada um com o autor (`user_id` do chamador) e a hora.
  - `execute_revogado`: `has_function_privilege` de `anon`, `authenticated` e `PUBLIC` em `_obrig_definir_permitidos_core(uuid, text[])` = false; `anon` em `obrig_definir_permitidos` = false.
- [ ] **Step 2: Rodar e ver falhar** — `DATABASE_URL=… npx vitest run tests/integration/obrig-config.test.ts` → FAIL (`function public._obrig_catalogo() does not exist`).
- [ ] **Step 3: Escrever a migration e os dois inversos.** Guardas no topo: md5 de `salvar_config_loja` = `75dc8381…` (senão `RAISE` e nada muda); idempotente (`IF NOT EXISTS`). O `CHECK` da tabela NÃO referencia a função (a validação é do `_core`). `_down`: restaura o texto `75dc8381…` de `salvar_config_loja` (guarda: recusa se o md5 vivo não for o DEPOIS desta migration) e troca o `_core` por um que recusa. `_down_drop`: `DROP` da RPC, do `_core`, da tabela, das 2 colunas e de `_obrig_catalogo` (recusa se a 994000 ainda estiver viva).
- [ ] **Step 4: Aplicar na cópia local e diff-validar** — `psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/20261231993000_obrig_config.sql`; conferir que o diff de `pg_get_functiondef('salvar_config_loja')` antes/depois tem só as linhas das 2 chaves; anotar o md5 DEPOIS no cabeçalho.
- [ ] **Step 5: Rodar e ver passar** — o arquivo da Step 2 + `tests/integration/config-loja-salvar.test.ts` → PASS.
- [ ] **Step 6: Inventários do projeto** — ler `docs/regras/modulos-e-papeis.md` e registrar a RPC nova no anti-drift `DONOS` (`grep -rn "DONOS" tests/integration | head`); conferir se há inventário de tabelas por loja que precise da tabela nova (`grep -rn "_wipe_tenant_core\|tabelas_por_loja" supabase/migrations tests | tail -5`) e acrescentá-la; rodar `tests/integration/audg-*.test.ts` (por caminho literal) e os testes que conferem EXECUTE (`grep -ln "has_function_privilege" tests/integration`) → PASS.
- [ ] **Step 7: Ensaiar a volta** — aplicar `_down`, conferir md5 `75dc8381…`, reaplicar a migration, testes PASS.
- [ ] **Step 8: Commit** — `feat(db): campos obrigatorios - catalogo e config em 2 niveis`.

### Task 2: Banco — régua e veredito (funções puras)

**Files:**
- Create: `supabase/migrations/20261231994000_obrig_regua_veredito.sql`, `supabase/rollback/20261231994000_obrig_regua_veredito_down.sql`, `tests/fixtures/obrigatorios-casos.json`
- Test: `tests/integration/obrig-regua.test.ts`
- Ler antes: `docs/regras/kanban.md`; `_kanban_fluxo`, `_kanban_norm`, `_kanban_status_rows_raw` na cópia local.

**Interfaces — Consumes:** `_obrig_catalogo()`, `obrig_campos_permitidos`, `tenant_config.obrig_colunas/obrig_exige_envio` (Task 1).
**Produces:**
- `public._obrig_unidades() RETURNS jsonb` (IMMUTABLE) — `{"<unidade>": ["<condição>", …]}` exatamente como a coluna "Unidades" de 7.4 invertida, mais as unidades "outra mudança" com `[]`.
- `public._obrig_cfg(_tenant uuid) RETURNS jsonb` (STABLE, DEFINER) — `{"permitidos": text[], "colunas": {"proprio":{},"comprado":{}}, "exige_envio": bool}`; loja sem linha = `permitidos: []`.
- `public._obrig_ativo(_tenant uuid) RETURNS boolean` — existe chave em `permitidos` com coluna escolhida em algum fluxo.
- `public._obrig_na_comprado() RETURNS text[]` (IMMUTABLE) — a lista "Comprados" de 7.4.
- `public._obrig_exigidos(_tenant uuid, _comprado boolean, _status text) RETURNS text[]` (STABLE, DEFINER) — fluxo = `_kanban_fluxo(jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas), _comprado)`; `_status` normalizado por `_kanban_norm`; vazio, `'reprovado'` ou fora do fluxo → `'{}'`; para cada chave em `permitidos ∩ catálogo` (no fluxo `comprado`, menos `_obrig_na_comprado()`) com coluna escolhida no fluxo do card (`proprio` ou `comprado`): entra se `array_position(fluxo, coluna) IS NOT NULL` e `array_position(fluxo, status) >= array_position(fluxo, coluna)`. Devolve na ordem do catálogo.
- `public._obrig_veredito(_exigidos text[], _antes jsonb, _depois jsonb, _unidades text[]) RETURNS text[]` (IMMUTABLE) — a regra 7.3 (`_antes` NULL = sem a regra 3); unidade que não está em `_obrig_unidades()` conta como "outra mudança"; devolve `'{}'` (passa) ou os exigidos vazios na ordem do catálogo.

- [ ] **Step 1: Escrever a fixture** `tests/fixtures/obrigatorios-casos.json` com duas listas:
  - `regua`: `{nome, fluxo: string[], status, permitidos, colunas: {cond: coluna}, esperado: string[]}` — casos: `na_coluna`, `depois_da_coluna`, `antes_da_coluna` (→ `[]`), `sem_etapa` (`status: ""` → `[]`), `reprovado` (→ `[]`), `regua_orfa` (coluna fora do fluxo → `[]`), `regua_fora_da_lista` (coluna escolhida, chave fora de `permitidos` → `[]`), `status_fora_do_fluxo` (→ `[]`), `duas_chaves_colunas_diferentes`, `comprado_nao_se_aplica` (campo `comprado: true`, coluna escolhida para `aviamento_definido` → `[]`).
  - `veredito`: `{nome, exigidos, antes, depois, unidades, esperado}` (`antes: null` nos casos de gravação direta) — `tudo_preenchido_passa`; `nada_mudou_passa` (`unidades: []`); `so_preenche_obrigatorio_passa` (exigidos `[ncm_preenchido, categoria_definida]`, antes os dois `false`, depois `{ncm_preenchido: true, categoria_definida: false}`, unidades `["col:ncm"]` → `[]`); `corrigir_obrigatorio_ja_preenchido_recusa` (antes e depois `ncm_preenchido: true`, `categoria_definida: false`, unidades `["col:ncm"]` → `["categoria_definida"]`); `filha_ja_cumprida_recusa` (`aviamento_definido` true antes e depois, unidades `["tab:modelo_aviamentos"]`, `ncm_preenchido` false → `["ncm_preenchido"]`); `direto_sem_antes_recusa` (`antes: null`, mesmo caso de `so_preenche_obrigatorio_passa` → `["categoria_definida"]`); `direto_sem_antes_tudo_preenchido_passa`; `outra_mudanca_recusa` (exigido `[ncm_preenchido]`, depois `{ncm_preenchido: false}`, unidades `["col:nome"]` → `["ncm_preenchido"]`); `obrigatorio_mais_outra_recusa` (`["col:ncm","col:nome"]` com categoria vazia → `["categoria_definida"]`); `esvaziar_obrigatorio_recusa` (`["col:ncm"]`, depois `ncm_preenchido: false`); `dimensao_parcial_recusa` (`["col:largura_cm"]`, `dimensoes_preenchidas: false`); `acoplado_passa` (`["col:semana","col:data_lancamento"]`, exigidos `lancamento_semana_preenchido` (false → true) e `ncm_preenchido` (false → false) → `[]`); `so_data_com_lancamento_ja_cumprido_recusa`; `unidade_desconhecida_recusa` (`["col:xyz"]`); `duas_pessoas` (cada uma com uma unidade obrigatória diferente → ambas `[]`).
- [ ] **Step 2: Escrever o teste que falha** — `obrig-regua.test.ts`: para cada caso de `regua`, monta `tenant_config`/lista da Loja Teste dentro da transação e compara `_obrig_exigidos`; para cada caso de `veredito`, compara `_obrig_veredito`; mais `unidades_cobrem_catalogo` (toda chave do catálogo aparece em pelo menos uma unidade; nenhuma unidade aponta para chave fora do catálogo) `comprado_24` (catálogo menos `_obrig_na_comprado()` = 24 chaves; `_obrig_na_comprado()` contém as 7 de `_kanban_cond_na_comprado()`) e `execute_revogado` (as 6 funções sem EXECUTE para PUBLIC/anon/authenticated).
- [ ] **Step 3: Rodar e ver falhar** — FAIL (`_obrig_exigidos does not exist`).
- [ ] **Step 4: Escrever a migration e o `_down`** (o `_down` troca as funções por versões neutras: `_obrig_ativo` → `false`, `_obrig_exigidos` e `_obrig_veredito` → `'{}'`; recusa se a 995000 estiver viva e não neutralizada).
- [ ] **Step 5: Aplicar na cópia local, rodar e ver passar.**
- [ ] **Step 6: Commit** — `feat(db): campos obrigatorios - regua e veredito`.

### Task 3: Banco — retrato, conferente e trava no núcleo do Sheet

**Files:**
- Create: `supabase/migrations/20261231995000_obrig_trava_rpcs.sql`, `supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-trava-rpc.test.ts`, `tests/integration/obrig-helpers.ts`
- Ler antes: `docs/regras/planejamento-sheet.md`, `produto-acabado-importado.md`, `colaboracao-e-carga.md`, `lacrado.md`. Textos base: `salvar_card_planejamento` em `20261231840000_modelos_data_lancamento_real.sql` (md5 ANTES `f00b92ca43be2f2141087abe18eaecfc`); Se o md5 vivo não bater com o texto do arquivo, o texto base é o `pg_get_functiondef` da cópia local e o cabeçalho registra os dois.

**Interfaces — Consumes:** Task 2 inteira; `_avaliar_condicoes_kanban_core(uuid, uuid[])`; `_kanban_status_gate(uuid, uuid, text)`.
**Produces:**
- `public._obrig_retrato(_modelo_id uuid) RETURNS jsonb` (STABLE, DEFINER) — `{"<unidade>": <valor>}` com: cada `col:` de 7.4 (texto por `nullif(btrim(x),'')`, o resto por `to_jsonb`; em card comprado sem `col:preco_venda`/`col:preco_atacado`); cada `tab:` como md5 do agregado ordenado SÓ destas colunas — `modelo_tecidos(numero, tipo, artigo_id, consumo, loss_percent)` + suas `modelo_tecido_variantes(ordem, variante_tecido_id, multiplicador, complementa_variante_ids)`; `modelo_aviamentos(numero, aviamento_id, variante_aviamento_id, consumo, loss_percent)`; `modelo_etiquetas(numero, etiqueta_id, cor_id, consumo, loss_percent)`; `modelo_grades(variante_numero, grades, grade_total, grades_programada)`; `modelo_colaboradores(tipo, colaborador_id, data, ordem)`; `modelo_servico_mo(categoria_terceirizado_id, empresa_id, valor, observacoes)`; `tab:produto_variantes(ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)` e cada `prod:` de 7.4, do produto acabado/importado ligado ao card (sem produto = ausentes).
- `public._obrig_antes(_modelo_ids uuid[]) RETURNS jsonb` — `'{}'` quando a loja do card não tem `_obrig_ativo`; senão `{"<id>": {"t": tenant, "c": comprado, "pos": _kanban_status_gate(tenant, id, status_desenvolvimento), "r": _obrig_retrato(id), "cond": _avaliar_condicoes_kanban_core(tenant, ARRAY[id]) -> id::text}}`. `NULL`/id inexistente é ignorado.
- `public._obrig_depois(_antes jsonb) RETURNS void` — para cada id: `unidades` = chaves cujo valor em `_obrig_retrato(id)` `IS DISTINCT FROM` o de antes; `exigidos` = `_obrig_exigidos(t, c, pos)`; `faltam` = `_obrig_veredito(exigidos, cond de antes, _avaliar_condicoes_kanban_core(t, ARRAY[id]) -> id::text, unidades)`; junta todos e, se houver algum, `PERFORM _obrig_recusar(…)`.
- `public._obrig_recusar(_faltas jsonb) RETURNS void` — `RAISE EXCEPTION 'obrigatorios_faltando: %', <texto de 7.6> USING ERRCODE = 'P0001'`.
- `salvar_card_planejamento` passa a conferir, com duas linhas: `v_obrig := public._obrig_antes(ARRAY[_modelo_id]);` logo depois da conferência de posse (`v_tenant`) e ANTES de qualquer escrita; `PERFORM public._obrig_depois(v_obrig);` como última instrução antes do `RETURN`.

- [ ] **Step 1: Escrever os helpers de teste** em `obrig-helpers.ts`: `prepararLoja(c, {permitidos, colunas, exigeEnvio?})` (grava nível 1 e 2 direto, sem JWT), `criarCard(c, {origem?, status, campos?})` (devolve id; card com Ordem enviada e `status_desenvolvimento` dado), `salvarNucleo(c, id, {header?, bom?, etiquetas?, colaboradores?})` (chama `salvar_card_planejamento` com o `rev` atual), `esperaRecusa(promessa, idCard, chaves[])` (confere `code === 'P0001'` e a mensagem `obrigatorios_faltando: <id>=<chaves na ordem do catálogo>`). Reaproveitar criação de card/BOM de `corvo2-helpers.ts`.
- [ ] **Step 2: Escrever os testes que falham** — `obrig-trava-rpc.test.ts`, um `it` por nome:
  - `nucleo_sem_config_salva`; `nucleo_antes_da_coluna_salva`.
  - `nucleo_outra_mudanca_recusa`: NCM exigido e vazio, muda `nome` → recusa com `ncm_preenchido`; `nome` no banco continua o de antes.
  - `nucleo_so_obrigatorio_salva`: NCM e Categoria exigidos e vazios; salva só o NCM → passa, Categoria segue vazia.
  - `nucleo_tudo_mais_outra_salva`: preenche os dois e muda `nome` → passa.
  - `nucleo_esvaziar_recusa`: NCM preenchido, manda `ncm: ''` → recusa.
  - `nucleo_header_reenviado`: reenvia o cabeçalho inteiro lido do banco trocando NULL por `''`, `0` por NULL, lista vazia por NULL e com espaço no fim dos textos, mudando só o NCM → passa.
  - `nucleo_corrigir_obrigatorio_recusa`: NCM já preenchido, Categoria exigida vazia; troca o NCM por outro válido → recusa com `categoria_definida`.
  - `nucleo_filha_obrigatoria_salva`: Aviamento exigido; bloco do BOM acrescenta o 1º aviamento com NCM exigido vazio → passa. `nucleo_filha_outra_recusa`: aviamento já existe, muda só o consumo → recusa com `ncm_preenchido`.
  - `nucleo_bom_regravado_igual`: bloco do BOM enviado idêntico ao gravado + NCM preenchido → passa (regravar igual não é mudança).
  - `nucleo_acoplados_passam`: (a) Lançamento exigido: `semana` + `data_lancamento` juntos, com NCM exigido vazio → passa; (b) Categoria exigida numa loja com REF automática: preencher a Categoria (a REF muda sozinha) → passa; (c) Tecido com cor exigido: acrescentar tecido e cor (muda `tecidos_planejados`) → passa.
  - `nucleo_posicao_de_antes`: kanban automático ligado, requisito de entrada da coluna B = Grade; NCM exigido a partir de B e vazio; card em A; salvar a grade → passa e o card vai para B; o Salvar seguinte mudando `nome` → recusa.
  - `nucleo_reprovado_salva`; `nucleo_sem_etapa_salva`; `nucleo_coluna_orfa_salva`.
  - `nucleo_super_admin_tambem` (C14): mesmo caso de `nucleo_outra_mudanca_recusa` como super admin → recusa.
  - `nucleo_duas_pessoas`: A salva só o NCM, B salva só a Categoria (cada um com o `rev` recarregado) → ambos passam.
  - `lista_fechada` (anti-drift): as funções de `public` cujo texto contém `_obrig_depois(` são exatamente `_obrig_depois` e `salvar_card_planejamento` (a Task 3B acrescenta `salvar_produto_acabado` ×2, `salvar_produto_importado` ×2 e `salvar_grade_revenda`; a Task 5, `_editar_cards_em_massa_core`); cada uma também contém `_obrig_antes(`.
  - `header_coberto` (anti-drift): toda chave de `c_header_ok` de `salvar_card_planejamento` é uma unidade `col:` de `_obrig_unidades()` ou está na lista de isentas, que é exatamente `ref`, `markup_editado`, `status_planejamento`, `modelo_base_id`, `custo_simulado`, `motivo_cancelamento`, `lacrado`; coluna nova fora das duas listas faz o teste falhar.
  - `retrato_normaliza`: `''` × NULL, `0` × NULL, `{}` × NULL e espaço no fim dão o mesmo retrato; BOM apagado e regravado igual dá o mesmo retrato.
  - `execute_revogado`: os 4 helpers novos sem EXECUTE para PUBLIC/anon/authenticated.
- [ ] **Step 3: Rodar e ver falhar** — FAIL (`_obrig_antes does not exist`).
- [ ] **Step 4: Escrever a migration e os inversos.** Guarda de md5 de `salvar_card_planejamento`. `_down`: restaura o texto de antes (guarda pelo md5 DEPOIS; recusa se a 995500 ainda estiver viva) e deixa `_obrig_antes` devolvendo `'{}'`. `_down_drop`: `DROP` dos 4 helpers.
- [ ] **Step 5: Aplicar na cópia local e diff-validar** (só as 2 linhas + a declaração `v_obrig jsonb;`); anotar o md5 DEPOIS no cabeçalho.
- [ ] **Step 6: Rodar e ver passar** — este arquivo + regressão: `tests/integration/corvo-transicoes.test.ts`, `kanban-auto.test.ts`, `requisitos-pa-pi.test.ts` e os testes que cobrem `salvar_card_planejamento` (`grep -ln "salvar_card_planejamento" tests/integration`), todos por caminho literal → PASS.
- [ ] **Step 7: Ensaiar a volta** (`_down`, md5 de antes conferidos, reaplicar, PASS).
- [ ] **Step 8: Commit** — `feat(db): campos obrigatorios - retrato, conferente e trava no nucleo do Sheet`.

### Task 3B: Banco — trava no Produto Acabado e no Importado; o que tem de passar

**Files:**
- Create: `supabase/migrations/20261231995500_obrig_trava_pa_pi.sql`, `supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql`
- Test: `tests/integration/obrig-trava-pa-pi.test.ts`, `tests/integration/obrig-passa.test.ts`
- Ler antes: `docs/regras/produto-acabado-importado.md` (o que o Salvar do produto copia para o card). Textos base em `20261101190000_seg_s3d_gates_planejamento.sql`: `salvar_produto_acabado` (3 args md5 ANTES `b5c221a6ed46d43da732e411d523dd98`, 4 args `0c49981e9b459662cc2c6eda97de66d1`), `salvar_produto_importado` (4 args `6fa4c5eeb72d6464d4b89a4027613c63`, 5 args `22232a0b47eb0a23e3b464029fc84bbe`), `salvar_grade_revenda` (`c994305f2f9b4045a7631f4835f75602`); mesma regra do md5 vivo da Task 3.

**Interfaces — Consumes:** `_obrig_antes`, `_obrig_depois` (Task 3).
**Produces:** as 2 `salvar_produto_acabado`, as 2 `salvar_produto_importado` e `salvar_grade_revenda` (id = `_modelo_id`) com as mesmas duas linhas; nos produtos, o id do card é o `modelo_id` do produto `_id` (produto novo ou sem card = `ARRAY[]::uuid[]`, nada a conferir). RPC nova `public.salvar_grade_revenda_inicial(<mesmos argumentos de salvar_grade_revenda>)`: mesmas conferências de posse/permissão do wrapper atual, recusa com `grade_inicial_ja_existe` (P0001) se o card já tem linha em `modelo_grades`, chama `_salvar_grade_revenda_core` e NÃO confere obrigatórios; `usePlanejamentoSave.ts:790` (grade logo depois do `INSERT` do card novo) passa a chamá-la (troca feita na Task 9). Registrar no anti-drift `DONOS` e traduzir o erro em `erro-mensagem.ts` (Task 7). Os `_core` NÃO mudam (Replicar, criar cards e o servidor chamam o `_core` e passam).

- [ ] **Step 1: Testes que falham** — `obrig-trava-pa-pi.test.ts`:
  - `pa_fornecedor_salva` (Fornecedor exigido; `salvar_produto_acabado` preenchendo `empresa_id`); `pa_outra_mudanca_recusa` (muda `composicao` com Fornecedor vazio); `pa_espelho_nao_conta` (preencher só a Categoria no produto, que o servidor copia para o card → passa); `pa_sem_card_salva`; `pa_nao_se_aplica` (Molde exigido não trava comprado). Os mesmos 5 com prefixo `pi_` para `salvar_produto_importado`.
  - `passa_preco_comprado`: `salvar_precos_fixo_produto_acabado`, `…_importado` e `salvar_markups_produto_acabado` com NCM exigido vazio → gravam.
  - `passa_sistema`: com NCM exigido vazio, cada um grava sem erro — `lancar_modelo`, `kanban_mover`, o processamento da fila do kanban (forçar como `kanban-auto.test.ts` faz), fechar e reabrir custo, fechar e reabrir Lacrado, `aprovar_servico_mo`, `salvar_peca_teste`, `salvar_grade_programada`, `salvar_plan_tecido_cards`, a RPC que aplica a troca de lançamento do Mural, `replicar_produtos_acabados`, `salvar_modelo_bom`, `salvar_explosao`, `salvar_cq`. (Achar a assinatura de cada uma no teste de integração que já a exercita.)
  - `grade_revenda_salva_grade_exigida`; `grade_revenda_recusa_com_outro_faltando`; `grade_inicial_so_sem_grade` (2ª chamada → `grade_inicial_ja_existe`); `grade_inicial_outra_loja` (recusa).
  `obrig-passa.test.ts`: os casos `passa_preco_comprado` e `passa_sistema` acima, mais `criacao_em_coluna_exigida` (card comprado e card interno inseridos JÁ numa coluna exigida, com NCM vazio: o `INSERT` e os passos de criação — `salvar_modelo_bom`, `salvar_colaboradores_iniciais`, `salvar_insumos_iniciais`, `salvar_modelo_servico_mo`, `salvar_grade_revenda_inicial` — gravam; o 1º Salvar do núcleo mudando `nome` é recusado) e a atualização de `lista_fechada`.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Migration + `_down`** (guardas de md5 das 5; o `_down` restaura os 5 textos e deixa `salvar_grade_revenda_inicial` recusando sempre; `_down_drop` a remove). **Step 4: Aplicar, diff-validar as 5, rodar e ver passar** (+ `requisitos-pa-pi.test.ts` e os testes que exercitam `salvar_produto_*`).
- [ ] **Step 5: Commit** — `feat(db): campos obrigatorios - trava no Produto Acabado e no Importado`.

### Task 4: Banco — trava nas gravações diretas

**Files:**
- Create: `supabase/migrations/20261231996000_obrig_trava_direta.sql`, `…_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-trava-direta.test.ts`
- Ler antes: `fn_seg_pagina_modelos` (idioma `current_user`) e `fn_kanban_fila_por_modelo` (tabelas de transição) na cópia local; como os testes `seg-*` simulam o PostgREST (`SET LOCAL ROLE authenticated` + claims).

**Interfaces — Consumes:** `_obrig_ativo`, `_obrig_exigidos`, `_obrig_veredito`, `_obrig_recusar`, `_avaliar_condicoes_kanban_core`.
**Produces:**
- `public._obrig_conferir_direto(_itens jsonb) RETURNS void` (DEFINER; **concedido** a `authenticated`, revogado de PUBLIC/anon — o gatilho roda como quem chamou) — `_itens = [{"id": uuid, "status": text, "status_plan": text, "unidades": text[]}]`; só olha cards da loja de `get_user_tenant_id()` (ou qualquer um, se super admin); item com `status_plan` reprovado é pulado; `exigidos` pelo `status` recebido; avalia TODOS os ids numa chamada só do avaliador; chama `_obrig_veredito` com `_antes` NULL; uma recusa única com todos os cards. Não devolve nada: quem chamar por fora só recebe a mesma recusa que receberia ao gravar.
- `public.fn_obrig_trava_direta() RETURNS trigger` (INVOKER) — sai sem fazer nada se `current_user NOT IN ('authenticated','anon')` ou `current_setting('app.explosao_sistema', true) = 'on'`; calcula as unidades de cada linha comparando `antigas` × `novas` nas colunas `col:` de 7.4 (em `modelos`) ou `prod:` (nas duas de produto; o card é o `modelo_id`, NULL = pula), com a mesma normalização do retrato; descarta linha sem unidade e linha cuja única unidade é `col:preco_venda`; se sobrar algo, chama `_obrig_conferir_direto` com o status da linha ANTIGA (para produto: o status atual do card).
- Gatilhos `trg_zz_obrig_trava_direta` em `public.modelos`, `public.produtos_acabados`, `public.produtos_importados`: `AFTER UPDATE … REFERENCING OLD TABLE AS antigas NEW TABLE AS novas FOR EACH STATEMENT`.

- [ ] **Step 1: Escrever os testes que falham** (todos como `authenticated` com claims, salvo o indicado; NCM exigido e vazio no card A; card B completo):
  - `direto_outra_mudanca`: `UPDATE modelos SET nome = … WHERE id = A` → recusa `obrigatorios_faltando: A=ncm_preenchido`.
  - `direto_preenche_tudo`: `SET ncm = '61091000'` (o único exigido vazio) → passa. `direto_sem_regra_3`: NCM e Categoria exigidos vazios, `SET ncm = …` → recusa com `categoria_definida` (na gravação direta não vale "só preencheu obrigatório").
  - `direto_lote_lista_todos`: um `UPDATE … WHERE id IN (A, B, C)` mudando `estilista_id`, com A e C faltando → uma recusa com A e C, e nenhum dos 3 mudou.
  - `direto_lista_excel`: `UPDATE` com `.eq(rev)` de `descricao_produto` + `peso_kg` (o formato de `salvarProduto`) → recusa.
  - `direto_so_status`, `direto_so_mix`, `direto_so_ordem` (`ordem_criacao_enviada`, `ordem_criacao_enviada_at`, `status_planejamento`), `direto_so_preco_lista` (`preco_venda`), `direto_so_vinculo` (`produtos_acabados.modelo_id`) → passam.
  - `direto_produto_recusa` (`UPDATE produtos_acabados SET composicao`), `direto_produto_mix_passa`.
  - `direto_como_dono_passa`: o mesmo `UPDATE` de `direto_outra_mudanca` sem `SET ROLE` (como uma função DEFINER) → passa. `direto_explosao_passa`: com `set_config('app.explosao_sistema','on',true)` → passa.
  - `insert_passa`: `INSERT` de card novo na coluna exigida com NCM vazio → passa.
  - `direto_reprovado_passa`; `direto_loja_sem_config_passa`.
  - `conferente_nao_vaza`: como usuário da loja X, `_obrig_conferir_direto` com id de card da loja Y → não levanta erro nem devolve dado.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Escrever a migration e os inversos.** Cabeçalho avisa: `CREATE TRIGGER` pega `SHARE ROW EXCLUSIVE` nas 3 tabelas (ida em horário calmo, como a 480000). `_down`: `fn_obrig_trava_direta` vira `RETURN NULL` (freio, sem trava de tabela). `_down_drop`: `DROP TRIGGER` nas 3 + `DROP FUNCTION`.
- [ ] **Step 4: Aplicar, rodar e ver passar** — este arquivo + `tests/integration/obrig-trava-rpc.test.ts` + os testes que conferem EXECUTE de funções `_` (`grep -ln "has_function_privilege" tests/integration`; `_obrig_conferir_direto` é a única `_obrig_*` concedida a `authenticated`: registrar a exceção onde o teste pedir) + os `seg-*` que gravam `modelos` (`grep -ln "fn_seg_pagina_modelos\|SET LOCAL ROLE authenticated" tests/integration`).
- [ ] **Step 5: Medir** — `EXPLAIN ANALYZE` de um `UPDATE modelos SET mix_id = mix_id` em 300 cards como dono, antes e depois do gatilho; registrar os dois tempos no cabeçalho (esperado: diferença desprezível, a função sai na 1ª linha).
- [ ] **Step 6: Commit** — `feat(db): campos obrigatorios - trava nas gravacoes diretas`.

### Task 5: Banco — Editar em massa numa transação só

**Files:**
- Create: `supabase/migrations/20261231997000_obrig_editar_em_massa.sql`, `…_down.sql`, `…_down_drop.sql`
- Test: `tests/integration/obrig-massa.test.ts`
- Ler antes: `src/components/planejamento/BulkEditDialog.tsx:95-160` (as chaves do `patch`) e `gravarPlano`/`planejarDatasEmMassa`.

**Interfaces — Consumes:** `_obrig_antes`, `_obrig_depois` (Task 3); `_seg_exige_pagina`.
**Produces:**
- `public.editar_cards_em_massa(_grupos jsonb) RETURNS integer` (wrapper: login, módulo `criacao`, `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`).
- `public._editar_cards_em_massa_core(_grupos jsonb) RETURNS integer` — `_grupos = [{"ids": [uuid…], "patch": {coluna: valor}}]`. Colunas aceitas (lista fechada = as que o diálogo manda): `colecao_id`, `colecao`, `subcolecao`, `categoria_principal_id`, `subcategoria1_id`, `subcategoria2_id`, `estilista_id`, `linha_id`, `origem`, `semana`, `mes_id`, `ano_id`, `status_planejamento`, `versao`, `data_lancamento`, `data_lancamento_real` (conferir contra o arquivo e acrescentar a que faltar); outra chave → `P0001 'massa_campo_invalido: <chave>'`. Todo id tem de ser da loja de quem chama, senão `P0002 'nao_encontrado: modelo'`. Ordem: `v_obrig := _obrig_antes(todos os ids)` → um `UPDATE` por grupo, só com as chaves presentes no `patch` (valores via `jsonb_populate_record(NULL::public.modelos, patch)`, nomes via `format('%I')`) → `PERFORM _obrig_depois(v_obrig)` → devolve o total de linhas. Os gatilhos de `modelos` (Lacrado, Integração, espelho, REF) seguem valendo. ⚠️ A RPC roda como dono: as duas guardas de `modelos` que saem cedo para quem não é `authenticated` deixam de agir e são repostas assim — `fn_seg_pagina_modelos` (permissão de página e proteção do `lancado`): o wrapper exige a página e `lancado` não está na lista de colunas; `fn_seg_fechamento_direto` (colunas de fechamento): nenhuma está na lista. A RLS é reposta pela conferência de loja de todos os ids. Registrar a RPC no anti-drift `DONOS` (`docs/regras/modulos-e-papeis.md`).

- [ ] **Step 1: Testes que falham** — `massa_feliz` (2 grupos, 3 cards, tudo gravado, devolve 3); `massa_tudo_ou_nada` (grupo 1 ok, grupo 2 com card bloqueado → recusa e o grupo 1 NÃO ficou gravado); `massa_muitos_bloqueados` (60 cards bloqueados → mensagem com 40 ids e `;+20`, nada gravado); `massa_so_obrigatorio_passa` (o patch preenche o Estilista exigido em cards com NCM também vazio → passa); `massa_categoria_zera_sub` (patch de Categoria com `subcategoria1_id: null` e Subcategoria 1 exigida → recusa); `massa_outra_loja` (`P0002`); `massa_campo_invalido` (`preco_venda`); `massa_sem_pagina` (`42501`); `massa_somente_leitura` (usuário que só vê o Planejamento → `42501`); `massa_loja_inativa` (recusa); `massa_colunas_protegidas` (`lancado`, `custo_fechado_em`, `lacrado` → `massa_campo_invalido`); `massa_lacrado_continua_valendo` (card fechado segue recusado pelo gatilho dele); atualizar `lista_fechada` da Task 3.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Migration + inversos** (`_down`: o `_core` passa a recusar com `P0001 'massa_indisponivel'`; `_down_drop`: `DROP` das duas). **Step 4: Aplicar, rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(db): editar em massa em uma transacao com a trava dos obrigatorios`.

### Task 6: Banco — liga/desliga no "Enviar à Explosão" (D6)

**Files:**
- Create: `supabase/migrations/20261231998000_obrig_envio.sql`, `…_down.sql`
- Test: `tests/integration/obrig-envio.test.ts`
- Ler antes: `docs/regras/explosao-cad-loss.md`; `tests/integration/f6-explosao-requisitos.test.ts` (modelo de teste do envio). Texto base do wrapper: `20261103100000_mod_gates_rpcs.sql` (md5 ANTES `55a928b741d40435535382ed9e03a5ec`).

**Interfaces — Produces:**
- `public._obrig_faltas_envio(_tenant uuid, _modelo_id uuid) RETURNS text[]` — `'{}'` se `exige_envio` = false; senão os exigidos (`_obrig_exigidos` com `_kanban_status_gate` de AGORA — C10) que estão vazios no avaliador.
- `enviar_modelo_para_cad` (wrapper, mesma assinatura): depois dos portões e antes do `_core`, se houver falta → `RAISE EXCEPTION 'obrigatorios_faltando_envio: %', <id>=<chaves> USING ERRCODE = 'P0001'`. O `_core` não muda.

- [ ] **Step 1: Testes que falham** — `envio_ligado_recusa` (NCM exigido vazio, card apto ao envio → `P0001` `obrigatorios_faltando_envio`, `enviado_cad` segue false); `envio_desligado_envia`; `envio_ligado_completo_envia`; `envio_padrao_ligado_sem_config_envia` (C5: ligado de nascença não muda nada sem campo configurado); `envio_antes_da_coluna_envia`.
- [ ] **Step 2–4: falhar → migration + `_down` (restaura `55a928b7…`) → aplicar, diff-validar, passar** (+ `f6-explosao-requisitos.test.ts`).
- [ ] **Step 5: Commit** — `feat(db): campos obrigatorios no Enviar a Explosao (liga/desliga)`.

### Task 7: Tela — biblioteca pura (catálogo, régua, veredito, erro)

**Files:**
- Create: `src/lib/obrigatorios/catalogo.ts`, `src/lib/obrigatorios/regra.ts`, `src/lib/obrigatorios/erro.ts`
- Modify: `src/lib/erro-mensagem.ts` (ramo novo antes do genérico de `P0001`)
- Test: `tests/unit/obrigatorios-regra.test.ts`, `tests/unit/erro-mensagem-obrigatorios.test.ts`, `tests/integration/obrig-anti-drift.test.ts`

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
export function exigidosNaPosicao(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[], statusGate: string | null | undefined): string[];
export const OBRIG_NA_COMPRADO: readonly string[];                 // ≡ _obrig_na_comprado()
export function veredito(exigidos: string[], antes: Record<string, boolean> | null, depois: Record<string, boolean>, unidades: string[]): string[]; // [] = pode salvar; antes null = sem a regra 3
export function colunasOrfas(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[]): string[]; // chaves cuja coluna sumiu (C7)
// erro.ts
export type FaltasObrigatorios = { envio: boolean; porCard: Record<string, string[]>; aMais: number };
export function faltasDoErro(e: unknown): FaltasObrigatorios | null;
export function rotulosDasFaltas(chaves: string[]): string[];
```
`statusGate` é o de `statusParaGate` (null = Reprovado, nada exigido). `aviso` de `fornecedor_definido`: "No produto interno, o fornecedor vem do cadastro do Tecido 1."; de `dimensoes_preenchidas`: "Conta só com as três medidas."; de `subcategoria2_definida`: o aviso que já existe em `CONDICOES`.
Texto de `mensagemErro`: 1 card → `Para salvar nesta etapa, preencha: NCM, Categoria.`; vários → `N card(s) estão com campos obrigatórios vazios. Nada foi alterado.`; envio → `Para enviar à Explosão, preencha: …`.

- [ ] **Step 1: Testes que falham** — `obrigatorios-regra.test.ts` roda TODOS os casos de `tests/fixtures/obrigatorios-casos.json` em `exigidosNaPosicao` e `veredito` (mesmos esperados do SQL) + `lerObrigConfig` com lixo (`null`, lista no lugar de objeto) devolve vazio; `erro-mensagem-obrigatorios.test.ts`: `faltasDoErro` lê `obrigatorios_faltando: a=ncm_preenchido,categoria_definida;b=ncm_preenchido;+3` e a forma `_envio`, devolve `null` para outro `P0001`, e `mensagemErro` dá os 3 textos acima; `obrig-anti-drift.test.ts` (banco): `_obrig_catalogo()` = chaves de `OBRIG_CAMPOS` na ordem, `_obrig_unidades()` = `OBRIG_UNIDADES`, `_obrig_na_comprado()` = `OBRIG_NA_COMPRADO`, e toda chave está em `CONDICOES` com módulo `planejamento` ou `desenvolvimento`.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Implementar. Step 4: Rodar e ver passar** (os 3 arquivos, por caminho literal).
- [ ] **Step 5: Commit** — `feat(obrigatorios): catalogo, regua e veredito no cliente`.

### Task 8: Tela — Config da Loja (nível 1 e nível 2)

**Files:**
- Create: `src/components/admin/CamposObrigatoriosSuperAdminCard.tsx`, `src/components/admin/CamposObrigatoriosCard.tsx`
- Modify: `src/routes/_authenticated/admin/configuracoes.tsx` (estado `cfg`, leitura, mapas `cfg:*`, descrição das mudanças, montagem dos 2 cards), `src/lib/config-loja-colab.ts` (`COLUNAS_PAGINA` 30 → 32, `rotuloColuna`, `serializarColuna`), `src/lib/audit-legivel.ts` e `src/lib/auditoria/mascara.ts` (rótulos e lista permitida de `tenant_config.obrig_colunas`, `tenant_config.obrig_exige_envio`, `obrig_campos_permitidos.campos`)
- Test: `tests/unit/config-loja-obrigatorios.test.ts` (+ os anti-drift de UI que já existem)
- Ler antes: `docs/regras/config-da-loja.md`, `ui-edicao.md`, `colaboracao-e-carga.md`; como `explosao_requisitos` e `loss_padrao` entraram na página (`configuracoes.tsx:204-207, 292-294, 376-399, 1476-1487, 1778`).

**Interfaces — Consumes:** `OBRIG_CAMPOS`, `lerObrigConfig`, `colunasOrfas` (Task 7); RPC `obrig_definir_permitidos`; `salvar_config_loja` com as 2 chaves.
**Produces:** query `["obrig-permitidos", tenantId]` (`select campos from obrig_campos_permitidos`, lança erro de leitura) usada também pelas Tasks 9 e 10 via `useObrigConfig(tenantId): { cfg: ObrigConfig; pronto: boolean; erro: boolean }` em `src/hooks/useObrigConfig.ts`.

Comportamento:
- **Nível 1** (`CamposObrigatoriosSuperAdminCard`, só renderiza com `isSuperAdmin`): título "Campos que a loja pode exigir"; lista dos 39 por grupo (Planejamento / Desenvolvimento) com caixa de marcar e o `aviso`; rascunho local; botão **Salvar lista** próprio (chama a RPC; nada grava antes dele); texto de ajuda: "Tirar um campo daqui desliga a exigência dele na loja. A coluna escolhida fica guardada."
- **Nível 2** (`CamposObrigatoriosCard`, para quem abre a Config da Loja): título "Campos obrigatórios"; só os campos marcados no nível 1; por campo, um seletor "A partir de" com as colunas do board + "Não exigir" e, se a loja usa Produto Acabado/Importado, um segundo seletor "Comprados: a partir de" com as colunas de `revenda_kanban_colunas` (campo de `OBRIG_NA_COMPRADO` aparece como "não se aplica", sem seletor); interruptor `Exigir também no "Enviar à Explosão"`; aviso âmbar por campo cuja coluna sumiu do board ("A coluna escolhida não existe mais: este campo não está sendo exigido."); lista vazia = "Nenhum campo liberado para esta loja." Entra no rascunho `cfg` da página e grava no Salvar da página (compare-and-set por coluna); `data-colab-path="cfg:obrig_colunas"` e `"cfg:obrig_exige_envio"`.

- [ ] **Step 1: Teste que falha** — `config-loja-obrigatorios.test.ts`: `COLUNAS_PAGINA` contém as 2 chaves; `montarMudancas` manda `obrig_colunas` só quando mudou e com `_base` do valor carregado; "Não exigir" REMOVE a chave do mapa (não grava string vazia); trocar a coluna do fluxo próprio não toca o mapa `comprado`.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Implementar os 2 cards e a ligação na página. Step 4: Rodar e ver passar** + `npm run build` + `npx tsc --noEmit 2>&1 | grep TS2304` (vazio) + os testes anti-drift de UI (`grep -ln "ui-padroes\|anti-drift" tests/unit | head`).
- [ ] **Step 5: Conferir na cópia local** (prévia do coordenador): super admin marca 2 campos e salva; admin da loja não vê o card do nível 1, vê os 2 campos, escolhe coluna, salva; Auditoria mostra as duas gravações com autor e hora.
- [ ] **Step 6: Commit** — `feat(config-loja): campos obrigatorios em 2 niveis`.

### Task 9: Tela — Sheet do Planejamento/Desenvolvimento e o "Enviar à Explosão"

**Files:**
- Create: `src/components/shared/AvisoObrigatorios.tsx`, `src/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha.ts`
- Modify: `src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts` (pré-checagem antes de `salvarCardPlanejamento`; ramo do `onError`), `src/components/planejamento/PlanejamentoDetail.tsx` (aviso junto da barra de ações), `src/components/planejamento/planejamento-detail/ficha/envio-explosao.ts` e `useEnviarExplosao.ts` (faltas do envio)
- Test: `tests/unit/obrigatorios-ficha.test.ts`, `tests/unit/envio-explosao-obrigatorios.test.ts`
- Ler antes: `docs/regras/planejamento-sheet.md`, `ui-edicao.md`; `usePlanejamentoSave.ts:560-720` (ordem do Salvar; a pré-checagem da Categoria é o modelo de "recusa antes de gravar"); `ficha/useFichaKanban.ts` (mapa de condições e `statusGate`).

**Interfaces — Consumes:** Task 7; `useObrigConfig` (Task 8); o mapa de condições salvo do card (`useFichaKanban`).
**Produces:**
```ts
// obrigatorios-ficha.ts (puro)
export type EntradaPrevisao = {
  exigidos: string[];                       // exigidosNaPosicao com o statusGate do card salvo
  condSalva: Record<string, boolean>;       // avaliar_condicoes_kanban do card
  header: Record<string, unknown>;          // o payload que o Salvar vai mandar
  base: Record<string, unknown>;            // o cabeçalho carregado do servidor
  blocos: { tecidos?: boolean; aviamentos?: boolean; insumos?: boolean; grade?: boolean; colaboradores?: boolean; mo?: boolean }; // o que este Salvar regrava E mudou
  rascunho: { aviamentos: number; insumos: number; tecidosComCor: number; gradeTotal: number; modelistas: number; piloteiros: number; moComValor: number };
  comprado: boolean;
};
export function unidadesDoSalvar(e: EntradaPrevisao): string[];       // col:* por diferença normalizada ('' = null, texto aparado) + tab:* dos blocos
export function condicoesDepois(e: EntradaPrevisao): Record<string, boolean>; // condSalva sobreposta pelas que o rascunho decide
export function preverSalvar(e: EntradaPrevisao): string[];           // veredito(exigidos, condSalva, condicoesDepois, unidadesDoSalvar); [] = pode
export function headerSoMudancas(header: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown>; // só as chaves cujo valor normalizado difere da base
// AvisoObrigatorios.tsx
export function AvisoObrigatorios(props: { faltam: string[]; titulo?: string }): JSX.Element | null; // role="alert"; lista os rótulos
```
`condicoesDepois` decide pelo rascunho, com a mesma conta do banco: as de coluna do cabeçalho (texto aparado ≠ vazio; número > 0; lista com ≥ 1; Dimensões = as três > 0; Coleção = texto OU id); `aviamento_definido` = `rascunho.aviamentos > 0`; `insumo_definido`; `tecido_com_variante`; `grade_preenchida` = `gradeTotal > 0`; `modelista_definido`; `piloteiro_definido`; `servico_mo_preenchido`. As demais (`fornecedor_definido`, `grade_todas_variantes`, `tecido_planejado`, preço do comprado) ficam com o valor salvo. O banco continua sendo quem decide: se a previsão deixar passar e o banco recusar, o mesmo aviso aparece com a lista do banco.

Comportamento:
- Com card numa posição com exigidos vazios, o Sheet mostra o aviso fixo acima da barra de ações: "Campos obrigatórios nesta etapa: NCM, Categoria." (sai quando tudo estiver preenchido no rascunho).
- Com exigido vazio na posição do card, o cabeçalho que vai para `salvar_card_planejamento` é `headerSoMudancas(payload, base)` (a RPC só grava as chaves presentes); sem exigido vazio, o payload segue como hoje.
- No card novo, a grade do comprado gravada logo depois do `INSERT` (`usePlanejamentoSave.ts:790`) passa a chamar `salvar_grade_revenda_inicial` (Task 3B).
- Clique em Salvar com `preverSalvar` ≠ `[]`: nenhuma chamada ao servidor; o aviso passa a "Para salvar, preencha: …" e um toast repete; o rascunho fica intacto.
- Recusa do banco (`faltasDoErro(e)` ≠ null) no `onError`: mesmo aviso, sem cair no merge/retry de conflito e sem toast genérico.
- "Enviar à Explosão": `pendenciasEnvioExplosao` ganha a entrada `obrigFaltando: string[]` (rótulos dos exigidos vazios, só com `cfg.exigeEnvio`) e as soma à lista "Para enviar, falta"; `useEnviarExplosao` trata `obrigatorios_faltando_envio` com `mensagemErro`.

- [ ] **Step 1: Testes que falham** — `obrigatorios-ficha.test.ts`: `so_ncm_passa`; `nome_mais_ncm_faltando_categoria_recusa`; `header_reenviado_igual_nao_e_mudanca` (`''` × null, espaço no fim, array igual); `header_legado_so_mudancas` (base com medida de 3 casas, `0` no peso e NCM sem máscara; o payload montado pelo construtor real do Salvar mudando só o NCM → `headerSoMudancas` devolve só `ncm`); `corrigir_ncm_com_categoria_faltando_recusa`; `primeiro_aviamento_passa` × `consumo_mudou_recusa`; `semana_e_data_juntas_passam`; `comprado_ignora_preco_no_header`; `sem_exigidos_passa`. `envio-explosao-obrigatorios.test.ts`: com `exigeEnvio` e NCM vazio a lista ganha "NCM"; com `exigeEnvio=false` não ganha.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Implementar** (a pré-checagem entra logo antes do bloco `if (isEdit && modeloId)` que chama o núcleo; card novo não confere — C13). **Step 4: Rodar e ver passar** + regressão `tests/unit` do Salvar do Sheet (`grep -ln "usePlanejamentoSave\|save-ficha" tests/unit`), build e tsc.
- [ ] **Step 5: Conferir na cópia local** nos dois quadros (Planejamento e Desenvolvimento): os 4 casos do Step 1 em tela, mais Reprovado e card antes da coluna (salvam).
- [ ] **Step 6: Commit** — `feat(sheet): aviso e trava dos campos obrigatorios no Salvar e no Enviar a Explosao`.

### Task 10: Tela — Produto Acabado, Produto Importado, Editar em massa e Lista tipo Excel

**Files:**
- Modify: `src/components/produto-acabado/ProdutoAcabadoSheet.tsx` (em torno de `:868`), `src/components/produto-importado/ProdutoImportadoSheet.tsx` (`:1078`), `src/components/planejamento/BulkEditDialog.tsx` (`:95-175`), `src/lib/produto-grade/salvar.ts` (`textoErroSalvar`), `src/lib/produto-grade/grade-revenda.ts` (erro do `salvar_grade_revenda`)
- Create: `src/lib/obrigatorios/previa-massa.ts`
- Test: `tests/unit/obrigatorios-previa-massa.test.ts`, `tests/unit/obrigatorios-produto.test.ts`
- Ler antes: `docs/regras/produto-acabado-importado.md`, `ui-edicao.md`.

**Interfaces — Consumes:** Tasks 7 e 8; RPC `editar_cards_em_massa(_grupos)`; `avaliar_condicoes_kanban(_ids)`.
**Produces:**
```ts
// previa-massa.ts (puro)
export type CardMassa = { id: string; nome: string; ref: string | null; origem: string | null; statusGate: string | null; cond: Record<string, boolean> };
export type BloqueioMassa = { id: string; nome: string; ref: string | null; faltam: string[] };
export function previaMassa(i: { cards: CardMassa[]; patchPorCard: (id: string) => Record<string, unknown>; cfg: ObrigConfig; ordem: (origem: string | null) => string[] }): BloqueioMassa[];
```
(`patchPorCard` já traz a data do grupo de cada card; `antes` = `cond`; as condições de coluna são sobrepostas pelo patch; as unidades são as chaves do patch cujo valor muda, como `col:*`.)

Comportamento:
- **Editar em massa (C9):** ao aplicar, lê as condições dos cards escolhidos (falha de leitura = erro, nada gravado), calcula `previaMassa`; havendo bloqueio, não chama o servidor e mostra no próprio diálogo "N card(s) ficariam com campo obrigatório vazio. Nada foi alterado." com a lista (nome/REF → campos); sem bloqueio, chama `editar_cards_em_massa` com os grupos de `planejarDatasEmMassa` (uma chamada; sai o `gravarPlano` por grupo e o ramo de gravação parcial). Recusa do banco → mesma lista, com os nomes dos cards da seleção.
- **PA/PI:** o Salvar grava produto a produto (uma chamada por produto, como hoje). Antes de `salvar_produto_*`, para cada produto ligado a card, calcula `veredito` com o mapa `pa-kanban-cond`/`pi-kanban-cond`, as unidades `prod:*` que mudaram no rascunho e as condições que o rascunho decide (Fornecedor, Categoria/Subcategorias/Linha, Coleção/Subcoleção/Lançamento, Foto); bloqueado → aquele produto não é enviado, fica como "editado" e o `AvisoObrigatorios` na barra do Sheet diz o produto e os campos; os demais produtos gravam. Recusa do banco → mesmo aviso; o passo do preço (2ª chamada) não roda quando a 1ª foi recusada (já é assim: a 1ª lança).
- **Lista tipo Excel e grade do comprado:** só a tradução — a linha recusada mostra "Para salvar nesta etapa, preencha: …" (resultado parcial por linha continua como hoje).

- [ ] **Step 1: Testes que falham** — `obrigatorios-previa-massa.test.ts`: `sem_bloqueio_lista_vazia`; `lista_todos_os_bloqueados` (3 de 5); `patch_que_preenche_o_exigido_libera`; `categoria_zera_subcategoria_bloqueia`; `data_por_grupo` (card cujo grupo recebe data e tem Data planejada exigida passa). `obrigatorios-produto.test.ts`: `fornecedor_preenchido_passa`, `composicao_com_fornecedor_vazio_recusa`, `produto_sem_card_passa`, `textoErroSalvar` traduz a recusa.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Implementar. Step 4: Rodar e ver passar** + testes existentes do diálogo em massa (`grep -ln "BulkEdit\|planejarDatasEmMassa" tests/unit`), build e tsc.
- [ ] **Step 5: Conferir na cópia local** — Editar em massa com 1 bloqueado entre 3 (nada muda, lista aparece); PA e PI com Fornecedor exigido; Lista tipo Excel com NCM exigido.
- [ ] **Step 6: Commit** — `feat(obrigatorios): PA, PI, editar em massa e lista tipo Excel`.

### Task 11: Manual, regras da área e ordem do deploy

**Files:**
- Create: `docs/regras/campos-obrigatorios.md`
- Modify: `CLAUDE.md` (uma linha no mapa: "Campos obrigatórios, `obrig_*`, `_obrig_*`, `src/lib/obrigatorios/` → `campos-obrigatorios.md` + `kanban.md` + `config-da-loja.md`"), `docs/regras/kanban.md`, `config-da-loja.md` (32 colunas), `planejamento-sheet.md`, `produto-acabado-importado.md`, `deploys-e-volta.md` (uma frase cada, apontando para o arquivo novo), `src/lib/manual/conteudo/criacao.ts` (seção nova) e o conteúdo da Config da Loja no Manual (`grep -rn "Requisitos" src/lib/manual/conteudo/ | head`)
- Test: os testes do Manual que já existem (`grep -ln "manual" tests/unit | head`)

- [ ] **Step 1: Escrever `docs/regras/campos-obrigatorios.md`** (até 60 linhas, estado atual): os 2 níveis e onde cada um mora; a régua (posição de antes, sem etapa, Reprovado, coluna órfã); a regra D8 em 4 linhas; as duas portas da trava e a lista fechada de RPCs; a tabela 7.5 resumida (trava/passa); catálogo e exclusões de 7.4; como acrescentar um campo (catálogo SQL + `OBRIG_CAMPOS` + unidade nos dois mapas + retrato + fixture); como cobrir uma tela nova (RPC chama `_obrig_antes/_depois` e entra em `lista_fechada`); md5 ANTES/DEPOIS das 8 funções redefinidas; ordem de ida `993000 → 994000 → 995000 → 995500 → 996000 → 997000 → 998000 → SITE`; volta `SITE → 998000_down → 997000_down → 996000_down → 995500_down → 995000_down → 994000_down → 993000_down` (os `_down_drop` depois, opcionais, em LIFO); quem redefinir `salvar_config_loja`, `salvar_card_planejamento`, `salvar_produto_*`, `salvar_grade_revenda` ou `enviar_modelo_para_cad` parte do texto destas migrations.
- [ ] **Step 2: Manual** — seção "Campos obrigatórios" (linguagem neutra): quem escolhe os campos, quem escolhe a coluna, o que acontece ao salvar (o card entra na coluna normalmente; dali em diante só salva preenchendo o que falta; preencher só o obrigatório sempre salva), o que NÃO trava (mover o card, Explosão, PCP, CQ, Lançar, preço na lista), o interruptor do "Enviar à Explosão", a diferença para os requisitos do kanban e para os obrigatórios da Integração, e "o que fazer quando o Salvar recusar".
- [ ] **Step 3: Verificação final da frente** — `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` (vazio); `DATABASE_URL=… npx vitest run tests/integration/obrig-config.test.ts tests/integration/obrig-regua.test.ts tests/integration/obrig-trava-rpc.test.ts tests/integration/obrig-trava-pa-pi.test.ts tests/integration/obrig-passa.test.ts tests/integration/obrig-trava-direta.test.ts tests/integration/obrig-massa.test.ts tests/integration/obrig-envio.test.ts tests/integration/obrig-anti-drift.test.ts` → PASS; `npx vitest run tests/unit` → sem falha nova em relação à linha de base do início da frente.
- [ ] **Step 4: Commit** — `docs: campos obrigatorios - manual, regras e ordem do deploy`.

---

## Cobertura do desenho

| Desenho | Onde |
|---|---|
| D1, 6.2, 6.3, C3, C4, C5, anti-meta da RLS | Tasks 1 e 8 |
| D2, D4, 6.4, C6, C7, C11 | Task 2 (régua) + Task 3 (`nucleo_posicao_de_antes`) |
| D5, D7, 6.5, C12, C13, C14 | Tasks 3, 3B, 4, 5 (tabela 7.5) |
| D8 | Task 2 (veredito) + Tasks 3/3B/5 (antes × depois); gravação direta sem a regra 3 (Task 4) |
| C9 | Tasks 5 e 10 |
| D6, 6.6, C10 | Tasks 6 e 9 |
| C1, C2 | 7.4 + Tasks 1, 2, 7 (anti-drift) |
| "Tela avisa antes", mensagem com o nome do campo | Tasks 7, 9, 10 |
| 6.7 Manual e regras | Task 11 |
| D3 (separado de requisitos e Integração) | nenhuma tabela/coluna deles é tocada; Task 11 explica a diferença |
