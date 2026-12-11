# DEPLOY DA FICHA TÉCNICA DA PEÇA COMPRADA — 11/dez (SÓ SITE: o banco NÃO muda)

Branch `fix/ficha-tecnica-igual-servicos` (worktree `ficha-tecnica-igual-servicos`). **Quem publica é o DONO** (nunca o agente). Portão da casa: **Prévia 5190** (local, nada em produção): você confere a ficha e decide se está boa; se pedir ajuste, o controlador faz, refaz o `./repin.sh` e avisa ANTES do passo 3. Pasta do kit: `savepoints/deploy-ficha-tecnica-2026-12-11/kit`. Roteiro curto no painel: `painel-roteiro.json`.

⚠️ **Este worktree AINDA NÃO TEM o arquivo `.env`** (conferido em 11/dez). O portão para com a mensagem do `cp`; o passo 3 abaixo já inclui a cópia (do `.env` do checkout principal, que é o de produção).

## O que sobe
- **Ficha Técnica e Ficha de Corte da peça COMPRADA** (revenda e importado). Antes a grade saía como "Variante 1, 2, 3" e sem Insumos nem Aviamentos. Agora:
  - a grade sai como **"N - cor base - cor apelido"** (o mesmo nome que a CQ e o Direcionamento já usam; sem cor nem apelido, só o número);
  - saem os **Insumos** e os **Aviamentos do cadastro do produto** (o BOM). Insumo = consumo × peças daquele insumo (2 casas, sem perda, como o recebimento da OC faz); aviamento = consumo × grade total (4 casas). **Antes do recebimento da OC** a quantidade vem da grade planejada; **depois do recebimento** vale a lista que já está no CAD (nunca soma as duas).
- **O Sheet do Planejamento (menu ⋯ › Ficha Técnica) passa a imprimir pela mesma rotina da ficha de PCP › Serviços**: espera as fotos carregarem (mínimo 400 ms, no máximo 4 s), faz **uma única** impressão, e as outras folhas que estiverem abertas na tela não saem junto. Se fechar o Sheet durante a espera, nenhuma folha em branco é impressa.
- Se alguma leitura da ficha falhar, a tela mostra **"Tentar de novo"** em vez de imprimir incompleto; depois que a leitura volta, a ficha **não imprime sozinha** (clique em imprimir de novo).
- **Produto interno (fabricado) não muda**: a ficha dele sai igual à de antes.
- **Os arquivos do site** (`src/`, `supabase/`, `package*.json`, configs de build, `public/`) que diferem do 57º (`4a975aa6`, Fotos por cor, já no ar) são **exatamente** os 4 da lista `EXPECT` do `pins.txt`: `PrintFicha.tsx`, `useFichaData.ts`, `ficha-comprado.ts` (novo) e `print.ts`.
- **Banco: NADA.** Sem migration, sem função nova, sem script de banco neste kit (nada de `/tmp/dburl.txt`, Passo 0, ida, volta ou backup). O portão **PROVA** isso pelo git: se QUALQUER arquivo de `supabase/` diferir do 57º, ele PARA ("esta entrega é só site").

## Ordem e horário
**Só o site.** Não precisa de horário calmo (nenhuma trava de tabela, nada em auth/storage). Quem estiver com o sistema aberto antes do deploy precisa **recarregar** (Cmd+Shift+R).

## O que o `pins.txt` fixa (e o `repin.sh`)
`SITE_REF` = o **último commit que tocou o código do site** (`764cf597`; não é o HEAD: o commit do kit e o commit só de testes `d3ac7b6d` não mexem no site) e `EXPECT` = a lista exata dos 4 arquivos do site além do 57º. **Não há `FILE` nem `FN`** (não existe migration). Se o código do site mudar depois da revisão (por exemplo, o revisor pedir um ajuste), o portão **para de propósito** com "rode ./repin.sh": só o **controlador** faz o ajuste, commita, roda o `./repin.sh` (não toca em banco nem na rede; exige árvore limpa nos caminhos do site), commita **só** o `pins.txt`, por caminho, e avisa você ANTES do passo 3.

## Passo a passo (scripts na pasta do kit)
1. **Prévia 5190** (portão; local — usa a cópia local do banco, nada vai para produção):
   ```
   "/Users/sunglee/PLM + Criação/banco-local/app-teste/subir-previa-ficha-5190.sh"
   ```
   Abra `http://localhost:5190`. O que olhar:
   - **TPSM0051** (peça comprada, na cópia local): Planejamento › abra o card › **⋯ › Ficha Técnica** → tem de mostrar **3 variantes com cor/apelido** ("1 - cor - apelido", "2 - …", "3 - …") e **3 insumos**. Se esse produto também estiver em PCP › Serviços, a ficha de lá é a mesma.
   - Um produto **interno**, como **OPVC1613**: a ficha tem de sair **igual a antes** (nada mudou).
   - Imprimir: a janela de impressão abre **uma vez só**, com as fotos.
   Se pedir ajuste: o controlador corrige, faz o `./repin.sh` e avisa antes do passo 3.
2. **Feche a prévia** (o build e a prévia mexem no mesmo `src/routeTree.gen.ts`):
   ```
   "/Users/sunglee/PLM + Criação/banco-local/app-teste/descer-previa-5190.sh"
   ```
   (a prévia roda em segundo plano, não há terminal para fechar; se não estiver rodando, o script diz isso e tudo bem; não use `kill`). Se ela ainda estiver aberta o portão só avisa; ele não a derruba.
3. **Portão do site** (não publica):
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/savepoints/deploy-ficha-tecnica-2026-12-11/kit"
   [ -f ../../../.env ] || cp "/Users/sunglee/PLM + Criação/plm-pcp/.env" "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/.env"
   chmod 600 "/Users/sunglee/PLM + Criação/plm-pcp/.env" "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ficha-tecnica-igual-servicos/.env"
   ./portao-site.sh
   ```
   Ele confere: branch, árvore limpa, código = o revisado, o 57º contido, `EXPECT` = diff, **nada em `supabase/`**, `.env` com o host de produção `ruinwcuabilumcspeyjk` (sem imprimir segredo), build limpo, site idêntico ao commit depois do build, Worker `sistrama`, host de produção no bundle, tamanho do Worker e `wrangler deploy --dry-run` (**não publica**). Esperado ≈ **2532 KiB gzip** (o 57º no ar mediu 2532; medido em 11/dez); **PARA se passar de 2900** (limite do plano: 3072). O `.env` de produção tem de ser o único arquivo de ambiente: o portão **recusa** `.env.local`, `.env.production`, `.env.production.local`, qualquer `VITE_SUPABASE_*` (ou `SUPABASE_URL`) exportada no terminal, mesmo vazia, e `CLOUDFLARE_ENV` exportada (o script lista só os NOMES, nunca os valores); depois do build **recusa** um bundle que cite o banco local (`127.0.0.1:54…`/`localhost:54…`). Termina com **"Portão OK. NADA foi publicado."**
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
6. **Conferir na tela (Cmd+Shift+R; abas abertas antes precisam recarregar):** em produção, abra a **TPSM0059** › Sheet › **⋯ › Ficha Técnica** → **3 variantes "N - cor - apelido"** e os **7 insumos**. (Só olhar a ficha: ela não grava nada.)

## Volta: SÓ o site (nada de banco)
Painel Cloudflare (Workers › sistrama › Deployments): volte ao Version ID do 57º `3e31425a-85c7-4b1c-aec3-f037d5950b3f`, **ou** pelo terminal: `npx wrangler rollback 3e31425a-85c7-4b1c-aec3-f037d5950b3f --name sistrama`. **Não há banco a desfazer**: nenhuma migration entrou, nada foi gravado por esta entrega (a ficha só lê).

## Avisos ao dono
- Quem estiver com o sistema aberto antes do deploy precisa **recarregar** (Cmd+Shift+R).
- O `.env` (o do projeto principal e o do worktree) tem a chave de serviço do Supabase e a URL do banco com a senha: mantenha `chmod 600` (o portão avisa, sem bloquear, se a permissão estiver aberta). O build também grava `dist/server/.dev.vars` (cópia do `.env`); o portão já fecha a permissão dele.
- **Este kit não usa o banco**: não precisa de `/tmp/dburl.txt` nem de backup novo. Mesmo assim **não apague** `/tmp/dburl.txt` nem os `~/backup-*` por causa deste deploy: ainda há deploys na fila que os usam.
- **Peça comprada ANTES do recebimento da OC:** a ficha usa a grade **planejada**; assim que a OC é recebida e o CAD ganha a lista de insumos, vale a do CAD. É o comportamento esperado, não um defeito.
- O ajuste da impressão (`printWithImages` + `PrintFicha`) vale também para a ficha da **lista de PCP › Serviços**, que usa o mesmo componente: se algo parecer estranho na impressão de lá, avise.

## Provas feitas (11/dez, sem tocar em produção)
`bash -n` nos 3 scripts; `./repin.sh` (SITE_REF `764cf597`, 4 `EXPECT`; segunda rodada = "já está atualizado"). Portão com **testes de recusa** (todos pararam com `PARE` antes de qualquer build): sem `.env` (mostra o `cp`), `pins.txt` ausente, com linha `FILE`, sem um `EXPECT`, `SITE_REF` antigo, inexistente; `.env.local` presente; `VITE_SUPABASE_URL` exportada (vazia); `CLOUDFLARE_ENV=staging`; `.env` sem o host de produção; e `supabase/` diferente do 57º (simulado com uma base mais antiga). **Simulação completa do portão** com um `.env` de MENTIRA (só o host de produção e a chave "placeholder"; nunca a chave real), até o `wrangler deploy --dry-run`: build ok, "site idêntico ao commit revisado", Worker `sistrama`, host de produção no bundle, sem banco local no bundle, **Worker 2532 KiB** (estimativa do script; o wrangler mediu **gzip 2532.83 KiB**, limite 3072), dry-run ok, **nada publicado**; o `.env` de mentira e o `dist/` foram apagados em seguida (e `src/` ficou sem nenhuma diferença contra o HEAD).

## Onde este kit foge do molde (Fotos por cor)
Sem banco: não existem `passo0`, `ida`, `volta`, `backup`, `smoke`, SQL, `db_init`/URL do banco, linhas `FILE`/`FN` no `pins.txt` nem `confere_migrations_do_diff`; no lugar dele entra **`confere_sem_banco`** (nenhum arquivo de `supabase/` pode diferir do 57º) e `pins_ok` **recusa** linha `FILE`/`FN` (um `pins.txt` do molde não passa). `BASE57`/`VERSAO_57` no lugar de `BASE56`/`VERSAO_56`; o portão tem 4 etapas (sem a do banco). A conferência da versão ativa agora é um comando (`wrangler deployments status`) e a volta tem também `wrangler rollback`. A conferência do git (`confere_git`) mora no `lib-kit.sh` e o `repin.sh` ainda recusa se não houver commit do site depois do 57º. `node_modules` aqui é uma pasta real (no molde era um link para outro worktree; a função que avisa disso foi mantida).
