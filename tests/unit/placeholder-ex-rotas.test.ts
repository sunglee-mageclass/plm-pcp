// Frente "placeholders claros", Tarefa 3: em `src/routes/`, `src/hooks/` e `src/lib/` (sem `src/lib/manual`, que é texto de ajuda e não campo) todo
// placeholder de EXEMPLO começa com "ex. " (minúsculo, ponto, um espaço). O scanner (`placeholder-ex-scan.ts`) lê só a expressão do placeholder:
// a forma antiga ("Ex:", "Ex.:", "ex.:") e o exemplo cru ("0,00", "0", "00.000.000/0000-00") viram achado. Cada EXCECAO tem motivo e é CHAVEADA por
// arquivo + texto + trecho da linha + quantidade: nunca libera "todos os 0 do arquivo".
//
// Família de exceção desta tarefa: "aguarda D1" = célula de grade por TAMANHO, estreita (30–48 px). "ex. 0" em itálico pode cortar; até o dono responder
// o D1 (A = "ex. 0" em todas; B = só "0" na cor clara e em itálico) ela fica como está. Quando o D1 vier, a entrada é resolvida e apagada na MESMA tarefa.
//
// Os exemplos que NÃO são número (o scanner não os pega) entram numa lista fechada abaixo: a fonte tem de conter o texto com "ex. ".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { varrer, type Excecao } from "./placeholder-ex-scan";
import { CADASTRO_CONTEUDO } from "@/lib/manual/conteudo/cadastro";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

const AGUARDA_D1 = "aguarda D1: célula de grade por tamanho, estreita; 'ex. 0' em itálico pode cortar (A = 'ex. 0' em todas; B = só '0' na cor clara)";

export const EXCECOES: Excecao[] = [
  {
    arquivo: "src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx",
    texto: "0",
    contexto: 'placeholder: pendente ? "–" : "0"',
    quantidade: 1,
    motivo: `${AGUARDA_D1} — estadoCel (R22) alimenta a célula cor × loja × tamanho da tabela (~linha 1128, input h-8 flex-1 dentro de um <td> por tamanho, ao lado do selo "planejado") e a do celular (~linha 1185)`,
  },
];

// `src/routes` + `src/hooks` + cada item de `src/lib` menos `manual` (o `listar` do scanner aceita arquivo e pasta).
const PASTAS = [
  "src/routes",
  "src/hooks",
  ...fs
    .readdirSync(path.join(RAIZ, "src/lib"))
    .filter((nome) => nome !== "manual")
    .map((nome) => `src/lib/${nome}`),
];

const fonte = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), "utf8");

describe("placeholder-ex-rotas (src/routes, src/hooks, src/lib)", () => {
  it("nenhum placeholder de exemplo sem 'ex. ' nem em forma antiga (descontadas as exceções)", () => {
    const sobra = varrer(PASTAS, EXCECOES);
    expect(sobra, JSON.stringify(sobra, null, 1)).toEqual([]);
  });

  it("toda exceção tem motivo, contexto e quantidade (nunca libera o arquivo inteiro)", () => {
    for (const e of EXCECOES) {
      expect(e.motivo.length, e.arquivo).toBeGreaterThan(20);
      expect(e.contexto, e.arquivo).toBeTruthy();
      expect(e.quantidade, e.arquivo).toBeGreaterThanOrEqual(1);
    }
  });

  it("toda exceção libera exatamente o que declara (nenhuma sobrando: texto trocado ou D1 resolvido apaga a entrada)", () => {
    const todos = varrer(PASTAS, []).length;
    for (const e of EXCECOES) {
      const liberados = todos - varrer(PASTAS, [e]).length;
      expect(liberados, `${e.arquivo} ${e.texto} (${e.contexto})`).toBe(e.quantidade);
    }
  });

  // O scanner só lê número e a forma antiga: estes 3 exemplos são texto livre e não têm outra proteção.
  it("exemplos de texto (que o scanner não pega): 'ex. WISH360', 'ex. Moda & Confecção' e 'ex. empresa@dominio.com'", () => {
    const identidade = fonte("src/routes/_authenticated/admin/identidade.tsx");
    expect(identidade).toContain('placeholder="ex. WISH360"');
    expect(identidade).toContain('placeholder="ex. Moda & Confecção"');
    expect(fonte("src/routes/_authenticated/cadastro.servico.tsx")).toContain('placeholder="ex. empresa@dominio.com"');
  });

  it("instruções e estados NÃO ganham 'ex. ' (R3/R4): NCM, nº do pedido e 'Automático' ficam como estão", () => {
    expect(fonte("src/lib/ncm.ts")).toContain('PLACEHOLDER_NCM = "8 números, ex.: 61091000"');
    expect(fonte("src/hooks/useNumeroPedidoAuto.ts")).toContain('"T-… (escolha fornecedor e tecido)"');
    expect(fonte("src/routes/_authenticated/cadastro.atributos.tsx")).toContain('placeholder: "Automático"');
    // Código SKU do fornecedor: só a alternativa de EDIÇÃO é exemplo; criar continua "Automático…".
    const servico = fonte("src/routes/_authenticated/cadastro.servico.tsx");
    expect(servico).toContain('"Automático"');
    expect(servico).toContain(': "ex. 01"');
  });

  it("Manual: o Cadastro de Atributos explica o campo vazio (exemplo cinza claro em itálico com 'ex.' e valor que falta como '—')", () => {
    const como = CADASTRO_CONTEUDO.cadastro_atributos.find((s) => s.id === "como-usar")!;
    const verbete = como.campos!.find((c) => c.campo === "campo-vazio");
    expect(verbete, "verbete 'campo-vazio' em Atributos › como-usar").toBeTruthy();
    const texto = JSON.stringify(verbete!.ajuda);
    expect(texto).toMatch(/cinza claro/);
    expect(texto).toMatch(/itálico/);
    expect(texto).toMatch(/ex\./);
    expect(texto).toContain("—");
  });
});
