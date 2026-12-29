# CLAUDE.md — sisTrama (exibido como WISH360)

Contexto do projeto para sessões do Claude Code. Leia antes de qualquer tarefa.

## ⭐ Como usar estas regras (leia primeiro)

Este arquivo tem só o que vale SEMPRE. As regras de cada tela ficam em `docs/regras/`, um arquivo por área.
**Antes de mexer numa área, leia o arquivo dela no mapa.** Não leia todos: só os da tarefa.

- Mexeu em mais de uma área: leia o arquivo de cada uma. Tarefa com arquivo próprio (`PLM + Criação/.claude/tarefas/`): a tarefa diz quais.
- **Qualquer migration, RPC, policy ou `_down`:** leia também `docs/regras/seguranca.md`, `docs/regras/deploys-e-volta.md` e
  `docs/regras/auditoria.md`. RPC nova de módulo desligável: + `docs/regras/modulos-e-papeis.md` (portão `_exige_modulos`, `DONOS` do anti-drift).
  ⚠️ Os `_down_drop` varrem o texto de TODAS as funções de `public`, inclusive comentários: não cite em comentário o nome de função, tabela ou coluna que a função não usa.
- **Qualquer tela ou componente novo, gráfico inclusive:** `docs/regras/ui-edicao.md` (padrão visual com teste anti-drift ativo; cor de gráfico só por
  `chart-colors.ts`). **Tela que salva:** + `docs/regras/colaboracao-e-carga.md`.
- Comentário no código ou num teste cita uma regra pelo nome ("T5", "B1b", "Alcance", "O-1", "R13"): `grep -rn "<termo>" docs/regras/`.
- O código da pasta em que você está pode ser mais antigo que o que está no ar (são várias worktrees). As regras descrevem o que está
  NO AR: confira a branch e o `handoff.md` antes de concluir que algo "falta".

### Mapa: ao mexer em X, leia Y (arquivos em `docs/regras/`)

| Ao mexer em (tela, pasta ou banco) | Leia |
|---|---|
| `/otb`, `/criacao/plan-tecido`, `colecoes`, `plan_tecido*`, Poder de Venda | `otb-plan-tecido.md` + `grade-e1-plano-x-card.md` |
| Grade do card × plano, sobra, proporção, Replicar, `_e1_*`, `modelo_grades` | `grade-e1-plano-x-card.md` + `lacrado.md` |
| `/criacao/planejamento`, `/criacao/desenvolvimento`, `PlanejamentoDetail`, `planejamento-detail/`, card, versão, título, fotos, PDF, lupa, histórico | `planejamento-sheet.md` |
| `/criacao/mural`, `mural_*`, `useCursoresAoVivo`, `CursoresAoVivo.tsx`, `public/fonts/mural/` | `mural.md` + `planejamento-sheet.md` (permissão do Mural, `criacao_mural`: + `modulos-e-papeis.md` + `seguranca.md`) |
| Etapas do kanban, requisitos, kanban automático, "Reprovado" | `kanban.md` |
| REF, SKU, "Tamanho em", botões Regerar | `ref-e-sku.md` |
| Custo, preço, markup, fechar custo/preço, `preco.ts`, `_custo_*`, `/cadastro/markup` | `custo-preco-markup.md` |
| Botão Fechar/Reabrir, grade travada, `fn_lacrado*` | `lacrado.md` |
| Corvo (mascote do Sheet) | `corvo.md` |
| `/criacao/produto-acabado`, `/criacao/produto-importado`, revenda, espelho card ↔ produto | `produto-acabado-importado.md` |
| `/entrada-saida/oc-p-acabado`, `/oc-p-importado`, `ocs_*_itens`, pedido em lote | `oc-varios-produtos.md` + `ocs-parcelas-financeiro.md` |
| `/entrada-saida/oc-tecido`, `/oc-aviamento`, `/oc-insumo`, parcelas, `/financeiro` | `ocs-parcelas-financeiro.md` + `backend-e-camada.md` (lista vazia, serviço pago, merge); parcela de SERVIÇO: + `servicos-mao-de-obra-pcp.md` |
| Campo "Entrada" da OC Tecido | cabeçalhos de `supabase/migrations/20261231250000_*` e `20261231260000_*` + `src/lib/entrada-sugestoes.ts` (ordem de ida/volta: `grade-e1-plano-x-card.md`) |
| Estoque, rolos, OS (`/os-tecido`, `/os-aviamento`), extrato, CQ do tecido, `_estoque_*` | `estoque-e-rolos.md` |
| `/entrada-saida/alertas-tecido`, troca | `estoque-e-rolos.md` + `cq-e-direcionamento.md` + `ocs-parcelas-financeiro.md` (valor da OC) |
| `/entrada-saida/explosao`, CAD, Enviar/Reenviar para PCP, baixa, `cad*`, loss | `explosao-cad-loss.md` |
| `/pcp/*` (Serviços, Oficina, Etapas PL), mão de obra, peça de foto, `producao_terceirizados`, Ficha Técnica | `servicos-mao-de-obra-pcp.md` |
| `/pcp/cq` (CQ do PCP, Deploy F), `producao_cq_pcp`, `fn_rebaixa_cq_pcp` | `cq-e-direcionamento.md` › "CQ do PCP" (+ `config-da-loja.md` para os interruptores; `producao_terceirizados`: + `servicos-mao-de-obra-pcp.md`) |
| `/expedicao/*` (CQ, Direcionamento, Lançamentos), Lançar, `modelos.lancado` | `cq-e-direcionamento.md` |
| `/integracao`, API v1, retrato, trava da Integração, Gerar JSON | `integracao-api.md` (e `integracao-releases.md` para Lançamento, Status/Lacrado/Molde e releases antigas) |
| `/exportar-dados`, relatório, `_exportar_*`, `_relatorio_*` | `exportar.md` + `planejamento-sheet.md` (status) + `lacrado.md` + `integracao-releases.md` (Lançamento, Status/Lacrado/Molde) |
| `/dashboard`, RPCs `dashboard_*` | `dashboards.md` |
| `/cadastro/*`, `/cadastro/importar`, fornecedor, NCM | `cadastro-e-importar.md` (insumo por tamanho: + `insumos-r1-r8.md`; `/cadastro/lojas`: + `cq-e-direcionamento.md`; `/cadastro/servico`: + `servicos-mao-de-obra-pcp.md`; excluir tecido ou cor: + `estoque-e-rolos.md`) |
| `/admin/configuracoes`, `salvar_config_loja` | `config-da-loja.md` |
| Campos obrigatórios, `obrig_*`, `_obrig_*`, `src/lib/obrigatorios/` | `campos-obrigatorios.md` + `kanban.md` + `config-da-loja.md` |
| `/admin/lojas`, `/admin/usuarios*`, papéis, módulos, menu lateral, `permissions-catalog.ts` | `modulos-e-papeis.md` + `seguranca.md` |
| `/admin/auditoria`, `audit_log`, função nova que grava dado importante, `supabaseAdmin` | `auditoria.md` |
| RLS, `_core`, EXECUTE, storage, permissão por página/seção | `seguranca.md` (o detalhe de cada release S1–S6: `seguranca-releases.md`) |
| Salvar com 2+ pessoas, `rev`, P0409, merge, hidratação, erro de carga, loja ativa | `colaboracao-e-carga.md` + `backend-e-camada.md`; gatilho `fn_colab_bump_*`: + `modulos-e-papeis.md` (T5) |
| Sheet/Dialog, barra de ações, somente leitura, InfoHover, DateField | `ui-edicao.md` + `docs/design/ui-padroes.md` |
| Kit de deploy, ordem de ida, voltar um deploy, inverso que recusa | `deploys-e-volta.md` + o arquivo da área |

Sem regra própria: `/home`, `/auth`, `/manual`, `/visao-geral`, as páginas-índice de cada setor, `/admin` (índice), `/criacao/armario` (só a foto por cor: `planejamento-sheet.md`), `/configuracoes`, `/admin/identidade`, `/admin/manutencao-pdf` (valem as
gerais e `ui-edicao.md`). Mudou regra de negócio: atualize também o Manual (`src/lib/manual/conteudo/`).

### Nomes antigos que os textos citam

Os arquivos citam as seções pelos nomes de antes da divisão. "Arquitetura multi-tenant" → aqui e `modulos-e-papeis.md` ·
"Modularização", "Modularidade (out/2026)", "PCP + Expedição", "Coleção pelo rótulo" e "T5" → `modulos-e-papeis.md` · "Mapa de rotas" → a área da rota ·
"Motor de regras do kanban", "Kanban AUTOMÁTICO" → `kanban.md` · "Config da Loja colaborativa" → `config-da-loja.md` · "Convenções de código" → aqui, `ui-edicao.md` e `colaboracao-e-carga.md` ·
"Reforço de segurança", "Alcance" → `seguranca.md` (S1–S6: `seguranca-releases.md`) · "Sheet unificado", "Sheet F3.6", "Sheet do Dev" →
`planejamento-sheet.md` · "Colaboração em tempo real", "Fix salvar rápido", "Carregar sem enganar" → `colaboracao-e-carga.md` · "UI de edição" →
`ui-edicao.md` · "Achados MÉDIOS + LEVES" → cada item na sua área, a volta em `deploys-e-volta.md` · "Backend", "Camada intermediária", "Onda 2 › R13"
→ `backend-e-camada.md` · "Urgentes R1–R8" → `insumos-r1-r8.md` · "Deploy A" → `grade-e1-plano-x-card.md` · "Deploy A2" e "Deploy 64º › (a)" →
`explosao-cad-loss.md` · "Deploy 64º › (b)" → `lacrado.md` · "Deploy 64º › (c)" → `corvo.md` · ordem de ida/volta do 64º e "Deploys 50º–61º" →
`deploys-e-volta.md` (cada item dos 50º–61º está na sua área) · "Deploy B" → `explosao-cad-loss.md` (baixa) e `auditoria.md`.

### Como manter (para não inchar de novo)

- Regra nova vai para o arquivo da área, nunca aqui. Aqui só entra o que vale para TODA tarefa; teto deste arquivo: 25 KB.
- Arquivo novo em `docs/regras/` só com uma linha no mapa. Não use `@` antes do caminho: isso carregaria o arquivo em toda sessão.
- Descreva o estado atual. Ao publicar um deploy, troque "em construção" por "no ar" no mesmo dia.

## O que é

**sisTrama** (de *sistema* + *trama*) — um PLM + PCP para confecção de moda.
Gerencia o fluxo inteiro: cadastro de materiais → criação/desenvolvimento →
produção → financeiro. Sistema **multi-tenant** (várias lojas isoladas), modelo
**SaaS por loja** (cada loja liga só os módulos que usa).

**Nome técnico interno** = **sisTrama** (o codebase, o domínio
`sistrama.sung-lee.workers.dev`, o prefixo legado de storage). **Nome de EXIBIÇÃO
nas telas** = **WISH360** (rebrand ago/2026): `useSystemIdentity.ts`
`nome_sistema:"WISH360"` (default; cada loja pode sobrescrever a própria
identidade), título do `__root.tsx`, `RelatorioPrint`, `TecelagemAnimacao` — 7
arquivos em `src/`. A identidade por loja mora em `system_settings`
(nome_sistema/subtitulo/logo/favicon). Não trocar "sisTrama" no corpo técnico
deste doc (é o nome do sistema por baixo); só a marca vista pelo usuário é WISH360.

## Stack
          
- **Vite** + **React** + **TypeScript**
- **TanStack Router** (file-based em `src/routes/`) + **TanStack Query**
- **Supabase próprio** (Postgres + RLS + Storage + Auth) — ref `ruinwcuabilumcspeyjk`
  (o app NÃO usa mais nem o banco nem a auth do Lovable; login só e-mail/senha por
  convite — ver regra 2)
- **Tailwind** + **Radix UI** (componentes shadcn em `src/components/ui/`)
- **zod** · **date-fns** · **recharts** · **lucide-react**

Fontes: **Outfit** (display) e **Figtree** (corpo). Paleta oklch no `styles.css`
(navy/azul-aço; vermelho = destructive).

Scripts: `npm run dev` · `npm run build` · `npm run lint` · `npm test` (Vitest:
unit + integração transacional de RPC — ver `tests/README.md`)

## ⚠️ Regras críticas de ambiente

1. **O banco é um Supabase próprio** (ref `ruinwcuabilumcspeyjk`), não mais o
   Lovable Cloud (migração feita em 06/2026). Mudança de schema/RPC/policy: **eu escrevo a
   migration em `supabase/migrations/` + o inverso em `supabase/rollback/`** e testo SÓ na
   **CÓPIA LOCAL** do banco (Docker, `postgresql://postgres:postgres@127.0.0.1:54422/postgres`,
   pasta `PLM + Criação/banco-local/`). `supabase/config.toml` já aponta pro ref **CORRETO**
   (`ruinwcuabilumcspeyjk`, corrigido em 26/06/2026 — antes `wccapbvbbejjzpvlvyuf`). Não há
   projeto `supabase link`ado nem CLI em CI.
   - **`/tmp/dburl.txt` é PROIBIDO** (aponta para PRODUÇÃO; dois incidentes de teste caíram lá —
     o último em 16/dez). Inspeção e **teste transacional revertido** de RPC (`BEGIN; SELECT
     set_config('request.jwt.claims', json_build_object('sub','…')::text, true); …; ROLLBACK;`)
     rodam na cópia local. Ao alterar função existente, **diff-validar**: `pg_get_functiondef`
     antes/depois.
   - **Testes (harness fail-closed, `tests/integration/db.ts`, ver `tests/README.md`):** nunca
     leem `/tmp/dburl.txt`; sem `DATABASE_URL` usam a cópia local; `DATABASE_URL` remota faz os
     testes de integração PULAREM, salvo `ALLOW_REMOTE_DB=1` (decisão SÓ do dono, nunca agente/CI);
     DDL/migration de teste só na cópia (`ehBancoLocal`). Agente que roda vitest fixa
     `DATABASE_URL` local e passa caminhos LITERAIS (`tests/unit/...`) — filtro solto casa
     arquivos de integração.
   - **Produção só pelo KIT DE DEPLOY** (`savepoints/deploy-*/kit/`: Passo 0 só leitura → backup →
     ida do banco → portão do site numa cópia limpa separada → `npx wrangler deploy` na Cloudflare →
     conferências; volta pronta em `volta.sh`). **Banco ANTES do site**; roteiro no painel do dono.
     Desde 16/dez o Claude RODA o kit **só com liberação explícita do dono PARA AQUELE deploy**,
     na hora que ele mandar ou no dia/hora que ele marcar. A URL de produção fica em
     `~/.sistrama/producao-db-url` (fora do projeto, ignorada no git; **nunca no `.env`**, que
     testes/build leem). ⚠️ Os kits até o 61º ainda liam `/tmp/dburl.txt` (`lib-kit.sh`): o kit NOVO
     (`savepoints/deploy-a-2026-12/kit/`, Deploy A) JÁ lê SÓ `$HOME/.sistrama/producao-db-url` (arquivo ausente
     ou com permissão aberta = PARE; recusa `/tmp/dburl.txt`); kit futuro herda o `lib-kit.sh` DELE, nunca o do 61º.
     Erro antes de gravar = parar e explicar; depois de gravar = a VOLTA do kit primeiro, correção só testada
     na cópia e com nova liberação.
   - **Portas:** **5190 = PRÉVIA** (cópia local, `banco-local/app-teste/subir-previa-*-5190.sh`,
     guarda `guarda-copia-local`; fica no ar ao vivo; é o PORTÃO antes do deploy — o dono aprova a
     prévia, só então kit + horário); **5173 = dev do dono, nunca derrubar**; **5199 = Debugger**
     (loja descartável na cópia). Nunca `vite` cru com o `.env` do repo (aponta para produção).
   ⚠️ **Migration DESTRUTIVA** (`DROP COLUMN`/`DELETE`/`DROP TABLE`/consolidação de dados):
   envolva o arquivo em `BEGIN; … COMMIT;` — `psql -f` roda em autocommit por statement, então
   uma falha no meio (ex.: trigger citando a coluna dropada) deixa o schema pela metade e comita a
   perda. Escreva também idempotente (guards `IF EXISTS`/`IF NOT EXISTS`) pra poder reaplicar.

2. **Auth é do próprio Supabase (NÃO mais do Lovable).** Verificado 25/06/2026:
   NÃO existe `src/integrations/lovable/` nem referência a `/~oauth/initiate` no
   código (grep = 0). **Login é SÓ e-mail/senha** (`signInWithPassword`) em
   `src/routes/auth.tsx` — **o acesso é por convite** (super_admin cria os usuários
   em `/admin/usuarios`). Removido em 26/06/2026: o tab "Criar conta" (`signUp`) e o
   **login via Google** (`signInWithOAuth`) — não há mais auto-criação de conta.
   Resíduos do Lovable são só cosméticos: hosting/SEO em `sistrama.lovable.app` e
   telemetria opcional no-op (`lovable-error-reporting.ts`). (Strings/banners herdados
   "Connect Supabase in Lovable Cloud"/"automatically generated" foram limpos em 29/06/2026.)

3. **Um piloto por vez; commit na branch ATIVA.** Cada frente vive numa worktree própria
   (`.claude/worktrees/<frente>`, branch da frente) e os deploys publicam DA worktree — as
   branches nem sempre são mescladas na `main`. Confira a branch (`git rev-parse --abbrev-ref
   HEAD`) antes de commitar/dar push; nunca `push origin main` às cegas. `git push` NÃO publica
   o site (quem publica é o `wrangler deploy` do kit, regra 1). Várias frentes na mesma worktree:
   `git commit --only <arquivos>`, nunca `git stash`.

4. **Antes de cada commit, rode `npm run build`.** ⚠️ `vite build` **não roda tsc** —
   depois de mexer em imports/identificadores, `npx tsc --noEmit 2>&1 | grep TS2304`
   para pegar identificador indefinido (vira ReferenceError em runtime).

## Arquitetura multi-tenant

- Cada usuário pertence a um tenant via `public.users.tenant_id`.
- RLS via helpers SQL: `get_user_tenant_id()` (retorna **UUID sentinela nil** p/ loja
  inativa, NUNCA NULL), `is_super_admin()`, `is_tenant_admin()`, `meu_tenant_ativo()`,
  `has_role()`. Toda tabela de negócio filtra por `tenant_id`.
- Roles: `super_admin` (gestão global de lojas/usuários — quem cria, ativa/inativa,
  **reseta** e **exclui** loja; atribui o admin da loja), `tenant_admin` (admin da loja)
  e permissões por-página em `user_permissions` (canView/canEdit, respeitado na sidebar).
- 11 módulos liga/desliga por loja e papéis por loja: `docs/regras/modulos-e-papeis.md`.

## Convenções de código

- Telas grandes quebram em `src/components/<modulo>/<modulo>-detail/`.
- Helper `artigoLabel()` formata nome de artigo com unidade `[metro]/[kg]`.
- Queries via TanStack Query; **queryKey única por tela** (key compartilhada já causou bug
  no financeiro). Ao ler artigo/variante, **prefira embed do Supabase** a cruzar 2 queries.
- Upload sempre por `tenantPrefix()` (`@/lib/storage-tenant`); leitura por `useSignedUrl`.
  ⚠️ Na **key** do Storage, o nome do arquivo tem que passar por `sanitizeStorageName()`
  (`@/lib/storage-tenant`) — acento/espaço/símbolo dão `Invalid key` (ex.: `Véu - 2060.jpeg`).
- Não usar `localStorage` em lógica de auth/tenant — vem do contexto/Supabase.
- Tabela, coluna ou RPC nova fora do `types.ts` (regen pendente): use cast `as any`, como o resto do código.
- Mensagem de `RAISE` que vira erro 5xx (`P0409`, `P0002`…) é SÓ ASCII; a tela traduz em `erro-mensagem.ts` (`docs/regras/colaboracao-e-carga.md`).
- Nunca decidir "vazio" a partir de `data ?? []` de uma consulta que pode ter falhado.

## Invariantes a preservar (não regredir)

Padrões já corrigidos/estabelecidos. **Antes de afirmar que algo está quebrado, `git pull`
e verifique** — o repo muda rápido.

A numeração é fixa (o código e os testes citam "invariante N"). O texto completo está no arquivo indicado: **leia-o antes de mexer**.

| N | Em uma linha | Arquivo em `docs/regras/` |
|---|---|---|
| 1 | Parcelas: gravar os itens ANTES de `status='recebido'`; parcela a pagar ≠ parcela de entrega; valor só pelas geradoras | `ocs-parcelas-financeiro.md` |
| 2 | Storage sempre por loja (`tenantPrefix()`) | `seguranca.md` |
| 3 | Itens de OC: salvar por diferença, preservando os ids | `ocs-parcelas-financeiro.md` |
| 4 | Estoque: fonte única `_estoque_*_core`; baixa de tecido sempre no ledger (aviamento e insumo não têm ledger); aviamento por variante | `estoque-e-rolos.md` |
| 5 | Rolos: excluir só pela RPC com guarda | `estoque-e-rolos.md` |
| 6 | CQ: grade real derivada no servidor; "Lançado" = `modelos.lancado`, só pelo servidor; gate único `cqLiberado` | `cq-e-direcionamento.md` |
| 7 | 1 CAD por modelo, por TRIGGER (nunca UNIQUE) | `explosao-cad-loss.md` |
| 8 | Serviços no financeiro, M.O. por serviço e a ordem única de travas card → CAD → blocos | `servicos-mao-de-obra-pcp.md` |
| 9 | RPC = wrapper + `_core`; `REVOKE EXECUTE` de PUBLIC, anon E authenticated | `seguranca.md` |
| 10 | Direcionamento por loja: payload é o estado completo; confirmar só com Σ = grade real | `cq-e-direcionamento.md` |
| 11 | REF automática: número fixo na chegada ao Desenvolvimento; REF manual nunca é sobrescrita | `ref-e-sku.md` |
| 12 | Permissão por seção; aprovar M.O. é por linha e garantido no banco | `seguranca.md` |
| 13 | Produto Acabado/Importado é espelho 1:1 do card; a GRADE é uma só, em mão dupla (real › OC › produto↔card; fora da proporção recusa) | `produto-acabado-importado.md` (OC: `oc-varios-produtos.md`) |
| 14 | Integração: produto integrável/integrado é travado no banco; mudar o formato da API = avisar o ERP | `integracao-api.md` + `integracao-releases.md` |
| 15 | Custo previsto é calculado no servidor | `custo-preco-markup.md` |

**Docs de referência LOCAIS (gitignored, manter atualizados — papel do agente `docs-keeper`):**
`docs/mapeamento-campos-calculos.md` (campos×campos, fórmulas, etapas),
`docs/plano-de-ataque.md` (auditoria das 7 frentes + Fases; rastreia o feito) e
`docs/api-integracao-erp.md` (leitura p/ ERP: o quê + quando o dado é final). Ler/atualizar
ao mexer em consumo/grade/estoque/custo/financeiro/CQ.

## O que NÃO fazer

- Não esquecer de aplicar a migration na cópia local (teste) e de colocá-la no kit de deploy
  (produção só pelo kit, com liberação do dono — regra 1). Nunca usar `/tmp/dburl.txt`.
- Login é só e-mail/senha por convite (sem Google, sem "Criar conta" — regra 2). Não
  reintroduzir `signInWithOAuth`/`signUp` no `auth.tsx` sem o dono pedir.
- Não atualizar recharts para v3 agora (breaking changes).
- Não editar `src/components/ui/` (shadcn gerado) sem necessidade.
- Não commitar `.env` (já no `.gitignore`); os 3 docs em `docs/` são gitignored (locais).
- **Não criar `UNIQUE`/FK em coluna ÚNICA que é embedada** (ex.: `cad.modelo_id`,
  `controle_qualidade.cad_id`): o PostgREST passa a tratar o embed como **objeto** (to-one)
  e quebra todo código que usa `x?.[0]`/`(x ?? []).some(...)`. Para "1:1" use **TRIGGER**
  (`enforce_unique_fk`), não constraint. UNIQUE **composta** é segura. (Regressão real.)
  ⚠️ Ao trocar UNIQUE→TRIGGER numa coluna FK, **recrie um índice plano** nela (`CREATE INDEX`):
  o UNIQUE removido leva o índice implícito junto, e `enforce_unique_fk`/embeds passam a fazer
  seq scan. (Faltava em `controle_qualidade`/`producao_oficina`.cad_id — corrigido em 29/06/2026.)

## Agentes — times por especialidade (`.claude/agents/`)

**⚠️ COMPOSIÇÃO DE TIMES: ver `.claude/agents/EQUIPES.md` (playbook operacional).**
Define o time por TIPO de trabalho (correção ≠ feature ≠ modificação ≠ design ≠
banco/sensível), quais fichas cada papel carrega, o modelo por papel (planejar=Fable,
executar=Sonnet, revisar=Opus/Fable) e a regra de PRÉ-VOO (ficha defasada → atualizar
ANTES de despachar). As fichas não são invocáveis por nome no harness — o orquestrador
carrega o conteúdo delas no prompt do subagente.

Times pequenos. Em auditoria/varredura, os agentes de auditoria são **read-only**
(encontram e sugerem; não executam nem inventam). Rodar em **paralelo** por módulo; cada um
devolve achados com `arquivo:linha` + severidade. Módulo bom = "sem achados" — nunca inventar.

- **Produto & Domínio**: `product-lead` (estratégia/backlog), `domain-plm-pcp` (domínio
  PLM+PCP de moda: BOM, grade, OC, rolo, CQ, terceirizados)
- **Arquitetura & Dados**: `architect-system` (Vite+React+TanStack+Supabase multi-tenant,
  modularização, modos), `data-engineer` (schema, integridade, índices, RPCs/triggers, perf)
- **Qualidade & Código**: `code-reviewer` (React+TanStack+Supabase+RLS), `qa-engineer`
  (suíte Vitest unit + integração transacional + build/tsc/lint), `debug-expert` (causa raiz),
  `bug-hunter` (varredura proativa report-only — ficha no nível PAI do workspace,
  `PLM + Criação/.claude/agents/`, invocável por nome; ver time 🛰️ no EQUIPES.md)
- **UX**: `ux-tester` (usabilidade dos fluxos), `ui-ux-mobile` (mobile-first, lente de código),
  `mobile-ui-auditor` (varredura mobile MEDIDA no navegador — 360/390/768; prova overflow
  horizontal e drift de padrão com número + screenshot + `arquivo:linha`; ficha no nível PAI
  do workspace, `PLM + Criação/.claude/agents/`, invocável por nome; **report-only**)
- **Segurança & Infra**: `security-auditor` (RLS, RPCs DEFINER, storage, escalonamento,
  RPCs destrutivas), `devops-specialist` (git, build, migrations na cópia local, kit de deploy)
- **Processos** (conduzem o ciclo de trabalho, não auditam): `release-shipper` (leva UMA
  mudança de ponta a ponta: classifica → build/tsc → migration+teste txn+diff → push),
  `docs-keeper` (mantém os 3 docs locais + memória em dia após mudança de regra de negócio)
