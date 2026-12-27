# Relatório — Tarefa 13: regras, Manual e .gitignore

Executor: Sonnet 5.5, 27/dez. Status: **DONE** (2 observações para o coordenador, abaixo). Commit: `556834db` (`docs(seg-b): regras, Manual e gitignore`); este relatório no commit seguinte. As 3 notas da Tarefa 8 enviadas pelo coordenador no meio da tarefa (chave sem `_down_drop`; `s5_privilegios_down` e S3d recusam com a chave viva; aba antiga deixa produto sem card) entraram em `deploys-e-volta.md` e `seguranca.md`.

## O que entrou em cada arquivo
**docs/regras**
- `seguranca.md`: frase de `modelo_servico_mo` corrigida (tabela FECHADA: RLS ligada, zero policies, medido na cópia local; "produção a confirmar no Passo 0"); no bullet "Custo/preço é ESCONDIDO" entrou o tamanho medido do D1 A (24 tabelas, 50 colunas, `parcelas` legível sem a página Financeiro, coberto por D2 A, decisão mantida). Seção nova "Revisão de segurança, parte (b)": admin lendo `audit_log` não é furo; tabela de backup nasce com RLS e sem grants + Passo 0 lista tabela sem RLS; FK de card/produto para cadastro com checagem de loja (6 tabelas, 40 pares, 12 gatilhos, catraca, lista congelada = dívida da faxina; as 3 funções que leem cadastro filtram a loja); vínculo produto ↔ card só por RPC + a chave 999890 (sem `_down_drop`, último passo da ida, primeiro da volta, S5/S3d recusam, aba antiga); `cards_com_oc` sem portão de página/módulo; canais do Realtime só pelo montador, presença privada, dados públicos de propósito, "Allow public access" LIGADO, P8 não provado; os 3 resíduos aceitos; o que não se exclui.
- `auditoria.md`: "Limite conhecido" virou "NÃO é limite nem furo" (mesmo dado que a RPC entrega ao admin).
- `colaboracao-e-carga.md`: a menção a `colab:<tela>:<id>` aponta para a seção nova "Presença e canais do Realtime": tópico `t:<loja>:<canal>` e montador único, anti-drift, 2 canais no `useColabRegistro`, nome pelo banco (`colab_nomes`, "Alguém"), resíduo da mesma loja, "Allow public access", o que P1…P7 mediram, P8 não provado, P1c (~6 s com token só por callback).
- `produto-acabado-importado.md`: bullet "Criação do produto pelo Salvar do card" reescrito (uma chamada, sem exclusão compensatória). Seção nova: criar e ligar (`criar_produto_no_card`, ordem das recusas, Auditoria, núcleo sem `_obrig_*`), `vinculo_origem_interno`, `loja_diferente`, `oc_card_interno` (+ R-8, FOR SHARE, 40P01), produto com grade real não se exclui (999807, resíduo M-5, `excluir_cad` apaga o CQ confirmado = pré-existente), tecido em OC fora da trava de excluir card.
- `lacrado.md`: ordem dos motivos ganha a OC; seção nova "Card com produto em pedido de compra não se exclui" (decisão do dono, gatilho e ordem, `42501 card_com_oc`, cascata R-2, tecido fora, nota corrigida sobre `_grade_comprado_vinculo_trava`).
- `planejamento-sheet.md`: seção nova com a frase do dono, onde aparece, ordem dos motivos, lote, `useCardsComOc` (blocos de 1.000, uma leitura no Plan. Tecido).
- `cadastro-e-importar.md`: seção nova "Id de cadastro de outra loja é recusado" (`loja_diferente`, qualquer caminho; 999802 filtra a loja em markup/REF/sigla).
- `deploys-e-volta.md`: seção nova "parte (b): regras de volta": volta LIFO, FREIO e `_down_drop`, guarda `segb804_chave_viva` (M-2), LIFO cruzado dos `_down_drop` (807/804 antes da 999710), lista de conferência dos `_down`/idas antigos que recusam com a 999802 viva (`20261027130000_down`, `20261027140000_down`; refazer a ida de `20261019300000`, `20261201110000` e `999700` só com a 999802 desfeita; md5 antes/depois), notas da chave e do Realtime. **A seção do kit (ida, Passo 0, conferências) ficou para a T14.**

**Manual**
- `colaboracao.ts`: 2 itens na lista de "Quem está editando o quê" (só aparece gente da própria loja; o nome é o do cadastro, "Alguém" se não achar). Sem seção nova (o teste `manual-colaboracao` fixa as 3 ids).
- `criacao.ts`: Planejamento › Ações › "Excluir" ganhou card com produto em pedido de compra (frase da tela, encomendado e recebido, administrador também, como tirar o produto da OC, lote, Plan. Tecido, "Conferindo os pedidos de compra…"); Produto Acabado e Importado (`grade_com_oc`) ganharam card Interno não entra em pedido e produto com grade real não se exclui; o bullet do produto criado pelo Salvar do card foi reescrito (**a frase antiga "a tela exclui sozinha o produto recém-criado" ficou falsa com a T7**).

**Fora da lista do brief (declarado)**: `tests/unit/manual-e2-grade.test.ts` (as 2 asserções da exclusão sozinha viraram "criado já ligado ao card, numa operação só / nada é criado / não sobra produto solto sem card" + `not.toMatch(/exclui sozinha/)`); necessário porque o Manual mudou.

**Código (só comentário):** `src/hooks/useColabRegistro.ts` (cabeçalho: dados públicos, a presença recusada não derruba o aviso) e `src/lib/realtime/topico.ts` (a RLS filtra os eventos, EXCETO o DELETE, que chega só com o id).

**.gitignore:** `.env.*` + `!.env.example`. `git check-ignore -v .env.staging .env.test` = ignorados (linha do `.env.*`); `.env.example` não é ignorado e segue em `git ls-files`.

**Teste novo:** `tests/unit/manual-seguranca-b.test.ts` (10 casos): presença só da própria loja; as 3 seções do Guia geral intactas; excluir card com OC (usa `textoCardComOc("X")` da tela, encomendado/recebido, administrador, Tirar da OC / Desvincular OC, lote, Plan. Tecido, os 2 avisos de conferência); card Interno (`TEXTO_OC_CARD_INTERNO`) e grade real (`TEXTO_PRODUTO_COM_GRADE_REAL`) em PA e PI; produto criado já ligado; todos sem termo de programação (mesma lista `JARGAO` dos outros testes, mais 3 códigos).

## Testes (DATABASE_URL da cópia local, caminhos literais)
- `manual-seguranca-b` + `manual-e2-grade` + `manual-colaboracao` + `manual-estrutura` + `manual-lacrado-trava-grade` + `realtime-topico` + `realtime-canais-drift` + `colab-hooks-canal-privado`: 8 arquivos, 131/131.
- Todos os `tests/unit/manual-*.test.ts` + todo teste que importa o conteúdo do Manual (22 arquivos): 532/532.
- `npm run build`: `✓ built in 32.54s`. `npx tsc --noEmit | grep TS2304`: vazio.
- Não existe teste anti-drift dos arquivos de `docs/regras` (só o `mural-dados-hook.test.ts` cita o caminho, sem checar texto).

## Observações
1. O cabeçalho da `20261231999807_seg_b_produto_grade_real.sql` ainda cita a chave pelo nome antigo `999809` (a real é `999890`); está modificada por outro agente e fora da T13 (não toquei).
2. `docs/regras/produto-acabado-importado.md` (33 KB), `planejamento-sheet.md` (33 KB) e `deploys-e-volta.md` (43 KB) seguem grandes; só acrescentei seções curtas no fim, sem mexer no resto.

## Para a Tarefa 14
- Seção do kit em `deploys-e-volta.md`: ida (`… 999760 → ACERTO → 999800 → 999801 → 999802 → 999803 → 999804 → 999805 → 999807 → (e) → SITE → conferências → 999890`), Passo 0, conferências, "Allow public access" e a repetição da P2b no ar. As regras de volta já estão na seção que escrevi (a T14 pode juntar as duas).
- Roteiro da prévia: P1c no navegador (o 1º carregamento depois do login não deve dar `CHANNEL_ERROR` de presença); pergunta opcional ao dono sobre tecido em OC fora da trava; avisar o dono dos resíduos (nome falso na mesma loja, DELETE do Realtime, custo ao vivo na mesma loja, `excluir_cad` apaga o CQ confirmado).
