/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 7: ANTI-DRIFT entre a biblioteca do cliente (`src/lib/obrigatorios/*`) e o banco local.
 * O cliente espelha o banco em: o catálogo (`_obrig_catalogo`, `_obrig_unidades`, `_obrig_na_comprado`), a POSIÇÃO do card (`_obrig_posicoes`, `_kanban_status_gate`),
 * as faltas do ENVIO (`_obrig_faltas_envio`) e a resposta do ARRASTAR (`kanban_mover`). Se um lado mudar sem o outro, este teste quebra.
 *
 * Só LEITURA e transações revertidas (`withTx` = BEGIN…ROLLBACK), SÓ a cópia local; NENHUM DDL (nada de `aplicarArquivo`/`garante`): se a fila de migrations 994000…998700
 * não está viva na cópia, o teste PARA com a mensagem dizendo qual falta (não aplica nada). Cada cena monta a loja com `prepararLoja` (a mesma do `obrig-saida.test.ts`),
 * lê do banco a config e as condições do card e alimenta as funções do cliente com isso — então a comparação é a mesma que a tela faria com os dados do servidor.
 *
 * Fluxo: desenho_tecnico (a), em_negociacao (b), em_modelagem (c), em_pilotagem (d), aprovado (e). Coluna AUTOMÁTICA = tem o requisito `ordem_criacao_enviada`; MANUAL = sem requisito.
 * O NCM é o campo exigido (a partir de `c`, salvo indicação). Referência dos casos: `tests/integration/obrig-saida.test.ts` (o dono do comportamento do banco).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { FLUXO, OBRIG_FILA, T, U_COMUM, U_SUPER, criarCard, entraComo, obrigViva, prepararLoja, rpc, type OpcoesLoja } from "./obrig-helpers";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO, OBRIG_UNIDADES } from "../../src/lib/obrigatorios/catalogo";
import { exigidosNaPosicao, faltasDoEnvio, fluxoDaOrigem, lerObrigConfig, type ObrigConfig } from "../../src/lib/obrigatorios/regra";
import { destinoDropComObrig, moverDiretoPermitido, posicaoEnvioParaObrig, posicaoParaObrig, type ModeloObrig } from "../../src/lib/obrigatorios/saida-kanban";
import { CONDICAO_BY_KEY } from "../../src/lib/kanban-condicoes";
import { entradaParaDerivacao, lerKanbanAutoConfig, type KanbanAutoConfig } from "../../src/lib/kanban-auto";

const RODA = hasDb && ehBancoLocal();
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
const REQ = "ordem_criacao_enviada";
const OBR = "ncm_preenchido";
const NCM1 = "61044300";

// ───────────────────────── infraestrutura (só leitura; os INSERT/UPDATE são do palco, dentro da txn revertida) ─────────────────────────
/** A fila inteira tem de estar viva: este teste NÃO aplica migration (nada de DDL). */
async function exigeFila(c: Client): Promise<void> {
  for (const e of OBRIG_FILA) {
    if (!(await obrigViva(c, e))) throw new Error(`pré-requisito: a migration ${e.id} não está viva na cópia local (este teste não aplica nada; suba a fila 994000…999000 na cópia)`);
  }
}
/** Coluna AUTOMÁTICA = a que está em `auto`. O resto do fluxo é MANUAL (sem requisito). */
function lojaK(auto: readonly string[], o: { ncm?: string | null; fluxo?: readonly string[]; colunasComprado?: Record<string, string>; kanbanAuto?: boolean } = {}): OpcoesLoja {
  return {
    permitidos: [OBR],
    colunas: o.ncm === null ? {} : { [OBR]: o.ncm ?? sc },
    colunasComprado: o.colunasComprado,
    fluxo: o.fluxo ?? FLUXO5,
    kanbanAuto: o.kanbanAuto ?? true,
    requisitos: Object.fromEntries(auto.map((k) => [k, [REQ]])),
  };
}
const manuais = (...m: string[]): string[] => FLUXO5.filter((k) => !m.includes(k));
async function cena(c: Client, loja: OpcoesLoja): Promise<void> {
  await exigeFila(c);
  await prepararLoja(c, loja);
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
}
interface CardSpec { status: string | null; ncm?: string | null; ordem?: boolean; origem?: "interno" | "revenda" | "importado"; planejamentoReprovado?: boolean; lancado?: boolean }
/** Card "antigo" da Loja Teste (sem marcador de criação), fora da fila do kanban. */
async function card(c: Client, s: CardSpec): Promise<string> {
  await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
  try {
    return await criarCard(c, {
      autor: null, status: s.status, origem: s.origem, ordemEnviada: s.ordem,
      campos: { ...(s.ncm ? { ncm: s.ncm } : {}), ...(s.planejamentoReprovado ? { status_planejamento: "reprovado" } : {}), ...(s.lancado ? { lancado: true } : {}) },
    });
  } finally {
    await c.query("SELECT set_config('app.kanban_sistema', '', true)");
  }
}

/** Tudo o que o cliente precisa para julgar o card, LIDO DO BANCO (config da loja, nível 1 e 2 dos obrigatórios, condições do card). */
interface Leitura { modelo: ModeloObrig; cfg: KanbanAutoConfig; obrig: ObrigConfig; cond: Record<string, boolean>; fluxoCard: string[] }
async function ler(c: Client, id: string): Promise<Leitura> {
  const tc = (await um<{ j: unknown }>(c, "SELECT to_jsonb(t) AS j FROM public.tenant_config t WHERE t.tenant_id = $1", [T])).j;
  const perm = (await c.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0]?.campos ?? [];
  const m = await um<{ origem: string | null; status_desenvolvimento: string | null; status_planejamento: string | null; ordem_criacao_enviada: boolean | null; lancado: boolean | null }>(
    c, "SELECT origem, status_desenvolvimento, status_planejamento, ordem_criacao_enviada, lancado FROM public.modelos WHERE id = $1", [id]);
  const condRaw = (await um<{ j: Record<string, unknown> | null }>(c, "SELECT public._avaliar_condicoes_kanban_core($1, ARRAY[$2]::uuid[]) -> $2::text AS j", [T, id])).j ?? {};
  const cond: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(condRaw)) cond[k] = v === true;
  const cfg = lerKanbanAutoConfig(tc);
  const obrig = lerObrigConfig(tc, perm);
  return { modelo: m, cfg, obrig, cond, fluxoCard: entradaParaDerivacao(m, cfg, cond).fluxo };
}
const posDb = async (c: Client, id: string): Promise<string | null> => (await um<{ p: string | null }>(c, "SELECT public._obrig_posicoes($1, ARRAY[$2]::uuid[]) ->> $2::text AS p", [T, id])).p;
const gateDb = async (c: Client, id: string): Promise<string | null> =>
  (await um<{ g: string | null }>(c, "SELECT public._kanban_status_gate($1, $2, (SELECT status_desenvolvimento FROM public.modelos WHERE id = $2)) AS g", [T, id])).g;
const faltasEnvioDb = async (c: Client, id: string): Promise<string[]> => (await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1, $2) AS f", [T, id])).f;
type Mov = { acao: string; status: string; faltando: string[]; rev: number };
const moverDb = (c: Client, id: string, para: string): Promise<Mov> => rpc(c, "public.kanban_mover($1::uuid, $2::text)", [id, para], "comum");

// ───────────────────────── 1) o catálogo ─────────────────────────
describe.skipIf(!RODA)("obrig-anti-drift — o catálogo do cliente é o do banco", () => {
  it("catalogo: _obrig_catalogo() = as chaves de OBRIG_CAMPOS, na mesma ORDEM", async () => {
    await withTx(async (c) => {
      const banco = (await um<{ k: string[] }>(c, "SELECT public._obrig_catalogo() AS k")).k;
      expect(OBRIG_CAMPOS.map((x) => x.key)).toEqual(banco);
    });
  });

  it("unidades: _obrig_unidades() = OBRIG_UNIDADES (mesmas unidades, mesmas condições, mesma ordem das condições)", async () => {
    await withTx(async (c) => {
      const banco = (await um<{ u: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS u")).u;
      expect(JSON.parse(JSON.stringify(OBRIG_UNIDADES))).toEqual(banco);
    });
  });

  it("na_comprado: _obrig_na_comprado() = OBRIG_NA_COMPRADO (as mesmas chaves; a ordem não importa)", async () => {
    await withTx(async (c) => {
      const banco = (await um<{ k: string[] }>(c, "SELECT public._obrig_na_comprado() AS k")).k;
      expect([...OBRIG_NA_COMPRADO].sort()).toEqual([...banco].sort());
    });
  });

  // As 4 da Integração (migration 20261231999600) são condições SÓ da lista de obrigatórios: NÃO são requisito de coluna do kanban (não entram no seletor de requisitos nem em `CONDICOES`).
  // A lista é EXPLÍCITA (uma 5ª chave fora do kanban precisa ser posta aqui de propósito); o teste confere também que nenhuma delas vazou para o catálogo do kanban.
  const ISENTAS_DO_KANBAN = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];

  it("condicoes: toda chave do catálogo é uma condição do kanban de módulo planejamento ou desenvolvimento (salvo as 4 isentas da Integração); toda condição citada em _obrig_unidades() existe no kanban (idem)", async () => {
    await withTx(async (c) => {
      for (const { key } of OBRIG_CAMPOS) {
        const cond = CONDICAO_BY_KEY.get(key);
        if (ISENTAS_DO_KANBAN.includes(key)) {
          expect(cond, `a chave ${key} (da Integração) NÃO está em CONDICOES`).toBeUndefined();
          continue;
        }
        expect(cond, `a chave ${key} do catálogo está em CONDICOES`).toBeDefined();
        expect(["planejamento", "desenvolvimento"], `o módulo de ${key}`).toContain(cond?.modulo);
      }
      expect(OBRIG_CAMPOS.filter((x) => ISENTAS_DO_KANBAN.includes(x.key)).map((x) => x.key), "as 4 isentas estão no catálogo, no fim").toEqual(ISENTAS_DO_KANBAN);
      const unidades = (await um<{ u: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS u")).u;
      const citadas = new Set(Object.values(unidades).flat());
      for (const k of citadas) {
        if (ISENTAS_DO_KANBAN.includes(k)) continue;
        expect(CONDICAO_BY_KEY.has(k), `a condição ${k} citada em _obrig_unidades() existe em CONDICOES`).toBe(true);
      }
    });
  });
});

// ───────────────────────── 2) a POSIÇÃO do card (e o envio) ─────────────────────────
interface CasoPosicao {
  nome: string;
  loja: OpcoesLoja;
  card: CardSpec;
  /** a posição que o card TEM de ter (o literal que o dono do banco fixa) */
  pos: string | null;
  /** `true`: a posição = `_kanban_status_gate`; `false`: a posição DIFERE do gate de propósito (card fixado a mão); `null`: não se compara com o gate */
  gateIgual: boolean | null;
  /** a posição do ENVIO (padrão: a mesma `pos`) */
  posEnvio?: string | null;
  /** as faltas que o ENVIO vê (padrão: não se fixa o literal, só a igualdade com o banco) */
  faltasEnvio?: string[];
  /** ajuste extra do palco (ex.: o fluxo do comprado) */
  extra?: (c: Client) => Promise<void>;
}
const comRevendaRequisitos = (c: Client): Promise<unknown> =>
  semJwt(c, async () => {
    await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
    await c.query("UPDATE public.tenant_config SET revenda_kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(Object.fromEntries(FLUXO5.map((k) => [k, [REQ]])))]);
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  });

const CASOS_POSICAO: CasoPosicao[] = [
  { nome: "parado_no_teto: c exige o NCM e está vazio, card em c", loja: lojaK(FLUXO5), card: { status: sc }, pos: sc, gateIgual: true, faltasEnvio: [OBR] },
  { nome: "parado_antes_do_teto: card em a, NCM vazio: a derivação o leva ao teto (c)", loja: lojaK(FLUXO5), card: { status: sa }, pos: sc, gateIgual: true, faltasEnvio: [OBR] },
  { nome: "parado_antes_de_teto_manual (R6): c manual e exigida: o card para na última AUTOMÁTICA antes dela (b) e nunca em c", loja: lojaK(manuais(sc)), card: { status: sa }, pos: sb, gateIgual: true, faltasEnvio: [] },
  { nome: "ja_adiante: card em e com NCM vazio, a derivada não o recua", loja: lojaK(FLUXO5), card: { status: se }, pos: se, gateIgual: true, faltasEnvio: [OBR] },
  { nome: "completo: card em a com NCM, vai ao fim (e)", loja: lojaK(FLUXO5), card: { status: sa, ncm: NCM1 }, pos: se, gateIgual: true, faltasEnvio: [] },
  {
    nome: "fixado_manual APERTA: c, d, e manuais, NCM a partir de c, card fixado em d com NCM vazio: a posição é a coluna gravada (d), não a derivada (b)",
    loja: lojaK(manuais(sc, sd, se)), card: { status: sd }, pos: sd, gateIgual: false, posEnvio: sd, faltasEnvio: [OBR],
  },
  {
    nome: "fixado_manual AFROUXA: a e b manuais, NCM a partir de d, card fixado em b com NCM vazio: a posição é b; só o ENVIO julga pela mais adiantada (o gate d)",
    loja: lojaK(manuais(sa, sb), { ncm: sd }), card: { status: sb }, pos: sb, gateIgual: false, posEnvio: sd, faltasEnvio: [OBR],
  },
  { nome: "reprovado no Desenvolvimento: sem posição, nada exigido", loja: lojaK(FLUXO5, { fluxo: FLUXO }), card: { status: "reprovado" }, pos: null, gateIgual: null, posEnvio: null, faltasEnvio: [] },
  { nome: "reprovado no Planejamento: sem posição, nada exigido", loja: lojaK(FLUXO5), card: { status: sc, planejamentoReprovado: true }, pos: null, gateIgual: null, posEnvio: null, faltasEnvio: [] },
  {
    nome: "sem_ordem: fora do kanban = sem posição; o ENVIO julga pela coluna gravada (c: NCM exigido e vazio)",
    loja: lojaK(FLUXO5), card: { status: sc, ordem: false }, pos: null, gateIgual: null, posEnvio: sc, faltasEnvio: [OBR],
  },
  { nome: "chave do kanban desligada: a posição é a coluna gravada", loja: lojaK(FLUXO5, { kanbanAuto: false }), card: { status: sd }, pos: sd, gateIgual: true, faltasEnvio: [OBR] },
  // Task 9 (minor m4 da Task 7): as 3 cenas que a tela de envio também precisa ver igual ao banco.
  { nome: "lancado: card já lançado (fora do kanban) com NCM vazio: a posição e as faltas do envio = as do banco", loja: lojaK(FLUXO5), card: { status: sc, lancado: true }, pos: sc, gateIgual: null, faltasEnvio: [OBR] },
  { nome: "loja sem a regra ligada (lista do nível 1 vazia): nada exigido, nada falta no envio", loja: { ...lojaK(FLUXO5), permitidos: [], colunas: {} }, card: { status: sc }, pos: se, gateIgual: true, faltasEnvio: [] },
  { nome: "exige_envio desligado: a posição segue (NCM exigido em c, vazio), mas o ENVIO não confere", loja: { ...lojaK(FLUXO5), exigeEnvio: false }, card: { status: sc }, pos: sc, gateIgual: true, faltasEnvio: [] },
  {
    nome: "comprado: o teto vale pelo fluxo de comprados (NCM exigido em c só para PA)",
    loja: lojaK(FLUXO5, { ncm: null, colunasComprado: { [OBR]: sc } }), card: { status: sa, origem: "revenda" }, pos: sc, gateIgual: true, faltasEnvio: [OBR], extra: comRevendaRequisitos,
  },
];

describe.skipIf(!RODA)("obrig-anti-drift — posicao_cliente_igual_banco", () => {
  for (const caso of CASOS_POSICAO) {
    it(`posicao_cliente_igual_banco: ${caso.nome}`, async () => {
      await withTx(async (c) => {
        await cena(c, caso.loja);
        if (caso.extra) await caso.extra(c);
        const id = await card(c, caso.card);
        const l = await ler(c, id);
        if (caso.card.lancado) expect(l.modelo.lancado, "o card do caso está de fato lançado").toBe(true);

        // a posição de ANTES: o cliente = _obrig_posicoes (e = o literal que o dono do banco fixa)
        const pos = posicaoParaObrig(l.modelo, l.cfg, l.obrig, l.cond);
        expect(pos, "o cliente = _obrig_posicoes").toBe(await posDb(c, id));
        expect(pos, "e o literal do caso").toBe(caso.pos);

        // contra o gate do kanban: igual, salvo o card sem Ordem e o fixado em coluna manual (que valem pela coluna em que ESTÃO)
        if (caso.gateIgual !== null) {
          const gate = await gateDb(c, id);
          if (caso.gateIgual) expect(pos, "a posição = _kanban_status_gate").toBe(gate);
          else expect(pos, "a posição DIFERE do gate (card fixado a mão)").not.toBe(gate);
        }

        // o ENVIO: a posição do cliente e as faltas dele = _obrig_faltas_envio
        const posEnvio = posicaoEnvioParaObrig(l.modelo, l.cfg, l.obrig, l.cond);
        expect(posEnvio, "a posição do envio").toBe(caso.posEnvio === undefined ? caso.pos : caso.posEnvio);
        const exigidos = exigidosNaPosicao(l.obrig, fluxoDaOrigem(l.modelo.origem), l.fluxoCard, posEnvio);
        const faltasCliente = faltasDoEnvio(l.obrig, exigidos, l.cond);
        const faltasBanco = await faltasEnvioDb(c, id);
        expect(faltasCliente, "as faltas do envio: o cliente = _obrig_faltas_envio").toEqual(faltasBanco);
        if (caso.faltasEnvio) expect(faltasBanco, "e o literal do caso").toEqual(caso.faltasEnvio);
      });
    });
  }
});

// ───────────────────────── 3) ARRASTAR: destinoDropComObrig = kanban_mover ─────────────────────────
interface CasoMover { nome: string; loja: OpcoesLoja; card: CardSpec; destinos: string[]; esperado?: Record<string, { acao: string; status: string }> }
const CASOS_MOVER: CasoMover[] = [
  {
    nome: "mover_auto_alem_do_limite: d e e AUTOMÁTICAS, card parado em c com NCM vazio: além do teto = bloquear_obrigatorio (não bloquear_ja_cumprida)",
    loja: lojaK(FLUXO5), card: { status: sc }, destinos: [sd, se, sb, sa],
    esperado: { [sd]: { acao: "bloquear_obrigatorio", status: sc }, [se]: { acao: "bloquear_obrigatorio", status: sc } },
  },
  {
    nome: "soltar_vai_ate_o_limite: b manual, card fixado em b com NCM vazio, arrastar a c solta e grava c (não e)",
    loja: lojaK(manuais(sb)), card: { status: sb }, destinos: [sc, sd, se, sa],
    esperado: { [sc]: { acao: "soltar", status: sc } },
  },
  {
    nome: "soltar_vai_ate_o_limite (completo): o mesmo gesto com o NCM leva a e",
    loja: lojaK(manuais(sb)), card: { status: sb, ncm: NCM1 }, destinos: [sc],
    esperado: { [sc]: { acao: "soltar", status: se } },
  },
  {
    nome: "soltar_no_teto_bloqueia (I-1): b manual e NCM a partir de b, card fixado em b: nenhum destino sai; nunca 'nada'",
    loja: lojaK(manuais(sb), { ncm: sb }), card: { status: sb }, destinos: [sa, sc, sd, se],
    esperado: { [sa]: { acao: "bloquear_obrigatorio", status: sb }, [sc]: { acao: "bloquear_obrigatorio", status: sb } },
  },
  {
    nome: "soltar_no_teto_bloqueia (I-1, fixado DEPOIS do teto): b e d manuais, teto b, card fixado em d",
    loja: lojaK(manuais(sb, sd), { ncm: sb }), card: { status: sd }, destinos: [sa, sc, sb],
    esperado: { [sa]: { acao: "bloquear_obrigatorio", status: sd }, [sc]: { acao: "bloquear_obrigatorio", status: sd }, [sb]: { acao: "fixar", status: sb } },
  },
  {
    nome: "mover_saindo_de_reprovado_ate_o_teto (I-A): fluxo com o Reprovado dentro: de reprovado, d bloqueia, c e b fixam",
    loja: lojaK(["desenho_tecnico", "aprovado"], { fluxo: FLUXO }), card: { status: "reprovado" }, destinos: [sd, sc, sb],
    esperado: { [sd]: { acao: "bloquear_obrigatorio", status: "reprovado" }, [sc]: { acao: "fixar", status: sc }, [sb]: { acao: "fixar", status: sb } },
  },
  {
    nome: "mover_saindo_de_reprovado (completo): com o NCM, d fixa",
    loja: lojaK(["desenho_tecnico", "aprovado"], { fluxo: FLUXO }), card: { status: "reprovado", ncm: NCM1 }, destinos: [sd],
    esperado: { [sd]: { acao: "fixar", status: sd } },
  },
  {
    nome: "auto_teto_em_coluna_manual_nao_fixa (R6): c manual e exigida, card em a: arrastar a c fixa em c; d bloqueia",
    loja: lojaK(manuais(sc)), card: { status: sa }, destinos: [sc, sd, se, sb],
    esperado: { [sc]: { acao: "fixar", status: sc }, [sd]: { acao: "bloquear_obrigatorio", status: sa } },
  },
  {
    nome: "soltar_antes_de_teto_manual (R6): b e d manuais, c automática, NCM a partir de d: card fixado em b, arrastar a c solta e grava c (não d)",
    loja: lojaK(manuais(sb, sd), { ncm: sd }), card: { status: sb }, destinos: [sc, sd, se],
    esperado: { [sc]: { acao: "soltar", status: sc } },
  },
  {
    nome: "soltar_antes_de_teto_manual (completo): com o NCM o mesmo gesto leva a e",
    loja: lojaK(manuais(sb, sd), { ncm: sd }), card: { status: sb, ncm: NCM1 }, destinos: [sc],
    esperado: { [sc]: { acao: "soltar", status: se } },
  },
  {
    nome: "para_tras_e_reprovado_livres: card em c: voltar a b e ir ao Reprovado gravam",
    loja: lojaK(["desenho_tecnico", "em_modelagem", "em_pilotagem", "aprovado"], { fluxo: FLUXO }), card: { status: sc }, destinos: [sb, "reprovado"],
    esperado: { [sb]: { acao: "fixar", status: sb }, reprovado: { acao: "fixar", status: "reprovado" } },
  },
];

describe.skipIf(!RODA)("obrig-anti-drift — destinoDropComObrig = a resposta de kanban_mover", () => {
  for (const caso of CASOS_MOVER) {
    it(`drop_cliente_igual_banco: ${caso.nome}`, async () => {
      await withTx(async (c) => {
        await cena(c, caso.loja);
        // um card NOVO por destino: o arrastar grava, e cada destino parte do mesmo estado
        for (const para of caso.destinos) {
          const id = await card(c, caso.card);
          const l = await ler(c, id);
          const cliente = destinoDropComObrig(l.modelo, l.cfg, l.obrig, l.cond, para);
          const banco = await moverDb(c, id, para);
          const rotulo = `${caso.card.status} → ${para}`;
          expect(cliente.acao, `acao (${rotulo})`).toBe(banco.acao);
          expect(cliente.status, `status (${rotulo})`).toBe(banco.status);
          if (banco.acao === "bloquear_obrigatorio") expect(cliente.faltando, `faltando (${rotulo})`).toEqual(banco.faltando);
          const esperado = caso.esperado?.[para];
          if (esperado) expect({ acao: banco.acao, status: banco.status }, `o literal do caso (${rotulo})`).toEqual(esperado);
        }
      });
    });
  }
});

// ───────────────────────── 4) gravação DIRETA (chave do kanban desligada): moverDiretoPermitido = o gatilho ─────────────────────────
describe.skipIf(!RODA)("obrig-anti-drift — moverDiretoPermitido = o gatilho da gravação direta do status", () => {
  it("direto_cliente_igual_banco: chave desligada, NCM exigido a partir de c, card em c com NCM vazio: d e e recusam (P0001 obrigatorios_faltando_mover); b, a e o Reprovado passam", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK([], { kanbanAuto: false, fluxo: FLUXO }));
      for (const para of [sd, se, sb, sa, "reprovado"]) {
        const id = await card(c, { status: sc });
        const l = await ler(c, id);
        const cliente = moverDiretoPermitido(l.modelo, l.cfg, l.obrig, l.cond, para);
        await entraComo(c, U_COMUM);
        await c.query("SAVEPOINT obrig_ad");
        let recusou: { code?: string; message?: string } | null = null;
        try {
          await c.query("SET LOCAL ROLE authenticated");
          await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [id, para]);
        } catch (e) {
          recusou = e as { code?: string; message?: string };
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT obrig_ad");
          await c.query("RELEASE SAVEPOINT obrig_ad");
          await c.query("RESET ROLE");
        }
        expect(cliente.ok, `o cliente para ${para}`).toBe(recusou === null);
        if (recusou) {
          expect(recusou.code).toBe("P0001");
          expect(recusou.message, `a recusa do banco para ${para}`).toBe(`obrigatorios_faltando_mover: ${id}=${(cliente as { faltam: string[] }).faltam.join(",")}`);
        }
      }
    });
  });
});
