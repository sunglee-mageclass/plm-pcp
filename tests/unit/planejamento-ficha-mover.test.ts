import { describe, it, expect } from "vitest";
import { derivarModelo, type KanbanAutoConfig, type ModeloKanban } from "@/lib/kanban-auto";
import { opcoesMoverAuto, planoMoverEtapa, proximaEtapa } from "@/components/planejamento/planejamento-detail/ficha/etapa-mover";

// F3.1 — "Mover para…" do selo com a chave LIGADA: a tabela única de arraste da F1 (destinoDrop) + os textos da
// F2 (notaMoverPara). O servidor (kanban_mover) é quem decide; isto é só a dica no menu.
const cfg = (over: Partial<KanbanAutoConfig> = {}): KanbanAutoConfig => ({
  kanban_automatico: true, status_kanban: null,
  kanban_requisitos: { em_pilotagem: ["data_lancamento_preenchida"], aprovado: ["data_aprovacao"] },
  kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {}, ...over,
});
const m = (status: string, origem = "interno"): ModeloKanban => ({ origem, status_desenvolvimento: status, ordem_criacao_enviada: true, lancado: false });
const por = (ops: ReturnType<typeof opcoesMoverAuto>, k: string) => ops.find((o) => o.key === k);

describe("opcoesMoverAuto", () => {
  it("card automático na entrada: manual fixa; automática além da derivada bloqueia com N dados", () => {
    const ops = opcoesMoverAuto({ modelo: m("em_modelagem"), statusEfetivo: "em_modelagem", cfg: cfg(), cond: {} });
    expect(por(ops, "em_modelagem")).toBeUndefined();
    expect(por(ops, "stand_by")).toMatchObject({ nota: "fixa aqui", bloqueada: false });
    expect(por(ops, "reprovado")).toMatchObject({ nota: "fixa aqui", bloqueada: false });
    expect(por(ops, "em_pilotagem")).toMatchObject({ nota: "falta 1 dado", bloqueada: true });
    expect(por(ops, "aprovado")).toMatchObject({ nota: "faltam 2 dados", bloqueada: true });
  });
  it("card fixado em coluna manual: a entrada solta o card", () => {
    const ops = opcoesMoverAuto({ modelo: m("stand_by"), statusEfetivo: "stand_by", cfg: cfg(), cond: {} });
    expect(por(ops, "stand_by")).toBeUndefined();
    expect(por(ops, "em_modelagem")).toMatchObject({ nota: "solta o card", bloqueada: false });
  });
  it("comprado: coluna fora do fluxo dele fica bloqueada", () => {
    const ops = opcoesMoverAuto({ modelo: m("em_modelagem", "revenda"), statusEfetivo: "em_modelagem", cfg: cfg({ revenda_kanban_colunas: ["em_modelagem", "aprovado"] }), cond: {} });
    expect(por(ops, "stand_by")).toMatchObject({ nota: "fora do fluxo", bloqueada: true });
  });
  // M6, fix round 1 — cada destino leva o MODO da coluna (reusado pelo ícone no menu, `ModoColunaBadge`).
  it("M6: cada opção leva o modo da coluna-destino (entrada/automática/manual/manual_sempre)", () => {
    const ops = opcoesMoverAuto({ modelo: m("em_modelagem"), statusEfetivo: "em_modelagem", cfg: cfg(), cond: {} });
    expect(por(ops, "em_pilotagem")).toMatchObject({ modo: "automatica" });
    expect(por(ops, "stand_by")).toMatchObject({ modo: "manual" });
    expect(por(ops, "reprovado")).toMatchObject({ modo: "manual_sempre" });
  });
});

describe("planoMoverEtapa (M5b, fix round 1 — decisão PURA extraída do useMoverEtapa)", () => {
  it("chave ligada: sempre chama a RPC (nenhum UPDATE local)", () => {
    const p = planoMoverEtapa({ modeloId: "m1", para: "aprovado", origem: "interno", cfg: cfg(), cond: {} });
    expect(p).toEqual({ tipo: "rpc", modeloId: "m1", para: "aprovado" });
  });
  it("chave desligada + bloqueado (podeEntrarHoje reprova): não grava nada", () => {
    const c = cfg({ kanban_automatico: false });
    const p = planoMoverEtapa({ modeloId: "m1", para: "em_pilotagem", origem: "interno", cfg: c, cond: {} });
    expect(p.tipo).toBe("bloqueado");
    if (p.tipo === "bloqueado") expect(p.faltando.map((f) => f.label)).toEqual(["Data de Lançamento (planejada) preenchida"]);
  });
  it("chave desligada + liberado: UPDATE manda SÓ { status_desenvolvimento } (nunca motivo_cancelamento)", () => {
    const c = cfg({ kanban_automatico: false });
    const p = planoMoverEtapa({ modeloId: "m1", para: "em_pilotagem", origem: "interno", cfg: c, cond: { data_lancamento_preenchida: true } });
    expect(p).toEqual({ tipo: "update", modeloId: "m1", payload: { status_desenvolvimento: "em_pilotagem" } });
    if (p.tipo === "update") expect(Object.keys(p.payload)).toEqual(["status_desenvolvimento"]);
  });
});

describe("proximaEtapa (\"Próxima: X — falta: Y\")", () => {
  it("1ª coluna automática que falha + os dados que faltam", () => {
    expect(proximaEtapa(derivarModelo(m("em_modelagem"), cfg(), {}), cfg())).toEqual({ coluna: "Em Pilotagem", falta: "Data de Lançamento (planejada) preenchida" });
    expect(proximaEtapa(derivarModelo(m("em_pilotagem"), cfg(), { data_lancamento_preenchida: true }), cfg())).toEqual({ coluna: "Aprovado", falta: "Data de Aprovação preenchida" });
  });
  it("nada quando fixado, sem derivação ou tudo cumprido", () => {
    expect(proximaEtapa(derivarModelo(m("stand_by"), cfg(), {}), cfg())).toBeNull();
    expect(proximaEtapa(null, cfg())).toBeNull();
    expect(proximaEtapa(derivarModelo(m("aprovado"), cfg(), { data_lancamento_preenchida: true, data_aprovacao: true }), cfg())).toBeNull();
  });
});

// Revisão final (Deploy E): o "falta:" da ficha usa o MESMO nome curto do selo do quadro, da faixa e do toast quando o que falta é o campo obrigatório que SEGURA o card.
describe("proximaEtapa × campos obrigatórios (nome curto do campo)", () => {
  const cfgObrig = () => cfg({ kanban_requisitos: { em_pilotagem: ["ncm_preenchido"], aprovado: ["data_aprovacao"] } });
  const lim = (faltam: string[]) => ({ limite: "em_pilotagem", faltam });
  it("proxima_etapa_nome_curto: com o limite do card o 'falta:' diz 'NCM' (não 'NCM preenchido')", () => {
    const d = derivarModelo(m("em_modelagem"), cfgObrig(), { ncm_preenchido: false });
    expect(d.faltando).toEqual(["ncm_preenchido"]);
    expect(proximaEtapa(d, cfgObrig(), lim(["ncm_preenchido"]))).toEqual({ coluna: "Em Pilotagem", falta: "NCM" });
    // sem o limite (config dos obrigatórios não pronta, ou chamada antiga) vale o rótulo do catálogo do kanban, como antes
    expect(proximaEtapa(d, cfgObrig())).toEqual({ coluna: "Em Pilotagem", falta: "NCM preenchido" });
    expect(proximaEtapa(d, cfgObrig(), null)).toEqual({ coluna: "Em Pilotagem", falta: "NCM preenchido" });
  });
  it("falta de REQUISITO nunca troca de rótulo, mesmo com o limite: só o que é a lista do limite fica curto", () => {
    const d = derivarModelo(m("em_modelagem"), cfg(), {});
    expect(d.faltando).toEqual(["data_lancamento_preenchida"]);
    expect(proximaEtapa(d, cfg(), lim(["ncm_preenchido"]))).toEqual({ coluna: "Em Pilotagem", falta: "Data de Lançamento (planejada) preenchida" });
    expect(proximaEtapa(d, cfg(), { limite: null, faltam: [] })).toEqual({ coluna: "Em Pilotagem", falta: "Data de Lançamento (planejada) preenchida" });
  });
});
