/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 6, passo 1: ANTI-DRIFT DOS ESCRITORES DA GRADE.
 * Quem grava a grade (`modelo_grades`, as variantes do produto, os itens da OC) e quem chama `_e1_grade_gravar` e lido do TEXTO VIVO das funcoes (`pg_proc.prosrc`) e comparado com listas FIXAS,
 * uma por alvo, cada nome com a sua CLASSE da Sondagem do plano. Funcao nova fora da lista = o teste falha ("escritor novo: classifique e chame o espelho"); funcao `espelha` cujo texto nao cita
 * a funcao de espelho da classe = falha. Tambem fixa: os escritores de `modelos.origem` e o gatilho `trg_aac_e2_origem_oc` que os cobre; as funcoes aposentadas/de sistema; o dado do Plan. Tecido
 * (0 vagas ligadas a card comprado); o privilegio de escrita direta; e o desvio "desligar o produto do card, trocar a origem, religar" feito como `authenticated`.
 * So leitura no catalogo + transacoes revertidas (BEGIN...ROLLBACK), copia local. O teste NUNCA aplica migration.
 *
 * Classes (as 6 do plano mais as que a Sondagem descreve em prosa):
 *   espelha      grava a grade E chama a funcao de espelho da direcao dela (o texto tem de cita-la)        | espelho   as proprias funcoes de espelho (`_grade_comprado_*_para_*`)
 *   motor        `_e1_grade_gravar`: a gravacao unica; quem chama e que espelha                              | delega    nao espelha sozinha: chama quem espelha (ou so e chamada por quem espelha)
 *   recusa       nao grava em card comprado (recusa no texto)                                                | nasce_igual  cria card/produto/item ja igual ao outro lado; nao muda depois
 *   so_interno   so card interno (o texto tem a guarda de origem; ou o dado prova)                           | so_programada  so a grade Programada (fora de escopo da E2)
 *   so_valor     so valores do item da OC, nunca a grade                                                     | so_sem_card   so produto sem card e sem OC
 *   sistema      manutencao/correcao/limpeza de loja                                                         | aposentado    nao grava mais (so um RAISE)
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, withTx, um, ehBancoLocal, comoUsuario, USER_TESTE } from "./db";
import { T, criaGrupo, criaOc, criaProduto, jwt, type CardProduto, type Fam } from "./e2-grade-helpers";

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
  "_e1_t1_compactar(uuid)": { classe: "sistema" },
  "_wipe_tenant_core(uuid,boolean)": { classe: "sistema" },
};

/** Quem grava `produto_acabado_variantes` / `produto_importado_variantes`. */
const GRAVA_VARIANTES: Lista = {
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
  it("authenticated, anon e public NAO tem INSERT/UPDATE/DELETE em modelo_grades, cad_grades, produto_*_variantes, produtos_* e ocs_*_itens (nivel de tabela); nem INSERT/UPDATE em coluna alguma, salvo mix_id e modelo_id de produtos_*", async () => {
    await withTx(async (c) => {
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
            // o unico furo conhecido e de proposito: `modelo_id`/`mix_id` do produto (a tela troca o card/mix ligado); o desvio dele esta no teste de baixo
            const esperado = priv === "UPDATE" && papel === "authenticated" && (PRODUTOS as readonly string[]).includes(t) ? ["mix_id", "modelo_id"] : [];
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

describe.skipIf(!RODA)("E2 Tarefa 6 (passo 1): desvio do gatilho da origem (card com OC): desligar o produto, trocar a origem, religar, tudo como `authenticated`", () => {
  for (const fam of ["pa", "pi"] as const) {
    for (const quem of ["super_admin", "comum_so_planejamento"] as const) {
      it(`${fam.toUpperCase()} / ${quem}: ACHADO ABERTO (parte b): unlink -> origem -> relink por UPDATE direto passa INTEIRO; o gatilho so cobre a troca com o produto ligado (este teste PINA o furo; quando a parte (b) fechar, troque as asserções do passo 2 e 3 para a recusa)`, async () => {
        await withTx(async (c) => {
          const uid = quem === "super_admin" ? USER_TESTE : await usuarioSoPlanejamento(c);
          const p = await montaComOc(c, fam, uid);
          const origem0 = (await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [p.card])).o;
          const outra = origem0 === "interno" ? "revenda" : "interno";
          // (0) CONTROLE: sem o desvio, com a OC o gatilho recusa a troca de origem (mesma sessao, mesmo usuario)
          const direto = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, outra]);
          expect(direto.erro?.message ?? "", `${quem}: controle - trocar a origem com a OC e recusado pelo gatilho`).toContain("origem_com_oc");
          // (1) desliga o produto do card (so as colunas `modelo_id`/`mix_id` sao gravaveis por authenticated)
          const unlink = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
          // (2) troca a origem: sem produto ligado o estado do card nao vem da OC e o gatilho deixa passar
          const troca = await passoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, outra]);
          // (3) religa o produto
          const relink = await passoAuth(c, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [p.produto, p.card]);
          const origemFim = (await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [p.card])).o;
          const ligado = (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto])).m;
          const resumo = `unlink: ${unlink.erro?.message ?? `ok n=${unlink.n}`} | troca: ${troca.erro?.message ?? `ok n=${troca.n}`} | relink: ${relink.erro?.message ?? `ok n=${relink.n}`} | origem no fim: ${origemFim} (era ${origem0})`;
          // o furo, como esta hoje: os 3 passos passam e o card com OC termina com a origem trocada e o produto religado
          expect({ unlink: unlink.erro, n1: unlink.n, troca: troca.erro, n2: troca.n, relink: relink.erro, n3: relink.n }, resumo).toEqual({ unlink: null, n1: 1, troca: null, n2: 1, relink: null, n3: 1 });
          expect(origemFim, resumo).toBe(outra);
          expect(ligado, "o produto volta ligado ao mesmo card").toBe(p.card);
        });
      });
    }
  }
});
