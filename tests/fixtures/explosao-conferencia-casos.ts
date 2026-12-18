// Casos COMPARTILHADOS do "a separar" do GRUPO de aviamento (aviamento × variante no CAD), vazio × 0 (Explosão sem pré-preencher;
// desenho docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md §12):
//   tests/unit/explosao-conferencia.test.ts       → `valorDoGrupo` (TS, src/lib/explosao-conferencia.ts)
//   tests/integration/explosao-conferencia.test.ts → `public._explosao_exige_conferencia(cad_id)` (SQL) contra os MESMOS casos
// Regra: NULL = ninguém conferiu; número (inclusive 0) = conferido. O grupo é vazio SÓ se TODAS as linhas do CAD são NULL;
// senão o valor é a soma, e linha vazia dentro de grupo conferido conta 0. `valor === null` ⇔ o servidor trata o grupo como vazio.
// Mudou a regra? Mude TS, SQL e AQUI.

export type CasoGrupo = {
  nome: string;
  /** `quantidade_separar` de cada linha do CAD do grupo (null = vazio). */
  linhas: (number | null)[];
  /** valor do grupo: null = vazio (ninguém conferiu); número = conferido (soma, vazio conta 0). */
  valor: number | null;
};

export const CASOS_GRUPO: CasoGrupo[] = [
  { nome: "1 linha vazia → grupo vazio", linhas: [null], valor: null },
  { nome: "2 linhas vazias → grupo vazio", linhas: [null, null], valor: null },
  { nome: "1 linha com 0 → conferido 0", linhas: [0], valor: 0 },
  { nome: "1 linha com 164,32 → 164,32", linhas: [164.32], valor: 164.32 },
  { nome: "par repetido 10 e 0 → 10 (o 0 estrutural soma)", linhas: [10, 0], valor: 10 },
  { nome: "vazia e 5 → 5 (vazio dentro de grupo conferido conta 0)", linhas: [null, 5], valor: 5 },
  { nome: "0 e vazia → conferido 0", linhas: [0, null], valor: 0 },
];
