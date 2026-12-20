# Integração: releases antigas, Lançamento, Status/Lacrado/Molde

> Leia ao mexer em: Release 4, 6, I3, R8 e os campos de lançamento, status, lacrado e molde no retrato; leia junto de `integracao-api.md`.

**Release 4 (29/set) — cor no nome das sublinhas + Produtos até 500:** sublinha (variante×tamanho)
passa a se chamar **nome do produto + COR (por extenso) + tamanho** (ex.: "Vestido Suelen Preto PPP"),
tanto na Integração quanto na API. **P-126**: a loja escolhe em Config da Loja › Formato do SKU —
"Cor no nome da sublinha (Integração): Cor base | Apelido" — guardado em
`tenant_config.sku_config.cor_no_nome` (`'cor_base'|'cor_apelido'`); sem a chave, o padrão é DERIVADO
das `partes` (`cor_apelido` se `partes` contém `cor_apelido`, senão `cor_base`; sem backfill). Apelido
sem apelido na variante cai pra cor base; sem cor, fica só nome+tamanho (como hoje). `partes: []`
(loja "Sem formato") continua guardando a chave e valendo — ver seção SKU automático. Migration
`20261013100000_integracao_nome_sublinha_cor.sql` (helpers novos IMMUTABLE `_integracao_cor_no_nome`/
`_integracao_nome_sublinha`; retrato ganha marcador `v=2`, era `v=1`; a migration toma
`LOCK TABLE integracao_produtos, integracao_linhas IN EXCLUSIVE MODE` pra fechar a corrida com
`integracao_marcar` durante o reprocesso). **P-127 B**: na aplicação, produtos **integráveis**
(retrato `v=1`) são REPROCESSADOS — SÓ o nome (a assinatura HMAC é refeita); **integrados** ficam
intocados. A migration final grava **1 registro de Log "Editar — Sistema" por produto integrável
reprocessado** — TODOS eles, inclusive os cujo nome de sublinha não mudou (`sublinhas: 0` no
detalhe do registro); não é condicionado a ter mudado algo. **P-128 A**: trocar a escolha depois
NÃO reprocessa o que já é
integrável/integrado (só passa a valer pro que for marcado Integrável a partir de então — pra
reaplicar num produto já marcado, é Voltar + marcar de novo). **P-129 A**: no reprocessamento, a cor
vem do RETRATO gravado quando o campo Cor base/Apelido estava marcado (coerente com a coluna de cor
que a API já entregou); senão vem do cadastro vivo. **P-130 A**: `integracao_listar` ganhou parâmetro
opcional `_limite int DEFAULT 50` (máx 500 — acima disso, `RAISE P0001` ASCII); Integração › Produtos
passou a carregar até 500 produtos de uma vez (era paginado a 50), com ordenação clicável em TODA
coluna da tabela e **Estado em 4 níveis**: vermelho "Faltam dados" / âmbar "Pronto para integrar"
(= `podeIntegrarAgora`: completo && !moduloBloqueado && !reprovado; renomeados de "Não integrável —
faltam dados"/"Não integrável — completo" pelo dono em P-133 A, 29/set — cor/lógica de cada nível
NÃO mudaram) / Integrável / Integrado — com filtro por esses 4 níveis; paginação de verdade só
entra em cena acima de 500. **Ordem de aplicação (LIFO, como toda migration da Integração): banco
ANTES do site** — na volta, o inverso desta migration é o PRIMEIRO passo da Integração (LIFO: desfaz a
mais recente primeiro; o antigo `volta-producao.sh` não existe mais — a ordem vai no kit de cada deploy).
**Release 6 — Preço anterior e Título por versão (P-146..P-159, `20261018100000` + `20261018110000`):** o
"Preço anterior" e o "Título" automáticos (`NULL`) do RETRATO passam a vir da **versão anterior** (helper
`_modelo_automaticos`/`_modelo_versao_anterior`; ver parágrafo do Sheet F3.6). Efeito na Integração: v2+ cuja anterior não
tem `preco_venda` digitado fica com `preco_anterior` VAZIO e, se o campo está marcado, conta como **falta** ("Faltam dados"
— P-159 A: "não ter é sinônimo de não integrável"); integrável/integrado mantêm o retrato congelado (o "i" avisa). A troca em
`_integracao_retrato_core` mantém o marcador `'v',2`. RPC nova só-leitura `integracao_versoes_integradas` (T5, DEFINER +
`_integracao_exige(false)` + tenant + REVOKE): compara com o RETRATO gravado da maior versão menor já Integrável/Integrada.
**Integração › Produtos**: linha marcada "vN já integrada" (borda esquerda âmbar + selo), hover com a **comparação de
variantes** (iguais/novas/saíram) e filtro **local** "Versão" (sobre a lista carregada, até 500; não é estado do servidor).
Só aviso — não bloqueia. Plano (rulings no fim PREVALECEM) e revisões:
`.claude/worktrees/preco-anterior/.superpowers/sdd/2026-09-30-preco-anterior/`.
**Release I3 — campos informativos (out/2026, P-217..P-221; `20261030100000` I3a + `20261030110000` I3b + `20261030120000`
I3c; plano `.superpowers/sdd/2026-10-02-integracao-3-campos/plan.md`, RULINGS no fim; migrations GERADAS por `mig/gerar.mjs`
do mesmo diretório — troca de texto exata sobre o `pg_get_functiondef` vivo, guarda md5 antes/depois):** o layout passa a 21
— 19 Coleção (`colecao`), 20 Categoria do Tecido Principal (`categoria_tecido`), 21 Linha (`linha`), DEPOIS da Foto — e são
**NÃO obrigatórios** (`_integracao_opcionais()`): vazio NÃO é falta e NÃO travam nada (a trava é por nome de campo e eles não
têm coluna). **Padrão marcado = 20** (`_integracao_padrao()` = layout[1:17] ‖ layout[19:21]; Foto segue desmarcada):
DEFAULT de `integracao_config.campos`, `_integracao_cfg` (linha ausente), loja nova e `reset_loja`; `integracao_config_ler`
devolve `padrao` e `opcionais` (espelho TS `CAMPOS_PADRAO`/`CAMPOS_OPCIONAIS` em `src/lib/integracao/campos.ts`, anti-drift
`tests/unit/integracao-campos-i3.test.ts`). **Fonte ÚNICA dos valores = `_integracao_extras(modelo)`** (DEFINER, EXECUTE
revogado dos 3; usada pelo retrato E pelo reprocesso; todo cadastro lido filtrado pela LOJA do modelo — id de outra loja = vazio): Coleção = a MESMA regra do filtro Coleção (`_integracao_base`: nome da
coleção, senão o texto livre); Linha = nome da linha do card (mesma loja); Categoria do Tecido Principal = interno (inclusive
Acessórios) → categoria PRINCIPAL do artigo do **Tecido 1** (`modelo_tecidos` tipo 'tecido' numero 1, o mais antigo;
`artigos.categoria_tecido_id`, vazia = a 1ª por nome de `artigo_categorias_tecido`); revenda/importado → o campo do produto
(invariante 13): Acessórios = Material do aviamento, senão Categoria do tecido. `_integracao_retrato_core` lê os 3 numa só
chamada (só se algum marcado), as sublinhas HERDAM do produto e o marcador do retrato vai a **`v=3`** (único leitor de `v` é
`integracao_listar`, `<> 1`); `integracao_linhas` ganhou as colunas `colecao`/`categoria_tecido`/`linha` (gravadas por
`integracao_marcar`, lidas por `_integracao_valores`) — integrados ANTES da mudança vêm `null` na API; modo teste =
"Coleção Exemplo"/"Malha"/"Casual". Mudar coleção/linha/Tecido 1 de um integrável é ACEITO (o "i" `retrato_difere` aponta).
**I3c = correção única** (P-217 A + P-220 A): toda config ganha os 3 (rev + 1, Log 'campos' "Sistema (campos informativos)") e
todo INTEGRÁVEL sem eles ganha os 3 valores no retrato (produto + sublinhas; o resto byte a byte igual), assinatura refeita,
rev + 1, linhas da API e 1 Log 'editar' (`reprocesso: 'campos_informativos'`) por produto; backup `_bkp_i3c_reprocesso` (RLS
sem policy + REVOKE ALL); INTEGRADOS INTOCADOS; teto 1000 (Passo 0 conta os integráveis); idempotente. **Volta LIFO:** SITE →
`120000_down` (devolve só quem segue integrável com a assinatura do reprocesso; integrado depois fica e é RELATADO; config volta
onde a diferença é exatamente a da ida) → `110000_down` (tira as 3 chaves de TODA config, DEFAULT de volta, 8 textos de antes;
recusa enquanto a I3c estiver aplicada) → `100000_down` (recusa enquanto a I3b estiver) — tudo ANTES dos inversos da L9/L8/R14
(`20261024200000_down` exige o retrato bfcd6aba; `20261013100000_down` exige `_integracao_exemplo` a7b0687f; o `_down` da L8
exige os `_salvar_produto_*_core` dela). Os inversos NÃO têm DROP (as 3 auxiliares e as colunas ficam inertes); os
`_down_drop` são separados e opcionais. ⚠️ Site velho + banco novo: salvar a aba Campos com o site velho APAGA as 3 chaves —
publicar o site logo depois do banco.

**Release R8 — título das sublinhas (out/2026, P-301 B/P-302 A/P-303 A; `20261103190000` + `20261103191000`):** o `titulo` da
sublinha (variante×tamanho), na Integração › Produtos e na API, = título EFETIVO do PAI com a COR inserida antes do ÚLTIMO `" | "`
(sem `" | "` → cor no fim; sem cor → igual ao pai; sem tamanho). A cor é a MESMA do nome da sublinha (`_integracao_cor_no_nome`:
cor base | apelido, apelido vazio → cor base). **Calculado, não editável na filha** (a tela só mostra o texto do servidor + o "i" de
sublinhas). Fonte única `_integracao_titulo_sublinha(titulo, cor_base, apelido, modo)` (SQL IMMUTABLE, sem definer, REVOKE dos 3) ⇄ TS
`tituloSublinha` (`src/lib/integracao/titulo-sublinha.ts`; fixture `tests/fixtures/titulo-sublinha-casos.ts`, 31 casos; anti-drift
SQL×TS, fuzz de 4000 casos = 0 diferença). `_integracao_nome_sublinha` NÃO mudou. `_integracao_retrato_core` grava o título no retrato
(e `integracao_marcar` em `integracao_linhas.titulo`); `_integracao_exemplo` (modo teste) mantém o título do produto
("Produto Exemplo N - exemplo") e a sublinha vira "… - exemplo Cor Exemplo". **O marcador do retrato vai a `v=4`** (era 3; o único
leitor de `v` segue sendo `integracao_listar`): ela compara o título da sublinha **SÓ com retrato v≥4** — integrado v=3 não acende
aviso falso (a API dele já entregou o herdado). ⚠️ Num integrável v=4, mudar o TÍTULO do produto acende `titulo` E `sublinhas` no
"i"; mudar a cor da variante acende `sublinhas` mesmo com Cor base/Apelido desmarcados. **Reprocesso (191000, ida automática,
padrão I3c):** todo INTEGRÁVEL v=2/3 ganha `v=4`, assinatura refeita, `rev+1` e 1 Log 'editar' "Sistema (título das sublinhas)" —
mesmo sem `titulo` marcado (então `sublinhas: 0`); com `titulo` marcado só o TÍTULO das filhas é refeito (base = título do RETRATO,
nunca o vivo; cor pela P-129; modo = escolha ATUAL da loja). **INTEGRADOS intocados** (byte a byte). Backup `_bkp_r8_titulo_sublinha`
(RLS sem policy + REVOKE ALL; FICA depois da volta). Trava: `LOCK TABLE integracao_produtos, integracao_linhas IN EXCLUSIVE MODE`
(leituras passam; marcar/voltar/desfazer/confirmar/Gerar JSON esperam), `lock_timeout 500ms` (55P03 = nada mudou), teto 1000.
**A ida RECUSA inteira (P0001, nada muda)** se algum integrável tem retrato v=1/sem v (ou v ∉ {2,3}), variante de sublinha que precisa
da cor viva e não existe mais no cadastro, ou `integracao_linhas.titulo` ≠ retrato numa linha que ela não reescreve — o **Passo 0
`supabase/consultas/urg_r8b_passo0.sql`** (1 linha por loja) conta os 3 abortos: **PARE se `total_aborta > 0` ou
`total_a_reprocessar > 1000`**; anotar os integrados (têm de ser os mesmos depois). Idempotente. **Volta LIFO:** SITE → `191000_down`
(devolve retrato/assinatura/títulos só de quem SEGUE integrável com a assinatura do reprocesso; integrado/voltado/re-marcado depois FICA
e é relatado) → `190000_down` (devolve as 3 funções; o helper e os v=4 já gravados ficam) → inversos da A2/I3. ⚠️ A
volta da Integração (hoje no kit de cada deploy; o `volta-producao.sh` antigo não existe mais) TEM de começar por esses 2 ("viva" = o
reprocesso ainda tem EFEITO, não "o backup existe"). ⚠️ O `_down` da I3a (`20261030100000_down`) NÃO recusa com a R8 viva (guarda negativa): só a LIFO protege; integrável
marcado DEPOIS da 190000 (nasce v=4, sem backup) não é revertido por nenhum `_down` (mantém "título + cor" até ser re-marcado).
Banco ANTES do site (site velho + banco novo = ok).
**Lançamento configurável (dez/2026; Cadastro › Atributos › Lançamentos) — volta LIFO e inversos ANTIGOS que recusam:** a ida
(`20261230100000_lancamento_opcoes`) acrescenta 1 INSERT ao `_seed_tenant_defaults` (md5 `68fa8c35` → `eb4068c2`) e cria 2 RPCs de escrita
que CITAM `_seg_exige_pagina`. Com ela viva: o inverso da Integração 1 (`20261007100000_integracao_1_tabelas_down`) RECUSA (guarda md5 do
seed: só aceita o ANTES ou o ANTES + o trecho da Integração) e o `_down_drop` da S3a (`20261101100000`, DROP do helper) RECUSA enquanto as
RPCs o citam; o `_down_drop` da Modularidade T1 (`20261103100000`) só varre `_exige_modulos`/`_tenant_modulo_ligado` e NÃO recusa por causa dela
(a ordem LIFO é a mesma). Toda recusa é P0001 e nada muda. Ordem: SITE → `20261230100000_lancamento_opcoes_down` (NEUTRO: seed de volta ao
ANTES, RPCs neutras, `_relatorio_catalogo` de volta ao rótulo "Semana"; a TABELA e os dados FICAM) → os inversos acima; `_down_drop`
opcional DEPOIS, horário calmo, e a tabela só cai com `SET LOCAL app.confirmo_apagar_lancamento_opcoes = 'sim'`. O roteiro
`.superpowers/integracao/mig/volta-producao.sh` não existe mais no repositório: o kit de deploy usa
`savepoints/deploy-lancamento-2026-12-11/kit/` (README, ida, volta, volta-drop, passo0). Harness: gancho `LANC_TXN=1` (`db.ts`) e `voltaLancamentoSePreciso`
(`tests/integration/lanc-helpers.ts`; chamado antes do inverso 1 em `integracao-helpers.ts`, dos `S3A_DOWN_DROPS` em `voltaS3a(c, true)` e
dos `_down_drop` da Mod nos testes `mod-1/2/3`). Remover a ÚLTIMA opção da loja é recusado (`lancamento_ultima_opcao`).
**Status/Lacrado/Molde (dez/2026; `20261230110000_status_lacrado_molde`; desenho `docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md`):**
o valor gravado `status_planejamento = 'planejado'` NÃO muda — só o NOME na tela ("Em desenvolvimento"); `aprovado` é valor NOVO (escolhido à mão) e vale
onde `planejado` vale (libera o Enviar Ordem de Criação; conta em Desenvolvimento no comprado sem Ordem). Lista única e ordem: Em planejamento · Em
desenvolvimento · Aprovado · Reprovado (`src/lib/status-planejamento.ts`, pura; espelho SQL no Exportar e no Relatório, anti-drift em
`status-lacrado-molde.test.ts`). **A ida** (BEGIN…COMMIT; AccessExclusive curto em `modelos`, metadata-only: HORÁRIO CALMO; 55P03/40P01 = nada mudou, rodar
de novo): 2 colunas em `modelos` (`lacrado boolean NOT NULL DEFAULT false`, `molde text`, NULL = vazio) + 5 funções por troca de texto exata sobre o texto da
PRODUÇÃO: `salvar_card_planejamento` (`lacrado`/`molde` entram na lista FECHADA do `_header`; `lacrado` só booleano JSON — senão `P0001 lacrado_invalido:
esperado true ou false` e nada grava; `molde` aparado nas pontas, vazio = NULL; header sem as chaves NÃO mexe nos valores), `_dashboard_colecao_core`/
`_dashboard_producao_core` (comprado sem Ordem entra em Desenvolvimento com `COALESCE(status,'') IN ('planejado','aprovado')` — o COALESCE é obrigatório,
NULL segue no Planejamento), `_exportar_produtos_core` (3 chaves `status_planejamento` com o nome da tela, `lacrado` Sim/Não, `molde`: escalares do produto,
nível 1 repetido no 2; espelho `campos-export.ts`, só leitura em `colunas-editaveis.ts`) e `_relatorio_dim_sql` (rótulo da dimensão `etapa_planejamento`; a chave
crua não muda). NÃO mexe: wrapper `exportar_produtos`, `_relatorio_catalogo`, `_seed_tenant_defaults`, `otb_excluir_colecao`. Lacrado (até o 63º) não trava nada — desde o 64º trava a grade planejada, com botão e permissão próprios, e o `lacrado` do `_header` só passa se igual ao gravado (ver "Deploy 64º" › (b)); não é
requisito de kanban e não vai a Dashboard; Integração/API e Importar não mudam. **md5 ANTES (= produção) → DEPOIS:** `salvar_card_planejamento` ca8207f3 → a0a165eb;
`_dashboard_colecao_core` e216bde5 → 4811dba2; `_dashboard_producao_core` 2faa3210 → 25c3e6b8; `_exportar_produtos_core` d98c7e58 → 894a1594;
`_relatorio_dim_sql` 6f090bc8 → aee3188d (a guarda recusa, P0001 `slm_dep:`, se algum vivo não é nem o ANTES nem o DEPOIS); no 64º a 500000 leva esses dois a `7f0f4c48`/`e9b91b8f` e o `20261230110000_down` RECUSA com ela viva (ver "Deploy 64º" › (b)). **Banco ANTES do site**
(site novo + banco velho = o Salvar do Sheet recusa `header_campo_invalido: lacrado,molde`). **Volta LIFO:** SITE → `20261230110000_down` (NEUTRO: devolve os 5
textos; as colunas e os valores FICAM; ⚠️ SITE ANTES do `_down` — site novo + banco neutro = TODO Salvar do Sheet recusa) → `20261230100000_down` → …;
`_down_drop` opcional DEPOIS (DROP COLUMN: AccessExclusive em `modelos`; com `lacrado = true` ou `molde` preenchido exige `SET LOCAL
app.confirmo_apagar_lacrado_molde = 'sim'`; sem o `_down` antes recusa). **Dados que NÃO voltam sozinhos:** o STATUS `aprovado` já gravado — o `_down` não mexe
em nenhum card (as colunas `lacrado`/`molde` e os valores também FICAM). Card em `aprovado` continua `aprovado`; no site VELHO ele aparece SEM status (o Select
antigo só conhece 3 opções) e o gate antigo do Enviar Ordem (`!== "planejado"`) o BLOQUEIA até alguém passá-lo a Planejado (pelo Sheet ou pelo BulkEdit); o
comprado sem Ordem em `aprovado` volta para o balde Planejamento dos Dashboards; e um filtro "Status = Aprovado" já guardado (`useUserPref`) segue filtrando a
lista sem a opção visível — limpar o filtro Status salvo. Nada quebra nem se perde (o Salvar do site velho mantém `aprovado`). **Inversos ANTIGOS que recusam (P0001, nada muda) com a ida viva — desfazer esta antes:**
`20261221120000_fechamento_travas_down` (`salvar_card_planejamento`), `20261103120000_mod_kanban_colecao_down` (os 2 Dashboards), `20261226100000_exportar_lancamento_down`
e `20261219120000_relatorio_export_colaboradores_down` (`_relatorio_dim_sql`/`_exportar_produtos_core`). Harness: gancho `SLM_TXN=1` (`db.ts`), `tests/integration/slm-helpers.ts`
(`slmViva` = md5 de `salvar_card_planejamento` no DEPOIS, NÃO "a coluna existe": o `_down` deixa as colunas; `aplicaSlm`, `voltaSlmSePreciso`, `md5SlmSucessor` — pino
antigo igual a um ANTES aceita o DEPOIS); `voltaSlmSePreciso` roda antes dos inversos acima nos testes que os aplicam. ⚠️ `SLM_TXN=1` segura AccessExclusive em
`modelos` até o fim da txn: teste com 2ª conexão em `modelos` leva 55P03 só nesse modo (mesma classe do `MOD_TXN`).
