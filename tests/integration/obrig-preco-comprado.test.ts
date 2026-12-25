/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 9B (BANCO): o preço do card COMPRADO e o card numa transação só
 * (migration 20261231998900: `salvar_card_comprado_com_preco` + o `_core` interno; nada existente é redefinido).
 *
 * Regra LIGADA via `prepararLoja` (a regra do nível 2 vale na coluna `em_modelagem`, onde o card está). Cada caso: txn nova (`withTx`, BEGIN…ROLLBACK), SÓ na cópia local; a migration entra DENTRO da txn pelo harness
 * quando ainda não está viva na cópia. O CONTROLE vem antes: cada caso de recusa prova primeiro que o núcleo SOZINHO recusa naquele palco (senão o caso não provaria nada).
 *
 * Os casos de "Como alguém fura?" têm nome `fura_*`. A corrida de 2 conexões (item 7 da tarefa) está em `obrig-preco-comprado-corrida.test.ts`.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, semJwt } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import {
  OBRIG_FILA, T, U_SUPER, U_COMUM, criarCard, criarCardComprado, entraComo, esperaRecusa, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, rpc, salvarNucleo, tabelaProduto,
  type OrigemComprada,
} from "./obrig-helpers";
import { lerArquivo } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261231998900_obrig_preco_comprado_card.sql";
const DROP = "supabase/rollback/20261231998900_obrig_preco_comprado_card_down_drop.sql";
const ENTRADA = OBRIG_FILA.find((e) => e.id === "998900")!;
const A12 = "uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb";
const SIG_WRAP = `public.salvar_card_comprado_com_preco(${A12})`;
const SIG_CORE = `public._salvar_card_comprado_com_preco_core(${A12})`;
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // "Ave Rara" na cópia local
const U_OUTRA = "0b17a000-0000-4000-8000-0000000000b9";
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
/** A 998900 viva nesta txn (se a cópia ainda não a tem, o harness a aplica dentro da txn). */
async function garante(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await obrigViva(c, ENTRADA))) {
    await aplicarArquivo(c, MIG);
    await zeraTravas(c);
  }
}
/** Quem salva o card (U_COMUM) ganha a permissão de PREÇO (editar `criacao_planejamento:preco_venda`): o `prepararLoja` não a dá. */
async function darPreco(c: Client, uid = U_COMUM): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'criacao_planejamento:preco_venda'", [uid]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento:preco_venda', true, true)", [uid, T]);
  });
}
const lojaComprado = (chaves: string[]) => ({ permitidos: chaves, colunas: {}, colunasComprado: Object.fromEntries(chaves.map((k) => [k, "em_modelagem"])) });

/** Loja com as chaves exigidas a partir de `em_modelagem`, um card comprado (com produto), e quem salva com permissão de preço (ou sem). */
async function prepara(c: Client, origem: OrigemComprada, chaves: string[], comPreco = true): Promise<{ card: string; produto: string }> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, lojaComprado(chaves));
  const card = await criarCardComprado(c, origem);
  if (comPreco) await darPreco(c);
  return { card, produto: await produtoDoCard(c, origem, card) };
}
/** Outro card da MESMA loja (mesma regra), para o controle comparar efeito e retorno. */
async function outroCard(c: Client, origem: OrigemComprada): Promise<{ card: string; produto: string }> {
  const card = await criarCardComprado(c, origem);
  return { card, produto: await produtoDoCard(c, origem, card) };
}

interface Chamada { header?: Record<string, unknown>; rev?: number | null; preco?: unknown; como?: "comum" | "super"; bom?: unknown }
/** `salvar_card_comprado_com_preco` como `authenticated`, com o `rev` atual do card (ou o dado; `null` = sem conferência), num SAVEPOINT. */
async function nova(c: Client, id: string, b: Chamada = {}): Promise<any> {
  const rev = b.rev === undefined ? (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [id])).rev : b.rev;
  return rpc(
    c,
    `public.salvar_card_comprado_com_preco($1::uuid, $2::jsonb, $3::int, $4::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $5::jsonb)`,
    [id, j(b.header), rev, j(b.bom), j(b.preco)],
    b.como ?? "comum",
  );
}

interface Estado { cardRev: number; prodRev: number; obs: string | null; pv: string | null; pa: string | null; mkA: string | null; mkV: string | null; fxA: string | null; fxV: string | null }
async function estado(c: Client, origem: OrigemComprada, card: string): Promise<Estado> {
  const t = tabelaProduto(origem);
  const m = await um<{ rev: number; obs: string | null; pv: string | null; pa: string | null }>(c, "SELECT rev, observacoes_gerais AS obs, preco_venda::text AS pv, preco_atacado::text AS pa FROM public.modelos WHERE id = $1", [card]);
  const p = await um<{ rev: number; mk_a: string | null; mk_v: string | null; fx_a: string | null; fx_v: string | null }>(
    c,
    `SELECT rev, markup_atacado::text AS mk_a, markup_varejo::text AS mk_v, preco_atacado_fixo::text AS fx_a, preco_varejo_fixo::text AS fx_v FROM public.${t} WHERE modelo_id = $1`,
    [card],
  );
  return { cardRev: m.rev, prodRev: p.rev, obs: m.obs, pv: m.pv, pa: m.pa, mkA: p.mk_a, mkV: p.mk_v, fxA: p.fx_a, fxV: p.fx_v };
}
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const ORIGENS: readonly OrigemComprada[] = ["revenda", "importado"];
const FIXO_VAREJO = { tocar_varejo: true, preco_varejo_fixo: 150 };
const NOME: Record<OrigemComprada, string> = { revenda: "Produto Acabado (revenda)", importado: "Produto Importado" };

// ───────────────────────────────────────────── 1) _preco vazio = o núcleo ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — _preco vazio é o núcleo", () => {
  for (const origem of ORIGENS) {
    it(`preco_nulo_e_o_nucleo (${NOME[origem]}): _preco NULL, {} e só tocar_* falso dão o MESMO retorno e o MESMO efeito do núcleo`, async () => {
      await withTx(async (c) => {
        const a = await prepara(c, origem, ["ncm_preenchido"]);
        const mudanca = { ncm: "61044300", observacoes_gerais: "mexi" };
        const ref = await salvarNucleo(c, a.card, { header: mudanca });
        const eRef = await estado(c, origem, a.card);
        for (const preco of [null, {}, { tocar_atacado: false, tocar_varejo: false }, { tocar_varejo: null, preco_varejo_fixo: 77 }]) {
          const b = await outroCard(c, origem);
          const r = await nova(c, b.card, { header: mudanca, preco });
          expect(r, JSON.stringify(preco)).toEqual({ ...ref, modelo_id: b.card });
          expect(await estado(c, origem, b.card), JSON.stringify(preco)).toEqual(eRef);
          expect(await campo(c, b.card, "ncm")).toBe("61044300");
        }
      });
    });
  }
});

// ───────────────────────────────────────────── 2) o núcleo recusa por OUTRO obrigatório vazio ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — recusa do núcleo desfaz o preço", () => {
  for (const origem of ORIGENS) {
    it(`recusa_nao_persiste_preco (${NOME[origem]}): outro exigido vazio (NCM), card em coluna manual: P0001, preço NÃO fica salvo e o rev do card e do produto não mudam (o caso que falharia em 2 chamadas)`, async () => {
      await withTx(async (c) => {
        const { card } = await prepara(c, origem, ["ncm_preenchido"]);
        const header = { observacoes_gerais: "mudou" };
        // CONTROLE: o núcleo sozinho recusa neste palco
        await esperaRecusa(salvarNucleo(c, card, { header }), card, ["ncm_preenchido"]);
        const antes = await estado(c, origem, card);
        await esperaRecusa(nova(c, card, { header, preco: FIXO_VAREJO }), card, ["ncm_preenchido"]);
        expect(await estado(c, origem, card), "nada gravou: nem preço, nem observação, nem rev do card, nem rev do produto").toEqual(antes);
        expect(antes.fxV).toBeNull();
        // e o MESMO preço, por 2 chamadas (preço antes, núcleo depois), ficaria salvo: é o que a função nova evita
        await rpc(c, origem === "revenda" ? "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 150::numeric)" : "public.salvar_precos_fixo_produto_importado($1::uuid, false, NULL::numeric, true, 150::numeric)", [(await um<{ id: string }>(c, `SELECT id FROM public.${tabelaProduto(origem)} WHERE modelo_id = $1`, [card])).id], "comum");
        expect((await estado(c, origem, card)).fxV, "controle: pelas 2 chamadas de hoje o preço ficou").toBe("150.00");
      });
    });
  }
});

// ───────────────────────────────────────────── 3) preço exigido vazio, enviado junto do Salvar ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — preço exigido enviado junto passa", () => {
  for (const origem of ORIGENS) {
    it(`preco_exigido_junto_passa (${NOME[origem]}): Preço de venda exigido e vazio; mudar outro campo recusa; mandar o preço junto passa e grava preço + campo na mesma transação`, async () => {
      await withTx(async (c) => {
        const { card } = await prepara(c, origem, ["preco_venda_preenchido"]);
        const header = { observacoes_gerais: "com preco" };
        // CONTROLE: sem o preço, o núcleo recusa (preço exigido vazio + outra mudança)
        await esperaRecusa(salvarNucleo(c, card, { header }), card, ["preco_venda_preenchido"]);
        await esperaRecusa(nova(c, card, { header, preco: null }), card, ["preco_venda_preenchido"]);
        const r = await nova(c, card, { header, preco: FIXO_VAREJO });
        expect(r.modelo_id).toBe(card);
        const e = await estado(c, origem, card);
        expect(e.fxV).toBe("150.00");
        expect(e.obs).toBe("com preco");
        expect(Number(e.pv)).toBe(150);
        expect(r.rev, "devolve o rev FINAL do card (o do preço mais o do núcleo)").toBe(e.cardRev);
      });
    });
  }
});

// ───────────────────────────────────────────── 4) _rev_base velho ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — conferência do rev", () => {
  for (const origem of ORIGENS) {
    it(`rev_velho_p0409 (${NOME[origem]}): rev_base velho dá P0409 'conflito_versao: card' e NADA grava (preço, campo, rev)`, async () => {
      await withTx(async (c) => {
        const { card } = await prepara(c, origem, ["ncm_preenchido"]);
        const velho = (await estado(c, origem, card)).cardRev;
        await entraComo(c, null);
        await c.query("UPDATE public.modelos SET observacoes_gerais = 'outra pessoa' WHERE id = $1", [card]); // outra pessoa salvou: o rev do card sobe
        const antes = await estado(c, origem, card);
        expect(antes.cardRev).toBeGreaterThan(velho);
        const quer = nova(c, card, { header: { ncm: "61044300" }, preco: FIXO_VAREJO, rev: velho });
        await expect(quer).rejects.toMatchObject({ code: "P0409", message: "conflito_versao: card" });
        expect(await estado(c, origem, card)).toEqual(antes);
        // controle: o mesmo pedido com o rev atual passa
        await nova(c, card, { header: { ncm: "61044300" }, preco: FIXO_VAREJO, rev: antes.cardRev });
        expect((await estado(c, origem, card)).fxV).toBe("150.00");
      });
    });
  }

  it("fura_rev_nulo: _rev_base NULL = sem conferência (como o núcleo e como os 3 gravadores de hoje): grava mesmo com o card tendo mudado; quem faz isso já pode salvar o card E tem permissão de preço", async () => {
    await withTx(async (c) => {
      const { card } = await prepara(c, "revenda", ["ncm_preenchido"]);
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET observacoes_gerais = 'outra pessoa' WHERE id = $1", [card]);
      await nova(c, card, { header: { ncm: "61044300" }, preco: FIXO_VAREJO, rev: null });
      expect((await estado(c, "revenda", card)).fxV).toBe("150.00");
    });
  });
});

// ───────────────────────────────────────────── 5) revenda: markup e fixo na mesma chamada ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — revenda: markup e preço fixo numa chamada só", () => {
  const colocaValor = async (c: Client, produto: string): Promise<void> => {
    await entraComo(c, null);
    await c.query("UPDATE public.produtos_acabados SET valor_unitario = 50 WHERE id = $1", [produto]);
  };
  it("revenda_markup_e_fixo: markups dos 2 canais + fixo do varejo na MESMA chamada = o mesmo preço final das 2 chamadas de hoje", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, "revenda", ["ncm_preenchido"]);
      const b = await outroCard(c, "revenda");
      await colocaValor(c, a.produto);
      await colocaValor(c, b.produto);
      // hoje: 2 chamadas, markup primeiro e depois o fixo
      await rpc(c, "public.salvar_markups_produto_acabado($1::uuid, 2::numeric, 3::numeric)", [b.produto], "comum");
      await rpc(c, "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 99.9::numeric)", [b.produto], "comum");
      const hoje = await estado(c, "revenda", b.card);
      // agora: uma só, junto do Salvar do card
      await nova(c, a.card, { header: { ncm: "61044300" }, preco: { markup_atacado: 2, markup_varejo: 3, tocar_varejo: true, preco_varejo_fixo: 99.9 } });
      const agora = await estado(c, "revenda", a.card);
      expect({ ...agora, cardRev: 0, prodRev: 0, obs: null }).toEqual({ ...hoje, cardRev: 0, prodRev: 0, obs: null });
      expect({ mkA: Number(agora.mkA), fxV: Number(agora.fxV), mkV: agora.mkV }).toEqual({ mkA: 2, fxV: 99.9, mkV: null });
      expect(Number(agora.pa), "atacado vem do markup: 50 x 2").toBe(100);
      expect(Number(agora.pv), "varejo é o fixo").toBe(99.9);
    });
  });

  it("revenda_markup_de_um_canal_mantem_o_outro: só markup_atacado na chamada NÃO zera o markup do varejo (o _core de markup regrava os dois)", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, "revenda", []);
      await colocaValor(c, a.produto);
      await rpc(c, "public.salvar_markups_produto_acabado($1::uuid, 2::numeric, 3::numeric)", [a.produto], "comum");
      await nova(c, a.card, { preco: { markup_atacado: 2.5 } });
      const um1 = await estado(c, "revenda", a.card);
      expect([Number(um1.mkA), Number(um1.mkV)]).toEqual([2.5, 3]);
      await nova(c, a.card, { preco: { markup_varejo: null } }); // JSON null = esvazia o markup daquele canal
      const dois = await estado(c, "revenda", a.card);
      expect([Number(dois.mkA), dois.mkV]).toEqual([2.5, null]);
    });
  });
});

// ───────────────────────────────────────────── 6) permissão e loja ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — permissão de preço e loja", () => {
  for (const origem of ORIGENS) {
    it(`sem_permissao_de_preco (${NOME[origem]}): quem salva o card mas NÃO edita preço leva 42501, igual ao gravador de hoje, e nada grava; sem preço no pedido o mesmo usuário salva o card`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await prepara(c, origem, [], false);
        const antes = await estado(c, origem, card);
        const hoje = rpc(c, origem === "revenda" ? "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 150::numeric)" : "public.salvar_precos_fixo_produto_importado($1::uuid, false, NULL::numeric, true, 150::numeric)", [produto], "comum");
        const eHoje = await hoje.then(() => null, (e) => e);
        expect(eHoje).toMatchObject({ code: "42501" });
        const eNova = await nova(c, card, { header: { observacoes_gerais: "x" }, preco: FIXO_VAREJO }).then(() => null, (e) => e);
        expect(eNova).toMatchObject({ code: "42501", message: eHoje.message });
        expect(await estado(c, origem, card)).toEqual(antes);
        await nova(c, card, { header: { observacoes_gerais: "so o card" }, preco: null }); // sem preço: só o núcleo (quem edita o card passa)
        expect((await estado(c, origem, card)).obs).toBe("so o card");
      });
    });
  }

  it("outra_loja: quem é de OUTRA loja leva o mesmo 'nao_encontrado: modelo' (P0002) do núcleo, sem tocar no preço, e o rev não vira oráculo (rev errado dá o mesmo erro)", async () => {
    await withTx(async (c) => {
      const { card } = await prepara(c, "revenda", []);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('criacao', true, 'produto_acabado', true) WHERE tenant_id = $1", [OUTRA_LOJA]);
      await semJwt(c, async () => {
        await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_OUTRA, `${U_OUTRA}@teste`]);
        await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Outra loja', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id", [U_OUTRA, OUTRA_LOJA, `${U_OUTRA}@teste`]);
        for (const pagina of ["criacao_planejamento", "criacao_desenvolvimento", "criacao_planejamento:preco_venda"]) {
          await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [U_OUTRA, OUTRA_LOJA, pagina]);
        }
      });
      const antes = await estado(c, "revenda", card);
      // `rpc` entra como U_COMUM/U_SUPER: aqui quem chama é a pessoa de outra loja, então o SAVEPOINT é à mão (devolve o erro, ou null se passou)
      const como = async (sql: string, args: unknown[]): Promise<any> => {
        await entraComo(c, U_OUTRA);
        await c.query("SAVEPOINT outra");
        try {
          await c.query("SET LOCAL ROLE authenticated");
          await c.query(`SELECT ${sql} AS r`, args);
          return null;
        } catch (e) {
          return e;
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT outra"); // primeiro: com a txn abortada nenhum outro comando passa (e desfaz o SET LOCAL ROLE)
          await c.query("RELEASE SAVEPOINT outra");
        }
      };
      const NOVA = "public.salvar_card_comprado_com_preco($1::uuid, '{}'::jsonb, $2::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $3::jsonb)";
      const NUCLEO = "public.salvar_card_planejamento($1::uuid, '{}'::jsonb, $2::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)";
      const eNova = await como(NOVA, [card, antes.cardRev, j(FIXO_VAREJO)]);
      const eNovaRevErrado = await como(NOVA, [card, antes.cardRev + 99, j(FIXO_VAREJO)]);
      const eNucleo = await como(NUCLEO, [card, antes.cardRev]);
      expect(eNucleo).toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      expect(eNova).toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      expect(eNovaRevErrado).toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      expect(await estado(c, "revenda", card)).toEqual(antes);
    });
  });
});

// ───────────────────────────────────────────── 7) como alguém fura (casos extras) ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — como alguém fura", () => {
  it("fura_markup_no_importado: _preco de importado com markup (mesmo null) = P0001 'preco_invalido', nada grava", async () => {
    await withTx(async (c) => {
      const { card } = await prepara(c, "importado", []);
      const antes = await estado(c, "importado", card);
      for (const preco of [{ markup_atacado: 2 }, { markup_varejo: null }, { markup_varejo: 3, ...FIXO_VAREJO }]) {
        await expect(nova(c, card, { preco }), JSON.stringify(preco)).rejects.toMatchObject({ code: "P0001", message: "preco_invalido: markup nao se aplica ao produto importado" });
      }
      expect(await estado(c, "importado", card)).toEqual(antes);
    });
  });

  it("fura_card_interno: card INTERNO (sem produto comprado) com _preco = P0001 'card_sem_produto_comprado'; sem _preco salva como o núcleo", async () => {
    await withTx(async (c) => {
      await garante(c);
      await ligaModulosComprados(c);
      await prepararLoja(c, lojaComprado([]));
      await darPreco(c);
      const card = await criarCard(c, { origem: "interno" });
      await expect(nova(c, card, { preco: FIXO_VAREJO })).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("card_sem_produto_comprado") });
      await nova(c, card, { header: { observacoes_gerais: "interno ok" } });
      expect(await campo(c, card, "observacoes_gerais")).toBe("interno ok");
    });
  });

  it("fura_comprado_sem_produto: card de revenda SEM produto ligado com _preco = P0001 'card_sem_produto_comprado', nada grava", async () => {
    await withTx(async (c) => {
      await garante(c);
      await ligaModulosComprados(c);
      await prepararLoja(c, lojaComprado([]));
      await darPreco(c);
      const card = await criarCard(c, { origem: "revenda" }); // sem a linha em produtos_acabados
      await expect(nova(c, card, { header: { observacoes_gerais: "x" }, preco: FIXO_VAREJO })).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("card_sem_produto_comprado") });
      expect(await campo(c, card, "observacoes_gerais")).toBeNull();
    });
  });

  it("fura_forma_do_preco: não-objeto, chave desconhecida e tipo errado = P0001 'preco_invalido', nada grava; JSON null = sem preço", async () => {
    await withTx(async (c) => {
      const { card } = await prepara(c, "revenda", []);
      const antes = await estado(c, "revenda", card);
      const casos: Array<[unknown, string]> = [
        [[1, 2], "preco_invalido: esperado um objeto"], [7, "preco_invalido: esperado um objeto"], ["x", "preco_invalido: esperado um objeto"],
        [{ preco_venda: 10 }, "preco_invalido: chave desconhecida (preco_venda)"],
        [{ tocar_varejo: "sim", preco_varejo_fixo: 10 }, "preco_invalido: tocar_varejo deve ser verdadeiro ou falso"],
        [{ tocar_varejo: true, preco_varejo_fixo: "10" }, "preco_invalido: preco_varejo_fixo deve ser numero ou nulo"],
        [{ markup_atacado: true }, "preco_invalido: markup_atacado deve ser numero ou nulo"],
      ];
      for (const [preco, msg] of casos) {
        // objetos vão como JSON; os que não são objeto também (o `_preco` é jsonb)
        await expect(nova(c, card, { preco }), JSON.stringify(preco)).rejects.toMatchObject({ code: "P0001", message: msg });
      }
      expect(await estado(c, "revenda", card)).toEqual(antes);
      await expect(rpc(c, "public.salvar_card_comprado_com_preco($1::uuid, '{}'::jsonb, NULL::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'null'::jsonb)", [card])).resolves.toMatchObject({ modelo_id: card });
      // valor <= 0 volta do _core de preço, como no gravador de hoje
      await expect(nova(c, card, { preco: { tocar_varejo: true, preco_varejo_fixo: 0 } })).rejects.toMatchObject({ code: "P0001", message: "O preço precisa ser maior que zero." });
      expect(await estado(c, "revenda", card)).toEqual(antes);
    });
  });

  it("fura_lacuna_conhecida: ESVAZIAR um preço exigido pelo _preco passa SE não há outra mudança no mesmo Salvar (a foto de antes do núcleo já sai com o preço vazio); com outra mudança junto, o núcleo recusa. Mesma lacuna dos 3 gravadores de hoje (estacionada p/ a revisão de segurança)", async () => {
    await withTx(async (c) => {
      const { card, produto } = await prepara(c, "revenda", ["preco_venda_preenchido"]);
      await nova(c, card, { preco: FIXO_VAREJO }); // preenche
      expect((await estado(c, "revenda", card)).fxV).toBe("150.00");
      const cheio = await estado(c, "revenda", card);
      // com outra mudança junto: recusa (preço exigido vazio + outra mudança) e o preço de 150 fica
      await esperaRecusa(nova(c, card, { header: { observacoes_gerais: "x" }, preco: { tocar_varejo: true, preco_varejo_fixo: null } }), card, ["preco_venda_preenchido"]);
      expect(await estado(c, "revenda", card)).toEqual(cheio);
      // sem outra mudança: PASSA (a lacuna)
      await nova(c, card, { preco: { tocar_varejo: true, preco_varejo_fixo: null } });
      expect((await estado(c, "revenda", card)).fxV, "LACUNA: o preço exigido foi esvaziado e o banco aceitou").toBeNull();
      void produto;
    });
  });

  it("auditoria: o preço gravado pela função nova deixa AUTOR e hora (linha de edição do produto e do card), igual ao gravador de hoje, sem log novo", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, "revenda", []);
      const b = await outroCard(c, "revenda");
      const edicoes = async (ids: string[]) =>
        (await c.query("SELECT tabela, user_id, origem, created_at FROM public.audit_log WHERE acao = 'editar' AND registro_id = ANY($1::uuid[]) ORDER BY tabela", [ids])).rows;
      await rpc(c, "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 150::numeric)", [b.produto], "comum");
      const hoje = await edicoes([b.produto, b.card]);
      await nova(c, a.card, { preco: FIXO_VAREJO });
      const agora = await edicoes([a.produto, a.card]);
      expect(agora.map((l) => l.tabela)).toEqual(["modelos", "produtos_acabados"]);
      expect(agora.map((l) => [l.tabela, l.user_id, l.origem])).toEqual(hoje.map((l) => [l.tabela, l.user_id, l.origem]));
      for (const l of agora) {
        expect(l.user_id, `autor da linha de ${l.tabela}`).toBe(U_COMUM);
        expect(l.origem).toBe("pessoa");
        expect(l.created_at).not.toBeNull();
      }
    });
  });
});

// ───────────────────────────────────────────── 8) o arquivo, a ACL e a volta ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-comprado — arquivo, permissões e volta", () => {
  const PRIV = `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an,
    (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pu`;

  it("arquivos: ASCII puro, 1 BEGIN/COMMIT, cria SÓ as 2 funções (nada existente é redefinido), sem DROP/ALTER/gatilho/tabela, RAISE só ASCII", () => {
    const mig = lerArquivo(MIG);
    for (const [nome, txt] of [["ida", mig], ["_down_drop", lerArquivo(DROP)]] as const) {
      // eslint-disable-next-line no-control-regex
      expect(/[^\x00-\x7F]/.test(txt), `${nome} tem caractere fora do ASCII`).toBe(false);
      expect((txt.match(/^BEGIN;/gm) ?? []).length, nome).toBe(1);
      expect((txt.match(/^COMMIT;/gm) ?? []).length, nome).toBe(1);
      expect(txt).not.toMatch(/^\s*\\i\b/m);
    }
    const criadas = [...mig.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.([a-z_0-9]+)\(/gm)].map((m) => m[1]);
    expect(criadas).toEqual(["_salvar_card_comprado_com_preco_core", "salvar_card_comprado_com_preco"]);
    const semComentario = mig.replace(/--[^\n]*/g, "");
    expect(semComentario).not.toMatch(/\b(DROP\s+(FUNCTION|TABLE|TRIGGER)|ALTER\s+TABLE|CREATE\s+(TABLE|TRIGGER|POLICY))\b/i);
    for (const m of mig.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(/^[\x20-\x7E]*$/.test(m[1]), `RAISE com acento: ${m[1]}`).toBe(true);
  });

  it("texto_vivo: o corpo das 2 funções NÃO cita nenhum _obrig_*, nem o interno de recálculo de preço, nem a porta _inicial (as guardas dos _down_drop varrem o texto)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = (await c.query("SELECT proname, prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('salvar_card_comprado_com_preco', '_salvar_card_comprado_com_preco_core')")).rows;
      expect(r.map((x) => x.proname).sort()).toEqual(["_salvar_card_comprado_com_preco_core", "salvar_card_comprado_com_preco"]);
      for (const f of r) {
        expect(f.prosrc, f.proname).not.toMatch(/_obrig|recomputar_precos_modelo_core|salvar_card_planejamento_inicial/);
        expect(f.prosrc, f.proname).toMatch(/salvar_card_planejamento\(/);
      }
    });
  });

  it("acl: o wrapper só authenticated (nem anon nem PUBLIC); o _core ninguém (invariante 9); as duas DEFINER com search_path fixo", async () => {
    await withTx(async (c) => {
      await garante(c);
      expect(await um(c, PRIV, [SIG_WRAP])).toEqual({ au: true, an: false, pu: 0 });
      expect(await um(c, PRIV, [SIG_CORE])).toEqual({ au: false, an: false, pu: 0 });
      const r = (await c.query("SELECT proname, prosecdef, proconfig FROM pg_proc WHERE oid IN (to_regprocedure($1), to_regprocedure($2))", [SIG_WRAP, SIG_CORE])).rows;
      for (const f of r) {
        expect(f.prosecdef, f.proname).toBe(true);
        expect(f.proconfig, f.proname).toEqual(["search_path=public"]);
      }
    });
  });

  it("ida_idempotente_e_volta: reaplicar a ida é no-op; o _down_drop apaga as 2 (2x = no-op) e recusa enquanto outra função citar o wrapper", async () => {
    await withTx(async (c) => {
      await garante(c);
      const md5 = async (): Promise<string[]> => (await c.query("SELECT md5(pg_get_functiondef(oid)) AS m FROM pg_proc WHERE oid IN (to_regprocedure($1), to_regprocedure($2)) ORDER BY proname", [SIG_WRAP, SIG_CORE])).rows.map((x) => x.m);
      const antes = await md5();
      await aplicarArquivo(c, MIG);
      await zeraTravas(c);
      expect(await md5()).toEqual(antes);
      // uma função de fora que cita o wrapper trava a volta
      await c.query("SAVEPOINT cita");
      await c.query(`CREATE FUNCTION public.zz_cita_9b() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN PERFORM public.salvar_card_comprado_com_preco(NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL); END $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9989_down_drop") });
      await c.query("ROLLBACK TO SAVEPOINT cita");
      await c.query("RELEASE SAVEPOINT cita");
      expect(await obrigViva(c, ENTRADA)).toBe(true);
      await aplicarArquivo(c, DROP);
      await zeraTravas(c);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      expect((await c.query("SELECT 1 FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_CORE])).rowCount).toBe(0);
      await aplicarArquivo(c, DROP); // 2x = no-op
      await zeraTravas(c);
      // e a ida volta a funcionar do zero
      await aplicarArquivo(c, MIG);
      await zeraTravas(c);
      expect(await md5()).toEqual(antes);
    });
  });
});

// ───────────────────────────────────────────── 9) com o KANBAN AUTOMÁTICO ligado (Minor 1 da revisão da 9B) ─────────────────────────────────────────────
// Os casos acima rodam com o automático DESLIGADO (o padrão do `prepararLoja`: a coluna gravada vale). Com ele LIGADO o preço entra antes da foto do núcleo e o motor do kanban move o card ao fim da
// transação (fila do kanban, custo e o gatilho adiado de posição). O `rpc` do harness só dispara o gatilho de posição; aqui a chamada fecha TUDO que o COMMIT fecharia (`SET CONSTRAINTS ALL IMMEDIATE`),
// ainda como `authenticated`, dentro do savepoint — um erro do fim da transação sobe como o do COMMIT de verdade.
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const REQ_ENTRADA = "ordem_criacao_enviada";
const STATUS_K = ["em_modelagem", "desenho_tecnico", "aprovado"] as const;

async function rpcFimDaTxn(c: Client, sql: string, args: unknown[]): Promise<any> {
  await entraComo(c, U_COMUM);
  await c.query("SAVEPOINT obrig_k");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(`SELECT ${sql} AS r`, args);
    await c.query("SET CONSTRAINTS ALL IMMEDIATE"); // simula o COMMIT, no papel da requisição
    await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_k");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_k");
    await c.query("RELEASE SAVEPOINT obrig_k");
    throw e;
  }
}
const revDoCard = async (c: Client, id: string): Promise<number> => (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [id])).rev;
const nucleoK = async (c: Client, id: string, header: unknown): Promise<any> =>
  rpcFimDaTxn(c, "public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [id, j(header), await revDoCard(c, id)]);
const novaK = async (c: Client, id: string, header: unknown, preco: unknown): Promise<any> =>
  rpcFimDaTxn(c, "public.salvar_card_comprado_com_preco($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $4::jsonb)", [id, j(header), await revDoCard(c, id), j(preco)]);
const precoPor2Chamadas = async (c: Client, origem: OrigemComprada, produto: string): Promise<void> => {
  await rpcFimDaTxn(c, origem === "revenda" ? "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 150::numeric)" : "public.salvar_precos_fixo_produto_importado($1::uuid, false, NULL::numeric, true, 150::numeric)", [produto]);
};
const statusDe = async (c: Client, id: string): Promise<string | null> => (await um<{ s: string | null }>(c, "SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1", [id])).s;

/** Loja com o kanban AUTOMÁTICO ligado (as 5 colunas, todas com a entrada `ordem_criacao_enviada`), as chaves em colunas do comprado, quem salva com permissão de preço, e o card gravado em `status`. */
async function preparaK(c: Client, origem: OrigemComprada, colunasComprado: Record<string, string>, status: string): Promise<{ card: string; produto: string }> {
  await garante(c);
  await ligaModulosComprados(c);
  const requisitos = Object.fromEntries(FLUXO5.map((k) => [k, [REQ_ENTRADA]]));
  await prepararLoja(c, { permitidos: Object.keys(colunasComprado), colunas: {}, colunasComprado, fluxo: FLUXO5, kanbanAuto: true, requisitos });
  await semJwt(c, async () => {
    await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
    await c.query("UPDATE public.tenant_config SET revenda_kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(requisitos)]);
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  });
  await darPreco(c);
  await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
  const card = await criarCardComprado(c, origem, {}, null);
  await entraComo(c, null);
  await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [card, status]);
  await c.query("SELECT set_config('app.kanban_sistema', '', true)");
  expect((await um<{ k: boolean }>(c, "SELECT kanban_automatico AS k FROM public.tenant_config WHERE tenant_id = $1", [T])).k, "o kanban automático está LIGADO neste palco").toBe(true);
  return { card, produto: await produtoDoCard(c, origem, card) };
}
interface EstadoK extends Estado { st: string | null }
const estadoK = async (c: Client, origem: OrigemComprada, card: string): Promise<EstadoK> => ({ ...(await estado(c, origem, card)), st: await statusDe(c, card) });

describe.skipIf(!RODA)("obrig-preco-comprado — com o kanban AUTOMÁTICO ligado", () => {
  for (const origem of ORIGENS) {
    for (const status of STATUS_K) {
      it(`k_recusa_nao_persiste_preco (${NOME[origem]}, card em ${status}): NCM exigido vazio; o núcleo sozinho recusa e a função nova recusa IGUAL; preço, observação, rev do card e do produto e a coluna ficam como estavam`, async () => {
        await withTx(async (c) => {
          const { card } = await preparaK(c, origem, { ncm_preenchido: "em_modelagem" }, status);
          const header = { observacoes_gerais: "mudou" };
          await esperaRecusa(nucleoK(c, card, header), card, ["ncm_preenchido"]); // CONTROLE: o núcleo sozinho recusa neste palco
          const antes = await estadoK(c, origem, card);
          await esperaRecusa(novaK(c, card, header, FIXO_VAREJO), card, ["ncm_preenchido"]);
          expect(await estadoK(c, origem, card), "nada ficou: nem preço, nem observação, nem rev, nem coluna").toEqual(antes);
          expect(antes.fxV).toBeNull();
          expect(antes.st).toBe(status);
        });
      });

      it(`k_preco_exigido_junto_passa (${NOME[origem]}, card em ${status}): Preço exigido vazio; o núcleo sozinho recusa; mandar o preço junto passa, grava preço + observação, e o motor leva o card a 'aprovado' no fim`, async () => {
        await withTx(async (c) => {
          const { card } = await preparaK(c, origem, { preco_venda_preenchido: "em_modelagem" }, status);
          const header = { observacoes_gerais: "com preco" };
          await esperaRecusa(nucleoK(c, card, header), card, ["preco_venda_preenchido"]); // CONTROLE
          await esperaRecusa(novaK(c, card, header, null), card, ["preco_venda_preenchido"]); // sem preço no pedido a função nova é o núcleo
          const r = await novaK(c, card, header, FIXO_VAREJO);
          expect(r.modelo_id).toBe(card);
          const e = await estadoK(c, origem, card);
          expect(e.fxV).toBe("150.00");
          expect(e.obs).toBe("com preco");
          expect(Number(e.pv)).toBe(150);
          expect(e.st, "o motor do kanban julga no fim da transação, com o preço já gravado").toBe("aprovado");
        });
      });

      it(`k_preco_junto_mas_falta_o_da_proxima_coluna (${NOME[origem]}, card em ${status}): Preço exigido em em_modelagem e NCM exigido em em_pilotagem; com o preço o card ganharia em_pilotagem, onde o NCM falta: recusa e NADA fica (pelas 2 chamadas o preço ficaria e o card andaria)`, async () => {
        await withTx(async (c) => {
          const colunas = { preco_venda_preenchido: "em_modelagem", ncm_preenchido: "em_pilotagem" };
          const { card } = await preparaK(c, origem, colunas, status);
          const header = { observacoes_gerais: "x" };
          await esperaRecusa(nucleoK(c, card, header), card, status === "aprovado" ? ["ncm_preenchido", "preco_venda_preenchido"] : ["preco_venda_preenchido"]); // CONTROLE
          const antes = await estadoK(c, origem, card);
          await esperaRecusa(novaK(c, card, header, FIXO_VAREJO), card, ["ncm_preenchido"]);
          expect(await estadoK(c, origem, card), "nada ficou").toEqual(antes);
          // o mesmo pedido por 2 chamadas (preço antes, núcleo depois): o preço COMITA e só então o núcleo recusa
          const b = await preparaK(c, origem, colunas, status);
          await precoPor2Chamadas(c, origem, b.produto);
          await esperaRecusa(nucleoK(c, b.card, header), b.card, ["ncm_preenchido"]);
          expect((await estadoK(c, origem, b.card)).fxV, "controle: pelas 2 chamadas de hoje o preço ficou salvo").toBe("150.00");
        });
      });
    }
  }
});

// o super admin e o usuário de teste só existem para o `entraComo`/`rpc` do harness
void U_SUPER;
