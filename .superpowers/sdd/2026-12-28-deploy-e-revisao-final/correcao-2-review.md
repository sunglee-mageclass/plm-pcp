# Revisão da correção 2 do Deploy E: card comprado sem cadastro com Preço obrigatório

Revisor: revisor-forte (Opus). Commits revisados: `4b2e1b3b`, `53c64853` e `b6489b01` (pacote `review-correcao-2.diff`). Só leitura. Banco: só a cópia local, em transação revertida.

## Veredito: **RESSALVAS**

## Resumo
A correção ataca a causa: o cadastro passa a ser criado antes do núcleo, com a Categoria do rascunho. O resultado:
- no PI, um Salvar só grava a Categoria, o cadastro e o preço;
- no PA, o Sheet fica aberto e a pessoa digita o preço num segundo Salvar;
- sem Categoria, o aviso diz o que fazer.

As restrições de "erro para o Salvar", "nada de `data ?? []`", "nada em `supabase/`" e "card com cadastro igual a antes" estão cumpridas, salvo os 2 detalhes MENORES abaixo.

Uma restrição **não** está cumprida: o P0409 pode ser furado. O furo é a preocupação 3 do executor. Eu o **provei no banco**: a gravação de outra pessoa passa sem P0409 e é sobrescrita em silêncio, e o card fica com uma REF diferente da do produto. A janela é estreita, mas o conserto cabe na tela e é barato.

## Achados

### IMPORTANTE

**I-1. O P0409 é furado quando outra pessoa grava a REF do card entre a leitura da REF e a criação do cadastro**

Onde:
- `src/components/planejamento/planejamento-detail/cadastro-antes-do-preco.ts:117-118`: `lerRefDoCard` e depois `criarProdutoNoCard`, em duas chamadas;
- `cadastro-antes-do-preco.ts:68-71`: `revDepoisDeCriarCadastro` aceita `congelado + 1` quando o card não tinha REF;
- `usePlanejamentoSave.ts:812`: o aceite;
- `usePlanejamentoSave.ts:855`: o núcleo segue com `revBase: revBaseSalvar`.

O defeito: o "+1 esperado" do card sem REF pode vir da gravação de OUTRA pessoa, e não da cópia da REF pelo vínculo. Quando o card já tem REF na hora da criação, `fn_espelho_ref_ao_vincular` não copia nada (`coalesce(btrim(m.ref),'') = ''`) e a criação soma +0. A tela não distingue os dois casos.

Cenário:
1. Card PI ou PA sem REF e sem cadastro, rev=1. A tela congela rev=1. A pré-checagem `lerGradeServidorComprado` passa e `lerRefDoCard` devolve vazio.
2. B salva o card com uma REF e outro campo: rev=2.
3. `criar_produto_no_card` roda. O card já tem REF, então nada é copiado e o rev continua 2.
4. A tela relê rev=2, igual a `1 + 1` (o esperado). Aceita e salva por cima de B.

Prova, na cópia local, em transação revertida. Foi uma execução avulsa: os arquivos ficaram na pasta temporária da sessão e não foram commitados.
- Arquivos: `/private/tmp/claude-501/s/466887887068/scratchpad/rev-hole/furo.test.ts` (o teste) e `/private/tmp/claude-501/s/466887887068/scratchpad/rev-hole/vitest.scratch.config.ts` (a configuração). Os ajudantes são os do `tests/integration/obrig-helpers.ts`; o palco é o mesmo do teste da correção.
- Passos: a outra pessoa faz `UPDATE modelos SET ref='REF-DA-OUTRA', observacoes_gerais='da outra pessoa'` entre a leitura da REF e `criar_produto_no_card`. Depois vem `salvar_card_comprado_com_preco` com o rev aceito e o cabeçalho do rascunho velho.

```
revenda   revCongelado 1 relido 2 esperado(+1) 2 card.ref REF-DA-OUTRA produto.ref ITI10001727
revenda   salvar: passou observacoes_gerais final: rascunho velho
importado revCongelado 1 relido 2 esperado(+1) 2 card.ref REF-DA-OUTRA produto.ref ITI10001727
importado salvar: passou observacoes_gerais final: rascunho velho
```

Dois danos:
- **(a) A gravação de B é perdida sem aviso.** No PI com o preço digitado, a prévia dá o Preço como cumprido. `faltamNoRascunho` volta vazio, então o núcleo recebe o `payload` INTEIRO (`:845` não troca para `headerSoMudancas`) e reescreve cada campo de B com o valor velho do rascunho.
- **(b) O card e o produto ficam com REFs diferentes** (`REF-DA-OUTRA` × `ITI10001727`), contra a invariante 13 (espelho 1:1). `delete payload.ref` (`:800`) mantém a REF de B no card.

No PA, o 1º Salvar é recusado pela prévia (ainda falta o Preço): o núcleo não roda e não há perda. O dano (b) acontece do mesmo jeito.

Por que as proteções de hoje não pegam:
- a pré-checagem do rev (`persistir-bom.ts:318`) roda ANTES da leitura da REF;
- `_criar_produto_no_card_core` não confere o rev;
- a conta exata (`b6489b01`) só fecha as gravações que não mexem na REF. Os 4 casos de "outra pessoa no meio" do teste de integração gravam `observacoes_gerais`, nunca a REF.

A mesma conta fica cega também quando o vínculo NÃO copia a REF: `ref_sku` travado pela Integração (`_integracao_campo_travado`: o card está em `integracao_produtos` como integrável ou integrado) ou `enviado_cad = true`. Aí a criação soma +0 contra os +1 esperados, e uma gravação alheia QUALQUER durante o passo completa a conta. Não montei esse estado; ele parece raro num card comprado sem REF e sem cadastro.

Correção curta, só na tela, sem mexer no banco. Depois da criação, quando o card não tinha REF:
1. ler `rev` e `ref` do card numa consulta só, e também a `ref` do produto criado (`produtos_*` com o `modelo_id`, ou pelo id que a RPC devolve);
2. aceitar só se a REF do card for igual à REF do produto e o rev for `congelado + 1`. Qualquer outro resultado vira o P0409 sintético.

No experimento acima, isso dá P0409. Também fecha o caso do `ref_sku` travado: o card fica sem REF, a comparação falha e o resultado é o P0409, que é o lado seguro. Quando o card já tinha REF, basta continuar exigindo `congelado + 0`. Acrescentar ao teste de integração o caso "outra pessoa grava a REF no meio" (PA e PI).

Gravidade: a janela é de uma ida e volta ao servidor. Fica em IMPORTANTE, e não em CRÍTICO, porque o caso é raro. Não desce a MENOR porque fura uma restrição explícita da tarefa, com perda de dado e REF divergente provadas.

### MENORES (não abrem nova rodada)

**M-1. Card COM cadastro: falha numa leitura agora para o Salvar com um texto enganoso** (`usePlanejamentoSave.ts:788` e `:1642`)
- Com Preço exigido e ainda não cumprido, todo Salvar faz uma leitura a mais (`compradoTemCadastro`). Isso também vale para o card que já tem cadastro e em que a pessoa está digitando o preço.
- Se essa leitura falhar, o Salvar para com "Não foi possível criar o cadastro do produto — nada foi salvo", num card que já tem cadastro. O mesmo vale no caminho "pedir_categoria".
- Parar está certo: é a regra de não decidir "vazio" sem ter lido. O texto é que deveria ser genérico, por exemplo "Não foi possível conferir o cadastro do produto…".
- Conferi que não há caminho de RLS em que o produto exista e a leitura volte vazia: o SELECT de `produtos_*` só filtra por loja e por módulo, e a decisão já exige o módulo ligado (`decidirCadastroAntesDoSalvar:54`).

**M-2. A decisão não olha a permissão de Preço** (`cadastro-antes-do-preco.ts:52`, `textoCadastroCriadoAgora`)
- Quem edita o Planejamento sem `criacao_planejamento:preco_venda` dispara a criação. O cadastro nasce, igual ao da auto-criação e ao do botão, e isso é aceitável.
- O problema é a dica: ela diz "Agora digite o Preço e salve de novo", o que essa pessoa não pode fazer.
- Sugestão: passar `podeEditarPreco` à decisão e, sem ele, usar um texto como "peça a quem pode editar o Preço".

## As 3 preocupações do executor
1. **PA com dois Salvar.** É um desvio do brief ("no mesmo Salvar, PA e PI"), não um defeito.
   - Sem cadastro, a tela do PA não tem campos de preço: `RevendaSetores.tsx` mostra "Criar produto acabado", e `revendaSaveRef` é nulo.
   - Hoje o fluxo é: o 1º Salvar cria o cadastro, recusa com a dica e mantém o Sheet e o rascunho; o 2º Salvar grava a Categoria e o preço. Isso tira a pessoa do laço sem perder nada.
   - O `onError` invalida `["modelo", id]` (`:1412`), então o 2º Salvar sai com o rev novo; se correr antes da releitura, cai no P0409 com nova tentativa automática, que já existe.
   - Aceitar dois Salvar ou abrir os campos de preço no PA sem cadastro é decisão do dono. Vai em Perguntas.
2. **A grade do comprado fica fora do passo novo.** No caso-alvo isso nunca acontece.
   - As cores da grade vêm das variantes do PRODUTO (`useGradeComprado.ts`, `variantesRevenda = produto?.variantes`).
   - Sem cadastro, `GradeRevendaSecao` cai no ramo `!produto` (`RevendaSetores.tsx:406`) e não há grade para editar.
   - Então `gravaGrade` não fica verdadeiro num card sem cadastro, e a exclusão não deixa ninguém preso. O motivo alegado (`grade_cor_sem_variante`) nunca foi testado. Ele bate com `_grade_comprado_card_para_produto`, que só espelha as cores que mudaram, mas não muda nada aqui.
3. **A janela da REF.** É real e está provada: é o **I-1**. Há conserto só de tela (acima); a sugestão do executor, que mexe no banco, fica para depois, em Perguntas.

## O que verifiquei
- Li `cadastro-antes-do-preco.ts` inteiro, no estado final, e `usePlanejamentoSave.ts`:
  - 500-560: congelamento de `d`, `revCongelado` e da base;
  - 594-630 e `persistir-bom.ts:308-324`: a pré-checagem do rev do comprado;
  - 740-900: o passo novo, a prévia e o núcleo;
  - 930-1060: a auto-criação de depois, que relê do banco e não duplica;
  - 1100-1175: `onSuccess`, que limpa a dica e trata o "produto criado" do mesmo jeito que a auto-criação de antes;
  - 1405-1660: `onError`, com a dica, o P0409 sintético na nova tentativa e `etapaFalha = "cadastro"`.
- Li também `ref-do-card.ts`, `AvisoObrigatorios.tsx`, a ligação em `PlanejamentoDetail.tsx`, `useGradeComprado.ts` e `RevendaSetores.tsx` (ramo sem produto).
- No banco (cópia local, só leitura):
  - `criar_produto_no_card` e `_criar_produto_no_card_core`: SECURITY DEFINER, com loja, módulo, página, travas, `card_ja_tem_produto` e sem conferência de rev;
  - os gatilhos de `produtos_*`: `fn_espelho_ref_ao_vincular` (só copia para o card sem REF e pula com `ref_sku` travado ou `enviado_cad`), `fn_espelho_modelo_nome_ref` e `_sync_foto_modelo_do_produto`;
  - as políticas de SELECT de `produtos_*`.
- Gatilhos adiados: rodei, em transação revertida (`commit.test.ts`, mesma pasta), a criação seguida de `SET CONSTRAINTS ALL IMMEDIATE`, com PA e PI, kanban automático ligado e desligado, card com e sem REF.
  - O delta é o mesmo de antes do disparo: +1 sem REF e +0 com REF.
  - O status não muda e as filas ficam vazias.
  - Logo, o processador adiado não muda a conta no COMMIT nesse palco.
- Testes, um arquivo por vez, com `DATABASE_URL` local:
  - `tests/unit/cadastro-antes-do-preco.test.ts`: 21/21;
  - `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`: 15/15;
  - `tests/unit/obrigatorios-salvar-tela.test.ts`: 56/56;
  - `tests/unit/preco-comprado-no-nucleo-hook.test.ts`: 46/46.
  - Não rodei o build nem o tsc (fila pesada; o executor relatou os dois verdes).
- Lente React (`equipe:lente-react`) carregada, nada encontrado:
  - os hooks novos (`useRef`, `useState`) estão no topo do hook;
  - não há efeito novo;
  - a dica é texto dentro do aviso que já é `role="alert"` na recusa;
  - nada de segredo; a seção de tela no servidor não se aplica (Vite, só navegador).
- Não invoquei o `task-observer` (instrução global): sou um subagente de revisão de uma tarefa só.

## Pendente fora do código
- **A prova no navegador (item 7 do brief, obrigatória) NÃO foi feita**: não há prints nem Debugger. A aprovação do código não substitui essa prova; alguém precisa fazê-la antes da prévia 5190, com o roteiro da passagem do `correcao-2-report.md`.

## Perguntas (para quem decide, R4.18)
1. PA: aceitar dois Salvar (o 1º cria o cadastro, o 2º grava o preço) ou mostrar os campos de preço do PA já sem cadastro? Hoje está como dois Salvar.
2. Depois do Deploy E: fazer `criar_produto_no_card` devolver o rev novo, ou aceitar o `_rev_base`, para fechar a janela no banco? É a sugestão do executor e mexe no banco. O conserto de tela do I-1 basta para este deploy.
