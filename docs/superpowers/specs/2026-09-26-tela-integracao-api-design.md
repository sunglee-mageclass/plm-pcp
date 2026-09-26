# Tela de Integração + API por loja — desenho (spec)

**Data:** 26/set/2026 · **Branch:** `integracao/desenho` (a partir da linha principal `e6bdfdde`)
**Pedido verbatim:** `.superpowers/estudos/2026-09-25-tela-integracao-pedido.md` (item 7 + 3 complementos).
**Decisões do dono (painel):** P-60 B · P-61 A · P-62 A · P-63 A · P-64 A · P-65 A · P-66 A · P-67 A · P-68 B · P-69 A ·
desenho aprovado por partes: P-70 A (dados/estados) · P-71 A (tela + mockup antes do código) · P-72 A (API) · P-73 A (trava).
**Entrega:** 2º deploy (P-68 B) — o 1º deploy leva o que já está pronto (fix "salvar rápido" + P-58/P-59).

## 1. Objetivo

Uma tela onde quem tem permissão organiza os produtos da loja para serem LIDOS por um programa externo (e-commerce/ERP)
através de uma API do próprio sistema. O programa externo leva um retrato fixo e conferido de cada produto; o que foi
levado fica travado no banco; tudo é auditado. Um erro depois de enviado é de responsabilidade de quem confirmou (texto
do alerta do dono) — não existe "corrigir depois pelo sistema"; só o super admin desfaz a integração, com motivo.

## 2. Glossário

- **Campos da API** — o conjunto de campos marcados (checkboxes) POR LOJA. Marcado = entra na API **e** é obrigatório
  para integrar (P-60 B). Os marcados seguem SEMPRE a ordem fixa do layout do pedido; não marcado sai.
- **Linha do produto** — 1 por produto. **Sublinhas** — 1 por variante × tamanho (as linhas de SKU do produto).
- **Estados** — `nao_integravel` → `integravel` → `integrado` (seção 4).
- **Retrato** — o conteúdo exato (colunas + linhas + fotos) calculado pelo BANCO no momento em que alguém confirma o
  alerta. É o que a API entrega; nunca o dado ao vivo.
- **Tabela espelho** — o retrato gravado em linhas numa tabela só para a API.

## 3. Campos, ordem e fontes (P-60 B, Parte 1)

Ordem fixa (layout do pedido). A coluna "só variante" é vazia na linha do produto.

| # | Coluna | Linha do produto | Sublinha (variante × tamanho) | Fonte |
|---|---|---|---|---|
| 1 | Nome | nome do produto | nome do produto + " " + tamanho (sem a cor — o SKU diferencia) | `modelos.nome` |
| 2 | REF / SKU | REF | SKU | `modelos.ref` / `modelo_skus.sku` |
| 3 | Preço anterior | ✓ | ✓ (mesmo do produto) | `modelos.preco_anterior` |
| 4 | Preço de venda | ✓ (varejo) | ✓ | `modelos.preco_venda` |
| 5 | Peso | ✓ | ✓ | `modelos.peso_kg` |
| 6 | NCM | ✓ | ✓ | `modelos.ncm` |
| 7 | Preço de custo | ✓ | ✓ | o MESMO número do Sheet: real quando existe, senão previsto (`custo_unitario_modelos`) |
| 8 | Cor base | — | ✓ | nome da cor base da variante |
| 9 | Cor apelido | — | ✓ | nome do apelido (vazio se não houver) |
| 10 | Tamanho | — | ✓ | lado do tamanho conforme `modelos.tamanho_tipo` (Letra/Número) |
| 11 | Título para a página | ✓ | ✓ | `modelos.titulo_pagina` |
| 12 | Descrição | ✓ | ✓ | `modelos.descricao_produto` |
| 13 | Keywords | ✓ | ✓ | `tenant_config.keywords` (texto da loja) |
| 14 | Metatag Description | ✓ | ✓ | = Descrição |
| 15 | Comprimento | ✓ | ✓ | `modelos.comprimento_cm` |
| 16 | Largura | ✓ | ✓ | `modelos.largura_cm` |
| 17 | Altura | ✓ | ✓ | `modelos.altura_cm` |
| 18+ | Foto 1..N (só se "Foto do Modelo" marcado) | ✓ | — | `modelos.fotos_modelo[]`; revenda/importado: `produtos_acabados.foto_url` / `produtos_importados.foto_url` |

- Obrigatório = todo campo marcado precisa estar preenchido no produto E em todas as sublinhas que o usam (ex.: SKU
  marcado ⇒ toda variante × tamanho com SKU). Sem sublinhas quando SKU/cor/tamanho estão marcados ⇒ não integrável.
- Keywords/Metatag são texto da loja/descrição — não bloqueiam por conta própria além do "preenchido".
- Mudar a seleção de campos vale para as PRÓXIMAS integrações; retratos já gravados não mudam (P-60 B, consequência).

## 4. Estados e transições (Partes 1 e 4; P-63 A, P-64 A)

| Estado | Como entra | Trava? | Como sai |
|---|---|---|---|
| `nao_integravel` | padrão; ou toggle de volta; ou super admin desfez | não | marcar integrável (se completo) |
| `integravel` | alguém com EDITAR confirma o alerta | SIM (campos marcados + SKUs + "Tamanho em") | toggle de volta (EDITAR), SÓ se a API ainda não levou |
| `integrado` | a API entregou o produto numa resposta com sucesso | SIM | SÓ super admin "Desfazer integração" com motivo → `nao_integravel` |

- **Vermelho** = não integrável e falta campo marcado (hover "i" lista quais); neutro = completo, ainda não marcado.
- Reprovados não aparecem (P-61 A). Três origens: fabricado, revenda, importado; qualquer etapa.

## 5. Dados (banco)

Tabelas novas (todas com `tenant_id`, RLS por loja, sem policy de escrita direta — só RPC `SECURITY DEFINER`):

1. `integracao_config` — 1 linha por loja: `campos text[]` (chaves da tabela da seção 3, na ordem fixa), `atualizado_por/em`, `rev`.
2. `integracao_produtos` — 1 linha por produto que já saiu de `nao_integravel` alguma vez: `modelo_id` (1:1 por
   TRIGGER `enforce_unique_fk`, nunca UNIQUE — regra do projeto), `estado`, `campos` (os marcados no momento),
   `retrato jsonb`, `assinatura` (hash do retrato), `marcado_por/em`, `integrado_em`, `integrado_chave_id`,
   `desfeito_por/em/motivo`, `rev`.
3. `integracao_linhas` — a TABELA ESPELHO: 1 linha do produto + N sublinhas; colunas fixas da seção 3 (texto/numérico),
   `fotos text[]` (caminhos no storage, não URLs), `tipo` (`produto`|`variante`), `ordem`, `modelo_id`, `loja_id`,
   `loja_nome`, `integrado_em`. Gerada no "integrável" a partir do retrato; apagada se voltar antes de a API levar;
   mantida depois de integrado; apagada no "desfazer" do super admin (o retrato antigo vai para o log).
4. `integracao_chaves` — `id`, `tenant_id`, `nome`, `hash` (SHA-256 da chave; a chave nunca é guardada), `final` (últimos
   4 caracteres), `criada_por/em`, `revogada_por/em`, `ultimo_uso_em`.
5. `integracao_acessos` — todo acesso à API: `chave_id` (ou null se chave inválida), `tenant_id`, `quando`, `status`,
   `produtos uuid[]` entregues, `n_linhas`, `motivo_erro`. Nunca guarda a chave.
6. `integracao_log` — o log da tela (P-71): ação (`campos`, `editar`, `integrar`, `voltar`, `desfazer`, `chave_criar`,
   `chave_revogar`), quem, quando, produto, detalhe `jsonb` (antes/depois; no `desfazer`, o retrato antigo inteiro).

RPCs (wrapper checa permissão; `_core` com EXECUTE revogado de PUBLIC/anon/authenticated — invariante #9):
- `integracao_previa(_modelo_ids uuid[])` — SÓ LEITURA: calcula o retrato de cada produto + faltas + `assinatura`.
- `integracao_marcar(_itens jsonb)` — `[{modelo_id, assinatura, rev}]`: recalcula; se a assinatura não bate ⇒ P0409
  `integracao_mudou: os dados mudaram desde o resumo` (ASCII); senão grava estado+retrato+espelho+log, atômico.
- `integracao_voltar(_modelo_id, _rev)` — só `integravel` (não `integrado`), EDITAR.
- `integracao_desfazer(_modelo_id, _motivo)` — SÓ `is_super_admin()`; motivo obrigatório; log com o retrato.
- `integracao_salvar_config(_campos text[], _rev)`, `integracao_chave_criar(_nome)` (devolve a chave UMA vez),
  `integracao_chave_revogar(_id)` — super admin e admin da loja.
- `_integracao_entregar(_chave_hash, _incluir_integrados, _cursor, _limite)` — usado SÓ pela rota da API (service role):
  valida chave (não revogada, loja ativa), lê o espelho da loja da chave, marca `integrado` o que saiu pela 1ª vez,
  registra o acesso, tudo numa transação.

**Regra de mensagens (lição da P-58/P-59):** toda recusa desta frente com errcode que o PostgREST devolve como 5xx
(P0409, P0002…) tem mensagem SÓ ASCII; a tela traduz pelo `code` para o texto amigável em português.

## 6. Tela (Parte 2; P-65 A; P-71 A)

- **Acesso:** permissão NOVA `integracao` (ver/editar), configurável em Gerenciar Usuários e nos papéis (entra no
  `permissions-catalog.ts` como `ModuleDef` próprio, no padrão do `importar`: página única, link direto no menu da loja).
  Super admin: item também no grupo **Admin Mestre** da sidebar. Integrar/voltar/editar exigem EDITAR; o servidor
  confere (`user_can_edit('integracao')` nas RPCs). Chaves: super admin e admin da loja.
- **Abas:** Produtos · Campos da API · Chaves e acessos · Log.
- **Produtos:** filtros coleção/etapa/origem/estado + busca nome/REF; páginas de 50; seleção em massa + toggle
  Integrável por linha; estado (vermelho com "i"; "Integrado em dd/mm hh:mm"); colunas = campos marcados; seta abre as
  sublinhas. Editáveis na tela (staging, só o Salvar grava; `rev`/P0409 + merge como o Sheet): Nome, Preço anterior,
  Preço de venda, Peso, NCM, Título, Descrição, medidas. Não editáveis aqui: REF, SKU, cores, tamanhos, fotos ("abrir
  card"), custo (calculado), Keywords (link Config da Loja).
- **Integrar:** individual ou em massa; só produtos completos e sem alterações pendentes. Dialog com o texto do dono
  **"Você tem certeza? Se estiver errado, você poderá ser demitido"** + o resumo vindo de `integracao_previa` (produtos,
  nº de sublinhas, valores). Botão "Tenho certeza — integrar" → `integracao_marcar` com as assinaturas do resumo.
- **Voltar:** toggle com confirmação (só `integravel`). **Desfazer:** só super admin, pede motivo.
- **Outras telas:** Sheet do Planejamento, Plan. Tecido, Produto Acabado, Importado — campos travados desabilitados com
  selo "Integrável/Integrado em dd/mm — travado"; o banco é quem garante.
- **Mobile:** cartões por produto; ações em massa na barra de baixo.
- **Mockup** (tema claro, checklist `reference_mockup_padroes`) ANTES do código (P-71 A).

## 7. API (Parte 3; P-66 A; P-67 A; P-69 A)

- **Onde:** rota de servidor do PRÓPRIO site (TanStack Start no Cloudflare Workers), publicada no `npm run deploy`.
  Usa o cliente servidor existente (`src/integrations/supabase/client.server.ts`, service role em
  `process.env.SUPABASE_SERVICE_ROLE_KEY`). A forma exata de rota de servidor na versão instalada do
  `@tanstack/react-start` (1.167.x) é confirmada no plano.
- **Endereço:** `GET /api/integracao/v1/produtos` · chave em `Authorization: Bearer <chave>`.
  Parâmetros: `incluir_integrados` (padrão falso), `limite` (≤ 200), `cursor`.
- **Resposta:** `{ versao, loja:{id,nome}, colunas:[...], gerado_em, linhas:[{tipo, produto_id, loja_id, loja_nome,
  integrado_em, valores:[...na ordem de colunas]}], proximo_cursor }`. Fotos = links temporários (7 dias), gerados a
  cada consulta a partir dos caminhos do espelho.
- **Integrado:** o produto que sai numa resposta com sucesso vira `integrado` (chave + hora) dentro da mesma transação
  que monta a resposta. Se a resposta se perder, o programa relê com `incluir_integrados=1`.
- **Segurança:** comparação da impressão digital da chave; revogada/errada/loja inativa ⇒ 401/403 com corpo JSON
  mínimo; limite por minuto por chave (Cloudflare); todo acesso em `integracao_acessos`; a rota só chama
  `_integracao_entregar` — nenhuma outra tabela é exposta; nunca logar a chave.
- **Guia do dev** na aba Chaves e acessos (endereço, exemplo `curl`, significado das colunas).

## 8. Trava no banco (Parte 4; P-62 A)

- Gatilho BEFORE UPDATE em `modelos`: se o produto está `integravel`/`integrado`, recusa mudança nas colunas dos
  campos que estavam MARCADOS no retrato (`integracao_produtos.campos`) e em `tamanho_tipo`. Mensagem ASCII
  (`integracao_travado: ...`), errcode 42501; a tela mostra o texto em português.
- Gatilho BEFORE INSERT/UPDATE/DELETE em `modelo_skus` do produto travado: recusa (se SKU estava marcado).
- Fotos: se "Foto do Modelo" marcado, `fotos_modelo` (e `foto_url` da revenda/importado) travam.
- NÃO travam: BOM, CAD, grade de produção, custos, PCP, CQ, Direcionamento, estoque (P-62 A). Mudar cores no BOM de um
  produto travado não cria SKU novo (o gatilho de `modelo_skus` recusa; o Regerar mostra o motivo).
- Destravar só pelas RPCs `integracao_voltar` (antes de levar) e `integracao_desfazer` (super admin). O gatilho respeita
  uma GUC de transação setada SÓ por essas RPCs (padrão `app.kanban_chave` da F1).

## 9. Erros e casos-limite

- Duas pessoas integrando o mesmo produto: `rev` + assinatura; a 2ª recebe P0409 e vê o resumo novo.
- Produto editado entre o resumo e o "Tenho certeza": assinatura diferente ⇒ recusa com o resumo novo.
- Chave revogada no meio de uma paginação: próxima página recusada; o que já saiu fica integrado.
- Loja inativa: API recusa; tela segue as regras de loja inativa.
- Produto reprovado depois de integrado: continua `integrado` (o retrato já foi levado); a tela passa a escondê-lo só
  se não integrado (a decidir no plano; padrão: mostrar integrados sempre).
- Módulo/permissão: sem a permissão, a rota da tela nega e o menu esconde; a API independe de usuário (chave).

## 10. Testes

- Unit: montagem do retrato (ordem de colunas, obrigatórios, nome da sublinha, custo real>previsto), mapeamento de
  erros por `code`, estados da tela (staging, vermelho, integrar desabilitado com pendência).
- Integração (cópia, transação desfeita, janela N3): cada campo marcado travado; não marcado livre; BOM/CAD/produção
  seguem; `modelo_skus` travado; resumo×retrato idênticos; P0409 com assinatura velha; voltar só antes de levar;
  desfazer só super admin; `_integracao_entregar` marca integrado, pagina, respeita `incluir_integrados`, recusa chave
  revogada/loja inativa; ACL (#9) de todos os `_core`; mensagens ASCII por comando (regex `\y`, lição P-58).
- API (cópia): rota local com chave de teste — resposta, paginação, links de foto, log de acesso.
- E2E (:5188, cópia): integrar com o alerta, tentar editar travado (Sheet e tela), voltar, desfazer (super admin).
- Mobile 360/390.

## 11. Fora do escopo

- Envio ativo (push) para o ERP; confirmação (ack) do programa externo (P-64 A = leitura).
- Chave mestra multi-loja (P-66 A).
- Os 11 `P0002` com acento de outras funções (pendência anotada).
- O conserto do hook `useActiveTenantId` (frente Camada intermediária).

## 12. Ordem de construção (esboço para o plano)

F0 mockup (aprovação do dono) → F1 banco (tabelas, RPCs, gatilhos de trava; G-migration; ensaio; RODAR do dono) →
F2 tela (abas, staging, alerta, massa) → F3 API (rota de servidor, chave, fotos, log) → F4 selos de trava nas outras
telas → QA na cópia → G-deploy → 2º deploy.
