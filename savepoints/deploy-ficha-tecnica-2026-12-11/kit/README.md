# DEPLOY DA FICHA TÉCNICA (peça comprada + imprimir antes da Explosão) — 58º, 11/dez (SÓ SITE: o banco NÃO muda)

> **As 2 partes sobem JUNTAS** (decisão do dono 11/12, "os dois juntos"): Parte 1 = peça comprada; Parte 2 = imprimir no Sheet antes de "Enviar à Explosão" + "Qtd a Enviar" = 0 antes da Explosão. Pinos refeitos no código final: **SITE_REF `dbc6892a`, 25 `EXPECT`** (14 de `src/` + 11 de testes).

Branch `fix/ficha-tecnica-igual-servicos` (worktree `ficha-tecnica-igual-servicos`). **Quem publica é o DONO** (nunca o agente). Portão da casa: **Prévia 5190** (local, nada em produção): você confere a ficha e decide se está boa; se pedir ajuste, o controlador faz, refaz o `./repin.sh` e avisa ANTES do passo 3. Pasta do kit: `savepoints/deploy-ficha-tecnica-2026-12-11/kit`. Roteiro curto no painel: `painel-roteiro.json`.

⚠️ **Dois preparos do passo 3** (o portão PARA, sem estragar nada, se você esquecer): (1) este worktree **AINDA NÃO TEM o arquivo `.env`** (conferido em 11/dez) — o passo 3 já traz a cópia do `.env` do checkout principal; (2) a worktree tem de estar **LIMPA** — hoje existe 1 arquivo solto, `diag-ficha-TPSM0059.sql` (consulta de diagnóstico, não é do projeto): **mova-o para fora da worktree** (comando no passo 3).

## O que sobe
- **Ficha Técnica e Ficha de Corte da peça COMPRADA** (revenda e importado). Antes a grade saía como "Variante 1, 2, 3" e sem Insumos nem Aviamentos. Agora:
  - a grade sai como **"N - cor base - cor apelido"** (o mesmo nome que a CQ e o Direcionamento já usam; sem cor nem apelido, só o número);
  - saem os **Insumos** e os **Aviamentos do cadastro do produto** (o BOM). Insumo = consumo × peças daquele insumo (2 casas, sem perda, como o recebimento da OC faz); aviamento = consumo × grade total (4 casas). **Antes do recebimento da OC** a quantidade vem da grade planejada; **depois do recebimento** vale a lista que já está no CAD (nunca soma as duas).
- **O Sheet do Planejamento (menu ⋯ › Ficha Técnica) passa a imprimir pela mesma rotina da ficha de PCP › Serviços**: espera as fotos carregarem (mínimo 400 ms, no máximo 4 s), faz **uma única** impressão, e as outras folhas que estiverem abertas na tela não saem junto. Se fechar o Sheet durante a espera, nenhuma folha em branco é impressa.
- Se alguma leitura da ficha falhar, a tela mostra **"Tentar de novo"** em vez de imprimir incompleto; depois que a leitura volta, a ficha **não imprime sozinha** (clique em imprimir de novo).
- **O botão "Ficha Técnica" do detalhe de PCP › Serviços** passa a esperar a mesma ficha carregada (fica "Carregando os dados da ficha…" até tudo chegar) — nunca imprime pela metade.
- **Parte 2 — imprimir ANTES de "Enviar à Explosão"** (Sheet › ⋯ › Ficha Técnica):
  - o item vale para **todo card já salvo** (card novo, ainda não salvo, continua sem o item); para card ainda não enviado, a ficha só carrega no 1º clique (abrir o Sheet não fica mais pesado) e imprime **uma vez** quando os dados chegam;
  - **sem CAD**, a ficha vem do cadastro do produto: interno = cores do Tecido 1 ("N - cor - apelido"), tecidos/forros/entretelas com consumo, aviamentos e insumos com a planejada calculada como o Salvar grava no CAD; colunas de corte (Metr. Plan., Qtd Folhas, Tam. Folha, Metr. a Enviar) saem "—";
  - **"Qtd a Enviar" = 0 enquanto o card não foi enviado à Explosão** (decisão do dono): vale para linha que vem do cadastro do produto (sem CAD, ou peça comprada com listas do CAD vazias, como a TPSM0059) e para card interno com CAD criado pelo Salvar e ainda não enviado (nem cortado). Planejada continua calculada. Peça comprada COM CAD (nasce do recebimento da OC) e card já enviado: o "a enviar" gravado, sem mudança;
  - com **alteração não salva** (inclusive BOM e o pré-preenchimento do Tecido Planejado), antes da Explosão o clique **não imprime** e avisa "Salve o card antes de imprimir — a ficha usa o que está salvo.";
  - a impressão **espera a releitura** (salvar e clicar logo em seguida imprime o dado novo, uma vez) — vale também para a lista de PCP › Serviços (muda só o momento, não o documento).
- **Produto interno já enviado à Explosão não muda**: a ficha dele sai igual à de antes (conferido na prévia: texto, HTML e PDF idênticos aos de antes da correção) e não faz nenhuma consulta nova.
- **O que difere do 57º** (`4a975aa6`, Fotos por cor, já no ar): o pino cobre a **ÁRVORE INTEIRA** do projeto — tudo, **menos** `savepoints/`, `docs/` e `.superpowers/` — e ela difere do 57º **exatamente** nos 25 arquivos da lista `EXPECT` do `pins.txt`: os 14 de `src/` que sobem para o site (Sheet: `PlanejamentoDetail.tsx`, `MenuMaisAcoes.tsx`, `useFichaTecnica.ts`, `useFichaTecnicaDoSheet.ts` novo, `usePlanejamentoSave.ts`; ficha: `FichaTecnica.tsx`, `PrintFicha.tsx`, `BotaoFichaTecnica.tsx`, `CadFichaCorte.tsx`, `useFichaData.ts`, `ficha-antes-explosao.ts` novo, `ficha-comprado.ts` novo, `print.ts`; e `pcp.servicos.$modeloId.tsx`) e 11 arquivos de teste (`tests/unit/…`; não sobem, mas ficam no pino de propósito: qualquer arquivo da árvore que mude depois da revisão — inclusive `.npmrc`, `patches/`, `scripts/`, `index.html`, `*.config.*`, que afetam o build — faz o portão parar).
- **Banco: NADA.** Sem migration, sem função nova, sem script de banco neste kit (nada de `/tmp/dburl.txt`, Passo 0, ida, volta ou backup). O portão **PROVA** isso pelo git: se QUALQUER arquivo de `supabase/` diferir do 57º, ele PARA ("esta entrega é só site").

## Ordem e horário
**Só o site.** Não precisa de horário calmo (nenhuma trava de tabela, nada em auth/storage). Quem estiver com o sistema aberto antes do deploy precisa **recarregar** (Cmd+Shift+R).

## O que o `pins.txt` fixa (e o `repin.sh`)
`SITE_REF` = o **último commit que tocou a árvore** fora de `savepoints/`, `docs/` e `.superpowers/` (hoje `dbc6892a`, o último commit de código da Parte 2, depois da revisão e da re-revisão). O commit do kit só mexe em `savepoints/`, então não muda o `SITE_REF`. `EXPECT` = a lista exata dos 25 arquivos acima. **Não há `FILE` nem `FN`** (não existe migration). Se qualquer arquivo da árvore mudar depois da revisão (por exemplo, o revisor pedir um ajuste), o portão **para de propósito** com "rode ./repin.sh": só o **controlador** faz o ajuste, commita, roda o `./repin.sh` (não toca em banco nem na rede; exige que não haja arquivo **versionado** modificado) e commita **só** o `pins.txt`, por caminho; depois avisa você ANTES do passo 3.

## Passo a passo (scripts na pasta do kit)
1. **Prévia 5190** (portão; local — usa a cópia local do banco, nada vai para produção):
   ```
   "/Users/sunglee/PLM + Criação/banco-local/app-teste/subir-previa-ficha-5190.sh"
   ```
   Abra `http://localhost:5190`. O que olhar:
   - **TPSM0051** (peça comprada, na cópia local): Planejamento › abra o card › **⋯ › Ficha Técnica** → tem de mostrar **3 variantes com cor/apelido** ("1 - cor - apelido", "2 - …", "3 - …") e **3 insumos**, com **"Qtd a Enviar" 0** nos que vêm do cadastro. Se esse produto também estiver em PCP › Serviços, a ficha de lá é a mesma.
   - Um card **interno ainda NÃO enviado à Explosão** (na cópia: LADY, ALBA, CELESTE ou SUELEN, sem CAD; ANDREZA, com CAD): **⋯ › Ficha Técnica** agora fica liberado; a ficha sai com as cores, tecidos, aviamentos e insumos, **"Qtd a Enviar" 0**. Mude um campo sem salvar e clique: tem de aparecer "Salve o card antes de imprimir" e não imprimir.
   - Um produto **interno já enviado**, como **OPVC1613**: a ficha tem de sair **igual a antes** (nada mudou).
   - Imprimir: a janela de impressão abre **uma vez só**, com as fotos.
   Se pedir ajuste: o controlador corrige, faz o `./repin.sh` e avisa antes do passo 3.
2. **Feche a prévia** (o build e a prévia mexem no mesmo `src/routeTree.gen.ts`):
   ```
   "/Users/sunglee/PLM + Criação/banco-local/app-teste/descer-previa-5190.sh"
   ```
   (a prévia roda em segundo plano, não há terminal para fechar; se não estiver rodando, o script diz isso e tudo bem; não use `kill`). Se ela ainda estiver aberta o portão só avisa; ele não a derruba.
3. **Portão do site** (não publica). Preparos + portão:
   ```
   mv "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/diag-ficha-TPSM0059.sql" ~/
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/savepoints/deploy-ficha-tecnica-2026-12-11/kit"
   [ -f ../../../.env ] || cp "/Users/sunglee/PLM + Criação/plm-pcp/.env" "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/.env"
   chmod 600 "/Users/sunglee/PLM + Criação/plm-pcp/.env" "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/.env"
   ./portao-site.sh
   ```
   (O `mv` é só para o arquivo solto `diag-ficha-TPSM0059.sql`; se o portão listar OUTRO arquivo "??" ou "M", não mova nem commite: cole a lista para o controlador.) O portão confere: branch; **árvore inteira limpa** (nada novo nem alterado fora de `savepoints/`, `docs/`, `.superpowers/`; o `src/routeTree.gen.ts`, que o build regera, não conta); código = o revisado; o 57º contido; `EXPECT` = diff; **nada em `supabase/`**; no `.env`, o valor **EFETIVO** (a **última** atribuição) de `VITE_SUPABASE_URL` tem de ser **exatamente** `https://ruinwcuabilumcspeyjk.supabase.co` (o host em comentário, em outra variável ou antes de uma 2ª atribuição que vence não vale; sem imprimir segredo); build limpo; árvore **ainda** limpa depois do build; Worker `sistrama`; o bundle do cliente leva o host de produção e **NENHUM outro** `https://<ref>.supabase.co` (cliente e servidor), nem banco local (`127.0.0.1:54…`/`localhost:54…`); tamanho do Worker; e `wrangler deploy --dry-run` (**não publica**). Esperado ≈ **2532 KiB gzip** (o 57º no ar mediu 2532; medido em 11/dez); **PARA se passar de 2900** (limite do plano: 3072). O `.env` de produção tem de ser o único arquivo de ambiente: o portão **recusa** `.env.local`, `.env.production`, `.env.production.local`, qualquer `VITE_SUPABASE_*` (ou `SUPABASE_URL`) exportada no terminal, mesmo vazia, e `CLOUDFLARE_ENV` exportada (o script lista só os NOMES, nunca os valores). Termina com **"Portão OK. NADA foi publicado."**
4. **Antes de publicar — confira a versão ATIVA no Cloudflare** (o portão não consegue ver isso daqui):
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos" && npx wrangler deployments status --name sistrama
   ```
   Tem de mostrar a linha **`(100%) 3e31425a-85c7-4b1c-aec3-f037d5950b3f`** (o 57º, Fotos por cor). **Se mostrar OUTRA versão (ou mais de uma), PARE e avise:** houve deploy depois do 57º e este site o desfaria.
5. **Publicar (só o dono):**
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos" && npx wrangler deploy
   ```
   Anote o **Version ID NOVO** e o de volta (57º): `3e31425a-85c7-4b1c-aec3-f037d5950b3f`. Não rode outro `npm run build` entre o portão e o deploy (o `wrangler deploy` publica a pasta `dist/` que o portão acabou de gerar); se rodar, refaça o portão.
6. **Conferir na tela (Cmd+Shift+R; abas abertas antes precisam recarregar):** em produção, abra a **TPSM0059** › Sheet › **⋯ › Ficha Técnica** → **3 variantes "N - cor - apelido"** e os **7 insumos**, com **"Qtd a Enviar" 0** (ainda não passou pela Explosão). Depois abra um card **interno ainda não enviado à Explosão** e confira que **⋯ › Ficha Técnica** imprime (cores, tecidos, insumos; "Qtd a Enviar" 0). (Só olhar a ficha: ela não grava nada.)

## Volta: SÓ o site (nada de banco)
Painel Cloudflare (Workers › sistrama › Deployments): volte ao Version ID do 57º `3e31425a-85c7-4b1c-aec3-f037d5950b3f`, **ou** pelo terminal: `npx wrangler rollback 3e31425a-85c7-4b1c-aec3-f037d5950b3f --name sistrama`. **Não há banco a desfazer**: nenhuma migration entrou, nada foi gravado por esta entrega (a ficha só lê).

## Avisos ao dono
- Quem estiver com o sistema aberto antes do deploy precisa **recarregar** (Cmd+Shift+R).
- O `.env` (o do projeto principal e o do worktree) tem a chave de serviço do Supabase e a URL do banco com a senha: mantenha `chmod 600` (o portão avisa, sem bloquear, se a permissão estiver aberta). O build também grava `dist/server/.dev.vars` (cópia do `.env`); o portão já fecha a permissão dele.
- **Este kit não usa o banco**: não precisa de `/tmp/dburl.txt` nem de backup novo. Mesmo assim **não apague** `/tmp/dburl.txt` nem os `~/backup-*` por causa deste deploy: ainda há deploys na fila que os usam.
- **Peça comprada ANTES do recebimento da OC:** a ficha usa a grade **planejada**; assim que a OC é recebida e o CAD ganha a lista de insumos, vale a do CAD. É o comportamento esperado, não um defeito.
- O ajuste da impressão (`printWithImages` + `PrintFicha`) vale também para a ficha da **lista de PCP › Serviços**, que usa o mesmo componente: se algo parecer estranho na impressão de lá, avise.

## Provas feitas (11/dez, sem tocar em produção)
**Parte 2:** revisão (0 graves, 2 importantes corrigidos) + re-revisão (aprovado, 1 pequeno corrigido); 9003 testes unitários com as mesmas 26 falhas antigas (nenhuma nova), `tsc` e build ok; QA na prévia 5190 (`scratchpad/qa-ficha/qa-report2.md`): interno sem CAD (4 cards), interno com CAD não enviado (2), imprimir → enviar à Explosão → imprimir (muda só o "a enviar"), alteração não salva, TPSM0051/52 Sheet = Serviços, OPVC1613/OPVL1530 idênticos aos de antes, nenhuma consulta nova em card já enviado — tudo PASSOU; não verificável na cópia: card interno devolvido depois de cortado, entretela, pré-preenchimento do Tecido Planejado (cobertos por teste unitário). `./repin.sh` no código final: SITE_REF `dbc6892a`, 25 `EXPECT`.
`bash -n` nos 3 scripts; `./repin.sh` (na montagem: SITE_REF `d3ac7b6d`, 8 `EXPECT`; depois das 2 rodadas de ajuste da revisão: `74fb4b9a`, 12 `EXPECT`; segunda rodada = "já está atualizado"; avisa dos arquivos não versionados). Portão com **testes de recusa** (todos pararam com `PARE` antes de qualquer build): sem `.env` (mostra o `cp`), `pins.txt` ausente, com linha `FILE`, sem um `EXPECT`, `SITE_REF` antigo/inexistente; **árvore suja** (arquivo solto na raiz, `.npmrc` novo — o furo da lista de caminhos —, o próprio `diag-ficha-TPSM0059.sql`; e arquivo novo em `savepoints/`, `docs/`, `.superpowers/` NÃO conta); **`.npmrc` commitado depois do `SITE_REF`** numa cópia isolada (o portão para); `.env.local` presente; `VITE_SUPABASE_URL` exportada (vazia); `CLOUDFLARE_ENV=staging`; `.env` sem o host de produção; e `supabase/` diferente do 57º. **A checagem do `.env` foi testada com 20 formas de arquivo** (valor simples/entre aspas/`export`/com espaços/CRLF/comentário na linha, última atribuição vencendo para os 2 lados, host de produção só em comentário ou em outra variável, sem a variável, vazia, barra no fim, prefixo/sufixo enganoso, formato estranho sem vazar o valor) e **a do bundle** (outro host só no `.js`/`.mjs`/`.html`/… → PARA). **Simulação completa do portão** com um `.env` de MENTIRA (só o host de produção e a chave "placeholder"; nunca a chave real), até o `wrangler deploy --dry-run`: build ok, "árvore idêntica ao commit revisado depois do build", Worker `sistrama`, host de produção no bundle e nenhum outro host Supabase (cliente e servidor), sem banco local no bundle, **Worker 2532 KiB** (estimativa do script; o wrangler mediu **gzip 2532.83 KiB**, limite 3072), dry-run ok, **nada publicado**; o `.env` de mentira e o `dist/` foram apagados em seguida (e `src/` ficou sem nenhuma diferença contra o HEAD).

## Onde este kit foge do molde (Fotos por cor)
Sem banco: não existem `passo0`, `ida`, `volta`, `backup`, `smoke`, SQL, `db_init`/URL do banco, linhas `FILE`/`FN` no `pins.txt` nem `confere_migrations_do_diff`; no lugar dele entra **`confere_sem_banco`** (nenhum arquivo de `supabase/` pode diferir do 57º) e `pins_ok` **recusa** linha `FILE`/`FN`. `BASE57`/`VERSAO_57` no lugar de `BASE56`/`VERSAO_56`; o portão tem 4 etapas (sem a do banco). **O pino é a árvore inteira** (menos `savepoints/`, `docs/`, `.superpowers/`), não a lista `SITE_PATHS` do molde. **O `.env` é conferido pelo VALOR efetivo de `VITE_SUPABASE_URL`** (o molde só procurava o host em qualquer lugar do arquivo), e o bundle é conferido contra **qualquer outro host** `https://<ref>.supabase.co`, não só contra banco local. A conferência da versão ativa agora é um comando (`wrangler deployments status`) e a volta tem também `wrangler rollback`. A conferência do git (`confere_git`) mora no `lib-kit.sh` e o `repin.sh` recusa se não houver commit da árvore depois do 57º. `node_modules` aqui é uma pasta real (no molde era um link para outro worktree; a função que avisa disso foi mantida).
