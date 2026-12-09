# PLANO — limpeza global dos "fantasmas" do CAD (09/dez/2026)

**Estado: só diagnóstico.** Nada foi apagado e nenhum `limpar-*.sql` foi escrito (só depois que o dono aprovar a lista item a item).
Arquivo de trabalho: `diagnostico-global.sql` (somente leitura: `BEGIN READ ONLY` + `ROLLBACK`; no fim ele mesmo prova que não gravou nada).

> **ATENÇÃO — os números deste documento NÃO valem para produção.** Vêm da cópia local de testes (medido por mim: produto mais recente
> 02/dez, CAD mais recente 04/dez; o dono lembra que ela é de 12/nov — de qualquer forma é uma foto antiga). Nela a 1ª limpeza **não** rodou
> (ainda existem os 19 fantasmas que ela apagaria) e várias lojas/dados de produção não existem. Quem dá o número real é rodar
> `psql "$(cat /tmp/dburl.txt)" -f diagnostico-global.sql 2>&1 | tee ~/saida-diag-cad.txt` em produção e colar o resultado **inteiro, com os `ERROR` se houver** (um bloco que falha não derruba os outros, mas não roda). O `~/saida-diag-cad.txt` fica na sua pasta **home, fora do repositório** (tem dados da loja: nunca commitar).

## 1. O que cada bloco prova (e o que achei na cópia)

| Bloco | O que prova | Na cópia local |
|---|---|---|
| 0 | Quais lojas têm CAD, quantos cortados (NULL conta como cortado), quais têm o kanban automático ligado; quais peças opcionais existem na base (log de movimentação, `mo_linha_id`, backup da 1ª limpeza). O script se adapta ao que existir. | 6 lojas; CAD só em Ave Rara (456; 18 cortados), Loja Teste (8; 5), French (1). Kanban automático ligado: Loja Teste. |
| A | O que a 1ª limpeza **preserva** (mesmos predicados do `limpar.sql`: A = `_cand` − `alvo`), com todos os motivos e a gravidade. A.0 deve dar **0** em produção; se der mais, apareceu fantasma novo (o conserto de código ainda não está no ar). | 15 linhas preservadas (Ave Rara 11, Loja Teste 4): 3 gravidade ALTA (CAD já cortado) e 12 MÉDIA (só consumo/perda digitados). A.0 = 19 (só porque a cópia nunca recebeu a limpeza 1). |
| B1 | Cores (`cad_tecido_variantes`) que saíram do BOM, nos tecidos que ainda estão na composição. | 36 cores, **todas do Tecido 1** (15 produtos, Ave Rara) → 0 seguras. Em 7 produtos (26 cores) o BOM está **sem nenhuma cor** no tecido 1: o CAD é a única cópia (34 das 36 têm grade no CAD). |
| B2 / B3 | Aviamentos / insumos do CAD que saíram do BOM. | 0 órfãos (cópia). Contrário (BOM tem, CAD não): 1 aviamento e 187 insumos — não é lixo, é CAD ainda não regravado. |
| B4 | Grades de cor que não está mais no Tecido 1 do CAD. | 0 órfãs. 163 linhas de grade em 119 CADs **sem Tecido 1** (todos de revenda): fora do alcance, nunca entram. |
| B5 | Serviços (`producao_terceirizados`) sem `mo_linha_id`. Só lista. | 7 (Ave Rara 1; Loja Teste 6; 1 com parcela paga). |
| C | Inventário das `_bkp_*`: linhas, tamanho, data, funções que citam, gatilhos/FKs/views, frente, migration, arquivos de volta. | 25 tabelas, 2,1 MB. 5 são citadas por função (`custo_previsto`, `p137`, `p214`, `urg_r1_tamanho_legado`, `urg_r1b_enviar`); 7 não têm migration (2 de SKU da Ave Rara, `msm_dup`, 4 de vagas-fantasma). |
| D | Candidatos fora do CAD (só contagem + 3 exemplos; **não investigados**). | D4 SKUs fora da grade: 220 (Ave Rara). D5 plano de tecido incoerente: 70. D7 vínculos de OC: 33. D9 (risco inverso) CAD com grade e produto sem grade: 30. D1, D2, D3, D6, D8, D10: 0. |
| E | Prova de somente-leitura (`pg_stat_xact_user_tables` sem nenhuma escrita). | 0 tabelas com escrita. |

**Por que B2/B3/B4 dão 0 na cópia (e o que isso significa):** o Salvar do Sheet apaga e recria `cad_aviamentos`/`cad_etiquetas` inteiros a
partir do BOM (`_salvar_cad_completo_core` + `montarCadPayload`), então esses irmãos só ficam órfãos se o BOM mudou **depois** do último Salvar
do CAD. O tecido era diferente: a carga do Sheet (`hidratarCad`) devolvia ao rascunho as linhas do CAD que já não estavam no BOM, e o Salvar
as regravava (conserto em `fix/cad-tecido-orfao`). Em produção B2/B3 podem ter mais linhas; o script está escrito para isso. As regras de
classificação de B1–B4 foram testadas com linhas sintéticas dentro de transação desfeita (ver item 7).

**Pré-requisito de qualquer limpeza de tecido:** o conserto `fix/cad-tecido-orfao` precisa estar publicado; senão os fantasmas voltam.

## 2. Critério exato de "seguro", backup e desfazer — na ordem sugerida (do mais seguro ao mais delicado)

Regra comum a todos: **CAD cortado = `enviado_corte` verdadeiro OU NULL → nunca limpa.** Só produto `interno`. Só depois de rodar o diagnóstico em
produção e o dono aprovar a lista. Cada classe = 1 script próprio, 1 backup próprio, 1 desfazer próprio.

1. **`cad_aviamentos` órfão "item saiu do BOM"** (B2). Seguro quando **todas**: o aviamento não existe em `modelo_aviamentos` do produto; CAD não cortado;
   BOM do produto tem ao menos 1 aviamento; `quantidade_separar = quantidade_enviar` (padrão — a Explosão só mexe em "separar"; na cópia 972 de 972 não cortadas são
   iguais); sem linha em `estoque_mov_log` (cad + item), se a tabela existir; aviamento não citado em `producao_terceirizados.aviamentos_enviados` do CAD.
   *Prova no código:* a baixa de estoque (`_estoque_aviamento_core.baixa_cad`) e o custo real (`_custo_unitario_modelos_core.cad_conf`) só olham CAD `enviado_corte`;
   o log só registra CAD enviado; e o próximo Salvar do CAD pelo Sheet apaga e recria a lista a partir do BOM (a linha sumiria sozinha). "Cor diferente" **não** entra (apagar deixaria o item sem linha: o certo é regravar).
   Backup `_bkp_cad_aviamento_orfao_20261209`.
2. **`cad_etiquetas` órfão "item saiu do BOM"** (B3). Igual, com: `quantidade_enviar = quantidade_planejada` e `enviar_por_tamanho = '{}'`. Conservador de propósito:
   na cópia 264 de 2.006 linhas não cortadas têm enviar ≠ planejado e **todas** são a correção R1b (`_bkp_urg_r1b_enviar`) — ficam fora da lista segura. Revenda/importado:
   a linha nasce do recebimento da OC (`_receber_oc_p_acabado_core`), não do BOM → só revisão humana. Backup `_bkp_cad_etiqueta_orfao_20261209`.
3. **`cad_tecido_variantes` de Tecido 2/3, forro e entretela** (B1). Seguro quando **todas**: CAD não cortado; `quantidade_folhas = 0`, `metragem_planejada = 0`, `metragem_enviada = 0`;
   sem baixa em `estoque_tecido_baixas` (cad + cor); cor não citada em `producao_terceirizados.tecidos_enviados` nem como chave de `grade_detalhe`; nenhuma outra cor do CAD a
   "complementa" (`complementa_variante_ids`); o tecido do BOM tem ao menos 1 cor. **Tecido 1 nunca**: a `ordem` da cor liga grade/direcionamento/CQ e a poda do próximo Salvar
   (`_poda_variantes_cad`) apaga isso junto — e, em CAD cortado, apaga baixa de estoque. Backup `_bkp_cad_tecido_variante_orfa_20261209`.
4. **`cad_grades` vazia fora do Tecido 1** (B4) — opcional, ganho pequeno. Seguro quando **todas**: a cor (`variante_numero`) não está nas `ordem` do Tecido 1 do CAD (regra do próprio
   sistema); CAD não cortado e **com** Tecido 1; 0 peças planejadas e reais e células todas 0; real = planejada; sem CQ/Direcionamento nessa cor; CAD sem CQ confirmado.
   Linha com peças = revisão humana (pode ser a única cópia da grade — ver D9). Backup `_bkp_cad_grade_orfa_20261209`.
5. **Sobras do tecido-fantasma (bloco A)** — **nenhuma é automática.** Cada linha é decisão do dono (cortado / metragem / baixa / Tecido 1 / produto sem composição = ficam;
   "só consumo digitado em CAD não cortado" = decidir, ver decisão 2). Se aprovadas: mesmo molde do `limpar.sql` existente, backup `_bkp_cad_tecido_orfao2_20261209`.
6. **Classes D** — não provei critério de nenhuma. Antes de qualquer limpeza, um diagnóstico próprio por classe. D9 primeiro (indica dado perdido do lado do produto).
7. **`_bkp_*` (faxina parte 4)** — fora desta cadeia: `DROP` é **irreversível** e tira o "desfazer" de uma correção anterior. Por tabela: correção concluída + nenhuma função/gatilho/view
   cita + nenhum `_down`/`desfazer` precisa dela + `pg_dump -t` guardado fora do banco + OK do dono. Grupos sugeridos no bloco C: (a) sem migration/rollback (7 tabelas na cópia); (b) criadas por migration e citadas por arquivo de volta/`_down` (18 na cópia; produção pode ter mais); (c) `_bkp_cad_tecido_orfao_20261209` fica enquanto houver chance de rodar o `desfazer.sql`.

**NUNCA limpar automaticamente (só decisão do dono, por item):** Tecido 1 (cores e grades); CAD cortado ou com corte NULL; `producao_terceirizados` (B5: `mo_linha_id` nulo é normal em serviço
criado à mão ou antes da R4, e "linha de M.O. apagada" não deixa rastro — FK `ON DELETE SET NULL`); ledger `estoque_tecido_baixas` (D6); SKUs digitados à mão; qualquer coisa de revenda/importado; linhas "cor diferente";
produto cujo BOM está vazio (o CAD pode ser a única cópia — o mesmo cuidado da "produto sem composição" do `limpar.sql`); as sobras do bloco A.

## 3. Como seriam os `limpar-*.sql` (mesmo padrão do `limpar.sql` existente)

1. **Prévia** (`psql … -f limpar-X.sql`, sem parâmetro): `BEGIN; SET LOCAL lock_timeout='3s'; statement_timeout='60s';` monta `_cand` (todas as órfãs com os sinais) e `alvo` (só as que cumprem **todos**
   os critérios acima — os mesmos predicados do diagnóstico), mostra a lista item a item, a contagem por loja, **as lojas com `kanban_automatico` ligado** e o **código** (md5 dos ids da lista = o `codigo_da_lista`
   do diagnóstico); `ROLLBACK`.
2. **Executar** (`-v hash=<código> -v loja=<uuid>`, uma loja e uma classe por vez, horário calmo): recalcula; se o código não bate, ABORTA. Senão: cria `_bkp_X_20261209` (RLS ligada + `REVOKE ALL`), trava como as RPCs do CAD
   (`pg_advisory_xact_lock(hashtext(cad_id::text))` em ordem de `cad_id` → `SELECT … FROM cad … ORDER BY id FOR UPDATE`), **reconfere todos os critérios sob a trava** (bloco `DO` com a contagem), grava o backup (`to_jsonb` da linha),
   apaga, confere que sobrou 0, `COMMIT`. Depois rodar o diagnóstico de novo: o SEGURO da classe tem de cair exatamente pelo número apagado e as outras classes não mudam.
3. **Desfazer** (`desfazer-X.sql`): devolve do backup só se o CAD ainda existe, a linha não voltou e não há outra igual (`jsonb_populate_record`, como o `desfazer.sql`); o backup **não** é apagado.

**Efeitos colaterais de apagar linha de `cad_*` (provados nos gatilhos):** `trg_kanban_fila_*` enfileira o recálculo do kanban do produto no COMMIT (com a chave **ligada** o card pode andar e revelar REF — a condição
`separar_enviar_preenchido` lê `cad_aviamentos.quantidade_separar > 0` e `cad_etiquetas.quantidade_enviar > 0`; o diagnóstico marca a linha que sustenta sozinha a condição); `trg_colab_bump_*` sobe `cad.rev`
(quem estiver com Explosão/PCP aberta leva "alguém salvou antes" no próximo Salvar); `trg_estoque_mov_log_del` não registra (só CAD cortado); `cad_grades` não tem gatilho de DELETE.

## 4. O que NÃO consegui provar (por isso ficam como "SÓ REVISÃO HUMANA" ou "NÃO SEGURO")

- **Quem digitou o quê:** `cad_*` não guarda autor/data de edição; só o log de movimentação existe (e só para CAD cortado, daqui em diante). "Não mexido" é inferido por valor = padrão — pode haver falso "mexido" (conservador, ex.: R1b), nunca falso "padrão" que eu saiba.
- **Papel impresso:** ficha de corte/OS já impressas a partir da linha do CAD — o banco não sabe.
- **Grade só no CAD (B4/D9):** não dá para provar que a grade do CAD é lixo; por isso só linhas totalmente vazias são candidatas.
- **B5:** não há como provar que `mo_linha_id` nulo veio de linha de M.O. apagada.
- **Revenda/importado:** o recebimento da OC grava o CAD-espelho; sem paridade provada → revisão humana.
- **Chaves de `tecidos_enviados`/`grade_detalhe`:** conferi nas linhas da cópia (array de uuid de variante / objeto por variante); em produção a forma pode ter variações antigas.
- **Serviço com formato inesperado (B1/B2):** se algum serviço do CAD tem `tecidos_enviados` que não é array de texto, `grade_detalhe` que não é objeto ou `aviamentos_enviados` que não é array de texto/objeto com `aviamento_id` (forma antiga ou valor estranho; SQL NULL é ignorado), não dá para saber se ele cita o item: a linha vira **SÓ REVISÃO HUMANA** (com motivo escrito), nunca segura. Na cópia local os 9 serviços estão todos no formato esperado (0 linhas mudam de classe).
- **Bloco C:** a data das `_bkp_` pode ser a da linha original, não a do backup (o catálogo não guarda a data de criação); "função cita" conta o nome no texto (inclui comentário) e não vê SQL montado por concatenação.
- **Todo o bloco D:** candidatos sem critério de segurança provado.

## 5. Como validei o diagnóstico (cópia local, nada em produção)

> Além das rodadas somente-leitura, usei **a cópia local** (e só ela) com escrita **dentro de transações desfeitas**: linhas sintéticas (com `session_replication_role=replica`) e, na simulação "como produção", `DROP COLUMN mo_linha_id`, `DROP TABLE estoque_mov_log` e renomeações (travas breves na cópia). Os contadores `n_tup_ins` da cópia subiram por causa **dessas fixtures**, não do diagnóstico; as contagens das tabelas voltaram às originais.

- Rodado 2× (uma com `PGOPTIONS='-c default_transaction_read_only=on'`): saídas **idênticas** (md5 `0e363f2f36ce57f8595485281998b99f` — é da saída da cópia local; em produção será outro, não tente igualar); `pg_stat_user_tables` (ins/upd/del/hot_upd) sem diferença; bloco E = 0 escritas.
  Controle positivo: o mesmo método vê as escritas quando se roda o teste com linhas sintéticas (contadores sobem).
- Bloco A = exatamente a lista REVISAR do `limpar.sql` (15 linhas, mesmas REF/tipo/nº).
- Classificação de B1–B4 testada com linhas **sintéticas** (CAD cortado, "a separar" mexido, log de movimentação, serviço citando o item, cor complementada, baixa, Tecido 1, revenda, BOM vazio, grade com CQ/real diferente…) em transação **desfeita** na cópia local (a cópia voltou às contagens originais).
- Simulada uma base "como produção" sem `estoque_mov_log`, sem `mo_linha_id`, sem `_sku_variante_key` (transação desfeita): o script se adapta. Erro em um bloco não derruba os outros (`ON_ERROR_ROLLBACK`).

## 6. DECISÕES QUE PRECISO DO DONO

1. **Posso considerar o `diagnostico-global.sql` pronto para você rodar em produção?** (É só leitura.) Cole o resultado inteiro aqui; sem ele os números acima não valem.
2. **Sobras do tecido-fantasma (bloco A):** as de CAD já cortado, com metragem/baixa, Tecido 1 ou produto sem composição ficam sempre. E as 12 "só com consumo/perda digitados em CAD ainda não cortado" (na cópia)? Escolha: (a) manter todas; (b) apagar depois que você ver a lista e aprovar produto por produto (perde o consumo digitado no CAD — ele não volta pro BOM).
3. **Cores do Tecido 1 que saíram do BOM (B1):** em vários produtos o BOM ficou sem cor nenhuma e o CAD guarda as cores e a grade. Quer que eu prepare, em vez de apagar, uma **restauração** (copiar as cores/grade do CAD de volta para o produto), produto a produto, com a sua aprovação?
4. **Posso preparar os `limpar-*.sql` das 4 classes seguras** (aviamentos, insumos, cores de tecido 2/3/forro, grades vazias) **depois** de ver os números de produção? Ou só de algumas? (A de grades vazias rende pouco.)
5. **Kanban automático:** nas lojas com a chave ligada, aceita limpar **uma loja por vez, em horário calmo**, sabendo que alguns cards podem andar de coluna?
6. **Corte "desconhecido" (NULL):** confirma que continuo tratando como "cortado" (protegido), como o `limpar.sql` já faz?
7. **Faxina das `_bkp_`:** (a) quer que eu valide e proponha o `DROP` por tabela só depois de um `pg_dump` de cada uma fora do banco? (b) as 7 sem migration podem ir primeiro; as 18 criadas por migration (têm `_down`/`desfazer` que usa o backup) só depois de quantos dias sem uso? (c) a `_bkp_cad_tecido_orfao_20261209` fica até quando?
8. **Fora do CAD (bloco D):** quer que eu investigue antes de tudo o **D9** (30 linhas na cópia: o CAD tem a grade e o produto não — risco de perder grade/SKU), depois D4 (SKUs) e D7 (vínculos de OC)? Alguma dessas classes você não quer mexer de jeito nenhum?
9. **Serviços sem linha de M.O. (B5):** concorda em só **mostrar** (nunca limpar)?
10. **Ordem:** só começamos a limpar **depois** de o conserto `fix/cad-tecido-orfao` estar no ar. Confirma?
