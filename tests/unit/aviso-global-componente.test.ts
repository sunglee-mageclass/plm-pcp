// Aviso Global — trava ESTÁTICA do pedido do dono (24/set): o cartão de Manutenção NÃO pode interromper o trabalho.
// Não é teste de navegador (o QA na cópia, Task 5, prova o comportamento com um Sheet aberto); aqui só se garante que
// ninguém troque o cartão por um Dialog/AlertDialog/Sheet nem tire as 3 proteções do arquivo.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const src = readFileSync(ROOT + "src/components/avisos/AvisosGlobais.tsx", "utf8");
const codigo = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n"); // sem comentários

const srcHook = readFileSync(ROOT + "src/hooks/useAvisosGlobais.ts", "utf8");
const codigoHook = srcHook.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n"); // sem comentários

describe("AvisosGlobais — o cartão de Manutenção não é modal nem rouba foco", () => {
  it("não usa Dialog/AlertDialog/Sheet nem autoFocus", () => {
    expect(codigo).not.toMatch(/@\/components\/ui\/(dialog|alert-dialog|sheet)/);
    expect(codigo).not.toMatch(/@radix-ui\/react-(dialog|alert-dialog)/);
    expect(codigo).not.toMatch(/autoFocus/);
  });
  it("isola o pointerdown (não fecha o Sheet/Dialog aberto) e volta a aceitar clique sob o modal", () => {
    expect(codigo).toMatch(/addEventListener\("pointerdown", parar\)/);
    expect(codigo).toMatch(/const parar = \(e: Event\) => e\.stopPropagation\(\)/);
    expect(codigo).toMatch(/pointer-events-auto/);
    expect(codigo).toMatch(/createPortal\(/);
  });
  it("clicar em QUALQUER parte do cartão (texto ou 'Entendi') não tira o foco do campo — onMouseDown na RAIZ (R3)", () => {
    expect(codigo).toMatch(/data-testid="aviso-cartao"\s+onMouseDown=\{\(e\) => e\.preventDefault\(\)\}/);
  });
  it("cartão em bottom-20 em TODOS os tamanhos — não cobre a PageActionBar nem o rodapé do Sheet (R4)", () => {
    const classe = /data-testid="aviso-cartao"[\s\S]*?className="([^"]+)"/.exec(codigo)?.[1] ?? "";
    expect(classe.split(/\s+/)).toContain("bottom-20");
    expect(classe).not.toMatch(/\b(sm|md|lg|xl):bottom-/);
  });
});

describe("useAvisosGlobais — falha passageira não pode apagar a faixa (I1)", () => {
  it("o queryFn LANÇA no erro, nunca devolve [] (um return [] gravaria lista vazia no cache e apagaria a faixa)", () => {
    // Isola o corpo do queryFn (entre "queryFn: async () => {" e o "}," que fecha a chamada do useQuery).
    const corpo = /queryFn: async \(\) => \{([\s\S]*?)\n {4}\},\n {2}\}\);/.exec(codigoHook)?.[1] ?? "";
    expect(corpo).not.toBe("");
    expect(corpo).toMatch(/if \(error\) \{/);
    expect(corpo).toMatch(/throw error;/);
    expect(corpo).not.toMatch(/return \[\]/);
  });
  it("retry: false na query (pré-requisito do throw: sem retry automático mascarando a falha)", () => {
    expect(codigoHook).toMatch(/retry:\s*false/);
  });
  it("o consumidor usa data ?? [] — sem a tabela ainda (data sempre undefined), a lista fica vazia em silêncio, sem loop", () => {
    expect(codigoHook).toMatch(/avisos:\s*data\s*\?\?\s*\[\]/);
  });
});
