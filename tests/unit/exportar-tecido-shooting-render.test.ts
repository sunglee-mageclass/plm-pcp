// @vitest-environment happy-dom
// Exportar dados › Tecido + Shooting (Task 4): render de data_shooting (DateField), shooting_status (toggle por cor com CQ) e tecido (texto).
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PreviaTabela, chaveShootingSuja, isoParaBr } from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function desmontar() {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
}

function montar(extra: Record<string, unknown>, linhas: Record<string, unknown>[]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      createElement(PreviaTabela, {
        colunas: ["tecido", "data_shooting", "shooting_status"],
        linhas,
        rotulos: new Map([
          ["tecido", "Tecido"],
          ["data_shooting", "Data do shooting"],
          ["shooting_status", "Shooting"],
        ]),
        setOrdem: () => {},
        largura: [],
        setLargura: () => {},
        congeladas: [],
        setCongeladas: () => {},
        ...extra,
      } as any),
    );
  });
  return host;
}

afterEach(desmontar);

const linhaCor = (extra: Record<string, unknown> = {}) => ({
  tecido: "Viscose Lisa",
  data_shooting: "2026-12-05",
  shooting_status: "Não",
  _modelo_id: "m1",
  _origem: "interno",
  _integracao_estado: "nao_integravel",
  _variante_ordem: 2,
  _cq_id: "cq9",
  ...extra,
});

describe("PreviaTabela — Tecido / Shooting", () => {
  it("chave de sujas do shooting carrega cq_id e variante; data ISO → dd/mm/aaaa", () => {
    expect(chaveShootingSuja("cq9", 2)).toBe("shooting__cq9__2");
    expect(isoParaBr("2026-12-05")).toBe("05/12/2026");
    expect(isoParaBr("")).toBe("");
  });

  it("Visão Geral, cor com _cq_id: toggle Sim/Não; clicar grava em sujas com chave shooting__<cq>__<ordem> = true", () => {
    const onEditarCelula = vi.fn();
    const h = montar({ editavel: true, onEditarCelula }, [linhaCor()]);
    const toggle = h.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(toggle).not.toBeNull();
    expect(toggle!.textContent).toBe("Não");
    expect(toggle!.getAttribute("aria-checked")).toBe("false");
    act(() => toggle!.click());
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "shooting__cq9__2", true);
  });

  it("valor sujo (booleano) substitui o da linha; o toggle inverte de volta para false", () => {
    const onEditarCelula = vi.fn();
    const sujas = new Map([["m1", { shooting__cq9__2: true }]]);
    const h = montar({ editavel: true, onEditarCelula, sujas }, [linhaCor()]);
    const toggle = h.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(toggle.textContent).toBe("Sim");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    act(() => toggle.click());
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "shooting__cq9__2", false);
  });

  it("RF5: cor SEM _cq_id → status é texto só-leitura, sem toggle", () => {
    const onEditarCelula = vi.fn();
    const h = montar({ editavel: true, onEditarCelula }, [linhaCor({ _cq_id: null })]);
    expect(h.querySelector('button[role="switch"]')).toBeNull();
    expect(h.querySelectorAll("tbody td")[2].textContent).toBe("Não");
    expect(onEditarCelula).not.toHaveBeenCalled();
  });

  it("linha de produto/SKU (sem _cq_id nem variante) → status texto", () => {
    const { _cq_id: _a, _variante_ordem: _b, ...semCq } = linhaCor();
    const h = montar({ editavel: true, onEditarCelula: vi.fn() }, [semCq]);
    expect(h.querySelector('button[role="switch"]')).toBeNull();
    expect(h.querySelectorAll("tbody td")[2].textContent).toBe("Não");
  });

  it("Visão Geral: data_shooting vira DateField (dd/mm/aaaa); digitar data completa chama onEditarCelula com ISO", () => {
    const onEditarCelula = vi.fn();
    const h = montar({ editavel: true, onEditarCelula }, [linhaCor()]);
    const input = h.querySelector<HTMLInputElement>('input[aria-label="Data do shooting (editar)"]');
    expect(input).not.toBeNull();
    expect(input!.value).toBe("05/12/2026");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input!, "10/01/2027");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "data_shooting", "2027-01-10");
  });

  it("Export (editavel=false): data e status viram texto, sem input nem toggle", () => {
    const h = montar({ editavel: false }, [linhaCor()]);
    expect(h.querySelectorAll("input").length).toBe(0);
    expect(h.querySelector('button[role="switch"]')).toBeNull();
    const tds = h.querySelectorAll("tbody td");
    expect(tds[1].textContent).toBe("05/12/2026");
    expect(tds[2].textContent).toBe("Não");
  });

  it("tecido é sempre texto (Visão Geral e Export)", () => {
    for (const editavel of [true, false]) {
      const h = montar({ editavel, onEditarCelula: vi.fn() }, [linhaCor()]);
      const td = h.querySelectorAll("tbody td")[0];
      expect(td.textContent).toBe("Viscose Lisa");
      expect(td.querySelector("input,button")).toBeNull();
      desmontar();
    }
  });
});
