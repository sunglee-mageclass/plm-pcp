# Relatório da Tarefa 3 (telas da trava das etapas anteriores) — Deploy F (71º)

Executor: Sonnet 5.5. Worktree `deploy-f` (branch `deploy-f/integra`), BASE `d6af6e52`.
**Status: DONE_WITH_CONCERNS** (concerns no fim; nenhuma bloqueia).

## Commits
- `a7d32840` feat(deploy-f): Servicos, Etapas PL, Explosao e card mostram a etapa travada pelo recebimento confirmado (23 arquivos: lib, hook, aviso, 7 telas/componentes, Manual, testes novos e 4 testes antigos ajustados).
- `d595aded` docs+test(deploy-f): menores da revisão da Tarefa 2 (docs das regras + M4, M5, M9).
- (este relatório vai num 3º commit só de docs.) O `progress.md` do coordenador NÃO foi incluído. Nada de push, stash, amend ou reset.

## O que foi feito, por step

**Step 1 (testes primeiro).** `tests/unit/exp-trava.test.ts`, 51 testes: `expedicaoTrava`, `origemCongelada`, `blocoTravado`, `COLUNAS_TRAVADAS`, os dois textos, `mensagemErro` para `exp_recebimento_confirmado:` e `exp_pre_nao_finalizado:`, `comLidosSeTravado`, `linkFichaExpedicao` e `montarPayloadEdicaoRapida` com `travados`. Vi falhar (módulo ausente) antes de implementar.
Também: `tests/integration/exp-trava-helpers.ts` (`payloadDaTela`/`salvaServicos` usam `comLidosSeTravado`) e, em `tests/integration/exp-trava.test.ts`, o caso `bloco_antigo` foi **corrigido no TESTE** (o palco tem 2 blocos até a costura; o `Set` de travados só tinha 1; agora tem os 2). A trava não foi afrouxada.

**Step 2 (lib, hook, aviso).** `src/lib/exp-trava.ts` (puro), `src/hooks/useExpTrava.ts`, `src/components/shared/AvisoExpTrava.tsx`.
- A trava é decidida pelo que o SERVIDOR diz: `modelos.origem` + `controle_qualidade.status` pelo CAD do modelo (nunca pela origem do formulário em edição). Leitura com erro ou ainda sem CAD/CQ = NÃO trava (o banco recusa de qualquer jeito).
- `staleTime: 0` + `refetchOnWindowFocus`; as telas com canal ao vivo (`useColabRegistro` com `tabelasExtra: controle_qualidade por cad_id`) também chamam `invalidarExpTrava` quando o servidor muda.
- `AvisoExpTrava`: faixa âmbar com `TEXTO_EXP_TRAVA` e o link "Abrir na Expedição" só com `canView("producao_cq")`.
- `TEXTO_EXP_PRE` usa o texto do adendo 1 (corte enviado, fora do Desenvolvimento, serviços até a costura finalizados).

**Step 3.** `erro-mensagem.ts`: `mensagemExpTrava` traduz os dois prefixos (TEXTO_EXP_TRAVA / TEXTO_EXP_PRE), chamada em `mensagemErro`.

**Step 4 (Serviços, `pcp.servicos.$modeloId.tsx`).** Bloco até a costura travado desliga: checkbox "detalhar", as 3 quantidades, as 3 datas, a grade, "Remover bloco", os botões de categoria da aba Pré e "Voltar uma etapa" (com `title` = TEXTO_EXP_TRAVA). O Salvar manda as colunas travadas com os valores LIDOS do cache do servidor (`comLidosSeTravado`; a soma da grade de bloco antigo difere da quantidade gravada). Ficam livres (como combinado): aba Pós, empresa/representante/preço, desconto/multa, observação, `interno`. Aviso na aba Pré.

**Step 5 (Etapas PL).** Não existe UI de "edição rápida" em `src/` (`montarPayloadEdicaoRapida` não tem chamador): só a lib ganhou `travados` (com teste). O Sheet de Etapas PL abre a mesma tela de Serviços e ganha a trava do Step 4. `etapas_pl_mover` só grava `modelos.status_etapa_pl` (verificado): não toca colunas travadas.

**Step 6a (Explosão).** `ExplosaoDetail`: lápis (desktop/celular), Salvar (os dois), Enviar/Reenviar (desktop/celular, inclusive o da faixa "Baixa diferente") e "Devolver ao Desenvolvimento" desligados com `title`; fecha a edição se a trava chega com o painel já em edição; aviso no topo.

**Step 6b (card e Dev).**
- Card (`PlanejamentoDetail` + `useFichaTecnica`): motivo novo `exp_trava` (precedência: custo_fechado → permissão → exp_trava → enviado → carregando) ⇒ `podeEditar` falso ⇒ `gravar` falso ⇒ `_bom`/`_etiquetas`/`_cad` nulos (R2). Linha curta em cada seção do BOM (`aviso-exp-trava-secao`) e faixa com atalho uma vez em Informações Gerais (só com CQ confirmado, `congelada`). A grade Programada (`GradeComparativoBloco`) fica livre. **Não usei `ReadOnlyScope`** (tornaria a Programada só leitura).
- Origem: `opcoesOrigem({congelada})` desliga as opções diferentes da salva em QUALQUER origem; voltar à salva segue livre.
- Painel do Dev (`ModeloDetailPanel`, adendo 2): trava lida do servidor com chave própria; os 5 fieldsets de material/grade desligados; "Importar dados" escondido (e guarda no `onCopiar`); `persistModelo` não chama `salvar_modelo_bom`, não faz a escrita direta em `modelo_etiquetas` e não chama `salvar_cad_completo`; cabeçalho e M.O. gravam normal; aviso + atalho.

**Step 7 (Manual).** `pcp-expedicao.ts` (Serviços; Etapas PL; Expedição › Confirmar com a cronologia e as etapas travadas), `entrada-saida.ts` (Explosão), `criacao.ts` (Origem congelada; seção do BOM). A "frase antiga" sobre mexer no serviço mudar a Grade Real **não existe** no Manual (só no toast `src/lib/cq-status-tela.ts:41`, que segue valendo para revenda/importado): não alterei.

**Menores do adendo 7.** M1, M6, M7, M8 nos docs (textos novos marcados "EM CONSTRUÇÃO / ⚠️ TROCAR NO DIA DO DEPLOY"; mais um bullet de tela em `planejamento-sheet.md`/`servicos-mao-de-obra-pcp.md`/`explosao-cad-loss.md`). M4: o caso Reverter × PCP agora usa fixture que EXIGE interno confirmado (lança erro se faltar) e termina sempre na recusa `P0001 exp_recebimento_confirmado:`, sem ramo morto. M9: novo caso `grade_detalhe = '{}'` exato (como REVENDA, onde não se exige enviada > 0). M5: `tests/integration/exp-trava-ordem-travas.test.ts` lê o texto vivo do `salvar_cq` (sem comentários) e fixa: advisory do CAD < linha do CQ < `_core` < `FOR SHARE OF m` < leitura de `_exp_recebimento_confirmado`, e um só `FOR SHARE OF m`. M2 é só texto de relatório (21 = internos cortados sem serviço pré, NÃO confirmados).

## Testes
- Unit novos: `tests/unit/exp-trava.test.ts` **51/51**.
- Integração (um arquivo por vez, banco local): `exp-trava` **38/38**; `exp-trava-ordem-travas` **1/1**; `grade-cortada` **12/12**; `leves-l6-cq-falta` **16/16**.
- Suíte `tests/unit/` inteira (887 arquivos): 881 verdes, 6 vermelhos, 28 testes:
  - **24 são da BASE, não meus** (conferidos rodando os 3 arquivos numa cópia limpa de `d6af6e52`): `plan-tecido-lupa-render` (20) e `plan-tecido-colab-lista-render` (4), todos com `useAuth must be used within AuthProvider` vindo de `CursoresDoRegistro`/`useCursoresAoVivo` (as setas ao vivo do 70º entraram sem o teste prover o `AuthProvider`). **Não corrigi** (fora da tarefa). Quem coordena decide.
  - **4 eram meus e foram corrigidos** (cada um de verdade, sem afrouxar):
    - `explosao-baixa-tela`: o caso "4 avisos" tinha CQ Pré confirmado em produto interno ⇒ agora a Explosão abre TRAVADA (é o pedido). Virou "3 avisos (CQ Pré pendente)" + novo caso "interno confirmado abre travado (aviso, lápis/Reenviar/Devolver desligados, nada vai ao banco)" + o caso dos 4 avisos conferido como REVENDA. 55/55.
    - `camada-c4-explosao-f6a`: o teste "cad falha" injetava 1 falha na tabela `cad`; a leitura da trava também lê `cad` ao montar e consumia a falha. Agora injeta 2 só para `cad`. 14/14.
    - `fechamento-ui`: regex do tipo `MotivoSomenteLeitura` ganhou `"exp_trava"`. `etapas-salvar-rapida-payload`: confere a nova forma (`const payload = blocoParaPayload(b)` + `comLidosSeTravado`). 51/51 nos dois.
  - Depois dos ajustes, em duas rodadas separadas (a 1ª versão deste relatório dizia que uma só rodada cobria os leitores do Manual: estava ERRADA, o filtro não casou e eles não tinham rodado):
    - os 4 arquivos corrigidos + `exp-trava` + os `erro-mensagem*` = 26 arquivos, **427/427 verdes**;
    - os **25 arquivos de `tests/unit` que leem o Manual ou `docs/regras`** (lista por `grep -rlE 'lib/manual|docs/regras|manual/conteudo|pcp-expedicao'`), rodados DEPOIS da última edição do Manual: **25/25 arquivos, 636/636 testes verdes**.
- `npm run build` OK; `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Navegador (porta 5199, loja descartável "Loja Debugger 20261229-1527", usuários `dbg-editor-a/b`)
Semeei (SQL só na loja do palco) 6 produtos: A e B (interno confirmado), REV (revenda confirmada), ELARA (interno confirmado SEM pré finalizado, fora da lista da Expedição, igual ao caso Elara), PRE (pendente, pré não finalizado), LIVRE (pendente, pré finalizado, controle). Resultado, sempre comparando com o LIVRE:
- **Serviços (A):** aviso + bloco Pré todo desligado (17 de 66 controles ligados, só os livres: empresa, preço, observação, `interno`), "Voltar uma etapa" desligado com o texto; aba Pós igual ao LIVRE (27/30). **Salvar de uma observação passou** ("Salvo com sucesso"); no banco as colunas travadas do bloco Pré ficaram idênticas.
- **Etapas PL (Sheet):** idem (20 de 70 ligados no A × 65 no LIVRE; Voltar desligado).
- **Explosão (A):** lápis, Reenviar (2) e Devolver ao Desenvolvimento desligados com o `title`; LIVRE tudo ligado.
- **Card (A):** BOM, aviamentos, insumos, grade e CAD desligados (45 controles a menos que o LIVRE, 5 avisos de seção, faixa com atalho); **nenhum controle custom ficou ligado sem `ReadOnlyScope`** (varri os elementos não nativos interativos: só cabeçalhos de seção e ícones de ajuda, iguais ao LIVRE). **Salvar SEM mudança passou** ("Modelo salvo"); **Salvar com a data de aprovação passou** e BOM/grade ficaram iguais no banco.
- **Origem:** REV confirmada = Interno/Importado desligados; a mesma REV com CQ pendente = os 3 ligados. (Nos produtos com `enviado_cad` a regra antiga já desligava; por isso a prova é a REV.)
- **Painel do Dev (A):** aviso + 55 de 85 controles desligados e 5 avisos de seção; **Salvar mudando só o nome passou** e BOM/etiquetas/CAD ficaram idênticos.
- **Desmarcar em outra aba:** editor-b desmarcou o B na ficha da Expedição; a tela de Serviços do editor-a destravou **sozinha em até 5 s (ao vivo, sem foco)** e ficou destravada ao disparar o retorno de foco (66 controles, 5 desligados = igual ao LIVRE). Depois do Desmarcar, **as 4 telas editam** (card 2/86 desligados como o LIVRE, Explosão Editar/Reenviar/Devolver ligados, Etapas PL = LIVRE).
- **Confirmar com pré não finalizado (PRE):** o toast foi exatamente o `TEXTO_EXP_PRE`; o CQ seguiu `pendente`. (Com recebimento vazio, a recusa antiga "Conte ao menos uma peça…" vem primeiro, como no banco.)
- **"Abrir na Expedição" para produto FORA da lista (ELARA):** o link do Serviços abre `/expedicao/cq/<id>`; a ficha abre com "Desmarcar confirmação" HABILITADO; o ELARA não aparece na lista (confirmado), e **Desmarcar funcionou** (toast "Confirmação desmarcada", Serviços do ELARA destravou). **Não precisei PARAR.** Obs.: foi o caso REPRODUZIDO na loja descartável; a Elara real (Ave Rara) não foi aberta nem tocada (não tenho login lá). **Para cobrir a forma real:** li (só leitura, cópia local) a `BTCC0545 CALÇA ELARA`: interno, `enviado_cad` e `cad.enviado_corte` verdadeiros, CQ confirmado (Pós pendente), UM serviço até a costura ('PL', não destrinchado, enviada 100, recebida 0, defeito 0, `data_entregue` 09/10). Refiz o palco com essa forma exata (2ª loja descartável, também apagada): o link 'Abrir na Expedição' do Serviços abre a ficha, o produto NÃO está na lista e 'Desmarcar confirmação' está habilitado. A ficha (`expedicao.cq.$modeloId.tsx`) carrega por `modelos.id`/`cad.modelo_id`, sem o filtro da lista (nem `cqLiberado`/`enviado_corte`/pré finalizado).
- Erros de console/rede: só o ruído conhecido (DialogTitle do Radix, logo bloqueado pelo ORB) e os 400 de negócio esperados (recusas traduzidas).
- Limpeza: `./servidor.sh descer` (só o PID do vite 5199) e `./palco.sh apagar` (loja e 3 usuários); a 5190 do coordenador (PID 66607) não foi tocada. Prints em `debugger/prints/` com prefixo `e1-`…`e22-` (data 29/12 15:29–15:45).

## Preocupações e coisas que o coordenador precisa saber
1. **A prévia 5190 serve ESTA worktree** (root = deploy-f): minhas edições, mesmo antes do commit, apareceram ao vivo nela por HMR; agora o que está lá é o que foi commitado.
2. 24 testes vermelhos da BASE em `plan-tecido-*-render` (`useAuth` sem `AuthProvider`, vindo das setas ao vivo do 70º): precisam de dono/decisão; não bloqueiam a trava.
3. Com CQ Pré confirmado, o interno nem abre a edição da Explosão: o aviso "CQ Pré confirmado" da janela do Salvar fica inalcançável para interno (segue valendo para revenda/importado, onde a Explosão não é usada). Código mantido; só o teste foi reorganizado.
4. **Valores digitados em campo travado** antes de a trava chegar (ou numa outra aba que ainda não recebeu o aviso) são descartados em silêncio no Salvar (a tela re-semeia a partir do servidor). É o preço de nunca mandar valor diferente do gravado.
5. O **Corvo** (Manual do mascote) ainda não conhece o motivo `exp_trava`.
6. `ModeloDetailPanel` tem um escritor direto em `modelo_etiquetas` que o banco NÃO recusa (já era o "ponto aberto 1"): na tela com trava ele é pulado; fora da tela segue aberto (decisão do coordenador).
7. `Excluir` do card continua ligado com recebimento confirmado (ponto aberto 3; não é meu).
8. Mudança de ETAPA de um tipo de serviço no cadastro continua destravando os blocos desse tipo (resíduo já aceito).
9. Re-confirmar um produto que veio da Elara (pré não finalizado) é recusado pelo E3: depois do Desmarcar ele só reconfirma quando o pré estiver finalizado (esperado; vale lembrar ao dono).
10. O `rm -rf` de uma cópia minha da BASE no scratchpad (que criei para comparar os 24 vermelhos) foi só dela; o `node_modules` da worktree está intacto.

## O que NÃO fiz
- Não alterei o banco (nenhuma migration), nem o filtro da lista da Expedição, nem os "pontos abertos" do brief.
- Não corrigi os 24 testes da BASE.
- Não toquei no Corvo, no `progress.md` nem no `handoff.md`.
- Não rodei `seg-*`/o resto da integração de novo na íntegra (só os arquivos que alterei e o `exp-trava`, reconferido ao fim: 38/38).

## Rodada 1 (correção de I-1 e I-2 da revisão; os Menores NÃO entraram)

Commit do código, dos testes e da regra: `2e6f0a61` (este relatório vai num commit à parte).

### I-1 — o Salvar do painel do Desenvolvimento FECHA NA DÚVIDA
**Problema:** `persistModelo` decidia pular o material pela leitura da TELA (`expTravaRef`), e o banco NÃO recusa a escrita direta em `modelo_etiquetas` (a tabela não tem o gatilho `exp_trava`). Com a leitura carregando, em erro ou velha, o painel gravava etiquetas num produto de recebimento confirmado.

**O que mudou:**
- `src/hooks/useExpTrava.ts`: a leitura virou a função `lerExpTravaDoServidor` (a mesma de antes, corpo da `queryFn`), mais `expTravaQueryKey` e `reLerExpTrava(qc, modeloId, tela)`: `qc.fetchQuery` com `staleTime: 0` e a MESMA chave do hook (o cache da tela também se atualiza), sem retentativa; devolve `{ trava, congelada }` ou `null` quando a leitura falha ou não vem.
- `src/lib/exp-trava.ts`: `TEXTO_EXP_TRAVA_NAO_CONFERIDA` = "Não foi possível conferir se o recebimento deste produto está confirmado. Tente salvar de novo."
- `ModeloDetailPanel.tsx`, `persistModelo`: logo depois do guarda de conflitos e ANTES de qualquer escrita (inclusive o cabeçalho e o `savedAtRef`), relê a trava. `null` ⇒ `throw new Error(TEXTO_EXP_TRAVA_NAO_CONFERIDA)`: o Salvar inteiro é abortado sem gravar nada (o `onError` mostra o texto em português). `pularMaterial` agora vem desta releitura, nunca da tela. Trava ligada ⇒ pula BOM, `modelo_etiquetas` e CAD como antes (cabeçalho e M.O. seguem). `enviarCad` também passa por `persistModelo`, então herda a guarda.
- O botão Salvar do painel fica desligado (com `title` "Conferindo o recebimento na Expedição…") enquanto a trava carrega (`expTravaCarregando`).
- Regra atualizada em `docs/regras/planejamento-sheet.md` (bullet "Tela do card travado").

**Teste (`tests/unit/exp-trava-dev-panel.test.ts`, 5 testes, o `ModeloDetailPanel` REAL com o Supabase falso):**
1. controle: CQ pendente ⇒ grava `salvar_modelo_bom`, `modelo_etiquetas` e `salvar_cad_completo` (prova que o teste enxerga as escritas);
2. CQ confirmado ⇒ cabeçalho grava; nenhuma das 3 escritas de material;
3. **leitura da trava com ERRO na hora do Salvar** (a tela tinha lido "destravado"): ZERO escritas (nem `modelos`, nem M.O.), nenhuma chamada a `salvar_modelo_bom`/`modelo_etiquetas`/`salvar_cad_completo`, e `toast.error` com `TEXTO_EXP_TRAVA_NAO_CONFERIDA`;
4. depois do erro, salvar de novo (leitura voltou) funciona e a releitura vê "confirmado" (não o cache velho de "pendente");
5. Salvar desligado (e `title`) enquanto a leitura está segurada; liga quando ela chega.
Prova de que o teste tem dentes: com a guarda trocada por `lidaTrava?.trava ?? false` (o comportamento antigo), os testes 3 e 4 FALHAM; guarda restaurada.

### I-2 — "Custos adicionais" do card seguem LIVRES com `exp_trava` (opção A)
**O que mudou:**
- `ficha/useFichaTecnica.ts`: o motivo virou `motivoDe(comExpTrava)`; `motivoSomenteLeitura = motivoDe(true)` (igual a antes) e novo `podeEditarCustosAdicionais = carregado && motivoDe(false) === null` (exposto no retorno do hook e como `FichaSave.podeGravarCustosAdicionais`). Permissão, custo fechado, enviado à Explosão e carregando continuam travando os custos; só o `exp_trava` deixou de travar.
- `PlanejamentoDetail.tsx` (~2595): `custosBom.editavel` = `ficha.podeEditarCustosAdicionais` (era `ficha.podeEditar`).
- `save-ficha.ts`: `aplicarColunasFicha` ganhou `podeGravarCustosAdicionais?` (ausente = falso = comportamento de antes): com a ficha travada, `proporcoes` sai sempre e `custos_adicionais` só sai se não for livre. `draftEnviadoComColunasDev` ganhou o 4º parâmetro, para o baseline não "desfazer" os custos que FORAM ao servidor.
- `usePlanejamentoSave.ts`: captura `podeGravarCustosAdicionaisNaCaptura` no mesmo instante síncrono do `podeGravarColunasDevNaCaptura` e a passa às duas funções.
- O Manual (`criacao.ts:214`, "…e custos seguem livres") já dizia isto; não precisou mudar.

**Teste (`tests/unit/exp-trava-custos-adicionais.test.ts`, 9 testes):**
- Parte A (puras): com `exp_trava` o `custos_adicionais` VAI no UPDATE e `proporcoes` não; com outro motivo os dois saem (como antes); ficha editável leva os dois; o baseline mantém os custos enviados e devolve só as proporções.
- Parte B (o `PlanejamentoDetail` REAL): CQ confirmado ⇒ consumo do Tecido 1 TRAVADO, mas os campos de custo adicional e o "Adicionar custo" NÃO ficam desligados; editar a descrição e Salvar leva `custos_adicionais` editado no `_header` e NÃO leva `proporcoes`, sem toast de erro; controle sem trava ⇒ o cabeçalho leva custos E `proporcoes`; card enviado à Explosão (sem "Editar") ⇒ custos desligados e sem "Adicionar custo", com e sem recebimento confirmado (a outra trava não mudou).
- Prova de dentes: com `editavel: ficha.podeEditar` de volta no `PlanejamentoDetail`, o teste do card travado FALHA; restaurado.

### Verificação (comandos e saídas)
- Novos: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/exp-trava-dev-panel.test.ts --no-file-parallelism` → `Tests 5 passed (5)`; idem `tests/unit/exp-trava-custos-adicionais.test.ts` → `Tests 9 passed (9)`.
- Suíte unitária inteira: `npx vitest run tests/unit --no-file-parallelism` (mesma `DATABASE_URL`) → `Test Files 2 failed | 887 passed (889)`, `Tests 24 failed | 18063 passed (18087)`. Os 2 arquivos vermelhos são os 24 testes JÁ vermelhos na BASE (`plan-tecido-lupa-render` e `plan-tecido-colab-lista-render`, `useAuth` sem `AuthProvider`; ver "Preocupações" 2). Nada novo vermelho.
- `npm run build` → `✓ built in 26.95s`. `npx tsc --noEmit 2>&1 | grep TS2304` → vazio (e nenhum erro de tipo citando os nomes novos).
- Nenhuma migration, nenhuma mudança de banco, nenhum navegador/servidor nesta rodada (só vitest).
- Observação: durante esta rodada havia edições de OUTRA frente no mesmo working tree (`cq-pcp*`, `CqPcpDetail`, `Cabecalho`, Manual `pcp-expedicao`, `docs/regras/cq-e-direcionamento`); não são minhas, não entraram no meu commit (`git commit --only`) e a suíte inteira passou com elas presentes.

### Rodada 1 — acréscimos (revisão automática de segurança + conferência do avisor)

**A) `await` novo entre o rascunho e a `rev` (achado de segurança no meu commit `2e6f0a61`) — CORRIGIDO.** `reLerExpTrava` era um `await` entre `const d = draftLiveRef.current ?? draft` e o `UPDATE … .eq("rev", revRef.current)`. Durante a espera o efeito de merge do colab pode adotar a mudança de outra pessoa e avançar `revRef` (sem atualizar o rascunho já lido): o UPDATE passaria com o rascunho velho sobre a `rev` nova e apagaria a mudança alheia, sem P0409.
- `ModeloDetailPanel.tsx`, `persistModelo`: `const revCongelado = revRef.current` e `const moLinhasEnviadas = moLinhasRef.current` agora são lidos no MESMO passo síncrono do rascunho, antes de qualquer `await`; o UPDATE usa `.eq("rev", revCongelado)`. Se a `rev` avançou na espera, o UPDATE não casa a linha ⇒ P0409 ⇒ o `onError` mescla e retenta com a `rev` nova (nunca grava por cima). Depois da releitura o guarda de conflitos (`conflitosRef`/`conflitoBomRef`) roda de novo: conflito que surgiu na espera aborta o Salvar sem gravar nada.
- **Os outros Salvar da Tarefa 3 (card, Serviços, Explosão): conferidos, não tinham o padrão.** Varri o diff inteiro (`git diff d6af6e52..HEAD -- src`) atrás de `await`/`fetchQuery` acrescentados: o único `await` novo dentro de um Salvar é este. Nos demais a trava só chega pelo hook (`useExpTrava`, leitura da tela) e por funções síncronas (`comLidosSeTravado`, `aplicarColunasFicha`); nenhuma espera foi inserida entre a captura do rascunho e o uso da `rev`.
- **Testes (`tests/unit/exp-trava-dev-panel.test.ts`, agora 7):** (1) Salvar clicado com a releitura SEGURADA; durante a espera outra pessoa salva (rev 3→4) e o canal colab avança a `rev` da tela: o 1º UPDATE de `modelos` leva `rev = 3` (a congelada), e o retry, se houver, leva 4; (2) conflito que surge DURANTE a espera (mesmo campo `nome` editado pelas duas pessoas): `escritas()` vazio e `toast.error` com "Resolva os conflitos…". Dentes: com `.eq("rev", revRef.current)` de volta o teste 1 FALHA; sem a 2ª checagem de conflitos o teste 2 FALHA (restaurado nos dois casos).

**B) I-2 no estado real do produto confirmado (conferência do avisor).** Produto confirmado em produção tem `enviado_cad = true`, então o card abre travado pela regra de sempre do card enviado (custos inclusive) e só o **"Editar"** libera o que é do Desenvolvimento. **Atenção para a prévia 5190:** num produto confirmado os custos adicionais aparecem cinza até clicar em "Editar" — isso é a regra antiga do "enviado", não a trava nova; depois do "Editar" os custos ficam livres e o material segue travado. Teste novo em `tests/unit/exp-trava-custos-adicionais.test.ts` (agora 10): `enviadoCad: true` + CQ confirmado ⇒ custos desligados antes do "Editar"; clicar "Editar" ⇒ custos e "Adicionar custo" liberados, consumo do Tecido 1 continua travado, Salvar leva `custos_adicionais` editado, sem `proporcoes`, `_bom`/`_cad` nulos, sem toast de erro.

**C) Painel do Desenvolvimento e os custos.** `ModeloCustosSection` fica no acordeão s5 dentro de `fieldset disabled={travado}` (a trava do "enviado"), NÃO de `travadoMaterial` (`travado || expTrava`): com o recebimento confirmado os custos adicionais do painel já ficam livres (e o `persistModelo` sempre gravou `custos_adicionais` no cabeçalho). Consistente com o card; nada a mudar.

**D) Banco de verdade.** Novo `it` em `tests/integration/exp-trava.test.ts` ("custos_adicionais_livre"): `salvar_card_planejamento` mudando SÓ `custos_adicionais` num interno confirmado passa e grava (e a Grade/retrato seguem vivos, `exigeViva`). Consulta só leitura na cópia local: o texto de `_exp_explosao_retrato` não cita `custos_adicionais`. A afirmação "o banco não recusa essa coluna" deixou de repousar só na palavra do coordenador.

**Verificação:** `npx vitest run tests/integration/exp-trava.test.ts --no-file-parallelism` (com `DATABASE_URL` local) → `Tests 39 passed (39)` (eram 38). Unitários dos 16 arquivos que citam `ModeloDetailPanel`/`persistModelo` → `Test Files 16 passed (16)`, `Tests 292 passed (292)`; os 2 que leem `docs/regras` → 79/79. `npm run build` OK; `npx tsc --noEmit 2>&1 | grep TS2304` vazio. (A suíte unitária inteira já tinha sido rodada na 1ª parte da rodada: 887/889 arquivos, só os 24 vermelhos da BASE em `plan-tecido-*-render`.)
