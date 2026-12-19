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
import { textoGradeDescartadaPeloLacre } from "@/lib/produto-grade/grade-revenda";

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
  const produto = (modelo_id: string, id: string) => ({
    modelo_id,
    id,
    grade_proporcao: { "36|PP": 1, "38|P": 1 },
    variantes: [
      { ordem: 1, cor: { nome: "Branco" }, apelido: null },
      { ordem: 2, cor: { nome: "Azul" }, apelido: { nome: "Mar" } },
    ],
  });
  estado.extra.produtos_acabados = [produto("M1", "pa1"), produto("M3", "pa3")];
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
    expect(cel("M1", 1, "36|PP")).toBeNull();
    expect(qtdTravada("M1", 1, "36|PP")).toBe("6");
    expect(selos(t.container)).toBe(0);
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

describe("textoGradeDescartadaPeloLacre", () => {
  it("diz o produto, quem fechou e que o resto da lista continua", () => {
    const t = textoGradeDescartadaPeloLacre({ nome: "Vestido Lia", porNome: "Bia" });
    expect(t).toContain("Vestido Lia");
    expect(t).toContain("lacrado por Bia");
    expect(t).toMatch(/descartad/);
    expect(t).toMatch(/resto da lista/);
  });
  it("sem o nome de quem fechou (lacrado antigo ou nome em branco): sem 'por'", () => {
    for (const por of [null, undefined, "", "   "]) {
      const t = textoGradeDescartadaPeloLacre({ nome: "Vestido Lia", porNome: por });
      expect(t).toContain("lacrado");
      expect(t).not.toMatch(/lacrado por/);
      expect(t).not.toMatch(/null|undefined/);
    }
  });
});
