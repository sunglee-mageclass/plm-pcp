// @vitest-environment happy-dom
// NumberInput é usado no sistema inteiro (60 arquivos). A opção nova `keepEmpty` (loss-geral T5) só vale onde é pedida: SEM ela o componente tem de se comportar
// IGUAL ao de antes. Esta tabela foi gerada rodando a MESMA sequência no NumberInput de antes da T5 (commit 4e70d712) — o texto no campo e o que sai no onChange,
// a cada tecla, ao tirar o foco e ao voltar a focar. Se mudar uma vírgula do padrão, este teste falha.
import { describe, it, expect, afterEach } from "vitest";
import { act, createElement } from "react";
import { NumberInput } from "@/components/shared/NumberInput";
import { montar, digitar } from "./_fix_hidratacao/dom-helpers";

let desmontar: (() => Promise<void>) | null = null;
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const MODOS: Array<[string, Record<string, unknown>]> = [
  ["padrão", {}],
  ["integer", { integer: true }],
  ["blankZero", { blankZero: true }],
  ["integer+blankZero", { integer: true, blankZero: true }],
];
const VALORES: Array<number | string> = [0, 5, "", 1234.5];
const DIGITADO = ["", "-", ".", "-.", "7", "7,5", "7.5", "-3", "abc", "12a", "1,2,3", "0", "00,10"];

async function trilha(props: Record<string, unknown>, value: number | string): Promise<string[]> {
  const recebidos: string[] = [];
  const m = await montar(createElement(NumberInput, { ...props, value, onChange: (e) => recebidos.push(e.target.value) }));
  desmontar = m.desmontar;
  const campo = m.container.querySelector("input")!;
  const out: string[] = [`repouso=${campo.value}`];
  const fire = async (tipo: string) => { await act(async () => { campo.dispatchEvent(new FocusEvent(tipo, { bubbles: true })); }); };
  await fire("focusin");
  out.push(`foco=${campo.value}`);
  for (const t of DIGITADO) {
    const antes = recebidos.length;
    await digitar(campo, t);
    out.push(`${JSON.stringify(t)} -> campo=${campo.value} onChange=${recebidos.length > antes ? JSON.stringify(recebidos[recebidos.length - 1]) : "(nada)"}`);
  }
  await fire("focusout");
  out.push(`blur=${campo.value}`);
  await desmontar();
  desmontar = null;
  return out;
}

const GOLDEN: Record<string, string[]> = {
  "padrão · valor 0": ["repouso=0,00", "foco=0", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur=0,00"],
  "padrão · valor 5": ["repouso=5,00", "foco=5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur=5,00"],
  "padrão · valor \"\"": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur="],
  "padrão · valor 1234.5": ["repouso=1.234,50", "foco=1234,5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur=1.234,50"],
  "integer · valor 0": ["repouso=0", "foco=0", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur=0"],
  "integer · valor 5": ["repouso=5", "foco=5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur=5"],
  "integer · valor \"\"": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur="],
  "integer · valor 1234.5": ["repouso=1.234", "foco=1234", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur=1.234"],
  "blankZero · valor 0": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur="],
  "blankZero · valor 5": ["repouso=5,00", "foco=5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur=5,00"],
  "blankZero · valor \"\"": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur="],
  "blankZero · valor 1234.5": ["repouso=1.234,50", "foco=1234,5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=. onChange=\"0\"", "\"-.\" -> campo=-. onChange=\"0\"", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7,5 onChange=\"7.5\"", "\"7.5\" -> campo=7.5 onChange=\"7.5\"", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=00,10 onChange=\"00.10\"", "blur=1.234,50"],
  "integer+blankZero · valor 0": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur="],
  "integer+blankZero · valor 5": ["repouso=5", "foco=5", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur=5"],
  "integer+blankZero · valor \"\"": ["repouso=", "foco=", "\"\" -> campo= onChange=(nada)", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur="],
  "integer+blankZero · valor 1234.5": ["repouso=1.234", "foco=1234", "\"\" -> campo= onChange=\"0\"", "\"-\" -> campo=- onChange=\"0\"", "\".\" -> campo=- onChange=(nada)", "\"-.\" -> campo=- onChange=(nada)", "\"7\" -> campo=7 onChange=\"7\"", "\"7,5\" -> campo=7 onChange=(nada)", "\"7.5\" -> campo=7 onChange=(nada)", "\"-3\" -> campo=-3 onChange=\"-3\"", "\"abc\" -> campo=-3 onChange=(nada)", "\"12a\" -> campo=-3 onChange=(nada)", "\"1,2,3\" -> campo=-3 onChange=(nada)", "\"0\" -> campo=0 onChange=\"0\"", "\"00,10\" -> campo=0 onChange=(nada)", "blur=1.234"],
};

describe("NumberInput sem keepEmpty = o de antes (a opção nova não vaza para as outras telas)", () => {
  it("tabela de teclas × modos × valores iniciais", async () => {
    const got: Record<string, string[]> = {};
    for (const [nome, props] of MODOS) for (const v of VALORES) got[`${nome} · valor ${JSON.stringify(v)}`] = await trilha(props, v);
    expect(got).toEqual(GOLDEN);
  });

  it("keepEmpty: false explícito também é o padrão (não é só 'prop ausente')", async () => {
    for (const v of VALORES) expect(await trilha({ keepEmpty: false }, v)).toEqual(await trilha({}, v));
  });
});
