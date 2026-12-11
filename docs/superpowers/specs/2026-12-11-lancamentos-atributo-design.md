# "Lançamento" configurável em Cadastro › Atributos — desenho + plano curto (11/dez/2026)

## Pedido do dono (literal)
- "Este item deve entrar em Cadastro > Atributos para poder ser configurável, adicionar, remover, editar os itens, se modificado um item que já está em uso, esses que estão em uso serão modificados de acordo com a edição feita."
- "preciso que em todos os lugares que contém esses lançamentos ditos sejam editados, adicionados, removidos conforme a configuração dentro de atributos"
- "os itens podem mudar para letras caso editado dessa forma"
- "se for editado e tiver um numero interno e editável por fora também funciona, só preciso poder adicionar remover ou editar o nome"
- Datas de lançamento (Sheet e OTB) ficam para outra conversa.

## Hoje (código do 59º)
O campo "Lançamento" / "Lançamento nº" / "Semana de Lançamento" guarda texto '1'..'5' em `modelos.semana`, `produtos_acabados.semana` e `produtos_importados.semana`. No OTB, o mesmo número é a semana do mês:
- `colecao_semanas.semana` (varchar)
- `colecao_semana_categorias.semana` (text)
- `colecao_subcolecoes.semanas` (int[])
- `colecao_subcolecoes.datas_semanas` (chave jsonb)
- `colecao_pv_itens.qtd_semanas` (chave jsonb)

As opções 1..5 estão escritas fixas no front. Na cópia: 1=299, 2=197, 3=2, 4=4, 5=3, vazio=492.

## Decisões (dono, 11/dez)
- Cada item = **número interno fixo** + **nome editável**. O nome pode ser letra ou palavra; não pode ser vazio nem repetido na loja (sem diferenciar maiúscula, sem espaço nas pontas).
- **Os registros continuam guardando o NÚMERO.** Trocar o nome muda a exibição em todo lugar, sem regravar nenhum card.
- **Adicionar:** próximo número da loja (max+1). **Remover:** só se ninguém usa. Em uso = RECUSA, mostrando quantos usam. Minha decisão, dita ao dono e aceita: segue o padrão dos outros atributos.
- **Começo:** toda loja (existente e nova) nasce com 1..5 de nomes "1".."5". Nada muda na tela até alguém editar.
- **Onde vale a lista configurada** (opções + nome exibido):
  - Sheet do Planejamento, card do Dev, Produto Acabado/Importado, edição em lote, grade de produtos;
  - filtros "Lançamento nº" (Planejamento, Desenvolvimento, Lançamentos, Dashboard);
  - resumo do card;
  - Relatórios;
  - Exportar, que sai com o NOME;
  - Importar, que aceita nome OU número e grava o número.
- **OTB:** as semanas 1..5 exibem o nome configurado. A estrutura semana×data fica como está (conversa das datas).

## Banco (Task 1) — 1 migration `20261230100000_lancamento_opcoes.sql` + `supabase/rollback/…_down.sql`
- Tabela `public.lancamento_opcoes`:
  - colunas: `id uuid pk default gen_random_uuid()`, `tenant_id uuid not null references tenants`, `numero int not null check (numero > 0)`, `nome text not null check (btrim(nome) <> '')`, `created_at`, `updated_at`;
  - únicos: `unique (tenant_id, numero)` e índice único `(tenant_id, lower(btrim(nome)))`;
  - RLS: SELECT para a própria loja, no padrão de `lojas_direcionamento`;
  - escrita SÓ pelas RPCs: REVOKE INSERT/UPDATE/DELETE/TRUNCATE de authenticated/anon;
  - auditoria no padrão (`fn_audit`).
- **Seed:** 1..5 (nomes "1".."5") para toda loja existente, mais qualquer número inteiro positivo já em uso nas 8 colunas acima (nome = o próprio número). Valor em uso que NÃO é número inteiro = a migration RECUSA (P0001, ASCII). O Passo 0 do kit lista esses casos.
- **Loja nova:** entra no `_seed_tenant_defaults`, por troca de texto exata com guarda md5. Confira também `reset_loja`/`_wipe_tenant_core`: a tabela tem de ser apagada/recriada como as outras do tenant.
- **RPCs** (SECURITY DEFINER, `search_path = public`, login + loja ativa; edição exige `user_can_edit('cadastro_atributos')` ou a seção `cadastro_atributos:lancamentos`, seguindo o padrão das outras seções de atributos; erros P0001 ASCII):
  - `lancamento_opcao_salvar(_id uuid, _nome text) returns jsonb`. `_id` null = cria com numero = max+1, sob advisory lock por loja. Senão renomeia.
  - `lancamento_opcao_excluir(_id uuid)`. Recusa `lancamento_em_uso: N` se o número aparece em qualquer das 8 colunas da MESMA loja.
  - `lancamento_opcoes_uso() returns table(numero int, qtd bigint)`: uso por número, para a tela.
- **Volta:** `_down` neutro (as RPCs recusam/no-op; a tabela fica). `_down_drop` separado, só com GUC de confirmação.
- **Testes** (`tests/integration/lancamento-opcoes.test.ts`, cópia local, txn revertida): seed, criar, renomear, nome vazio ou repetido recusado, excluir livre, excluir em uso recusado (cada uma das 8 colunas), outra loja isolada, sem permissão recusado, loja nova recebe o seed.

## Front (Task 2)
- `src/lib/lancamentos-opcoes.ts`: tipos + `nomeLancamento(lista, numero)`, que cai no próprio número se ele não estiver na lista, + `opcoesLancamento(lista)`.
- Hook `useLancamentoOpcoes()` (queryKey com a loja; lança o erro no queryFn, padrão Backend F1; lista vazia = 1..5 padrão).
- Card "Lançamentos" em Cadastro › Atributos, no padrão dos outros atributos da tela: lista com nome, número interno discreto e "em uso por N"; adicionar, renomear, remover (desabilitado em uso, com tooltip).
- Trocar TODA lista fixa `["1","2","3","4","5"]` e toda exibição crua de `semana` pelos helpers, nos lugares do desenho. Inclui `relatorio/*`, `dashboard.tsx` ("Lan N" → nome), `ModeloResumoMeta`, filtros, grade de produtos (célula, colar, salvar) e `exportar`. Import (`modelo.descriptor`) aceita nome ou número.
- Nova permissão de seção `cadastro_atributos:lancamentos` no catálogo, como as irmãs.
- Testes unit dos helpers + render do card de atributos + 1 teste de que nenhuma lista fixa 1..5 sobrou (grep).

## Deploy
Banco antes do site (site novo + banco velho = card de atributos e listas sem dados → cai no padrão 1..5; site velho + banco novo = inofensivo). Kit no molde do kit do 59º.
