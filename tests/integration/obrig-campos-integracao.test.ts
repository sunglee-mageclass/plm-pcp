/**
 * Campos obrigatórios (Deploy E, item a) — Task 14b: as 4 condições da Integração (REF / SKU, Preço de custo, Cor base, Cor apelido) entram no catálogo (39 → 43). Migration 20261231999600.
 *
 * Tudo na cópia local, em txn revertida (`withTx`), caminhos literais. Cobre: catálogo e lista do super admin; PARIDADE (todos os cards da cópia) de REF / SKU e Cor base contra o retrato da Integração e do
 * Preço de custo contra o `previsto` de `_custo_unitario_modelos_core`, COM e SEM login (as funções novas não leem claims); Cor apelido (interno e comprado, montados aqui); a coluna da REF em
 * `_obrig_colunas_efetivas`; o avaliador (a chave só aparece quando a loja a liberou); ACL das 3 funções novas; `_down` → ida; e a guarda da 994000 com a 999600 viva.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { FLUXO, OBRIG_FILA, T, U_COMUM, U_SUPER, criarCadastros, criarCard, criarCardComprado, entraComo, dropObrigSePreciso, obrigViva, prepararLoja, produtoDoCard, salvarNucleo, sem999500, sem999600, vencerMarcador } from "./obrig-helpers";
import { OBRIG_CAMPOS } from "../../src/lib/obrigatorios/catalogo";
import { cqPcpViva } from "./cq-pcp-helpers";
import { AV_999940, MAPA_999940, posfViva, voltaPosfSePreciso } from "./posf-helpers";

const MIG = "supabase/migrations/20261231999600_obrig_campos_integracao.sql";
const DOWN = "supabase/rollback/20261231999600_obrig_campos_integracao_down.sql";
const MIG994 = "supabase/migrations/20261231994000_obrig_regua_veredito.sql";
const DOWN994 = "supabase/rollback/20261231994000_obrig_regua_veredito_down.sql";
const MIG998600 = "supabase/migrations/20261231998600_obrig_colunas_materialized.sql";
const MIG999500 = "supabase/migrations/20261231999500_obrig_inicio_kanban.sql";
const DOWN999500 = "supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql";
const SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
const SCL_999700 = "e7133f6e7e2ae345b50598ba56ace974"; // o texto que a 999700 (parte c, card nasce no Desenvolvimento) deixa; ela contem a 999500 inteira
const SCL_999900 = "7bfbf7431d63bddab711878ce6adefb5"; // o texto que a 999900 (Deploy F, CQ do PCP) deixa por cima da 999700, se estiver viva (as 4 chaves cq_pcp_* a mais)
/** O texto de `salvar_config_loja` que a cópia local tem NESTA txn: o da 999900 se a frente do CQ do PCP está viva, senão o da 999700. */
const sclVivoEsperado = async (c: Client): Promise<string> => ((await cqPcpViva(c)) ? SCL_999900 : SCL_999700);
const NEUTRO_CE = "ad46371ef69e69903aad4763288274fa";
const NEUTRO_VER = "5f5df9b1948b347bdc75b36f5031e89e";
const RODA = hasDb && ehBancoLocal();

const QUATRO = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"] as const;
const NOVAS = ["public._obrig_cond_ref_sku(uuid)", "public._obrig_cond_preco_custo(uuid)", "public._obrig_cond_cor(uuid,boolean)"] as const;
const SIGS = {
  cat: "public._obrig_catalogo()",
  uni: "public._obrig_unidades()",
  ce: "public._obrig_colunas_efetivas(uuid,boolean,text[])",
  av: "public._avaliar_condicoes_kanban_core(uuid,uuid[])",
  ver: "public._obrig_veredito(text[],jsonb,text[],boolean)",
  mas: "public._auditoria_dados_mascarados(text,jsonb,integer)", // Task 16: a isencao das 4 chaves de dinheiro do catalogo no mapa da config (Auditoria)
  mapa: "public._corvo_mapa_permissao()", // Task 16: as 4 chaves no mapa do corvo
} as const;
type Chave = keyof typeof SIGS;
const ANTES: Record<Chave, string> = { cat: "574aed8ca45f1c9de307cdc6f08c54ba", uni: "823fddb198294f5bbbc21665b22b400a", ce: "58cb369a1e737cc06bd27a8431dbd018", av: "02b58368012eb56952b701029363ecfa", ver: "8d3aea7ad9693b0d671a9e07fb5b2bb2", mas: "178a44acc89ac8fa82e41a2b1d8ea017", mapa: "a87d9ea9b4394d0d127f048595b61a4e" };
const DEPOIS: Record<Chave, string> = { cat: "fc4331d75a61e2de4fc4aede4bc9746c", uni: "7177f0b4d5ac582d2095535f6730c778", ce: "b7553bb9aabdc9d9fe94463775c54145", av: "bd6b4dcc35ccde8e0d3981f97f341f93", ver: "775581463c28d54c8da2eb73afdc14e9", mas: "52a47dcb819d00760aeb7edc207ca3ac", mapa: "e898ff8e56a713f43c57f321d782c492" };
const NOVAS_MD5: Record<string, string> = {
  "public._obrig_cond_ref_sku(uuid)": "924d9e11debc484049b708cb533afc4a",
  "public._obrig_cond_preco_custo(uuid)": "318976348a4fb4bbe77e02aae3f96cc4",
  "public._obrig_cond_cor(uuid,boolean)": "656847f16c27ffcf26b0ed9f15f33365",
};

const md5 = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const md5s = async (c: Client): Promise<Record<Chave, string | null>> => ({ cat: await md5(c, SIGS.cat), uni: await md5(c, SIGS.uni), ce: await md5(c, SIGS.ce), av: await md5(c, SIGS.av), ver: await md5(c, SIGS.ver), mas: await md5(c, SIGS.mas), mapa: await md5(c, SIGS.mapa) });
/** Pos-F (999940): por CIMA da 999600 ela redefine o avaliador do kanban e o mapa do corvo. Com ela viva (POSF_TXN=1) os 2 md5 "vivos" sao os dela; senao, os da 999600. */
const avVivoEsperado = async (c: Client): Promise<string> => ((await posfViva(c)) ? AV_999940 : DEPOIS.av);
const mapaVivoEsperado = async (c: Client): Promise<string> => ((await posfViva(c)) ? MAPA_999940 : DEPOIS.mapa);
/** `DEPOIS` da 999600, com o avaliador e o mapa trocados pelos da 999940 quando ela esta viva nesta txn. */
const depoisVivo = async (c: Client): Promise<Record<Chave, string>> => ({ ...DEPOIS, av: await avVivoEsperado(c), mapa: await mapaVivoEsperado(c) });
/** O erro (ou null) de um comando, num savepoint (a txn do teste continua). */
async function erro(c: Client, sql: string, p: unknown[] = []): Promise<string | null> {
  await c.query("SAVEPOINT erro_t14b");
  try {
    await c.query(sql, p);
    await c.query("RELEASE SAVEPOINT erro_t14b");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT erro_t14b");
    return String(e.message);
  }
}
/** Garante a 999600 VIVA nesta txn (a cópia local a tem; se alguém a desfez, aplica). */
async function garante(c: Client): Promise<void> {
  exigeBancoLocal();
  const e = OBRIG_FILA.find((x) => x.id === "999600")!;
  if (!(await obrigViva(c, e))) await aplicarArquivo(c, MIG);
}
/** Um usuário de cada loja que tem card (prefere super admin / admin da loja: vê custos). */
async function usuariosPorLoja(c: Client): Promise<{ tenant: string; uid: string | null; n: number }[]> {
  return (
    await c.query(
      `SELECT m.tenant_id AS tenant, count(*)::int AS n,
              (SELECT u.id FROM public.users u WHERE u.tenant_id = m.tenant_id ORDER BY (u.role = 'super_admin') DESC, (u.role = 'tenant_admin') DESC, u.id LIMIT 1) AS uid
         FROM public.modelos m GROUP BY m.tenant_id ORDER BY count(*) DESC`,
    )
  ).rows;
}

describe.skipIf(!RODA)("obrig-campos-integracao — catálogo, lista do super admin e registro", () => {
  it("catalogo_43: as 39 de antes na mesma ordem + as 4 no FIM; o TS (OBRIG_CAMPOS) diz o mesmo; a lista do super admin aceita as 4 e recusa chave fora do catálogo", async () => {
    await withTx(async (c) => {
      await garante(c);
      const cat = (await um<{ a: string[] }>(c, "SELECT public._obrig_catalogo() AS a")).a;
      expect(cat).toHaveLength(43);
      expect(new Set(cat).size).toBe(43);
      expect(cat.slice(39)).toEqual([...QUATRO]);
      expect(cat).toEqual(OBRIG_CAMPOS.map((x) => x.key));
      await entraComo(c, U_SUPER);
      const r = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ref_sku_definidos','preco_custo_calculado','cor_base_definida','cor_apelido_definida','ncm_preenchido']) AS r", [T]);
      expect([...r.r].sort()).toEqual(["cor_apelido_definida", "cor_base_definida", "ncm_preenchido", "preco_custo_calculado", "ref_sku_definidos"]);
      expect(await erro(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['chave_que_nao_existe'])", [T]), "chave fora do catálogo é recusada").not.toBeNull();
    });
  });

  it("registro: a 999600 é a ÚLTIMA da fila, só tem `down` (sem `drop`), a sentinela é a função da REF; o md5 das 10 funções (7 redefinidas + 3 novas) é o do cabeçalho", async () => {
    const e = OBRIG_FILA[OBRIG_FILA.length - 1];
    expect(e.id).toBe("999600");
    expect(e.down).toBe(DOWN);
    expect(e.drop).toBeUndefined();
    await withTx(async (c) => {
      await garante(c);
      expect(await obrigViva(c, e)).toBe(true);
      expect(await md5s(c)).toEqual(await depoisVivo(c));
      for (const s of NOVAS) expect(await md5(c, s), s).toBe(NOVAS_MD5[s]);
    });
  });
});

describe.skipIf(!RODA)("obrig-campos-integracao — PARIDADE com a Integração e com o custo previsto (todos os cards da cópia local), COM e SEM login", () => {
  it("ref_sku_e_cor_base_igual_ao_retrato: para TODO card, `_obrig_cond_ref_sku` ≡ 'o retrato não tem falta de ref_sku/variantes/tamanho_tipo' e `_obrig_cond_cor(false)` ≡ 'sem falta de cor_base/variantes'; o valor é o MESMO com e sem login", async () => {
    await withTx(async (c) => {
      await garante(c);
      const SQL = `SELECT m.id, m.origem,
          public._obrig_cond_ref_sku(m.id) AS ref, public._obrig_cond_cor(m.id, false) AS cor, public._obrig_cond_cor(m.id, true) AS ap,
          NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public._integracao_retrato_core(m.id, ARRAY['ref_sku'], '{}'::jsonb) -> 'faltas') f WHERE f ->> 'campo' IN ('ref_sku', 'variantes', 'tamanho_tipo')) AS ref_i,
          NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public._integracao_retrato_core(m.id, ARRAY['cor_base'], '{}'::jsonb) -> 'faltas') f WHERE f ->> 'campo' IN ('cor_base', 'variantes')) AS cor_i
        FROM public.modelos m ${"WHERE m.tenant_id = $1"} ORDER BY m.id`;
      const lojas = await usuariosPorLoja(c);
      let total = 0, comLogin = 0, divRef = 0, divCor = 0, divLogin = 0;
      const placar: Record<string, number> = {};
      for (const l of lojas) {
        // SEM login (como o gatilho e a fila do kanban chamam)
        await entraComo(c, null);
        const sem = (await c.query(SQL, [l.tenant])).rows;
        total += sem.length;
        for (const r of sem) {
          if (r.ref !== r.ref_i) divRef++;
          if (r.cor !== r.cor_i) divCor++;
          placar[`${r.origem}:ref=${r.ref}`] = (placar[`${r.origem}:ref=${r.ref}`] ?? 0) + 1;
        }
        // COM login de um usuário da loja: o MESMO resultado (e o retrato do mesmo usuário também concorda)
        if (l.uid) {
          await entraComo(c, l.uid);
          const com = (await c.query(SQL, [l.tenant])).rows;
          comLogin += com.length;
          for (let i = 0; i < com.length; i++) {
            if (com[i].ref !== sem[i].ref || com[i].cor !== sem[i].cor || com[i].ap !== sem[i].ap) divLogin++;
            if (com[i].ref !== com[i].ref_i) divRef++;
            if (com[i].cor !== com[i].cor_i) divCor++;
          }
        }
      }
      await entraComo(c, null);
      console.log(`[14b] paridade REF/SKU e Cor base: ${total} cards sem login, ${comLogin} com login; divergências ref=${divRef} cor_base=${divCor} login≠semlogin=${divLogin}; ${JSON.stringify(placar)}`);
      expect(total).toBeGreaterThan(0);
      expect(divRef, "REF / SKU ≡ retrato").toBe(0);
      expect(divCor, "Cor base ≡ retrato").toBe(0);
      expect(divLogin, "com e sem login dá o mesmo").toBe(0);
    });
  }, 240_000);

  it("preco_custo_igual_ao_previsto: para todo card, `_obrig_cond_preco_custo` ≡ `_integracao_num(previsto, 2) IS NOT NULL` do `_custo_unitario_modelos_core` (com login); sem login ela continua calculando e a outra devolve vazio", async () => {
    await withTx(async (c) => {
      await garante(c);
      const lojas = await usuariosPorLoja(c);
      let total = 0, div = 0, pequenos = 0, semUsuario = 0, semLoginDiverge = 0;
      for (const l of lojas) {
        if (!l.uid) {
          semUsuario += l.n;
          continue;
        }
        await entraComo(c, l.uid);
        const j = (await um<{ j: Record<string, { previsto?: number | string | null }> }>(c, "SELECT public._custo_unitario_modelos_core(array(SELECT id FROM public.modelos WHERE tenant_id = $1)) AS j", [l.tenant])).j;
        const SQL = `SELECT m.id, public._obrig_cond_preco_custo(m.id) AS meu,
                public._integracao_num(NULLIF($2::jsonb -> m.id::text ->> 'previsto', '')::numeric, 2) IS NOT NULL AS ref,
                NULLIF($2::jsonb -> m.id::text ->> 'previsto', '')::numeric AS previsto
              FROM public.modelos m WHERE m.tenant_id = $1 ORDER BY m.id`;
        const com = (await c.query(SQL, [l.tenant, JSON.stringify(j)])).rows;
        await entraComo(c, null);
        const vazio = (await um<{ j: Record<string, unknown> }>(c, "SELECT public._custo_unitario_modelos_core(array(SELECT id FROM public.modelos WHERE tenant_id = $1)) AS j", [l.tenant])).j;
        expect(Object.keys(vazio), "sem login `_custo_unitario_modelos_core` devolve {} (por isso a nossa não a chama)").toHaveLength(0);
        const sem = (await c.query("SELECT m.id, public._obrig_cond_preco_custo(m.id) AS meu FROM public.modelos m WHERE m.tenant_id = $1 ORDER BY m.id", [l.tenant])).rows;
        for (let i = 0; i < com.length; i++) {
          total++;
          if (com[i].meu !== com[i].ref) div++;
          if (com[i].previsto !== null && Number(com[i].previsto) > 0 && Number(com[i].previsto) < 0.005) pequenos++;
          if (sem[i].meu !== com[i].meu) semLoginDiverge++;
        }
      }
      console.log(`[14b] paridade Preço de custo: ${total} cards comparados (+${semUsuario} de loja sem usuário, fora); divergências=${div}; previsto entre 0 e 0,005=${pequenos}; com≠sem login=${semLoginDiverge}`);
      expect(total).toBeGreaterThan(0);
      expect(div, "Preço de custo ≡ previsto > 0").toBe(0);
      expect(semLoginDiverge, "com e sem login dá o mesmo").toBe(0);
    });
  }, 240_000);
});

describe.skipIf(!RODA)("obrig-campos-integracao — Cor base e Cor apelido (cards montados aqui)", () => {
  const ap = async (c: Client, cor: string, nome: string): Promise<string> => (await um<{ id: string }>(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, $2, $3, 'claro') RETURNING id", [T, nome, cor])).id;
  const cond = async (c: Client, id: string): Promise<{ base: boolean; apelido: boolean }> => {
    const r = await um<{ b: boolean; a: boolean }>(c, "SELECT public._obrig_cond_cor($1, false) AS b, public._obrig_cond_cor($1, true) AS a", [id]);
    return { base: r.b, apelido: r.a };
  };
  const loja = (c: Client) => prepararLoja(c, { permitidos: [], colunas: {} });

  it("comprado (revenda): sem linha cor × tamanho = falta; cor sem apelido = base ok, apelido falta; variante COM grade e SEM cor = base falta; variante sem grade não conta; tudo preenchido = ok", async () => {
    await withTx(async (c) => {
      await garante(c);
      await loja(c);
      const cad = await criarCadastros(c);
      const apelido = await ap(c, cad.cor, "ITEST ap 1");
      const card = await criarCardComprado(c, "revenda");
      const prod = await produtoDoCard(c, "revenda", card);
      await entraComo(c, null);
      expect(await cond(c, card), "sem variante").toEqual({ base: false, apelido: false });
      await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id) VALUES ($1, $2, 1, $3)", [T, prod, cad.cor]);
      expect(await cond(c, card), "variante sem grade não conta").toEqual({ base: false, apelido: false });
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"P\": 5}'::jsonb, 5)", [card]);
      expect(await cond(c, card), "cor sem apelido").toEqual({ base: true, apelido: false });
      await c.query("UPDATE public.produto_acabado_variantes SET cor_apelido_id = $2 WHERE produto_acabado_id = $1 AND ordem = 1", [prod, apelido]);
      expect(await cond(c, card), "cor e apelido").toEqual({ base: true, apelido: true });
      await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem) VALUES ($1, $2, 2)", [T, prod]);
      expect(await cond(c, card), "2ª variante SEM grade: não conta").toEqual({ base: true, apelido: true });
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{\"P\": 3}'::jsonb, 3)", [card]);
      expect(await cond(c, card), "2ª variante COM grade e sem cor: a cor base falta; sem apelido também").toEqual({ base: false, apelido: false });
    });
  });

  it("interno (Tecido 1): a cor e o apelido vêm da variante do tecido; cadastro da cor corrigido = a condição passa na hora (sem valor guardado)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await loja(c);
      const cad = await criarCadastros(c);
      const apelido = await ap(c, cad.cor, "ITEST ap 2");
      const card = await criarCard(c, { origem: "interno" });
      await entraComo(c, null);
      const mt = (await um<{ id: string }>(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id", [card, cad.art1])).id;
      await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)", [mt, cad.v1a]);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"M\": 4}'::jsonb, 4)", [card]);
      expect(await cond(c, card), "variante do tecido sem cor no cadastro").toEqual({ base: false, apelido: false });
      await c.query("UPDATE public.variantes_tecido SET cor_id = $2 WHERE id = $1", [cad.v1a, cad.cor]);
      expect(await cond(c, card), "cor preenchida no cadastro do tecido: passa na hora").toEqual({ base: true, apelido: false });
      await c.query("UPDATE public.variantes_tecido SET cor_apelido_id = $2 WHERE id = $1", [cad.v1a, apelido]);
      expect(await cond(c, card)).toEqual({ base: true, apelido: true });
    });
  });
});

describe.skipIf(!RODA)("obrig-campos-integracao — a coluna da REF em `_obrig_colunas_efetivas` e o avaliador", () => {
  const REF = "ref_sku_definidos";
  const NCM = "ncm_preenchido";
  const efetivas = async (c: Client, comprado = false): Promise<Record<string, string>> => (await um<{ j: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1, $2, NULL) AS j", [T, comprado])).j;
  const refExibe = (c: Client, v: string | null) => semJwt(c, () => c.query("UPDATE public.tenant_config SET ref_exibir_status = $2 WHERE tenant_id = $1", [T, v]));

  it("a REF só vale a partir da coluna em que nasce (a própria, `inicio` ou a escolhida antes dela viram a da REF); depois dela vale a escolhida; as outras chaves não mudam", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [REF, NCM], colunas: { [REF]: FLUXO[0], [NCM]: FLUXO[0] } });
      await refExibe(c, "em_pilotagem");
      expect(await efetivas(c), "escolhida ANTES da REF: vale a da REF; a outra chave não muda").toEqual({ [REF]: "em_pilotagem", [NCM]: "desenho_tecnico" });
      await prepararLoja(c, { permitidos: [REF, NCM], colunas: { [REF]: "aprovado", [NCM]: "aprovado" } });
      await refExibe(c, "em_pilotagem");
      expect((await efetivas(c))[REF], "escolhida DEPOIS da REF: vale a escolhida").toBe("aprovado");
      await prepararLoja(c, { permitidos: [REF, NCM], colunas: {} });
      await semJwt(c, () => c.query("UPDATE public.tenant_config SET obrig_colunas = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify({ proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1], comprado: null } })]));
      await refExibe(c, "em_pilotagem");
      expect(await efetivas(c), "só o `inicio`: a REF espera a coluna dela, a outra usa o `inicio`").toEqual({ [REF]: "em_pilotagem", [NCM]: "em_negociacao" });
      await refExibe(c, null);
      expect((await efetivas(c))[REF], "ref_exibir_status ausente = aprovado").toBe("aprovado");
      await refExibe(c, "coluna_que_sumiu");
      expect((await efetivas(c))[REF], "coluna da REF que sumiu do quadro = aprovado").toBe("aprovado");
    });
  });

  it("comprado com fluxo reduzido: vale a 1ª coluna do fluxo dele em que a REF já existe; se a REF nunca nasce nesse fluxo, REF / SKU não é exigido; a chave solta da lista do super admin não é exigida", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [REF, NCM], colunas: {}, colunasComprado: { [REF]: FLUXO[0], [NCM]: FLUXO[0] }, fluxoComprado: ["desenho_tecnico", "em_negociacao", "aprovado"] });
      await refExibe(c, "em_pilotagem");
      expect(await efetivas(c, true), "a REF nasce em Em pilotagem, que o comprado não tem: a 1ª coluna dele a partir dali é Aprovado").toEqual({ [REF]: "aprovado", [NCM]: "desenho_tecnico" });
      await prepararLoja(c, { permitidos: [REF, NCM], colunas: {}, colunasComprado: { [REF]: FLUXO[0], [NCM]: FLUXO[0] }, fluxoComprado: ["desenho_tecnico", "em_negociacao"] });
      await refExibe(c, "em_pilotagem");
      expect(await efetivas(c, true), "a REF nunca nasce no fluxo do comprado: fora").toEqual({ [NCM]: "desenho_tecnico" });
      await prepararLoja(c, { permitidos: [NCM], colunas: { [REF]: FLUXO[0], [NCM]: FLUXO[0] } });
      expect(await efetivas(c), "chave que a loja não liberou não é exigida").toEqual({ [NCM]: "desenho_tecnico" });
    });
  });

  it("avaliador: as 4 chaves só aparecem no mapa do card quando a loja as liberou (cada uma custa uma leitura por card); o valor das liberadas vem das funções novas", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [NCM], colunas: {} });
      const card = await criarCard(c, { origem: "interno" });
      await entraComo(c, null);
      const mapa = async (): Promise<string[]> => Object.keys((await um<{ j: Record<string, Record<string, unknown>> }>(c, "SELECT public._avaliar_condicoes_kanban_core($1, ARRAY[$2::uuid]) AS j", [T, card])).j[card] ?? {});
      const sem = await mapa();
      for (const k of QUATRO) expect(sem, `${k} fora do mapa quando não liberada`).not.toContain(k);
      expect(sem).toContain(NCM);
      await prepararLoja(c, { permitidos: [NCM, "cor_base_definida", "preco_custo_calculado"], colunas: {} });
      const com = await mapa();
      expect(com).toContain("cor_base_definida");
      expect(com).toContain("preco_custo_calculado");
      expect(com).not.toContain("cor_apelido_definida");
      expect(com).not.toContain("ref_sku_definidos");
    });
  });
});

const efetivas = async (c: Client, comprado = false): Promise<Record<string, string>> => (await um<{ j: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1, $2, NULL) AS j", [T, comprado])).j;

describe.skipIf(!RODA)("obrig-campos-integracao — D8, ACL, `_down` → ida e a guarda da 994000", () => {
  it("unidades (D8): cada uma das 4 é servida por ao menos uma unidade; uma unidade pode servir a várias condições (tab:modelo_grades serve 5)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const u = (await um<{ u: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS u")).u;
      const servidas = new Set(Object.values(u).flat());
      for (const k of QUATRO) expect(servidas.has(k), k).toBe(true);
      expect(u["tab:modelo_grades"]).toEqual(["grade_preenchida", "grade_todas_variantes", "ref_sku_definidos", "cor_base_definida", "cor_apelido_definida"]);
      expect(u["col:tamanho_tipo"]).toEqual(["ref_sku_definidos"]);
      expect(u["pa:valor_unitario"]).toEqual(["preco_custo_calculado"]);
      expect(u["pi:valor_unitario_m1"]).toEqual(["preco_custo_calculado"]);
    });
  });

  it("acl: as 3 funções novas não têm EXECUTE para o navegador (authenticated, anon, PUBLIC)", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const s of NOVAS) {
        const r = await um<{ a: boolean; n: boolean; p: boolean }>(
          c,
          `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS a, has_function_privilege('anon', $1, 'EXECUTE') AS n,
                  EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.grantee = 0 AND x.privilege_type = 'EXECUTE') AS p`,
          [s],
        );
        expect(r, s).toEqual({ a: false, n: false, p: false });
      }
    });
  });

  it("down_e_ida: o `_down` devolve as 7 ao texto de ANTES (md5, o veredito D8, a máscara da Auditoria e o mapa do corvo incluídos) e APAGA as 3 novas; a ida volta ao DEPOIS; reaplicar (ida e down) é idempotente", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem999600(c);
      expect(await md5s(c)).toEqual(ANTES);
      for (const s of NOVAS) expect(await md5(c, s), `${s} apagada`).toBeNull();
      await aplicarArquivo(c, DOWN); // 2ª vez: no-op
      expect(await md5s(c)).toEqual(ANTES);
      await aplicarArquivo(c, MIG);
      expect(await md5s(c), "a `sem999600` tirou a 999940 antes (LIFO); a ida da 999600 refaz so o texto dela").toEqual(await depoisVivo(c));
      await aplicarArquivo(c, MIG); // idempotente
      expect(await md5s(c)).toEqual(await depoisVivo(c));
      for (const s of NOVAS) expect(await md5(c, s), s).toBe(NOVAS_MD5[s]);
    });
  });

  it("estado_misto_e_guarda_dos_7: a ida aceita, POR FUNCAO, o texto de ANTES ou o DEPOIS (a mascara e o mapa do corvo incluidos): so a mascara e o mapa no DEPOIS e o resto no ANTES completa ate o DEPOIS; texto estranho no mapa recusa a ida e o `_down` (P0001 obrig9996_*) sem mudar nada", async () => {
    await withTx(async (c) => {
      await garante(c);
      await voltaPosfSePreciso(c); // o `defMapa` capturado abaixo tem de ser o da 999600 (a ida dela so aceita ANTES ou o texto dela; a 999940 fica por cima)
      const defDe = async (sig: string): Promise<string> => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      const defMas = await defDe(SIGS.mas);
      const defMapa = await defDe(SIGS.mapa);
      const tentaArq = async (arq: string): Promise<string | null> => {
        try {
          await aplicarArquivo(c, arq);
          return null;
        } catch (e: any) {
          return String(e.message);
        }
      };
      // (a) estado misto: so a mascara e o mapa no DEPOIS (o resto no ANTES) -> a ida completa
      await sem999600(c);
      expect(await md5s(c)).toEqual(ANTES);
      await c.query(defMas);
      await c.query(defMapa);
      expect(await md5(c, SIGS.mas)).toBe(DEPOIS.mas);
      expect(await md5(c, SIGS.mapa)).toBe(DEPOIS.mapa);
      expect(await md5(c, SIGS.cat)).toBe(ANTES.cat);
      expect(await tentaArq(MIG)).toBeNull();
      expect(await md5s(c)).toEqual(await depoisVivo(c));
      // (b) texto estranho no mapa, com a 999600 viva: o `_down` recusa e nada muda
      await c.query(`CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao() RETURNS TABLE(condicao text, variante text, perna text, pagina text) LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT 'x'::text, ''::text, 'qualquer'::text, 'y'::text $$`);
      const estranho = await md5(c, SIGS.mapa);
      expect(await tentaArq(DOWN)).toContain("obrig9996_down");
      expect(await md5(c, SIGS.mapa)).toBe(estranho);
      expect(await md5(c, SIGS.cat), "o catalogo nao foi tocado pelo _down recusado").toBe(DEPOIS.cat);
      // (c) o mesmo texto estranho com a 999600 desfeita (as demais no ANTES): a ida recusa e nada muda
      await c.query(defMapa); // volta o mapa ao DEPOIS para o _down passar
      await sem999600(c);
      await c.query(`CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao() RETURNS TABLE(condicao text, variante text, perna text, pagina text) LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT 'x'::text, ''::text, 'qualquer'::text, 'y'::text $$`);
      expect(await tentaArq(MIG)).toContain("obrig9996_fn");
      expect(await md5(c, SIGS.cat), "a ida recusada nao tocou em nada").toBe(ANTES.cat);
    });
  });

  it("freio: a ida da 994000 aceita o `_obrig_unidades` da 999600 como 2º texto conhecido (soltar o degrau = 994000 → 998600 → 999500 → 999600); o `_down` da 994000 aceita o `_obrig_colunas_efetivas` da 999600", async () => {
    await withTx(async (c) => {
      await garante(c);
      const defUni = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIGS.uni])).d;
      await sem999500(c); // desfaz a 999600 e a 999500: as funções voltam ao texto de antes
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "998600")); // e a 998600 (MATERIALIZED): a ida da 994000 só roda sobre o texto original
      expect(await md5(c, SIGS.uni)).toBe(ANTES.uni);
      await c.query(defUni); // põe o `_obrig_unidades` da 999600 sobre o resto no texto de antes (o estado de quem soltou o freio pela metade)
      expect(await md5(c, SIGS.uni)).toBe(DEPOIS.uni);
      await aplicarArquivo(c, MIG994); // a guarda de entrada da 994000 aceita esse 2º texto (sem isso: obrig994_fn ... texto inesperado) e o refaz
      expect(await md5(c, SIGS.uni)).toBe(ANTES.uni);
    });
    await withTx(async (c) => {
      await garante(c);
      expect(await md5(c, SIGS.ce)).toBe(DEPOIS.ce);
      await aplicarArquivo(c, DOWN994); // o freio geral com a 999500 e a 999600 vivas: a guarda do `_down` aceita os dois textos da `_obrig_colunas_efetivas`
      expect(await md5(c, SIGS.ce)).not.toBe(DEPOIS.ce);
    });
  });

  it("freio_sequencia_real: da fila VIVA (com a 999600 e com a 999700 da parte c), o freio geral (994000_down) e a religada 994000 → 998600 → 999500 → 999600, SEM desfazer nada antes, voltam tudo ao md5 DEPOIS (salvar_config_loja segue no texto da 999700, com as chaves nasce_dev_*) e a trava funciona", async () => {
    await withTx(async (c) => {
      await garante(c);
      // Pos-F: com a 999940 viva a ida da 999600 RECUSA (o avaliador e o mapa estao no texto dela): soltar e religar o freio inteiro exige a `_down` da 999940 antes (LIFO).
      await voltaPosfSePreciso(c);
      const sigs = [SIGS.cat, SIGS.uni, SIGS.ce, SIGS.av, "public._obrig_ativo(uuid)", "public._obrig_cfg(uuid)", "public._obrig_exigidos(uuid,boolean,text)", "public._obrig_veredito(text[],jsonb,text[],boolean)", "public._obrig_limite_puro(text[],jsonb,jsonb,text)", SCL, ...NOVAS];
      const viva = Object.fromEntries(await Promise.all(sigs.map(async (s) => [s, await md5(c, s)])));
      const sclVivo = await sclVivoEsperado(c);
      expect(viva[SCL], "a cópia local tem o Deploy E inteiro: a 999700 (parte c) está no ar e deixou este texto em salvar_config_loja (ou o da 999900, do CQ do PCP, por cima dele)").toBe(sclVivo);
      await aplicarArquivo(c, DOWN994); // o freio geral: a régua fica neutra para TODAS as lojas (a 999600 segue viva)
      expect(await md5(c, SIGS.ce), "o freio neutralizou a régua").toBe(NEUTRO_CE);
      expect(await md5(c, SIGS.ver), "e o veredito (a 999600 o refez: a guarda do `_down` da 994000 aceita o texto dela)").toBe(NEUTRO_VER);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: FLUXO[0] } });
      expect(await efetivas(c), "com o freio ligado nada é exigido").toEqual({});
      for (const arq of [MIG994, MIG998600, MIG999500, MIG]) await aplicarArquivo(c, arq); // religar, na ordem, sem desfazer a 999600 nem a 999700 (a 999500 aceita o texto da 999700 e NÃO redefine salvar_config_loja)
      for (const s of sigs) expect(await md5(c, s), `${s} voltou ao md5 de antes do freio`).toBe(viva[s]);
      expect(await md5(c, SCL), "a religada não devolveu salvar_config_loja ao texto da 999500 (as chaves nasce_dev_* e, se viva, as cq_pcp_* seguem)").toBe(sclVivo);
      expect((await um<{ n: boolean }>(c, "SELECT position('nasce_dev_pp' in pg_get_functiondef(to_regprocedure($1))) > 0 AS n", [SCL])).n, "e a função ainda grava as chaves da parte c").toBe(true);
      if (sclVivo === SCL_999900) expect((await um<{ n: boolean }>(c, "SELECT position('cq_pcp_pp' in pg_get_functiondef(to_regprocedure($1))) > 0 AS n", [SCL])).n, "e as do CQ do PCP (999900)").toBe(true);
      await prepararLoja(c, { permitidos: ["ncm_preenchido", "cor_base_definida"], colunas: { ncm_preenchido: FLUXO[0], cor_base_definida: FLUXO[0] } });
      expect(await efetivas(c), "a trava voltou a exigir (as 4 da Integração incluídas)").toEqual({ ncm_preenchido: "desenho_tecnico", cor_base_definida: "desenho_tecnico" });
      expect((await um<{ a: boolean }>(c, "SELECT public._obrig_ativo($1) AS a", [T])).a, "régua ativa").toBe(true);
    });
  });

  it("freio_com_999600_viva_volta: com o freio ligado (ce neutra), o `_down` da 999600 passa SEM desligar o freio (ce segue neutra), apaga as 3 novas e devolve as outras ao ANTES; o `_down` da 999500 RECUSA com a 999700 viva (LIFO) e, desfeita a 999700, a religada segue", async () => {
    await withTx(async (c) => {
      await garante(c);
      await voltaPosfSePreciso(c); // pos-F: o `_down` da 999600 recusa com a 999940 viva (LIFO)
      await aplicarArquivo(c, DOWN994);
      await aplicarArquivo(c, DOWN); // a guarda aceita o NEUTRO e a restauração não o desliga
      expect(await md5(c, SIGS.ce), "o freio continua ligado").toBe(NEUTRO_CE);
      expect(await md5(c, SIGS.ver), "o veredito segue neutro (a volta da 999600 não solta o freio)").toBe(NEUTRO_VER);
      expect(await md5(c, SIGS.cat)).toBe(ANTES.cat);
      expect(await md5(c, SIGS.uni)).toBe(ANTES.uni);
      expect(await md5(c, SIGS.av)).toBe(ANTES.av);
      for (const s of NOVAS) expect(await md5(c, s), `${s} apagada`).toBeNull();
      await aplicarArquivo(c, DOWN); // idempotente com o freio ligado
      expect(await md5(c, SIGS.ver)).toBe(NEUTRO_VER);
      // LIFO: com a 999700 (parte c) viva o `_down` da 999500 RECUSA o texto dela em salvar_config_loja e nada muda; a 999700 sai antes
      const antesRecusa = { ...(await md5s(c)), scl: await md5(c, SCL) };
      expect(antesRecusa.scl, "a 999700 está viva (ou a 999900 por cima dela)").toBe(await sclVivoEsperado(c));
      let recusa: string | null = null;
      try {
        await aplicarArquivo(c, DOWN999500);
      } catch (e: any) {
        recusa = String(e.message);
      }
      expect(recusa, "o `_down` da 999500 recusa com a 999700 viva (ordem LIFO certa)").toContain("obrig9995_down");
      expect({ ...(await md5s(c)), scl: await md5(c, SCL) }, "a recusa não mudou nada").toEqual(antesRecusa);
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "999500")); // desfaz a 999700 (e o que vem depois dela) e então a 999500, em LIFO; o degrau de baixo também aceita a régua neutra
      expect(await md5(c, SCL), "salvar_config_loja voltou ao texto de antes da 999500").not.toBe(SCL_999700);
      expect(await md5(c, SCL), "e a 999900, se estava viva, saiu junto (LIFO)").not.toBe(SCL_999900);
      expect(await md5(c, SIGS.ce), "o freio segue ligado").toBe(NEUTRO_CE);
      await aplicarArquivo(c, MIG994);
      await aplicarArquivo(c, MIG998600);
      await aplicarArquivo(c, MIG999500);
      await aplicarArquivo(c, MIG);
      expect(await md5s(c)).toEqual(await depoisVivo(c));
    });
  });
});


describe.skipIf(!RODA)("obrig-campos-integracao — REF / SKU e Preço de custo são DERIVADAS: não impedem o SALVAR; impedem sair da coluna e os envios (correção da revisão da Task 14b)", () => {
  const PRECO = "preco_custo_calculado";
  const REFSKU = "ref_sku_definidos";
  const ver = async (c: Client, ex: string[], dep: Record<string, boolean>, un: string[], regra3: boolean): Promise<string[]> =>
    (await um<{ v: string[] }>(c, "SELECT public._obrig_veredito($1::text[], $2::jsonb, $3::text[], $4::boolean) AS v", [ex, JSON.stringify(dep), un, regra3])).v;
  /** Grava direto (PostgREST: `authenticated`, num savepoint). Devolve o erro ou null. */
  async function gravaDireto(c: Client, sql: string, p: unknown[]): Promise<string | null> {
    await entraComo(c, U_COMUM);
    await c.query("SAVEPOINT direto_fix");
    try {
      await c.query("SET LOCAL ROLE authenticated");
      await c.query(sql, p);
      await c.query("RESET ROLE");
      await c.query("RELEASE SAVEPOINT direto_fix");
      return null;
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT direto_fix");
      await c.query("RELEASE SAVEPOINT direto_fix");
      return String(e.message);
    }
  }
  const faltasEnvio = async (c: Client, id: string): Promise<string[]> => (await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1, $2) AS f", [T, id])).f;

  it("veredito_derivadas: as 2 saem dos exigidos em toda regra (1, 3 e a lista devolvida); as outras 41 seguem iguais; o texto só difere do de antes por isso", async () => {
    await withTx(async (c) => {
      await garante(c);
      expect(await ver(c, [REFSKU, PRECO], {}, ["col:tamanho_tipo"], true), "só derivadas exigidas e vazias: passa (regra 1)").toEqual([]);
      expect(await ver(c, [REFSKU, PRECO], {}, ["col:tamanho_tipo"], false), "idem sem a regra 3 (Lista tipo Excel)").toEqual([]);
      expect(await ver(c, ["ncm_preenchido", REFSKU, PRECO], {}, ["col:keywords"], false), "a lista devolvida não traz as derivadas").toEqual(["ncm_preenchido"]);
      expect(await ver(c, ["ncm_preenchido", REFSKU], {}, ["col:tamanho_tipo"], true), "unidade só das derivadas = outra mudança para a regra 3: recusa só pelo outro campo").toEqual(["ncm_preenchido"]);
      expect(await ver(c, ["ncm_preenchido", REFSKU], { ncm_preenchido: true }, ["col:tamanho_tipo"], true), "o outro campo cumprido: passa").toEqual([]);
      expect(await ver(c, ["cor_base_definida", "cor_apelido_definida"], {}, ["col:tamanho_tipo"], true), "Cor base e Cor apelido NÃO mudam (seguem contando)").toEqual(["cor_base_definida", "cor_apelido_definida"]);
      expect(await ver(c, [REFSKU, PRECO], {}, ["col:tamanho_tipo"], true).then((x) => x.length), "NULL/lixo no exigido não quebra").toBe(0);
      expect((await um<{ v: string[] }>(c, "SELECT public._obrig_veredito(NULL, '{}'::jsonb, ARRAY['col:keywords'], true) AS v")).v).toEqual([]);
    });
  });

  it("preco_custo_interno: com só Preço de custo marcado e o custo 0, o SALVAR passa (RPC do card e gravação direta); mover, arrastar e o envio recusam dizendo o que falta; com custo > 0 tudo sai", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [PRECO], colunas: { [PRECO]: "em_modelagem" } });
      const id = await criarCard(c, { status: "em_modelagem" });
      await vencerMarcador(c, id);
      await entraComo(c, null);
      expect((await um<{ e: string[] }>(c, "SELECT public._obrig_exigidos($1, false, 'em_modelagem') AS e", [T])).e, "exigido na coluna do card").toEqual([PRECO]);
      expect((await um<{ v: boolean }>(c, "SELECT public._obrig_cond_preco_custo($1) AS v", [id])).v, "custo previsto 0 = falta").toBe(false);
      // SALVAR (porta 1: RPC do card; a mudança é de um campo que não é de nenhuma condição exigida) e (porta 2: gravação direta, trava dura sem a regra 3)
      await expect(salvarNucleo(c, id, { header: { observacoes_gerais: "texto novo" } }), "o Salvar do card NÃO trava pelo Preço de custo").resolves.toBeDefined();
      expect(await gravaDireto(c, "UPDATE public.modelos SET observacoes_gerais = $2 WHERE id = $1", [id, "Lista tipo Excel"]), "a Lista tipo Excel salva").toBeNull();
      // SAIR da coluna: o arrastar (gravação direta da coluna) recusa e diz o que falta; o envio idem
      expect(await gravaDireto(c, "UPDATE public.modelos SET status_desenvolvimento = 'em_pilotagem' WHERE id = $1", [id]), "arrastar com o custo faltando").toMatch(/obrigatorios_faltando_mover.*preco_custo_calculado/);
      await entraComo(c, null);
      expect(await faltasEnvio(c, id), "o envio vê a falta").toEqual([PRECO]);
      expect(await erro(c, "SELECT public._obrig_exigir_envio($1, $2)", [T, id]), "Enviar à Explosão / ao PCP recusa").toMatch(/obrigatorios_faltando_envio.*preco_custo_calculado/);
      // custo previsto > 0: sai
      // o custo previsto do interno é do servidor (o gatilho devolve o valor antigo): na cópia local, grava-se com os gatilhos da sessão desligados (como `vencerMarcador`), dentro da txn do teste
      await semJwt(c, async () => {
        await c.query("SET LOCAL session_replication_role = 'replica'");
        try {
          await c.query("UPDATE public.modelos SET custo_peca_previsto = 10 WHERE id = $1", [id]);
        } finally {
          await c.query("SET LOCAL session_replication_role = 'origin'");
        }
      });
      expect(await faltasEnvio(c, id), "com custo > 0 o envio não vê falta").toEqual([]);
      expect(await gravaDireto(c, "UPDATE public.modelos SET status_desenvolvimento = 'em_pilotagem' WHERE id = $1", [id]), "com custo > 0 o card sai da coluna").toBeNull();
    });
  });

  it("ref_sku_interno: com só REF / SKU marcada e o SKU faltando, trocar o Tamanho em SALVA; o envio recusa dizendo o que falta; a coluna efetiva segue sendo a da REF (Aprovado)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [REFSKU], colunas: { [REFSKU]: "aprovado" } });
      const id = await criarCard(c, { status: "aprovado" });
      await vencerMarcador(c, id);
      await entraComo(c, null);
      expect((await um<{ e: string[] }>(c, "SELECT public._obrig_exigidos($1, false, 'aprovado') AS e", [T])).e).toEqual([REFSKU]);
      expect((await um<{ v: boolean }>(c, "SELECT public._obrig_cond_ref_sku($1) AS v", [id])).v, "sem REF nem SKU = falta").toBe(false);
      await expect(salvarNucleo(c, id, { header: { tamanho_tipo: "numero" } }), "trocar o Tamanho em salva (a unidade é só da REF / SKU, derivada)").resolves.toBeDefined();
      await entraComo(c, null);
      expect((await um<{ t: string }>(c, "SELECT tamanho_tipo AS t FROM public.modelos WHERE id = $1", [id])).t).toBe("numero");
      expect(await faltasEnvio(c, id), "o envio vê a falta").toEqual([REFSKU]);
      expect(await erro(c, "SELECT public._obrig_exigir_envio($1, $2)", [T, id]), "Enviar à Explosão / ao PCP recusa").toMatch(/obrigatorios_faltando_envio.*ref_sku_definidos/);
    });
  });
});
