import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mensagemErro, TEXTO_REPROVADO_PCP } from "@/lib/erro-mensagem";

// Deploy E, Task 6C — o banco recusa (P0001, `card_reprovado_pcp: <card>`) o Enviar/Reenviar para PCP de card em Reprovado;
// a tela traduz em "Card está em Reprovado". O lado do banco: tests/integration/obrig-envio-reprovado.test.ts.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");

describe("Task 6C — card em Reprovado não vai ao PCP: mensagem do banco → PT", () => {
  it("traduz o prefixo com o texto que o dono pediu", () => {
    const m = mensagemErro({ code: "P0001", message: "card_reprovado_pcp: 3f0b1c9e-2d4a-4c1e-9a77-0c5f6e0a1b11" });
    expect(m).toBe(TEXTO_REPROVADO_PCP);
    expect(m).toContain("Card está em Reprovado");
    expect(m).not.toMatch(/card_reprovado_pcp|[0-9a-f]{8}-[0-9a-f]{4}/); // nada de código nem de id na tela
  });

  it("só o P0001 com o prefixo: outro código ou outro prefixo não vira o texto novo", () => {
    expect(mensagemErro({ code: "P0409", message: "card_reprovado_pcp: x" })).not.toBe(TEXTO_REPROVADO_PCP);
    expect(mensagemErro({ code: "P0001", message: "reprovado_explosao: Card reprovado nao vai a Explosao" })).not.toBe(TEXTO_REPROVADO_PCP);
  });

  it("o texto novo e o do Enviar à Explosão são mensagens diferentes (cada porta diz a sua)", () => {
    expect(TEXTO_REPROVADO_PCP).not.toBe("Card reprovado não vai à Explosão.");
  });

  it("a tela da Explosão não precisa mudar: os dois caminhos de envio passam por mensagemErro", () => {
    const s = ler("src/components/producao/explosao/ExplosaoDetail.tsx");
    expect(s).toMatch(/toast\.error\(mensagemErro\(e, "Erro ao enviar para PCP"\)\)/);
    expect(s).toMatch(/toast\.error\(mensagemErro\(e, "Erro ao salvar"\)\)/);
  });
});
