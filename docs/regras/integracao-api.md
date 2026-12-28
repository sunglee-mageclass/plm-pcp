# Integração e API

> Leia ao mexer em: `/integracao`, API v1, retrato, trava, pai por cor, tecido/aviamento na API.

14. **Integração + API por loja (set/2026, spec `docs/superpowers/specs/2026-09-26-tela-integracao-api-design.md`)** — tela
    `/integracao` (permissão `integracao`; `ModuleDef` próprio fora dos interruptores de Gerenciar Lojas; abas Produtos/Log p/
    super admin + quem ELE deu a permissão `integracao` no próprio usuário — admin da loja NÃO passa sozinho, P-107 A; Campos da API/API/Manual SÓ super admin, que também tem o item no Admin Mestre) e a API
    `GET /api/integracao/v1/produtos` (rota de servidor no Worker, `Authorization: Bearer`, `loja=<uuid>` OBRIGATÓRIO — Release
    A2; 2 fases: `_integracao_ler_loja` (→ `_integracao_ler`) → links assinados das fotos → `_integracao_confirmar`; só as
    `_integracao_*` da rota (`_ler_loja`, `_ler`, `_confirmar`, `_limpar`) têm EXECUTE p/ `service_role`; teto
    por IP no binding `ratelimits` `INTEGRACAO_TETO_IP`; página padrão 50 produtos — P-89 A, faixa 1–500, acima de 100 só com
    Workers Paid; a resposta traz `pagina: {limite, maximo}` — ganha `produtos` na Release PC, abaixo). Estados `nao_integravel → integravel` (marcar, com a assinatura
    HMAC do retrato do resumo) `→ integrado` (a API confirmou a entrega) `→ nao_integravel` (voltar SÓ de integrável;
    desfazer SÓ super admin, com motivo). **Trava no BANCO** (`trg_zz_integracao_trava*`, últimos na ordem alfabética; CONSTRAINT
    TRIGGER adiado nas variantes do espelho): produto integrável/integrado não muda os campos marcados + SEMPRE `tamanho_tipo`,
    SKUs, o conjunto de cores do espelho e a exclusão — recusa `42501 integracao_travado: <campo>` (ASCII, traduzida em
    `erro-mensagem.ts`). As telas só ESPELHAM, SÓ nos campos marcados (selo "Integrável/Integrado em dd/mm — travado" +
    disabled — Sheet do Planejamento, card do Plan. Produto, Produto Acabado/Importado, Plan. Tecido; preço: o VAREJO trava,
    o atacado fica livre; o Sheet do Dev NÃO muda, recebe a recusa). Celular: a tela Integração NÃO existe (P-87 — aviso
    "A Integração é usada no computador"; item escondido no menu); os selos das outras telas valem.
    **Mão dupla:** a aba Produtos edita as MESMAS colunas do card (staging + `integracao_salvar` com `rev`/P0409 + merge 3-vias);
    nome/REF sincronizam `modelos ↔ produtos_*` por gatilho (renomear no Sheet um comprado com OC renomeia também na tela
    PA/PI; P-88 A — a REF do espelho só chega ao card ANTES do envio à Explosão). **Preço do importado = preço FIXO**: na tela
    Importado grava no SALVAR (`_salvar_produto_importado_core` aceita `preco_*_fixo`, na transação do `_rev_base`); Sheet,
    card do Plan. Produto e `integracao_salvar` usam `salvar_precos_fixo_produto_importado` (espelho do da revenda); editar o
    markup limpa o fixo. 7 tabelas `integracao_*` com RLS SEM policy + `REVOKE ALL` (só RPC DEFINER lê). `reset_loja` apaga a integração
    da loja (o segredo HMAC é global). Volta de emergência: o antigo `.superpowers/integracao/mig/volta-producao.sh` (APAGA config, chaves,
    acessos, log e espelho; o arquivo NÃO existe mais no repositório — refazer a partir dos `_down` LIFO). ⚠️ **LIFO com o Lançamento configurável (`20261230100000_lancamento_opcoes`, dez/2026):**
    `20261230100000_lancamento_opcoes_down` roda ANTES de `20261007100000_integracao_1_tabelas_down` (a volta de emergência da
    Integração / `volta-producao.sh`) e ANTES dos `_down_drop` da S3a (`20261101100000`) e da Modularidade (`20261103100000`) — detalhe no
    fim desta invariante.
    **Pós-plano (28/set):** qualquer método ≠ GET na API → `405 {"erro":"metodo_invalido"}` + `allow: GET` (HEAD rodaria a
    confirmação); parâmetro desconhecido/repetido → 400; banco no ar em produção desde 28/set 10h12 (backfill J1 = 53 PA da Ave
    Rara, P-103 A). Salvar de tela com campo travado: o campo é OMITIDO do payload (ou vai o valor do servidor), o rascunho volta
    ao valor do servidor e o toast só aparece se a pessoa mexeu (`resolverColunasTravadas` em `usePlanejamentoSave.ts`;
    `resolverTravaAcabado`/`resolverTravaImportado` nos `shared.ts` de Produto Acabado/Importado; textos em
    `src/lib/integracao/trava.ts`); a base do merge usa o valor do
    servidor p/ não dar "outra pessoa mudou" falso.
    **Permissão (delta 7, P-107 A, 28/set, `20261008100000`):** a permissão `integracao` (e `integracao:*`) é dada POR USUÁRIO e
    SÓ pelo super admin (`_integracao_pode` — admin da loja/tenant_admin NÃO passa sozinho); papéis NUNCA a carregam
    (`trg_integracao_perm_papel`); escrita nessas linhas de `user_permissions` sem JWT de super admin (service_role, backfill,
    admin da loja) é no-op SILENCIOSO (`trg_integracao_perm_user`) — um backfill precisa de `request.jwt.claims` de super admin.

**Release A2 — resposta em OBJETOS + `loja` obrigatório (out/2026, P-222 B/P-223 A/P-224 B+/P-225 A; `20261030130000`;
plano `.superpowers/sdd/2026-10-03-api-objetos/plan.md`):** a v1 (MESMO endereço, `versao` segue 1) TROCOU de formato: saem
`colunas`/`linhas`; a resposta é `{versao, modo, loja{id,nome}, gerado_em, pagina{limite,maximo}, produtos[…],
proximo_cursor}` e cada produto é UM objeto (vira UM objeto por COR na Release PC, abaixo) `{produto_id, loja_id, loja_nome, integrado_em, <chave>: valor…, variantes[…]}`
com TODAS as variantes aninhadas no mesmo formato (a variante não tem `variantes`; produto sem variantes ⇒ `[]`). Chaves = as
chaves FIXAS do layout (`_integracao_layout`, minúsculas sem acento: nome, ref_sku, preco_anterior, preco_venda, peso, ncm,
preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag, comprimento, largura, altura, foto,
colecao, categoria_tecido, linha); presentes = UNIÃO da página (fora do retrato daquele produto = `null`, inclusive Foto
`null` × `[]`). Montagem PURA em `src/lib/integracao/api/resposta.ts` (`montarResposta`, usada pela rota, pelo "Ver resposta
de exemplo" e pelo Manual); a rota (`rota.ts`) falha fechado (500) se um produto não tem EXATAMENTE 1 linha `produto` ou se
`chaves_colunas` traz chave reservada (`produto_id/loja_id/loja_nome/integrado_em/variantes`/protótipo), fora de
`[a-z0-9_]` ou repetida. **`loja=<uuid>` obrigatório em toda chamada (normal E teste)**: ausente/vazio/malformado/repetido ⇒
400 `parametro_invalido` SEM tocar no banco (`parametros.ts`); a fase 1 chama a função NOVA `_integracao_ler_loja(_chave_hash,
_loja uuid, …)` (DEFINER, search_path=public, EXECUTE SÓ service_role — REVOKE dos 3, inv. 9; `_integracao_ler`
redefinida pela Release PC — pai por cor, abaixo —, md5 adfa6a2b; na A2 ficou como era, md5 1ac58b34): chave inválida ⇒ delega
(conta no bloqueio de IP como hoje); chave válida de OUTRA loja ⇒ grava
em `integracao_acessos` status **`loja_nao_autorizada`** AGREGADO por chave×minuto (`lna:<chave_id>`: NÃO conta no bloqueio de
IP nem consome o limite por minuto) e a rota responde **403 `{"erro":"loja_nao_autorizada"}`** sem assinar foto nem confirmar;
senão delega a `_integracao_ler` tal qual. CHECK `integracao_acessos_status_chk` ampliado. Tela: Integração › API › Chaves
mostra o **Código da loja** (Copiar código + exemplo de chamada) e a Nova chave também o mostra; Acessos recentes rotula
"Loja não autorizada ×N"; Manual (comandos com `loja=` da loja ativa, tabela de parâmetros/chaves/códigos, FAQ, checklist).
Banco ANTES do site (site novo + banco velho = 500; site velho + banco novo = ok). **Volta LIFO:** SITE → `130000_down`
(NEUTRALIZA: a função só delega, sem checar a loja — CREATE OR REPLACE, sem trava) → `130000_down_drop` separado/opcional
(apaga os registros `loja_nao_autorizada` com `SET app.confirmo_apagar_acessos_loja='sim'`, volta o CHECK, DROP da função) —
tudo ANTES dos inversos da I3. Testes: `tests/integration/integracao-10-api-loja.test.ts` (txn revertida) +
`tests/unit/integracao-api.test.ts`/`integracao-resposta.test.ts`.
**1 linha `produto` por card (Backend B4, `20261103143000`):** índice único parcial `integracao_linhas_produto_unico` ON
`integracao_linhas (modelo_id) WHERE tipo = 'produto'` (o `UNIQUE (modelo_id, ordem)` antigo não pegava 2 `produto` com `ordem`
diferente); `23505` citando o índice é traduzido em `mensagemBackend` (rede de segurança — nenhum caminho da tela gera isso hoje).
A ida recusa sozinha se já houver duplicata (`bk4_integracao_duplicada: N cards …`, nada muda; Passo 0 do kit: `SELECT count(*)
FROM (SELECT modelo_id FROM integracao_linhas WHERE tipo='produto' GROUP BY 1 HAVING count(*)>1) d` = 0). ⚠️ **Horário calmo:** a ida
toma `LOCK TABLE … IN SHARE MODE` (ms; `lock_timeout 1500ms` → 55P03 e nada muda) e o `_down_drop` toma AccessExclusive em
`integracao_linhas` — no pior caso há ~1,5 s de FILA: escritas novas (marcar/voltar/desfazer/confirmar, Gerar JSON) esperam atrás da
ida e até as LEITURAS esperam atrás do `_down_drop`. `_down` é no-op (o índice fica). ⚠️ Índice homônimo INVÁLIDO (CREATE
interrompido): a ida só dá NOTICE e cai no `bk4_pos`; saída = `143000_down_drop` (remove o inválido porque a definição bate) e
reaplicar a ida.

**Release PC — pai por cor (dez/2026; `20261231300000` + `310000` + `320000`; spec `docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md`, plano
`docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md`):** a API v1 — MESMO endereço, `versao` segue 1 (precedente da A2) — deixa de entregar 1 objeto por
PRODUTO e passa a entregar **1 objeto por COR** (o pai; pedido do dono em 12/dez, dito em palavras dele na spec, seção "Intenção": o pai é o SKU sem o tamanho, o filho é o SKU
com o tamanho, e as informações, por mais que se repitam, ficam separadas por variante) com os tamanhos em `variantes`. ⚠️ **MUDA o contrato da API → avisar o ERP.** **Decisões do dono (16/dez, não reabrir):** (1)
Integrável/Integrado, a trava e a tela Integração › Produtos seguem POR PRODUTO — marca-se o produto uma vez e TODAS as cores saem juntas, cada cor um pai; (2)
MESMO endereço (a v1 muda de formato no dia do deploy; nada de v2 em paralelo) e a chave existente (`integracao_chaves`) continua valendo; (3) reentrega: o desenho
assume 0 produto integrável/integrado (cópia = produção pós-61º) — o Passo 0 do kit PARA se `integracao_produtos.estado IN ('integravel','integrado')` ≠ 0 ou
`integracao_linhas` ≠ 0 (legado com variantes e sem linha `pai` = 500 fail-closed); **P1 = A:** loja sem Formato do SKU (`partes` NULL/`[]`) ou cor sem sigla =
FALTA `N cor(es) sem SKU até a cor (ex.: <cor>)` (só com `ref_sku` marcado; hoje atinge 1 produto na French e 2 na Delight — avisar o dono no deploy) e o produto
não fica integrável (produto sem REF já era falta `REF`, sem ramo especial). **SKU do pai = o SKU completo MENOS SÓ o tamanho** (Formato do SKU da loja sem a parte
`tamanho`; o separador `tamanho|próx` vira `ant|próx`); no futuro o código do fornecedor entra no SKU (posição ainda não fixada pelo dono) e o pai o herda sem mudar esta regra.
**`300000` (schema):** `integracao_linhas` ganha `variante_key uuid` e `tamanho_key text` (nullable); o CHECK `integracao_linhas_tipo_chk` passa a 3 valores
(`produto|pai|variante`); índice único parcial `integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo = 'pai'` (23505 traduzido em `erro-mensagem.ts`,
como o B4); helper NOVO `_sku_config_sem_tamanho(jsonb)` (IMMUTABLE STRICT, REVOKE dos 3) ⇄ espelho TS `formatoAteCor` (anti-drift
`tests/fixtures/sku-ate-cor-casos.ts` × `sku-sem-tamanho-antidrift`/`sku-ate-cor-formato`). **`310000` (retrato):** o marcador vai a **`v=6`** e o retrato grava,
entre a linha `produto` e as `variante`, 1 linha `tipo = 'pai'` por `variante_key` (ordem: produto · pai A · A×t… · pai B · …) — `nome` = R4 sem tamanho, `ref_sku`
= SKU até a cor, `titulo` R8, `cor_base`/`cor_apelido`, `tamanho` null e o resto REPETIDO do produto; `foto`/`aviamentos` ficam na linha `produto` e a API os repete
em cada pai; a filha segue no MESMO formato do pai; o retrato devolve também `pais[]` (`{variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome,
titulo}`, irmã de `meta`) para a tela; `integracao_marcar` grava as 2 chaves (Log `integrar` = `{campos, sublinhas, pais}`); `_integracao_exemplo` (modo teste)
ganha o pai "<nome> Cor Exemplo"/`EXPLnnnn-COR` + P/M, com `variante_key = md5('exemplo-pai-N')::uuid` (IMMUTABLE). **`320000` (leitura):** `_integracao_ler` e
`integracao_gerar_json_ler` devolvem `variante_key`/`tamanho_key` na linha (a MESMA troca de texto nas 2; página, cursor e confirmar continuam POR PRODUTO) e
`integracao_listar` compara `pai`+`variante` SÓ com retrato GRAVADO `v>=6` (guarda igual à da R8) e devolve `pais` — mudar o Formato do SKU ou a sigla de cor acende
`sublinhas` no "i" (precedente I3/P-128). **md5 ANTES → DEPOIS das 6 funções:** `_integracao_retrato_core` 6727ce08 → 73cc7ed7 · `integracao_marcar` da016da4 →
cef15b54 · `_integracao_exemplo` 31cfcae7 → 07f7da73 · `_integracao_ler` 1ac58b34 → adfa6a2b (a 1ª redefinição desde a A2: o pino 1ac58b34 deixa de valer — A2 acima
e anti-drift `integracao-11-gerar-json`) · `integracao_gerar_json_ler` 5ba46a17 → afd57bd3 · `integracao_listar` 5fd15e4b → de5de4e2 (+ helper 4646501a;
ACL/atributos iguais aos de antes; `_exportar_produtos_core` 894a1594 NÃO foi tocado). **Site:** `montarResposta` (`resposta.ts`) monta 1 objeto por pai
(`variantes` = as linhas `variante` do mesmo `variante_key`); **`cor_chave`** = 5ª chave de IDENTIFICAÇÃO (`produto_id, cor_chave, loja_id, loja_nome,
integrado_em`) = o `variante_key` (uuid estável de cor+apelido), RESERVADA (`CHAVES_RESERVADAS`), em todo item (pai E filha) e SEMPRE presente (`null` SÓ no produto
SEM variantes: sem linha `pai`, 1 objeto com `cor_chave: null` e `variantes: []`; produto com tamanho e sem cor tem pai com `cor_chave` preenchida — a de
`_sku_variante_key(NULL,NULL)`); **`pagina.produtos`** = nº de MODELOS da resposta —
`limite`/`maximo`/cursor/confirmar seguem contando PRODUTOS (D21 "a família nunca se divide"), então `produtos[]` pode ter MAIS itens que `limite`
(`RespostaLer.pagina` de entrada segue `{limite, maximo}`); ligação no ERP: pai = `produto_id` + `cor_chave`, variante = `produto_id` + `ref_sku`. `validarFormato`
falha fechado (500) com pai repetido, `variante_key` vazia ou variante sem pai. **A1 (bug do 53º/tecav, corrigido junto):** o banco entrega `aviamentos` POSICIONAL
e o site o tratava como chave reservada (500 em toda chamada de loja com o campo marcado); `traduzirAviamentos` converte antes de validar (rota, modo teste, Gerar
JSON e `montarResposta`). Telas: `produtos.ts` (`retratoDe` com 3 tipos), `IntegrarDialog` "Pais por cor N · Sublinhas M", Gerar JSON "N produtos · M pais por cor",
Log ("1 pai por cor"/"N pais por cor"), aba API ("Linhas (produto + pais + sublinhas)": o número é o `count(*)` de `integracao_linhas`, que inclui a linha do
produto) e Integração › Produtos com as sublinhas sob 1 cabeçalho por cor (só leitura); o resumo do `IntegrarDialog` também mostrava "[object Object]" na célula de
aviamentos (mesmo bug do 53º; `LinhaPrevia.aviamentos` + `textoAviamentos`);
**Manual da API** (identificação por cor, `cor_chave`, `pagina.produtos`, exemplos, FAQ, checklist; o `titulo` do pai leva a cor; `cor_chave: null` só sem variantes) + 1 frase no
Exportar ("SKU · Até cor") e no Importar fotos por cor. **Impacto cruzado (mapa-impacto):**
Exportar dados lê só `integracao_produtos.estado` (selo travado) — o nível "Até cor" é a REFERÊNCIA do SKU do pai (mesma regra; o inline do
`_exportar_produtos_core` e o do `_exportar_armario_core`, "SKU PAI" do Armário, ficam: trocar pelo helper = débito); Importar fotos por cor usa a mesma regra
(`formatoAteCor` = espelho oficial); Dashboard/OTB/Custo (`_custo_previa_lista`, `_e1_correcao_*`, `fn_modelo_versao_congelar_aplicar`) leem só `integracao_produtos.estado` —
sem mudança; o Relatório não lê a Integração nem o `sku_config` (conferido no banco: nenhuma função `_relatorio_*` cita `integracao_*` ou `sku_config`; o "achado" do mapa-impacto em
`relatorio_export_colaboradores` é só o NOME da migration `20261219120000`, que também redefiniu o `_exportar_produtos_core` — Exportar —, e é ele quem lê o `sku_config`); Regerar SKU (`_regerar_pulo_integracao`: `EXISTS integracao_linhas`) pula igual; `_integracao_confirmar`, `integracao_gerar_json_confirmar` e
`integracao_desfazer` agem por `modelo_id` (a linha `pai` entra junto, sem mudança); a trava é por produto, igual (nenhum gatilho novo) — o SKU do pai depende de
`sku_config`/`cores.sigla_sku`, NÃO travados; foto por cor (`modelo_variante_fotos`) e peso por cor do comprado NÃO entram (card separado, com trava). **Ida:**
banco ANTES do site (site novo + banco velho: produto SEM variantes sai pelo fallback do produto sem pai, mas produto COM variantes e sem linha `pai` derruba a resposta INTEIRA da página que o contém (500:
`validarFormato` falha fechado e lança por página, não só por aquele produto), por isso o banco vai antes e o Passo 0 exige 0 integrável; publicar o site logo depois); a `300000` toma AccessExclusive em
`integracao_linhas` por ms (HORÁRIO CALMO; `lock_timeout 1500ms`, 55P03 = nada mudou, rodar de novo), `310000`/`320000` só catálogo; o retrato custa mais (T2: ≈ +29%, ≈ +0,7
ms/produto, medido numa cópia compartilhada e ruidosa; a revisão final, com a cópia quieta, mediu o bloco novo do SKU em ≈ +3% e não viu motivo para otimizar; só
`listar`/`previa`/`marcar` o chamam). **Volta LIFO:** SITE → `320000_down` → `310000_down` (apaga as linhas `pai` e devolve os 3 textos) →
`300000_down` (recusa com pai vivo; CHECK volta a 2 valores; colunas/índice/helper FICAM) → `300000_down_drop` opcional (AccessExclusive, horário calmo; com
`variante_key`/`tamanho_key` gravados exige `SET LOCAL app.confirmo_apagar_pai_cor='sim'`) — só então os inversos da tecav (`20261220110000_down`/`100000_down`,
cuja guarda exige o retrato 6727ce08). **Guardas LIFO (Ruling P7):** o `310000_down` e o `300000_down_drop` RECUSAM (P0001, ASCII,
nada muda) enquanto a `320000` estiver viva — `_integracao_ler` no texto dela (md5 adfa6a2b); a ordem certa é `320000_down` → `310000_down` → `300000_down` →
`300000_down_drop`.
**Inversos/idas ANTIGOS que recusam (md5) com a `320000` viva:** Gerar JSON `20261102100000` (ida e `_down`), A2 `20261030130000`, tecav `20261220100000`, I3b
`20261030110000`, r8a `20261103190000` (a ida, o `_down` e o `_down_drop`) e a ida da r8b `20261103191000`; `20261007150000_integracao_6_api_down` apaga `_integracao_ler` SEM
conferir. Integrável marcado DEPOIS da ida (nasce `v=6`) e voltado pelo `_down` fica com retrato `v=6` sem linhas `pai`: a API velha o entrega como antes; re-marcar
refaz. Harness: gancho `PAICOR_TXN=1` (`db.ts`, no fim da cadeia), `tests/integration/paicor-helpers.ts` (`aplicaPaiCor`, `voltaPaiCorSePreciso`,
`md5PaiCorSucessor`) e `integracao-12-pai-cor.test.ts`; ⚠️ o gancho segura AccessExclusive em `integracao_linhas` até o fim da txn (teste de OUTRA frente com 2ª
conexão nessa tabela leva 55P03 só nesse modo).

- **Integração (R14; Achados MÉDIOS + LEVES, out/2026):** SKU desatualizado é falta; sublinhas são comparadas; Voltar/Desfazer recalculam o preço; vincular
  produto traz a REF ao card. P-199: "abrir card" abre o Sheet no lugar.

- **Integração/API + tecido e aviamento (53º; `20261220100000_integracao_tecav` + `20261220110000_integracao_tecav_reprocesso`;
  ⚠️ prefixo `20261220*` compartilhado com o 49º — aplicar por NOME EXATO):** 2 campos opcionais novos (vazio não é falta nem trava):
  `subcategoria_tecido` (texto, só do Tecido 1, MARCADO por padrão) e `aviamentos` (array `{categoria, subcategoria}` 1 por linha do BOM,
  sem deduplicar, SÓ no produto, DESMARCADO por padrão); comprados = null/`[]`. Layout 21 → 23, retrato `v` 4 → 5,
  colunas novas em `integracao_linhas`; a API aninha `aviamentos` no objeto do produto (`src/lib/integracao/campos.ts`). **MUDA o contrato
  da API → avisar o ERP.** A `110000` é correção única (config ganha `subcategoria_tecido`; integráveis v=4 reprocessados com assinatura
  refeita; INTEGRADOS intocados; backup `_bkp_integracao_tecav_reprocesso`). **Volta LIFO:** SITE → `110000_down` (só quem segue integrável
  com a assinatura do reprocesso) → `100000_down` (9 funções de volta; colunas ficam inertes) → inversos da R8/I3.

## Campos obrigatórios e a Integração (Deploy E, no ar desde o 70º (28/dez); R7, I-4; `campos-obrigatorios.md`)

- **O Salvar da Integração** (`integracao_salvar`) leva a trava, com a regra 3, **tudo ou nada**: com vários produtos, um bloqueado segura todos (uma recusa com todos os cards). Vale também para APAGAR NCM, título ou descrição que sejam obrigatórios. Só as Keywords da loja (`_itens: []`) não tocam card e passam. Preço do card interno: como no Sheet.
- Card parado pelo obrigatório não fica integrável: `_integracao_gates` lê `_kanban_status_gate`, que herda o teto; o card só fica integrável quando chegar à coluna. Os obrigatórios da loja são outro mecanismo que os da Integração.

## Grade do comprado × Integração (Deploy E, parte d, "E2"; no ar desde o 70º (28/dez))

A E2 muda os VALORES das quantidades por cor (e `qtd_total`) que o retrato e a API entregam, nunca o FORMATO: **sem aviso ao ERP** (invariante 14 intacta: mudar o formato avisa; mudar valor, não). A trava da Integração continua valendo no espelho: produto integrado/integrável não troca cor pela OC (`integracao_travado: variantes`); o acerto da ida pula esses casos (`pula_integrado_cor`, critério da função da OC: chaves do item × `variantes_chaves`, T7-r3). A grade planejada muda pelo espelho e a Integração lê o valor de HOJE, como sempre.
