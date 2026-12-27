/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 6, passo 1: ANTI-DRIFT DOS ESCRITORES DA GRADE.
 * Quem grava a grade (`modelo_grades`, as variantes do produto, os itens da OC) e quem chama `_e1_grade_gravar` e lido do TEXTO VIVO das funcoes (`pg_proc.prosrc`) e comparado com listas FIXAS,
 * uma por alvo, cada nome com a sua CLASSE da Sondagem do plano. Funcao nova fora da lista = o teste falha ("escritor novo: classifique e chame o espelho"); funcao `espelha` cujo texto nao cita
 * a funcao de espelho da classe = falha. Tambem fixa: os escritores de `modelos.origem` e o gatilho `trg_aac_e2_origem_oc` que os cobre; as funcoes aposentadas/de sistema; o dado do Plan. Tecido
 * (0 vagas ligadas a card comprado); o privilegio de escrita direta; e o desvio "desligar o produto do card, trocar a origem, religar" feito como `authenticated`, que a 999755
 * (gatilho `trg_aac_e2_vinculo_oc`, correcao F1) RECUSA (`vinculo_com_oc`): recusas, passes (nulo -> card, desligar sem OC, excluir o card), estado real sem OC, Lacrado, controle negativo e ciclo.
 * Correcao F1c (mesma 999755): `trg_aac_e2_card_um_produto` recusa `card_ja_tem_produto` (um card tem no maximo UM produto, PA ou PI), com a variante I-1 da revisao, INSERT, passes, corrida PA x PI (2 conexoes, COMMIT real) e controle negativo.
 * So leitura no catalogo + transacoes revertidas (BEGIN...ROLLBACK), copia local; unica excecao: a corrida da F1c (describe proprio) grava uma semente COMMITADA e a apaga no fim (com contagem de sobra). O teste NUNCA aplica migration NOVA; unica excecao (correcao F1/F1c): o controle negativo e o ciclo da 999755 aplicam, DENTRO da transacao revertida, o `_down`, o `_down_drop` e a ida dela (a copia nao muda).
 *
 * Classes (as 6 do plano mais as que a Sondagem descreve em prosa):
 *   espelha      grava a grade E chama a funcao de espelho da direcao dela (o texto tem de cita-la)        | espelho   as proprias funcoes de espelho (`_grade_comprado_*_para_*`)
 *   motor        `_e1_grade_gravar`: a gravacao unica; quem chama e que espelha                              | delega    nao espelha sozinha: chama quem espelha (ou so e chamada por quem espelha)
 *   recusa       nao grava em card comprado (recusa no texto)                                                | nasce_igual  cria card/produto/item ja igual ao outro lado; nao muda depois
 *   so_interno   so card interno (o texto tem a guarda de origem; ou o dado prova)                           | so_programada  so a grade Programada (fora de escopo da E2)
 *   so_valor     so valores do item da OC, nunca a grade                                                     | so_sem_card   so produto sem card e sem OC
 *   sistema      manutencao/correcao/limpeza de loja                                                         | aposentado    nao grava mais (so um RAISE)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, withTx, um, ehBancoLocal, comoUsuario, dbUrl, USER_TESTE } from "./db";
import { comVinculoDireto, segbChaveViva } from "./seg-b-helpers";
import { T, aplicaE2, criaCq, criaGrupo, criaOc, criaProduto, desfazE2_755SePreciso, idaVoltaE2, jwt, marcaCard, MD5_755, MD5_755_UM, SIG_755, SIG_755_UM, vinculoOcNoAr, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;

type Classe = "espelha" | "espelho" | "motor" | "delega" | "recusa" | "nasce_igual" | "so_interno" | "so_programada" | "so_valor" | "so_sem_card" | "sistema" | "aposentado";
interface Item {
  classe: Classe;
  /** `espelha`: o texto TEM de citar esta funcao de espelho */
  espelho?: string;
  /** `delega`: o texto desta funcao cita `chama` (ela chama quem espelha) e/ou so quem esta em `chamadaPor` a chama */
  chama?: string;
  chamadaPor?: string[];
  /** `so_interno`/`recusa`: pedaco do texto que e a guarda de origem */
  guarda?: RegExp;
}
type Lista = Record<string, Item>;

const CARD_PARA_PRODUTO = "_grade_comprado_card_para_produto";
const PRODUTO_PARA_CARD = "_grade_comprado_produto_para_card";
const OC_PARA_PRODUTO = "_grade_comprado_oc_para_produto";

// ───────────────────────────────────────────── as 4 listas fixas (texto vivo de 26/dez, depois da 999750) ─────────────────────────────────────────────
/** Quem grava `modelo_grades` (INSERT/UPDATE/DELETE direto no texto). */
const GRAVA_MODELO_GRADES: Lista = {
  "_e1_grade_gravar(uuid,jsonb,jsonb,text)": { classe: "motor" },
  // card -> produto (T3): os 3 nucleos do Salvar do card (`_salvar_grade_revenda_core`, `_salvar_modelo_bom_core`, `_salvar_cad_completo_core`) gravam por `_e1_grade_gravar` e entram na lista dos CHAMADORES, abaixo
  "_poda_variantes_cad(uuid,uuid)": { classe: "delega", chamadaPor: ["_e1_correcao_card", "_salvar_cad_completo_core"] },
  "_aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)": { classe: "recusa", guarda: /m\.origem\s+IN\s*\('revenda',\s*'importado'\)/i },
  // produto -> card (T2)
  "_salvar_produto_acabado_core(uuid,jsonb,jsonb)": { classe: "espelha", espelho: PRODUTO_PARA_CARD },
  "_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)": { classe: "espelha", espelho: PRODUTO_PARA_CARD },
  // o card nasce igual ao produto e nao muda
  "_criar_card_produto_acabado_core(uuid)": { classe: "nasce_igual" },
  "_criar_card_produto_importado_core(uuid)": { classe: "nasce_igual" },
  "_replicar_produtos_acabados_core(uuid,uuid,uuid,uuid[])": { classe: "nasce_igual" },
  "_replicar_produtos_importados_core(uuid,uuid,uuid,uuid[])": { classe: "nasce_igual" },
  // so card interno (o texto tem a guarda) / Programada / sistema
  "_grade_programada_backfill_rodar()": { classe: "so_programada" },
  "_salvar_grade_programada_core(uuid,jsonb)": { classe: "so_programada" },
  "fn_grade_programada_nasce_dev()": { classe: "so_programada" },
  "fn_modelo_grade_programada()": { classe: "so_programada" },
  "_e1_autor_preencher_rodar()": { classe: "sistema" },
  "_e1_correcao_card(uuid)": { classe: "sistema" },
  "_e1_correcao_desfazer(uuid[])": { classe: "sistema" },
  // T7: o acerto unico da ida (999760): o desfazer devolve o retrato de antes direto nas tabelas (so por ordem do dono); o rodar so chama os espelhos
  "_e2_grade_acerto_desfazer()": { classe: "sistema" },
  "_e1_t1_compactar(uuid)": { classe: "sistema" },
  "_wipe_tenant_core(uuid,boolean)": { classe: "sistema" },
};

/** Quem grava `produto_acabado_variantes` / `produto_importado_variantes`. */
const GRAVA_VARIANTES: Lista = {
  // T7: o desfazer do acerto da ida devolve as variantes do retrato de antes (so por ordem do dono)
  "_e2_grade_acerto_desfazer()": { classe: "sistema" },
  // os 2 espelhos gravam as variantes do produto (card/OC -> produto)
  "_grade_comprado_card_para_produto(uuid,jsonb,text,boolean)": { classe: "espelho" },
  "_grade_comprado_oc_para_produto(text,uuid,text,boolean)": { classe: "espelho" },
  "_salvar_produto_acabado_core(uuid,jsonb,jsonb)": { classe: "espelha", espelho: PRODUTO_PARA_CARD },
  "_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)": { classe: "espelha", espelho: PRODUTO_PARA_CARD },
  // o Importar mexe nas cores e no total do produto sem passar pelo nucleo: cita o espelho (T2)
  "importar_produto_linha(jsonb,jsonb,text,uuid,boolean)": { classe: "espelha", espelho: PRODUTO_PARA_CARD },
  "_replicar_produtos_acabados_core(uuid,uuid,uuid,uuid[])": { classe: "nasce_igual" },
  "_replicar_produtos_importados_core(uuid,uuid,uuid,uuid[])": { classe: "nasce_igual" },
  "_limpar_produto_acabado_core(uuid)": { classe: "so_sem_card" },
  "_limpar_produto_importado_core(uuid)": { classe: "so_sem_card" },
};

/** Quem grava `ocs_p_acabado_itens` / `ocs_importado_itens`. */
const GRAVA_ITENS_OC: Lista = {
  "_salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)": { classe: "espelha", espelho: OC_PARA_PRODUTO },
  "_salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)": { classe: "espelha", espelho: OC_PARA_PRODUTO },
  "_vincular_oc_p_acabado_core(uuid,uuid)": { classe: "espelha", espelho: OC_PARA_PRODUTO },
  "_vincular_oc_importado_core(uuid,uuid)": { classe: "espelha", espelho: OC_PARA_PRODUTO },
  // chama o Salvar da OC antes de receber (a pedida passa pelo espelho; o recebido nao muda a pedida)
  "_receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)": { classe: "delega", chama: "_salvar_oc_p_acabado_itens_core" },
  "_receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)": { classe: "delega", chama: "_salvar_oc_importado_itens_core" },
  // o item nasce igual ao produto
  "_fazer_pedido_p_acabado_core(jsonb)": { classe: "nasce_igual" },
  "_fazer_pedido_importado_core(jsonb)": { classe: "nasce_igual" },
  "_imp_recalcular_landed_real_oc(uuid)": { classe: "so_valor" },
};

/** Quem CHAMA `_e1_grade_gravar` (a gravacao unica do card). */
const CHAMA_E1_GRADE_GRAVAR: Lista = {
  "_salvar_grade_revenda_core(uuid,jsonb,integer)": { classe: "espelha", espelho: CARD_PARA_PRODUTO },
  "_salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": { classe: "espelha", espelho: CARD_PARA_PRODUTO },
  "_salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { classe: "espelha", espelho: CARD_PARA_PRODUTO },
  // o espelho do produto -> card chama a gravacao unica
  "_grade_comprado_produto_para_card(text,uuid,text)": { classe: "espelho" },
  // so card interno: a guarda esta no texto (o Plan. Tecido, o Importar de modelos, a Replicacao) ou no dado (`_aplicar_plan_tecido_grade_core`, teste proprio abaixo)
  "_e1_plano_derivar(uuid)": { classe: "so_interno", guarda: /coalesce\(v_origem,\s*'interno'\)\s*<>\s*'interno'/i },
  "_e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)": { classe: "so_interno", guarda: /coalesce\(v_origem,\s*'interno'\)\s*=\s*'interno'/i },
  "_aplicar_plan_tecido_grade_core(uuid,jsonb)": { classe: "so_interno" },
  "_replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)": { classe: "so_interno", guarda: /origem\s*=\s*'revenda'/i },
  "importar_modelo_linha(jsonb,jsonb,uuid,boolean)": { classe: "so_interno", guarda: /origem\s*=\s*'interno'/i },
  "fn_modelo_grade_fecha()": { classe: "so_interno", guarda: /coalesce\(v_origem,\s*'interno'\)\s*=\s*'interno'/i },
  "_e1_correcao_card(uuid)": { classe: "sistema" },
};

// ───────────────────────────────────────────── consultas ao texto vivo ─────────────────────────────────────────────
const ESCRITA = (tabelas: string): string => `(insert\\s+into|update|delete\\s+from|truncate(\\s+table)?|merge\\s+into)\\s+(only\\s+)?(public\\.)?(${tabelas})\\M`;
const RX_MODELO_GRADES = ESCRITA("modelo_grades");
const RX_VARIANTES = ESCRITA("produto_(acabado|importado)_variantes");
const RX_ITENS_OC = ESCRITA("ocs_(p_acabado|importado)_itens");
const RX_E1 = "\\m_e1_grade_gravar\\M";

/** Funcoes de `public` (nao agregadas) cujo texto casa `rx` (sem comentario de linha nao ha como separar: o texto e o do `prosrc`). Nome = `nome(tipos)`. */
async function funcoesQueCasam(c: Client, rx: string, menosEla?: string): Promise<string[]> {
  const r = await c.query(
    `SELECT p.proname || '(' || replace(oidvectortypes(p.proargtypes), ', ', ',') || ')' AS nome
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prokind IN ('f','p') AND p.prosrc ~* $1 AND ($2::text IS NULL OR p.proname <> $2)
      ORDER BY 1`,
    [rx, menosEla ?? null],
  );
  return r.rows.map((x) => x.nome as string);
}
const textoDe = async (c: Client, nome: string): Promise<string> => (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [`public.${nome}`])).s;
const sem = (nome: string) => nome.slice(0, nome.indexOf("("));
const cita = (texto: string, fn: string): boolean => new RegExp(`\\b${fn}\\b`).test(texto);

/** A classe de cada funcao pelo nome (sem os tipos), juntando as 4 listas: uma funcao tem a mesma classe em todas. */
const CLASSE_POR_NOME: Record<string, Classe> = {};
for (const l of [GRAVA_MODELO_GRADES, GRAVA_VARIANTES, GRAVA_ITENS_OC, CHAMA_E1_GRADE_GRAVAR]) for (const [k, v] of Object.entries(l)) CLASSE_POR_NOME[sem(k)] = v.classe;

/** Confere uma lista fixa contra o texto vivo: nenhuma funcao fora da lista, nenhuma da lista sumida, e as regras de cada classe. */
async function confere(c: Client, alvo: string, lista: Lista, vivas: string[]): Promise<void> {
  const fixas = Object.keys(lista).sort();
  const novas = vivas.filter((n) => !(n in lista));
  const sumidas = fixas.filter((n) => !vivas.includes(n));
  expect(novas, `escritor novo em ${alvo}: classifique e chame o espelho (inclua na lista fixa deste teste, com a classe da Sondagem)`).toEqual([]);
  expect(sumidas, `${alvo}: funcao da lista fixa que nao grava mais (aposentou, virou gatilho ou mudou de assinatura): atualize a lista e a classe`).toEqual([]);
  for (const [nome, it] of Object.entries(lista)) {
    const texto = await textoDe(c, nome);
    if (it.classe === "espelha") {
      expect(cita(texto, it.espelho!), `${alvo}: ${nome} e 'espelha' mas o texto nao cita ${it.espelho} (grava a grade sem espelhar o outro lado)`).toBe(true);
    }
    if (it.classe === "delega") {
      if (it.chama) expect(cita(texto, it.chama), `${alvo}: ${nome} e 'delega' e o texto nao cita ${it.chama}`).toBe(true);
      if (it.chamadaPor) {
        // so quem esta em `chamadaPor` a chama (qualquer outro chamador novo precisa ser classificado)
        const chamadores = (await funcoesQueCasam(c, `\\m${sem(nome)}\\M`, sem(nome))).map(sem);
        expect(chamadores.sort(), `${alvo}: ${nome} so pode ser chamada por ${it.chamadaPor.join(", ")}`).toEqual([...it.chamadaPor].sort());
        for (const quem of it.chamadaPor) {
          expect(["espelha", "sistema"], `${alvo}: quem chama ${nome} (${quem}) tem de ser 'espelha' ou 'sistema' (correcao)`).toContain(CLASSE_POR_NOME[quem] ?? null);
        }
      }
    }
    if ((it.classe === "so_interno" || it.classe === "recusa") && it.guarda) {
      expect(it.guarda.test(texto), `${alvo}: ${nome} e '${it.classe}' e o texto nao tem mais a guarda de origem ${it.guarda}`).toBe(true);
    }
  }
}

describe.skipIf(!RODA)("E2 Tarefa 6 (passo 1): anti-drift dos escritores da grade (texto vivo x listas fixas com a classe da Sondagem)", () => {
  it("modelo_grades: quem grava e exatamente a lista fixa; as funcoes 'espelha' citam `_grade_comprado_card_para_produto` / `_grade_comprado_produto_para_card`", async () => {
    await withTx(async (c) => {
      await confere(c, "modelo_grades", GRAVA_MODELO_GRADES, await funcoesQueCasam(c, RX_MODELO_GRADES));
    });
  });

  it("produto_acabado_variantes / produto_importado_variantes: quem grava e exatamente a lista fixa; as 'espelha' citam `_grade_comprado_produto_para_card`", async () => {
    await withTx(async (c) => {
      await confere(c, "variantes do produto", GRAVA_VARIANTES, await funcoesQueCasam(c, RX_VARIANTES));
    });
  });

  it("ocs_p_acabado_itens / ocs_importado_itens: quem grava e exatamente a lista fixa; as 'espelha' citam `_grade_comprado_oc_para_produto` e o Receber chama o Salvar da OC", async () => {
    await withTx(async (c) => {
      await confere(c, "itens da OC", GRAVA_ITENS_OC, await funcoesQueCasam(c, RX_ITENS_OC));
    });
  });

  it("`_e1_grade_gravar`: quem a chama e exatamente a lista fixa (so os 3 nucleos do card espelham; os de card interno tem a guarda de origem no texto)", async () => {
    await withTx(async (c) => {
      await confere(c, "chamadores de _e1_grade_gravar", CHAMA_E1_GRADE_GRAVAR, await funcoesQueCasam(c, RX_E1, "_e1_grade_gravar"));
    });
  });

  it("CONTROLE: o detector enxerga um escritor novo (uma funcao fora da lista aparece em `novas`) e uma 'espelha' sem citar o espelho cai", async () => {
    await withTx(async (c) => {
      await c.query("CREATE FUNCTION public._e2g_escritor_fantasma() RETURNS void LANGUAGE sql AS $f$ DELETE FROM public.modelo_grades WHERE false $f$");
      const vivas = await funcoesQueCasam(c, RX_MODELO_GRADES);
      expect(vivas, "o detector enxerga a funcao de teste").toContain("_e2g_escritor_fantasma()");
      expect(vivas.filter((n) => !(n in GRAVA_MODELO_GRADES))).toEqual(["_e2g_escritor_fantasma()"]);
      // uma funcao 'espelha' cujo texto nao cita o espelho: o texto do fantasma nao cita `_grade_comprado_card_para_produto`
      expect(cita(await textoDe(c, "_e2g_escritor_fantasma()"), CARD_PARA_PRODUTO)).toBe(false);
      // e o `confere` de verdade falha com ela na lista viva
      let erro = "";
      try {
        await confere(c, "modelo_grades", GRAVA_MODELO_GRADES, vivas);
      } catch (e) {
        erro = String((e as Error).message);
      }
      expect(erro).toContain("escritor novo");
    });
  });

  it("aposentado e sistema: `_aplicar_produto_ao_modelo_core` so recusa (nao grava nenhum alvo); o gatilho `trg_aac_e2_origem_oc` e a funcao dele existem e nao gravam grade", async () => {
    await withTx(async (c) => {
      // aposentado (T5): o texto e so o RAISE `aplicar_ao_modelo_aposentado`; nao casa nenhum dos 4 detectores
      const apos = await textoDe(c, "_aplicar_produto_ao_modelo_core(uuid)");
      expect(apos).toContain("aplicar_ao_modelo_aposentado");
      for (const rx of [RX_MODELO_GRADES, RX_VARIANTES, RX_ITENS_OC, RX_E1]) expect(new RegExp(rx, "i").test(apos), `aposentado nao pode gravar (${rx})`).toBe(false);
      // sistema (T3): a funcao do gatilho
      const f = await textoDe(c, "_grade_comprado_origem_trava()");
      expect(f).toContain("origem_com_oc");
      for (const rx of [RX_MODELO_GRADES, RX_VARIANTES, RX_ITENS_OC, RX_E1]) expect(new RegExp(rx, "i").test(f), `gatilho nao pode gravar (${rx})`).toBe(false);
      const g = await um<{ ok: boolean }>(
        c,
        `SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_e2_origem_oc' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                          AND t.tgfoid = to_regprocedure('public._grade_comprado_origem_trava()')
                          AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW WHEN \\(\\(old.origem IS DISTINCT FROM new.origem\\)\\)') AS ok`,
      );
      expect(g.ok, "trg_aac_e2_origem_oc: BEFORE UPDATE OF origem, FOR EACH ROW, WHEN origem muda, habilitado, ligado a _grade_comprado_origem_trava()").toBe(true);
      // sistema (T6-F1): a funcao do gatilho do vinculo produto-card (999755) e os 2 gatilhos existem e nao gravam nenhum alvo
      const v = await textoDe(c, "_grade_comprado_vinculo_trava()");
      expect(v).toContain("vinculo_com_oc");
      for (const rx of [RX_MODELO_GRADES, RX_VARIANTES, RX_ITENS_OC, RX_E1]) expect(new RegExp(rx, "i").test(v), `gatilho do vinculo nao pode gravar (${rx})`).toBe(false);
      for (const tab of ["produtos_acabados", "produtos_importados"]) {
        const t = await um<{ ok: boolean }>(
          c,
          `SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                            AND t.tgfoid = to_regprocedure($2) AND t.tgtype = 19
                            AND pg_get_triggerdef(t.oid) ~ ('BEFORE UPDATE OF modelo_id ON public\\.' || $1 || ' FOR EACH ROW WHEN \\(\\(\\(old.modelo_id IS NOT NULL\\) AND \\(old.modelo_id IS DISTINCT FROM new.modelo_id\\)\\)\\)')) AS ok`,
          [tab, SIG_755],
        );
        expect(t.ok, `trg_aac_e2_vinculo_oc em ${tab}: BEFORE UPDATE OF modelo_id, FOR EACH ROW, WHEN o card antigo existia e o vinculo muda, habilitado, ligado a _grade_comprado_vinculo_trava()`).toBe(true);
        const u = await um<{ ok: boolean }>(
          c,
          `SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                            AND t.tgfoid = to_regprocedure($2) AND t.tgtype = 23
                            AND pg_get_triggerdef(t.oid) ~ ('BEFORE INSERT OR UPDATE OF modelo_id ON public\\.' || $1 || ' FOR EACH ROW WHEN \\(\\(new.modelo_id IS NOT NULL\\)\\)')) AS ok`,
          [tab, SIG_755_UM],
        );
        expect(u.ok, `trg_aac_e2_card_um_produto em ${tab}: BEFORE INSERT OR UPDATE OF modelo_id, FOR EACH ROW, WHEN modelo_id nao nulo, habilitado, ligado a _grade_comprado_um_produto_trava()`).toBe(true);
      }
      // sistema (T6-F1c): a funcao do gatilho de um-produto-por-card tambem nao grava nenhum alvo, nao cita funcao da base e so le a OUTRA tabela
      const um1 = await textoDe(c, "_grade_comprado_um_produto_trava()");
      expect(um1).toContain("card_ja_tem_produto");
      expect(um1, "o texto nao cita funcao da base (senao bloquearia os _down_drop das outras)").not.toMatch(/_grade_comprado_/);
      for (const rx of [RX_MODELO_GRADES, RX_VARIANTES, RX_ITENS_OC, RX_E1]) expect(new RegExp(rx, "i").test(um1), `gatilho de um produto por card nao pode gravar (${rx})`).toBe(false);
    });
  });

  it("modelos.origem: os escritores sao exatamente `_editar_cards_em_massa_core` e `salvar_card_planejamento`, todos cobertos pelo gatilho; nenhuma funcao desliga o gatilho (so a limpeza de loja mexe em session_replication_role)", async () => {
    await withTx(async (c) => {
      // UPDATE modelos ... SET <...origem => (antes do WHERE) ou SET dinamico (`SET %s`, o Editar em massa: `origem` esta na lista fechada do patch)
      const rxOrigem = "update\\s+(only\\s+)?(public\\.)?modelos\\M(\\s+(as\\s+)?\\w+)?\\s+set\\M((?!\\mwhere\\M)[^;])*\\morigem\\s*=|update\\s+(only\\s+)?(public\\.)?modelos\\M[^;]*\\mset\\s+%s";
      const escritores = (await funcoesQueCasam(c, rxOrigem)).map(sem);
      expect(escritores, "escritor novo de modelos.origem: o gatilho trg_aac_e2_origem_oc o cobre (BEFORE UPDATE OF origem), mas classifique-o aqui e confira a tela/RPC").toEqual(["_editar_cards_em_massa_core", "salvar_card_planejamento"]);
      // nenhuma funcao de public desliga gatilho ou muda o papel de replicacao (que pularia o gatilho), fora a limpeza de loja
      const desvia = (await funcoesQueCasam(c, "(session_replication_role|disable\\s+trigger|alter\\s+table[^;]*\\mdisable\\M)")).map(sem);
      expect(desvia, "funcao que desliga gatilho/replicacao pula o trg_aac_e2_origem_oc: so `_wipe_tenant_core` (apaga a loja inteira) pode").toEqual(["_wipe_tenant_core"]);
    });
  });

  it("`_aplicar_plan_tecido_grade_core` (so card interno, sem guarda no texto): 0 vagas do Plan. Tecido ligadas a card comprado; se houver, falha pedindo a guarda", async () => {
    await withTx(async (c) => {
      const n = await um<{ n: number; ex: string | null }>(
        c,
        `SELECT count(*)::int AS n, min(s.id::text) AS ex FROM public.plan_tecido_slots s JOIN public.modelos m ON m.id = s.modelo_id WHERE m.origem IN ('revenda', 'importado')`,
      );
      expect(n.n, `ha ${n.n} vaga(s) do Plan. Tecido ligadas a card comprado (ex.: ${n.ex}): a grade deles pode ser regravada sem o espelho. Ponha a guarda de origem em _aplicar_plan_tecido_grade_core (recusar card comprado) e ajuste este teste`).toBe(0);
    });
  });
});

// ───────────────────────────────────────────── privilegio: ninguem grava direto ─────────────────────────────────────────────
const SEM_ESCRITA = ["modelo_grades", "cad_grades", "produto_acabado_variantes", "produto_importado_variantes", "ocs_p_acabado_itens", "ocs_importado_itens"] as const;
const PRODUTOS = ["produtos_acabados", "produtos_importados"] as const;

describe.skipIf(!RODA)("E2 Tarefa 6 (passo 1): privilegio de escrita direta (so as RPCs gravam a grade)", () => {
  it("authenticated, anon e public NAO tem INSERT/UPDATE/DELETE em modelo_grades, cad_grades, produto_*_variantes, produtos_* e ocs_*_itens (nivel de tabela); nem INSERT/UPDATE em coluna alguma, salvo mix_id de produtos_* (e modelo_id so ate a chave 999890)", async () => {
    await withTx(async (c) => {
      const chaveViva = await segbChaveViva(c); // Deploy E (b), 999890: estado REAL da copia, lido antes de qualquer GRANT do teste (o pino nunca usa comVinculoDireto)
      for (const papel of ["authenticated", "anon", "public"]) {
        for (const t of [...SEM_ESCRITA, ...PRODUTOS]) {
          for (const priv of ["INSERT", "UPDATE", "DELETE"]) {
            const r = await um<{ ok: boolean }>(c, "SELECT has_table_privilege($1, $2, $3) AS ok", [papel, `public.${t}`, priv]);
            expect(r.ok, `${papel} tem ${priv} em ${t}: a grade poderia ser escrita sem passar pelo espelho`).toBe(false);
          }
        }
        // coluna a coluna (um GRANT de coluna nao aparece em has_table_privilege)
        for (const t of [...SEM_ESCRITA, ...PRODUTOS]) {
          for (const priv of ["INSERT", "UPDATE"]) {
            const cols = (
              await c.query(
                `SELECT a.attname AS col FROM pg_attribute a WHERE a.attrelid = $2::regclass AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege($1, a.attrelid, a.attnum, $3) ORDER BY 1`,
                [papel, `public.${t}`, priv],
              )
            ).rows.map((x) => x.col as string);
            // o unico furo conhecido e de proposito: `mix_id` do produto (a tela troca o mix ligado); `modelo_id` so ate a chave 999890 (depois dela o vinculo e so pela RPC); o desvio dele esta no teste de baixo
            const esperado = priv === "UPDATE" && papel === "authenticated" && (PRODUTOS as readonly string[]).includes(t) ? (chaveViva ? ["mix_id"] : ["mix_id", "modelo_id"]) : [];
            expect(cols, `${papel} ${priv} por coluna em ${t}`).toEqual(esperado);
          }
        }
      }
    });
  });
});

// ───────────────────────────────────────────── o desvio: desligar o produto do card, trocar a origem, religar ─────────────────────────────────────────────
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const g = (total: number) => ({ P: total / 2, M: total / 2 });

/** Um comando como `authenticated` (claims ja postos), num SAVEPOINT proprio: se passou fica (o papel volta ao dono); se deu erro, volta so ele. Devolve o erro e quantas linhas mexeu (RLS que filtra = 0 linhas, sem erro). */
async function passoAuth(c: Client, sql: string, params: unknown[]): Promise<{ erro: { code?: string; message: string } | null; n: number }> {
  // Deploy E (b), 999890: com a chave viva `authenticated` nao atualiza mais `modelo_id` de produtos_* (so a RPC liga). Estes casos provam o GATILHO (2a barreira), entao devolvem o GRANT
  // so dentro desta txn de teste (revertida) quando o comando mexe no `modelo_id` de produto. O pino de privilegio (mais abaixo) NAO passa por aqui: le o estado real.
  if (/modelo_id/i.test(sql) && /produtos_(acabados|importados)/i.test(sql)) await comVinculoDireto(c);
  await c.query("SAVEPOINT sp_desvio");
  await c.query("SET LOCAL ROLE authenticated");
  try {
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT sp_desvio");
    return { erro: null, n: r.rowCount ?? 0 };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_desvio");
    return { erro: { code: e?.code, message: String(e?.message ?? "") }, n: 0 };
  }
}

/** Card + produto com a grade igual e uma OC `encomendado` (estado `pedido`: a origem do card nao pode mudar). `uid` = quem fica logado ao fim. */
async function montaComOc(c: Client, fam: Fam, uid: string): Promise<CardProduto> {
  await comoUsuario(c);
  const grupo = await criaGrupo(c);
  await c.query("SAVEPOINT sp_monta");
  const p = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
  await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([{ variante_numero: 0, grades: g(60) }, { variante_numero: 1, grades: g(40) }])]);
  await c.query("RELEASE SAVEPOINT sp_monta");
  await jwt(c, null);
  await criaOc(c, p, "encomendado", `OC-E2G-DESV-${fam}`);
  if (uid === USER_TESTE) await comoUsuario(c);
  else await jwt(c, uid);
  return p;
}

/** Usuario COMUM (role `user`) da Loja Teste que so tem a pagina "Planejamento" (a do Sheet do card) com edicao: nada de admin, nada de pagina do produto. Nasce na transacao. */
async function usuarioSoPlanejamento(c: Client): Promise<string> {
  const id = randomUUID();
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `${id}@e2g.teste`]);
  await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E2G comum so Planejamento', 'user')", [id, T, `${id}@e2g.teste`]);
  await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)", [id, T]);
  return id;
}

/** Outro card da mesma loja e da mesma origem do produto, sem produto (alvo de uma troca de card). */
async function outroCard(c: Client, fam: Fam): Promise<string> {
  return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [T, `E2G outro card ${randomUUID().slice(0, 8)}`, fam === "pa" ? "revenda" : "importado"])).id;
}
const ligadoA = async (c: Client, fam: Fam, produto: string): Promise<string | null> => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tabPrd(fam)} WHERE id = $1`, [produto])).m;
const origemDe = async (c: Client, card: string): Promise<string> => (await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [card])).o;
/** Produto SEM card nem OC e (se `comOc`) com um item encomendado; fica logado o super admin. */
async function semCard(c: Client, fam: Fam, comOc: boolean): Promise<CardProduto> {
  await comoUsuario(c);
  const grupo = await criaGrupo(c);
  const p = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 }, semCard: true });
  if (comOc) {
    await jwt(c, null);
    await criaOc(c, p, "encomendado", `OC-E2G-F1-${fam}`);
    await comoUsuario(c);
  }
  return p;
}

describe.skipIf(!RODA)("E2 Tarefa 6 (correcao F1, 999755): o desvio 'desligar o produto, trocar a origem, religar' agora e RECUSADO `vinculo_com_oc` (tudo como `authenticated`)", () => {
  for (const fam of ["pa", "pi"] as const) {
    for (const quem of ["super_admin", "comum_so_planejamento"] as const) {
      it(`${fam.toUpperCase()} / ${quem}: desligar o produto de um card com OC e recusado P0001 'vinculo_com_oc' (nada muda); trocar a origem segue recusada; trocar de card tambem; o desvio de 3 passos nao fecha`, async () => {
        await withTx(async (c) => {
          const uid = quem === "super_admin" ? USER_TESTE : await usuarioSoPlanejamento(c);
          const p = await montaComOc(c, fam, uid);
          const outro = await outroCard(c, fam);
          const origem0 = await origemDe(c, p.card!);
          const outra = origem0 === "interno" ? "revenda" : "interno";
          // (0) CONTROLE: a troca de origem direta segue recusada pelo gatilho do card
          const direto = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, outra]);
          expect(direto.erro?.message ?? "", `${quem}: controle - trocar a origem com a OC e recusado pelo gatilho do card`).toContain("origem_com_oc");
          // (1) desligar o produto: recusado, SEM efeito
          const unlink = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
          expect({ code: unlink.erro?.code, message: unlink.erro?.message, n: unlink.n }, "desligar").toEqual({ code: "P0001", message: "vinculo_com_oc", n: 0 });
          expect(await ligadoA(c, fam, p.produto), "o produto segue ligado ao card").toBe(p.card);
          // (2) passos 2 e 3 do desvio: a origem NAO troca (o produto segue ligado) e o religar nem e preciso
          const troca = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, outra]);
          expect(troca.erro?.message ?? "", "trocar a origem depois do desligar recusado").toContain("origem_com_oc");
          // (3) trocar o produto de card (A -> B) tambem e desligar o vinculo de A: recusado
          const troca2 = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [p.produto, outro]);
          expect({ code: troca2.erro?.code, message: troca2.erro?.message, n: troca2.n }, "trocar de card").toEqual({ code: "P0001", message: "vinculo_com_oc", n: 0 });
          expect(await ligadoA(c, fam, p.produto), "segue no card de antes").toBe(p.card);
          expect(await origemDe(c, p.card!), "a origem do card nao mudou").toBe(origem0);
        });
      });
    }
  }

  for (const fam of ["pa", "pi"] as const) {
    it(`${fam.toUpperCase()}: pedido RECEBIDO tambem recusa; produto em estado REAL por controle de qualidade confirmado SEM item de OC tambem recusa (criterio = estado <> 'livre', o da troca de origem)`, async () => {
      await withTx(async (c) => {
        await comoUsuario(c);
        const grupo = await criaGrupo(c);
        // (a) recebido
        const a = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        await jwt(c, null);
        await criaOc(c, a, "recebido", `OC-E2G-F1R-${fam}`);
        await comoUsuario(c);
        const ua = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [a.produto]);
        expect(ua.erro?.message, "recebido").toBe("vinculo_com_oc");
        // (b) real por CQ confirmado, sem OC (a semente da T3-n1): o estado e `real` e nao ha item
        const b = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        await jwt(c, null);
        await criaCq(c, b.card!, "confirmado");
        const d = await um<{ e: string; item: string | null }>(c, "SELECT (public._grade_comprado_dono($1, $2) ->> 'estado') AS e, (public._grade_comprado_dono($1, $2) ->> 'item_id') AS item", [fam, b.produto]);
        expect({ e: d.e, item: d.item }, "semente: estado real sem item de OC").toEqual({ e: "real", item: null });
        await comoUsuario(c);
        const ub = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [b.produto]);
        expect(ub.erro?.message, "real por CQ confirmado sem OC").toBe("vinculo_com_oc");
        expect(await ligadoA(c, fam, b.produto)).toBe(b.card);
      });
    });

    it(`${fam.toUpperCase()}: PASSA - desligar o produto SEM OC; ligar produto sem card (nulo -> card) com e sem OC (UPDATE direto como a tela faz); excluir o card COM OC (o produto fica sem card, como hoje)`, async () => {
      await withTx(async (c) => {
        await comoUsuario(c);
        const grupo = await criaGrupo(c);
        // desligar sem OC (estado livre)
        const l = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        const ul = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [l.produto]);
        expect({ erro: ul.erro, n: ul.n }, "desligar sem OC passa").toEqual({ erro: null, n: 1 });
        expect(await ligadoA(c, fam, l.produto)).toBeNull();
        // nulo -> card SEM OC e COM OC (D1 = B: so recusa quem JA tinha card)
        for (const comOc of [false, true]) {
          const p = await semCard(c, fam, comOc);
          const card = await outroCard(c, fam);
          const r = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [p.produto, card]);
          expect({ comOc, erro: r.erro, n: r.n }, "nulo -> card passa").toEqual({ comOc, erro: null, n: 1 });
          expect(await ligadoA(c, fam, p.produto)).toBe(card);
        }
        // excluir o card cujo produto tem OC (D2): ANTES da 999803 (seg-b, Tarefa 4) passava e a FK soltava o produto; DEPOIS, quem tem JWT e recusado com 42501 `card_com_oc`
        // (decisao do dono 27/dez; teste proprio: seg-b-card-com-oc.test.ts). Aqui continua provado que o gatilho de vinculo PULA a exclusao do card: sem JWT (como a migration) o card some e o produto fica sem card.
        const x = await montaComOc(c, fam, USER_TESTE);
        const del = await passoAuth(c, "DELETE FROM public.modelos WHERE id = $1", [x.card]);
        expect({ code: del.erro?.code, msg: del.erro?.message, n: del.n }, "excluir o card com OC e recusado (999803)").toEqual({ code: "42501", msg: "card_com_oc", n: 0 });
        expect(await ligadoA(c, fam, x.produto), "recusado: o produto segue ligado ao card").toBe(x.card);
        await jwt(c, null);
        const semJwt = await c.query("DELETE FROM public.modelos WHERE id = $1", [x.card]);
        expect(semJwt.rowCount, "sem JWT o card some (o gatilho de vinculo pula a exclusao do card)").toBe(1);
        expect(await ligadoA(c, fam, x.produto), "o produto fica sem card").toBeNull();
        expect((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM public.${tabPrd(fam)} WHERE id = $1`, [x.produto])).n, "o produto continua existindo").toBe("1");
      });
    });

    it(`${fam.toUpperCase()}: o botao 'Criar card em Planejamento' (criar_card_produto_*) SEGUE passando em produto COM item de OC (nulo -> card novo)`, async () => {
      await withTx(async (c) => {
        const p = await semCard(c, fam, true);
        const rpc = fam === "pa" ? "criar_card_produto_acabado" : "criar_card_produto_importado";
        const r = await passoAuth(c, `SELECT public.${rpc}($1)`, [p.produto]);
        expect({ erro: r.erro, n: r.n }, "criar card com OC passa").toEqual({ erro: null, n: 1 });
        expect(await ligadoA(c, fam, p.produto), "o produto ficou ligado ao card novo").not.toBeNull();
      });
    });

    it(`${fam.toUpperCase()}: o Lacrado vence quando os dois valem (card lacrado + OC: desligar volta o codigo do Lacrado 'lacrado_grade_travada', nao 'vinculo_com_oc')`, async () => {
      await withTx(async (c) => {
        const p = await montaComOc(c, fam, USER_TESTE);
        await jwt(c, null);
        await marcaCard(c, p.card!, { lacrado: true });
        await comoUsuario(c);
        const u = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
        expect(u.erro?.message ?? "", "o Lacrado roda antes (aab < aac) e mantem o proprio codigo").toContain("lacrado_grade_travada");
        expect(u.erro?.message ?? "").not.toContain("vinculo_com_oc");
      });
    });

    it(`${fam.toUpperCase()}: CONTROLE NEGATIVO - sem a 999755 (o _down apaga os gatilhos) o mesmo desligar PASSA; com a ida de novo volta a recusa (a recusa e deste gatilho)`, async () => {
      await withTx(async (c) => {
        const p = await montaComOc(c, fam, USER_TESTE);
        expect(await vinculoOcNoAr(c), "a 999755 esta no ar na copia").toBe(true);
        await jwt(c, null);
        await desfazE2_755SePreciso(c);
        await comoUsuario(c);
        expect(await vinculoOcNoAr(c), "o _down apagou os gatilhos").toBe(false);
        const livre = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
        expect({ erro: livre.erro, n: livre.n }, "sem o gatilho o desligar passa").toEqual({ erro: null, n: 1 });
        await c.query("UPDATE public." + tabPrd(fam) + " SET modelo_id = $2 WHERE id = $1", [p.produto, p.card]);
        await jwt(c, null);
        await aplicaE2(c, "999755", "ida");
        await comoUsuario(c);
        const de_novo = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
        expect(de_novo.erro?.message, "com a ida de novo recusa").toBe("vinculo_com_oc");
      });
    });
  }

  it("ESTRUTURA: ordem dos BEFORE UPDATE (Lacrado < um_produto < vinculo_oc < colab_rev < pa/pi < integracao), as 2 funcoes DEFINER com search_path fixo, md5 pinado, EXECUTE fechado para public/anon/authenticated; ciclo ida -> _down -> _down_drop -> ida (md5/ACL iguais, as 2 funcoes e os 4 gatilhos)", async () => {
    await withTx(async (c) => {
      for (const tab of ["produtos_acabados", "produtos_importados"]) {
        const nomes = (await c.query("SELECT t.tgname FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND NOT t.tgisinternal AND t.tgtype & 2 = 2 AND t.tgtype & 16 = 16 AND t.tgtype & 1 = 1 ORDER BY t.tgname", [tab])).rows.map((r) => r.tgname as string);
        const i = nomes.indexOf("trg_aac_e2_vinculo_oc");
        expect(i, `${tab}: gatilho presente`).toBeGreaterThan(-1);
        expect(nomes.indexOf("trg_aab_lacrado_produto"), `${tab}: o Lacrado roda antes`).toBeLessThan(i);
        const iu = nomes.indexOf("trg_aac_e2_card_um_produto");
        expect(iu, `${tab}: gatilho de um produto por card presente`).toBeGreaterThan(-1);
        expect(nomes.indexOf("trg_aab_lacrado_produto"), `${tab}: o Lacrado roda antes do um_produto`).toBeLessThan(iu);
        expect(iu, `${tab}: um_produto roda antes do vinculo_oc`).toBeLessThan(i);
        expect(nomes.findIndex((n) => n.startsWith("trg_colab_rev_")), `${tab}: colab_rev depois do um_produto`).toBeGreaterThan(iu);
        const nIns = (await c.query("SELECT t.tgname FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND NOT t.tgisinternal AND t.tgtype & 2 = 2 AND t.tgtype & 4 = 4 AND t.tgtype & 1 = 1 ORDER BY t.tgname", [tab])).rows.map((r) => r.tgname as string);
        expect(nIns, `${tab}: no INSERT o um_produto roda antes do gatilho de loja do produto (set_tenant_id_trg antes dele)`).toEqual(expect.arrayContaining(["set_tenant_id_trg", "trg_aac_e2_card_um_produto"]));
        expect(nIns.indexOf("set_tenant_id_trg"), `${tab}: tenant_id e posto antes`).toBeLessThan(nIns.indexOf("trg_aac_e2_card_um_produto"));
        expect(nomes.findIndex((n) => n.startsWith("trg_colab_rev_")), `${tab}: colab_rev depois`).toBeGreaterThan(i);
        expect(nomes.indexOf("trg_zz_integracao_trava"), `${tab}: integracao por ultimo`).toBeGreaterThan(i);
      }
      const f = await um<{ md5: string; definer: boolean; cfg: string; pub: boolean; anon: boolean; auth: boolean; acl: string | null }>(
        c,
        `SELECT md5(pg_get_functiondef(p.oid)) AS md5, p.prosecdef AS definer, p.proconfig::text AS cfg, p.proacl::text AS acl,
                has_function_privilege('public', p.oid, 'EXECUTE') AS pub, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG_755],
      );
      expect({ md5: f.md5, definer: f.definer, cfg: f.cfg, pub: f.pub, anon: f.anon, auth: f.auth }).toEqual({ md5: MD5_755, definer: true, cfg: "{search_path=public}", pub: false, anon: false, auth: false });
      const acl0 = f.acl;
      const fu = await um<{ md5: string; definer: boolean; cfg: string; pub: boolean; anon: boolean; auth: boolean; acl: string | null }>(
        c,
        `SELECT md5(pg_get_functiondef(p.oid)) AS md5, p.prosecdef AS definer, p.proconfig::text AS cfg, p.proacl::text AS acl,
                has_function_privilege('public', p.oid, 'EXECUTE') AS pub, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG_755_UM],
      );
      expect({ md5: fu.md5, definer: fu.definer, cfg: fu.cfg, pub: fu.pub, anon: fu.anon, auth: fu.auth }, "um_produto").toEqual({ md5: MD5_755_UM, definer: true, cfg: "{search_path=public}", pub: false, anon: false, auth: false });
      const acl1 = fu.acl;
      const umNoAr = async (): Promise<boolean> => (await um<{ v: boolean }>(c, "SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) AS v")).v;
      await jwt(c, null);
      let semGuc: { code?: string; message: string } | null = null;
      ({ semGuc } = await idaVoltaE2(c, "999755", {
        depoisIda: async () => {
          expect(await vinculoOcNoAr(c), "ida: gatilhos criados").toBe(true);
          expect(await umNoAr(), "ida: gatilhos um_produto criados").toBe(true);
        },
        depoisDown: async () => {
          expect(await vinculoOcNoAr(c), "_down: gatilhos apagados").toBe(false);
          expect(await umNoAr(), "_down: gatilhos um_produto apagados").toBe(false);
          expect((await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_755_UM])).m, "_down: a funcao um_produto fica inerte").toBe(MD5_755_UM);
          expect((await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_755])).m, "_down: a funcao nova fica inerte").toBe(MD5_755);
        },
        depoisDrop: async () => {
          expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NULL AS ok", [SIG_755])).ok, "_down_drop: funcao apagada").toBe(true);
          expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NULL AS ok", [SIG_755_UM])).ok, "_down_drop: funcao um_produto apagada").toBe(true);
        },
        depoisIdaDeNovo: async () => {
          const r = await um<{ m: string; acl: string | null }>(c, "SELECT md5(pg_get_functiondef(p.oid)) AS m, p.proacl::text AS acl FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [SIG_755]);
          expect({ m: r.m, acl: r.acl }, "ida de novo: md5 e ACL iguais").toEqual({ m: MD5_755, acl: acl0 });
          expect(await vinculoOcNoAr(c), "ida de novo: gatilhos de volta").toBe(true);
          const ru = await um<{ m: string; acl: string | null }>(c, "SELECT md5(pg_get_functiondef(p.oid)) AS m, p.proacl::text AS acl FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [SIG_755_UM]);
          expect({ m: ru.m, acl: ru.acl }, "ida de novo: md5 e ACL da um_produto iguais").toEqual({ m: MD5_755_UM, acl: acl1 });
          expect(await umNoAr(), "ida de novo: gatilhos um_produto de volta").toBe(true);
        },
      }));
      expect(semGuc?.message ?? "", "_down_drop sem o GUC recusa").toContain("confirme na mesma sessao");
    });
  });
});

// ───────────────────────────────────────────── correcao F1c: UM produto por card (PA ou PI) ─────────────────────────────────────────────
const OUTRA: Record<Fam, Fam> = { pa: "pi", pi: "pa" };
/** Um comando como o DONO da tabela (INSERT de produto: `authenticated` nao tem INSERT), num SAVEPOINT proprio. */
async function tentaSp(c: Client, sql: string, params: unknown[]): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT sp_f1c");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT sp_f1c");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_f1c");
    return { code: e?.code, message: String(e?.message ?? "") };
  }
}
const ERRO_UM = { code: "P0001", message: "card_ja_tem_produto", n: 0 };

describe.skipIf(!RODA)("E2 Tarefa 6 (correcao F1c, 999755): um card tem no maximo UM produto, PA ou PI - `card_ja_tem_produto` (a variante I-1 da revisao, tudo como `authenticated`)", () => {
  for (const famCard of ["pi", "pa"] as const) {
    for (const quem of ["super_admin", "comum_so_planejamento"] as const) {
      const outra = OUTRA[famCard];
      it(`variante I-1 / ${quem}: card de ${famCard.toUpperCase()} COM OC; ligar um ${outra.toUpperCase()} LIVRE a ele (sem card, e o que ja tem outro card) e recusado no 1o passo; a origem do card segue travada`, async () => {
        await withTx(async (c) => {
          const uid = quem === "super_admin" ? USER_TESTE : await usuarioSoPlanejamento(c);
          const dono = await montaComOc(c, famCard, uid);
          const grupo = await criaGrupo(c);
          const livre = await semCard(c, outra, false);
          const comOutroCard = await criaProduto(c, { fam: outra, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
          if (uid !== USER_TESTE) await jwt(c, uid);
          const origem0 = await origemDe(c, dono.card!);
          const alvo = origem0 === "interno" ? "revenda" : "interno";
          // passo 1 (nulo -> card do produto com OC): recusado, sem efeito
          const liga = await passoAuth(c, `UPDATE public.${tabPrd(outra)} SET modelo_id = $2 WHERE id = $1`, [livre.produto, dono.card]);
          expect({ code: liga.erro?.code, message: liga.erro?.message, n: liga.n }, "1o passo: ligar o produto livre da outra familia").toEqual(ERRO_UM);
          expect(await ligadoA(c, outra, livre.produto), "o produto livre segue sem card").toBeNull();
          // variante sem passar pelo nulo (so lida pela revisao): o produto livre que JA tem o card A e e trocado para o card do produto com OC
          const troca1 = await passoAuth(c, `UPDATE public.${tabPrd(outra)} SET modelo_id = $2 WHERE id = $1`, [comOutroCard.produto, dono.card]);
          expect({ code: troca1.erro?.code, message: troca1.erro?.message, n: troca1.n }, "variante A -> card do produto com OC").toEqual(ERRO_UM);
          expect(await ligadoA(c, outra, comOutroCard.produto), "segue no card de antes").toBe(comOutroCard.card);
          // o estado do card segue lido do produto com OC e a troca de origem segue recusada
          expect((await um<{ e: string }>(c, "SELECT public._grade_comprado_estado_card($1) AS e", [dono.card])).e, "estado do card").toBe("oc");
          const troca = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [dono.card, alvo]);
          expect(troca.erro?.message ?? "", "trocar a origem segue recusado").toContain("origem_com_oc");
          expect(await origemDe(c, dono.card!), "a origem do card nao mudou").toBe(origem0);
        });
      });
    }
  }

  for (const fam of ["pa", "pi"] as const) {
    const outra = OUTRA[fam];
    it(`INSERT de ${outra.toUpperCase()} com o modelo_id de um card que ja tem ${fam.toUpperCase()} recusa; na MESMA tabela quem recusa e a unicidade dela (outro codigo)`, async () => {
      await withTx(async (c) => {
        await comoUsuario(c);
        const grupo = await criaGrupo(c);
        const p = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        const ins = (f: Fam) => tentaSp(c, `INSERT INTO public.${tabPrd(f)} (tenant_id, nome, modelo_id, grupo_id, grade_proporcao, qtd_total) VALUES ($1, 'E2G F1c insert', $2, $3, $4::jsonb, 10)`, [T, p.card, grupo, J({ P: 1, M: 1 })]);
        const e1 = await ins(outra);
        expect({ code: e1?.code, message: e1?.message }, `INSERT de ${outra} no card de ${fam}`).toEqual({ code: "P0001", message: "card_ja_tem_produto" });
        const e2 = await ins(fam);
        expect(e2, "INSERT na mesma tabela tambem recusa").not.toBeNull();
        expect(e2!.message, "mas pelo gatilho de unicidade da propria tabela, nao por este").not.toContain("card_ja_tem_produto");
        expect((await um<{ n: string }>(c, "SELECT ((SELECT count(*) FROM public.produtos_acabados WHERE modelo_id = $1) + (SELECT count(*) FROM public.produtos_importados WHERE modelo_id = $1))::text AS n", [p.card])).n, "o card segue com 1 produto").toBe("1");
      });
    });

    it(`${fam.toUpperCase()}: PASSA - produto ligado ao card X e o ${outra.toUpperCase()} ao card Y; nulo -> card sem produto da outra tabela; repetir o mesmo card; desligar o ${fam.toUpperCase()} (sem OC) e ligar o ${outra.toUpperCase()} ao mesmo card`, async () => {
      await withTx(async (c) => {
        await comoUsuario(c);
        const grupo = await criaGrupo(c);
        const a = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        const b = await criaProduto(c, { fam: outra, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
        expect(a.card === b.card, "cada um no seu card").toBe(false);
        // nulo -> card sem produto da outra tabela (com o outro produto ja ligado ao card Y)
        const livre = await semCard(c, fam, false);
        const x = await outroCard(c, fam);
        const r1 = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [livre.produto, x]);
        expect({ erro: r1.erro, n: r1.n }, "nulo -> card sem produto da outra tabela").toEqual({ erro: null, n: 1 });
        // repetir o mesmo card: passa sem tocar nada
        const r2 = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = modelo_id WHERE id = $1`, [a.produto]);
        expect({ erro: r2.erro, n: r2.n }, "mesmo card").toEqual({ erro: null, n: 1 });
        // desligar o produto (sem OC) e ligar o da outra familia ao MESMO card; depois o primeiro nao volta
        const r3 = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [a.produto]);
        expect({ erro: r3.erro, n: r3.n }, "desligar sem OC").toEqual({ erro: null, n: 1 });
        const livre2 = await semCard(c, outra, false);
        const r4 = await passoAuth(c, `UPDATE public.${tabPrd(outra)} SET modelo_id = $2 WHERE id = $1`, [livre2.produto, a.card]);
        expect({ erro: r4.erro, n: r4.n }, "ligar o da outra familia ao card agora vazio").toEqual({ erro: null, n: 1 });
        const r5 = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [a.produto, a.card]);
        expect({ code: r5.erro?.code, message: r5.erro?.message, n: r5.n }, "o primeiro nao volta para o card ja ocupado").toEqual(ERRO_UM);
      });
    });

    it(`${fam.toUpperCase()}: CONTROLE NEGATIVO - sem a 999755 (o _down apaga os gatilhos) o outro produto LIGA ao card (com o PI com OC a origem do card troca: a variante I-1); com a ida de novo volta a recusa`, async () => {
      await withTx(async (c) => {
        const dono = await montaComOc(c, fam, USER_TESTE);
        const livre = await semCard(c, outra, false);
        const origem0 = await origemDe(c, dono.card!);
        const alvo = origem0 === "interno" ? "revenda" : "interno";
        await jwt(c, null);
        await desfazE2_755SePreciso(c);
        await comoUsuario(c);
        const liga = await passoAuth(c, `UPDATE public.${tabPrd(outra)} SET modelo_id = $2 WHERE id = $1`, [livre.produto, dono.card]);
        expect({ erro: liga.erro, n: liga.n }, "sem o gatilho liga os dois ao mesmo card").toEqual({ erro: null, n: 1 });
        const troca = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [dono.card, alvo]);
        // o desvio completo so existe quando o produto COM OC e o PI: a leitura do produto do card ordena 'pa' antes de 'pi' e usa o 1o (PA livre mascara o PI com OC); com o PA com OC a trava de origem segue valendo
        if (fam === "pi") expect({ erro: troca.erro, n: troca.n }, "e a troca de origem passa (a variante I-1 do F1)").toEqual({ erro: null, n: 1 });
        else expect(troca.erro?.message ?? "", "com o PA com OC a origem segue travada (o PA vem primeiro na leitura)").toContain("origem_com_oc");
        await jwt(c, null);
        await aplicaE2(c, "999755", "ida");
        const livre2 = await semCard(c, outra, false);
        const de_novo = await passoAuth(c, `UPDATE public.${tabPrd(outra)} SET modelo_id = $2 WHERE id = $1`, [livre2.produto, dono.card]);
        expect({ code: de_novo.erro?.code, message: de_novo.erro?.message, n: de_novo.n }, "com a ida de novo recusa").toEqual(ERRO_UM);
      });
    });
  }

  it("SEM ORACULO: card de OUTRA loja com produto da outra tabela nao e revelado (o gatilho devolve sem ler); quem recusa e a conferencia de loja do produto", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const t2 = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
      const g2 = await criaGrupo(c, false, t2);
      const alheio = await criaProduto(c, { fam: "pi", tenant: t2, grupo: g2, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
      const livre = await semCard(c, "pa", false);
      const e = await tentaSp(c, "UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1", [livre.produto, alheio.card]);
      expect(e, "ligar a card de outra loja recusa").not.toBeNull();
      expect(e!.message, "e nao diz que o card tem produto").not.toContain("card_ja_tem_produto");
    });
  });
});

describe.skipIf(!RODA)("E2 Tarefa 6 (correcao F1c, 999755): corrida PA x PI ao MESMO card, 2 conexoes reais, COMMIT real (semente apagada no fim, sem engolir erro): exatamente um vence", () => {
  let admin: Client;
  beforeAll(async () => {
    admin = new Client({ connectionString: dbUrl(), ssl: false });
    await admin.connect();
    const ok = (await um<{ n: string }>(admin, "SELECT count(*)::text AS n FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal")).n;
    if (ok !== "2") throw new Error("a 999755 (F1c) nao esta aplicada na copia (o teste nunca aplica migration)");
  });
  afterAll(async () => {
    await admin?.end().catch(() => undefined);
  });
  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl(), ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: USER_TESTE, role: "authenticated" })]);
    return (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
  }
  async function esperaBloqueada(pid: number): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted AND locktype = 'advisory'", [pid]);
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("a 2a sessao nao ficou esperando a trava consultiva do card");
  }
  for (const ordem of [["pa", "pi"], ["pi", "pa"]] as const) {
    it(`primeiro o ${ordem[0].toUpperCase()}, depois o ${ordem[1].toUpperCase()} (a 2a sessao PARA na trava do card, a 1a commita, a 2a recebe P0001 card_ja_tem_produto, nunca 40P01); o card fica com um produto so`, async () => {
      // semente committada: card + um PA e um PI livres (sem card)
      await admin.query("BEGIN");
      let grupo = "";
      let card = "";
      const prod: Record<Fam, string> = { pa: "", pi: "" };
      try {
        grupo = await criaGrupo(admin);
        card = (await um<{ id: string }>(admin, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'revenda') RETURNING id", [T, `E2G F1c corrida ${randomUUID().slice(0, 8)}`])).id;
        for (const f of ["pa", "pi"] as const) prod[f] = (await criaProduto(admin, { fam: f, grupo, qtds: [60, 40], proporcao: { P: 1, M: 1 }, semCard: true })).produto;
        await admin.query("COMMIT");
      } catch (e) {
        await admin.query("ROLLBACK");
        throw e;
      }
      const cons: Client[] = [];
      let falha: unknown = null;
      try {
        const a = await conectar();
        cons.push(a);
        await abre(a);
        const b = await conectar();
        cons.push(b);
        const pidB = await abre(b);
        const [f1, f2] = ordem;
        await a.query(`UPDATE public.${tabPrd(f1)} SET modelo_id = $2 WHERE id = $1`, [prod[f1], card]); // a 1a passa e SEGURA a trava do card ate commitar
        let terminou = false;
        const rb = b.query(`UPDATE public.${tabPrd(f2)} SET modelo_id = $2 WHERE id = $1`, [prod[f2], card]).then(() => null, (e) => e as { code?: string; message: string }).finally(() => { terminou = true; });
        await esperaBloqueada(pidB);
        expect(terminou, "a 2a sessao esta parada na trava do card (nao passou junto com a 1a)").toBe(false);
        await a.query("COMMIT");
        const e2 = await rb;
        expect({ code: e2?.code, message: e2?.message }, "a 2a perde com a recusa de negocio (nunca 40P01/55P03)").toEqual({ code: "P0001", message: "card_ja_tem_produto" });
        await b.query("ROLLBACK");
        const n = (await um<{ pa: string; pi: string }>(admin, "SELECT (SELECT count(*) FROM public.produtos_acabados WHERE modelo_id = $1)::text AS pa, (SELECT count(*) FROM public.produtos_importados WHERE modelo_id = $1)::text AS pi", [card]));
        expect(f1 === "pa" ? { pa: n.pa, pi: n.pi } : { pa: n.pa, pi: n.pi }, "exatamente um vence: o 1o").toEqual(f1 === "pa" ? { pa: "1", pi: "0" } : { pa: "0", pi: "1" });
      } catch (e) {
        falha = e;
      } finally {
        for (const c of cons) {
          await c.query("ROLLBACK").catch(() => undefined);
          await c.end().catch(() => undefined);
        }
        const erros: string[] = [];
        for (const [q, id] of [
          ["DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1", prod.pa],
          ["DELETE FROM public.produto_importado_variantes WHERE produto_importado_id = $1", prod.pi],
          ["DELETE FROM public.produtos_acabados WHERE id = $1", prod.pa],
          ["DELETE FROM public.produtos_importados WHERE id = $1", prod.pi],
          ["DELETE FROM public.modelos WHERE id = $1", card],
          ["DELETE FROM public.grupos_produto WHERE id = $1", grupo],
        ] as const) {
          try {
            if (id) await admin.query(q, [id]);
          } catch (e) {
            erros.push(`${q}: ${(e as Error).message}`);
          }
        }
        const sobra = await um<{ n: string }>(admin, "SELECT ((SELECT count(*) FROM public.modelos WHERE id = $1) + (SELECT count(*) FROM public.produtos_acabados WHERE id = $2) + (SELECT count(*) FROM public.produtos_importados WHERE id = $3) + (SELECT count(*) FROM public.grupos_produto WHERE id = $4))::text AS n", [card, prod.pa, prod.pi, grupo]);
        if (erros.length || sobra.n !== "0") falha = falha ?? new Error(`limpeza da semente falhou (sobraram ${sobra.n}): ${erros.join(" | ")}`);
      }
      if (falha) throw falha;
    });
  }
});
