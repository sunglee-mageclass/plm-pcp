# Re-revisão da correção 1 (revisão final do Deploy E) — Opus, revisor-forte, 28/dez

- Intervalo revisado: `ef180b5a..8d8fd00b` (branch `deploy-e/integra`), 6 commits, 12 arquivos (1 migration, 6 de teste, 4 docs, 2 de `src/` só com comentário e texto do Manual).
- Regras lidas: `PLM + Criação/.claude/equipe/projeto.md`. `.claude/equipe/revisor-forte.md` **não existe**.
- Lente React: carregável, mas não se aplica. Em `src/` a mudança é só comentário (`config-loja-colab.ts`) e texto do Manual (`criacao.ts`); nenhum componente nem hook mudou.
- Banco: só a cópia local `127.0.0.1:54422`, em leitura (uma consulta `BEGIN READ ONLY … ROLLBACK`) e por suítes transacionais, um arquivo por vez. Nenhum `_down` nem migration rodados fora do harness. Nenhum código mudado.

## Veredito: APROVA — CRÍTICO 0 / IMPORTANTE 0 / MENOR 2

O I-1 está resolvido na causa, e a regra dura se manteve: o texto da função que a 999500 cria é byte a byte igual. Os 3 testes de prova passam na cópia com a fila inteira. M-1, M-2 e M-5 estão resolvidos sem afrouxar trava. O desvio do M-1 é aceitável. A preocupação (3) do executor está só **em parte** certa: dos 165 vermelhos `lossg`, uma parte vem de dados da cópia e outra é de código do harness. Nenhum deles vem desta correção (ver "Preocupações do executor").

## 1. I-1: soltar o freio com a 999700 viva

**Texto byte a byte.** Extraí o bloco `CREATE OR REPLACE FUNCTION public.salvar_config_loja … $function$;` do arquivo em `ef180b5a` e em `HEAD`: md5 `b4be4101…` nos dois. O executor mediu de outro jeito e também deu igual (`3ae165bb…`). O corpo não contém `$sql$` nem `$scl$`; a única marca de dólar dentro dele é `$function$`, 2 vezes. O aninhamento `DO $scl$ → EXECUTE $sql$ → $function$` fecha certo no `psql`.

**A guarda nova não aceita texto a mais.**
- `sucessor` só tem valor em `salvar_config_loja`, e é o md5 exato `e7133f6e7e2ae345b50598ba56ace974`.
- Nas outras 3 funções o valor é `NULL::text`, e `v IS DISTINCT FROM NULL` é sempre verdadeiro com `v` não nulo (a guarda já conferiu `to_regprocedure`). Elas seguem aceitando só ANTES/DEPOIS.
- O NEUTRO do freio continua recusado: teste `freio:` de `obrig-inicio-kanban`.
- O `DO $scl$` relê o md5 na mesma transação, depois da guarda, e só pula o `CREATE` quando o texto é exatamente `e7133f6e`. Qualquer outro texto que passou pela guarda (ANTES ou DEPOIS) é redefinido para `3ec8cdbd`, como antes.
- O `$pos$` aceita DEPOIS ou o sucessor só em `salvar_config_loja`. O ACL fica conferido igual; quando a função não é redefinida, ele não muda.
- O cabeçalho ganhou a linha `SUCESSOR`. `obrig-inicio-kanban` lê só ANTES/DEPOIS/NEUTRO e segue verde (17/17).

**Como alguém fura isto?** Não achei caminho.
- Para a 999500 pular a redefinição, o texto vivo precisa ser exatamente o da 999700, e esse texto só existe depois que a 999700 rodou (a mesma transação dela cria as colunas `nasce_dev_*`).
- Texto estranho em `salvar_config_loja` continua recusado (`obrig9995_fn`). Está provado no teste novo `sucessor_999700`, que cria uma função falsa e confere que a ida recusa e nada muda.
- Estado misto (`salvar_config_loja` no sucessor, as outras 3 no ANTES) é exatamente o estado de quem soltou o freio, e é o caso pretendido.

**A sequência vai até o fim.**
- Na cópia, `salvar_config_loja` está em `e7133f6e`, conferido por consulta.
- `freio_sequencia_real` liga o freio sobre a fila inteira e religa 994000 → 998600 → 999500 → 999600. Ele confere que as 13 assinaturas, agora com `salvar_config_loja`, voltam ao md5 de antes do freio, que `nasce_dev_pp` segue no texto e que a régua volta a exigir.
- Como nenhum dos 4 arquivos recusa, nenhum estado fica pela metade.
- Conferi por grep que, depois da 999600, só a 999700 redefine alguma das 13 funções da 999500 e da 999600 (`salvar_config_loja`). Então a 999600 não tem o mesmo problema, como dizem o relatório e `deploys-e-volta.md`.

**`_down` da 999500 (ordem LIFO).** O arquivo `_down` não mudou e segue recusando `e7133f6e` (`obrig9995_down`), sem mudar nada. Isso está provado em `freio_com_999600_viva_volta` e em `sucessor_999700`. Está certo: aceitar ali deixaria `salvar_config_loja` com o texto da 999700 e as outras 3 no ANTES, e o `999700_down` quebraria depois.

**Docs.** `deploys-e-volta.md` e `campos-obrigatorios.md` descrevem a mesma sequência, a exceção e a recusa do `_down`. Bate com o código.

## 2. M-1, M-2, M-3, M-5 e os itens de tela

- **M-1** (`obrig-portas` 41/41, rodado por mim):
  - Os 3 testes de pino chamam `desfazE2SePreciso` antes. Faz sentido: eles medem a 995700 exata, e a ida dela recusa o texto da grade E2, que é a falha segura certa.
  - As 4 fixtures passam a criar o card comprado sem produto e a rodar a grade inicial antes, que é a ordem do app (`usePlanejamentoSave.ts`: `salvarGradeRevendaInicial` → `criarProdutoNoCard`).
  - A trava `grade_cor_sem_variante` não foi tocada.
  - `criarCardComprado` faz o mesmo de antes, agora pelo helper `ligarProdutoAoCard`.
- **M-2**: o teste espera a recusa LIFO e confere que nada mudou. Depois desfaz a 999700 e a 999500 em LIFO pelo harness e religa. 19/19.
- **M-3**: o comentário fica dentro do corpo de `_obrig_conferir_direto`, e mexer nele mudaria o md5. Deixar como está foi a decisão certa, e a pendência ficou registrada em `seguranca.md`. Concordo.
- **M-5**: o teste agora usa `criar_produto_no_card` com `SET LOCAL ROLE authenticated` e as claims do JWT, que é o caminho da tela. Ele também afirma o `modelo_id` ligado. 8/8.
- **Tela M3** (comentário 35/37) e a frase do Manual: os 16 `manual-*` passam (418), assim como `config-loja-colab` e `erro-mensagem-preco-comprado` (76).

## Achados

### MENORES (não abrem rodada)

- **m-1. `src/lib/manual/conteudo/criacao.ts:518`: "tudo de uma vez".**
  - Sem cadastro do produto, a tela faz 3 passos separados: o núcleo sem `_preco`, a auto-criação do produto (com `catch` próprio, que mantém o card salvo) e `gravarPrecoSeparado` (`usePlanejamentoSave.ts:1026`). Se o preço falhar, o card e o produto já ficaram gravados.
  - "Tudo de uma vez", logo depois de "grava o preço e o card juntos", pode ser lido como uma gravação só.
  - Sugestão: "no mesmo Salvar", na faxina de textos.
- **m-2. `tests/integration/card-nasce-desenvolvimento.test.ts`, bloco do I-1: o `finally { RESET ROLE }`.**
  - Se `criar_produto_no_card` falhar, a transação fica abortada, o `RESET ROLE` recebe 25P02 e esconde o erro original.
  - Só atrapalha o diagnóstico; o caso verde está certo.

## Preocupações do executor

- **(1) Pino `OBRIG_5700_MD5` no 3º elo: aceitável, não precisa corrigir agora.** Conferi quem lê o pino:
  - `s3cViva` usa como sentinela `salvar_modelo_servico_mo`, que a E2 não redefine (vivo `156375dc` = o pino).
  - `distribuicao-produto` só usa `md5OuSucessorS3c` em funções do Plan. Tecido.
  - `voltaObrig5700SePreciso` → `dropObrigSePreciso` já desfaz a E2 quando a volta toca a 998700 ou abaixo (`obrig-helpers.ts`, `desfazE2SePreciso`).
  - O 4º elo (`52dea1d7`) está pinado em `e2-grade-helpers.ts` (`MD5_730_DEPOIS` e `MD5_740_DEPOIS`).
  - Rodei `seg-s3c.test.ts`: 13/14 vermelhos, mas por outras cadeias (`dlr840_down` ×4 e `lossg440_down`, chave da 450000 ligada). Nenhum vem de `52dea1d7` nem desta correção. Não é leitor esquecido (R4.11).
  - Pino desatualizado no comentário do helper: faxina E→F.
- **(3) As 13 suítes `lossg` (165 vermelhos): não é só dado da cópia.** Rodei as 15 que importam `lossg-helpers`, uma por vez. Por classe de erro:
  - **Dado da cópia:**
    - `lossg450_down` (≈80 casos; loss-tecido 42, explosao-conferencia 27, os demais espalhados). As 2 linhas são da loja do palco do Debugger "Loja Debugger 64-A 20261219-0322" (REF `ROVMI10000003` e `ROVMI10000005`, `a_separar = 0` com planejada > 0), listadas por `supabase/consultas/lossg_passo0_linhas.sql` em leitura.
    - `lossg430_down`/`lossg440_down` "a chave está LIGADA" (≈19): a cópia tem a 450000 ligada (como produção) e o `_down` dela recusa pelas mesmas 2 linhas.
    - `config-loja-salvar`: 2 blocos com `USER_TESTE` fora da Loja Teste.
  - **Código ou harness, da junção do Deploy E:**
    - `corvo-transicoes` ×25: `obrig9995_down` sobre `_obrig_colunas_efetivas` `b7553bb9`, o texto da 999600. O caminho do harness ali desfaz a 999500 sem tirar a 999600 antes.
    - `loss-geral`: a lista fixa de `lossgSucessoras` não conhece as entradas novas.
    - `fechamento-guarda-preco`: md5 de `_salvar_produto_importado_core`.
    - `urg-a3-extrato` ×7: `e1b4_down`, `salvar_plan_tecido_cards` `9e71aba7`.
    - Pinos de md5 em `bxe-detector` e `explosao-gravadores`.
    - `loss-geral-400000`: o regex do `_down_drop`, porque `_auditoria_numjson_ok` cita `loss_padrao` desde a 991000, que já está no ar.
    - `audg640d_texto`: já conhecido (`projeto.md`).
  - **Nenhum vem desta correção.** O executor mostrou os mesmos 165 nomes antes e depois. Os totais que eu medi batem (163 + os 2 blocos de `config-loja-salvar`).
  - **Em `82dfa744` (no ar): não rodei, é inferência.**
    - Os de dado falhariam igual: o arquivo `20261231450000_…_down.sql` não mudou desde `82dfa744`, e as linhas estão na cópia.
    - A comparação dos de código não tem sentido: lá o harness não conhece o Deploy E e a cópia o tem aplicado.
  - Pela convenção da (a) T18 ("suíte vermelha por causa do Deploy E = corrigir antes do deploy"), a parte de código é decisão do coordenador: ver Perguntas.
- **(4)** O md5 `e7133f6e` está em 4 lugares. Se a 999700 for refeita, `freio_sequencia_real` e `sucessor_999700` pegam. Aceito.
- **(5) Prova numa transação só, com `SAVEPOINT` por arquivo, em vez de um `COMMIT` por arquivo.** A guarda é a mesma lógica, e o defeito antigo era a recusa no 3º arquivo, que agora não acontece. Resíduo aceito: o ensaio completo na cópia limpa (regra 4 do kit) deve incluir ligar e soltar o freio com `psql -f` de verdade.
- **(6) M-3:** concordo.
- **(2) Saída do caso "Preço obrigatório + card comprado sem cadastro + categoria vazia":** a frase nova do Manual é verdadeira, e a saída segue sem prova: ver Perguntas.

## O que verifiquei

- **Diff inteiro** `ef180b5a..8d8fd00b`. Texto da função criada pela 999500 comparado byte a byte entre os 2 commits. Marcas de dólar do corpo. Lógica da guarda, do `DO $scl$` e do `$pos$`.
- **Grep:** quem redefine, depois da 999600, as 13 funções da 999500/999600 (só a 999700, em `salvar_config_loja`).
- **Cópia local:** md5 vivo de `salvar_config_loja` (`e7133f6e`), de `salvar_modelo_servico_mo` e de `salvar_modelo_bom`. As 2 linhas da guarda da 450000, em leitura.
- **Leituras:** quem usa `OBRIG_5700_MD5`, `md5OuSucessorS3c`, `s3cViva` e `voltaObrig5700SePreciso`; `dropObrigSePreciso` (desfaz a E2); `usePlanejamentoSave.ts:790-822, 925-950, 1015-1035` (o caminho de volta do comprado sem produto).
- **Suítes que rodei** (`DATABASE_URL` local, um arquivo por vez):
  - verdes: `obrig-inicio-kanban` 17/17, `obrig-campos-integracao` 19/19, `obrig-portas` 41/41, `card-nasce-desenvolvimento` 8/8, os 16 `manual-*` (418), `config-loja-colab` com `erro-mensagem-preco-comprado` (76);
  - com vermelhos já conhecidos: as 15 que importam `lossg-helpers` (mesmos números do executor) e `seg-s3c` (13/14 vermelhos, de outras cadeias).

## Perguntas (para quem decide)

1. **Vermelhos de código nas suítes `lossg` e em `seg-s3c`** (harness e pinos que não conhecem as partes c/d/b; ordem 999600 → 999500 no caminho do `corvo-transicoes`): entram numa rodada de harness antes do kit, pela convenção T18, ou vão para a faxina E→F? Nenhum é desta correção, e nenhum aponta defeito de migration.
2. **Dados do palco do Debugger na cópia** (2 linhas da "Loja Debugger 64-A"): limpar a cópia, ou ensinar o harness a passar a confirmação da 450000 dentro da transação de teste?
3. **Saída do card comprado** com Preço obrigatório, sem cadastro do produto e com a categoria vazia: alguém exercita na prévia 5190 ou escreve o teste? Se for um beco, é bug antigo do site de hoje.
