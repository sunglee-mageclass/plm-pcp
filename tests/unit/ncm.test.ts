// NCM só com 8 números (dono, 11/12): fonte única `src/lib/ncm.ts` + os campos que a usam + a tradução do erro do servidor.
// O gatilho do banco (`trg_ncm_digitos`, Task 1) recusa `P0001 ncm_invalido:` quando o NCM MUDA e não fecha 8 números; a tela
// filtra o que a pessoa DIGITA/COLA e NUNCA reescreve um valor que veio do servidor (valor antigo com ponto, produto travado).
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  filtrarNcm,
  ncmValido,
  ncmMudouInvalido,
  ncmParaDuplicar,
  aoColarNcm,
  MSG_NCM_INVALIDO,
  PLACEHOLDER_NCM,
} from "@/lib/ncm";
import { mensagemErro } from "@/lib/erro-mensagem";
import { ehBlocoColavel } from "@/lib/tecido-grade/colar-tsv";

const ler = (rel: string) => readFileSync(resolve(__dirname, "../../", rel), "utf8");

describe("filtrarNcm — só números, no máximo 8 (o que a pessoa DIGITA/COLA; colar acha o NCM 4+2+2 no texto)", () => {
  it("tira ponto, vírgula, traço, espaço e letra", () => {
    expect(filtrarNcm("6104.43.00")).toBe("61044300");
    expect(filtrarNcm("NCM: 6109,10-00 ")).toBe("61091000");
    expect(filtrarNcm("61 04 43 00")).toBe("61044300");
    expect(filtrarNcm("abc")).toBe("");
  });
  it("guarda só os 8 primeiros números (colar com 9+)", () => {
    expect(filtrarNcm("123456789")).toBe("12345678");
    expect(filtrarNcm("62044300999")).toBe("62044300");
  });
  // Pedido do dono (11/12): "ele reconhecesse o que é ponto e o que não é; se for copia e cola, já cola sozinho só com os números, em vez de alertar".
  // Texto com MAIS de 8 números: procura o NCM por PREFERÊNCIA — (a) com PONTO (0000.00.00, 0000.0000, 00.00.00.00); (b) com traço/espaço entre os
  // grupos; (c) 8 números seguidos isolados; (d) os 8 primeiros. Em todos o candidato não pode ter número colado antes, nem "número" (ou ponto/traço +
  // número) logo depois. Até 8 números: só os números, como sempre. Digitar não muda (o campo só recebe dígitos).
  it("colar texto com outros números: acha o NCM no formato 4+2+2 e cola só ele", () => {
    expect(filtrarNcm("6104.43.00")).toBe("61044300");
    expect(filtrarNcm("NCM: 6204.43.00")).toBe("62044300");
    expect(filtrarNcm("6104.4300")).toBe("61044300");
    expect(filtrarNcm("lote 12 - NCM 6104.43.00")).toBe("61044300"); // antes dava "12610443"
    expect(filtrarNcm("6104.43.00 - lote 12")).toBe("61044300");
    expect(filtrarNcm("Ref 123456789 NCM 5806.20.00")).toBe("58062000");
    expect(filtrarNcm("NCM 6109 10 00 (malha)")).toBe("61091000"); // separador pode ser espaço
  });
  // Re-review I-1/I-2: o NCM de verdade ganha de código/REF/data que vêm junto (preferência: com ponto > traço/espaço > 8 seguidos > 8 primeiros).
  it("preferência: o candidato COM PONTO ganha de REF de 8 números, código, data e número solto", () => {
    expect(filtrarNcm("VECM10000123 6104.43.00")).toBe("61044300"); // REF do sistema (8 números) + NCM
    expect(filtrarNcm("REF VECM10000123 NCM 6104.43.00")).toBe("61044300");
    expect(filtrarNcm("10000123\t6104.43.00")).toBe("61044300"); // 2 células coladas num campo só
    expect(filtrarNcm("2026 6104.43.00")).toBe("61044300"); // antes dava "20266104"
    expect(filtrarNcm("4521\t6104.43.00")).toBe("61044300"); // antes dava "45216104"
    expect(filtrarNcm("11/12/2026 6104.43.00")).toBe("61044300");
    expect(filtrarNcm("2026-12-11 NCM 6104.43.00")).toBe("61044300"); // a data ISO tem cara de 4-2-2 com traço: o ponto ganha
    expect(filtrarNcm("lote 12 61.04.43.00")).toBe("61044300"); // 2+2+2+2 com ponto
    expect(filtrarNcm("lote 12 6104.4300")).toBe("61044300"); // 4+4 com ponto
    expect(filtrarNcm("NCM 6104.43.00 12 peças")).toBe("61044300");
    expect(filtrarNcm("NCM 6104.43.00.")).toBe("61044300"); // ponto final da frase
    expect(filtrarNcm("6104.43.00 Ex 01")).toBe("61044300");
  });
  it("com dois NCMs: o 1º com ponto; um com ponto ganha de outro só com traço/espaço", () => {
    expect(filtrarNcm("6104.43.00 6204.43.00")).toBe("61044300");
    expect(filtrarNcm("6104-43-00 e 6204.43.00")).toBe("62044300"); // o ponto ganha do traço
    expect(filtrarNcm("6104 43 00 e 6204-43-00")).toBe("61044300"); // sem ponto: o 1º com separador
  });
  it("sem ponto: traço/espaço entre os grupos ganha de 8 números seguidos; 8 seguidos isolados ganham dos 8 primeiros", () => {
    expect(filtrarNcm("REF 10000123 NCM 6104-43-00")).toBe("61044300");
    expect(filtrarNcm("12 3456 78 90")).toBe("34567890"); // 3456 78 90 (espaço) tem cara de 4+2+2
    expect(filtrarNcm("VECM10000123 61044300")).toBe("10000123"); // sem rótulo nem separador não há como distinguir REF de NCM (limite da regra)
    expect(filtrarNcm("lote 12 NCM 61044300")).toBe("61044300");
  });
  // Re-review I-1: o fim do candidato não pode ser o começo de OUTRO número pontuado (antes inventava um NCM de 8 números válido, sem aviso).
  it("candidato seguido de .NN / -NN (começo de outro número) não vale; sem outro candidato, 8 primeiros (= antes)", () => {
    expect(filtrarNcm("6104.43.006204.43.00")).toBe("61044300"); // dois NCMs grudados: antes "00620443"
    expect(filtrarNcm("6104.43.00.12")).toBe("61044300");
    expect(filtrarNcm("6104.4300-12")).toBe("61044300");
  });
  it("sem o padrão isolado, ficam os 8 primeiros números (como antes)", () => {
    expect(filtrarNcm("610443009999")).toBe("61044300");
    expect(filtrarNcm("12 345 678 90")).toBe("12345678"); // nenhum grupo 4+2+2 isolado
    expect(filtrarNcm("x61044300999y")).toBe("61044300");
  });
  it("até 8 números: só os números, sem procurar padrão (digitar continua igual)", () => {
    expect(filtrarNcm("lote 12 - NCM 6104")).toBe("126104");
    expect(filtrarNcm("61044300")).toBe("61044300");
    expect(filtrarNcm("6")).toBe("6");
  });
  it("digitar o 9º número não é aceito (o campo já tem 8): continua com os 8", () => {
    expect(filtrarNcm("610443009")).toBe("61044300");
    expect(filtrarNcm("612345678")).toBe("61234567");
  });
  it("vazio/nulo vira ''", () => {
    expect(filtrarNcm(null)).toBe("");
    expect(filtrarNcm(undefined)).toBe("");
    expect(filtrarNcm("")).toBe("");
  });
});

describe("ncmValido — vazio vale; preenchido = exatamente 8 números", () => {
  it("vazio / só espaço / nulo = válido (o NCM é opcional)", () => {
    expect(ncmValido("")).toBe(true);
    expect(ncmValido("   ")).toBe(true);
    expect(ncmValido(null)).toBe(true);
    expect(ncmValido(undefined)).toBe(true);
  });
  it("8 números = válido; o resto não", () => {
    expect(ncmValido("61044300")).toBe(true);
    expect(ncmValido("6104430")).toBe(false);
    expect(ncmValido("610443001")).toBe(false);
    expect(ncmValido("6104.4300")).toBe(false);
    expect(ncmValido("abc")).toBe(false);
  });
});

describe("ncmMudouInvalido — só quando MUDOU em relação ao carregado e não fecha 8", () => {
  it("valor antigo curto, intocado = não acusa (salvar outro campo continua funcionando)", () => {
    expect(ncmMudouInvalido("111111", "111111")).toBe(false);
    expect(ncmMudouInvalido("6104.4300", "6104.4300")).toBe(false);
  });
  it("mudou para algo que não fecha 8 = acusa", () => {
    expect(ncmMudouInvalido("1111112", "111111")).toBe(true);
    expect(ncmMudouInvalido("6104", null)).toBe(true);
  });
  it("mudou para vazio ou para 8 números = não acusa", () => {
    expect(ncmMudouInvalido("", "111111")).toBe(false);
    expect(ncmMudouInvalido(null, "111111")).toBe(false);
    expect(ncmMudouInvalido("61044300", "111111")).toBe(false);
  });
  it("null e '' contam como o mesmo vazio (não 'mudou')", () => {
    expect(ncmMudouInvalido("", null)).toBe(false);
    expect(ncmMudouInvalido(null, "")).toBe(false);
  });
  // O servidor trata UPDATE com o MESMO número em outra grafia como "não mudou" (mantém o valor gravado, não dispara a trava da Integração):
  // a régua do front também compara por NÚMEROS.
  it("mesmo número em outra grafia = não mudou (compara por números, como o servidor)", () => {
    expect(ncmMudouInvalido("111111", "1111.11")).toBe(false);
    expect(ncmMudouInvalido("61044300", "6104.4300")).toBe(false);
    expect(ncmMudouInvalido("6104.4300", "61044300")).toBe(false);
    expect(ncmMudouInvalido("1111112", "1111.11")).toBe(true); // número diferente e não fecha 8
  });
  it("texto sem número nenhum NUNCA passa por 'mesmo número' (vazio de dígitos não é igual ao vazio)", () => {
    expect(ncmMudouInvalido("abc", null)).toBe(true);
    expect(ncmMudouInvalido("abc", "")).toBe(true);
    expect(ncmMudouInvalido("abc", "abc")).toBe(false); // intocado, mesmo texto
  });
});

// Re-review I-1(b): colar num campo que JÁ tem valor — o navegador JUNTA o colado ao que já está lá ("6104.4300" + "6204.43.00" → "43006204"). O
// handler cancela o colar nativo quando o colado traz um NCM de 8 números e o campo inteiro VIRA esse NCM; com menos de 8 números deixa o colar normal.
describe("aoColarNcm — colar num campo de NCM", () => {
  const evento = (texto: string | null) => {
    const preventDefault = vi.fn();
    return { preventDefault, clipboardData: texto === null ? null : { getData: (t: string) => (t === "text/plain" ? texto : "") } };
  };
  it("NCM de 8 números no colado: cancela o colar nativo e entrega o NCM INTEIRO (substitui, não junta)", () => {
    const e = evento("6204.43.00");
    const aplicar = vi.fn();
    aoColarNcm(e, aplicar);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
    expect(aplicar).toHaveBeenCalledWith("62044300");
  });
  it("acha o NCM no meio do texto colado (REF/código/data junto; o ponto ganha)", () => {
    for (const [colado, esperado] of [
      ["VECM10000123 6104.43.00", "61044300"],
      ["10000123\t6104.43.00", "61044300"],
      ["lote 12 - NCM 6104.43.00", "61044300"],
      ["610443009999", "61044300"],
    ] as const) {
      const aplicar = vi.fn();
      aoColarNcm(evento(colado), aplicar);
      expect(aplicar).toHaveBeenCalledWith(esperado);
    }
  });
  it("menos de 8 números no colado ('43.00'): NÃO cancela — o colar normal acontece e o onChange filtra", () => {
    const e = evento("43.00");
    const aplicar = vi.fn();
    aoColarNcm(e, aplicar);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(aplicar).not.toHaveBeenCalled();
    // …e o que o navegador monta ("6104" + "43.00" = "610443.00") o filtro do onChange fecha em 8 números
    expect(filtrarNcm("610443.00")).toBe("61044300");
  });
  it("sem clipboardData ou colado vazio/sem número: nada acontece", () => {
    for (const e of [evento(null), evento(""), evento("abc")]) {
      const aplicar = vi.fn();
      aoColarNcm(e, aplicar);
      expect(e.preventDefault).not.toHaveBeenCalled();
      expect(aplicar).not.toHaveBeenCalled();
    }
  });
  // F1 (re-review 2): UMA célula copiada do Excel vem com a quebra de linha no fim ("6204.43.00\r\n"); a grade a trata como valor simples
  // (`ehBlocoColavel` = false), então a CÉLULA tem de interceptar — o MESMO critério da grade, por parâmetro (sem import circular).
  describe("nas grades (ehBlocoDaGrade = o critério da grade)", () => {
    const naGrade = { ehBlocoDaGrade: (t: string) => ehBlocoColavel(t) };
    it("UMA célula do Excel (quebra no fim, aspas de fora): a célula intercepta e entrega o NCM limpo", () => {
      for (const colado of ["6204.43.00\r\n", "6204.43.00\n", '"6204.43.00"\r\n', '"6204.43.00"', "  6204.43.00\r\n\r\n", "VECM10000123 6204.43.00\r\n"]) {
        const e = evento(colado);
        const aplicar = vi.fn();
        aoColarNcm(e, aplicar, naGrade);
        expect(e.preventDefault).toHaveBeenCalledTimes(1);
        expect(aplicar).toHaveBeenCalledWith("62044300");
      }
    });
    it("bloco de VERDADE (TAB, várias linhas, aspas com quebra dentro): é do colar de várias células — a célula não intercepta", () => {
      for (const bloco of ["10000123\t6104.43.00", "6104.43.00\n6204.43.00", "6104.43.00\r\n6204.43.00\r\n", '"6104.43.00\n6204.43.00"']) {
        expect(ehBlocoColavel(bloco)).toBe(true); // a grade o toma como bloco…
        const e = evento(bloco);
        const aplicar = vi.fn();
        aoColarNcm(e, aplicar, naGrade);
        expect(e.preventDefault).not.toHaveBeenCalled(); // …e a célula não aplica por cima (nada de 2×)
        expect(aplicar).not.toHaveBeenCalled();
      }
    });
    it("fora das grades (sem o critério) o mesmo texto com TAB é interceptado: o Sheet/cadastros acham o NCM no meio", () => {
      const e = evento("10000123\t6104.43.00");
      const aplicar = vi.fn();
      aoColarNcm(e, aplicar);
      expect(aplicar).toHaveBeenCalledWith("61044300");
    });
  });
});

describe("textos", () => {
  it("MSG_NCM_INVALIDO e o placeholder são os do dono", () => {
    expect(MSG_NCM_INVALIDO).toBe("O NCM precisa ter exatamente 8 números (sem ponto, letra ou outro caractere).");
    expect(PLACEHOLDER_NCM).toBe("8 números, ex.: 61091000");
  });
});

// Ruling I3 (b): o Duplicar NÃO é bloqueado — copia só o NCM NORMALIZADO que fecha 8 números; o que não fecha 8 não é copiado (o card novo nasce sem
// NCM) e a tela avisa. O INSERT do servidor confere o NCM sempre, e o Replicar do servidor também só copia NCM válido.
describe("ncmParaDuplicar — o NCM de origem do Duplicar", () => {
  it("vazio vira null, sem aviso", () => {
    for (const v of [null, undefined, "", "  "]) expect(ncmParaDuplicar(v)).toEqual({ ncm: null, aviso: null });
  });
  it("8 números (mesmo com ponto, do cadastro antigo) vai NORMALIZADO, sem aviso", () => {
    expect(ncmParaDuplicar("61044300")).toEqual({ ncm: "61044300", aviso: null });
    expect(ncmParaDuplicar("6104.4300")).toEqual({ ncm: "61044300", aviso: null });
  });
  it("que não fecha 8: NÃO copia (ncm null) e avisa com o valor de origem — sem bloquear o Duplicar", () => {
    expect(ncmParaDuplicar("111111")).toEqual({
      ncm: null,
      aviso: "O NCM do card de origem (111111) não tem 8 números e não foi copiado. Preencha o NCM no card novo.",
    });
  });
  it("texto sem número nenhum ('abc') e 9+ números NÃO são copiados (nem cortados em silêncio)", () => {
    expect(ncmParaDuplicar("abc").ncm).toBeNull();
    expect(ncmParaDuplicar("abc").aviso).toContain("(abc)");
    expect(ncmParaDuplicar("6204430099")).toMatchObject({ ncm: null });
  });
});

describe("erro do servidor: P0001 ncm_invalido: → MSG_NCM_INVALIDO", () => {
  it("traduz o prefixo ASCII da Task 1", () => {
    expect(mensagemErro({ code: "P0001", message: "ncm_invalido: precisa ter 8 numeros" }, "fb")).toBe(MSG_NCM_INVALIDO);
  });
  it("outro P0001 segue como antes", () => {
    expect(mensagemErro({ code: "P0001", message: "Outra recusa em PT" }, "fb")).toBe("Outra recusa em PT");
  });
});

// Teste de FONTE: cada campo de NCM listado no brief filtra pelo helper ÚNICO (nunca regex solta) e é numérico no celular.
const CAMPOS_COM_FILTRO: Array<[string, string]> = [
  ["Sheet do Planejamento (Informações Gerais)", "src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx"],
  ["Grade de Produtos — célula", "src/components/planejamento/grade/CelulaProduto.tsx"],
  ["Grade de Produtos — colar", "src/lib/produto-grade/colar-tsv.ts"],
  ["Grade de Produtos — salvar", "src/lib/produto-grade/salvar.ts"],
  ["Integração › Produtos", "src/components/integracao/CelulaCampo.tsx"],
  ["Cadastro de Tecidos — novo", "src/routes/_authenticated/cadastro.tecidos.index.tsx"],
  ["Cadastro de Tecidos — editar", "src/routes/_authenticated/cadastro.tecidos.$artigoId.tsx"],
  ["Cadastro de Aviamentos", "src/routes/_authenticated/cadastro.aviamentos.tsx"],
  ["Grade de Tecidos — célula", "src/components/tecido/grade/CelulaTecido.tsx"],
  ["Grade de Tecidos — colar", "src/lib/tecido-grade/colar-tsv.ts"],
  ["Grade de Tecidos — salvar", "src/lib/tecido-grade/salvar.ts"],
  ["Grade de Tecidos — linha nova", "src/lib/tecido-grade/linha-nova.ts"],
  ["Grade de Aviamentos — célula", "src/components/aviamento/grade/CelulaAviamento.tsx"],
  ["Grade de Aviamentos — colar", "src/lib/aviamento-grade/colar-tsv.ts"],
  ["Grade de Aviamentos — salvar", "src/lib/aviamento-grade/salvar.ts"],
  ["Grade de Aviamentos — linha nova", "src/lib/aviamento-grade/linha-nova.ts"],
  ["Exportar › Visão Geral (célula)", "src/components/exportar/PreviaTabela.tsx"],
];

describe("cada campo de NCM usa o filtro único de @/lib/ncm", () => {
  it.each(CAMPOS_COM_FILTRO)("%s", (_nome, arquivo) => {
    const s = ler(arquivo);
    expect(s).toMatch(/from "@\/lib\/ncm"/);
    expect(s).toContain("filtrarNcm");
  });

  it("Duplicar NÃO bloqueia por NCM: a cópia leva camposParaDuplicar e o aviso (âmbar) vem após o sucesso; o Salvar só confere se MUDOU e se o NCM vai no payload", () => {
    const d = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    const iMut = d.indexOf("const duplicate = useMutation({");
    const fimMut = d.indexOf("const iniciarDuplicar", iMut);
    const mut = d.slice(iMut, fimMut);
    // o corpo do Duplicar mora em `@/lib/duplicar-card` (compartilhado com o Mural); o Sheet só chama a lib e mantém o aviso (onSuccess/onError)
    expect(mut).toContain("await duplicarCard({ modeloId, draft, isComprado, tecidosDaCopia });");
    expect(ler("src/lib/duplicar-card.ts")).toContain("const camposCopia = camposParaDuplicar(draft);");
    expect(mut).toContain("toast.warning(avisoNcm)"); // sucesso e etapaFalha === "tecidos"
    expect(mut.match(/toast\.warning\(avisoNcm\)/g)!.length).toBe(2);
    const iClique = d.indexOf("const handleDuplicate = async () => {");
    expect(d.slice(iClique, iClique + 500)).not.toContain("ncmParaDuplicar"); // nada de bloqueio no clique
    const sv = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
    expect(sv).toContain('podeEditarPlanejamento && !travaIntegracao?.has("ncm") && ncmMudouInvalido(d.ncm, baseRef.current?.draft.ncm)');
  });

  it("o filtro antigo (dígitos + ponto, 10 caracteres) não existe mais: helpers.ts só reexporta", () => {
    const h = ler("src/components/planejamento/planejamento-detail/helpers.ts");
    expect(h).not.toMatch(/replace\(\/\[\^0-9\.\]\/g/);
    expect(h).toMatch(/export \{[^}]*filtrarNcm[^}]*\} from "@\/lib\/ncm"/);
  });

  // Todo <input> de NCM intercepta o colar (colar com valor já no campo substitui, não junta); nas células das grades o bloco de planilha fica com a grade.
  const INPUTS_COM_COLAR: Array<[string, string, boolean]> = [
    ["Sheet do Planejamento", "src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx", false],
    ["Cadastro de Tecidos — novo", "src/routes/_authenticated/cadastro.tecidos.index.tsx", false],
    ["Cadastro de Tecidos — editar", "src/routes/_authenticated/cadastro.tecidos.$artigoId.tsx", false],
    ["Cadastro de Aviamentos", "src/routes/_authenticated/cadastro.aviamentos.tsx", false],
    ["Integração › Produtos", "src/components/integracao/CelulaCampo.tsx", false],
    ["Exportar › Visão Geral", "src/components/exportar/PreviaTabela.tsx", false],
    ["Importar Dados — grade da análise", "src/components/importar/TabelaAnalise.tsx", false],
    ["Grade de Produtos — célula", "src/components/planejamento/grade/CelulaProduto.tsx", true],
    ["Grade de Tecidos — célula", "src/components/tecido/grade/CelulaTecido.tsx", true],
    ["Grade de Aviamentos — célula", "src/components/aviamento/grade/CelulaAviamento.tsx", true],
  ];
  it.each(INPUTS_COM_COLAR)("%s liga o colar do NCM (aoColarNcm)", (_nome, arquivo, grade) => {
    const s = ler(arquivo);
    expect(s).toMatch(/import \{[^}]*\baoColarNcm\b[^}]*\} from "@\/lib\/ncm"/);
    expect(s).toMatch(/onPaste=\{[^\n]*aoColarNcm\(/);
    if (grade) expect(s).toMatch(/ehBlocoDaGrade: \(t\) => ehBlocoColavel\(t\)/); // o MESMO critério da grade, não uma regex própria
  });

  it("os inputs digitáveis usam teclado numérico e o placeholder novo (nada de 0000.00.00 nem decimal)", () => {
    for (const arquivo of [
      "src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx",
      "src/components/integracao/CelulaCampo.tsx",
    ]) {
      const s = ler(arquivo);
      expect(s).not.toContain("0000.00.00");
      expect(s).toContain("PLACEHOLDER_NCM");
      expect(s).toMatch(/inputMode="numeric"/);
    }
  });
});
