/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3 (banco): o retrato, o conferente (`_obrig_antes` / `_obrig_depois` / `_obrig_recusar`), a posição em lote e a TRAVA no núcleo do Sheet
 * (`salvar_card_planejamento`). Migration `supabase/migrations/20261231995000_obrig_trava_rpcs.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 3 e seções 7.2, 7.3, 7.4, 7.6); a régua, o veredito e o limite (funções puras) são da Task 2 (`obrig-regua.test.ts`).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. O Salvar roda como `authenticated`, com JWT de um usuário COMUM da Loja Teste (ou do super admin, no C14). Um `it` por nome de caso da tarefa.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import {
  OBRIG_FILA, T, U_SUPER, bom, criarCadastros, criarCard, criarCardComprado, criarCategoriaComGrupo, dropObrigSePreciso, entraComo, esperaRecusa, lerProduto, obrigViva, prepararLoja, salvarNucleo, tabelaProduto,
  type OrigemComprada,
} from "./obrig-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231995000_obrig_trava_rpcs.sql";
const DOWN = "supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql";
const DROP = "supabase/rollback/20261231995000_obrig_trava_rpcs_down_drop.sql";
// Task 3B (995500): redefine as 5 RPCs de produto e `_obrig_depois`; fica POR CIMA da 995000 (ordem de ida: 995000 → 995500; volta: o contrário)
const MIG_5500 = "supabase/migrations/20261231995500_obrig_trava_pa_pi.sql";
const DOWN_5500 = "supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql";
const E5500 = OBRIG_FILA.find((e) => e.id === "995500")!;
// Task 3C (995700): M.O., BOM e equipe passam a conferir e nascem as 3 portas; fica POR CIMA da 995500 (ida: 995000 → 995500 → 995700; volta: o contrário)
const MIG_5700 = "supabase/migrations/20261231995700_obrig_portas_criacao.sql";
const E5700 = OBRIG_FILA.find((e) => e.id === "995700")!;
const RODA = hasDb && ehBancoLocal();
const SIG_SCP = "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)";
const MD5_SCP_ANTES = "f00b92ca43be2f2141087abe18eaecfc";
const HELPERS = ["public._obrig_retrato(uuid)", "public._obrig_posicoes(uuid,uuid[])", "public._obrig_antes(uuid[])", "public._obrig_recusar(jsonb,text)", "public._obrig_depois(jsonb,boolean)"] as const;
const NCM1 = "61044300";
const NCM2 = "61046200";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

// ───────────────────────── infraestrutura ─────────────────────────
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
/** Garante a 995000 viva NESTA txn (a migration é idempotente; sem a 994000 a guarda recusa). */
async function garante(c: Client): Promise<void> {
  if ((await existe(c, "public._obrig_antes(uuid[])")) && !(await neutra(c))) return;
  await aplica(c, MIG);
}
/** Desfaz a 995700 NESTA txn (o `_down` e o `_down_drop` dela; a 996000 da Task 4 sai antes: o conferente dela cita o marcador de criação): os 3 wrappers que ela redefine também citam os helpers da 995000, e o `_down_drop` da 995000 recusa enquanto qualquer função os citar (LIFO). */
async function sem5700(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995700" || e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700"));
}
/** Desfaz a 995700 e a 995500 NESTA txn (o `_down` delas, em LIFO), para testar a 995000 sozinha: o texto de `_obrig_depois` que o cabeçalho da 995000 registra é o dela, não o da 995500. */
async function sem5500(c: Client): Promise<void> {
  await sem5700(c);
  if (await obrigViva(c, E5500)) await aplica(c, DOWN_5500);
}
/** `_obrig_antes` está no texto NEUTRO do `_down` (devolve '{}' sempre)? */
const neutra = async (c: Client): Promise<boolean> => (await um<{ n: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure('public._obrig_antes(uuid[])')) !~ 'obrig_criacao' AS n")).n;

const nomeDe = async (c: Client, id: string): Promise<string> => (await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [id])).nome;
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const retrato = async (c: Client, id: string): Promise<Record<string, unknown>> => (await um<{ r: Record<string, unknown> }>(c, "SELECT public._obrig_retrato($1) AS r", [id])).r;
const antes = async (c: Client, ids: (string | null)[]): Promise<Record<string, any>> => (await um<{ r: Record<string, any> }>(c, "SELECT public._obrig_antes($1::uuid[]) AS r", [ids])).r;

/** Loja com NCM e Categoria exigidos a partir de `em_modelagem` (o caso base da maioria). */
const LOJA_NCM_CAT = { permitidos: ["ncm_preenchido", "categoria_definida"], colunas: { ncm_preenchido: "em_modelagem", categoria_definida: "em_modelagem" } };
const LOJA_NCM = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "em_modelagem" } };

// ───────────────────────── 1) a trava no núcleo do Sheet ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-rpc — salvar_card_planejamento (núcleo do Sheet)", () => {
  it("nucleo_sem_config_salva: loja sem a regra ligada salva o que for (e _obrig_antes devolve {})", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [], colunas: {} });
      const id = await criarCard(c);
      expect(await antes(c, [id])).toEqual({});
      await salvarNucleo(c, id, { header: { nome: "novo nome" } });
      expect(await nomeDe(c, id)).toBe("novo nome");
      // permitido pelo super admin mas SEM coluna escolhida pela loja = regra desligada também
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: {} });
      expect(await antes(c, [id])).toEqual({});
      await salvarNucleo(c, id, { header: { nome: "outro nome" } });
      expect(await nomeDe(c, id)).toBe("outro nome");
    });
  });

  it("nucleo_antes_da_coluna_salva: campo exigido só a partir de uma coluna ADIANTE da do card não trava", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c, { status: "em_negociacao" });
      const a = await antes(c, [id]);
      expect(a[id].pos).toBe("em_negociacao"); // a regra está ligada: o conferente tirou a foto
      await salvarNucleo(c, id, { header: { nome: "antes da coluna" } });
      expect(await nomeDe(c, id)).toBe("antes da coluna");
    });
  });

  it("nucleo_outra_mudanca_recusa: NCM exigido e vazio, mudar o nome recusa com ncm_preenchido e o nome continua o de antes", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c);
      await esperaRecusa(salvarNucleo(c, id, { header: { nome: "mudou" } }), id, ["ncm_preenchido"]);
      expect(await nomeDe(c, id)).toBe("ITEST obrig card");
    });
  });

  it("nucleo_so_obrigatorio_salva: salvar SÓ o NCM (de dois exigidos vazios) passa; a Categoria segue vazia", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { ncm: NCM1 } });
      expect(await campo(c, id, "ncm")).toBe(NCM1);
      expect(await campo(c, id, "categoria_principal_id")).toBeNull();
    });
  });

  it("nucleo_tudo_mais_outra_salva: preencher os dois exigidos e mudar o nome na mesma gravação passa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { ncm: NCM1, categoria_principal_id: cad.cat1, nome: "tudo junto" } });
      expect(await nomeDe(c, id)).toBe("tudo junto");
      expect(await campo(c, id, "categoria_principal_id")).toBe(cad.cat1);
    });
  });

  it("nucleo_esvaziar_recusa: mandar ncm '' num NCM que estava preenchido recusa (esvaziar um obrigatório não é preencher)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const id = await criarCard(c, { campos: { ncm: NCM1 } });
      await esperaRecusa(salvarNucleo(c, id, { header: { ncm: "" } }), id, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, id, "ncm")).toBe(NCM1);
    });
  });

  it("nucleo_header_reenviado: o cabeçalho inteiro reenviado (espaço no fim, '' no lugar de NULL, lista vazia por NULL), mudando só o NCM, passa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const id = await criarCard(c, { campos: { nome: "Cabecalho cheio", descricao_produto: "uma descricao", observacoes_gerais: "obs" } });
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_SCP])).s;
      const chaves = chavesHeaderOk(src);
      const tipos = (await c.query("SELECT column_name AS n, data_type AS t, is_nullable = 'YES' AS nul FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'")).rows;
      const tipo = Object.fromEntries(tipos.map((x: { n: string; t: string }) => [x.n, x.t]));
      const anulavel = Object.fromEntries(tipos.map((x: { n: string; nul: boolean }) => [x.n, x.nul]));
      // colunas que têm CHECK (origem, status…) não levam espaço no fim: o valor deixa de ser um dos permitidos
      const comCheck = new Set<string>((await c.query("SELECT a.attname AS n FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey) WHERE k.conrelid = 'public.modelos'::regclass AND k.contype = 'c'")).rows.map((x: { n: string }) => x.n));
      const linha = (await um<{ j: Record<string, unknown> }>(c, "SELECT to_jsonb(m) AS j FROM public.modelos m WHERE m.id = $1", [id])).j;
      const header: Record<string, unknown> = {};
      for (const k of chaves) {
        const v = linha[k];
        const t = tipo[k];
        if ((t === "character varying" || t === "text") && comCheck.has(k)) header[k] = v;
        else if (t === "character varying" || t === "text") header[k] = v === null ? "" : `${String(v)} `; // texto: NULL vira '' e o resto ganha espaço no fim
        else if (t === "ARRAY") header[k] = Array.isArray(v) && v.length === 0 && anulavel[k] ? null : v; // lista vazia vira NULL (só onde a coluna aceita)
        else header[k] = v; // uuid, data, número, boolean e jsonb seguem como vieram
      }
      header.ncm = NCM1; // a ÚNICA mudança de verdade
      await salvarNucleo(c, id, { header });
      expect(await campo(c, id, "ncm")).toBe(NCM1);
    });
  });

  it("nucleo_corrigir_obrigatorio_salva (R3): NCM já preenchido, Categoria vazia; trocar o NCM por outro válido passa e grava", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const id = await criarCard(c, { campos: { ncm: NCM1 } });
      await salvarNucleo(c, id, { header: { ncm: NCM2 } });
      expect(await campo(c, id, "ncm")).toBe(NCM2);
    });
  });

  it("nucleo_filha_obrigatoria_salva: Aviamento exigido; acrescentar o 1º aviamento do BOM passa (com NCM exigido vazio)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido", "aviamento_definido"], colunas: { ncm_preenchido: "em_modelagem", aviamento_definido: "em_modelagem" } });
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { bom: bom({ aviamentos: [{ aviamento_id: cad.avi1, numero: 1, consumo: 2, loss_percent: 0, custo_previsto: 0 }] }) });
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_aviamentos WHERE modelo_id = $1", [id])).n).toBe(1);
      expect(await campo(c, id, "ncm")).toBeNull();
    });
  });

  it("nucleo_filha_cumprida_salva (R3): Aviamento exigido e já cumprido; mudar só o consumo passa mesmo com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido", "aviamento_definido"], colunas: { ncm_preenchido: "em_modelagem", aviamento_definido: "em_modelagem" } });
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      await entraComo(c, null);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [id, cad.avi1]);
      await salvarNucleo(c, id, { bom: bom({ aviamentos: [{ aviamento_id: cad.avi1, numero: 1, consumo: 3, loss_percent: 0, custo_previsto: 0 }] }) });
      expect(Number((await um<{ v: string }>(c, "SELECT consumo AS v FROM public.modelo_aviamentos WHERE modelo_id = $1", [id])).v)).toBe(3);
    });
  });

  it("nucleo_filha_nao_exigida_recusa: Aviamento NÃO exigido; mudar só o consumo, com NCM exigido vazio, recusa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      await entraComo(c, null);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [id, cad.avi1]);
      await esperaRecusa(salvarNucleo(c, id, { bom: bom({ aviamentos: [{ aviamento_id: cad.avi1, numero: 1, consumo: 3, loss_percent: 0, custo_previsto: 0 }] }) }), id, ["ncm_preenchido"]);
      expect(Number((await um<{ v: string }>(c, "SELECT consumo AS v FROM public.modelo_aviamentos WHERE modelo_id = $1", [id])).v)).toBe(2);
    });
  });

  it("nucleo_bom_regravado_igual: o bloco do BOM enviado idêntico ao gravado não é mudança (NCM preenchido, Categoria segue vazia: passa)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [], colunas: {} });
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      const bloco = bom({
        tecidos: [{ artigo_id: cad.art1, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12.5, variantes: [cad.v1a, cad.v1b] }],
        aviamentos: [{ aviamento_id: cad.avi1, numero: 1, consumo: 2, loss_percent: 0, custo_previsto: 3 }],
        grades: [{ variante_numero: 1, grades: { P: 5, M: 5 }, grade_total: 10 }],
      });
      await salvarNucleo(c, id, { bom: bloco }); // grava o BOM com a regra desligada
      const r0 = await retrato(c, id);
      await prepararLoja(c, LOJA_NCM_CAT);
      await salvarNucleo(c, id, { header: { ncm: NCM1 }, bom: bloco }); // regrava igual (os ids das linhas mudam) + preenche o NCM
      expect(await campo(c, id, "ncm")).toBe(NCM1);
      const r1 = await retrato(c, id);
      for (const k of Object.keys(r0).filter((x) => x.startsWith("tab:"))) expect(r1[k], k).toEqual(r0[k]);
    });
  });

  it("nucleo_acoplados_passam: (a) Lançamento = semana + data juntas; (b) Categoria com REF automática; (c) Tecido com cor = tecido + cor", async () => {
    await withTx(async (c) => {
      await garante(c);
      const cad = await criarCadastros(c);
      // (a) Lançamento exigido
      await prepararLoja(c, { permitidos: ["ncm_preenchido", "lancamento_semana_preenchido"], colunas: { ncm_preenchido: "em_modelagem", lancamento_semana_preenchido: "em_modelagem" } });
      const a = await criarCard(c);
      await salvarNucleo(c, a, { header: { semana: "S01", data_lancamento: "2027-01-04" } });
      expect(await campo(c, a, "semana")).toBe("S01");
      expect((await um<{ d: string }>(c, "SELECT data_lancamento::text AS d FROM public.modelos WHERE id = $1", [a])).d).toBe("2027-01-04"); // as DUAS colunas gravadas na mesma chamada
      // (b) Categoria exigida: preencher a Categoria passa (a REF automática, se mudar, não é unidade)
      await prepararLoja(c, LOJA_NCM_CAT);
      const b = await criarCard(c);
      expect(await campo(c, b, "ref_auto"), "o card nasce sem REF automática (sem categoria não há sigla)").toBeFalsy();
      await salvarNucleo(c, b, { header: { categoria_principal_id: cad.cat1 } });
      expect(await campo(c, b, "categoria_principal_id")).toBe(cad.cat1);
      expect(await campo(c, b, "ref_auto"), "o gatilho da REF automática mudou a coluna da REF NA MESMA gravação (card com Ordem enviada; ela não é unidade)").toBeTruthy();
      // (c) Tecido com cor exigido: acrescentar tecido e cor muda tecidos_planejados e a tabela do BOM juntos
      await prepararLoja(c, { permitidos: ["ncm_preenchido", "tecido_com_variante"], colunas: { ncm_preenchido: "em_modelagem", tecido_com_variante: "em_modelagem" } });
      const d = await criarCard(c);
      await salvarNucleo(c, d, {
        header: { tecidos_planejados: [cad.art1] },
        bom: bom({ tecidos: [{ artigo_id: cad.art1, numero: 1, tipo: "tecido", consumo: 1, loss_percent: 0, custo_previsto: 0, variantes: [cad.v1a] }] }),
      });
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_tecidos WHERE modelo_id = $1", [d])).n).toBe(1);
      expect(await campo(c, d, "ncm")).toBeNull();
    });
  });

  it("nucleo_posicao_de_antes: kanban automático ligado; NCM exigido a partir de B; card em A; salvar a grade passa e leva o card para B; o Salvar seguinte (nome) recusa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, {
        permitidos: ["ncm_preenchido"],
        colunas: { ncm_preenchido: "em_negociacao" },
        kanbanAuto: true,
        requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["grade_preenchida"] },
      });
      const id = await criarCard(c, { status: "desenho_tecnico" });
      expect((await antes(c, [id]))[id].pos).toBe("desenho_tecnico");
      await salvarNucleo(c, id, { bom: bom({ grades: [{ variante_numero: 1, grades: { P: 5 }, grade_total: 5 }] }) }); // a posição de ANTES é A: o NCM ainda não é exigido
      // o recálculo do kanban (a fila roda no COMMIT; aqui o chamamos na mão) leva o card para B
      await entraComo(c, null);
      await c.query("SELECT public._kanban_aplicar($1, $2::uuid[], 'auto')", [T, [id]]);
      expect(await campo(c, id, "status_desenvolvimento")).toBe("em_negociacao");
      await esperaRecusa(salvarNucleo(c, id, { header: { nome: "depois de B" } }), id, ["ncm_preenchido"]);
    });
  });

  it("nucleo_reprovado_salva: card Reprovado (no Desenvolvimento ou no Planejamento) não é julgado", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "desenho_tecnico" } });
      const dev = await criarCard(c, { status: "reprovado" });
      await salvarNucleo(c, dev, { header: { nome: "reprovado dev" } });
      const plan = await criarCard(c, { status: "em_modelagem", campos: { status_planejamento: "reprovado" } });
      await salvarNucleo(c, plan, { header: { nome: "reprovado plan" } });
      const controle = await criarCard(c, { status: "em_modelagem" });
      await esperaRecusa(salvarNucleo(c, controle, { header: { nome: "controle" } }), controle, ["ncm_preenchido"]);
    });
  });

  it("nucleo_sem_etapa_salva: card sem status de Desenvolvimento não é julgado", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "desenho_tecnico" } });
      const id = await criarCard(c, { status: null });
      expect((await antes(c, [id]))[id].pos).toBeNull();
      await salvarNucleo(c, id, { header: { nome: "sem etapa" } });
      expect(await nomeDe(c, id)).toBe("sem etapa");
    });
  });

  it("nucleo_coluna_orfa_salva: coluna escolhida que não está no board não exige nada (C7)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "coluna_que_sumiu" } });
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { nome: "orfa" } });
      expect(await nomeDe(c, id)).toBe("orfa");
    });
  });

  it("ordem_cancelada_nao_trava: card que voltou ao Planejamento (sem Ordem de Criação) guarda o status mas não está no kanban", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c, { status: "em_modelagem", ordemEnviada: false });
      expect((await antes(c, [id]))[id].pos).toBeNull();
      await salvarNucleo(c, id, { header: { nome: "voltou ao planejamento" } });
      expect(await nomeDe(c, id)).toBe("voltou ao planejamento");
    });
  });

  it("nucleo_proporcoes_isenta: mandar SÓ as proporções do CAD no cabeçalho, com NCM exigido vazio, passa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { proporcoes: { "1": { P: 1, M: 1 } } } });
      expect(await campo(c, id, "proporcoes")).toEqual({ "1": { P: 1, M: 1 } });
    });
  });

  it("nucleo_super_admin_tambem (C14): o super admin também é recusado", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      await semTenantDoSuper(c);
      const id = await criarCard(c);
      await esperaRecusa(salvarNucleo(c, id, { header: { nome: "mudou" }, como: "super" }), id, ["ncm_preenchido"]);
      expect(await nomeDe(c, id)).toBe("ITEST obrig card");
    });
  });

  it("nucleo_duas_pessoas: A salva só o NCM, B salva só a Categoria (cada um com o rev recarregado): os dois passam", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const cad = await criarCadastros(c);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { ncm: NCM1 } });
      await salvarNucleo(c, id, { header: { categoria_principal_id: cad.cat1 } });
      expect(await campo(c, id, "ncm")).toBe(NCM1);
      expect(await campo(c, id, "categoria_principal_id")).toBe(cad.cat1);
    });
  });
});

/** O super admin da cópia local pode estar numa loja diferente da de teste: o teste do C14 o põe na Loja Teste (na txn). */
async function semTenantDoSuper(c: Client): Promise<void> {
  await entraComo(c, null);
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
}
/** As chaves da lista fechada `c_header_ok` do texto de `salvar_card_planejamento`. */
function chavesHeaderOk(prosrc: string): string[] {
  const m = /c_header_ok constant text\[\] := ARRAY\[([\s\S]*?)\];/.exec(prosrc);
  if (!m) throw new Error("c_header_ok não encontrada no texto de salvar_card_planejamento");
  return [...m[1].replace(/--[^\n]*/g, "").matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
}

// ───────────────────────── 2) posição em lote (anti-drift com o gate do kanban) ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-rpc — _obrig_posicoes", () => {
  it("posicao_lote_igual_gate: em lote, a posição de cada card (inclusive 1 comprado, de fluxo menor) é a do gate de status (chave ligada e desligada), salvo o card FIXADO em coluna manual com a chave ligada (Task 6B: vale a coluna em que está); o card sem Ordem é NULL", async () => {
    await withTx(async (c) => {
      await garante(c);
      const cad = await criarCadastros(c);
      for (const ligada of [false, true]) {
        await prepararLoja(c, {
          permitidos: [],
          colunas: {},
          fluxoComprado: ["desenho_tecnico", "em_negociacao", "em_modelagem", "aprovado"], // o comprado anda por um fluxo MENOR que o do próprio (revenda_kanban_colunas)
          kanbanAuto: ligada,
          requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["categoria_definida"], em_modelagem: ["categoria_definida", "ncm_preenchido"] },
        });
        const ids = {
          reprovadoDev: await criarCard(c, { status: "reprovado" }),
          reprovadoPlan: await criarCard(c, { status: "em_modelagem", campos: { status_planejamento: "reprovado" } }),
          semOrdem: await criarCard(c, { status: "em_modelagem", ordemEnviada: false }),
          fixadoManual: await criarCard(c, { status: "em_pilotagem" }),
          comumA: await criarCard(c, { status: "desenho_tecnico", campos: { categoria_principal_id: cad.cat1 } }),
          comumB: await criarCard(c, { status: "em_negociacao", campos: { categoria_principal_id: cad.cat1, ncm: NCM1 } }),
          compradoRevenda: await criarCard(c, { origem: "revenda", status: "em_negociacao" }),
        };
        const todos = Object.values(ids);
        const lote = (await um<{ r: Record<string, string | null> }>(c, "SELECT public._obrig_posicoes($1, $2::uuid[]) AS r", [T, todos])).r;
        expect(Object.keys(lote).sort(), `chave ${ligada}: um item por card`).toEqual([...todos].sort());
        for (const [nome, id] of Object.entries(ids)) {
          const st = await campo(c, id, "status_desenvolvimento");
          const gate = (await um<{ g: string | null }>(c, "SELECT public._kanban_status_gate($1, $2, $3) AS g", [T, id, st])).g;
          // Task 6B (decisão do dono R6/D9): o card FIXADO à mão numa coluna manual (chave ligada) vale pela coluna em que ESTÁ (a mesma da gravação direta); o gate segue a derivação (a REF e a Explosão não mudam)
          // (`fixado` = o motor do kanban o dá por fixado: status gravado dentro do fluxo, fora da 1ª coluna e numa coluna manual, sem requisito; o comprado não tem requisito nenhum nesta loja)
          const ehFixado = nome === "fixadoManual" || nome === "compradoRevenda";
          if (ehFixado) expect((await um<{ f: boolean }>(c, "SELECT fixado AS f FROM public._kanban_derivar_lote($1, ARRAY[$2::uuid], NULL)", [T, id])).f, `chave ${ligada}: ${nome} fixado`).toBe(true);
          const esperado = nome === "semOrdem" ? null : ehFixado ? st : gate; // chave desligada: o gate TAMBÉM devolve o gravado (os dois lados coincidem)
          expect(lote[id], `chave ${ligada}: ${nome}`).toBe(esperado);
          if (ehFixado && ligada) expect(gate, `chave ${ligada}: ${nome}: o gate segue a derivação, é outra coluna de propósito`).not.toBe(st);
        }
        expect(lote[ids.reprovadoDev]).toBeNull();
        expect(lote[ids.reprovadoPlan]).toBeNull();
        if (!ligada) expect(lote[ids.comumA]).toBe("desenho_tecnico"); // chave desligada = o status gravado
      }
    });
  });

  it("posicoes: id de outra loja e id inexistente ficam de fora; lista vazia ou NULL = {}", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c);
      const r = async (ids: unknown) => (await um<{ r: unknown }>(c, "SELECT public._obrig_posicoes($1, $2::uuid[]) AS r", [T, ids])).r;
      expect(await r([id, "5ca4d000-0000-4000-8000-00000000dead"])).toEqual({ [id]: "em_modelagem" });
      expect(await r([])).toEqual({});
      expect(await r(null)).toEqual({});
    });
  });
});

// ───────────────────────── 3) anti-drift ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-rpc — anti-drift", () => {
  it("lista_fechada: as funções que chamam _obrig_depois são exatamente as da lista (Task 3 + 3B + 3C) e cada uma também chama _obrig_antes", async () => {
    await withTx(async (c) => {
      await garante(c);
      if (!(await obrigViva(c, E5500))) await aplica(c, MIG_5500);
      if (!(await obrigViva(c, E5700)) || (await md5Vivo(c, "public.salvar_modelo_servico_mo(uuid,jsonb)")) === "3afb7fd75fdf4c8e12751d804b2861b1") await aplica(c, MIG_5700);
      const chamam = (await c.query("SELECT p.proname AS n, p.prosrc AS s FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ '_obrig_depois\\s*\\(' AND p.proname <> '_obrig_depois' ORDER BY 1")).rows;
      // Task 3B acrescentou salvar_grade_revenda, salvar_produto_acabado (×2) e salvar_produto_importado (×2); Task 3C acrescentou salvar_modelo_servico_mo, salvar_modelo_bom e salvar_colaboradores_iniciais; a rodada de correção 1 da 3C
      // (I-1) acrescentou salvar_insumos_iniciais e as portas salvar_modelo_servico_mo_inicial e salvar_grade_revenda_inicial (sem o marcador de criação válido conferem como as irmãs); a porta do Duplicar NÃO chama; Task 5, _editar_cards_em_massa_core
      const lista = [
        "_editar_cards_em_massa_core", "importar_modelo_linha", "importar_produto_linha", "integracao_salvar", "salvar_card_planejamento", "salvar_colaboradores_iniciais", "salvar_grade_revenda", "salvar_grade_revenda_inicial", "salvar_insumos_iniciais", "salvar_modelo_bom", "salvar_modelo_servico_mo",
        "salvar_modelo_servico_mo_inicial", "salvar_produto_acabado", "salvar_produto_importado",
      ];
      expect([...new Set(chamam.map((x: { n: string }) => x.n))]).toEqual(lista);
      for (const f of chamam) expect(f.s, f.n).toMatch(/_obrig_antes\s*\(/);
    });
  });

  it("regra3_so_na_grade_revenda: só salvar_grade_revenda, a porta salvar_grade_revenda_inicial e (Task 5B) as 2 do Importar passam false ao conferente (Task 3B + 3C + 5B)", async () => {
    await withTx(async (c) => {
      await garante(c);
      if (!(await obrigViva(c, E5500))) await aplica(c, MIG_5500);
      const nomes = (await c.query("SELECT DISTINCT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ '_obrig_depois\\([^)]*,\\s*false' AND p.proname <> '_obrig_depois' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      // a porta de criação da grade (3C, I-1) passa o mesmo false quando o marcador de criação não vale; o Importar do modelo e o do produto (5B, R2/R7) também: trava dura, sem a regra 3
      expect(nomes).toEqual(["importar_modelo_linha", "importar_produto_linha", "salvar_grade_revenda", "salvar_grade_revenda_inicial"]);
    });
  });

  it("header_coberto: toda chave do cabeçalho do Salvar é uma unidade col: do conferente ou está na lista das isentas", async () => {
    await withTx(async (c) => {
      await garante(c);
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_SCP])).s;
      const chaves = chavesHeaderOk(src);
      expect(chaves.length).toBeGreaterThan(40);
      const un = Object.keys((await um<{ u: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS u")).u);
      const isentas = ["ref", "markup_editado", "status_planejamento", "modelo_base_id", "custo_simulado", "motivo_cancelamento", "lacrado", "proporcoes"];
      const soltas = chaves.filter((k) => !un.includes(`col:${k}`) && !isentas.includes(k));
      expect(soltas, "coluna nova do cabeçalho fora das unidades e das isentas").toEqual([]);
      // as isentas existem de verdade no cabeçalho (a lista não envelhece)
      for (const k of isentas) expect(chaves, `isenta ${k}`).toContain(k);
      // e nenhuma isenta virou unidade
      for (const k of isentas) expect(un, `isenta ${k}`).not.toContain(`col:${k}`);
    });
  });

  it("retrato_cobre_unidades: o retrato tem uma chave para cada unidade que se aplica ao card (próprio, revenda e importado)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const un = Object.keys((await um<{ u: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS u")).u);
      const proprio = await criarCard(c);
      const esperadoProprio = un.filter((k) => !k.startsWith("pa:") && !k.startsWith("pi:") && !k.startsWith("tab:produto_"));
      expect(Object.keys(await retrato(c, proprio)).sort()).toEqual(esperadoProprio.sort());
      for (const [origem, pref] of [["revenda", "pa"], ["importado", "pi"]] as const) {
        const id = await criarCard(c, { origem });
        await entraComo(c, null);
        const tabela = origem === "revenda" ? "produtos_acabados" : "produtos_importados";
        await c.query(`INSERT INTO public.${tabela} (tenant_id, modelo_id, nome) VALUES ($1, $2, 'ITEST obrig produto')`, [T, id]);
        const outro = pref === "pa" ? "pi" : "pa";
        const esperado = un.filter((k) => !k.startsWith(`${outro}:`) && !k.startsWith(`tab:produto_${origem === "revenda" ? "importado" : "acabado"}`) && k !== "col:preco_venda" && k !== "col:preco_atacado");
        expect(Object.keys(await retrato(c, id)).sort(), origem).toEqual(esperado.sort());
      }
    });
  });

  it("retrato_normaliza: '' × NULL, 0 × NULL, {} × NULL e espaço no fim dão o mesmo retrato; BOM apagado e regravado igual dá o mesmo retrato", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const cad = await criarCadastros(c);
      const a = await criarCard(c);
      const b = await criarCard(c, {
        campos: { descricao_produto: "", titulo_pagina: "   ", keywords: " ", peso_kg: 0, fotos_modelo: [], custos_adicionais: {}, semana: "" },
      });
      expect(await retrato(c, b)).toEqual(await retrato(c, a));
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET observacoes_gerais = 'abc' WHERE id = $1", [a]);
      await c.query("UPDATE public.modelos SET observacoes_gerais = 'abc  ' WHERE id = $1", [b]);
      expect(await retrato(c, b)).toEqual(await retrato(c, a));
      expect((await retrato(c, a))["col:observacoes_gerais"]).toBe("abc");
      expect((await retrato(c, a))["col:peso_kg"]).toBeNull();
      // BOM: apagar e regravar igual (ids novos, consumo com outra escala) não muda a foto; mudar o consumo muda
      const grava = async (consumo: string) => {
        await c.query("DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1)", [a]);
        await c.query("DELETE FROM public.modelo_tecidos WHERE modelo_id = $1", [a]);
        const tid = (await um<{ id: string }>(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 'tecido', $3, 5, 0) RETURNING id", [a, cad.art1, consumo])).id;
        await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)", [tid, cad.v1a]);
      };
      await grava("1.2");
      const r1 = await retrato(c, a);
      expect(r1["tab:modelo_tecidos"]).toMatch(/^[0-9a-f]{32}$/);
      await grava("1.20");
      expect((await retrato(c, a))["tab:modelo_tecidos"]).toBe(r1["tab:modelo_tecidos"]);
      await grava("1.3");
      expect((await retrato(c, a))["tab:modelo_tecidos"]).not.toBe(r1["tab:modelo_tecidos"]);
      expect(await retrato(c, "5ca4d000-0000-4000-8000-00000000dead")).toEqual({});
    });
  });

  it("execute_revogado: os 5 helpers novos sem EXECUTE para PUBLIC, anon e authenticated; o Salvar do card segue chamável pelo navegador", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const sig of HELPERS) {
        const r = await um<{ pub: number; anon: boolean; auth: boolean }>(
          c,
          `SELECT (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pub,
                  has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS auth`,
          [sig],
        );
        expect(r, sig).toEqual({ pub: 0, anon: false, auth: false });
      }
      expect((await um<{ a: boolean; b: boolean }>(c, "SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS a, has_function_privilege('anon', $1, 'EXECUTE') AS b", [SIG_SCP]))).toEqual({ a: true, b: false });
    });
  });
});

// ───────────────────────── 3b) espelho card → produto no comprado (I-1 da revisão) ─────────────────────────
// O gatilho de categoria copia, DENTRO do Salvar, Categoria, Grupo e Subcategorias do card para o produto ligado (revenda = Acabado, importado = Importado). Isso não é "outra mudança" feita pela
// pessoa: só a coluna do card mudou de verdade. Já uma mudança do produto SEM a coluna correspondente do card (a tela do produto) segue sendo outra mudança.
const ORIGENS: readonly OrigemComprada[] = ["revenda", "importado"];
const MENSAGEM = (id: string, chaves: string[]): string => `obrigatorios_faltando: ${id}=${chaves.join(",")}`;
/** `_obrig_depois` com a foto de antes tem de recusar (P0001, num SAVEPOINT, para a txn do teste seguir). */
async function depoisRecusa(c: Client, foto: unknown, id: string, chaves: string[]): Promise<void> {
  await c.query("SAVEPOINT dep_rec");
  await expect(c.query("SELECT public._obrig_depois($1::jsonb)", [JSON.stringify(foto)])).rejects.toMatchObject({ code: "P0001", message: MENSAGEM(id, chaves) });
  await c.query("ROLLBACK TO SAVEPOINT dep_rec");
  await c.query("RELEASE SAVEPOINT dep_rec");
}
/** O card e o produto ligado estão na categoria (e no grupo) dela, como depois de uma gravação anterior (como postgres: o espelho age no UPDATE do card). */
async function poeNaCategoria(c: Client, origem: OrigemComprada, id: string, k: { grupo: string; cat: string }, sub1?: string): Promise<void> {
  await entraComo(c, null);
  await c.query("UPDATE public.modelos SET categoria_principal_id = $2, subcategoria1_id = $3 WHERE id = $1", [id, k.cat, sub1 ?? null]);
  await c.query(`UPDATE public.${tabelaProduto(origem)} SET grupo_id = $2, categoria_id = $3, subcategoria1_id = $4 WHERE modelo_id = $1`, [id, k.grupo, k.cat, sub1 ?? null]);
}

describe.skipIf(!RODA)("obrig-trava-rpc — espelho card → produto no comprado (I-1)", () => {
  const lojaComprado = (chaves: string[]) => ({ permitidos: chaves, colunas: {}, colunasComprado: Object.fromEntries(chaves.map((k) => [k, "em_modelagem"])) });

  for (const origem of ORIGENS) {
    it(`espelho_${origem}_categoria_salva: só a Categoria (o Grupo vai junto, copiado pelo servidor) com o NCM exigido vazio passa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido", "categoria_definida"]));
        const k = await criarCategoriaComGrupo(c, "A");
        const id = await criarCardComprado(c, origem);
        expect(await lerProduto(c, origem, id)).toMatchObject({ grupo_id: null, categoria_id: null });
        await salvarNucleo(c, id, { header: { categoria_principal_id: k.cat } });
        expect(await campo(c, id, "categoria_principal_id")).toBe(k.cat);
        // o espelho agiu de verdade (sem isso o teste não prova nada) e o NCM segue vazio
        expect(await lerProduto(c, origem, id)).toMatchObject({ grupo_id: k.grupo, categoria_id: k.cat });
        expect(await campo(c, id, "ncm")).toBeNull();
      });
    });

    it(`espelho_${origem}_subcategoria_salva: só as Subcategorias 1 e 2 (categoria já cumprida) com o NCM exigido vazio passa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido", "subcategoria1_definida", "subcategoria2_definida"]));
        const k = await criarCategoriaComGrupo(c, "A");
        const id = await criarCardComprado(c, origem);
        await poeNaCategoria(c, origem, id, k);
        await salvarNucleo(c, id, { header: { subcategoria1_id: k.sub1, subcategoria2_id: k.sub2 } });
        expect(await lerProduto(c, origem, id)).toMatchObject({ s1: k.sub1, s2: k.sub2 }); // o espelho copiou as duas
        expect(await campo(c, id, "ncm")).toBeNull();
      });
    });

    it(`espelho_${origem}_troca_de_categoria_salva: trocar a Categoria (o servidor limpa a sub órfã do produto) passa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido", "categoria_definida"]));
        const a = await criarCategoriaComGrupo(c, "A");
        const b = await criarCategoriaComGrupo(c, "B");
        const id = await criarCardComprado(c, origem);
        await poeNaCategoria(c, origem, id, a, a.sub1);
        await salvarNucleo(c, id, { header: { categoria_principal_id: b.cat } });
        expect(await lerProduto(c, origem, id)).toMatchObject({ grupo_id: b.grupo, categoria_id: b.cat, s1: null }); // o espelho trocou a categoria e limpou a sub de outra categoria
        expect(await campo(c, id, "ncm")).toBeNull();
      });
    });

    it(`espelho_${origem}_controle_outra_unidade_do_produto_recusa: mudar de verdade outra coluna do produto (card intacto) com o NCM exigido vazio recusa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido"]));
        const id = await criarCardComprado(c, origem);
        const foto = await antes(c, [id]);
        expect(Object.keys(foto)).toEqual([id]);
        await entraComo(c, null);
        await c.query(`UPDATE public.${tabelaProduto(origem)} SET composicao = 'poliester' WHERE modelo_id = $1`, [id]);
        await depoisRecusa(c, foto, id, ["ncm_preenchido"]);
      });
    });

    it(`espelho_${origem}_controle_categoria_so_no_produto_recusa: Grupo e Categoria mudados SÓ no produto (a tela do produto; a Categoria do card segue vazia) recusa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido", "categoria_definida"]));
        const k = await criarCategoriaComGrupo(c, "A");
        const id = await criarCardComprado(c, origem);
        const foto = await antes(c, [id]);
        await entraComo(c, null);
        await c.query(`UPDATE public.${tabelaProduto(origem)} SET grupo_id = $2, categoria_id = $3 WHERE modelo_id = $1`, [id, k.grupo, k.cat]);
        expect(await campo(c, id, "categoria_principal_id")).toBeNull(); // nada copiou o produto para o card
        await depoisRecusa(c, foto, id, ["categoria_definida", "ncm_preenchido"]);
      });
    });

    it(`espelho_${origem}_controle_categoria_mais_nome_recusa: a Categoria junto de outra mudança do card (o nome) recusa, e nada grava`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await prepararLoja(c, lojaComprado(["ncm_preenchido", "categoria_definida"]));
        const k = await criarCategoriaComGrupo(c, "A");
        const id = await criarCardComprado(c, origem);
        await esperaRecusa(salvarNucleo(c, id, { header: { categoria_principal_id: k.cat, nome: "mudou junto" } }), id, ["ncm_preenchido"]);
        expect(await nomeDe(c, id)).toBe("ITEST obrig card");
        expect(await campo(c, id, "categoria_principal_id")).toBeNull();
        expect(await lerProduto(c, origem, id)).toMatchObject({ grupo_id: null, categoria_id: null });
      });
    });
  }
});

// ───────────────────────── 4) o conferente e a recusa ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-rpc — _obrig_antes, _obrig_depois e _obrig_recusar", () => {
  it("antes: ignora NULL, id inexistente e o card da GUC de criação; '{}' sem a regra ligada; com ela devolve {t, c, pos, r} por card", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c, { origem: "revenda" });
      const id2 = await criarCard(c);
      expect(await antes(c, [])).toEqual({});
      expect(await antes(c, [null, "5ca4d000-0000-4000-8000-00000000dead"])).toEqual({});
      expect((await um<{ r: unknown }>(c, "SELECT public._obrig_antes(NULL) AS r")).r).toEqual({});
      const a = await antes(c, [id, id2, null]);
      expect(Object.keys(a).sort()).toEqual([id, id2].sort());
      expect(a[id]).toMatchObject({ t: T, c: true, pos: "em_modelagem" });
      expect(a[id2]).toMatchObject({ t: T, c: false });
      expect(a[id2].r["col:nome"]).toBe("ITEST obrig card");
      // a porta de criação: o id da GUC fica de fora
      await c.query("SELECT set_config('app.obrig_criacao', $1, true)", [id]);
      expect(Object.keys(await antes(c, [id, id2]))).toEqual([id2]);
      await c.query("SELECT set_config('app.obrig_criacao', '', true)");
      // loja sem a regra ligada
      await prepararLoja(c, { permitidos: [], colunas: {} });
      expect(await antes(c, [id, id2])).toEqual({});
    });
  });

  it("depois: '{}' sai sem fazer nada; _regra3 = false é a trava dura (corrigir um obrigatório com outro vazio recusa)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM_CAT);
      const id = await criarCard(c, { campos: { ncm: NCM1 } });
      await c.query("SELECT public._obrig_depois('{}'::jsonb)");
      await c.query("SELECT public._obrig_depois(NULL)");
      const foto = await antes(c, [id]);
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [id, NCM2]);
      await c.query("SELECT public._obrig_depois($1::jsonb)", [JSON.stringify(foto)]); // R3: corrigir o NCM passa
      await c.query("SAVEPOINT dura");
      await expect(c.query("SELECT public._obrig_depois($1::jsonb, false)", [JSON.stringify(foto)])).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${id}=categoria_definida` }); // dura (R2): a Categoria segue vazia
      await c.query("ROLLBACK TO SAVEPOINT dura");
    });
  });

  it("depois_sem_avaliacao: o card que o avaliador das condições não devolve conta como condições todas falsas (recusa), e o card que já não existe não é julgado", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c);
      const apagado = await criarCard(c);
      const foto = await antes(c, [id, apagado]);
      expect(Object.keys(foto).sort()).toEqual([id, apagado].sort());
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET nome = 'mudou' WHERE id = $1", [id]);
      await c.query("DELETE FROM public.modelos WHERE id = $1", [apagado]);
      // o avaliador passa a devolver {} (só nesta txn, desfeita no fim): o card existe, mas ficou fora da resposta
      await c.query("CREATE OR REPLACE FUNCTION public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[]) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$");
      await depoisRecusa(c, foto, id, ["ncm_preenchido"]); // só o card vivo é recusado: o apagado fica de fora
    });
  });

  it("recusar: formato do texto, ordem por id, corte em 40 cards com ';+n', os 3 prefixos e prefixo inválido", async () => {
    await withTx(async (c) => {
      await garante(c);
      let n = 0;
      const rec = async (faltas: unknown, prefixo?: string) => {
        const sp = `rec${++n}`;
        await c.query(`SAVEPOINT ${sp}`);
        try {
          return prefixo === undefined
            ? await c.query("SELECT public._obrig_recusar($1::jsonb)", [JSON.stringify(faltas)])
            : await c.query("SELECT public._obrig_recusar($1::jsonb, $2)", [JSON.stringify(faltas), prefixo]);
        } catch (e) {
          await c.query(`ROLLBACK TO SAVEPOINT ${sp}`);
          throw e;
        }
      };
      const ids = Array.from({ length: 43 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
      const dois = { [ids[1]]: ["peso_preenchido"], [ids[0]]: ["ncm_preenchido", "mes_definido"] };
      await expect(rec(dois)).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${ids[0]}=ncm_preenchido,mes_definido;${ids[1]}=peso_preenchido` });
      for (const p of ["obrigatorios_faltando_envio", "obrigatorios_faltando_mover"]) {
        await expect(rec({ [ids[0]]: ["ncm_preenchido"] }, p)).rejects.toMatchObject({ code: "P0001", message: `${p}: ${ids[0]}=ncm_preenchido` });
      }
      const muitos = Object.fromEntries(ids.map((i) => [i, ["ncm_preenchido"]]));
      const e = await rec(muitos).catch((x) => x);
      expect(e.code).toBe("P0001");
      expect(e.message.split(";").length).toBe(41); // 40 cards + ";+3"
      expect(e.message.endsWith(";+3")).toBe(true);
      expect(e.message).toMatch(/^[\x20-\x7E]+$/); // só ASCII
      await expect(rec(dois, "outro_prefixo")).rejects.toMatchObject({ code: "P0001", message: "obrigatorios_prefixo_invalido" });
      await rec({}); // nada a recusar = no-op
    });
  });
});

// ───────────────────────── 5) ida, volta e arquivos ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-rpc — migration, _down e _down_drop", () => {
  it("registro: o cabeçalho ACCEPTED-MD5 bate com o texto vivo das 6 funções", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem5500(c); // o texto de _obrig_depois do cabeçalho é o da 995000; a 995500 troca esse texto (o registro dela tem o teste próprio)
      const cab = ler(MIG).slice(0, ler(MIG).indexOf("SET client_encoding"));
      for (const sig of [SIG_SCP, ...HELPERS]) {
        const nome = sig.replace(/\(.*$/, "");
        const linha = cab.split("\n").find((l) => l.includes(nome) && /DEPOIS [0-9a-f]{32}/.test(l)) ?? cab.split("\n").slice(cab.split("\n").findIndex((l) => l.includes(nome)) + 1).find((l) => /DEPOIS [0-9a-f]{32}/.test(l));
        expect(linha, sig).toBeDefined();
        expect(/DEPOIS ([0-9a-f]{32})/.exec(linha!)![1], sig).toBe(await md5Vivo(c, sig));
      }
    });
  });

  it("ida 2× é idempotente; a volta (_down) devolve o texto de antes (md5 f00b92ca…) e deixa _obrig_antes neutra; 2× é no-op; a ida sobre a volta volta ao DEPOIS; o ACL fica", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem5500(c); // a ida da 995000 sobre o _obrig_depois da 995500 recusa de propósito (LIFO): testa-se a 995000 sozinha
      const depois = await md5Vivo(c, SIG_SCP);
      const antesNovo = await md5Vivo(c, "public._obrig_antes(uuid[])");
      const acl = async () => (await c.query("SELECT proname AS n, proacl::text AS a FROM pg_proc WHERE proname = ANY($1) AND pronamespace = 'public'::regnamespace ORDER BY 1", [["salvar_card_planejamento", "_obrig_retrato", "_obrig_posicoes", "_obrig_antes", "_obrig_recusar", "_obrig_depois"]])).rows;
      const acl0 = await acl();
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG_SCP)).toBe(depois);
      await aplica(c, DOWN);
      expect(await md5Vivo(c, SIG_SCP)).toBe(MD5_SCP_ANTES);
      expect(await md5Vivo(c, "public._obrig_antes(uuid[])")).not.toBe(antesNovo);
      expect(await antes(c, [])).toEqual({});
      expect(await acl()).toEqual(acl0);
      await aplica(c, DOWN); // 2×
      expect(await md5Vivo(c, SIG_SCP)).toBe(MD5_SCP_ANTES);
      // sem a conferência, o Salvar com campo obrigatório vazio passa (a volta solta a trava)
      await prepararLoja(c, LOJA_NCM);
      const id = await criarCard(c);
      await salvarNucleo(c, id, { header: { nome: "sem a trava" } });
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG_SCP)).toBe(depois);
      expect(await md5Vivo(c, "public._obrig_antes(uuid[])")).toBe(antesNovo);
      await esperaRecusa(salvarNucleo(c, id, { header: { nome: "com a trava" } }), id, ["ncm_preenchido"]);
    });
  });

  it("guardas: texto estranho de salvar_card_planejamento recusa a ida (obrig995_fn) e o _down (obrig995_down), sem mudar nada", async () => {
    await withTx(async (c) => {
      await garante(c);
      const md5 = await md5Vivo(c, SIG_SCP);
      await c.query("SAVEPOINT g1");
      await c.query(`CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
        RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT '{}'::jsonb $f$`);
      const estranho = await md5Vivo(c, SIG_SCP);
      expect(estranho).not.toBe(md5);
      await expect(aplica(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig995_fn") });
      await expect(aplica(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig995_down") });
      expect(await md5Vivo(c, SIG_SCP)).toBe(estranho);
      await c.query("ROLLBACK TO SAVEPOINT g1");
      expect(await md5Vivo(c, SIG_SCP)).toBe(md5);
    });
  });

  it("_down_drop: recusa enquanto salvar_card_planejamento (texto novo) citar as funções; depois do _down apaga as 5 (2× = no-op); a 994000 só sai depois, e a ida volta do zero", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem5500(c); // com a 995500 por cima, os 5 wrappers dela também citam as funções (o _down_drop recusaria mesmo depois do _down da 995000): aqui só a 995000
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig995_down_drop") });
      for (const sig of HELPERS) expect(await existe(c, sig), sig).toBe(true);
      await aplica(c, DOWN);
      await aplica(c, DROP);
      for (const sig of HELPERS) expect(await existe(c, sig), sig).toBe(false);
      await aplica(c, DROP); // 2×
      expect(await md5Vivo(c, SIG_SCP)).toBe(MD5_SCP_ANTES);
      await aplica(c, MIG); // do zero
      for (const sig of HELPERS) expect(await existe(c, sig), sig).toBe(true);
    });
  });

  it("harness: dropObrigSePreciso aplica o _down ANTES do _down_drop (M-3) e deixa a fila toda desfeita em LIFO", async () => {
    await withTx(async (c) => {
      await garante(c);
      await dropObrigSePreciso(c);
      for (const sig of HELPERS) expect(await existe(c, sig), sig).toBe(false);
      expect(await existe(c, "public._obrig_exigidos(uuid,boolean,text)")).toBe(false);
      expect(await md5Vivo(c, SIG_SCP)).toBe(MD5_SCP_ANTES);
    });
  });

  it("arquivos: 1 BEGIN/COMMIT, nenhum \\i, ERRCODE P0001, e toda mensagem de RAISE é ASCII (salvo as que o Salvar já tinha antes)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const antigo = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_SCP])).s;
      for (const rel of [MIG, DOWN, DROP]) {
        const txt = ler(rel);
        expect((txt.match(/^BEGIN;$/gm) ?? []).length, rel).toBe(1);
        expect((txt.match(/^COMMIT;$/gm) ?? []).length, rel).toBe(1);
        expect(txt, rel).not.toMatch(/^\s*\\i\s/m);
        for (const m of txt.matchAll(/RAISE EXCEPTION '([^']*)'/g)) {
          if (!/^[\x20-\x7E]*$/.test(m[1])) expect(antigo, `${rel}: mensagem fora do ASCII que o Salvar não tinha: ${m[1]}`).toContain(m[1]);
        }
      }
      // os comentários das funções (os `_down_drop` varrem o texto): nenhum nome com sublinhado (função, tabela, coluna) nos 5 helpers nem nas 2 linhas novas do Salvar
      const comentarios = (src: string): string[] => src.split("\n").flatMap((l) => (l.includes("--") ? [l.slice(l.indexOf("--") + 2)] : []));
      const novosDoSalvar = comentarios(antigo).filter((l) => l.includes("[campos obrigatorios]"));
      expect(novosDoSalvar).toHaveLength(2);
      for (const l of novosDoSalvar) expect(l, `comentário do Salvar: ${l}`).not.toMatch(/\b[a-z][a-z0-9]*_[a-z0-9_]+\b/);
      for (const sig of HELPERS) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        for (const l of comentarios(src)) expect(l, `${sig}: comentário cita nome: ${l}`).not.toMatch(/\b[a-z][a-z0-9]*_[a-z0-9_]+\b/);
      }
      // os 5 helpers novos: só P0001 (nunca P0409) e só ASCII nas mensagens
      for (const sig of HELPERS) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        for (const m of src.matchAll(/ERRCODE\s*=\s*'([A-Z0-9]+)'/g)) expect(m[1], sig).toBe("P0001");
        for (const m of src.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], sig).toMatch(/^[\x20-\x7E]*$/);
      }
    });
  });
});
