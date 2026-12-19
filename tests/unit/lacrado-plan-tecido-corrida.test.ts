// @vitest-environment happy-dom
// Lacrado × Plan. Tecido — achado I1 da revisão da 8A: o lacre CHEGA no MESMO render em que chega o salvamento de OUTRA pessoa. Os dois efeitos rodam no mesmo commit, na ordem em que foram escritos:
// (1) o efeito de carga funde a edição dela na árvore e chama `setArvore`; (2) o gancho do lacre devolve a grade ao valor salvo. Se o (2) lesse a árvore "do render" (a de antes da mescla), o último
// `setState` venceria e a edição dela sumiria da tela — e o Salvar seguinte, com o `_rev_base` já em dia, a apagaria no banco. Aqui o (2) é o gancho REAL; o (1) é a réplica do ramo `dirty` do efeito de carga
// (com o espelho síncrono `arvoreLiveRef`, que a fonte do PlanTecidoSheet tem de manter — conferido no fim).
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { toast } from "sonner";
import { useGradeLacradaQueChega } from "@/components/plan-tecido/useGradeLacradaQueChega";
import { mergeArvorePorSlot } from "@/lib/plan-tecido/colab-merge-arvore";
import type { PtArvore, PtSlot, PtVariante } from "@/lib/plan-tecido/types";
import type { Lacre } from "@/lib/lacrado";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const cor = (n: number, pc: number): PtVariante => ({
  variante_tecido_id: `vt${n}`, ordem: n, multiplicador: 1, grade_total: pc, grades: pc > 0 ? { "38|P": pc } : {}, label: `Cor ${n}`, cor_nome: `Cor ${n}`,
});
const slot = (id: string, modelo: string, nome: string, pc: number): PtSlot => ({
  id, modelo_id: modelo, nome, proporcoes: { "38|P": 1 },
  materiais: [{ id: `mat-${id}`, tipo: "tecido", numero: 1, artigo_id: "art1", consumo: 1.4, loss_percent: 0, ordem: 0, variantes: [cor(1, pc)] }],
});
const arvore = (slots: PtSlot[]): PtArvore => ({ colecao_id: "c1", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });
const pcDe = (a: PtArvore | null, id: string) => a?.subcolecoes[0].linhas[0].slots.find((s) => s.id === id)?.materiais[0].variantes[0].grade_total;
const nomeDe = (a: PtArvore | null, id: string) => a?.subcolecoes[0].linhas[0].slots.find((s) => s.id === id)?.nome;

const BASE = () => arvore([slot("s1", "m1", "Vestido", 10), slot("s2", "m2", "Saia", 5)]);
const MINHA_EDICAO = () => arvore([slot("s1", "m1", "Vestido", 99), slot("s2", "m2", "Saia", 5)]); // eu mexi na GRADE do s1
const SALVO_AGORA = () => arvore([slot("s1", "m1", "Vestido", 10), slot("s2", "m2", "Saia Nova", 5)]); // a outra pessoa renomeou o s2 (e fechou o s1)
const LACRE: Lacre = { lacrado: true, em: "2026-12-19T01:00:00Z", porNome: "Bia" };

type Api = { alheio: () => void; lacre: () => void; os2: () => void; tela: () => PtArvore | null; ref: () => PtArvore | null; base: () => PtArvore | null };
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; vi.mocked(toast.warning).mockClear(); });

/** Monta a tela mínima: o efeito de carga (réplica do ramo `dirty`) VEM ANTES do gancho do lacre, como no PlanTecidoSheet. */
function montar(o: { dirty?: boolean; fresca?: PtArvore | null; espelhar?: boolean } = {}): Api {
  const api = {} as Api;
  const fresh = o.fresca === undefined ? SALVO_AGORA() : o.fresca;
  function Tela() {
    const [tela, setTela] = useState<PtArvore>(MINHA_EDICAO());
    const [salvoAlheio, setSalvoAlheio] = useState(0);
    const [lacrados, setLacrados] = useState<ReadonlySet<string>>(new Set());
    const arvoreLiveRef = useRef<PtArvore | null>(null);
    arvoreLiveRef.current = tela; // como o componente: o espelho recebe a árvore do render
    const baseRef = useRef<PtArvore | null>(BASE());
    const lacreMap = new Map<string, Lacre>([...lacrados].map((id) => [id, LACRE]));
    api.alheio = () => setSalvoAlheio(1);
    api.lacre = () => setLacrados(new Set(["m1"]));
    api.os2 = () => { setSalvoAlheio(1); setLacrados(new Set(["m1"])); };
    api.tela = () => tela; api.ref = () => arvoreLiveRef.current; api.base = () => baseRef.current;

    // (1) réplica do ramo `dirty` do efeito de carga: salvamento alheio novo → merge 3-vias por slot, base = fresh, árvore mesclada.
    useEffect(() => {
      if (salvoAlheio === 0 || !fresh) return;
      const r = mergeArvorePorSlot({ base: baseRef.current!, draft: tela, fresh, touchedIds: new Set(["s1"]) });
      baseRef.current = fresh;
      if (r.atualizados > 0 || r.conflitos.length > 0) {
        if (o.espelhar !== false) arvoreLiveRef.current = r.arvore; // o que a fonte tem de fazer
        setTela(r.arvore);
      }
    }, [salvoAlheio]); // eslint-disable-line react-hooks/exhaustive-deps

    // (2) o gancho REAL, DEPOIS do efeito de carga.
    useGradeLacradaQueChega({ listaLida: true, lacradoSet: new Set(lacrados), lacreMap, dirty: o.dirty ?? true, arvoreRef: arvoreLiveRef, baseRef, fresca: () => fresh, setArvore: setTela });
    return null;
  }
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  act(() => { root!.render(createElement(Tela)); });
  return api;
}

describe("o lacre chega no MESMO render do salvamento de outra pessoa", () => {
  it("a grade do card fechado volta ao salvo E a edição da outra pessoa fica (na tela, no espelho e na base)", () => {
    const a = montar();
    act(() => { a.os2(); }); // os dois chegam no mesmo render
    expect(pcDe(a.tela(), "s1")).toBe(10); // a grade que eu digitei no s1 voltou
    expect(nomeDe(a.tela(), "s2")).toBe("Saia Nova"); // o que a outra pessoa salvou no s2 NÃO foi desfeito
    // o próximo Salvar lê o espelho síncrono: tem de levar a edição dela
    expect(nomeDe(a.ref(), "s2")).toBe("Saia Nova");
    expect(pcDe(a.ref(), "s1")).toBe(10);
    // a base acompanha o servidor (grade do card fechado = a salva)
    expect(pcDe(a.base(), "s1")).toBe(10);
    expect(nomeDe(a.base(), "s2")).toBe("Saia Nova");
  });

  it("sai UM aviso, com o nome de quem fechou", () => {
    const a = montar();
    act(() => { a.os2(); });
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain("Bia");
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain("Vestido");
  });

  it("sem o espelho atualizado pelo efeito de carga (o defeito), a edição dela SUMIA — o teste enxerga a diferença", () => {
    const a = montar({ espelhar: false });
    act(() => { a.os2(); });
    expect(nomeDe(a.tela(), "s2")).toBe("Saia"); // o último setState venceu: a mescla dela foi desfeita
  });
});

describe("o lacre chega sozinho (sem salvamento alheio)", () => {
  it("só a grade volta; o resto da edição fica; o espelho acompanha", () => {
    const a = montar();
    act(() => { a.lacre(); });
    expect(pcDe(a.tela(), "s1")).toBe(10);
    expect(pcDe(a.ref(), "s1")).toBe(10);
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it("sem edição em andamento (dirty = false): nada é mexido, nenhum aviso (a carga normal já traz o card como está)", () => {
    const a = montar({ dirty: false });
    act(() => { a.lacre(); });
    expect(pcDe(a.tela(), "s1")).toBe(99);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("ainda sem a árvore fresca (semente/plano salvo/tamanhos não chegaram): não mexe em nada", () => {
    const a = montar({ fresca: null });
    act(() => { a.lacre(); });
    expect(pcDe(a.tela(), "s1")).toBe(99);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("a 1ª leitura (a tela já abre com o card fechado) não é 'virada': nada volta, nenhum aviso", () => {
    // o conjunto de lacrados já nasce com o m1: não há `antes` → ninguém passou a lacrado
    function Tela() {
      const [tela, setTela] = useState<PtArvore>(MINHA_EDICAO());
      const ref = useRef<PtArvore | null>(tela); ref.current = tela;
      const baseRef = useRef<PtArvore | null>(BASE());
      useGradeLacradaQueChega({ listaLida: true, lacradoSet: new Set(["m1"]), lacreMap: new Map([["m1", LACRE]]), dirty: true, arvoreRef: ref, baseRef, fresca: () => SALVO_AGORA(), setArvore: setTela });
      (globalThis as any).__tela = tela;
      return null;
    }
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    act(() => { root!.render(createElement(Tela)); });
    expect(pcDe((globalThis as any).__tela, "s1")).toBe(99);
    expect(toast.warning).not.toHaveBeenCalled();
  });
});

describe("conferência de fonte: o PlanTecidoSheet usa o gancho e o efeito de carga mantém o espelho", () => {
  const fonte = readFileSync("src/components/plan-tecido/PlanTecidoSheet.tsx", "utf8");
  it("o ramo `dirty` do efeito de carga atualiza o espelho `arvoreLiveRef` junto com o `setArvore` da mescla", () => {
    expect(fonte).toMatch(/if \(result\.atualizados > 0 \|\| result\.conflitos\.length > 0\) \{[^}]*?arvoreLiveRef\.current = result\.arvore;\s*setArvore\(result\.arvore\);/);
  });
  it("o gancho vem DEPOIS do efeito de carga e lê a árvore pelo espelho", () => {
    const iCarga = fonte.indexOf("// Limpo: recarrega sempre que a fonte");
    const iGancho = fonte.indexOf("useGradeLacradaQueChega({");
    expect(iCarga).toBeGreaterThan(0);
    expect(iGancho).toBeGreaterThan(iCarga);
    expect(fonte).toMatch(/useGradeLacradaQueChega\(\{[\s\S]{0,400}arvoreRef: arvoreLiveRef, baseRef: planBaseRef/);
  });
  it("o efeito do lacre NÃO ficou solto no componente (lê o espelho só no gancho)", () => {
    expect(fonte).not.toMatch(/lacradosNovos\(/);
  });
});
