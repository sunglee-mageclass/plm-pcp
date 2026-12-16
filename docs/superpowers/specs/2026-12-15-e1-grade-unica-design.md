# E1 — Grade única do card (Plan. Tecido × Planejamento) + amarração na origem

Data: 15/12/2026 · Frente: "E1 → campo Entrada → pai por cor" (parte 1 de 3) · Branch `grade/e1-grade-unica` (a partir de `exportar/vermelho-tecido-mes` = o 61º no ar).
Material de base: `investigacao.md` e `verificacao-invertidas.md` (worktree `lancamentos-atributo`, `.superpowers/sdd/2026-12-12-grade-plan-tecido/`) e a recontagem de 15/12 (`recon-banco.md`, `recon-front`, `recon-amarracao` — resumidos aqui).

---

## 1. Por que (nas palavras do dono)

> "Se está sendo definida um total de grade dentro de planejamento de tecido, ele vai o total, mas a grade fica esquisita em planejamento de produto." (11/dez)
> "O total da cor no planejamento de tecido é o que destrincha, porém, se há modificação no planejamento de produto, deveria refletir para o tecido." (12/dez)
> Sobre o aviso da amarração: "precisa mesmo desse alerta com necessidade de salvar? (…) e se tirarmos o aviso e salvar sozinho?" (11/dez)

O registro da grade do card guarda **o total da cor** e, separado, **as peças por tamanho**. Ninguém confere se um bate com o outro, e o Plan. Tecido manda total novo com tamanhos velhos. O tecido e a reserva usam o total. O corte, a Ficha/CAD, o custo de etiqueta por tamanho, os SKUs e a "Grade por fase" usam os tamanhos. Resultado: o que se compra de tecido e o que se corta não falam a mesma língua.

**Sucesso =** em qualquer card interno, a qualquer momento: (a) total da cor = soma dos tamanhos; (b) o Plan. Tecido e o Planejamento mostram o mesmo número; (c) mudar de um lado aparece do outro sem precisar "salvar para gravar"; (d) a meta Programada não some; (e) o forro/Tecido 2 tem sempre o pç certo, sem aviso.

## 2. O que já está decidido pelo dono (não reabrir)

| # | Decisão | Quando |
|---|---|---|
| D1 | Caminho **B com mão dupla**: o Plan. Tecido manda **pç por cor + proporção** e o banco destrincha os tamanhos com **uma conta só**; mudar tamanhos/proporção no Planejamento muda o total (= soma) e o Plan. Tecido mostra esse total. Total sempre = soma (trava no banco). Junta com o aviso da amarração (B: recalcular forro/T2 na origem). Grade PA/PI = E2, depois, com a mesma regra. | 12/dez 00h30; amarração 11/dez 22h45 |
| D2 | Card com "Cálculo automático" **desligado** e tamanhos fora da proporção = **só aviso âmbar** "fora da proporção", deixa salvar; total = soma (ex.: 10/20/30/31 → 91, o Plan. Tecido mostra 91). | 12/dez 00h33 |
| D3 | Cor com 0 pç e tamanhos preenchidos (G2) → **zerar os tamanhos**. | 12/dez 00h36 |
| D4 | **0 pç no Plan. Tecido = mesmo efeito do "x"** (cor não usada). Vale também para os registros G2. | 12/dez 00h38 |
| D5 | **BLUSA MARIENE** (custo fechado): o dono corrige à mão. Sai da correção única (conferir no Passo 0). | 12/dez 00h38 |
| D6 | **Programada**: recuperar a antiga onde existe; nos outros, gravar a grade corrigida como meta; daqui para frente nunca some e card que ganha a 1ª grade depois da Ordem guarda a meta nesse momento. | 12/dez 00h41 |
| D7 | Nenhuma grade invertida (verificação de 12/dez) — nada a desvirar. | 12/dez 01h07 |

## 3. Como funciona hoje (o que o desenho muda)

- **Plan. Tecido → card:** o Salvar grava a cópia do plano (`salvar_plan_tecido`) e, **em chamadas separadas**, o auto-aplicar manda cada vaga mexida para o card (`plan_tecido_aplicar_ao_modelo` → `_plan_tecido_gravar_bom_core`). Este apaga toda a `modelo_grades` do card e reinsere **o total e os tamanhos como vieram** (sem conferir, sem a Programada). Mudar pç (`MaterialBlock.setGrade`) ou proporção (`GradeSection.setProp`) não refaz os tamanhos; o `buildMateriaisAplicar` só destrincha se o mapa estiver vazio (`calc.ts:854`).
- **Planejamento → card:** `salvar_card_planejamento` / `_salvar_modelo_bom_core` grava o que a tela manda e **preserva a Programada**; a tela só mantém total = soma quando alguém edita.
- **Planejamento → Plan. Tecido:** não há escrita; o Plan. Tecido lê o card na próxima carga ("o vivo vence"), mas o pç do **forro/Tecido 2 só existe na cópia do plano** e é recalculado **só na tela** (`normalizarArvoreDistribuicao`) — daí o aviso "recalculada(s) pela amarração — salve para gravar".
- **"x" numa cor:** marca a cor como oculta na vaga (zera pç e tamanhos); no aplicar a cor **sai do card** (BOM e grade) **sem renumerar as seguintes** — deixa buraco na numeração.
- **Digitar 0:** mantém a cor no card com total 0 e os tamanhos antigos (a origem do G2).
- **"Cálculo automático pela proporção":** é só estado da tela (nasce ligado; não é gravado em lugar nenhum). O banco não sabe se um card está "em modo manual".
- **Três contas diferentes de destrinchar** (Plan. Tecido `distribuirGrade`, Planejamento `distribuiTotal`, PA/PI/SQL `splitMaiorResto`/`_split_maior_resto`): 74 em 1-2-3-3-0-0 dá 8/16/**26/24** no Plan. Tecido e 8/16/**25/25** nos outros.
- **Tecido 1:** o banco usa `tipo='tecido' and numero=1`; o Plan. Tecido usa "o primeiro bloco de tecido que o banco devolver" (consulta sem ORDER BY + renumeração por ordem de aparição, `engine.ts:129-131`). 3 vagas hoje com T1/T2 trocados.
- **Cards travados** (lançado, custo fechado): o Plan. Tecido deixa editar, mas a edição nunca chega ao card (só a Explosão deixa a vaga só-leitura).
- **Programada some** em quase todo gravador da grade (Plan. Tecido, CAD, revenda, replicar, aplicar grade) — só o Sheet preserva.
- **Criar card a partir da vaga** não copia a proporção da vaga para o card.
- **Colar planilha de grade não existe** (o colar da Lista tipo Excel só mexe em campos escalares do produto) — item da lista de 12/dez **sai do escopo**.

## 4. Abordagens consideradas (registro)

- **A — Estancar no Plan. Tecido:** front refaz os tamanhos ao mudar pç/proporção + banco recusa total ≠ soma. Rápido, mas mantém 3 contas, outros gravadores sem trava e não resolve a amarração.
- **B — Grade do card = fonte única, regra única no banco (ESCOLHIDA pelo dono em 12/dez, com mão dupla).**
- **C — Guardar só total + proporção:** acaba com a divergência, mas quebra modo manual, SKU/insumo por tamanho, Importar/Exportar por tamanho. Descartada.

## 5. O desenho

### 5.1 A regra (vale para todo card interno, venha de onde vier a gravação)

1. **Total da cor = soma dos tamanhos.** Sempre. O total nunca é gravado sozinho.
2. **Destrinchar = uma conta só:** o método do maior resto que o sistema já tem para PA/PI — `_split_maior_resto` (banco) ⇄ `splitMaiorResto` (tela), **sem mudar** essas funções (o PA/PI continua dando exatamente o que dá hoje). O Plan. Tecido e o Planejamento passam a chamar essa mesma conta; `distribuirGrade` e `distribuiTotal` deixam de ter conta própria. Desempate do resto: maior fração primeiro; empate → menor chave (não depende da ordem do jsonb).
   - **Exemplo do dono (BLUSA MARIENE):** 74 pç na proporção 1-2-3-3-0-0 → 74 ÷ 9 = 8,22 por "parte" → 8,22 / 16,44 / 24,67 / 24,67 / 0 / 0 → arredonda para baixo 8/16/24/24 = 72 → sobram 2 → vão para as duas maiores frações (38 e 40) → **8 / 16 / 25 / 25 / 0 / 0 = 74**. ✔ linha de cima (74) = soma das de baixo.
   - **Sem proporção** (todos os pesos 0): divide por igual entre os mesmos tamanhos que o Planejamento já usa hoje nesse caso.
3. **Quando o banco destrincha e quando ele respeita os tamanhos:** o banco só refaz os tamanhos de uma cor quando chega **um pç diferente** do gravado ou **uma proporção diferente** da gravada. Se nem o pç nem a proporção mudaram, os tamanhos ficam como estão — é isso que preserva a grade feita à mão no Planejamento.
4. **Grade à mão fora da proporção (D2):** permitida; o Planejamento mostra o aviso âmbar "fora da proporção" na cor (e o Plan. Tecido mostra um sinal âmbar discreto no pç dessa cor). "Fora da proporção" = os tamanhos gravados ≠ o que a conta única daria para aquele total e proporção. Não é gravado nenhum "modo manual" — é sempre calculado (minha decisão: não existe essa informação no banco e não precisa existir).
5. **Plan. Tecido muda o pç (ou a proporção) de um card que estava fora da proporção** → os tamanhos são refeitos pela proporção (a grade à mão é substituída) e, ao salvar, o Plan. Tecido avisa **uma vez, nomeando card e cor**: "Grade feita à mão no Planejamento refeita pela proporção: VESTIDO X · AZUL (era 10/20/30/31, agora 10/20/30/30)". (Proposta de 12/dez, aprovada junto com este desenho.)
6. **Trava no banco:** gatilho em `modelo_grades` recusa total ≠ soma com mensagem em português para a tela ("A grade de {cor} não fecha: total {t}, tamanhos somam {s}") e código ASCII no erro. **Ligado só no fim do deploy**, depois da correção única (seção 6). Vale para todas as origens: hoje **nenhuma** linha de Produto Acabado/Importado está fora da regra (os gravadores deles já gravam total = soma) — o plano precisa testar cada gravador PA/PI com a trava ligada.

### 5.2 Cor não usada: "x" e 0 pç (D4)

- **Alcance (minha decisão):** a regra "0 = cor não usada" vale para o gesto **no Plan. Tecido** (digitar 0 ou apertar "x"), e só para card **interno**. Um 0 no Planejamento, no CAD ou num import segue como hoje (o Planejamento já poda a linha de grade sem peças, mas a cor continua no tecido — quem tira cor no Planejamento é o "— Remover —").
- **Sem exceção (D4, decisão do dono de 12/dez):** vale também quando TODAS as cores do card ficam com 0 — o card fica sem cores de tecido. A confirmação que já existe hoje ("isto tiraria todas as cores / zeraria a grade do card") continua no Salvar, para evitar o engano; e na correção única esses cards aparecem marcados na lista (10 hoje), porque podem voltar de fase no kanban ("tecido com variante").
- **No card:** "x" e 0 pç têm **o mesmo efeito**: a cor **sai do card** (sai do Tecido 1 do BOM e a linha de grade some), e as cores seguintes são **renumeradas 1..n com a grade acompanhando** — exatamente como o "— Remover —" do Planejamento já faz (`removerVarianteDoBloco` + `remapGradesAposRemocao`). Por que sair do card e não ficar com 0: o requisito do kanban "grade em todas as variantes" exige pç > 0 em toda cor do Tecido 1 (`_avaliar_condicoes_kanban_core`); uma cor parada com 0 travaria o card para sempre.
- **No Plan. Tecido:** a cor continua na vaga, apagadinha ("não usada"), para poder voltar digitando um pç. O "x" faz o mesmo e ainda a esconde da lista do grupo (como hoje). Digitar pç > 0 numa cor não usada a devolve ao card (última posição).
- **Forro/Tecido 2 que só atendia essa cor** passa a 0 pelo cálculo da amarração (5.4) — e, no card, segue a mesma regra.
- **SKU já gravado da cor que saiu:** fica como "órfão (fora da grade)", como hoje (sem apagar nada).
- **Buraco na numeração (defeito real hoje):** 11 cards da Ave Rara têm buraco nas cores do Tecido 1 (ex.: BLUSA ROBYN só tem as cores 2 e 4; VESTIDO DREAMS tem cores 1–7 e 9, mas grade só de 2 a 7). O Planejamento para no 1º buraco (`tecido1VarianteIds`), então nesses cards **parte das cores some da grade na tela hoje**. A renumeração acima impede novos buracos; os 11 entram na correção única.
- **Reverso (mão dupla):** se o Planejamento devolve ao card uma cor que o Plan. Tecido tinha como não usada, o Plan. Tecido passa a mostrá-la com o pç do card (o card manda; a marca de "não usada" sai).

### 5.3 Plan. Tecido → card (sentido 1)

- **Salvar único:** o Salvar do Plan. Tecido passa a gravar o plano **e** os cards mexidos **numa só gravação no banco** (tudo ou nada). Acaba o "salva o plano e depois aplica card a card em chamadas soltas". Minha decisão, com o porquê: é o que garante que plano e card nunca fiquem um com 100 e outro com 120 por causa de uma chamada que falhou no meio.
  - **Cor distribuída por loja (minha decisão):** nessas cores quem manda nos tamanhos é a **soma das lojas** (a conta única roda dentro de cada loja; célula corrigida à mão vale). O Salvar continua mandando os tamanhos dessas cores, o banco só confere total = soma. Assim o card e o Direcionamento (que lê a distribuição) nunca se desencontram. Se a soma das lojas sair da proporção por causa de célula à mão, aparece o mesmo âmbar "fora da proporção".
  - **Envio só do que mudou (minha decisão):** o Salvar manda só as vagas mexidas e, dentro delas, o banco só refaz os tamanhos da cor cujo pç ou proporção mudou. Se outra pessoa salvou a mesma vaga antes, vale o aviso por vaga que já existe hoje ("manter o meu / usar o novo") — é conflito real de duas pessoas no mesmo item, não aviso de rotina.
  - Para cada card mexido: manda **pç por cor + proporção** (não manda mais tamanhos); o banco destrincha pela regra 5.1, grava o Tecido 1/forro/amarração do BOM como hoje, grava a proporção em `modelos.proporcoes`, preserva a Programada e refaz os vínculos de OC como o aplicar faz hoje.
  - **Card travado** (lançado, enviado à Explosão ou custo fechado; reprovado segue como hoje): o banco **pula** o card (não dá erro, não derruba o Salvar dos outros) e o plano desse card é re-derivado do card. Na tela, esses cards ficam **só leitura** no Plan. Tecido com o motivo ("custo fechado", "lançado", "na Explosão") — hoje só a Explosão trava.
  - O botão "Aplicar ao modelo" e o auto-aplicar deixam de existir na tela (o Salvar já faz). As funções antigas ficam no banco, mas passam a seguir a regra (aba velha aberta durante o deploy continua funcionando e não grava par quebrado).
- **Proporção:** para vaga **com card**, a proporção que vale é a do card (`modelos.proporcoes`); a da vaga (`plan_tecido_slots.proporcoes`) só vale para vaga **sem card**. Mudar a proporção no Plan. Tecido refaz os tamanhos de todas as cores daquele card (regra 5.1.3) e grava no card.
- **Criar card a partir da vaga:** passa a levar a proporção da vaga para o card (hoje o card nasce sem proporção).
- **Cor "do grupo" promovida no Modo Plano:** nasce limpa — só o pç digitado, tamanhos pela conta única; sem levar tamanhos, distribuição e amarração do card vizinho (hoje leva; é o "duplicava" que o dono viu).
- **Tecido 1 = bloco `tecido` número 1** em todo lugar: a tela passa a ordenar e numerar os blocos pelo `numero` do BOM (não pela ordem de chegada). No banco, `modelo_tecidos` ganha unicidade de (card, tipo, número) — hoje há 0 duplicatas.

### 5.4 Card → Plan. Tecido (sentido 2) e a amarração na origem

- **A cópia do plano passa a ser DERIVADA pelo banco** para toda vaga com card: depois de **qualquer** gravação da grade do card (Planejamento, Salvar do Plan. Tecido, CAD, replicar, importar…), o banco reescreve na cópia do plano daquela vaga **tudo o que o card tem**: blocos de tecido/forro (entretela FORA — decisão do dono 15/dez, opção A: o Plan. Tecido segue só com tecido e forro), artigo, cores, consumo e perda, pç e tamanhos de cada cor do Tecido 1 (= os do card) e o pç das cores amarradas (= **soma das cores do Tecido 1 que ela atende**). Fica só no plano o que o card não tem: cores marcadas "não usada", cores planejadas ainda sem tecido real, distribuição por loja e a marca "atende a" escolhida à mão. É o mesmo que a tela já faz ao abrir ("o card vence") — agora gravado, para Necessidade/Pedido/Resumo lerem o mesmo número da reserva (minha decisão). E avisa as telas abertas do Plan. Tecido daquela coleção (o mesmo sinal de "outra pessoa salvou" que já existe).
  - **Exemplo:** Tecido 1 com AZUL 40 + VERDE 60; Forro BRANCO atende AZUL e VERDE → forro = 100. O Planejamento muda AZUL para 50 → card AZUL 50 (= soma dos tamanhos), plano AZUL 50, forro BRANCO **110**. ✔ forro (110) = soma das cores atendidas (50 + 60).
- **Quem o forro atende no automático = uma regra só (minha decisão):** hoje a tela liga o forro às cores do Tecido 1 pela **cor base** (`atendimentoDoBloco`) e a reserva de estoque, sem casamento gravado, liga **pela posição** (cor k do forro → cor k do Tecido 1). São regras diferentes, e a renumeração das cores deslocaria a ligação por posição. Fica: a regra da tela (cor base) passa a existir também no banco, com teste que compara as duas; a cada derivação o banco **grava no card a ligação já resolvida** (casamento explícito), e a reserva passa a ler sempre essa ligação. No plano, "automático" continua automático (cor nova da mesma cor base entra sozinha na próxima gravação). Hoje 155 linhas de forro/Tecido 2 em 61 cards estão sem casamento gravado — entram na correção única (a reserva delas pode mudar; aparece na lista).
- **O aviso "N cor(es) de forro/Tecido 2 recalculada(s) pela amarração — salve para gravar" deixa de existir**: o que chega do banco já vem certo, então abrir a coleção não "suja" nada. Durante a edição a tela continua recalculando ao vivo (o pç do forro acompanha o que se digita), e o banco confere tudo ao salvar.
- **Necessidade de tecido / Fazer pedido / Resumo** continuam lendo a cópia do plano — que agora é sempre igual ao card. A reserva continua lendo o card. Passam a dar o mesmo número.
- **Distribuição por loja** (67 cores em 22 cards hoje, Ave Rara/Delight/Loja Teste): a soma das lojas é o pç da cor do Tecido 1. Quando o Planejamento muda o total ou os tamanhos de uma cor distribuída, **o banco refaz a distribuição mantendo a parte de cada loja** (P1 = A, seção 9).

### 5.5 Programada (meta) — D6

- Uma **única função de gravação da grade do card** passa a ser usada por todos os gravadores (Planejamento, Plan. Tecido, CAD, revenda, replicar, importar, aplicar grade). Preservar a Programada, conferir total = soma e mandar re-derivar o plano ficam **dentro dela** — não remendo por gravador.
- Card com Ordem de Criação enviada e sem meta ganha a meta no momento em que recebe a 1ª grade com peças.
- A tela "Grade por fase" não muda.

## 6. Correção única dos dados (antes de ligar a trava)

Números da cópia local (retrato de 11/12 23h32). **A lista definitiva é gerada sobre uma cópia NOVA de produção** (refazer a cópia antes do kit — lição do 50º) e **aprovada pelo dono card a card** no painel antes do deploy. No dia, o kit confere cada linha contra o "antes" aprovado: se mudou desde a aprovação, **pula e relata** (não sobrescreve o trabalho de ninguém). Backup de tudo que for tocado, com volta.

| Grupo | Hoje (cópia) | O que faz | Por quê |
|---|---|---|---|
| G1 — total ≠ tamanhos, ambos > 0 | 44 linhas | o pç vale; tamanhos refeitos pela proporção atual (conta única) | o pç foi a última edição em 83 de 88 casos |
| G2 — total 0 com tamanhos | 44 linhas | cor sai do card (D3 + D4) | "zerado = não vai usar" |
| G3 — total > 0 sem tamanhos (novo na recontagem) | 31 linhas / 13 cards | tamanhos destrinchados pelo pç e proporção | a trava recusaria na próxima gravação |
| Cor com 0 pç e tamanhos zerados | 86 linhas / 30 cards (recontar) | cor sai do card (D4); card que fica sem nenhuma cor aparece marcado na lista (10 hoje) | mesma regra; hoje travam o kanban "grade em todas as variantes" |
| Forro/Tecido 2 sem casamento gravado | 155 linhas / 61 cards | grava a ligação resolvida pela cor base (5.4) | reserva = necessidade; renumerar não desloca |
| Buraco na numeração do Tecido 1 | 11 cards | renumerar 1..n com a grade acompanhando; casar grade órfã pela cor | Planejamento esconde cores hoje |
| T1/T2 trocados no plano | 3 vagas (BLUSA MARIENE, VESTIDO CLEO, VESTIDO ANDREZA) | plano renumerado pelo BOM | o BOM manda |
| Programada | 156 cards sem; 166 linhas/47 cards (Ave Rara) + 2/1 (Delight) restauráveis | restaura da foto; nos outros grava a grade corrigida como meta | D6 |
| CAD-sombra (CAD não enviado) | 62 linhas/38 CADs + 54 linhas/17 CADs (G3) + 7 velhas; nenhum cortado | recopia da grade corrigida | a Explosão leva o certo |
| Cópia do plano | 95 cores incoerentes + 37 sem tamanhos | re-derivada pelo banco (5.4) | — |
| Reprovados | 3 cards | **entram** na correção (minha decisão: barato, e card reprovado pode voltar) | — |
| BLUSA MARIENE | 1 card | **fora** (D5) — o Passo 0 confere em produção se o dono já corrigiu; se não, avisa e a trava só é ligada depois | custo fechado |

**Efeitos colaterais que a lista mostra por card** (para o dono ver antes de aprovar): kanban automático (tirar a cor zerada pode completar "grade em todas as variantes" e mover o card de fase); custo previsto refeito (cards com insumo por tamanho, custo aberto); SKUs que ficam órfãos; integração (todos são FALL 27/RESORT 27 abertos, 0 lançados — conferir "integrado" no Passo 0).

## 7. Fora do escopo (e por quê)

- **Grade PA/PI mão dupla** → E2 (mesma regra, entrega seguinte).
- **Colar planilha de grade** → não existe no sistema.
- **ECHARPE TATY** (acessório interno com `38|P = 46` nas 5 cores): está coerente (total = soma). O produto interno não tem caminho de "tamanho único (UN)" — vira item de backlog, sem mexer agora.
- **Vaga da Ark Store** com proporção em chaves soltas ("36", "G"…): é o formato daquela loja; entra como caso de teste da conta única, não como correção.
- Integração pai por cor e campo Entrada → partes 2 e 3 desta frente, com desenho próprio.

## 8. Impacto cruzado e Manual

Mapa de impacto (`mapa-impacto.py`, termos `modelo_grades`, `grades_programada`): 12 áreas, 42 funções do banco. O que muda para cada leitor:

| Área | Efeito | Precisa mudar? |
|---|---|---|
| Reserva de estoque, necessidade de tecido, Fazer pedido, Resumo | passam a ler números iguais | não (só o dado fica certo) |
| Custo (insumo por tamanho) | refeito nos cards corrigidos com custo aberto | não |
| SKU | cor que sai do card → SKU órfão | não (comportamento atual) |
| Explosão/CAD | leva tamanhos certos | só a recópia da correção |
| Kanban (grade preenchida / todas as variantes) | pode completar requisito ao tirar cor zerada | não (mostrado na lista) |
| Dashboards (Σ pç) | iguais (G1 mantém o pç) | não |
| Exportar produto / Visão Geral (tamanhos) | tamanhos corrigidos | não |
| Integração/API (sublinhas cor × tamanho) | tamanhos corrigidos; conferir se algum é integrado | conferir no Passo 0 |
| Direcionamento (lê a distribuição por loja) | depende da resposta da seção 9 | talvez |
| PA/PI | sob a trava | testar os gravadores |
| **Manual** | `criacao.ts` (Plan. Tecido: Salvar único, cor não usada, só leitura em card travado, fim do aviso da amarração; Planejamento: aviso "fora da proporção", total = soma, conta única) e onde mais citar a grade | **sim, no mesmo lote** |

## 9. Perguntas ao dono (todas respondidas)

**P3 — RESPONDIDA pelo dono (15/dez, botão no painel): B.** "Criar card" a partir de vaga com cores ainda sem peças: cor sem peças NÃO entra no card (regra "0 = x" ao pé da letra); entra quando as peças forem digitadas e salvas.

**P2 — RESPONDIDA pelo dono (15/dez, botão no painel): A.** O Plan. Tecido continua só com tecido e forro; a entretela fica fora da cópia do plano derivada (segue no card e na reserva). Entretela no Plan. Tecido = pedido separado, se um dia quiser.


**P1 — RESPONDIDA pelo dono (15/dez): A.** Ao mudar no Planejamento o total/tamanhos de uma cor distribuída por loja, o banco refaz a distribuição sozinho mantendo a parte de cada loja (conta única entre as lojas; tamanhos de cada loja pela proporção); ajuste à mão numa célula dessa cor se perde e o Plan. Tecido avisa uma vez, dizendo card e cor.

Texto original da pergunta: **Distribuição por loja quando o Planejamento muda o total de uma cor distribuída.** Ex.: AZUL 100 pç distribuída Loja A 60 / Loja B 40; o Planejamento muda AZUL para 120.
- **A (recomendo)** o banco **refaz a distribuição sozinho mantendo a parte de cada loja**: A 72 / B 48 (mesma conta única); as células por tamanho de cada loja seguem a proporção. Ajuste à mão de célula naquela cor é perdido e o Plan. Tecido avisa uma vez nomeando card e cor. Combina com "salvar sozinho, sem alerta para resolver".
- **B** não mexe na distribuição: fica 60/40 (= 100) com aviso âmbar no Plan. Tecido "a distribuição soma 100, a cor tem 120 — redistribua"; o Direcionamento usa a distribuição velha até alguém redistribuir.
- **C** o Planejamento não deixa mudar a grade de cor distribuída ("distribuída por loja — mude no Plan. Tecido").

## 10. Entrega e deploy (o que o plano herda)

- **Ordem do deploy:** banco (conta única, função única de gravação, derivação do plano, gravadores ajustados, Salvar único — **sem a trava**) → site → correção única (lista aprovada; backup; confere "antes") → **trava ligada por último**, em horário calmo (criar gatilho trava a tabela por um instante) → conferência.
- **Volta:** a trava volta **neutralizando a função do gatilho** (não DROP TRIGGER — o DROP prende login/arquivos); funções voltam aos corpos anteriores (guarda md5); a correção volta pelo backup.
- Aba velha aberta durante o deploy: o Salvar antigo passa pelas funções novas (que destrincham no banco) — não grava par quebrado.
- Portão de sempre: desenho → plano → construção → revisão final (Opus) → **prévia 5190 aprovada** → kit + ensaio + revisão do kit → roteiro fixado no painel → horário com o dono.
- Esta é a parte 1 da frente; campo Entrada e pai por cor vêm depois com desenho próprio. Se vão no mesmo deploy ou não, decide-se quando os três estiverem na prévia (a E1 tem trava em horário calmo; o pai por cor depende do ERP).

## 11. Decisões minhas (marcadas para o dono conferir)

1. Conta única = a do PA/PI, sem alterar (o PA/PI não muda nada).
2. "Modo manual" não é gravado; "fora da proporção" é sempre calculado.
3. Salvar único do Plan. Tecido (plano + cards numa gravação só); card travado é pulado sem derrubar o resto e fica só leitura na tela.
4. Cor não usada sai do card e as seguintes são renumeradas (como o Remover do Planejamento), por causa do kanban.
5. Proporção da vaga só vale para vaga sem card; criar card leva a proporção.
6. Unicidade (card, tipo, número) em `modelo_tecidos`.
7. Reprovados entram na correção; ECHARPE TATY e vaga Ark ficam fora.
8. Trava vale para todas as origens (PA/PI e revenda já obedecem hoje); "0 = x", renumeração e captura da meta valem só para card interno; preservar a Programada vale para todos.
9. "0 = x" é só o gesto do Plan. Tecido (0 no Planejamento/CAD/import segue como hoje).
10. Cor distribuída por loja: tamanhos = soma das lojas (não a conta única direta).
11. A cópia do plano derivada leva a estrutura toda do card (blocos, cores, consumo/perda), não só as quantidades.
12. Forro no automático: regra da cor base no banco e na tela, ligação gravada no card. Cor de forro/T2 que não casa por cor base com nenhuma cor do Tecido 1 (44 hoje) fica sem ligação: na tela segue com pç digitado, a reserva segue a ligação por posição de hoje, e a lista da correção marca "escolha 'atende a'" para o dono resolver (ajuste do plano, 15/dez).
13. Salvar manda só o que mudou; conflito de duas pessoas na mesma vaga segue o aviso por vaga de hoje.

## 12. O que fica para quem constrói

Nome e forma das funções novas; se a derivação do plano roda por gatilho ou chamada explícita (desde que cubra todos os gravadores da lista da recontagem); formato do aviso de "grade refeita"; como a tela recebe a árvore derivada após o Salvar; o conjunto exato de tamanhos no "sem proporção" (o mesmo do Planejamento hoje); fixture TS × SQL da conta única com empates e chaves soltas (Ark) para garantir que as duas dão o mesmo resultado no banco de produção.

## 13. Mudança de 16/dez — a sobra pela proporção NÃO é repartida (substitui §5.1 itens 1, 2 e 6 e §11.1)

**Decisões do dono (16/dez, não reabrir):** (C) a sobra não é repartida — 74 na proporção 1-2-3-3 dá **8 / 16 / 24 / 24 = 72** e aparece em vermelho "sobram 2 peças pela proporção nesse total"; o **total digitado fica gravado**; ao Salvar abre um diálogo para reconferir, com **foto, nome do modelo, SKU, proporção, total (editável), grade e a mensagem**; confirmado, o card mostra **"Confirmado por <nome>"** e o pedido/tecido conta com o total digitado (74). A proporção é a que foi estabelecida. A grade real não volta para trás (fechado).

**Dados da cópia (16/dez, antes da correção):** pesos todos inteiros; nenhum com divisor comum. Tecido 1, cards internos: 994 cores com proporção — 899 sem sobra, **95 com sobra** (43 cards: Ave Rara 39, Delight 2, Loja Teste 2); 350 peças de 77.353 (0,45%); sobra mediana 4% do total, máx. 20%; nenhum total menor que a soma dos pesos. Das 95: 28 são o maior resto, 48 a conta antiga do sistema (resíduo no maior peso), 10 à mão, 9 incompletas. Plan. Tecido: 87 de 980 (41 vagas), nenhuma em revenda. PA/PI não passam por `distribuiTotal`/`useFichaBom` (usam `splitMaiorResto` direto) — confirmado.

### 13.1 A conta (só grade PLANEJADA de card interno + Plan. Tecido + banco E1)
- `w' = w / mdc(pesos)` (só para a conta; a proporção gravada não muda). `k = floor(T / Σw')`; tamanho_i = `w'_i × k`; **sobra = T − k·Σw' = T mod Σw'**. Exemplo do dono: 74, 1-2-3-3 → k = 8 → 8/16/24/24, sobra 2. ✔ Com 2-4-6-6 e 81: w' = 1-2-3-3, k = 9, sobra 0 (sem o mdc daria sobra 9 — por isso o mdc).
- Sem proporção (todos 0): segue a divisão por igual de hoje (sem sobra).
- Muda SÓ `_e1_destrinchar` (banco) ⇄ `destrincharGrade`/`distribuiTotal` (tela; `distribuiTotal` também é chamado por `ModeloDetailPanel.tsx` oculto — acompanha). **`_split_maior_resto`/`splitMaiorResto` ficam byte a byte iguais** (PA/PI, estoque, Direcionamento, `_e1_dist_refazer`, motor do Direcionamento seguem no maior resto).
- Quando derivar: igual ao §5.1.3 — só quando chega pç ou proporção DIFERENTE do gravado. Linha não tocada nunca é refeita (as 95 de hoje ficam como estão).

### 13.2 Confirmação e trava
- Colunas novas `sobra_confirmada_por uuid` / `sobra_confirmada_em timestamptz` em `modelo_grades` E `plan_tecido_variantes` (vaga sem card não tem `modelo_grades`); espelhadas pelo Salvar único como a grade. Criar card leva a confirmação da vaga.
- O RPC recebe a marca `_confirma_sobra` por cor; o servidor grava quem (auth.uid) e quando, e 1 linha em `audit_log` com ação própria **"confirmar sobra"** (cor, total, sobra) — achável por pessoa e período (demanda da Auditoria global).
- A confirmação vale só para aquele (total, proporção): mudou um dos dois, o servidor apaga a marca.
- **Trava** (substitui §5.1.6): aceita `total = Σ tamanhos` OU (`tamanhos = conta 13.1 (total, proporção)` E `0 < total − Σ < Σw'` E confirmação gravada). Grade à mão com total ≠ soma continua recusada ("não fecha").
- Nunca fica gravada sobra sem confirmação: o diálogo vem antes; Cancelar = nada é gravado.

### 13.3 Telas
- Mensagens por cor, uma por vez, nesta ordem: vermelho "não fecha" (à mão, total ≠ soma) > vermelho **"Sobram X peças pela proporção nesse total"** (antes de salvar) > cinza "Confirmado por <nome> em <data> · sobram X" (depois de salvar) > âmbar "fora da proporção". Grade confirmada é exatamente a proporção, então o âmbar nunca aparece junto.
- **Diálogo único por Salvar**, listando todas as cores com sobra (foto pela hierarquia modelo > croqui > desenho técnico > referência, nome, SKU, proporção, **total editável**, grade, mensagem). Editar o total refaz a grade ali mesmo; a cor que deixa de ter sobra sai da lista. Confirmar grava tudo; Cancelar não grava nada. Vale nos DOIS caminhos de Salvar: Sheet do Planejamento e Plan. Tecido (que também grava o card).
- Plan. Tecido: o pç continua sendo o total digitado; vermelho/confirmado no mesmo lugar do âmbar de hoje.

### 13.4 Quem lê 72 e quem lê 74 (decisão minha, para o dono conferir — §11)
- **Total da cor (74)**: necessidade/reserva de tecido, pedido (OC), custo previsto, kanban (grade preenchida), Exportar/Integração quando leem o total.
- **Tamanhos (72)**: tudo que é por tamanho — CAD/Explosão (grade planejada), SKU, corte, Direcionamento, insumo vinculado a um tamanho.
- O plano lista cada leitor com `ferramentas/mapa-impacto.py` e confirma o lado de cada um.

### 13.5 Correção única (§6) — DONO respondeu A (16/dez)
G1/G3 (≈ 75 linhas) têm de ser refeitas; **13 delas (9 cards) terminariam com sobra**. (A, recomendado) refazer essas 13 pelo maior resto, como hoje — total = soma, sem nada pendente, aparecem com o âmbar; (B) refazer pela conta nova — ficariam vermelhas "sobram X" esperando alguém abrir e confirmar, e a trava teria de aceitar sobra sem confirmação só para elas. **Decidido A:** as 13 ficam pelo maior resto (`_split_maior_resto` na correção, só para G1/G3 com sobra), total = soma, nada pendente. As 95 linhas já repartidas não são tocadas (Salvar nunca muda o que ninguém mudou); passam a mostrar o âmbar "fora da proporção".

### 13.6 Manual e verificação
Reescrever o Manual da E1 (sai "maior resto"/"total = soma" como regra única) incorporando todos os achados da revisão da T11 (Ruling 61). Debugger: diálogo (confirmar, cancelar, editar total até zerar a sobra, várias cores) nos dois caminhos de Salvar e a marca apagada ao mudar total/proporção. Repetir a T12 depois.

### 13.7 Quem colocou o total (pedido do dono 16/dez, depois da §13.5)
"Se tiver a auditoria de quem foi que colocou o número fora da proporção, deixe algo como 'pessoa, esta cor está com total que não se encaixa na proporção, sobrando x peças'."
- Colunas `grade_total_por uuid` / `grade_total_em timestamptz` em `modelo_grades` e `plan_tecido_variantes`, gravadas pelo SERVIDOR sempre que o total da cor muda (qualquer caminho de gravação; quem = auth.uid()). Linhas que já existem: preenchidas UMA vez pela migration a partir do `audit_log` (tabela `modelo_grades`, `registro_id` = card, chave "Grade v{n} …" com "para", o mais recente por cor); sem registro = vazio. Nome lido de `public.users` na tela.
- Quando o total **não se encaixa** na proporção (`T mod Σw' > 0`) e a cor NÃO tem sobra confirmada (ex.: as 95 cores com a sobra já repartida), o aviso âmbar vira: **"{nome}, esta cor está com total que não se encaixa na proporção, sobrando {x} peças."** (sem nome conhecido: "Esta cor está com total que não se encaixa na proporção, sobrando {x} peças."). Grade à mão cujo total se encaixa mas os tamanhos não seguem a proporção mantém o âmbar "fora da proporção".
- O vermelho antes de salvar (§13.3) continua "Sobram X peças pela proporção nesse total" (quem está editando é a própria pessoa).
