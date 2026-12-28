# Re-revisão de escopo: correção 2 do Deploy E, rodada 1 (commit `62a2ae90`)

Revisor: revisor-forte (Opus). Escopo: só os 3 achados da `correcao-2-review.md` (I-1, M-1, M-2) e o que a rodada pode ter aberto. Só leitura. Banco: só a cópia local, em transação revertida.

## Veredito: **APROVA**

## Resumo
Os 3 achados estão fechados. O furo do P0409 (I-1) foi refeito no banco e agora dá P0409 nos dois tipos de card. O mesmo vale para o caso cego do `enviado_cad`/`ref_sku` travado. O caminho legítimo continua passando.

A rodada abriu só 1 detalhe MENOR de texto (M-3), que não abre nova rodada.

A decisão do coordenador, de deixar a REF divergente da corrida rara para depois do Deploy E, se sustenta no código.

## Situação dos achados anteriores

### I-1: FECHADO
Onde: `cadastro-antes-do-preco.ts:79-86` (`conferirCardDepoisDeCriarCadastro`), `:101-115` (`lerCardEProdutoDepoisDeCriar`) e `usePlanejamentoSave.ts:813-826`.

O Salvar só segue quando duas condições valem juntas:
- a REF do card é igual à REF do produto (as duas preenchidas e aparadas);
- o rev é o exato (congelado +0 se o card já tinha REF, +1 se não tinha).

Se a releitura falha, `relido = null`, o que também resulta em P0409.

Prova: `/private/tmp/claude-501/s/466887887068/scratchpad/rev-hole/furo-r1.test.ts`. Ele chama a função REAL da tela com os valores que o banco devolveu, em PA e PI, e passou 10/10:

| caso | rev congelado → relido | card.ref / produto.ref | conferir |
|---|---|---|---|
| A: furo original (outra pessoa grava REF + campo entre a leitura da REF e a criação) | 1 → 2 | `REF-DA-OUTRA` / `ITI10001727` | `null` (P0409) |
| B: legítimo, card sem REF | 1 → 2 | `ITI10001727` / `ITI10001727` | `2`; `salvar_card_comprado_com_preco` com 2 **passou** |
| C: outra pessoa grava um campo comum DEPOIS da criação, antes da releitura | 1 → 3 | iguais | `null` |
| D: `enviado_cad = true` (o vínculo não copia) + outra pessoa grava um campo comum no meio | 2 → 3 (= +1, a conta antiga **aceitaria**) | `null` / `ITI10001727` | `null` |
| E: card já com REF `' ITEST-REF-E '` (com espaços) | 2 → 2 | `' ITEST-REF-E '` / `'ITEST-REF-E'` | `2` (a comparação aparada não dá falso conflito) |

O caso D prova que a cegueira do `ref_sku` travado/`enviado_cad`, apontada na revisão anterior, também foi fechada. O próximo Salvar (o retry automático ou um novo clique) encontra o cadastro de pé (`compradoTemCadastro` = true), não cria nada e segue pelo caminho normal com o rev relido. Não há laço.

Conferi também o risco de falso conflito:
- A REF do card vem aparada de `lerRefDoCard` (`ref-do-card.ts:28`).
- `fn_espelho_ref_ao_vincular` copia `btrim(NEW.ref)`.
- `_criar_produto_no_card_core` não mexe na REF (só `card_ja_tem_produto`).
- `produtos_*.modelo_id` não tem índice único (`idx_pa_modelo` e `idx_pi_modelo` são btree simples). Com 2 produtos no mesmo card, `maybeSingle` daria erro, o que vira P0409: é o lado seguro, e o caso já é barrado por `card_ja_tem_produto`.

### M-1: FECHADO (com o detalhe M-3 abaixo)
- A etapa `cadastro-leitura` é marcada por `compradoTemCadastro` (`usePlanejamentoSave.ts:792`), `outraFamiliaTemProduto` e `lerRefDoCard` (`cadastro-antes-do-preco.ts:147-150`).
- Só a RPC marca `cadastro` (`:151-153`).
- O `catch` externo (`usePlanejamentoSave.ts:809-812`) não remarca o que já veio marcado.
- O `onError` (`:1650-1654`) mostra "Não foi possível conferir o cadastro do produto — nada foi salvo. Tente de novo." e fica antes do ramo `cadastro`.
- O Salvar continua parando e nunca decide "vazio" a partir de uma leitura que falhou.

### M-2: FECHADO
- `podeDigitarPreco = podeEditarPreco || !!podeEditarPrecoAtacado` (`usePlanejamentoSave.ts:789`). A prop já vinha de `PlanejamentoDetail.tsx:1378`. O PA também tem o canal atacado (`RevendaSetores.tsx:74-76`), então o OU vale para as duas famílias.
- `textoCadastroCriadoAgora` e `textoEscolhaCategoria` (`cadastro-antes-do-preco.ts:16-26`): sem a permissão, o texto agora diz "O Preço precisa de quem pode editá-lo".

## Achado novo

### MENOR (não abre rodada)

**M-3. Falha na leitura da REF antes de criar: o texto não diz mais "nada foi salvo"**

Onde: `usePlanejamentoSave.ts:1652`, que usa `e instanceof ErroLeituraRefCard ? e.message : …`, e o texto em `ref-do-card.ts:8-9`.

O defeito: `MSG_LEITURA_REF_CARD` diz "…o produto não foi criado agora (ele nasceria com outro número). Tente de novo em instantes." Esse texto foi escrito para a auto-criação de DEPOIS do núcleo, em que o card JÁ tinha sido salvo. Aqui o Salvar inteiro parou, e o texto não diz isso.

Cenário: a rede falha só em `lerRefDoCard` durante o passo novo. A pessoa lê que "o produto não foi criado" e pode entender que o card foi salvo.

Na rodada 0 o texto era "Não foi possível criar o cadastro do produto — nada foi salvo. " + essa mensagem. Era honesto; a rodada 1 perdeu o "nada foi salvo".

O que protege: o Sheet e o rascunho continuam na tela e nada se perde no banco. Por isso é só MENOR.

Correção curta: prefixar a mensagem, por exemplo `` `Nada foi salvo. ${e.message}` ``, ou usar `TEXTO_FALHA_CONFERIR_CADASTRO` seguido de `e.message`.

## Decisão do coordenador: a REF divergente da corrida rara fica para depois do Deploy E. **Concordo.**

O que conferi no código:
- O botão "Criar produto acabado" (`useRevendaPlanejamento.ts:135-136`) faz `lerRefDoCard` e depois `criarProdutoNoCard` em duas chamadas. É a mesma janela.
- A auto-criação de depois do núcleo também tem essa janela: PA em `usePlanejamentoSave.ts:1011-1012` e PI em `:1072-1073`.
- Nos três caminhos, se outra pessoa grava a REF do card entre as duas chamadas, o produto nasce com a REF gerada. `fn_espelho_ref_ao_vincular` só copia para card sem REF (`coalesce(btrim(m.ref),'') = ''`), então o card fica com a REF da outra pessoa.
- `_criar_produto_no_card_core` não lê a REF do card. Fechar a janela de verdade exige o banco (usar a REF do card dentro da própria transação, ou travar a linha), e isso está fora do "só tela".
- Com esta rodada, o caminho novo tem o MESMO resíduo que os outros dois, e só ele: a REF divergente (dano b). A perda silenciosa da gravação alheia (dano a) está fechada pelo P0409 (casos A e D).
- Pelo comentário de `useRevendaPlanejamento.ts:132-134` ("I-1, correção 1 do Deploy E c"), a leitura da REF do card no botão é do próprio Deploy E. Antes dela o produto nunca herdava a REF do card, então o resíduo não é regressão em relação ao que está no ar.
- Para isso acontecer é preciso outra pessoa gravar a REF de um card comprado sem REF e sem cadastro exatamente entre duas idas ao servidor.

Fica a anotação, já registrada pelo executor: depois do Deploy E, `criar_produto_no_card` deve usar a REF do card dentro da transação e devolver o rev.

## Observação (não é achado novo)
Se a RELEITURA de depois da criação falhar (`usePlanejamentoSave.ts:818`, `catch { relido = null }`), o resultado é o P0409 sintético, com o texto de conflito e a nova tentativa automática. Isso já era assim na rodada 0 (`lerRevDoCard`) e é o lado seguro: a nova tentativa relê tudo e o cadastro já existe. O texto de "outra pessoa salvou" não é exato nesse caso raro de rede. Fica registrado; não pede conserto neste deploy.

## O que verifiquei
- O diff de `62a2ae90` em `src/` e `tests/`.
- Li `cadastro-antes-do-preco.ts:60-155` e `usePlanejamentoSave.ts:775-830` e `:1640-1660` no estado atual. HEAD `0565c514` só acrescenta documentos depois de `62a2ae90`.
- Li `ref-do-card.ts`, `useRevendaPlanejamento.ts:120-150` e as chamadas de `lerRefDoCard` e `criarProdutoNoCard` (via `grep`).
- No banco local:
  - a definição de `fn_espelho_ref_ao_vincular`;
  - em `_criar_produto_no_card_core`, a parte de REF e de trava;
  - os índices de `modelo_id` em `produtos_*`.
- Testes, um arquivo por vez, com `DATABASE_URL` local:

| arquivo | resultado |
|---|---|
| `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts` | 17/17 |
| `tests/unit/cadastro-antes-do-preco.test.ts` | 26/26 |
| `tests/unit/preco-comprado-no-nucleo-hook.test.ts` | 46/46 |
| `tests/unit/obrigatorios-salvar-tela.test.ts` | 56/56 |
| experimento `furo-r1.test.ts` (pasta temporária, não commitado) | 10/10 |

- Não rodei build nem tsc; o executor relatou os dois verdes.
- Não mudei código.

## Perguntas
Nenhuma nova. A prova no navegador do item 7 continua pendente com o outro agente. O roteiro deve incluir os 2 pontos da rodada 1 que o executor listou (a dica sem a permissão de Preço, e o PI com Categoria e preço salvo num Salvar só).
