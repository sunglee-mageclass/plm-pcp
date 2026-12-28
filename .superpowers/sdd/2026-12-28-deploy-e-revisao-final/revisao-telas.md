# Revisão final do Deploy E: TELAS (costuras entre as partes)

Revisor: Opus (equipe:revisor-forte). Intervalo `82dfa744..f1901c0a` (branch `deploy-e/integra`). Só leitura: nenhum código mudado.
Regras lidas: `PLM + Criação/.claude/equipe/projeto.md` (o da worktree não existe; `.claude/equipe/revisor-forte.md` não existe). Projeto em React: a lente `equipe:lente-react` foi carregada e aplicada (hooks no topo, deps de `useMemo`/`useEffect`, leitura que falha ≠ vazio, campo obrigatório com aviso em texto). Seções 6 e 7 não se aplicam (nenhuma variável nova de ambiente; Vite SPA, sem tela no servidor).

## 1. Veredito: APROVA

0 CRÍTICO · 0 IMPORTANTE · 3 MENORES (nenhum bloqueia). Os menores adiados das 5 partes estão na tabela da seção 5: nenhum bloqueia o deploy.

## 2. Resumo

As 5 partes se juntam sem uma desfazer a outra nos 27 arquivos cruzados (prova: as linhas que uma parte apagou e que outra tinha escrito, seção 4). O Salvar do card (a+b+c+d) mantém a prévia dos obrigatórios, a conferência da proporção (d), o preço na mesma transação (9B) e o produto que nasce ligado ao card (b) numa ordem coerente. A trava de exclusão por OC (b) está nas 3 portas que apagam card. As setas (e) usam o tópico privado por loja da (b) e não ancoram custo. As recusas ASCII novas têm tradução, e nenhuma chave de uma parte cobre a de outra.

## 3. Achados

### CRÍTICO
Nenhum.

### IMPORTANTE
Nenhum.

### MENOR
- **M1** `src/lib/audit-legivel.ts:327`: o resumo do mapa `obrig_colunas` ainda reconhece a marca escondida por `ehValorOculto(x)`, que aceita qualquer objeto `{oculto:true}`, e não por `ehMarcaOcultaDoBanco` (`:46`, que exige a forma exata). É o Minor da re-review 2 da Task 8 da (a) e continua valendo. O erro é para o lado fechado: um JSON de negócio com `oculto:true` sairia como "sem permissão para ver valores". Não vaza nada. Correção: trocar a função.
- **M2** `src/components/shared/CursoresDoRegistro.tsx:165-202`: o `Map` de pontos do tique não tem `document.visibilityState` nas deps. É o M1 da tentativa 3 e continua valendo. Com a aba escondida o rAF não roda: na volta, a seta parada no MESMO pixel do mesmo campo pode mostrar o ponto de antes por 1 ou 2 quadros, se o layout mudou com a aba escondida. Só visual, e some sozinho. Correção opcional: zerar o `Map` no `visibilitychange`.
- **M3** `src/lib/config-loja-colab.ts:30`: o comentário diz "Contagem ATUAL = 32 (a lista branca da RPC tem 34)", mas `COLUNAS_PAGINA` tem 35 (o teste `config-loja-colab.test.ts:45` fixa 35). A (a) acrescentou `obrig_*` e atualizou a conta, e a (c) acrescentou as 3 `nasce_dev_*` sem atualizá-la. Só comentário: o teste é que vale.

Conferido e já corrigido: o M2 da tentativa 3 (frase "nunca cai no card ou na linha errada"). `colaboracao-e-carga.md:132` agora tem o "Limite do tique (aceito)".

## 4. O que verifiquei (perguntas do brief)

### P1. Conflitos de junção
- **Varredura de "uma parte desfez a outra" (os 27 arquivos).** Para cada commit do intervalo em cada arquivo cruzado, fiz `git blame` (no pai do commit) das linhas que ele APAGOU. Assim aparece toda linha escrita no intervalo por uma parte e apagada por outra. Os casos entre partes diferentes, todos lidos:
  - `bf96dcc2` (b) apagou `ligarProdutoNovoAoCard`/`avisoDoVinculoRecusado`/exclusão compensatória da (d) em `produto-sem-card.ts`, `usePlanejamentoSave.ts` e `useRevendaPlanejamento.ts`. Foi a substituição combinada (Tarefa 7 da b): a mesma conferência da outra família ficou, e a criação virou `criar_produto_no_card` (cria e liga numa transação só; `_dados` leva a `ref` da (c), lida no `_salvar_produto_*_core`; recusas `vinculo_origem`, `card_ja_tem_produto`, `nao_encontrado: modelo` traduzidas). Nada da (d) se perdeu: o desfecho "produto sem card" deixou de existir.
  - `e459c7d3` (d) apagou 2 linhas da (c): os toasts soltos viraram `avisoDaAutoCriacaoDoProduto`, que mantém o texto da `ErroLeituraRefCard` da (c).
  - `8c9f1775` (d) × (a): 1 linha da lista de parâmetros, só acrescentou `conferirGradeRef`.
  - `556834db` (b) × (d) no Manual: a frase do produto que "fica sem card" foi trocada pela de "criado já ligado"; está certo.
  - `c208cdcf` (c) × (a) em `audit-legivel.ts`: o `CAMPOS_SIM_NAO` ganhou as 3 `nasce_dev_*`, e as chaves da (a) ficaram.
  - Os demais casos (36 linhas) são da mesma parte com escopo de commit diferente (`sheet`/`explosao`/`config-loja`/`auditoria`/`manual`/`corvo` = a; `e2`/`e2-grade` = d).
- **Lidos por inteiro (diff):** `usePlanejamentoSave.ts`, `useRevendaPlanejamento.ts`, `produto-sem-card.ts`, `ref-do-card.ts`, `OcPaDialog.tsx`, `OcImpDialog.tsx`, `PlanTecidoSheet.tsx`, `lacrado-excluir.ts`, `ProdutoCard.tsx`, `ProdutoAcabadoSheet.tsx`, `OcVinculadaProduto.tsx`, `useIntegracao.ts`, `PedidoOcLoteWizard.tsx`, `mascara.ts`, `config-loja-colab.ts`, `grade-revenda.ts`, os 2 do Manual. **Amostrados** (trechos e busca, mais a varredura acima): `PlanejamentoDetail.tsx`, `ExplosaoDetail.tsx`, `criacao.planejamento.tsx`, `ProdutoImportadoSheet.tsx`, `ProdutoImportadoCard.tsx` (espelho do `ProdutoCard`), `obrigatorios-envio-pcp.ts`, `config-tela.ts`, `configuracoes.tsx`, `erro-mensagem.ts` (lido o `mensagemErro` e os ramos novos), `audit-legivel.ts`.
- **Salvar do card (a × b × c × d), `usePlanejamentoSave.ts`.** A ordem dentro do `mutationFn` é:
  1. (d) proporção do comprado (`:502`, só com grade suja e com a pessoa dona da grade, ver `PlanejamentoDetail.tsx:881-890`);
  2. NCM;
  3. cabeçalho único (`montarHeaderDoSalvar`, a mesma cadeia da prévia);
  4. (9B) montagem síncrona do `_preco`;
  5. (a) prévia dos obrigatórios. Ela não decide quando o Salvar esvazia o preço (`:761`) e relê o card antes de recusar;
  6. núcleo com `_preco`;
  7. caminho de volta `card_sem_produto_comprado` (`:803`), que manda o núcleo sem `_preco` e grava o preço pelo passo separado depois da auto-criação;
  8. auto-criação do produto pela (b) `criarProdutoNoCard`, com a REF da (c) (`lerRefDoCard`). As leituras de "já existe" lançam no erro (`:931`, `:975`): isso fecha o M-1 da (b).

  No `onError`, a recusa de obrigatório vem antes de qualquer outro ramo e só conta quando o erro vem do núcleo (`:1352`). O erro de proporção da (d) é `erroValidacao` sem `etapaFalha` e cai no toast genérico, como deve. Nenhuma parte pula a outra.
- **Card novo (a × c).** A leitura do % Loss saiu de dentro da janela do marcador de criação e foi para antes do INSERT. A grade e a M.O. iniciais vão pelas portas `_inicial`. Coerente com a (c), que nasce no Dev.
- **Salvar do Produto Acabado e do Importado (a × d).** A prévia com leitura fresca da (a) roda antes da chamada única (`salvar_produto_acabado_com_preco`). O `aplicarOcNoMerge` da (d) entra nos 2 merges (periódico e P0409) depois da prévia e não a anula. O `onSuccess` relê `modelo-grades-revenda` (o espelho da grade no card).
- **Trava de exclusão (b) nas telas da (d).** As únicas 3 portas que apagam `modelos` são `PlanejamentoDetail.tsx:1723`, `ModelCard.tsx:507` e `criacao.planejamento.tsx:265`. As três leem `useCardsComOc` (leitura que falha = travado + "Tentar de novo", nunca "sem OC"). Na lista, o "Excluir" de cada card (`criacao.planejamento.tsx:904`, `:941`) usa `porId.get(m.id) ?? null` e fica habilitado enquanto a leitura carrega, mas só abre o diálogo do lote, cujo botão de confirmar exige `portaoOc.liberado` e cujo `excluirCardsEmLote` separa os cards com OC. Ele não passa `leitura` ao motivo, mas isso já era assim antes do intervalo e o banco recusa, mostram o motivo (`motivoExcluirTravado`, ordem leitura → Integração → Lacrado → OC) e relêem na recusa `card_com_oc`. No produto (ProdutoCard e ProdutoImportadoCard), o diálogo e o "Desvincular" distinguem o item recebido (999808) do encomendado, e a recusa `produto_com_grade_real` relê a lista. O "Aplicar ao modelo" saiu e não sobrou chamada a ele.
- **Setas (e) × custo escondido (b).** Levantei todos os `data-colab-path` com interpolação em `src`: só `custo-descricao:`/`custo-valor:` levam texto livre, e os dois estão em `PREFIXOS_PATH_SEM_ANCORA` (`ancora-dom.ts:99`), que cai no contêiner. Os outros só levam ids, ordens e tamanhos. Campo escondido para quem recebe = 0 elementos = `null` (regra 4). O canal da seta usa `resolverTopico` + `opcoesCanalPresenca` (`useCursoresAoVivo.ts:63,95`): tópico privado `t:<loja>:colab-cursor:<tela>:<id>`, o mesmo da policy 999805 da (b). Não reabre o vazamento entre lojas.
- **Explosão (a × d × e).** O botão Enviar/Reenviar vai por `enviar_explosao_pcp` (confere os obrigatórios). O Salvar com mudança de baixa só manda `_enviar:true` pelo Confirmar da janela. Esse caminho já existia (Deploy B) e a (a) decidiu manter (R5). As setas não mexem nisso.

### P2. Mensagens de erro
Extraí os 570 `RAISE EXCEPTION` das 34 migrations novas (sem `_down`) e passei cada um por `mensagemErro`, num teste descartável no scratchpad. As que saem cruas são só:
- guardas de migration/kit (`obrig99*`, `e2g*`, `_dep`, md5, `confirmacao_ausente`, `*_tabela: gatilho em tabela inesperada`);
- contrato malformado de payload (`*_invalido: esperado uma lista/objeto`, `vinculo_familia`, `card_um_produto_familia`, `obrigatorios_prefixo_invalido`);
- `cards_com_oc_muitos`, que a tela evita mandando em blocos (`useCardsComOc.ts:12`);
- ASCII que já existia antes do intervalo (`exportar_*`, `responsavel_loja_diferente`).

Rodei os textos literais das chaves cruzadas no mesmo teste, com o código certo (as `lacrado_*` em 42501, como o banco manda). Cada uma cai no texto da própria parte: `card_com_oc`, `produto_com_grade_real`, `item_recebido_*`, `grade_fora_proporcao`, `grade_pela_oc`, `grade_real_existe`, `card_ja_tem_produto`, `card_sem_produto_comprado` (2 formas), `card_reprovado_pcp`, `criar_produto_familia`, `vinculo_origem`, `vinculo_origem_interno`, `oc_card_interno`, `item_recebido_produto`, `lacrado_card_excluir`, `lacrado_grade_travada` e `lacrado_pedido_travado` (42501). `obrigatorios_faltando` e `obrigatorios_faltando_mover` dão o texto genérico ("Nada foi alterado/movido") porque a minha entrada não trazia o formato `<card>=<chaves>`. O texto com a lista é da (a) e coberto pelos testes dela (amostrado aqui). Li o `mapa.txt` inteiro (254 recusas com prefixo das 5 partes) e não vi texto PT de uma parte saindo para o prefixo de outra. A ordem de `mensagemErro` (`erro-mensagem.ts:1646-1827`) põe os ramos novos antes do "P0001 = já em PT". Nenhum ramo de uma parte casa o prefixo de outra.

### P3. Manual
Li o diff inteiro de `criacao.ts` (as 207 linhas +/−) e o de `colaboracao.ts`. `grep "Aplicar ao modelo"` em `src/lib/manual/conteudo/` = 0. Não achei frase de uma parte que contradiga outra. Os pontos conferidos:
- Excluir card com OC (`:596-597`) × lacrado (`:131`) × grade real (`:885`, `:1026`);
- produto que nasce ligado (`:290`);
- "Aplicar ao modelo" sem menção viva;
- setas só da própria loja, que bate com a policy;
- (c) "nasce na 1ª coluna" × (a) "o card entra na coluna normalmente, mesmo com o campo vazio": não se contradizem;
- "Salvar da Explosão não confere" (a) × o Confirmar que refaz a baixa (d).

Uma frase da própria (a) fica para quem decide (seção 6).

O "super admin" × "administrador do sistema" (M-5 p2 da b) segue misturado: são sinônimos, e o T18 aceitou.

### P4. Somente leitura
Botões novos:
- Excluir e "Tentar de novo" do Sheet: dentro do `fieldset disabled={perm.sheetSomenteLeitura}` e de `perm.podeAcoesPlanejamento`.
- "Usar sugestão" da grade: dentro do `fieldset disabled={travada}` (`RevendaSetores.tsx:433`), e `travada` inclui `motivoGradeSomenteLeitura` ("Sem permissão para editar esta grade").
- "Usar sugestão" da OC: `disabled={disabled}`.
- Salvar da OC: mais uma condição (`proporcaoFora`), só restringe.
- Lote do Planejamento: ganhou só condições a mais.
- "Desvincular" e "Vincular": as condições novas só restringem.
- Setas: só mostram, não há ação.

Nenhum botão novo fica habilitado para quem só lê.

### Rodado
- `npx tsc --noEmit | grep TS2304`: vazio.
- `npm run build`: ok (exit 0).
- Unitários (caminho literal, `DATABASE_URL` local), 26 arquivos, 705 verdes: `config-loja-colab`, `card-nasce-dev`, `lacrado-excluir`, `erro-mensagem-preco-comprado`, `realtime-canais-drift`, `manual-e2-grade`, `cursores-do-registro`, `cursores-do-registro-telas`, `produto-sem-card`, `ref-do-card-produto` e os 16 `manual*`.
- Integração: não rodei, porque o recorte é de tela.

## 5. Menores adiados para a revisão final (área de telas)

| Origem | Item | Ainda vale | Bloqueia | Sugestão |
|---|---|---|---|---|
| (a) Task 8 re-review 2 | `audit-legivel.ts` reconhece qualquer `{oculto:true}` | Sim (`:327`, ver M1) | Não (o erro é para o lado fechado) | Trocar por `ehMarcaOcultaDoBanco` na faxina |
| (a) onda final | Card reprovado só no Planejamento em `obrigNoLimite` (`limiteDoModelo` lê o status do Dev), "não testado" | Não verificado nesta revisão | Não (o banco julga; regra 12) | Item do roteiro da 5190 |
| (a) final-review-telas §5 | Os 40 "pode ir depois" | Fora deste recorte (ruling: depois do deploy) | Não | Já decidido |
| (a) | R8 adiada chega como P0001 ao tirar card do Reprovado no Plan. Tecido | Sim. Agora o texto é "Para continuar, preencha: …" (`PlanTecidoSheet.tsx`, `mensagemErroAoContinuar`) | Não | Roteiro da 5190 |
| (b) T13 M-1 | `usePlanejamentoSave` lia `existente` sem checar o erro | **Resolvido** (`:931`; e `:975` no Importado) | — | — |
| (b) T5 N1 | "Limpar slot" habilitado sem "i" com `porId` vazio | **Resolvido** no T18 (`ModelCard.tsx:557-559`, `:810`) | — | — |
| (b) T5 N2 | Barra do lote estoura 360 px | **Resolvido** (`criacao.planejamento.tsx:1179`, `flex-wrap`) | — | Conferir a 360 px na prévia |
| (b) T10 m-1/m-2 | Aviso "soltei o campo" no unmount; pares travados até 10 s | Sim (comportamento de antes) | Não | Roteiro (2 abas no mesmo card) |
| (b) M-4 | P3/P4 aceitam qualquer `CHANNEL_ERROR` sem ler a mensagem | Sim | Não | Faxina |
| (b) T7 M-2/M-3 | Teste "nenhum outro arquivo" lê só 3 arquivos; corrida de exclusão dá 2 toasts | Sim | Não | Aceito no T18 |
| (b) M-5 p2 | "super admin" × "administrador do sistema" no Manual | Sim (`criacao.ts:596` × `:885`) | Não | Aceito (sinônimos) |
| (b) T18 menor 6 | Motivo só no `title` (pré-existente) | Sim | Não | Faxina |
| (d) T10 M1 | Resumo diz "ver o aviso vermelho na própria linha" depois de descarte por OC | Movido para FAXINA/roteiro (ruling da final da d) | Não | Faxina |
| (d) T12 m-1/m-3/m-4, Explosão m2/m3, T8 M1-M3, T9 m-1/m-2, T11 M-1..M-6, T13 fora do escopo | Atritos de tela sem perda de dado | Movidos para FAXINA/roteiro (ruling da final da d) | Não | Faxina |
| (d) "x / 0" | Cor sem real no CAD mostra "0" | Decidido "—" (ruling) | Não | Conferir no roteiro da 5190 |
| (d) m-A | `explosao-cad-loss.md:92`, `entrada-saida.ts:147` sem "Conferindo…" | Sim (só doc, nada falso) | Não | Próxima passada de docs |
| (d) M3 final | Erro genérico de grade diz "uma das cores" | Sim (ruling) | Não | Faxina |
| (e) T1 M4, T2 M2-M4 | Deferidos para a ficha da T5 | Fechados na ficha (5f4cd507), pelo progress | Não | — |
| (e) tentativa 2 M1 | Teste da troca de scope passa sem `guardado.scope !== scope` | Sim (`CursoresDoRegistro.tsx:177` sem teste que morda) | Não | Renomear para "caracterização" |
| (e) tentativa 2 M2 | Microtarefa/StrictMode sem teste | Sim (`:185`) | Não | Teste assíncrono opcional |
| (e) tentativa 2 M3 | Índice montado antes das rejeições baratas: seta `c:` malformada = 1 varredura | Sim (`:175-180`) | Não (só custo) | Mover as rejeições baratas para antes |
| (e) tentativa 3 M1 | Aba escondida: `Map` velho por 1-2 quadros na volta | Sim (M2 acima) | Não | Zerar o `Map` no `visibilitychange` |
| (e) tentativa 3 M3 | Dep `canal` sem teste isolado | Sim (`:202`) | Não | Teste que troca o `registroId` com setas |
| (e) Task 4 | `tests/integration/pa-prazo-parser` vermelho (ACL) | Banco, fora deste recorte | — | Revisão do banco |

## 6. Perguntas
- `criacao.ts` (seção "Produto Acabado, Produto Importado e card comprado"): "Se o card ainda não tem cadastro do produto e o Preço é obrigatório, salve o preço primeiro." A recusa `card_sem_produto_comprado` diz o contrário ("Salve primeiro sem o preço e depois digite o preço"). Depois da 9B-fix, a tela faz isso sozinha. Vale o coordenador conferir qual frase descreve o caminho de hoje. Só texto, e interno da (a), não é costura.
