# Mural em Estilo & Engenharia — documento de desenho

**Data:** 21/dez/2026 · **Pedido do dono:** 16/dez (antecipado em 21/dez para logo depois do Deploy D) · **Pasta:** `plm-pcp/.claude/worktrees/mural` (branch `mural/integra`, nasce do código no ar = Deploy D `0964ce7a`)
**Mockup aprovado nas conversas:** claude.ai/artifact/5tRNLZbuEAompJp6QBoL7D (abas Quadro e Aprovações) · referências visuais: `PLM + Criação/referencias/mural-estilo-engenharia/` (5 imagens)
**Situação:** PRONTO para o dono aprovar (revisão de construtor feita em 21/dez; perguntas 1–8 respondidas; decisões minhas marcadas [Claude]). Marcação: **[dono]** = decidido pelo dono; **[Claude]** = decisão minha, o dono pode corrigir; **[construtor]** = fica a critério de quem construir.

---

## 1. Para que serve (o porquê)

A equipe de Estilo trabalha de forma visual: no físico, monta um mural na parede com as peças de cada coleção, agrupadas por lançamento e tecido, com fotos de referência em cima e post-its de anotação. O Mural traz isso para o sistema **sem trabalho duplicado**: ele se monta sozinho a partir dos cards que já existem no Planejamento de Produto, e guarda um lugar (vaga) para as peças que ainda vão nascer. **[dono]**

Sucesso = a equipe de Estilo abre o Mural e enxerga a coleção como enxergaria na parede, aproxima e afasta, anota, e pede troca de lançamento de uma peça sem precisar abrir o card.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos**
1. Quadro automático por coleção: coleção › subcoleção (com mês) › Lançamento › Novidades (versão 1) e Repetições (versão 2+) › fila por tecido. **[dono]**
2. Zoom, arrastar a vista e adesivos de anotação, como no físico. **[dono]**
3. Vagas para peças que ainda não existem; clicar cria o card. **[dono]**
4. Pedido de troca de lançamento (inclusive para outra subcoleção ou outra coleção) com aprovação das estilistas. **[dono]**
5. Presença ao vivo: seta + nome de quem está no quadro. Construída reutilizável, porque o dono quer isso no sistema todo no futuro; o Mural é a referência. **[dono]**

**Não-objetivos (agora)**
- "Releitura" como 3º grupo: fica de fora até o dono definir o que é. **[dono]**
- Presença com seta nas outras telas (só deixar o componente pronto para reuso).
- "Entrega das fichas" e "Lacre das peças" por lançamento (aparecem na foto de referência; não existem no banco). **[Claude]**
- Amostra de cor do tecido na cabeça da fila. **[Claude]**
- Editar campos do card pelo Mural (nome, preço, grade etc.): isso continua no Sheet do Planejamento. O Mural só lê o card, cria card pela vaga e pede troca de lançamento. **[Claude]**

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Quadro que bagunça: o dono decidiu que **o quadro se arruma sozinho**; a única mudança de lugar de uma peça é a troca de lançamento, com aprovação. Não existe arrastar peça para qualquer lugar. **[dono]** **Ajuste do dono na prévia (21/dez):** arrastar a PEÇA é o jeito natural de pedir a troca: segurar a peça e soltá-la sobre OUTRO bloco de lançamento abre o pedido de troca já com esse destino (motivo + Enviar), que vai para aprovação; a peça não muda de lugar até aprovar (fica com a borda vermelha). Soltar no mesmo lançamento, em área vazia ou fora do quadro não faz nada; arrastar o FUNDO continua movendo o quadro. Peça lacrada ou lançada não sai do lugar (aviso). O botão "Mover para outro lançamento" do painel da peça continua. **[Claude, a confirmar no teste da Parte 3]**
- Sair da página sem consentimento (por exemplo, criar o card e já pular para o Plan. Tecido). **[dono]**
- Vaga do Mural contando no plano de compra de tecido, no OTB, no estoque ou no custo. **[dono]**
- Mural lento a ponto de travar com uma coleção inteira de fotos.

## 3. Restrições

- **Tamanho do site:** o Worker está em 2.570 KiB de 2.950 KiB (portão do Deploy D). Sem biblioteca de quadro branco nem de desenho. **[dono: caminho A]**
- **Foto:** sempre por `fotoPrincipal` / `useFotoUrl` (`src/lib/foto-principal.ts`; hierarquia modelo > croqui > desenho técnico > referência). O teste anti-drift `foto-hierarquia-antidrift.test.ts` falha se a foto for escolhida à mão.
- **Regras gerais do projeto** (`plm-pcp/CLAUDE.md`): RPC = wrapper + `_core` com `REVOKE` (invariante 9); storage por `tenantPrefix()` + `sanitizeStorageName()`; `queryKey` única por tela; módulo `criacao` ligado (`tenant_module_enabled('criacao')` / `_exige_modulos`); toda ação grava autor e hora na Auditoria (`_audit_acao`, `docs/regras/auditoria.md`); mensagens de `RAISE` em ASCII traduzidas em `erro-mensagem.ts`; tela nova segue `docs/regras/ui-edicao.md` (cores, Sheet/Dialog, leitor somente-leitura); tela que salva segue `docs/regras/colaboracao-e-carga.md`.
- **Não usar UNIQUE em coluna única de FK que é embedada** (vira objeto no PostgREST): "1 pedido pendente por card" vai por gatilho ou índice parcial que não seja usado em embed — ver seção 6.4.
- Banco de teste só a cópia local (`127.0.0.1:54422`); produção só pelo kit, com liberação do dono.

## 4. Jeitos de construir (Approaches)

| | Jeito | Ganha | Perde |
|---|---|---|---|
| **A** | **Página React do próprio sistema**: quadro em HTML/CSS, zoom e arrastar por `transform` num contêiner, adesivos e setas feitos por nós | reaproveita foto, card, permissões, realtime e Auditoria; sem peso novo; leitura no celular; o "arruma sozinho" é natural (layout calculado) | zoom/arrastar/adesivo são código nosso; com centenas de fotos é preciso carregar só o que aparece |
| B | Biblioteca de quadro branco (tipo tldraw/Miro) | zoom, adesivos e cursores prontos | feita para mover tudo à mão (contra o "arruma sozinho"); licença comercial; pesada (risco de estourar o Worker); dados no formato dela |
| C | Desenho em canvas/WebGL | o mais rápido com milhares de itens | refaz texto, clique, foto, acessibilidade e celular; mais trabalho e risco sem necessidade hoje |

**Escolhido pelo dono (21/dez, pergunta 6): A.**

## 5. Como o quadro se organiza (o que a tela mostra)

### 5.1 Lugar no sistema
- Rota nova `/criacao/mural` (arquivo flat `criacao.mural.tsx`), item "Mural" no menu de Estilo & Engenharia. O menu hoje é montado por chave de página (`app-sidebar.tsx:168-169`, `nav.ts:48-55`); para cumprir "vê quem vê o Planejamento" sem permissão nova, o item é um link especial que aparece quando `canView('criacao_planejamento')`, e a rota usa `<RequirePermission page="criacao_planejamento">`. **[Claude]**
- Módulo: só `criacao`. Coleções dos dois tipos entram (`poder_venda`, cuja data do lançamento está em `colecao_subcolecoes.datas_semanas`, e `orcamento`, cuja data está em `colecao_semanas.data`), unidas como já faz `BulkEditDialog.tsx:65-79`. Loja sem OTB (coleção só em texto, sem subcoleção estruturada) e card só com `colecao` em texto: entram agrupados pelo texto, com subcoleção pelo texto do card. **[Claude]**
- **Quem vê:** quem já vê o Planejamento de Produto (permissão da página `criacao_planejamento`; sem página nova de permissão). **[dono]**
- **Quem edita** (vaga, adesivo, foto de referência, pedido de troca): quem pode editar o Planejamento (`canEdit` de `criacao_planejamento`). Leitor vê tudo e não altera nada. **[dono]**
- Abas: **Quadro** e **Aprovações** (mockup). **[dono]**

### 5.2 Hierarquia automática **[dono]**
Filtro de coleção no topo (uma ou mais; o mockup mostra FALL 27 e WINTER 27 lado a lado como faixas).
1. **Faixa da coleção** (nome).
2. **Painel da subcoleção** (`modelos.subcolecao` × `colecao_subcolecoes.nome`), com o **mês** e as **fotos de referência** em cima (5.4). O mês sai das datas dos lançamentos da subcoleção (ex.: 18/02 e 04/03 → "FEVEREIRO & MARÇO"); sem datas, sem mês. **[Claude]** Ordem = `colecao_subcolecoes.ordem`. **Todas as subcoleções da coleção aparecem, mesmo vazias**, e todos os lançamentos de `semanas[]`, mesmo sem peça, para dar lugar às vagas (como na parede, que tem espaços vazios). **[Claude]**
3. **Bloco do lançamento** = `modelos.semana` (número guardado em texto, '1', '2'…), exibido com o NOME configurável da loja (`lancamento_opcoes`, helpers em `src/lib/lancamentos-opcoes.ts`; o padrão é "1".."5"). Título "Lançamento <nome>" e a data do lançamento = `coalesce(datas_semanas->>semana, colecao_subcolecoes.data_lancamento)` (mesmo critério do servidor em `20260716200000_pv_ajustes.sql:198`; coleção `orcamento`: `colecao_semanas.data`). **[dono: "Lançamento 1, 2"]**
4. Dentro do lançamento, dois grupos: **NOVIDADES** (`versao` = 1 ou vazia, verde) e **REPETIÇÕES** (`versao` ≥ 2, vermelho). **[dono]**
5. Dentro de cada grupo, **uma fila por tecido** = Tecido 1 do card (`modelo_tecidos` com `tipo='tecido'` e `numero=1`; helper `src/lib/tecido-principal.ts`), com o nome do tecido (sem amostra de cor: `artigos` não tem foto; o quadradinho do mockup sai). Ordem das filas: alfabética pelo nome do tecido. **Comprados (PA/PI) não têm Tecido 1** (na cópia local, 321 de 754 cards): ficam em filas próprias **"Acabado"** e **"Importado"** depois das filas de tecido, no mesmo lançamento e grupo, como o dono decidiu ("junto, nos mesmos lançamentos"). **[Claude]**
6. Na fila, as peças (ordem: REF crescente, depois nome) e, no fim, o botão tracejado **"+ vaga"** e as vagas daquela fila (5.5). Cada grupo (Novidades/Repetições) também tem um "+ vaga" com seletor de tecido, para a 1ª peça de um tecido que ainda não tem fila. **[Claude]**

**Casos sem dado** **[Claude]**: card sem subcoleção → painel "Sem subcoleção" no fim da faixa; card com subcoleção que não existe mais na coleção (2 na cópia local) → painel com o nome do card e um aviso "subcoleção não cadastrada"; sem lançamento → bloco "Sem lançamento" no fim do painel (inclui 90 PA e os 9 PI locais); lançamento fora de `semanas[]` (19 locais) → bloco próprio com aviso; interno sem Tecido 1 → fila "Sem tecido" no fim do grupo. Nada some do quadro por falta de dado.

**Quais cards entram** **[Claude]**: todos os cards (`modelos`) das coleções filtradas, inclusive lacrados e lançados. **Reprovados ficam de fora** pelo predicado único `src/lib/reprovado.ts` (o mesmo do Plan. Tecido, OTB e Dashboards, `docs/regras/kanban.md:138`; cobre os `status_desenvolvimento='cancelado'`), com um interruptor "Mostrar reprovados" no cabeçalho. (O Planejamento em si não esconde; mostra selo.) Comprados entram junto: `origem='revenda'` = **PA**, `origem='importado'` = **PI**, `origem='interno'` = **INT**. **[dono]**

### 5.3 A peça **[dono]**
- Foto pela hierarquia (`fotoPrincipal`), com a fonte da foto discreta no canto inferior direito (mockup).
- Tag de origem no canto **superior esquerdo**: INT (navy), PA (marrom `#8a4b0f`), PI (roxo `#5b2a86`) — cores vão para `chart-colors.ts`/tokens conforme `ui-edicao.md`.
- REF (destaque amarelo), "Lanç. dd/mm" (`modelos.data_lancamento`; se já houver `data_lancamento_real`, mostra a real com o selo "real") **[Claude]** e "Lacre dd/mm" (`lacrado_em`) ou "sem lacre".
- Selo ↻ vN nas repetições.
- **Borda vermelha** = existe pedido de troca pendente para essa peça.
- Interruptor "Mostrar datas nas peças" no cabeçalho (mockup). **[dono]**
- **Clique na peça** abre um painel lateral (Sheet) com: foto maior, REF, nome, origem, datas de **desenho técnico, aprovação, piloto 1 e lacre** (`data_desenho_tecnico`, `data_aprovacao`, `data_piloto1`, `lacrado_em`) **[dono]**, botão "Abrir card no Planejamento" (pergunta antes de sair da página) **[Claude]** e a área "Mover para outro lançamento" (6.4).

### 5.4 Fotos de referência da subcoleção **[dono]**
- Ficam em cima de cada painel de subcoleção, em grade que se arruma pelo número de fotos.
- Duas fontes juntas: (a) **automáticas** = `fotos_referencia` dos cards daquela subcoleção (sem duplicar o mesmo arquivo); (b) **subidas no Mural** por quem edita.
- Quem edita sobe e tira as do tipo (b). As do tipo (a) só saem tirando do próprio card; no Mural, a REF do card aparece ao passar o mouse (sem selo em cima da foto — dono, 21/dez na prévia). **[Claude]**
- **Área de altura fixa (12rem) em todos os painéis; fotos SEMPRE em pé (retrato 3:4), a grade escolhe as linhas para as fotos ficarem do maior tamanho possível; sobra de largura fica vazia.** **[dono, 21/dez na prévia]**
- **Clicar na área das referências abre um Dialog** para **ordenar** (arrastar; a ordem vale para todos e para as duas fontes juntas, por subcoleção), **excluir** e **adicionar** fotos. **[dono, 21/dez]** Quem só vê o Planejamento abre a janela só para olhar. **[Claude]**
- **Excluir uma foto do tipo (a) (do card) só a ESCONDE no Mural**; o card continua com a foto; na janela ela fica numa lista de escondidas e pode voltar. Excluir uma do tipo (b) apaga a foto (registro + arquivo). **[dono, 21/dez — resposta A]**
- **Fotos subidas no Mural vão em WebP** (convertidas no navegador por `comprimir-imagem.ts` com `tipo: "image/webp"`; se o navegador devolver outro tipo, cai para JPEG). **[dono, 21/dez]** Lado maior 1200 px, qualidade 0,75. **[Claude]** A conversão das fotos antigas e dos cards para WebP é a frente própria `imagens-webp` (já decidida pelo dono em 17/dez), fora do Mural.
- O plano (Tasks 11–12) precisa ser revisto antes da Parte 2 para: coluna de ordem e de "escondida" que valha também para fotos do card (guardadas pelo caminho do arquivo, por subcoleção), RPCs de ordenar e de esconder/mostrar, o Dialog e o WebP. **[Claude]**

### 5.5 Vagas (peças que ainda não existem) **[dono]**
- "+ vaga" no fim de cada fila cria uma vaga ali: guarda coleção, subcoleção, lançamento, Novidade/Repetição e tecido da fila, e um nome provisório opcional.
- A vaga **não** entra no Plan. Tecido, OTB, estoque nem custo. Existe só no Mural.
- Clicar na vaga: Dialog "Deseja criar este card?" → se sim, cria o card com coleção, subcoleção, lançamento e Tecido 1 da vaga, apaga a vaga e mostra "Card criado. Deseja ir para o Plan. Tecido agora?" com **Ficar no Mural** / **Ir para o Plan. Tecido**. Nunca navega sem o sim.
- **Como o card nasce** **[Claude]**: **Novidade** = card novo pelo mesmo `_core` do servidor que o Plan. Tecido usa para criar card a partir de vaga (`_plan_tecido_criar_card_core`: insumos padrão da loja + Tecido 1 por `_e1_card_gravar_do_plano`), acrescentando `semana` e `versao=1`; nome = nome provisório da vaga ou "Novo — <tecido>". **Repetição** = o Dialog pede o card base e usa o **Duplicar** que já existe (copia a ficha, `versao` N+1, `modelo_base_id`; `planejamento-sheet.md` §versão), gravando coleção/subcoleção/lançamento da vaga. Vaga só nas filas de tecido (interno); comprados nascem pelas telas de Produto Acabado/Importado, como hoje.
- Excluir vaga: quem criou ou admin. **[Claude]**
- **Vagas do Plan. Tecido** (`plan_tecido_slots` sem card): **não aparecem no Mural**, mas **podem ser usadas quando se cria o card pelo Mural** **[dono, 21/dez]**. Forma **[Claude]**: no Dialog "Deseja criar este card?", se existir vaga do Plan. Tecido sem card na mesma coleção e com o mesmo tecido (via a linha do plano, `linha_ref_id`), aparece a escolha "Ocupar a vaga do Plan. Tecido: <nome/posição>" ou "Criar sem usar vaga do plano" (padrão = ocupar a 1ª, se houver só uma). Ocupar = o card novo nasce ligado àquela vaga (`plan_tecido_slots.modelo_id`) pelo `_plan_tecido_criar_card_core`. Atenção ao modelo do Plan. Tecido: a árvore é coleção → `plan_tecido_linhas.sub_id` (subcoleção) → linha → vaga, com o tecido em `plan_tecido_materiais`; a vaga do plano não tem lançamento nem versão. **Sem vaga do plano escolhida:** o construtor confere se o Plan. Tecido mostra card sem vaga (`EditarMixDialog.tsx:76` sugere que sim); se não mostrar, o botão "Ir para o Plan. Tecido" não aparece para esse card.

### 5.6 Adesivos **[dono]**
- Ferramenta "Adesivo" (mockup): clica no quadro, escreve, escolhe a cor.
- Todos veem; o adesivo mostra o nome de quem colou; só quem colou ou um administrador apaga ou edita.
- Quem só lê abre a nota em leitura (a mesma janela, sem editar). Tamanho pela alça no canto inferior direito (largura 128–480 × altura 96–480 px; padrão 176×104); o texto rola. A nota recolhe ("−") só para quem recolheu: é preferência da pessoa. Adesivos nunca se sobrepõem (folga de 8 px): colar e soltar vão ao lugar livre mais perto, esticar para no vizinho. **[Claude]**
- **Onde ele "gruda"** **[Claude]**: no painel da subcoleção onde foi colado, com posição relativa ao canto do painel. Assim, quando o quadro se reorganiza (peça nova, vaga), o adesivo continua perto do que anotava. Adesivo colado fora de qualquer painel gruda na faixa da coleção.

### 5.7 Navegação **[dono: zoom, arrastar]**
- Arrastar com o botão do mouse (ferramenta Mover) ou um dedo; zoom com a roda do mouse centrado no ponteiro, com pinça no celular e com botões +/−/"caber na tela".
- Zoom e posição ficam guardados por usuário e coleção (preferência de UI no banco, como as outras telas — `project_prefs_ui_banco`). **[Claude]**

### 5.8 Presença ao vivo **[dono]**
- Seta + nome de cada pessoa que está no Mural da mesma coleção, como na imagem de referência.
- Construída como peça reutilizável: hook `useCursoresAoVivo` + componente `<CursoresAoVivo>`, num **canal próprio** `colab-cursor:mural:<tenant>` (o `useColabPresencaPagina` só trafega `campoFocado` e derruba outro canal com o mesmo nome, `:71-72`). A posição vai **ancorada como os adesivos** (painel da subcoleção + deslocamento), para cair no lugar certo mesmo que cada pessoa tenha filtros ou zoom diferentes; quem não está vendo aquele painel não vê a seta. Por broadcast, no máximo **~8 vezes por segundo** por pessoa (para não esbarrar no limite de mensagens do Supabase, que também atende o `tenant-sync`); some depois de alguns segundos parado ou quando a pessoa sai. **[Claude]**
- O quadro também se atualiza ao vivo quando alguém cria vaga, cola adesivo, pede ou decide troca (via `useRealtimeInvalidation`, incluindo as tabelas novas). **[Claude]**

### 5.9 Aparência das coleções e subcoleções **[dono, 21/dez]**

Pedido do dono: escolher a cor de fundo da faixa de cada coleção e do painel de cada subcoleção, e a fonte, o tamanho e a cor dos títulos.
- **Vale para todos** que abrem o Mural da loja (é a parede da equipe). Muda quem edita o Planejamento; quem só vê não vê o pincel. **[dono: resposta A no painel]**
- Um botão de **pincel** no título da faixa (coleção) e no título de cada painel (subcoleção, inclusive o "Sem subcoleção" da coleção cadastrada) abre uma janela pequena com: cor de fundo (paleta pronta + cor livre), fonte do título (lista fixa de ~8: as duas do sistema, serifadas elegantes, uma forte e uma manuscrita), tamanho do título (P, M, G, GG) e cor do título. **[Claude, aprovado pelo dono]**
- **Prévia na hora** no quadro enquanto escolhe; **só grava no Salvar**; Cancelar volta como estava ("nada grava antes do Salvar"). Botão **"Voltar ao padrão"** apaga a escolha. **[Claude, aprovado]**
- Aviso quando a cor do título fica ilegível sobre o fundo (contraste baixo); não impede salvar. **[Claude, aprovado]**
- Toda mudança vai para a Auditoria com autor e hora. Coleção só em texto e painel "subcoleção não cadastrada" não têm pincel (sem id não há onde gravar, como em 5.4). **[Claude]**
- Entra junto com os adesivos (depois do portão da Parte 3); não atrasa a Parte 3. **[Claude, aprovado]**

## 6. Banco (tabelas e funções novas)

Todas com `tenant_id`, RLS por loja, RPC = wrapper + `_core`, módulo `criacao` exigido, Auditoria em toda gravação. Nomes são proposta. **[Claude; o construtor pode ajustar nomes]**

### 6.1 `mural_vagas`
`id, tenant_id, colecao_id, subcolecao_id (FK `colecao_subcolecoes`, ON DELETE SET NULL → vai para "Sem subcoleção"), semana (texto), grupo ('novidade'|'repeticao'), artigo_id (tecido, opcional), nome_provisorio, criado_por, criado_por_nome, criado_em`. RPCs: `mural_criar_vaga`, `mural_excluir_vaga`, `mural_vaga_virar_card` (cria o card e apaga a vaga na mesma transação).

### 6.2 `mural_adesivos`
`id, tenant_id, colecao_id, subcolecao_id (nulo = faixa da coleção; FK ON DELETE SET NULL), x, y (relativos ao painel), texto, cor, autor_id, autor_nome, criado_em, atualizado_em, rev`. RPCs: `mural_salvar_adesivo` (cria/edita; edição só do autor ou admin; `rev` contra edição simultânea, padrão de `colaboracao-e-carga.md`), `mural_excluir_adesivo`.

### 6.3 `mural_referencias`
`id, tenant_id, colecao_id, colecao_subcolecao_id (FK ON DELETE SET NULL: a foto não some se o OTB apagar a subcoleção; vai para a faixa da coleção), path (bucket `modelos`, prefixo por loja), enviado_por, enviado_por_nome, criado_em`. Upload pelo padrão `tenantPrefix()` + `sanitizeStorageName()`. RPCs: `mural_adicionar_referencia`, `mural_remover_referencia`.

**Subcoleção por id, nunca por texto, nas tabelas novas** (o gatilho `trg_sync_modelo_subcolecao` só propaga renomeação para `modelos`). Antes de criar as FKs, o construtor confere que o salvar do OTB (`salvar_colecao_pv`, que apaga subcoleções) não passa a falhar com erro cru; se falhar, trata antes. **[Claude]**

### 6.4 `mural_pedidos_troca` (troca de lançamento) **[dono: regras; Claude: forma]**
`id, tenant_id, modelo_id, de_colecao_id, de_subcolecao_id, de_subcolecao_nome, de_semana, para_colecao_id, para_subcolecao_id, para_subcolecao_nome, para_semana, motivo, status ('pendente'|'aprovado'|'recusado'|'cancelado'), pedido_por, pedido_por_nome, pedido_em, decidido_por, decidido_por_nome, decidido_em, motivo_decisao`.
- **No máximo 1 pendente por card** — por gatilho (`enforce`), não por UNIQUE simples em `modelo_id` (regra do embed).
- `mural_pedir_troca(_modelo_id, _para_colecao_id, _para_subcolecao, _para_semana, _motivo)`: exige editar o Planejamento; **recusa se o card está lacrado** (`modelos.lacrado`), **já lançado** (`modelos.lancado`) **ou já na Integração** (`integracao_produtos.estado IN ('integravel','integrado')`) com mensagem para reabrir antes **[dono]**; recusa destino igual à origem. A trava da Integração no banco é por campo (`src/lib/integracao/trava.ts:35-46`), então essa checagem é própria da RPC. **[Claude]**
- `mural_decidir_troca(_pedido_id, _aprovar, _motivo)`: exige a **permissão nova** "Aprovar troca de lançamento" = seção `criacao_planejamento:aprovar_troca_lancamento` no `permissions-catalog.ts`, **[dono: permissão dada pelo admin às estilistas]**. Por isso é uma seção comum, que **o admin da loja concede** — diferente de `fechar_lacrado`, em que o admin não fura e só super admin ou quem já edita a chave concede (`docs/regras/lacrado.md`). **[Claude, seguindo a fala do dono]** Quem pediu pode aprovar o próprio pedido **[dono]**. Ao aprovar: confere de novo lacre/lançado/Integração e que o card ainda está no "de" do pedido (se mudou por outro caminho, recusa com "o card mudou desde o pedido"); grava `colecao_id/colecao`, `subcolecao`, `semana` no card **pelo mesmo caminho de servidor que o Sheet usa** (`salvar_card_planejamento` ou um `_core` comum — o construtor escolhe sem duplicar regra) e **a data de lançamento passa a ser a do destino** (`coalesce(datas_semanas->>semana, data_lancamento da subcoleção)`; coleção `orcamento`: `colecao_semanas.data`; sem data no destino, mantém a do card e avisa) **[dono]**. `mes_id`/`ano_id`: segue a mesma regra que o Sheet aplica ao trocar de coleção (`ColecaoCampos.tsx:55-56`, só preenche se vazio). **[Claude]** Auditoria: quem pediu, quem aprovou, de onde para onde **[dono]**.
- Quem pediu pode cancelar o próprio pedido pendente. **[Claude]**
- **Pedido que ficou velho:** se coleção, subcoleção ou lançamento do card mudarem por outro caminho (Sheet, edição em massa, OTB, Importar — todos continuam sem aprovação, decisão do dono), um gatilho cancela o pedido pendente com o motivo "o card mudou por outro caminho"; assim nunca fica preso. **[Claude]**
- Aba **Aprovações**: Esperando / Aprovados / Recusados, cada pedido com foto, REF, de → para (com coleção quando muda), quem pediu, quando, motivo e Aprovar/Recusar (só para quem tem a permissão). **[dono]**


**Cores e resultado da troca (pedido do dono na prévia, 22/dez) [dono]:**
- Peça com pedido **pendente** = contorno **AMARELO** (substitui a borda vermelha de antes).
- Troca **recusada** = contorno **VERMELHO**; troca **aprovada** (peça trocada) = contorno **VERDE**. A cor e o resultado ficam até **quem pediu clicar em "Confirmar"** no painel da peça (resposta do dono). O painel mostra o resultado, quem decidiu, quando e o **motivo da recusa**. **[dono]** Um admin também pode confirmar (para não ficar preso se a pessoa saiu da loja); quando a MESMA pessoa pede uma nova troca da peça, o resultado anterior dela é confirmado sozinho (com registro na Auditoria); pedido de outra pessoa não apaga o resultado de quem pediu antes. **[Claude, ajustado 22/dez]**
- Peça **lacrada** = borda **ESQUERDA mais grossa em VERDE** (soma com as outras cores). **[dono]**
- Peça aberta no painel continua com o contorno azul; vaga continua tracejada. Pedido cancelado não pinta nada. **[Claude]**
- Banco: `mural_pedidos_troca` ganha `visto_em`/`visto_por`/`visto_por_nome`; RPC `mural_confirmar_resultado_troca(_pedido_id)` (quem pediu ou admin; só pedido aprovado/recusado; Auditoria). Migration nova `20261231970000` (a `960000` já foi revisada e aplicada na cópia). **[Claude]**

### 6.5 Efeitos de mudar coleção/subcoleção/lançamento de um card (impacto cruzado)
Hoje o Sheet já muda esses campos; a aprovação faz a mesma coisa, então os efeitos são os de hoje: gatilho `trg_kanban_fila_upd_campos_d` (fila do kanban), Plan. Tecido/OTB (o card passa a contar no plano da outra coleção/lançamento), grade E1 (plano × card), Produto Acabado/Importado espelho (`produto-acabado-importado.md`). Mudanças de estrutura feitas no OTB (renomear, apagar ou renumerar subcoleção/lançamento) também atingem vagas, adesivos, fotos e pedidos do Mural: o construtor define o comportamento de cada um (padrão: vai para "Sem subcoleção"/"Sem lançamento", nada se apaga). **O construtor mapeia cada um antes de escrever** (regra de impacto cruzado; ler `otb-plan-tecido.md`, `grade-e1-plano-x-card.md`, `kanban.md`, `lacrado.md`, `produto-acabado-importado.md`) e lista no plano o que muda em cada tela.

### 6.6 `mural_aparencia` (aparência da faixa e dos painéis) **[Claude, aprovado pelo dono 21/dez]**

`id, tenant_id, colecao_id (FK colecoes ON DELETE CASCADE), subcolecao_id (nulo = faixa da coleção quando "alvo = faixa", ou o painel "Sem subcoleção"; FK colecao_subcolecoes ON DELETE CASCADE), alvo ('faixa' | 'painel'), cor_fundo, cor_titulo, fonte_titulo (chave da lista fixa), tamanho_titulo ('P'|'M'|'G'|'GG'), rev, atualizado_por, atualizado_por_nome, atualizado_em`. Uma linha por alvo (unicidade por gatilho + índice plano, sem `UNIQUE` simples em FK). Cores só no formato `#rrggbb`; fonte e tamanho só da lista. RPCs: `mural_salvar_aparencia` (cria/edita com `rev`, conflito = `P0409`) e `mural_limpar_aparencia` ("Voltar ao padrão"); página `criacao_planejamento`; Auditoria por `_audit_acao`. Fica na migration dos adesivos/referências (950000). As fontes NOVAS da lista são servidas pelo próprio site (arquivos em `public/fonts/mural/`, sem buscar fora) e só baixam quando estão em uso no quadro; Outfit e Figtree continuam vindo como hoje (Google Fonts, `__root.tsx`). **Acerto do plano (D35–D45, 21/dez):** os 4 campos de aparência aceitam nulo (= padrão); cor de fundo e cor do título são gravadas em par (escolhida uma, a tela sugere a outra, que a pessoa pode trocar); `mural_limpar_aparencia` também confere o `rev`; FKs em CASCADE (D35).

## 7. Carga e desempenho **[Claude; detalhes ao construtor]**
- Leitura própria do Mural (`queryKey` própria): cards das coleções filtradas só com as colunas necessárias + Tecido 1 + nomes de tecido + subcoleções + vagas + adesivos + referências + pedidos pendentes. Pode ser uma RPC de leitura `mural_dados(_colecao_ids uuid[])` ou consultas diretas; o construtor escolhe pelo que já existe em `backend-e-camada.md`.
- Fotos: só carregar (e assinar a URL) das peças visíveis na área da tela + margem; miniatura reduzida quando o zoom está longe. Preferir assinatura em lote se já existir helper; senão `useFotoUrl` com carga preguiçosa.
- Meta: coleção com ~300 peças abre em menos de 2 s na prévia e arrasta sem travar.

## 8. Entrega em partes **[Claude]**
1. **Parte 1 — Quadro de leitura:** rota, menu, organização automática, peça, tags, datas, clique com painel lateral, zoom/arrastar, fotos de referência automáticas dos cards. Só site, nenhuma mudança no banco.
2. **Parte 2 — Mão na massa:** vagas (+ virar card), adesivos, fotos de referência subidas, presença com seta. Tabelas 6.1–6.3.
3. **Parte 3 — Troca de lançamento:** pedido, aba Aprovações, permissão nova, Auditoria. Tabela 6.4.
Construídas e revisadas nessa ordem; vão ao ar **juntas num deploy** (o dono prefere deploy em lote), salvo se o dono quiser a Parte 1 antes.

## 9. Testes, Manual e regras
- Função pura de organização (cards → faixas/painéis/blocos/grupos/filas) com testes unitários dos casos sem dado.
- Testes de integração das RPCs na cópia local (permissão, leitor, lacrado, Integração, 1 pendente por card, card mudou desde o pedido, módulo desligado, isolamento entre lojas, Auditoria gravada).
- Prévia 5190 com roteiro para o dono; Debugger antes do deploy (várias pessoas ao mesmo tempo: adesivo, vaga, troca).
- Manual: página nova do Mural em `src/lib/manual/conteudo/`. Regras: arquivo novo `docs/regras/mural.md` + linha no mapa do `plm-pcp/CLAUDE.md`.
- Kit de deploy próprio com volta (`_down` de cada migration).

## 10. Decisões do dono sobre as perguntas em aberto (21/dez; perguntas 7 e 8 pelo painel)
1. **Vagas do Plan. Tecido no Mural:** não aparecem; podem ser usadas ao criar o card pelo Mural (ver 5.5).
2. **Troca de lançamento pelo Sheet:** continua sem aprovação, por enquanto. A aprovação vale só para os pedidos feitos no Mural — vale também para as outras portas que mudam esses campos hoje (edição em massa `BulkEditDialog.tsx:97-133`, OTB `otb_atribuir_card`/`salvar_colecao_pv`, Importar): é regra da tela do Mural, não trava de banco em `modelos`.

3. **Peça já lançada** (`lancado`): o pedido de troca fica **bloqueado**, como lacrada e Integração. **[dono, pergunta 7: A]**
4. **Quem pediu pode aprovar o próprio pedido** se tiver a permissão; a Auditoria mostra que foi a mesma pessoa. **[dono, pergunta 8: A]**

## 11. O que fica para o construtor
Nomes finais de tabelas/RPCs/componentes; estrutura de pastas (`src/components/mural/`); a técnica de zoom/arrastar e de carga preguiçosa; o critério exato de "card reprovado/cancelado" para esconder; como reaproveitar o `_core` do salvar card na aprovação; o formato da RPC de leitura.
