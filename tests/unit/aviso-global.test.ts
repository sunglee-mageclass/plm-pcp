// Aviso Global — lógica pura (src/lib/aviso-global.ts + src/lib/hora.ts). Datas montadas no fuso LOCAL
// (new Date(ano, mês, dia, h, m)) → os testes valem em qualquer fuso da máquina.
import { describe, it, expect } from "vitest";
import {
  INTERVALO_BUSCA_MS, NIL_UUID, avisoAtivo, avisoParaLoja, avisosVisiveis, chaveDispensa, combinarDataHora, esperaParaBuscar,
  formInicial, formatarContagem,
  formatarDataHora, montarAvisoPayload, ordenarAvisosAdmin, padraoInicio, padraoValidade, rotuloDestino, separarDataHora,
  situacaoAviso, textoFaixaManutencao, validarAviso, type AvisoForm, type AvisoGlobal,
} from "@/lib/aviso-global";
import { horaValida, maskHora } from "@/lib/hora";

const LOJA = "37889b78-fffb-404b-8c75-18b7e50a1d9b";
const OUTRA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const T0 = new Date(2026, 9, 1, 14, 2, 10).getTime(); // 01/10/2026 14:02:10 (local)
const MIN = 60_000;
const iso = (t: number) => new Date(t).toISOString();

function aviso(p: Partial<AvisoGlobal> = {}): AvisoGlobal {
  return {
    id: "a1", mensagem: "Manutenção às 15h", nivel: "manutencao", todas_lojas: true, lojas: [],
    inicio_em: iso(T0 + 5 * MIN), expira_em: iso(T0 + 35 * MIN), encerrado_em: null, created_at: iso(T0), ...p,
  };
}
function form(p: Partial<AvisoForm> = {}): AvisoForm {
  return {
    mensagem: "Vamos atualizar o sistema", nivel: "manutencao", todasLojas: true, lojas: [],
    inicioData: "2026-10-01", inicioHora: "14:10", expiraData: "2026-10-01", expiraHora: "14:40", ...p,
  };
}

describe("hora (hh:mm)", () => {
  it("maskHora: só dígitos, até 4, com ':' depois dos 2 primeiros", () => {
    expect(maskHora("1")).toBe("1");
    expect(maskHora("14")).toBe("14");
    expect(maskHora("143")).toBe("14:3");
    expect(maskHora("1430")).toBe("14:30");
    expect(maskHora("14305")).toBe("14:30");
    expect(maskHora("ab1c4:3x0")).toBe("14:30");
    expect(maskHora("")).toBe("");
  });
  it("horaValida: 00:00–23:59, formato completo", () => {
    expect(horaValida("00:00")).toBe(true);
    expect(horaValida("23:59")).toBe(true);
    expect(horaValida("24:00")).toBe(false);
    expect(horaValida("12:60")).toBe(false);
    expect(horaValida("7:00")).toBe(false);
    expect(horaValida("")).toBe(false);
  });
});

describe("datas do formulário", () => {
  it("combinarDataHora: ISO + hh:mm → instante local; inválido/incompleto → null", () => {
    const d = combinarDataHora("2026-10-01", "14:30");
    expect(d && [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 9, 1, 14, 30]);
    expect(combinarDataHora("2026-02-31", "10:00")).toBeNull();
    expect(combinarDataHora("2026-10-01", "25:00")).toBeNull();
    expect(combinarDataHora("", "10:00")).toBeNull();
    expect(combinarDataHora("2026-10-01", "10:0")).toBeNull();
  });
  it("separarDataHora é o inverso de combinarDataHora", () => {
    expect(separarDataHora(combinarDataHora("2026-12-31", "23:05")!)).toEqual({ data: "2026-12-31", hora: "23:05" });
  });
  it("padraoInicio: ≥ 5 min à frente, no múltiplo de 5 min, segundos zerados; padraoValidade = +30 min", () => {
    for (const t of [T0, new Date(2026, 9, 1, 14, 5, 0).getTime(), new Date(2026, 9, 1, 23, 58, 59).getTime()]) {
      const ini = padraoInicio(t).getTime();
      expect(ini - t).toBeGreaterThanOrEqual(5 * MIN);
      expect(ini - t).toBeLessThan(10 * MIN);
      expect(ini % (5 * MIN)).toBe(0);
    }
    expect(separarDataHora(padraoInicio(T0))).toEqual({ data: "2026-10-01", hora: "14:10" });
    expect(padraoValidade(new Date(T0)).getTime() - T0).toBe(30 * MIN);
  });
  it("formInicial: Manutenção, todas as lojas, início sugerido e validade +30 min", () => {
    expect(formInicial(T0)).toEqual({
      mensagem: "", nivel: "manutencao", todasLojas: true, lojas: [],
      inicioData: "2026-10-01", inicioHora: "14:10", expiraData: "2026-10-01", expiraHora: "14:40",
    });
  });
  it("formatarDataHora: dd/MM/yyyy HH:mm; vazio/inválido → —", () => {
    expect(formatarDataHora(new Date(2026, 9, 1, 14, 30).toISOString())).toBe("01/10/2026 14:30");
    expect(formatarDataHora(null)).toBe("—");
    expect(formatarDataHora("xx")).toBe("—");
  });
});

describe("o que aparece", () => {
  it("avisoAtivo: não encerrado e antes da validade", () => {
    expect(avisoAtivo(aviso(), T0)).toBe(true);
    expect(avisoAtivo(aviso({ encerrado_em: iso(T0) }), T0)).toBe(false);
    expect(avisoAtivo(aviso(), T0 + 35 * MIN)).toBe(false);
  });
  it("avisoParaLoja: todas as lojas ou a loja na lista; loja vazia/nil nunca", () => {
    expect(avisoParaLoja(aviso(), LOJA)).toBe(true);
    expect(avisoParaLoja(aviso({ todas_lojas: false, lojas: [LOJA] }), LOJA)).toBe(true);
    expect(avisoParaLoja(aviso({ todas_lojas: false, lojas: [OUTRA] }), LOJA)).toBe(false);
    expect(avisoParaLoja(aviso(), "")).toBe(false);
    expect(avisoParaLoja(aviso(), NIL_UUID)).toBe(false);
  });
  it("avisosVisiveis: filtra (ativo + loja) e põe Manutenção primeiro, depois pelo início", () => {
    const lista = [
      aviso({ id: "info", nivel: "informativo", inicio_em: iso(T0 - MIN) }),
      aviso({ id: "m2", inicio_em: iso(T0 + 20 * MIN) }),
      aviso({ id: "m1", inicio_em: iso(T0 + 5 * MIN) }),
      aviso({ id: "outra", todas_lojas: false, lojas: [OUTRA] }),
      aviso({ id: "velho", expira_em: iso(T0 - MIN), inicio_em: iso(T0 - 30 * MIN) }),
      aviso({ id: "encerrado", encerrado_em: iso(T0) }),
    ];
    expect(avisosVisiveis(lista, LOJA, T0).map((a) => a.id)).toEqual(["m1", "m2", "info"]);
    expect(avisosVisiveis(lista, "", T0)).toEqual([]);
  });
  it("formatarContagem: mm:ss, h:mm:ss a partir de 1 h, arredonda para cima, nunca negativo", () => {
    expect(formatarContagem(0)).toBe("00:00");
    expect(formatarContagem(999)).toBe("00:01");
    expect(formatarContagem(61_000)).toBe("01:01");
    expect(formatarContagem(59 * MIN + 59_000)).toBe("59:59");
    expect(formatarContagem(60 * MIN)).toBe("1:00:00");
    expect(formatarContagem(-5_000)).toBe("00:00");
    expect(formatarContagem(Number.NaN)).toBe("00:00");
  });
  it("esperaParaBuscar: no máximo 1 busca a cada 5 s (trailing = espera o que falta, nunca descarta)", () => {
    expect(INTERVALO_BUSCA_MS).toBe(5_000);
    expect(esperaParaBuscar(0, T0)).toBe(0); // nunca buscou → já
    expect(esperaParaBuscar(T0 - 6_000, T0)).toBe(0); // última há 6 s → já
    expect(esperaParaBuscar(T0 - 2_000, T0)).toBe(3_000); // última há 2 s → daqui a 3 s
    expect(esperaParaBuscar(T0, T0)).toBe(5_000);
  });
  it("textoFaixaManutencao: contagem até o início; depois, 'Sistema em manutenção'", () => {
    const a = aviso({ inicio_em: iso(T0 + 4 * MIN + 30_000) });
    expect(textoFaixaManutencao(a, T0)).toBe("Manutenção em 04:30");
    expect(textoFaixaManutencao(a, T0 + 4 * MIN + 30_000)).toBe("Sistema em manutenção");
    expect(textoFaixaManutencao(a, T0 + 10 * MIN)).toBe("Sistema em manutenção");
  });
});

describe("lista do Admin", () => {
  it("situacaoAviso: encerrado > expirado > ativo", () => {
    expect(situacaoAviso(aviso(), T0)).toBe("ativo");
    expect(situacaoAviso(aviso(), T0 + 40 * MIN)).toBe("expirado");
    expect(situacaoAviso(aviso({ encerrado_em: iso(T0) }), T0)).toBe("encerrado");
  });
  it("ordenarAvisosAdmin: ativos primeiro, depois os mais novos", () => {
    const lista = [
      aviso({ id: "antigo-ativo", created_at: iso(T0 - 10 * MIN) }),
      aviso({ id: "novo-expirado", created_at: iso(T0), expira_em: iso(T0 - MIN), inicio_em: iso(T0 - 10 * MIN) }),
      aviso({ id: "novo-ativo", created_at: iso(T0 - MIN) }),
    ];
    expect(ordenarAvisosAdmin(lista, T0).map((a) => a.id)).toEqual(["novo-ativo", "antigo-ativo", "novo-expirado"]);
  });
  it("rotuloDestino: 'Todas as lojas' ou os nomes (id curto se desconhecida)", () => {
    expect(rotuloDestino(aviso(), {})).toBe("Todas as lojas");
    expect(rotuloDestino(aviso({ todas_lojas: false, lojas: [LOJA, OUTRA] }), { [LOJA]: "Loja Teste" }))
      .toBe("Loja Teste, Loja 20c84a36");
  });
});

describe("formulário do super admin", () => {
  it("validarAviso: a 1ª regra que falha, em PT", () => {
    expect(validarAviso(form(), T0)).toBeNull();
    expect(validarAviso(form({ mensagem: "   " }), T0)).toBe("Escreva a mensagem do aviso.");
    expect(validarAviso(form({ mensagem: "x".repeat(501) }), T0)).toBe("A mensagem passa de 500 caracteres.");
    expect(validarAviso(form({ todasLojas: false }), T0)).toBe("Escolha pelo menos uma loja (ou marque Todas as lojas).");
    expect(validarAviso(form({ inicioHora: "14:" }), T0)).toBe("Informe o início da manutenção (data e hora).");
    expect(validarAviso(form({ expiraData: "" }), T0)).toBe("Informe a validade (data e hora).");
    expect(validarAviso(form({ expiraHora: "14:10" }), T0)).toBe("A validade tem de ser depois do início.");
    expect(validarAviso(form({ inicioHora: "13:00", expiraHora: "14:00" }), T0)).toBe("Essa validade já passou.");
    expect(validarAviso(form({ expiraData: "2026-10-08", expiraHora: "14:11" }), T0))
      .toBe("A validade vai no máximo até 7 dias depois do início.");
    expect(validarAviso(form({ expiraData: "2026-10-08", expiraHora: "14:10" }), T0)).toBeNull(); // 7 dias exatos
  });
  it("Informativo: início = o momento do envio (campo de início ignorado)", () => {
    expect(validarAviso(form({ nivel: "informativo", inicioData: "", inicioHora: "" }), T0)).toBeNull();
    const p = montarAvisoPayload(form({ nivel: "informativo", inicioData: "", inicioHora: "" }), T0);
    expect(p.inicio_em).toBe(iso(T0));
  });
  it("montarAvisoPayload: texto aparado, lojas sem repetição (e vazias com 'todas'), datas em ISO; lança se inválido", () => {
    expect(montarAvisoPayload(form({ mensagem: "  Oi  " }), T0)).toEqual({
      mensagem: "Oi", nivel: "manutencao", todas_lojas: true, lojas: [],
      inicio_em: combinarDataHora("2026-10-01", "14:10")!.toISOString(),
      expira_em: combinarDataHora("2026-10-01", "14:40")!.toISOString(),
    });
    expect(montarAvisoPayload(form({ todasLojas: false, lojas: [OUTRA, LOJA, OUTRA] }), T0).lojas).toEqual([OUTRA, LOJA].sort());
    expect(montarAvisoPayload(form({ todasLojas: true, lojas: [LOJA] }), T0).lojas).toEqual([]);
    expect(() => montarAvisoPayload(form({ mensagem: "" }), T0)).toThrow("Escreva a mensagem do aviso.");
  });
  it("chaveDispensa: por usuário, por tipo, por aviso", () => {
    expect(chaveDispensa("u1", "entendi", "a1")).toBe("aviso-global:u1:entendi:a1");
    expect(chaveDispensa("u1", "fechado", "a1")).not.toBe(chaveDispensa("u2", "fechado", "a1"));
  });
});
