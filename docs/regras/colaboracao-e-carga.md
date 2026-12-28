# Edição simultânea e carga sem enganar

> Leia ao mexer em: `rev`/P0409, `useColabRegistro`, merge, hidratação, erro de carga, loja ativa.

- **Loja ativa e módulos NÃO engolem erro (Backend F1, out/2026; Ruling R3 do controlador: reverte DE PROPÓSITO a regra "falha = pronto" da Modularidade F1 — 1ª carga com falha mostra erro + "Tentar de novo", melhor que tratar a loja como sem módulos)** —
  `useActiveTenant()` (`{tenantId, resolvido, erro, tentarDeNovo}`; `useActiveTenantId()` mantém a assinatura) e
  `useTenantModules()` (`pronto`, `erro`, `tentarDeNovo`) fazem `if (error) throw error` no `queryFn`: **falha de REFETCH (foco,
  rede caída) MANTÉM o último valor bom** (a loja e os módulos de antes; nunca `""`/DEFAULTS); **1ª carga com falha** (depois dos
  retries do RQ) = `erro: true`, `pronto: false` e a tela mostra `<LojaErroAviso>` ("Não foi possível carregar a sua loja" +
  "Tentar de novo") em vez de tratar a loja como "sem módulos opcionais"/"Módulo desligado". `pronto` agora exige DADO (sucesso);
  loja SEM linha de config (`data` null, sem erro) segue sendo sucesso = DEFAULTS. `isLoading` continua `= !pronto` (inclusive em
  erro, de propósito: nenhum consumidor decide módulo/perfil sobre DEFAULTS) — quem renderiza checa `erro` ANTES e mostra o aviso
  (`RequirePermission`, `ModuleGuard`, `SectionHub`, `HomeLogado`, Config da Loja); `useRequerModulo` devolve `ok:false` ("Não
  foi possível carregar a loja."); `isFetched` só vale com dado. `useStoreTimezone`/`useTabLabels` também lançam o erro (1ª carga
  com erro cai no padrão, só exibição). ⚠️ Hook/tela NOVO que leia loja/módulos: lance o erro no `queryFn` (nunca `const { data } =
  await …` sem olhar `error` — o RQ grava `""`/`null` como sucesso) e trate `erro` antes de decidir por módulo. O TenantSwitcher
  relê a loja por `recarregarLojaAtiva(qc, userId, loja escolhida)` (se a releitura não trouxer a loja escolhida — erro, pausa
  offline, corrida —, zera a query do usuário para não ficar na loja ANTERIOR e tira `active-tenant-id` da invalidação global).
  As 2 queries de identidade têm `retry: 1` (~1 s até o aviso; o padrão do RQ, 3 retries, deixava ~7 s em branco); `erro` fica
  true durante o "Tentar de novo" e `tentando` liga o botão "Tentando…" (o aviso não some para o branco). `useModoOcRolo` também
  lança o erro (1ª carga com erro = "ambos", padrão permissivo); `useTenantBranding` NÃO (só exibição: cabeçalho impresso).

- **Colaboração em tempo real (rev otimista)** — telas com risco de edição simultânea (2+ pessoas
  no mesmo registro) usam o padrão: coluna `rev` na tabela-raiz (bump a cada UPDATE) + save manda
  `_rev_base`; a RPC compara e dá `P0409` se alguém salvou no meio (mensagem PT em `erro-mensagem.ts`).
  ⚠️ **A MENSAGEM de todo `RAISE … USING ERRCODE` que o PostgREST devolve como 5xx (`P0409`, `P0002`…)
  tem de ser SÓ ASCII** (sem acento, "—" ou "…", padrão `conflito_versao: …`/`previa_desatualizada: …`):
  com não-ASCII o PostgREST responde `500 text/plain "Something went wrong"`, o `code` some e o merge
  colaborativo/prévia do SKU não rodam (P-58/P-59, `20261006120000`, produção 26/set). A tela traduz
  pelo `code`. `P0001` (400) e `42501` (403) não são afetados. Ao testar regex no Postgres, fronteira
  de palavra é `\y` (`\b` = backspace). **B3 (Backend, `20261103147000`, P-259):** os 11 `P0002` antigos com texto acentuado viraram
  `nao_encontrado: <oc|produto|modelo|config_loja|lote_kanban>` (ASCII; o código segue `P0002`); `mensagemBackend` traduz por entidade
  (`TEXTOS_NAO_ENCONTRADO`, entidade desconhecida = texto genérico) e deixa passar o texto antigo acentuado (banco sem a B3).
  `useColabRegistro` (`@/hooks`) abre 2 canais Realtime (canal lógico `colab:<tela>:<id>`; tópicos reais em "Presença e canais do Realtime", no fim) p/ presença (quem está
  na tela/campo) + reagir a UPDATE alheio; `mergeDraft`/`mergeLinhas` (`@/lib/colab/merge`, puros)
  fazem merge 3-vias (base/draft/fresh) por campo tocado (`touched`), sinalizando conflito só onde
  EU editei e o servidor também mudou (`<ColabBanner>` + destaque âmbar + "manter meu · usar o novo").
  **Adotado em 7 telas**: OC Tecido (piloto, `entrada-saida.oc-tecido.tsx`) · Desenvolvimento ·
  Plan. Produto · Plan. Tecido (merge POR SLOT, `colab-merge-arvore.ts`) · **PCP Serviços + CQ**
  (ago/2026, spec `.superpowers/sdd/2026-08-07-colab-pcp-cq/`) · **Config da Loja** (release 5,
  via RPC `salvar_config_loja` — ver `config-da-loja.md`). PCP+CQ têm um grão mais fino porque
  as 2 telas editam o MESMO dado — o `grade_detalhe` destrinchado do bloco-fonte (Grade Cortada):
  `rev` é POR BLOCO em `producao_terceirizados` (cobre o PCP e o grade_detalhe que o CQ também
  escreve) e por cad em `controle_qualidade`; `salvar_terceirizados` checa `_rev_base` `{bloco_id:
  rev}` bloco a bloco (sem `_core` — gate+trava dentro do mesmo `SECURITY DEFINER`);
  `salvar_cq` checa OS DOIS LADOS via `_rev_base {cq, fonte}` (`cq` sempre presente — omitir pula o
  check e abre janela de lost-update; `fonte` null se o modelo não tem bloco-fonte). O merge da
  grade compartilhada é POR CÉLULA (`mergeGrade`, `@/lib/colab/merge-grade`, mesmo padrão 3-vias
  base/draft/fresh/touched do `mergeDraft` — mas com campos em PT, `{base,meu,fresh,tocadas}`, NÃO a
  mesma assinatura literal —, path `grade:{vid}:{tam}:{campo}`). `useColabRegistro`
  ganhou `filtroColuna` (default `"id"`; PCP/CQ usam `"cad_id"` — N linhas por cad, sem raiz única)
  e `tabelasExtra` (listeners extra no mesmo canal — o CQ também escuta o bloco-fonte, então um save
  do PCP na grade compartilhada dispara re-merge no CQ aberto, cross-tela). Spec/plano original em
  `.superpowers/sdd/2026-08-03-concorrencia-multiusuario/`; não reinventar o merge ao levar novas
  telas.
  **`rev` 1× por TRANSAÇÃO também nas OUTRAS raízes (Backend B2, `20261103141000`, mesmo idioma e mesmos limites da T5):** as 8
  `fn_colab_bump_{cad_direto,cad_via_ctv,artigo_via_variante,cq,oc,oc_avi,oc_etq,plan}` só fazem o `update <raiz> set id = id` se a
  raiz AINDA não foi escrita por esta transação (`xmin` = xid de topo OU = `xmin` da própria filha). Raízes cobertas: **OC Tecido**
  (`ocs_tecido`), **OC Aviamento** (`ocs_aviamento`), **OC Insumo** (`ocs_etiqueta`), **CQ** (`controle_qualidade`), **CAD/Explosão**
  (`cad`), **Plan. Tecido** (`colecoes.plan_rev` E `otb_rev`) e **artigo** (`artigos`, via `variantes_tecido`). Medido: **OC
  Tecido/Aviamento/Insumo e `salvar_cad_completo` sobem +2** (não +1: a RPC grava a raiz DEPOIS das filhas — a 1ª filha soma 1, o
  UPDATE da raiz soma 1; chegar a +1 exigiria mexer nas RPCs); CQ, Explosão, Plan. Tecido e artigo +1. Antes: OC Tecido +9 (8 itens),
  CQ +13, CAD +23, artigo +38 e Plan. Tecido **+273** em `plan_rev` e `otb_rev` (1 por slot regravado) — o Realtime recebe 1 aviso, não N.
  O `otb_rev` sobe junto com o `plan_rev`: o OTB aberto na mesma coleção continua recebendo P0409 por qualquer Salvar do Plan. Tecido
  (como antes), só deixa de receber centenas de eventos. P0409 igual à T5 (toda txn que escreve filha de raiz existente sobe o `rev` ≥ 1;
  provado nas 7 raízes em `bk-2-rev.test.ts`, inclusive "Salvar no topo" e `.eq("rev")` de OC Insumo recebida/artigo). **Limites da T5
  valem aqui, em especial o (iii):** teste que cria a raiz e grava filhas no MESMO nível de topo da txn NÃO vê o `rev` subir — receita:
  crie a raiz num `SAVEPOINT … RELEASE` e grave as filhas FORA dele (filhas no MESMO savepoint da raiz também não sobem); e o DELETE
  de filha em SAVEPOINT/EXCEPTION segue 1 por linha. ⚠️ **Tabela com gatilho que chame `fn_colab_bump_*` TEM de ter `id`** (o 2º critério
  lê `where id = new.id`; sem `id` = 42703 em todo INSERT/UPDATE da filha); o anti-drift de `bk-2-rev` pega, e `fn_colab_bump_%`
  nova = PARE (a lista é exata: estas 8 + `_modelo`/`_modelo_via_tecido` da T5). Nenhuma RPC/tela deriva valor do `rev` intermediário
  (só comparam `_rev_base` no início).
- **Fix "salvar rápido" / hidratação (P-57, set/2026, deploy 26/set)** — investigação de 26/set achou
  que 6 telas (Planejamento, CQ Pré/Pós, Direcionamento, PCP Oficina, PCP Serviços, Config da Loja)
  deixavam o Salvar/Confirmar habilitado ANTES da 1ª carga de dados terminar (várias queries em
  paralelo); salvar nesse instante grava um estado incompleto por cima do que já existia no
  servidor (regressão de dado, pior que um erro visível). Fix: cada tela ganhou um estado
  `hydrated` (true só depois que TODAS as queries relevantes semearam o rascunho local) e os
  botões de Salvar/Confirmar/Desmarcar levaram `|| !hydrated || !tenantId` no `disabled` (o
  `tenantId` cobre a corrida de render do `useActiveTenantId` antes do tenant resolver). Erro de
  carga (`isError`) mostra um **banner "Tentar de novo"** no lugar do formulário em vez de deixar
  a tela parecendo carregada com dado pela metade. Não remover essas travas achando-as
  redundantes — cada uma tem um caso GRAVE documentado no comentário `P-57 A` do arquivo.
  Config da Loja teve 2 fixes extras no mesmo pacote: **merge 3-vias por loja** (`current`/base/
  rascunho — trocar de loja no meio da edição não mistura config de tenants diferentes) e o
  dialog **"Nomenclaturas"** (editor de `tab_labels`/`campos_editaveis`) ganhou `tenantId` na
  própria `queryKey` (`["tenant_config","nomenclaturas_edit",tenantId]`) — sem isso, trocar de
  loja com o dialog aberto podia mostrar/gravar nomenclaturas da loja ERRADA. **Substituído em
  release 5** pela Config da Loja colaborativa (ver `config-da-loja.md`) — o merge 3-vias "current/base/
  rascunho" e o `upsert` da linha inteira saíram; quem grava agora é `salvar_config_loja`
  (compare-and-set por coluna).
- **Carregar sem enganar (Camada C3, out/2026):** a leitura do CAD das telas Direcionamento (`dir-cad`), PCP Oficina (`oficina-cad`) e
  PCP Serviços (`terc-cad`) LANÇA o erro (com `retry: 1`, aviso em ~1s); sucesso sem linha = `null` ("sem CAD" de verdade), `cad === undefined`
  = carregando ("Carregando…" nas 3 telas). Falha = `cadErro` -> aviso "Não foi possível carregar os dados." + "Tentar de novo" ("Tentando…"
  e desabilitado durante o fetch), **sem** texto de "sem CAD" e Salvar travado. `cadErro` = `isError && !hydrated` (Oficina) /
  `isError && !moldeHydrated` (Serviços) / `isError && cad === undefined` (Direcionamento, que não re-hidrata o CAD): um refetch que falha
  DEPOIS de um Salvar (o `onSuccess` zera a hidratação) NÃO re-semeia do `cad` velho do cache — o efeito de hidratação exige `isSuccess &&
  !isFetching` do CAD (senão o próximo Salvar reverteria "Partes do Molde") e a tela mostra o aviso até uma carga NOVA com sucesso. Refetch com
  erro de uma tela já hidratada mantém o último dado (sem aviso). No Direcionamento o corpo mostra "Carregando…" também enquanto a
  grade/lojas não hidratam (nunca "Nenhuma variante com grade real" por falta de dado). Grade/custo do cabeçalho do PCP Serviços
  (`terc-grade-total`, `terc-cad-materiais`) e a grade da ficha da Oficina também lançam: "—" (carregando ou erro) + aviso, nunca "0,00"; o
  botão de imprimir da Oficina fica desabilitado até a grade chegar. Diálogo desconto/multa da Oficina (CQ, sempre montado): `serv`
  `undefined` = carregando / erro com retry, `null` = "Nenhum serviço" de verdade; fechado (inclui o Descartar) o rascunho volta ao salvo,
  e um refetch com o diálogo aberto MESCLA POR CAMPO (o campo que não toquei adota o servidor; o editado fica) — os `MoneyInput` remontam
  por `key` ao adotar valor (o MoneyInput não atualiza o texto em foco). Padrão a repetir: nunca decidir "vazio" a partir de `data ?? []`
  de uma query que pode ter falhado, e nunca re-semear de dado em cache depois de um refetch que falhou. Testes:
  `tests/unit/_fix_hidratacao/camada-c3-*.test.ts`.

## Campos obrigatórios: recusa não é conflito e leitura fresca (Deploy E, no ar desde o 70º (28/dez); `campos-obrigatorios.md`)

- **`onError` do Sheet, ramo novo:** a recusa de obrigatório (`P0001 obrigatorios_faltando…`, nunca `P0409`) NÃO é conflito: mostra um aviso fixo com a lista dos campos e um toast, sem merge nem retry, e o rascunho fica intacto. Vem ANTES de todo outro caminho do `onError` (`usePlanejamentoSave.ts`); a recusa do banco só conta quando veio do núcleo (`etapaFalha === "nucleo"`: nada foi gravado). A tela traduz a chave em rótulo (`erro-mensagem.ts`).
- **Regra 12 + leitura fresca antes de recusar:** a prévia da tela nunca recusa o que o banco aceitaria. Antes de bloquear por obrigatório (Salvar do Sheet do card, Salvar de PA/PI, arraste no quadro, envio ao PCP), a tela relê o card agora (`leitura-fresca-card.ts`, `quadro-fresco.ts`): se a leitura fresca libera ou falha, a chamada vai ao servidor, que decide. O quadro do Desenvolvimento se atualiza ao vivo com `desenv-condicoes` no Realtime de `modelos`.

## E2: grade em mão dupla e `rev` (Deploy E, parte d, no ar desde o 70º (28/dez))

A troca da grade (produto↔card↔OC) dá 1 bump de `rev` no lado espelhado: quem está com o outro lado aberto recebe `P0409` ao salvar e recarrega (comportamento de sempre). A OC que chega enquanto alguém edita a grade DESCARTA o rascunho da grade com aviso (Lista, Sheets do PA/PI, card). ⚠️ **M-3 (resíduo aceito):** "Adicionar produto" na OC × "Fazer pedido" do mesmo produto ao mesmo tempo: 40P01 raro, nada grava errado, repetir resolve. Detalhe: `produto-acabado-importado.md` e `oc-varios-produtos.md`.

## Presença e canais do Realtime (Deploy E, parte (b) segurança e parte (e) setas por registro, no ar desde o 70º (28/dez); `20261231999805`)

- **Tópico `t:<loja>:<canal>`, montado num lugar só:** `src/lib/realtime/topico.ts` (`topicoDaLoja`, `topicoGlobal` = `t:global:<canal>`, só super admin; `resolverTopico` devolve `null` sem loja resolvida, com a sentinela nil ou com canal inválido, e então NENHUM canal abre). Quem usa passa o canal LÓGICO (`colab:modelo:<id>`, `colab-cursor:mural:<loja>`…), nunca `t:...` à mão. Anti-drift `tests/unit/realtime-canais-drift.test.ts`: `.channel(` só nos 5 arquivos que existem hoje, com o 1º argumento sempre vindo do montador; sem literal `t:...` fora de `topico.ts`; hook de presença sem e-mail nem nome no `track`; no máximo 1 `.send(` cru por hook. A parte (e) (setas) usa `useCursoresAoVivo({ canal })` e `useColabPresencaPagina({ canal })`, sem policy nova (o 3º pedaço do tópico é o canal lógico).
- **2 canais no `useColabRegistro`:** dados `t:<loja>:dados:<canal>` (`postgres_changes`, PÚBLICO, `opcoesCanalDados()`) e presença `t:<loja>:<canal>` (PRIVADA, `opcoesCanalPresenca`, `track({})`, uma chave por aba `userId::abaId`). Presença recusada (`CHANNEL_ERROR`) não derruba o aviso de mudança alheia. Foco e eco só saem com o canal entrado (`enviarSeEntrado`: `ch.state === "joined"`; o `SUBSCRIBED` anuncia o foco mais novo). `useCoedicaoAoVivo` acha o canal pelo tópico real.
- **Nome pelo banco:** o payload da presença é `{}`; o nome vem da RPC `colab_nomes` (`useNomesColab`: só uuid válido, lotes de 200, chave de consulta com a loja ativa). Nome vazio, ausente ou com "@" (e-mail gravado como nome) = "Alguém"; sem e-mail de reserva. **Super admin:** a policy (`is_super_admin() OR` a loja do tópico = a da pessoa) o deixa entrar no canal de QUALQUER loja, então quem trabalha numa loja o vê na presença quando ele está ali, e `_colab_nomes_core` abre o filtro de loja do nome nos dois sentidos para ele: o nome dele chega a qualquer loja e ele vê o nome de qualquer pessoa. Não é furo (P3 prova que ele entra); "só gente da própria loja" vale para todo o resto. **Resíduo aceito:** colega da MESMA loja pode usar o id de outro na chave de presença e aparecer com o nome dele (só exibição; fechar = presença anunciada pelo banco, frente futura).
- **Allow public access LIGADO:** os canais de dados são públicos de propósito; desligar derruba o aviso de mudança alheia sem sinal na tela. Regra e resíduos de segurança: `seguranca.md`.
- **O que a prova mediu** (`tests/integration/seg-b-realtime-e2e.test.ts`, só com `SEGB_REALTIME=1`, só na cópia local e em loja descartável): P1 (mesma loja entra), P2 (outra loja e sem login não entram), P2b (canal PÚBLICO de mesmo nome não vê nem fala no privado), P3 (super admin), P4 (prefixo forjado e loja nil), P5a (dados em canal público: a RLS filtra por loja), P5b (canal privado de dados também funcionaria; não acrescenta proteção), P6 (`useColabRegistro` e `tenant-sync` de verdade) e P7 (o site antigo segue funcionando) passaram. **P8 (desligar "Allow public access") NÃO foi provado** (`it.skip`). **P1c:** com o token só pelo callback `accessToken`, a 1ª entrada no canal privado dá `CHANNEL_ERROR` e entra sozinha em ~6 s; com `setAuth` antes do subscribe entra de primeira. A conferência no navegador (1º carregamento depois do login) fica no roteiro da prévia.
- **Ida e volta:** a 999805 vai ANTES do site; sem as policies (volta) o site novo perde só a presença (anéis e setas), nunca dado. Ordem: `deploys-e-volta.md`.

- **Setas por registro (Deploy E, parte (e); sem migration, sem policy nova, nada no banco e nada na Auditoria).** Quem está no MESMO registro vê a seta e o nome dos outros. Arquivos: `src/lib/colab/ancora-dom.ts` (a âncora de DOM, pura: sem React nem Supabase; `canalDoRegistro`, `ancoraDoPonteiro` de quem ENVIA, `pontoDaAncora` de quem RECEBE) e `src/components/shared/CursoresDoRegistro.tsx` (liga `useCursoresAoVivo({ canal })`, a âncora e o desenho `CursoresAoVivo`). O hook, o `CursoresAoVivo`, `src/lib/mural/*` e o `ColabPresenceOverlay` NÃO mudaram (o Mural usa o mesmo hook).
  - **Telas e valor de `tela`** (cada uma monta UM `<CursoresDoRegistro tela registroId scopeRef />` logo depois do `ColabPresenceOverlay`, sem condição de leitura: quem só lê vê e aparece; `scopeRef` = o contêiner que rola): `modelo` = `PlanejamentoDetail.tsx` (`modeloId`; o Planejamento e o Desenvolvimento abrem o MESMO Sheet, então se veem) · `plan-tecido` = `PlanTecidoSheet.tsx` (`colecaoId`; canal por COLEÇÃO, sem subcoleção: quem está em subcoleções diferentes da mesma coleção divide o canal) · `explosao` = `ExplosaoDetail.tsx` (`modeloId`) · `oc-tecido` = a ROTA `entrada-saida.oc-tecido.tsx` (`ocId`; o overlay também mora na rota) · `oc-pa` = `OcPaDialog.tsx` (`ocId`) · `oc-imp` = `OcImpDialog.tsx` (`ocId`). Canal lógico `colab-cursor:<tela>:<id>`; registro novo (id nulo) ou celular (`useEhCelular`) = `canal: null`, nada abre. Dedo (`pointerType === "touch"`) nunca envia.
  - **`ModeloDetailPanel` ficou de FORA:** só é desenhado com `SHEET_DEV_SOMENTE_LEITURA = true` e a constante está `false` (`criacao.desenvolvimento.tsx:56`): nenhuma rota o mostra hoje. Se voltar a `true`, ligar lá com um valor de `tela` PRÓPRIO (o desenho é outro).
  - **Formato da âncora** (`{ chave, dx, dy }`, o mesmo tipo do Mural): em campo MARCADO (`data-colab-path`, o mais próximo do ponteiro, único na tela e com o ponteiro dentro da caixa dele) vai `c:<path>` com `dx`/`dy` em FRAÇÃO de 0 a 1 da caixa do campo (quem recebe desenha no mesmo ponto DO CAMPO, onde ele estiver); FORA de campo vai `tela:<W>:<H>` (`W` = `scope.clientWidth`, `H` = `scope.scrollHeight`, inteiros) com `dx`/`dy` em px dentro do conteúdo rolável, e SÓ desenha com a tela igual (tolerância de 2 px em `W` e em `H`): seção aberta só de um lado, janela de outra largura ou subcoleção diferente = não desenha (nunca desenha no lugar errado). Tela igual = mesmo tamanho de janela e mesmas seções abertas (é o que o Manual diz). Onde há poucos TIPOS de campo marcado (Explosão: 3 campos marcados, só com o lápis ligado: são 4 linhas de `data-colab-path` no fonte, mas 1 é comentário; Plan. Tecido: 6 tipos de campo, cada um repetido por material, cor ou tamanho: o consumo, o % Loss e a grade de cores de um material, a proporção por tamanho, o "Tamanho em" e o botão "Atende a"; a maior subcoleção medida tem 1.108 elementos marcados) a seta FORA desses campos depende mais de a tela estar igual. As outras linhas de `data-colab-path` do módulo do Plan. Tecido não contam: ou são comentário, ou ficam fora da tela (o Dialog "Distribuir por loja" e a caixa de seleção de dentro do popover do "Atende a"). Marcar mais campos e a âncora de BLOCO (`b:<bloco>`) ficam para um lote futuro.
  - **Relógios:** quem ENVIA guarda só o último ponto (`pointermove` passivo, só com `outros > 0`) e faz a conta da âncora 1 vez por QUADRO (`requestAnimationFrame`), com o DOM de agora; o limite de 8 mensagens por segundo por pessoa é do emissor do hook (`INTERVALO_CURSOR_MS` 125 ms), e a seta some em 5 s parada (`CURSOR_PARADO_MS`). Quem RECEBE reposiciona por `scroll` em captura, `resize`, `ResizeObserver` no scope e um RELÓGIO de 250 ms (`RELOGIO_REPOSICAO_MS`: o scope tem altura fixa, então seção que abre acima não dispara os outros e a seta parada ficaria errada), tudo juntado em 1 `requestAnimationFrame` (no máximo 1 redesenho por quadro), ligado só com seta na tela. A camada é um portal fixo no `body` (`z-[60]`, `pointer-events-none`, sem transição), só existe com seta para mostrar. **Peso de quem recebe (Deploy E, parte e):** o `resolver` monta 1 índice dos campos do scope por render (`indiceDosCampos`, nunca guardado entre renders; a busca segue por IGUALDADE de atributo, 0 ou 2+ = `null`) e guarda o PONTO de cada âncora (`chave|dx|dy`, teto `MAX_PONTOS_DO_TIQUE`) dentro de UM tique: a mensagem de B refaz só a seta de B, a de C é conferida de novo no próximo tique (até 250 ms; na rolagem e no `resize` o tique é na hora). Tique novo, scope trocado ou seta que reaparece = `Map` novo; `elementFromPoint` e as faixas rodam a cada cálculo; entrada malformada não é guardada (`ancora-dom.ts`, regras 11 e 12).
  - **Rolar:** rolar SEM mexer o mouse apaga a seta de quem rola nos outros (1 "saí") e ela volta no PRÓXIMO movimento do mouse depois de uma pausa de 125 ms (`PAUSA_APOS_ROLAR_MS`; um movimento dentro da pausa é descartado); vale também para a rolagem que a própria tela faz (pular para um campo) e para texto longo rolando dentro de um campo. Sem a pausa, rolar e mexer juntos mandariam um "saí" a cada 2 quadros. FORA de campo marcado (âncora de contêiner): ponteiro sobre barra `sticky`/`fixed` ou área já rolada = quem envia não manda a âncora (`mover(null)`, a seta some nos outros), e quem recebe descarta se o ponto cai sobre `sticky`/`fixed` ou área com rolagem própria. Em campo marcado essa regra não vale (vale a do recorte): campo cortado por ancestral com `overflow` diferente de `visible`, com o ponto fora da caixa dele = `null`. Nesses casos a seta SOME em vez de cair no card ou na linha errada. **Limite do tique (aceito):** dentro de um tique de reposição (no máximo 250 ms, ou até o próximo `scroll`/`resize`), a seta de quem NÃO mandou mensagem reaproveita o ponto já conferido (o `Map` da regra 12 de `ancora-dom.ts`); por isso ela pode ficar até 250 ms sobre o que agora é OUTRO campo (seção que abre acima sem disparar `scroll`/`resize`); e, se um modal surge nesse intervalo, a seta de quem não mandou mensagem pode ficar por CIMA dele até o tique seguinte, quando a regra 6 a esconde. É o mesmo limite que já valia antes para a seta sem mensagem. Todo cálculo NOVO confere a regra 6 do `ancora-dom.ts` (nada por cima: `elementFromPoint`). Impressão: o portal é filho direto do `body` e não é `.print-area`, então a regra global de `@media print` (`body > *:not(.print-area) { display: none }`, `src/styles.css`) o esconde. As linhas de custo (`custo-descricao:` e `custo-valor:`, `PREFIXOS_PATH_SEM_ANCORA`) NUNCA viram âncora de campo (só de contêiner, com telas iguais): a chave `c:<path>` levaria a descrição digitada pela rede a quem não vê custo.
  - **Como alguém fura isto (as 7 respostas, em código):** (1) canal de OUTRA loja: a policy da `999805` fecha (o 2º pedaço do tópico é a loja ativa; ninguém monta `t:...` à mão). (2) registro de OUTRO card da MESMA loja: dá para entrar à mão no canal e ver ids de usuário e âncoras (nome de campo e fração, ou tamanho da tela e px), nenhum valor nem nome. **Limite aceito**, igual ao do Mural (fila item 27, permissão por tela no canal). (3) id esquisito no canal: `canalDoRegistro` só aceita `^[\w-]{1,64}$`, senão `null`. (4) chave malformada da rede: `pontoDaAncora` NUNCA lança (`try/catch` → `null`), o `path` nunca entra em seletor CSS (a busca é por IGUALDADE de atributo: `campoDoPath`, ou o índice de quem recebe, descrito no item (6)), caractere de controle é recusado e `tela:` só vale se casar inteira com `^tela:(\d{1,5}):(\d{1,7})$`. (5) número fora da faixa: campo com `dx`/`dy` fora de 0 a 1, contêiner fora de `[0, scrollWidth]` × `[0, scrollHeight]`, ou `W`/`H` a mais de 2 px = `null`. (6) `data-colab-path` repetido ou estranho: só vira `c:` se `campoDoPath` devolve o próprio elemento (exatamente 1) e a chave cabe em 200 caracteres, senão cai no contêiner; quem RECEBE com 0 ou 2+ achados = `null`, e acha o campo pelo ÍNDICE do `resolver` (`indiceDosCampos`): o `resolver` monta 1 índice dos campos do scope por passada de render, dividido por todas as setas da passada, e nunca o guarda entre renders (path ausente ou repetido = `null`; o elemento achado tem de estar dentro do scope e ainda ter o mesmo `data-colab-path`); o prefixo `c:` impede colisão com `tela:`. (7) seta por cima do que não é o registro: ponto fora da área visível do scope = `null`, e o elemento no topo (`document.elementFromPoint`) tem de ser do scope (campo: o próprio campo, algo dentro dele ou um grupo do scope que o envolve; contêiner: sem ancestral `sticky`/`fixed`/com rolagem própria); modal, lista suspensa ou rodapé FORA do scope esconde a seta; `elementFromPoint` ausente ou `null` = desenha.
  - **Testes:** `colab-ancora-dom.test.ts` (âncora), `cursores-do-registro.test.ts` (componente), `cursores-do-registro-telas.test.ts` (1 teste estrutural por tela; lista `TELAS`), `realtime-canais-drift.test.ts` (continua nos mesmos 5 arquivos: ninguém chama `supabase.channel(` nem escreve `t:...`). Teste de render que desenha uma tela com cliente falso mocka `CursoresDoRegistro` (`vi.mock("@/components/shared/CursoresDoRegistro", () => ({ CursoresDoRegistro: () => null }))`, o mesmo tratamento do overlay): o hook real abre canal no Supabase.
  - **Tela nova com seta** = montar `<CursoresDoRegistro>` ao lado do `ColabPresenceOverlay` + 1 linha em `TELAS` no `cursores-do-registro-telas.test.ts` + um valor novo em `TelaCursor` (`ancora-dom.ts`) + o mock nos testes de render que usam cliente falso + 1 linha na seção "A seta de quem está com você" do Manual (`src/lib/manual/conteudo/colaboracao.ts`). Roteiro da prévia e ficha da medida: `deploys-e-volta.md` › "Deploy E (no ar, 70º, 28/dez) — parte (e) setas ao vivo: roteiro da prévia e ficha da medida".
