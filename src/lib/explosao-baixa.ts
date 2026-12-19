// O que muda a BAIXA DE ESTOQUE quando se salva a Explosão de um produto JÁ ENVIADO (Deploy B; plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1–D5).
// Puro e sem React: a tela só usa isto para ANTECIPAR a pergunta "isto muda a baixa de estoque?" — quem decide de verdade é o banco (`salvar_explosao`, migration 700000).
// Anti-drift TS ⇄ SQL: tests/fixtures/explosao-baixa-casos.ts (mesmos casos nos dois lados). Mexeu na regra? Mexe no TS, no SQL e na fixture.
//
// A regra (a mesma do banco):
//   1. "Mudou" = GRAVADO antes × o que ficaria gravado DEPOIS do Salvar. Folhas não contam (nem fazem parte da entrada).
//   2. VAZIO ≠ 0 em AVIAMENTO e INSUMO: a comparação é por igualdade de valor com `null` à parte (como `IS DISTINCT FROM`); nunca `?? 0` nem `|| 0`.
//      null → 0 muda, 0 → null muda (e é recusado pelo banco: ver `esvazia`), null → null não muda.
//      No TECIDO a metragem gravada VAZIA vale 0 (o banco compara `coalesce(metragem_enviada, 0)`): null → 0 NÃO muda, e "de 0 m para 5 m" é o que a janela mostra.
//   3. PRECISÃO = a das colunas: numeric(10,2) (`cad_tecido_variantes.metragem_enviada`, migration 20260611163739 l.182; `cad_aviamentos.quantidade_separar` e
//      `cad_etiquetas.quantidade_enviar`, l.203–204 e 20260617190000 l.13; os gravadores fazem `ROUND(…, 2)`, migration 20261231420000). O valor do rascunho é
//      arredondado a 2 casas, meio para CIMA (afastando do zero, como o cast/ROUND do Postgres), PELO TEXTO decimal — `toFixed`/`roundTo` erram o empate (1,005).
//      Diferença menor que meio centavo e ponto flutuante (0,1 + 0,2 × 0,3) NÃO são mudança. A comparação é em CENTAVOS INTEIROS.
//   4. A chave de cada linha é o ID estável (id da variante do CAD; par aviamento × variante; id da linha de insumo), NUNCA a posição.
//   5. Linha gravada que não vai no rascunho conserva; chave do rascunho sem linha gravada é ignorada (os gravadores só fazem UPDATE das linhas que casam).
//   6. Metragem: valor ausente, `undefined`, `null` ou não finito no rascunho = "a tela não informou" → o banco conserva o gravado (COALESCE) → não muda.
//      Aviamento e insumo: `null` = VAZIO (a linha fica vazia); `undefined` = a chave nem vai no JSON → conserva; número negativo vira 0 (GREATEST(x, 0)).
//   7. Insumo com "por tamanho" (D3: "a enviar por linha de insumo E por tamanho"; regra do dono): o estoque lê o MAPA `enviar_por_tamanho` {tamanho: qtd}, então muda se o TOTAL mudou OU o
//      MAPA mudou (tamanho a mais, a menos ou com outro valor; vazio ↔ preenchido). Cada tamanho na mesma precisão (centavos), tamanho AUSENTE ≠ tamanho 0, ordem das chaves não importa.
//      O mapa só entra se vier no rascunho (`insumosPorTamanho[chave]`): ausente/`undefined` = conserva; `null` ou `{}` = LIMPA. A coluna é NOT NULL DEFAULT '{}': `null` = `{}` = sem mapa.
//   8. "Vazio" do insumo = total NULL E mapa vazio (a regra do portão `_explosao_exige_conferencia`): `esvazia` = estava conferido (total ou mapa) e fica vazio. "Mapa vazio" = SEM NENHUMA CHAVE
//      (o portão compara com `'{}'`): `{"P": null}` já é conferência para o portão, `esvazia` e `semConferenciaDepois` seguem isso (`temMapa`).
//      ⚠️ Já a comparação de VALOR (item 7, `mapaEmCentavos`) trata tamanho com valor nulo/não numérico como tamanho AUSENTE; então `{"P": null}` → `{}` não gera linha de mudança aqui (o banco, que
//      compara o jsonb, veria mudança). Nenhuma tela grava o mapa hoje, então só aparece se a Task 1 passar a gravá-lo: ela deve normalizar (tirar o que não é número) ou recusar o item antes de comparar.
//   9. "Passa na conferência?" é outra pergunta que "muda a baixa?": com `_enviar = true` o banco recusa (`explosao_sem_conferencia`) QUALQUER Salvar que deixe uma linha de aviamento/insumo vazia,
//      mesmo uma que já estava vazia e que ninguém tocou (outra linha mudou e a janela abriu). `semConferenciaDepois` responde isso sobre o estado DEPOIS do rascunho; a janela só confirma com a lista vazia.
import { semConferencia, type Conferido } from "@/lib/explosao-conferencia";

/** O que o banco ou a tela entrega: número, numeric em texto ("100.00") ou vazio. */
export type Cru = number | string | null | undefined;

/** Uma linha GRAVADA (a base da comparação). `valor` vem CRU do CAD: `null` = vazio. Aviamento = valor do GRUPO (aviamento × variante: vazio só se TODAS as linhas são vazias, senão a soma). */
export type LinhaBase = {
  chave: string;
  rotulo: string;
  valor: Cru;
  /** só a conferência (`semConferenciaDepois`) olha: `false` = não há onde gravar (ex.: grupo de aviamento sem linha no CAD) e o portão do banco não a cobra. Ausente = conferível. */
  conferivel?: boolean;
};
/** O mapa por tamanho {tamanho: qtd}: o `enviar_por_tamanho` do insumo. Valor que não é número é como se o tamanho não existisse. */
export type PorTamanhoCru = Readonly<Record<string, Cru>>;
/** Linha de insumo: o total + o mapa por tamanho gravado (`null`/`undefined`/`{}` = sem mapa). */
export type LinhaInsumoBase = LinhaBase & { porTamanho?: PorTamanhoCru | null };
export type BaixaBase = {
  /** `cad_tecido_variantes`: chave = id da variante do CAD; valor = `metragem_enviada` GRAVADA (NULL possível na coluna — a tela a coage a 0, o gravado cru é o que vale aqui). */
  tecido: ReadonlyArray<LinhaBase>;
  /** par aviamento × variante: chave = `chaveVarianteAviamento(aviamento_id, variante_aviamento_id)`; valor = `valorDoGrupo` das linhas do CAD. */
  aviamentos: ReadonlyArray<LinhaBase>;
  /** `cad_etiquetas`: chave = id da linha; valor = `quantidade_enviar` GRAVADO; `porTamanho` = `enviar_por_tamanho` GRAVADO. */
  insumos: ReadonlyArray<LinhaInsumoBase>;
};
/** O rascunho = o que o Salvar MANDARIA (chave → valor; chave ausente = a linha nem vai). Cada bloco é opcional. */
export type BaixaRascunho = {
  tecido?: Readonly<Record<string, Cru>>;
  aviamentos?: Readonly<Record<string, Cru>>;
  insumos?: Readonly<Record<string, Cru>>;
  /** o `enviar_por_tamanho` de cada insumo que o Salvar manda: chave ausente/`undefined` = o mapa nem vai (conserva); `null` ou `{}` = limpa; senão é o mapa INTEIRO novo. */
  insumosPorTamanho?: Readonly<Record<string, PorTamanhoCru | null | undefined>>;
};

export type MudancaLinha = {
  chave: string;
  rotulo: string;
  /** só nas linhas do mapa por tamanho (insumo): o tamanho que mudou — `rotulo` já vem como "<insumo> · <cor> · <tamanho>"; sem ele, é a linha do total */
  tamanho?: string;
  /** o gravado (2 casas); `null` = vazio */
  de: Conferido;
  /** o que ficaria gravado (2 casas); `null` = vazio */
  para: Conferido;
  /** passou de NÚMERO (inclusive 0) para VAZIO: depois de enviado o banco RECUSA (só aviamento e insumo; metragem nunca esvazia) */
  esvazia: boolean;
};
export type MudancaDeEstoque = { tecido: MudancaLinha[]; aviamentos: MudancaLinha[]; insumos: MudancaLinha[] };

const temChave = (o: object | undefined, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** O valor que o rascunho manda para a chave; `undefined` = a chave nem vai (ou vai `undefined`, que some no JSON): o banco conserva. */
const doRascunho = (r: Readonly<Record<string, Cru>> | undefined, k: string): Cru => (temChave(r, k) ? (r as Readonly<Record<string, Cru>>)[k] : undefined);
/** O mapa por tamanho que o rascunho manda para o insumo; `undefined` = nem vai (conserva); `null` ou `{}` = limpa. */
const mapaDoRascunho = (r: BaixaRascunho["insumosPorTamanho"], k: string): PorTamanhoCru | null | undefined => (temChave(r, k) ? (r as NonNullable<BaixaRascunho["insumosPorTamanho"]>)[k] : undefined);
/** O mapa tem ALGUMA chave? É a regra do portão do banco (`enviar_por_tamanho = '{}'` é vazio; o resto, até `{"P": null}`, já é conferência). */
const temMapa = (m: PorTamanhoCru | null | undefined): boolean => !!m && typeof m === "object" && Object.keys(m).length > 0;

/**
 * Valor em CENTAVOS INTEIROS, como o banco o grava em numeric(10,2); `null` = vazio (ou não é um número). `naoNegativo` = a trava dos gravadores de aviamento e insumo
 * (`GREATEST(x, 0)` ANTES do `ROUND`); a metragem não a tem. Arredonda PELO TEXTO decimal (o empate de meio centavo sobe, afastando do zero).
 */
export function emCentavos(v: Cru, naoNegativo: boolean): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const x = naoNegativo && n < 0 ? 0 : n;
  const a = Math.abs(x);
  const texto = String(a);
  // notação exponencial (1e-9, 1.5e-7): não dá para emendar "e2"; é minúsculo demais para o empate importar
  const c = /e/i.test(texto) ? Math.round(a * 100) : Math.round(Number(`${texto}e2`));
  return x < 0 && c !== 0 ? -c : c;
}
const deCentavos = (c: number | null): Conferido => (c === null ? null : c / 100);

function bloco(base: ReadonlyArray<LinhaBase>, rascunho: Readonly<Record<string, Cru>> | undefined, ehTecido: boolean): MudancaLinha[] {
  const out: MudancaLinha[] = [];
  for (const l of base) {
    const r = doRascunho(rascunho, l.chave);
    if (r === undefined) continue; // a linha nem vai no payload, ou vai `undefined` (some no JSON): conserva (aviamento e insumo também)
    const depois = emCentavos(r, !ehTecido);
    if (ehTecido && depois === null) continue; // metragem null/não finita = a tela não informou: o banco conserva o gravado
    // Aviamento e insumo: o gravado nunca é "corrigido" (null continua vazio ≠ 0). Tecido: metragem gravada vazia vale 0 (`coalesce(metragem_enviada, 0)` no banco).
    const antes = ehTecido ? (emCentavos(l.valor, false) ?? 0) : emCentavos(l.valor, false);
    if (antes === depois) continue;
    out.push({ chave: l.chave, rotulo: l.rotulo, de: deCentavos(antes), para: deCentavos(depois), esvazia: antes !== null && depois === null });
  }
  return out;
}

/** O mapa por tamanho em centavos: só entra tamanho com valor numérico (ausente ≠ 0); a ordem das chaves é a do objeto. */
function mapaEmCentavos(m: PorTamanhoCru | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  if (!m || typeof m !== "object") return out;
  for (const k of Object.keys(m)) {
    const c = emCentavos(m[k], false);
    if (c !== null) out.set(k, c);
  }
  return out;
}

/** Insumo: a linha do TOTAL (se mudou) e, depois, uma linha por tamanho do mapa que mudou (os do gravado, na ordem dele; depois os que só existem no novo). */
function blocoInsumos(base: ReadonlyArray<LinhaInsumoBase>, rascunho: Readonly<Record<string, Cru>> | undefined, porTamanho: BaixaRascunho["insumosPorTamanho"]): MudancaLinha[] {
  const out: MudancaLinha[] = [];
  for (const l of base) {
    const rTotal = doRascunho(rascunho, l.chave);
    const rMapa = mapaDoRascunho(porTamanho, l.chave);
    if (rTotal === undefined && rMapa === undefined) continue; // nem o total nem o mapa vão no payload: conserva
    const antesT = emCentavos(l.valor, false); // o gravado nunca é "corrigido": null continua vazio
    const depoisT = rTotal === undefined ? antesT : emCentavos(rTotal, true);
    const mapaAntes = mapaEmCentavos(l.porTamanho);
    const mapaDepois = rMapa === undefined ? mapaAntes : mapaEmCentavos(rMapa);
    // vazio = total NULL e mapa sem NENHUMA chave (regra do portão de conferência: `temMapa`); esvazia = estava conferido e fica vazio — marcado UMA vez por insumo, na 1ª linha
    const esvaziaInsumo = (antesT !== null || temMapa(l.porTamanho)) && depoisT === null && !temMapa(rMapa === undefined ? l.porTamanho : rMapa);
    let marcou = false;
    const marca = () => {
      const e = esvaziaInsumo && !marcou;
      if (e) marcou = true;
      return e;
    };
    if (antesT !== depoisT) {
      out.push({ chave: l.chave, rotulo: l.rotulo, de: deCentavos(antesT), para: deCentavos(depoisT), esvazia: marca() });
    }
    const tamanhos = [...mapaAntes.keys(), ...[...mapaDepois.keys()].filter((k) => !mapaAntes.has(k))];
    for (const t of tamanhos) {
      const a = mapaAntes.has(t) ? (mapaAntes.get(t) as number) : null; // ausente é ausente (null), nunca 0
      const d = mapaDepois.has(t) ? (mapaDepois.get(t) as number) : null;
      if (a === d) continue;
      out.push({ chave: l.chave, rotulo: `${l.rotulo} · ${t}`, tamanho: t, de: deCentavos(a), para: deCentavos(d), esvazia: marca() });
    }
  }
  return out;
}

/** O que o Salvar mudaria na baixa de estoque, nos 3 blocos (tecido, aviamentos, insumos), na ORDEM da base. Vazio em todos = salvar como hoje, sem pergunta. */
export function mudancaDeEstoque(base: BaixaBase, rascunho: BaixaRascunho): MudancaDeEstoque {
  return {
    tecido: bloco(base.tecido, rascunho.tecido, true),
    aviamentos: bloco(base.aviamentos, rascunho.aviamentos, false),
    insumos: blocoInsumos(base.insumos, rascunho.insumos, rascunho.insumosPorTamanho),
  };
}

/** Uma linha de aviamento ou insumo que fica VAZIA depois do Salvar (ninguém conferiu: o portão do envio a recusa). */
export type LinhaSemConferencia = { bloco: "aviamentos" | "insumos"; chave: string; rotulo: string };

/** O total de uma linha DEPOIS do Salvar, em centavos (`null` = vazio): chave que nem vai ou `undefined` conserva o gravado; `null`, texto ou não finito esvazia; negativo vira 0. */
function totalDepois(l: LinhaBase, rascunho: Readonly<Record<string, Cru>> | undefined): number | null {
  const r = doRascunho(rascunho, l.chave);
  return r === undefined ? emCentavos(l.valor, false) : emCentavos(r, true);
}

/**
 * As linhas de aviamento e de insumo (nessa ordem, na ordem da base) que ficariam VAZIAS depois do Salvar: é o que a janela da Explosão já enviada usa para "pode confirmar?" —
 * lista vazia = passa; com linha, o banco recusaria (`explosao_sem_conferencia`) e a janela lista os nomes. Vale para QUALQUER Salvar que mexa em estoque, também para a linha que já
 * estava vazia e que ninguém tocou. O estado "depois" usa as mesmas regras de `mudancaDeEstoque` (conserva, esvazia, negativo = 0) e a regra do portão: 0 é conferido; insumo com mapa por
 * tamanho (gravado, ou o que o rascunho manda) não conta como vazio; linha `conferivel: false` não conta. O tecido não entra (metragem nunca esvazia).
 */
export function semConferenciaDepois(base: BaixaBase, rascunho: BaixaRascunho): LinhaSemConferencia[] {
  const linhas = [
    ...base.aviamentos.map((l) => ({
      bloco: "aviamentos" as const, chave: l.chave, rotulo: l.rotulo,
      valor: deCentavos(totalDepois(l, rascunho.aviamentos)),
      conferivel: l.conferivel !== false,
    })),
    ...base.insumos.map((l) => {
      const rMapa = mapaDoRascunho(rascunho.insumosPorTamanho, l.chave);
      return {
        bloco: "insumos" as const, chave: l.chave, rotulo: l.rotulo,
        valor: deCentavos(totalDepois(l, rascunho.insumos)),
        conferivel: l.conferivel !== false && !temMapa(rMapa === undefined ? l.porTamanho : rMapa),
      };
    }),
  ];
  return semConferencia(linhas).map(({ bloco, chave, rotulo }) => ({ bloco, chave, rotulo }));
}

/** Alguma linha mexe no estoque? (a janela só abre se sim) */
export function mudaEstoque(m: MudancaDeEstoque): boolean {
  return m.tecido.length > 0 || m.aviamentos.length > 0 || m.insumos.length > 0;
}

/** As linhas que passariam de número para vazio (aviamentos e depois insumos): o banco recusa, a janela não deve confirmar. */
export function linhasQueEsvaziam(m: MudancaDeEstoque): MudancaLinha[] {
  return [...m.aviamentos, ...m.insumos].filter((l) => l.esvazia);
}

// ── Textos da confirmação ("Isto muda a baixa de estoque") ───────────────────────────────────────────────────────────────────────────────────────

/** Quantidade escrita para a pessoa: vazio = "vazio" (NUNCA "0,00" — o `fmtNum(null)` devolveria isso); 0 = "0"; até 2 casas, vírgula decimal. `unidade` (ex.: " m") só vai em número. */
export function textoQtd(v: Conferido, unidade = ""): string {
  if (v === null) return "vazio";
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${unidade}`;
}

export type BlocoResumo = {
  bloco: "tecido" | "aviamentos" | "insumos";
  titulo: string;
  /** frase extra do bloco (ou `null`) */
  nota: string | null;
  /** "Rótulo — de X para Y" */
  linhas: string[];
};

/** As linhas "de X para Y" da janela, SÓ dos blocos que mudaram, na ordem tecido, aviamentos, insumos. Vazio escrito "vazio". */
export function resumoConfirmacao(m: MudancaDeEstoque): BlocoResumo[] {
  // linha do mapa por tamanho: "<insumo> · <cor> · M — a enviar: de 100 para 50" (o mesmo rótulo do registro); as demais: "Rótulo — de X para Y"
  const linha = (l: MudancaLinha, un: string) =>
    l.tamanho !== undefined
      ? `${l.rotulo} — a enviar: de ${textoQtd(l.de, un)} para ${textoQtd(l.para, un)}`
      : `${l.rotulo} — de ${textoQtd(l.de, un)} para ${textoQtd(l.para, un)}`;
  const out: BlocoResumo[] = [];
  if (m.tecido.length > 0) {
    out.push({ bloco: "tecido", titulo: "Tecido", nota: "A baixa de tecido será refeita.", linhas: m.tecido.map((l) => linha(l, " m")) });
  }
  if (m.aviamentos.length > 0) {
    out.push({ bloco: "aviamentos", titulo: "Aviamentos", nota: null, linhas: m.aviamentos.map((l) => linha(l, "")) });
  }
  if (m.insumos.length > 0) {
    out.push({ bloco: "insumos", titulo: "Insumos", nota: null, linhas: m.insumos.map((l) => linha(l, "")) });
  }
  return out;
}

/** A situação do produto na hora de mexer na baixa (RF-8: passou do corte pode, "com um aviso em destaque e o registro de quem mudou"). */
export type SituacaoDoProduto = { servico?: boolean | null; cqPre?: boolean | null; cqPos?: boolean | null; lancado?: boolean | null };

/** Os avisos em destaque da janela; lista vazia = produto que ainda não passou do corte (sem aviso). */
export function avisosDaSituacao(s: SituacaoDoProduto): string[] {
  const out: string[] = [];
  if (s.servico === true) out.push("Este produto já tem serviço lançado.");
  if (s.cqPre === true) out.push("O CQ Pré deste produto já está confirmado.");
  if (s.cqPos === true) out.push("O CQ Pós deste produto já está confirmado.");
  if (s.lancado === true) out.push("Este produto já foi lançado.");
  return out;
}

// ── Rótulos do registro na Auditoria ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Os 2 verbos que o registro da baixa grava (`_audit_acao`, plano D6): `alterou_baixa` (a quantidade mudou) e `refez_baixa` (nada mudou: Reenviar). Chegam com `acao = 'editar'`,
 * então `ACAO_META` não os distingue; o texto da coluna `verbo` sai daqui até a Auditoria global (`src/lib/auditoria/verbos.ts`, VERBOS fechado) listá-los.
 */
export const ROTULO_VERBO_BAIXA = { alterou_baixa: "Alterou a baixa de estoque", refez_baixa: "Refez a baixa de estoque" } as const;

// As linhas do registro têm o RÓTULO como chave (plano D6): "<aviamento> · <variante> — a separar", "<insumo> · <cor> — a enviar" (par repetido ganha " (2)", do 64º),
// "<tecido> · <cor> — enviada (m)" / "— baixada (m)" / "— falta (m)" (par repetido também ganha " (2)": "— baixada (m) (2)"). Os valores vão em número (vazio = null).
const RE_CONFERIDA = / — a (?:separar|enviar)(?: \(\d+\))?$/;
const RE_METROS = / — (?:enviada|baixada|falta) \(m\)(?: \(\d+\))?$/; // o D6 do tecido repete se 2 variantes têm o mesmo nome: `_explosao_foto` acrescenta " (2)"

/**
 * O valor de uma linha do registro da baixa, escrito para a pessoa — ou `null` se a linha NÃO é dessas (quem chama segue o caminho de sempre). Aviamento e insumo: vazio
 * = "vazio" (não "—": vazio é diferente de 0), 0 = "0". Tecido sem valor devolve `null` (cai no "—" de sempre). Número com vírgula, até 2 casas.
 */
export function valorDoRegistroDaBaixa(campo: string, v: unknown): string | null {
  const conferida = RE_CONFERIDA.test(campo);
  if (!conferida && !RE_METROS.test(campo)) return null;
  if (v === null || v === undefined || v === "") return conferida ? "vazio" : null;
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? textoQtd(n) : null;
}
