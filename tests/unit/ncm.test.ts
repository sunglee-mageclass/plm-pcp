// NCM só com 8 números (dono, 11/12): fonte única `src/lib/ncm.ts` + os campos que a usam + a tradução do erro do servidor.
// O gatilho do banco (`trg_ncm_digitos`, Task 1) recusa `P0001 ncm_invalido:` quando o NCM MUDA e não fecha 8 números; a tela
// filtra o que a pessoa DIGITA/COLA e NUNCA reescreve um valor que veio do servidor (valor antigo com ponto, produto travado).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  filtrarNcm,
  ncmValido,
  ncmMudouInvalido,
  ncmParaDuplicar,
  MSG_NCM_INVALIDO,
  PLACEHOLDER_NCM,
} from "@/lib/ncm";
import { mensagemErro } from "@/lib/erro-mensagem";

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
  // Texto com MAIS de 8 números: procura o NCM no formato 4+2+2 (separador opcional: ponto, traço ou espaço; sem número colado antes/depois) e fica
  // com esses 8; não achou o padrão, ficam os 8 primeiros. Até 8 números: só os números, como sempre. Digitar não muda (o campo só recebe dígitos).
  it("colar texto com outros números: acha o NCM no formato 4+2+2 (o 1º que casar) e cola só ele", () => {
    expect(filtrarNcm("6104.43.00")).toBe("61044300");
    expect(filtrarNcm("NCM: 6204.43.00")).toBe("62044300");
    expect(filtrarNcm("6104.4300")).toBe("61044300");
    expect(filtrarNcm("lote 12 - NCM 6104.43.00")).toBe("61044300"); // antes dava "12610443"
    expect(filtrarNcm("6104.43.00 - lote 12")).toBe("61044300");
    expect(filtrarNcm("Ref 123456789 NCM 5806.20.00")).toBe("58062000");
    expect(filtrarNcm("6104-43-00 e 6204.43.00")).toBe("61044300"); // o 1º que casar
    expect(filtrarNcm("NCM 6109 10 00 (malha)")).toBe("61091000"); // separador pode ser espaço
  });
  it("sem o padrão isolado, ficam os 8 primeiros números (como antes)", () => {
    expect(filtrarNcm("610443009999")).toBe("61044300");
    expect(filtrarNcm("12 345 678 90")).toBe("12345678"); // nenhum grupo 4+2+2 isolado
    expect(filtrarNcm("12 3456 78 90")).toBe("34567890"); // este TEM 4+2+2 isolado (3456 78 90): o padrão vale com espaço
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
    expect(mut).toContain("const camposCopia = camposParaDuplicar(draft);");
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
