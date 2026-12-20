# CLAUDE.md — sisTrama (exibido como WISH360)

Contexto do projeto para sessões do Claude Code. Leia antes de qualquer tarefa.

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
## Mapa de rotas (`src/routes/_authenticated/`)

## Convenções de código

- Telas grandes quebram em `src/components/<modulo>/<modulo>-detail/`.
- Helper `artigoLabel()` formata nome de artigo com unidade `[metro]/[kg]`.
- Queries via TanStack Query; **queryKey única por tela** (key compartilhada já causou bug
  no financeiro). Ao ler artigo/variante, **prefira embed do Supabase** a cruzar 2 queries.
- Upload sempre por `tenantPrefix()` (`@/lib/storage-tenant`); leitura por `useSignedUrl`.
  ⚠️ Na **key** do Storage, o nome do arquivo tem que passar por `sanitizeStorageName()`
  (`@/lib/storage-tenant`) — acento/espaço/símbolo dão `Invalid key` (ex.: `Véu - 2060.jpeg`).
- Não usar `localStorage` em lógica de auth/tenant — vem do contexto/Supabase.
## Invariantes a preservar (não regredir)

Padrões já corrigidos/estabelecidos. **Antes de afirmar que algo está quebrado, `git pull`
e verifique** — o repo muda rápido.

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
