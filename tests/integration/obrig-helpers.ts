/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — harness da FILA de migrations que CITAM o catálogo e as funções `_obrig_*`.
 *
 * A 993000 (Task 1: catálogo, tabela do nível 1, colunas) é a base; a 994000 (Task 2) e as seguintes (995000 … 998500) CITAM `_obrig_catalogo(` e as funções umas das outras. O `_down_drop` da
 * 993000 recusa enquanto QUALQUER outra função citar o catálogo (guarda de texto), então, para o teste dele (e para qualquer teste que precise da 993000 apagada), as de cima saem ANTES, em LIFO.
 *
 *   • `OBRIG_FILA` = a ORDEM DE APLICAÇÃO. Cada task nova acrescenta a entrada dela NO FIM (a volta é a ordem inversa) e o harness passa a desfazê-la sozinho.
 *   • `dropObrigSePreciso(c)` = aplica, DENTRO da txn do teste, o `_down_drop` de cada entrada VIVA, da última para a primeira. No-op se nenhuma está viva. Só a cópia local (DDL na txn).
 *
 * Quem a chama: `dropLossgSePreciso` (lossg-helpers) a roda PRIMEIRO, porque aplica o `_down_drop` da 993000 (registrada lá como sucessora `foraDoGancho`) e esse recusa enquanto a 994000+ estiver viva;
 * e o teste do `_down_drop` da própria 993000 (obrig-config.test.ts). Este arquivo só importa o `mig-txn` (sem ciclo com o lossg-helpers).
 */
import type { Client } from "pg";
import { expect } from "vitest";
import { TENANT_TESTE, USER_TESTE, um, semJwt } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

export interface ObrigEntrada {
  id: string;
  /** assinatura de uma função que SÓ existe com a migration viva (sentinela) */
  sentinela: string;
  /** o `_down_drop` (opcional na produção, mas é o que apaga as funções) */
  drop: string;
  /**
   * o `_down` (M-3, Task 2): quando a migration REDEFINE função de OUTRA frente (a 995000 põe `_obrig_antes/_obrig_depois` no texto de `salvar_card_planejamento`), o `_down_drop` recusa enquanto aquele
   * texto novo citar as funções que ele apaga. O harness aplica o `down` ANTES do `drop`. Idempotente nas migrations da fila (aceitam o texto de antes).
   */
  down?: string;
  /** GUC de confirmação que o `_down_drop` exige (padrão do corvo/Mural), ligada só em volta do `drop`. Nenhuma entrada de hoje usa. */
  dropGuc?: string;
}

/** ORDEM DE APLICAÇÃO (a mesma do deploy). Task 3 em diante: acrescente aqui a sua entrada, no fim. */
export const OBRIG_FILA: readonly ObrigEntrada[] = [
  {
    id: "994000",
    sentinela: "public._obrig_exigidos(uuid,boolean,text)",
    drop: "supabase/rollback/20261231994000_obrig_regua_veredito_down_drop.sql",
  },
  {
    id: "995000",
    sentinela: "public._obrig_antes(uuid[])",
    down: "supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql",
    drop: "supabase/rollback/20261231995000_obrig_trava_rpcs_down_drop.sql",
  },
];

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const viva = async (c: Client, e: ObrigEntrada): Promise<boolean> =>
  (await c.query("SELECT to_regprocedure($1) IS NOT NULL AS v", [e.sentinela])).rows[0].v === true;

/** Desfaz NESTA txn, em LIFO, os `_down_drop` das migrations da fila que estão vivas (a 993000 fica: o teste dela decide). No-op se nenhuma está. */
export async function dropObrigSePreciso(c: Client, fila: readonly ObrigEntrada[] = OBRIG_FILA): Promise<void> {
  for (const e of [...fila].reverse()) {
    if (!(await viva(c, e))) continue;
    exigeBancoLocal();
    try {
      if (e.down) await aplicarArquivo(c, e.down);
      if (e.dropGuc) await c.query("SELECT set_config($1, 'sim', true)", [e.dropGuc]);
      await aplicarArquivo(c, e.drop);
    } finally {
      if (e.dropGuc) await c.query("SELECT set_config($1, '', true)", [e.dropGuc]);
      await zeraTravas(c);
    }
  }
}

// ─────────────────────────────── helpers da trava do núcleo do Sheet (Task 3) ───────────────────────────────
// Tudo na txn do teste (`withTx`), SÓ na cópia local. A Loja Teste ganha o fluxo do board abaixo, a lista do nível 1 e a escolha do nível 2 direto no banco (sem JWT de super admin: a gravação da
// config tem seus próprios testes na Task 1). O Salvar roda como `authenticated` com JWT de um usuário COMUM (ou do super admin, para o C14).
export const T = TENANT_TESTE;
export const U_SUPER = USER_TESTE;
export const U_COMUM = "0b17a000-0000-4000-8000-0000000000a3";
/** Fluxo do board da Loja Teste nos testes: o Reprovado fica DENTRO dele (penúltimo), como na cópia local. */
export const FLUXO = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "reprovado", "aprovado"] as const;

export const entraComo = (c: Client, uid: string | null): Promise<unknown> =>
  c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);

export interface OpcoesLoja {
  /** chaves do nível 1 (lista do super admin) */
  permitidos: string[];
  /** nível 2 do produto PRÓPRIO: { chave: coluna } */
  colunas: Record<string, string>;
  /** nível 2 do produto COMPRADO */
  colunasComprado?: Record<string, string>;
  exigeEnvio?: boolean;
  fluxo?: readonly string[];
  /** colunas do fluxo do card COMPRADO (`revenda_kanban_colunas`); padrão: vazio = o comprado usa o fluxo inteiro */
  fluxoComprado?: readonly string[];
  /** chave do kanban automático (padrão: desligada, para o status gravado valer) */
  kanbanAuto?: boolean;
  /** requisitos de entrada por coluna do fluxo próprio (só com `kanbanAuto`) */
  requisitos?: Record<string, string[]>;
}

/** Grava o nível 1 e o nível 2 (e o fluxo, a chave do kanban e o usuário comum) direto, sem JWT de super admin. Devolve o id do usuário comum. */
export async function prepararLoja(c: Client, o: OpcoesLoja): Promise<string> {
  await entraComo(c, U_SUPER);
  await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
  if (o.permitidos.length > 0) await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, o.permitidos]);
  // `trg_kanban_chave_protegida` mantém a chave do kanban se o UPDATE não vier da RPC (GUC `app.kanban_chave='rpc'`, como no kanban-auto.test.ts) e o `app.kanban_sistema` não vazio
  // segura o enfileirador/guard na preparação. Os dois GUCs são da transação e voltam ao vazio logo depois.
  await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
  try {
    await c.query(
      `UPDATE public.tenant_config
          SET status_kanban = $2::jsonb, revenda_kanban_colunas = $7::jsonb, kanban_automatico = $3, kanban_requisitos = $4::jsonb,
              obrig_colunas = $5::jsonb, obrig_exige_envio = $6
        WHERE tenant_id = $1`,
      [
        T,
        JSON.stringify((o.fluxo ?? FLUXO).map((k) => ({ key: k, label: k.toUpperCase() }))),
        o.kanbanAuto ?? false,
        JSON.stringify(o.requisitos ?? {}),
        JSON.stringify({ proprio: o.colunas, comprado: o.colunasComprado ?? {} }),
        o.exigeEnvio ?? true,
        JSON.stringify(o.fluxoComprado ?? []),
      ],
    );
  } finally {
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  }
  expect((await um<{ k: boolean }>(c, "SELECT kanban_automatico AS k FROM public.tenant_config WHERE tenant_id = $1", [T])).k, "a chave do kanban ficou como pedido").toBe(o.kanbanAuto ?? false);
  await semJwt(c, async () => {
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_COMUM, `${U_COMUM}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Obrig comum', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U_COMUM, T, `${U_COMUM}@teste`],
    );
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1", [U_COMUM]);
    for (const pagina of ["criacao_planejamento", "criacao_desenvolvimento"]) {
      await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [U_COMUM, T, pagina]);
    }
  });
  return U_COMUM;
}

export interface OpcoesCard {
  origem?: "interno" | "revenda" | "importado";
  /** `status_desenvolvimento` gravado (padrão `em_modelagem`) */
  status?: string | null;
  /** colunas extras do card (nome → valor) */
  campos?: Record<string, unknown>;
  /** padrão: true (o card está no kanban) */
  ordemEnviada?: boolean;
}

/** Cria um card da Loja Teste direto no banco (sem a trava: criar card não passa por ela) e devolve o id. */
export async function criarCard(c: Client, o: OpcoesCard = {}): Promise<string> {
  await entraComo(c, U_SUPER);
  const campos: Record<string, unknown> = {
    tenant_id: T,
    nome: "ITEST obrig card",
    origem: o.origem ?? "interno",
    ordem_criacao_enviada: o.ordemEnviada ?? true,
    status_desenvolvimento: o.status === undefined ? "em_modelagem" : o.status,
    ...(o.campos ?? {}),
  };
  const cols = Object.keys(campos);
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (${cols.map((k) => `"${k}"`).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      cols.map((k) => campos[k]),
    )
  ).id;
}

/** Grupo + categoria do grupo + subcategorias 1 e 2 da categoria (a Categoria SEM grupo não dispara o espelho card → produto: o gatilho sai antes de copiar). */
export interface CategoriaComGrupo { grupo: string; cat: string; sub1: string; sub2: string }
export async function criarCategoriaComGrupo(c: Client, rotulo: string): Promise<CategoriaComGrupo> {
  await entraComo(c, U_SUPER);
  const id = async (sql: string, args: unknown[]): Promise<string> => (await um<{ id: string }>(c, sql, args)).id;
  const grupo = await id("INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST OBR grupo ${rotulo}`]);
  const cat = await id("INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR categoria ${rotulo}`, grupo]);
  const sub1 = await id("INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR sub1 ${rotulo}`, cat]);
  const sub2 = await id("INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST OBR sub2 ${rotulo}`, cat]);
  return { grupo, cat, sub1, sub2 };
}

export type OrigemComprada = "revenda" | "importado";
export const tabelaProduto = (o: OrigemComprada): string => (o === "revenda" ? "produtos_acabados" : "produtos_importados");

/** Card COMPRADO (revenda = Produto Acabado, importado = Produto Importado) com o produto ligado, ainda sem grupo, categoria nem subcategorias. */
export async function criarCardComprado(c: Client, origem: OrigemComprada, campos: Record<string, unknown> = {}): Promise<string> {
  const id = await criarCard(c, { origem, campos });
  await entraComo(c, null);
  await c.query(`INSERT INTO public.${tabelaProduto(origem)} (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ITEST obrig produto')`, [T, id]);
  return id;
}

/** Grupo, categoria e subcategorias do PRODUTO ligado ao card. */
export async function lerProduto(c: Client, origem: OrigemComprada, idCard: string): Promise<{ grupo_id: string | null; categoria_id: string | null; s1: string | null; s2: string | null }> {
  return (await c.query(`SELECT grupo_id, categoria_id, subcategoria1_id AS s1, subcategoria2_id AS s2 FROM public.${tabelaProduto(origem)} WHERE modelo_id = $1`, [idCard])).rows[0];
}

export interface BlocosNucleo {
  header?: Record<string, unknown>;
  bom?: unknown;
  etiquetas?: unknown;
  colaboradores?: unknown;
  /** quem salva (padrão: o usuário comum) */
  como?: "comum" | "super";
  /** `rev` de base; padrão: o `rev` atual do card (o Sheet manda o que carregou) */
  rev?: number | null;
}
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

/** Chama `salvar_card_planejamento` como `authenticated`, com o `rev` atual, num SAVEPOINT: a recusa volta ao savepoint (a txn do teste segue) e o erro do banco sobe para o teste. */
export async function salvarNucleo(c: Client, id: string, b: BlocosNucleo = {}): Promise<any> {
  const rev = b.rev === undefined ? (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [id])).rev : b.rev;
  await entraComo(c, b.como === "super" ? U_SUPER : U_COMUM);
  await c.query("SAVEPOINT obrig_nuc");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(
      "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, $4::jsonb, $5::jsonb, NULL, NULL, NULL, NULL, NULL, $6::jsonb) AS r",
      [id, j(b.header), rev, j(b.bom), j(b.etiquetas), j(b.colaboradores)],
    );
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_nuc");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_nuc");
    await c.query("RELEASE SAVEPOINT obrig_nuc");
    throw e;
  }
}

/** A promessa tem de falhar com P0001 e a mensagem `<prefixo>: <id>=<chaves na ordem do catálogo>` (um card só; vários cards: monte a mensagem à mão). */
export async function esperaRecusa(promessa: Promise<unknown>, idCard: string, chaves: string[], prefixo = "obrigatorios_faltando"): Promise<void> {
  await expect(promessa).rejects.toMatchObject({ code: "P0001", message: `${prefixo}: ${idCard}=${chaves.join(",")}` });
}

/** Cadastros mínimos da Loja Teste para BOM, equipe e categoria (como postgres, sem JWT de usuário comum). */
export interface Cadastros {
  art1: string; v1a: string; v1b: string; art2: string; avi1: string; avi2: string; etq: string; cor: string; cat1: string; cat2: string; colab: string; linha: string;
}
export async function criarCadastros(c: Client): Promise<Cadastros> {
  await entraComo(c, U_SUPER);
  const id = async (sql: string): Promise<string> => (await um<{ id: string }>(c, sql, [T])).id;
  const art1 = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST OBR tecido 1', 'metro', 10) RETURNING id");
  const art2 = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST OBR tecido 2', 'metro', 20) RETURNING id");
  const v = async (a: string, n: string): Promise<string> =>
    (await um<{ id: string }>(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante) VALUES ($1, $2, $3) RETURNING id", [T, a, n])).id;
  return {
    art1,
    art2,
    v1a: await v(art1, "OBR-1a"),
    v1b: await v(art1, "OBR-1b"),
    avi1: await id("INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, 'ITEST OBR avi 1', 1) RETURNING id"),
    avi2: await id("INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, 'ITEST OBR avi 2', 2) RETURNING id"),
    etq: await id("INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, 'ITEST OBR etq') RETURNING id"),
    cor: await id("INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'ITEST OBR cor') RETURNING id"),
    cat1: await id("INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST OBR cat 1') RETURNING id"),
    cat2: await id("INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST OBR cat 2') RETURNING id"),
    colab: await id("INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, 'ITEST OBR colab', 'modelista') RETURNING id"),
    linha: await id("INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'ITEST OBR linha') RETURNING id"),
  };
}
/** Bloco do BOM no formato da RPC (`tecidos`, `aviamentos`, `grades`). */
export const bom = (o: { tecidos?: unknown[]; aviamentos?: unknown[]; grades?: unknown[] } = {}) => ({ tecidos: o.tecidos ?? [], aviamentos: o.aviamentos ?? [], grades: o.grades ?? [] });
