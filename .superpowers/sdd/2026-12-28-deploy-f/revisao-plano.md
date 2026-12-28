# Revisão Opus do PLANO do Deploy F (CQ do PCP), 28/dez (-03)

- Plano revisado: `docs/superpowers/plans/2026-12-28-cq-pcp.md` em `07c5ccc7` (o HEAD andou para `ce20c253`, que só muda o ledger: o dono respondeu **A** na Expedição desfeita).
- Regras: `.claude/equipe/projeto.md` existe só na pasta-mãe (`PLM + Criação/.claude/equipe/`), não na worktree; `revisor-forte.md` não existe. Valeram `projeto.md` + regras gerais. Lente React: NÃO carregada. A Parte B (T9–T15) foi lida só para conferir cobertura e contratos; a lente vale para a revisão de cada tarefa de tela.
- Banco: base própria `revplanof` (`pg_dump`/`pg_restore` do `postgres` local por dentro do contêiner; `public` igual: 1109 funções, 604 gatilhos, 576 policies; 2 FKs a menos, já conhecidas). Apagada no fim. O `postgres` só foi lido: no fim, `salvar_config_loja = 7bfbf743`, `_auditoria_numjson_ok = 0562e18f`, `producao_cq_pcp` com 0 linhas, nenhuma função nova. Produção não foi tocada.
- task-observer não foi invocado: agente de revisão só leitura, com escopo fechado pelo coordenador.

## Veredito: APROVA COM RESSALVAS

Nenhum achado CRÍTICO. São 3 IMPORTANTES, todos correções pontuais nas Tarefas 1, 5 e 12, e 8 MENORES. O plano cobre I1–I5 e a spec, a ordem das tarefas de banco está certa e cada tarefa pode ser testada sozinha. A Tarefa 2 pode editar a 999500 (resposta abaixo).

---

## IMPORTANTES

### I-A. Tarefa 5: os 3 gatilhos não pegam a Expedição desfeita por um serviço pós-costura novo (furo da decisão A do dono)

- **Onde:** plano:298-299. Os gatilhos ficam só em `controle_qualidade` (UPDATE OF status, status_pos; DELETE) e em `cad` (DELETE).
- **Por que fura:** `_cq_liberado(cad)` depende também de `producao_terceirizados`: um serviço pós-costura ATIVO passa a exigir o Pós confirmado. `salvar_terceirizados` cria bloco novo (`INSERT … ativo = COALESCE(b->>'ativo', true)`), reativa bloco (`ativo`) e troca a categoria (`categoria_terceirizado_id`), e nada disso é bloqueado com a Expedição confirmada. Nenhuma das 3 coisas toca `controle_qualidade`.
- **Prova (revplanof, com os 3 gatilhos do plano já instalados como protótipo):** o modelo `537d98e9` (cad `44d8f729`) estava com a Expedição confirmada e `_cq_liberado = t`. Com o CQ do PCP `confirmado`, `salvar_terceirizados` foi chamado como usuário real, com os blocos de hoje + 1 bloco "Caseado" (`pos_costura`). Resultado: `_cq_liberado = f`, Expedição `confirmado/pendente`, **CQ do PCP segue `confirmado`**. Pela tabela direta, o `xmin` de `controle_qualidade` ficou o mesmo (8264720): nenhum gatilho disparou.
- **Efeito:** é o cenário I4 que o dono mandou corrigir com A. O item some da lista e volta depois "confirmado".
- **Correção (Tarefa 5):** a regra dos gatilhos é "cobrir TODA entrada do `_cq_liberado`", e não só os caminhos que desfazem a Expedição:
  - Mais 2 gatilhos em `producao_terceirizados`, `FOR EACH ROW`, no molde de `trg_aab_loja_fk_ins/_upd`. São 2 porque um gatilho `INSERT OR UPDATE` não pode ter `WHEN` que leia `OLD`:
    - `trg_rebaixa_cq_pcp_serv_ins` (`AFTER INSERT`, sem `WHEN`);
    - `trg_rebaixa_cq_pcp_serv_upd` (`AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id`, com `WHEN (OLD.ativo IS DISTINCT FROM NEW.ativo OR OLD.categoria_terceirizado_id IS DISTINCT FROM NEW.categoria_terceirizado_id OR OLD.cad_id IS DISTINCT FROM NEW.cad_id)`). O `salvar_terceirizados` põe essas colunas no SET de todo bloco a cada Salvar.
  - Teste `caminho_servico_pos_novo`: o roteiro acima → `pendente`.
  - `categorias_terceirizado.etapa` trocada no cadastro (ate_costura → pos_costura) afeta TODOS os cads daquele serviço. Ou entra um 5º gatilho, ou o Manual registra a exceção. Isso é pergunta a quem coordena.
  - O "Lançado" (`fn_rebaixa_lancado_cq`, que é o molde) tem o MESMO furo hoje. Isso é anterior ao F e é pergunta ao dono, não achado do F.

### I-B. Tarefa 1 (e 5): o portão da Expedição é conferido ANTES da trava. Duas pessoas ao mesmo tempo deixam o CQ do PCP "confirmado" com a Expedição desfeita

- **Onde:** `999900:765-789`. O `IF NOT EXISTS (… controle_qualidade …)` roda sem trava e ANTES de `pg_advisory_xact_lock('cq_pcp:'||modelo)` (linha 791). Os gatilhos da Tarefa 5 não pegam essa trava.
- **Prova (revplanof, 3 sessões):**
  - C segura a trava `cq_pcp:<modelo>` por 4 s;
  - A (usuário real) chama `salvar_cq_pcp(modelo, '[]', true)`: passa o portão e fica esperando a trava;
  - B desfaz a Expedição (`controle_qualidade.status = 'pendente'`) e faz COMMIT. O gatilho-protótipo não acha linha confirmada e não faz nada;
  - C solta, e A grava `confirmado`.
  - **Final:** `_cq_liberado = f` e CQ do PCP = `confirmado`.
- **Com a correção abaixo** (portão depois da trava + a mesma trava no gatilho), o mesmo roteiro termina em `pendente`.
- **Chance real:** a janela é de milissegundos sem a sessão C artificial, então é rara. O custo de corrigir é 1 bloco movido.
- **Ordem que importa:** o portão mora em `_salvar_cq_pcp_core`, então a correção TEM de entrar na Tarefa 1, Passo 4. Deixada para a Tarefa 5, ela reabre os md5 da 999900 que o plano separou de propósito.
- **Correção:**
  - **Tarefa 1, Passo 4:** mover o portão (já com `_cq_liberado`) para DEPOIS do `PERFORM pg_advisory_xact_lock(...)`. Em READ COMMITTED, o comando seguinte vê o que já foi gravado.
  - **Tarefa 5:** `fn_rebaixa_cq_pcp` faz `PERFORM pg_advisory_xact_lock(hashtextextended('cq_pcp:' || v_modelo::text, 0))` antes de conferir `_cq_liberado`.
  - **Sem impasse:** a RPC pega a trava e depois a linha, e nunca trava `controle_qualidade`. O gatilho pega `controle_qualidade` (quem desfaz), depois a trava, depois a linha.
  - **Teste novo na Tarefa 5:** `concorrencia_portao`, com 2 conexões fora do `withTx` e a trava segurada por uma 3ª, como acima.

### I-C. Tarefa 12: 3 leitores da Auditoria esquecidos. Confirmar e Reabrir saem como "Editou" no título do grupo, no Excel e no selo (R4.11)

- **Onde:** plano:517 promete que "o selo da linha mostra a frase, não o verbo 'Editou'", mas os arquivos da Tarefa 12 são só `audit-legivel.ts`, `mascara.ts`, a fixture e `erro-mensagem.ts`. Quem escreve o rótulo da ação é outro código:
  - `src/lib/auditoria/agrupar.ts:15`: `tituloDoGrupo = rotuloVerbo(g.verbo)` → "Editou";
  - `src/lib/auditoria/exportar.ts:152`: coluna Ação do Excel = `rotuloVerbo(l.verbo)` → "Editou";
  - `src/components/auditoria/AuditoriaDetalhe.tsx:38`: selo = `ACAO_META[linha.acao]`, e `_audit_acao` grava `acao='editar'` para todo verbo que não é criou nem excluiu → "Editou".
- **Efeito:** a frase "Confirmou CQ do PCP" só aparece na coluna de descrição. O dono pediu (Q7) que apareçam "Confirmou/Reabriu … CQ do PCP".
- **Correção:** escolha de quem coordena.
  - **(a)** manter `editou` e pôr os 3 arquivos na Tarefa 12, com teste de cada leitor; ou
  - **(b)** usar os verbos que JÁ existem na lista fechada: `confirmou_cq` ("Confirmou o CQ", tom verde, já na prioridade de `_auditoria_verbo_grupo`) para Confirmar e `desmarcou_cq` para Reabrir. Não há verbo novo nem md5 novo.
    - Limites: o Reabrir sairia "Desmarcou o CQ", e NÃO "Reabriu", então não atende o Q7 por inteiro. O selo do detalhe continua "Editou", igual às linhas da Expedição de hoje. O filtro "Confirmou o CQ" passa a misturar Expedição e CQ do PCP (a entidade os separa).
    - Não conferi as fixtures de verbo (`audit-verbo-casos.ts`) para esta opção.
- Nos dois casos, o teste da Tarefa 12 tem de ler a saída de `tituloDoGrupo`, da linha do Excel e do selo.

---

## Respostas às perguntas do coordenador

**1. O plano cobre I1–I5 e a spec?** Sim.

| Achado ou parte da spec | Onde o plano cobre |
|---|---|
| I1 | T1 (6 omissões + tipos errados + `manual:null`) |
| I2 | T2 |
| I3 | T3, com a ressalva I-C |
| I4 | T5, com as ressalvas I-A e I-B |
| I5 | o plano inteiro: tarefas pequenas, interfaces, testes nomeados |
| Menores da revisão do rascunho | `_cq_liberado` em T1; `_down_drop:49-50` em T1; salvar sem mudança e erros que faltavam em T3/T12; linha 113 da regra em T16 |
| Spec §2.3 a §2.6 | T9 a T15 |
| Spec §3.2 | T13, T15 e T16 |

Fica de fora só `tam` × grade do produto, que a revisão já tinha marcado como MENOR, e está bem assim.

**2. Ordem e testabilidade das tarefas de banco.**
- A ordem 1 → 2/3/4/7 → 5/6 → 8 está certa.
- Cada tarefa tem arquivo de teste próprio e comando literal.
- Única dependência a acrescentar: I-B entra na T1, não na T5.

**3. O ciclo de banco (CB) é seguro?** Sim no essencial: os inversos do rascunho funcionam (provado na revisão anterior), e a tabela está com 0 linhas. Falta fechar 3 pontos (M-1, M-2 e M-3).

Cuidado na T5: a 999920 põe gatilhos em `controle_qualidade` e `cad` (e, com I-A, em `producao_terceirizados`), tabelas que a prévia 5190 USA. O "deploy-e não usa esses objetos" do ledger não vale para a T5. Regra: verde primeiro dentro da transação do teste (`aplicaCqPcp`), e só então aplicar no `postgres`.

**4. Tarefa 2: editar a 999500, que já está no ar, é aceitável?**
- **Sim, editar é aceitável.**
  - **Por quê:** o problema é RE-RODAR o arquivo antigo no "soltar o degrau 2" (`campos-obrigatorios.md:30`). Depois do 71º, o freio só solta com o arquivo da deploy-f: a cópia antiga para no meio, e essa é a prova da I2.
  - **A outra saída:** uma cópia inteira da 999500 num arquivo novo, rodada no lugar dela na sequência do "soltar", também funcionaria e não mexeria em nenhum pin. Editar ganha porque:
    - a regra (`campos-obrigatorios.md:30`) já manda reaplicar "a 999500";
    - os textos de função que o arquivo cria continuam byte a byte iguais (`3ec8cdbd` e as 3 `_obrig_*`);
    - pelos scripts dos kits e pelo CLAUDE.md, nada no banco rastreia o hash do arquivo: o Passo 0 confere o md5 das funções e não há `schema_migrations` nos kits. Isso não foi conferido NA produção (proibido ler);
    - o precedente `d959ae09` fez o mesmo, mas antes de a 999500 ir ao ar; este é o primeiro caso depois do ar.
- **O 70º continua de pé, com 2 condições:**
  - **(i) Pin do arquivo:**
    - o `volta.sh` do 70º chama `pins_ok`, que confere o sha256 dos 92 arquivos fixados, entre eles a 999500 (`480e0684…`, `savepoints/deploy-e/kit/pins.txt:18`);
    - rodado de dentro da worktree deploy-f, depois da T2, ele PARA com "999500 difere do pins.txt". Ele falha fechado, mas falha;
    - a volta do 70º roda SÓ da worktree `deploy-e` (`228027d1`) ou de um checkout desse commit;
    - nunca rodar `./repin.sh` na cópia do kit do 70º que está dentro da deploy-f;
    - a FAXINA não pode apagar a worktree `deploy-e` enquanto o 71º não estiver conferido no ar.
  - **(ii) LIFO:** com o 71º no ar, o Passo 0 do 70º acha `salvar_config_loja = 7bfbf743` (fora do `estados.tsv`) e dá INESPERADO. Isso está certo: a volta do 71º vem primeiro. Os objetos novos do 71º não estão no `estados.tsv` do 70º e não atrapalham depois do `_down`.
  - O `999500_down` não muda.
- **No kit do 71º (T8):** ver M-4.

**5. Tarefa 5 fura o `excluir_cad`, o wipe, o `fn_rebaixa_lancado_cq` ou a cascata?** Não fura. Os 3 gatilhos, como protótipo em revplanof, deram:

| Caminho | Resultado |
|---|---|
| `excluir_cad` num PA (`6fad070f`, revenda, `enviado_corte = false`, Expedição confirmada: o caminho é real) | CQ do PCP vai a `pendente`, rev 2 |
| `voltar_cq_para_servico` | `pendente`, rev 2 |
| Wipe | usa `SET LOCAL session_replication_role = replica`, e gatilho comum não dispara |
| `fn_rebaixa_lancado_cq` | gatilho separado que não lê `producao_cq_pcp`; os dois coexistem |
| Cascata `modelos → cad` | NÃO existe: `cad_modelo_id_fkey` é NO ACTION. `DELETE FROM modelos` com CAD → erro de FK (provado). O `DELETE` do modelo depois do `excluir_cad` NÃO foi rodado: o card de teste parou antes em `lacrado_card_excluir` (ver M-5) |
| Gatilho em `controle_qualidade` durante a cascata do `cad` | não acha mais o `cad` e sai sem fazer nada; o gatilho de `cad` (com `OLD.modelo_id`) cobre esse caso |
| `fn_seg_loja_fk` no UPDATE de rebaixa | só dispara quando `tenant_id`/`modelo_id` mudam, então não atrapalha |
| `_audit_acao` com `_critica=false` | engole a falha (vai para `audit_falhas`), e `_audit_critica('producao_cq_pcp', *)` = false |

Os furos que existem são I-A e I-B.

**6. As decisões do planejador contrariam "toda ação com autor e hora"?** Nenhuma contraria.

| Decisão | Avaliação |
|---|---|
| Sem verbo novo | autor e hora ficam gravados em toda ação; o problema é só de leitura (I-C) |
| `registro_id` = modelo | certo: `_audit_acao` busca `modelos WHERE id = _registro_id` e preenche `modelo_id` e `rotulo` (REF). Nenhum leitor agrupa por `(tabela, registro_id)`: `leitor.ts:187` só repassa. A linha de exclusão do `fn_audit` sai com `registro_id` = id da linha, mas com o mesmo `modelo_id` (MENOR, aceitável) |
| Salvar idêntico não grava | é a convenção do sistema: `fn_audit` "se nada relevante mudou, não loga". A regra do dono pede registro explícito para ação que muda estado sem mudar linha; o Confirmar sempre muda `status` e sempre grava |
| Canal pelo id do modelo | certo, mas falta dizer qual tabela o canal escuta (M-6) |

**7. O que fica pendente do dono está bem isolado?**
- **T5:** o dono JÁ respondeu A (ledger `ce20c253`). Tirar o "AGUARDA" do plano e aplicar I-A e I-B.
- **T6** (`m-deploy-f-p4-confirmar-sem-medida`) está bem isolada:
  - é um parâmetro único;
  - "permitido" não toca o banco;
  - "recusado" toca só `_salvar_cq_pcp_core`, como a última edição antes da T8;
  - as telas leem a constante da T9.
- T8 e T16 esperam só a T6.

---

## MENORES (não abrem rodada nova; corrigir no texto do plano)

- **M-1, CB, passo 1:**
  - **O furo:** "inversos do HEAD (ainda não editados)" deixa de casar com o que está aplicado na 2ª edição dentro da MESMA tarefa (o laço editar → testar → editar). A guarda do `_down` do HEAD recusa e o executor fica preso no banco da 5190.
  - **Texto novo:** "1. ANTES de cada edição, desfaça com os inversos da SUA cópia de trabalho, que são os que casam com o que está aplicado (na 1ª vez da tarefa, são os do HEAD). Se o `_down` recusar (md5 vivo não casa), PARE e avise quem coordena: nunca afrouxe guarda nem force `_down_drop`."
- **M-2, CB, `_down_drop` em todo ciclo:**
  - **O problema:** dropar e recriar 4 colunas de `tenant_config` exige ACCESS EXCLUSIVE no banco que a 5190 usa, e o `app.confirmo_apagar_cq_pcp='sim'` apagaria medidas que alguém tenha gravado na prévia.
  - **Correção:** o CB passa a usar só o `_down` DEPOIS que o teste `ida_por_cima_do_neutro` da T1 estiver verde. Esse teste ainda não existe, e a ida por cima do NEUTRO nunca foi testada. Até lá, o CB mantém o `_down_drop`. Depois disso, o `_down_drop` fica só nos testes.
- **M-3, `md5-cq-pcp.sh` (T1):** o arquivo da 999900 tem `BEGIN;`/`COMMIT;`, e rodá-lo "numa transação desfeita" por `psql` deixaria o COMMIT gravar no `postgres` uma cópia com as guardas desligadas. Correção: o script tira o `BEGIN`/`COMMIT` pelo `semTransacao` de `tests/integration/mig-txn.ts` (ou pela mesma regra) e recusa arquivo sem exatamente 1 de cada.
- **M-4, T2 e T8, arquivos e kit:**
  - **Arquivos da T2:** "`:54-70` (só a guarda)" está incompleto. O md5 sucessor aparece em 3 lugares: a guarda (54-67), o "não redefinir" (`:161`, `IS DISTINCT FROM 'e7133f6e…'`) e a pós-condição (`:674-681`).
  - **Prova (revplanof):** `994000_down → 994000 → 998600 →` 999500 com SÓ a guarda trocada passou, deixou `salvar_config_loja = 3ec8cdbd` e perdeu as chaves `cq_pcp_*` e `nasce_dev_*`, e a pós-condição aceitou. O teste `sucessor_999900` da T2 pega isso, por isso é MENOR.
  - **Correção dos arquivos:** listar os 3 trechos. Com `sucessores text[]`, comparar com `v <> ALL (coalesce(r.sucessores, '{}'))`. `NOT (v = ANY(NULL))` dá NULL e ABRIRIA a guarda das outras 3 funções. O teste `freio` atual, "a ida da 999500 recusa o NEUTRO", tem de seguir verde.
  - **Kit do 71º (T8):** o kit herdado PARA com a 999500 modificada (`confere_supabase_so_esta_frente` só aceita arquivo novo (A); `migrations_alem_da_base` a poria na ida). A T8 tem de dizer: "999500 = Modified, fixada no `pins.txt` do 71º, NÃO roda na ida (fica para soltar o freio); `migrations_alem_da_base` com `--diff-filter=A`".
- **M-5, T5:** o teste `excluir_modelo_com_cq_confirmado` parte de uma cascata que não existe (prova acima).
  - **Reescrever:** "`excluir_cad` (PA confirmado) → uma linha 'Reabriu (Expedicao desfeita)' com o autor; depois `DELETE` do modelo sem CAD → o CQ do PCP sai pela FK em cascata, sem erro".
  - **Palco:** o card do teste tem de estar livre de `fn_lacrado_card_excluir` E de `fn_seg_card_com_oc` (este recusa card com item de OC quando há usuário logado, o que vale para todo PA recebido). Num PA real, o card nem sai pelo site, então rode o `DELETE` sem JWT, como dono da tabela, ou use um PP.
- **M-6, T15:** `ColabTabela` (`useColabRegistro.ts:26`) não tem `"producao_cq_pcp"`. A T15 tem de dizer `tabela: "producao_cq_pcp"`, `filtroColuna: "modelo_id"`, `registroId: modeloId`. Ouvindo `modelos`, o aviso de "outra pessoa salvou" nunca viria. O canal escuta `event: "*"`, então o 1º gravar (INSERT) e a rebaixa (UPDATE) chegam. A policy `segb_canal_loja_sel` (`qual` lido no banco) exige só `t:`, a loja do usuário e um 3º pedaço não vazio, então o canal novo não precisa de nada no banco.
- **M-7, T13:** a lista depende de `_cq_liberado`, que lê `producao_terceirizados`. Acrescentar `producao_terceirizados` às tabelas que invalidam `"pcp-cq-list"`.
- **M-8, T1, helper:** `aplicaCqPcp` "sem efeito se viva" olha só a 999900. Com a 999900 viva e a 999920 ainda não aplicada, os testes da T5 rodariam sem os gatilhos. Conferir cada migration pela sua própria sentinela.

## O que verifiquei e rodei
- **Contratos das tarefas:**
  - colunas e FKs do `select` da T13 existem no banco (`subcategoria1_id`, `categoria_principal_id → categorias_produto.grupo_id → grupos_produto`, `semana`, `molde`, `cad_grades.variante_numero/grades_reais/grade_total_real`);
  - os símbolos que a T2 e a T7 citam existem (`SUCESSORAS_POS_OBRIG`, `LOSSG_SUCESSORAS`, `SIG_SALVAR_CONFIG_LOJA`, `voltaObrigAuditoriaSePreciso`);
  - `comoUsuario` existe, mas em outros arquivos de teste, e não em `seg-b-helpers.ts`, como o plano diz.
- Li o plano inteiro, a spec, a revisão do rascunho, o ledger (até `ce20c253`) e `cq-e-direcionamento.md`.
- **Banco:**
  - `_cq_liberado`, `fn_rebaixa_lancado_cq` e os gatilhos de `cad`, `controle_qualidade` e `producao_terceirizados`;
  - quem escreve em `controle_qualidade`: `salvar_terceirizados`, `_reverter_corte_tecido_core`, `_voltar_cq_para_servico_core`, `excluir_cad`, `_wipe_tenant_core`;
  - FKs `modelos`/`cad`/`controle_qualidade`/`producao_cq_pcp`; os gatilhos BEFORE DELETE de `modelos`;
  - `_audit_acao`, `_audit_critica`, `fn_audit` (silêncio, "não loga sem mudança", `modelo_id`), `_auditoria_verbo_grupo`.
- **Código:**
  - a 999900 (o `_core`) e a 999500 (guarda, "não redefinir", pós-condição);
  - o kit do 70º (`pins_ok`, `confere_supabase_so_esta_frente`, Passo 0 e `estados.tsv`);
  - `useColabRegistro.ts`, `verbos.ts`, `agrupar.ts`, `exportar.ts`, `AuditoriaDetalhe.tsx`, `mig-txn.ts`.
- **Em revplanof:**
  - protótipo dos 3 gatilhos da T5;
  - caminho do serviço pós-costura (direto e por `salvar_terceirizados` como usuário);
  - corrida com 3 sessões, antes e depois da correção I-B;
  - `excluir_cad` (PA), `voltar_cq_para_servico` e `DELETE` de modelo com CAD;
  - sequência do freio com a 999500 só com a guarda trocada.

## Perguntas
1. (Coordenador) I-C: (a) `editou` + 3 leitores, ou (b) `confirmou_cq`/`desmarcou_cq`?
2. (Coordenador) I-A: `categorias_terceirizado.etapa` trocada no cadastro: gatilho ou exceção no Manual?
3. (Dono, fora do F) O "Lançado" também não rebaixa quando um serviço pós-costura é acrescentado depois da Expedição confirmada. Corrigir junto?
