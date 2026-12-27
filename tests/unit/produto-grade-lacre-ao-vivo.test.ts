// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- mocks do banco/DOM nos testes (mesmo padrão do harness da grade) */
// Lacrado × Lista tipo Excel, grade da REVENDA (revisão da Task 7: I1 + M3).
//  I1: o lacre chega AO VIVO (outra pessoa fechou o produto) enquanto esta lista tem a grade da revenda digitada e NÃO salva. As células já
//      travaram; sem conserto o rascunho ficava preso ("Salvar (N)" + banner + recolher bloqueado) e só saía descartando a lista inteira.
//      Agora: descarta SÓ o rascunho da grade daquela linha (as outras linhas e os outros campos da MESMA linha ficam), tira o "Salvar (N)"/banner/selo,
//      avisa UMA vez (com quem fechou) e reabrir NÃO ressuscita o que foi digitado.
//  M3: a recusa do banco por lacre (42501 `lacrado_grade_travada` etc.) manda a lista reler o lacre (`["modelos-planejamento"]`).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act } from "react";
import {
  botaoSalvar,
  celula,
  clicar,
  digitar,
  estado,
  flush,
  linhaDe,
  mod,
  montar,
  resetar,
  rpc,
  salvar,
  selos,
  toast,
  type Montado,
} from "./produto-grade-harness";
import { invalidarListaSeLacrado } from "@/lib/produto-grade/salvar";
import { textoDesfeitoPeloLacre } from "@/lib/lacrado";

beforeEach(() => resetar());

const TAMANHOS = ["34|PPP", "36|PP", "38|P", "M", "42"];

/** Duas revendas (M1, M3) com 2 cores × 2 tamanhos cada + 1 produto interno (M2). */
function revendas() {
  estado.todasPermissoes = true;
  estado.modelos = [
    mod("M1", { origem: "revenda", rev: 5 }),
    mod("M2"),
    mod("M3", { origem: "revenda", rev: 7 }),
  ];
  estado.extra.tenant_config = [{ tenant_id: "tenant1", tamanhos_grade: TAMANHOS }];
  // E2: a cor TOCADA tem de seguir a proporção do produto — cada produto tem a proporção em que a edição do teste cai (M1: PP 99 + P 4; M3: PP 2 + P 77).
  const produto = (modelo_id: string, id: string, grade_proporcao: Record<string, number>) => ({
    modelo_id,
    id,
    grade_proporcao,
    variantes: [
      { ordem: 1, cor: { nome: "Branco" }, apelido: null },
      { ordem: 2, cor: { nome: "Azul" }, apelido: { nome: "Mar" } },
    ],
  });
  estado.extra.produtos_acabados = [
    produto("M1", "pa1", { "36|PP": 99, "38|P": 4 }),
    produto("M3", "pa3", { "36|PP": 2, "38|P": 77 }),
  ];
  const grade = (modelo_id: string) => [
    { modelo_id, variante_numero: 1, grades: { "36|PP": 6, "38|P": 4 }, grade_total: 10 },
    { modelo_id, variante_numero: 2, grades: { "36|PP": 2 }, grade_total: 2 },
  ];
  estado.extra.modelo_grades = [...grade("M1"), ...grade("M3")];
}

const abrir = async (c: HTMLElement, id: string) => {
  await clicar(linhaDe(c, id).querySelector("[data-expandir-grade]"));
  await flush();
};
const expandidaDe = (id: string) =>
  document.querySelector(`tr[data-grade-expandida-de="${id}"]`) as HTMLElement;
/** A célula (a matriz mobile repete o input, escondida por CSS: vale a 1ª). */
const cel = (id: string, num: number, t: string) =>
  expandidaDe(id).querySelector(`input[data-qtd-celula="${num}:${t}"]`) as HTMLInputElement | null;
/** O número mostrado quando a célula está travada (texto, não campo). */
const qtdTravada = (id: string, num: number, t: string) =>
  expandidaDe(id).querySelector(`[data-qtd="${num}:${t}"]`)?.textContent ?? null;
const chamadasGrade = () => rpc.mock.calls.filter(([n]) => n === "salvar_grade_revenda");
const chevron = (c: HTMLElement, id: string) =>
  linhaDe(c, id).querySelector("[data-expandir-grade]") as HTMLButtonElement;
const nomeBotaoSalvar = () => botaoSalvar(document.body)?.textContent ?? null;

/** Outra pessoa fecha o produto e a lista relê (o realtime invalida `["modelos-planejamento"]`). */
async function lacrar(t: Montado, id: string, por: string | null = "Bia") {
  const m = estado.modelos.find((x) => x.id === id)!;
  Object.assign(m, { lacrado: true, lacrado_em: "2026-12-19T15:00:00.000Z", lacrado_por_nome: por });
  await act(async () => {
    await t.qc.refetchQueries({ queryKey: ["modelos-planejamento", "grade"] });
  });
  await flush();
}
async function reabrir(t: Montado, id: string) {
  const m = estado.modelos.find((x) => x.id === id)!;
  Object.assign(m, { lacrado: false, lacrado_em: null, lacrado_por_nome: null });
  await act(async () => {
    await t.qc.refetchQueries({ queryKey: ["modelos-planejamento", "grade"] });
  });
  await flush();
}

describe("I1 — o lacre chega ao vivo com a grade da revenda SUJA na lista", () => {
  it("descarta o rascunho da grade, tira 'Salvar (N)'/banner/selo, libera o recolher e avisa uma vez com o nome de quem fechou", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    expect(selos(t.container)).toBe(1);
    expect(nomeBotaoSalvar()).toMatch(/^Salvar \(1\)/);
    expect(expandidaDe("M1").querySelector("[data-testid=grade-nao-salva]")).not.toBeNull();
    expect(chevron(t.container, "M1").disabled).toBe(true);

    await lacrar(t, "M1", "Bia");

    // travou e voltou ao servidor (não mostra o 99 digitado)
    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    // nada de rascunho preso
    expect(selos(t.container)).toBe(0);
    expect(botaoSalvar(document.body)).toBeUndefined();
    expect(expandidaDe("M1").querySelector("[data-testid=grade-nao-salva]")).toBeNull();
    expect(chevron(t.container, "M1").disabled).toBe(false);
    // 1 aviso só, com o nome
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(String(toast.warning.mock.calls[0][0])).toContain("Bia");
    expect(String(toast.warning.mock.calls[0][0])).toContain("Modelo M1");
    // nada foi gravado
    expect(chamadasGrade()).toHaveLength(0);
    // outra releitura com o lacre ainda ligado NÃO repete o aviso
    await act(async () => {
      await t.qc.refetchQueries({ queryKey: ["modelos-planejamento", "grade"] });
    });
    await flush();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    await t.desmontar();
  });

  it("reabrir o produto NÃO ressuscita o que foi digitado: as células voltam editáveis com o valor do servidor", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await lacrar(t, "M1");
    await reabrir(t, "M1");

    expect(cel("M1", 1, "36|PP")!.value).toBe("6");
    expect(cel("M1", 1, "36|PP")!.hasAttribute("data-editada")).toBe(false);
    expect(selos(t.container)).toBe(0);
    expect(botaoSalvar(document.body)).toBeUndefined();
    expect(toast.warning).toHaveBeenCalledTimes(1); // só o do lacre
    await t.desmontar();
  });

  it("duas linhas sujas e só uma lacrada: só o rascunho DA GRADE da lacrada some; a outra linha e o nome da própria linha ficam", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await abrir(t.container, "M3");
    await digitar(celula(t.container, "Nome de Modelo M1"), "Nome novo do M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await digitar(cel("M3", 2, "38|P")!, "77");
    expect(nomeBotaoSalvar()).toMatch(/^Salvar \(3\)/); // nome do M1 + grade do M1 + grade do M3

    await lacrar(t, "M1", "Bia");

    expect(nomeBotaoSalvar()).toMatch(/^Salvar \(2\)/); // sobraram o nome do M1 e a grade do M3
    // M1: grade voltou ao servidor, mas o nome digitado continua
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(celula(t.container, "Nome de Modelo M1").value).toBe("Nome novo do M1");
    expect(selos(t.container)).toBe(2); // M1 (nome) e M3 (grade)
    // M3: a célula digitada continua editada e editável
    expect(cel("M3", 2, "38|P")!.value).toBe("77");
    expect(cel("M3", 2, "38|P")!.hasAttribute("data-editada")).toBe(true);
    expect(chevron(t.container, "M3").disabled).toBe(true);
    // o aviso fala só do M1
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(String(toast.warning.mock.calls[0][0])).toContain("Modelo M1");
    expect(String(toast.warning.mock.calls[0][0])).not.toContain("Modelo M3");

    // e o Salvar leva o que sobrou: o nome do M1 e a grade do M3 (a grade do M1 NÃO vai)
    await salvar();
    expect(chamadasGrade()).toHaveLength(1);
    expect((chamadasGrade()[0][1] as any)._modelo_id).toBe("M3");
    await t.desmontar();
  });

  it("o lacre chega numa linha LIMPA: nada para descartar, nenhum aviso", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    expect(cel("M1", 1, "36|PP")).not.toBeNull();
    await lacrar(t, "M1");
    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(toast.warning).not.toHaveBeenCalled();
    await t.desmontar();
  });

  it("lacrado antigo (sem nome de quem fechou): descarta e avisa sem inventar nome", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await lacrar(t, "M1", null);
    expect(selos(t.container)).toBe(0);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(String(toast.warning.mock.calls[0][0])).not.toMatch(/por\s*(null|undefined)/);
    await t.desmontar();
  });
});

describe("M3 — a recusa do banco por lacre manda a lista reler o lacre", () => {
  it("42501 lacrado_grade_travada no Salvar: invalida `['modelos-planejamento']`, a lista passa a mostrar a grade travada e as outras linhas salvam", async () => {
    revendas();
    // a lista NÃO sabe do lacre (aba velha): o banco recusa
    rpc.mockImplementation(async (nome: string, args: any) => {
      if (nome === "salvar_grade_revenda" && args._modelo_id === "M1")
        return { data: null, error: { code: "42501", message: "lacrado_grade_travada", details: "Bia" } };
      return { data: null, error: null };
    });
    const t = await montar();
    const invalida = vi.spyOn(t.qc, "invalidateQueries");
    await abrir(t.container, "M1");
    await abrir(t.container, "M3");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await digitar(cel("M3", 2, "38|P")!, "77");
    // enquanto isso, no servidor o produto foi fechado
    Object.assign(estado.modelos.find((x) => x.id === "M1")!, {
      lacrado: true,
      lacrado_em: "2026-12-19T15:00:00.000Z",
      lacrado_por_nome: "Bia",
    });

    await salvar();

    // a recusa do lacre pede a releitura do prefixo (sem `exact`: cobre a lista, os cards e a grade)
    expect(invalida).toHaveBeenCalledWith({ queryKey: ["modelos-planejamento"] });
    // a grade do M1 foi tentada e recusada; a do M3 (outra linha) salvou
    expect(chamadasGrade().map(([, a]) => (a as any)._modelo_id).sort()).toEqual(["M1", "M3"]);
    // a lista releu o lacre: a grade do M1 aparece travada, o rascunho dela saiu e a pessoa foi avisada (resultado parcial: 1 salvou, 1 não)
    await flush(100);
    const avisos = toast.warning.mock.calls.map(([t]) => String(t));
    expect(avisos.some((t) => t.includes("Modelo M1") && t.includes("lacrado por Bia"))).toBe(true);
    expect(avisos.some((t) => /1 produto salvo; 1 não salvou/.test(t))).toBe(true);
    // O resumo do Salvar não manda olhar o "aviso vermelho" (que já saiu com o descarte): diz que fechou e que a grade voltou ao valor salvo.
    const resumo = toast.warning.mock.calls.find(([t]) => /1 produto salvo; 1 não salvou/.test(String(t)))!;
    const detalhe = String((resumo[1] as any)?.description ?? "");
    expect(detalhe).toMatch(/fechado \(lacrado\)/);
    expect(detalhe).toContain("Modelo M1");
    expect(detalhe).toMatch(/voltou ao valor salvo/);
    expect(detalhe).not.toMatch(/aviso vermelho/);
    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(selos(t.container)).toBe(0);
    await t.desmontar();
  });

  it("lote misto: M1 recusado pelo LACRE e M3 recusado por OUTRO motivo — cada um com o seu texto; só o do M3 manda olhar a linha", async () => {
    revendas();
    estado.modelos.find((x) => x.id === "M3")!.ref = "BEL-003"; // I2 (Task 10): o aviso do outro erro nomeia "REF – Nome"
    rpc.mockImplementation(async (nome: string, args: any) => {
      if (nome !== "salvar_grade_revenda") return { data: null, error: null };
      if (args._modelo_id === "M1") return { data: null, error: { code: "42501", message: "lacrado_grade_travada", details: "Bia" } };
      return { data: null, error: { code: "42501", message: "sem permissao" } };
    });
    const t = await montar();
    await abrir(t.container, "M1");
    await abrir(t.container, "M3");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await digitar(cel("M3", 2, "38|P")!, "77");
    Object.assign(estado.modelos.find((x) => x.id === "M1")!, { lacrado: true, lacrado_em: "2026-12-19T15:00:00.000Z", lacrado_por_nome: "Bia" });
    await salvar();
    await flush(100);

    const resumo = toast.error.mock.calls.find(([t]) => /2 produtos não foram salvos/.test(String(t)))!;
    expect(resumo).toBeTruthy();
    const detalhe = String((resumo[1] as any)?.description ?? "");
    expect(detalhe).toContain("1 produto foi fechado (lacrado) antes do Salvar e a grade voltou ao valor salvo: Modelo M1.");
    expect(detalhe).toContain("1 linha não salvou — veja o aviso vermelho na própria linha: BEL-003 – Modelo M3.");
    // o lacre não deixa alerta vermelho preso na grade do M1; a do M3 (outro erro) segue com o rascunho para a pessoa ver
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(cel("M3", 2, "38|P")!.value).toBe("77");
    await t.desmontar();
  });

  it("recusa que NÃO é do lacre (ex.: trava da Integração, sem permissão): não pede a releitura do prefixo", async () => {
    revendas();
    rpc.mockImplementation(async (nome: string) =>
      nome === "salvar_grade_revenda"
        ? { data: null, error: { code: "42501", message: "sem permissao" } }
        : { data: null, error: null },
    );
    const t = await montar();
    const invalida = vi.spyOn(t.qc, "invalidateQueries");
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await salvar();
    expect(invalida).not.toHaveBeenCalledWith({ queryKey: ["modelos-planejamento"] });
    await t.desmontar();
  });
});

describe("invalidarListaSeLacrado (puro)", () => {
  const casos: Array<[string, unknown, boolean]> = [
    ["42501 lacrado_grade_travada", { code: "42501", message: "lacrado_grade_travada", details: "Ana" }, true],
    ["42501 lacrado_grade_travada sem nome", { code: "42501", message: "lacrado_grade_travada" }, true],
    ["42501 lacrado_so_por_rpc", { code: "42501", message: "lacrado_so_por_rpc" }, true],
    ["P0001 lacrado_reprovado", { code: "P0001", message: "lacrado_reprovado" }, true],
    ["P0001 lacrado_sem_grade", { code: "P0001", message: "lacrado_sem_grade" }, true],
    ["42501 fechar_sem_permissao: lacrado", { code: "42501", message: "fechar_sem_permissao: lacrado" }, true],
    ["erro embrulhado em .error", { error: { code: "42501", message: "lacrado_grade_travada" } }, true],
    ["integração travada (outro assunto)", { code: "42501", message: "integracao_travado: preco_venda" }, false],
    ["sem permissão comum", { code: "42501", message: "sem permissao" }, false],
    ["conflito de versão", { code: "P0409", message: "conflito_versao" }, false],
    ["custo (fechar_sem_permissao: custo)", { code: "42501", message: "fechar_sem_permissao: custo" }, false],
    ["null", null, false],
    ["texto solto", "deu ruim", false],
  ];
  it.each(casos)("%s", (_nome, erro, esperado) => {
    const qc = { invalidateQueries: vi.fn() };
    expect(invalidarListaSeLacrado(qc as any, erro)).toBe(esperado);
    if (esperado) expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["modelos-planejamento"] });
    else expect(qc.invalidateQueries).not.toHaveBeenCalled();
  });
});

describe("o aviso da lista é o MESMO texto do Sheet (textoDesfeitoPeloLacre)", () => {
  it("diz o produto, quem fechou e que o resto do que foi digitado continua", () => {
    const t = textoDesfeitoPeloLacre("Bia", { nome: "Vestido Lia" });
    expect(t).toContain("Vestido Lia");
    expect(t).toContain("lacrado por Bia");
    expect(t).toMatch(/foram desfeitas/);
    expect(t).toMatch(/O resto do que você digitou continua/);
  });
  it("sem o nome de quem fechou (lacrado antigo ou nome em branco): sem 'por'", () => {
    for (const por of [null, undefined, "", "   "]) {
      const t = textoDesfeitoPeloLacre(por, { nome: "Vestido Lia" });
      expect(t).toContain("lacrado");
      expect(t).not.toMatch(/lacrado por/);
      expect(t).not.toMatch(/null|undefined/);
    }
  });
  it("o aviso que a lista mostra é exatamente o da função (um texto só)", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await lacrar(t, "M1", "Bia");
    expect(toast.warning.mock.calls[0][0]).toBe(textoDesfeitoPeloLacre("Bia", { nome: "Modelo M1" }));
    await t.desmontar();
  });
});

// N1 (revisão da Task 7): o lacre chega com o Salvar da grade EM VOO. O descarte do rascunho tem de esperar o Salvar terminar:
// descartar no meio contava como "desfeito" um Salvar que ia dar certo e, se o banco recusasse, deixava o rascunho voltar sujo e preso.
describe("N1 — o lacre chega no meio do Salvar da grade", () => {
  /** O Salvar da grade do M1 fica pendurado até `liberar()`; `aoResponder` diz o que o banco responde (e grava, se aceitar). */
  function salvarEmVoo(aoResponder: (args: any) => { data: null; error: any }) {
    let liberar!: () => void;
    const segura = new Promise<void>((r) => {
      liberar = r;
    });
    rpc.mockImplementation(async (nome: string, args: any) => {
      if (nome !== "salvar_grade_revenda") return { data: null, error: null };
      await segura;
      return aoResponder(args);
    });
    return liberar;
  }
  /** Clica em Salvar SEM esperar o toast (o Salvar não termina até `liberar()`). */
  async function clicarSalvarEEsperarORpc() {
    await clicar(botaoSalvar(document.body)!);
    for (let i = 0; i < 100 && chamadasGrade().length === 0; i++) await flush(25);
    expect(chamadasGrade()).toHaveLength(1);
  }

  it("o Salvar DÁ CERTO: nada é descartado nem avisado como desfeito, a célula mostra o valor salvo e nada fica preso", async () => {
    revendas();
    const liberar = salvarEmVoo((args) => {
      const l = estado.extra.modelo_grades.find((g) => g.modelo_id === args._modelo_id && g.variante_numero === 1)!;
      l.grades = { ...l.grades, "36|PP": 99 };
      l.grade_total = 99 + 4;
      return { data: null, error: null };
    });
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await clicarSalvarEEsperarORpc();

    await lacrar(t, "M1", "Bia"); // o lacre chega com o Salvar em voo
    expect(toast.warning).not.toHaveBeenCalled(); // não descartou nada no meio

    liberar();
    await flush(200);

    expect(toast.warning).not.toHaveBeenCalled(); // o Salvar deu certo: ninguém "desfez" nada
    expect(qtdTravada("M1", 1, "36|PP")).toBe("99"); // travada, com o que foi salvo
    expect(selos(t.container)).toBe(0);
    expect(botaoSalvar(document.body)).toBeUndefined();
    expect(expandidaDe("M1").querySelector("[data-testid=grade-nao-salva]")).toBeNull();
    expect(chevron(t.container, "M1").disabled).toBe(false);
    await t.desmontar();
  });

  it("o banco RECUSA por causa do lacre: o rascunho sai UMA vez, a célula volta ao valor salvo e nada fica preso nem em vermelho", async () => {
    revendas();
    const liberar = salvarEmVoo(() => ({
      data: null,
      error: { code: "42501", message: "lacrado_grade_travada", details: "Bia" },
    }));
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await clicarSalvarEEsperarORpc();

    await lacrar(t, "M1", "Bia");
    expect(toast.warning).not.toHaveBeenCalled(); // esperou o Salvar

    liberar();
    await flush(250);

    const desfeito = textoDesfeitoPeloLacre("Bia", { nome: "Modelo M1" });
    const avisosDesfeito = toast.warning.mock.calls.filter(([t]) => t === desfeito);
    expect(avisosDesfeito).toHaveLength(1);
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(selos(t.container)).toBe(0);
    expect(botaoSalvar(document.body)).toBeUndefined();
    // o alerta vermelho da linha ("não salvou") não fica preso na grade já travada
    expect(expandidaDe("M1").querySelector("[data-testid=grade-nao-salva]")).toBeNull();
    expect(expandidaDe("M1").textContent ?? "").not.toMatch(/n[aã]o salv/i);
    expect(chevron(t.container, "M1").disabled).toBe(false);
    await t.desmontar();
  });
});

// ─── Task 10, I1: o DONO da grade (OC encomendada / recebido) chega AO VIVO com a grade suja — o mesmo molde do lacre ───────────────────────────────────────────────
const ocItem = (status: string, numero = "BELDIV-7") => [{ id: "it1", status, oc: { id: "oc1", numero, status, itens: [{ count: 1 }] } }];
const produtoM1 = () => estado.extra.produtos_acabados[0] as any;
/** A lista relê a grade das linhas abertas (foco da janela / realtime): o dono novo chega. */
async function reler(t: Montado) {
  await act(async () => {
    await t.qc.refetchQueries({ queryKey: ["modelos-planejamento", "grade-tamanhos"] });
  });
  await flush();
}

describe("I1 (Task 10) — o dono da grade chega ao vivo com a grade da revenda SUJA na lista", () => {
  it("OC: descarta SÓ o rascunho desta grade, avisa UMA vez com o texto da OC, tira 'Salvar'/selo/banner e libera o recolher; a outra linha suja fica", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await abrir(t.container, "M3");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    await digitar(cel("M3", 2, "38|P")!, "77");
    expect(selos(t.container)).toBe(2);
    expect(chevron(t.container, "M1").disabled).toBe(true);

    produtoM1().oc_item = ocItem("encomendado");
    await reler(t);

    expect(cel("M1", 1, "36|PP")).toBeNull(); // travou
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6"); // e voltou ao servidor (não mostra o 99)
    expect(expandidaDe("M1").querySelector("[data-testid=grade-nao-salva]")).toBeNull();
    expect(chevron(t.container, "M1").disabled).toBe(false);
    // a OUTRA linha suja segue com o rascunho e o Salvar dela
    expect(cel("M3", 2, "38|P")!.value).toBe("77");
    expect(selos(t.container)).toBe(1);
    expect(nomeBotaoSalvar()).toMatch(/^Salvar \(1\)/);
    // 1 aviso só, com o nome do produto e o texto da OC
    expect(toast.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toast.warning.mock.calls[0][0]);
    expect(aviso).toContain("Modelo M1");
    expect(aviso).toContain("Ajuste pela OC nº BELDIV-7.");
    expect(aviso).toContain("A grade que você digitou voltou ao valor salvo.");
    expect(chamadasGrade()).toHaveLength(0);
    // outra releitura com a OC ainda lá NÃO repete o aviso
    await reler(t);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    await t.desmontar();
  });

  it("recebido (Controle de Qualidade confirmado): descarta e avisa com o texto do recebido; sem 'Salvar' preso", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    expect(nomeBotaoSalvar()).toMatch(/^Salvar \(1\)/);

    estado.extra.cad = [{ modelo_id: "M1", id: "cad1", controle_qualidade: [{ status: "confirmado" }] }];
    await reler(t);

    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(selos(t.container)).toBe(0);
    expect(botaoSalvar(document.body)).toBeUndefined();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(String(toast.warning.mock.calls[0][0])).toContain("Este produto já foi recebido: a grade planejada não muda mais.");
    await t.desmontar();
  });

  it("linha LIMPA: o dono chega e não há o que descartar — nenhum aviso", async () => {
    revendas();
    const t = await montar();
    await abrir(t.container, "M1");
    produtoM1().oc_item = ocItem("encomendado");
    await reler(t);
    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
    await t.desmontar();
  });

  it("o banco RECUSA por OC (a lista ainda achava a grade livre): relê o dono, a matriz trava na hora e o rascunho não fica preso", async () => {
    revendas();
    rpc.mockImplementation(async (nome: string) =>
      nome === "salvar_grade_revenda" ? { data: null, error: { code: "P0001", message: "grade_pela_oc: BELDIV-7" } } : { data: null, error: null },
    );
    const t = await montar();
    await abrir(t.container, "M1");
    await digitar(cel("M1", 1, "36|PP")!, "99");
    produtoM1().oc_item = ocItem("encomendado"); // o servidor já sabe; a lista não (nada relido ainda)
    expect(cel("M1", 1, "36|PP")).not.toBeNull();
    await salvar();
    await flush(100);

    expect(chamadasGrade()).toHaveLength(1);
    expect(cel("M1", 1, "36|PP")).toBeNull(); // a matriz travou sem esperar outra leitura
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(botaoSalvar(document.body)).toBeUndefined();
    expect(selos(t.container)).toBe(0);
    expect(chevron(t.container, "M1").disabled).toBe(false);
    expect(String(toast.warning.mock.calls.map((c) => c[0]).join(" | "))).toContain("Ajuste pela OC nº BELDIV-7.");
    await t.desmontar();
  });
});
