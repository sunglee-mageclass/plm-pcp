// Importar — Fase B: comparação ANTES → DEPOIS de um item que casa (`existe`/alvo escolhido). PURO (sem React/Supabase).
//
//   compararComAlvo(entidade, alvo, descritor) → DiffCampo[]
//     `de`   = o valor ATUAL do item no cadastro (`alvo.atual`, preenchido pelo `analisarBanco`); nos campos com valor AUTOMÁTICO/
//              HERDADO (título, preço anterior, keywords) é o valor EFETIVO (o que a loja/Export enxerga), nunca o gravado NULL.
//     `para` = o que a RPC gravaria: célula vazia NÃO muda; nome NUNCA muda (não está em `descritor.comparar`); o resto é o valor da
//              planilha (a RPC faz COALESCE). Só entra `de ≠ para`.
//     + os campos que o Export trouxe e o Importar NÃO grava (`_exportSoLeitura`) como `alteravel:false`.
//
//   RULING R3 (P1 — bug de dado): a planilha do Export traz o valor JÁ RESOLVIDO de título/preço anterior/keywords. Mandar esse valor
//   à RPC faria o card ir de NULL (herdado/automático) para texto LITERAL — quebra a herança. Por isso (a) o `de` é o EFETIVO, então
//   "planilha == efetivo" cai fora do diff, e (b) o envio usa o diff: `cabecalhoParaEnvio` manda à RPC SÓ os campos `soSeDifere` que
//   realmente mudam; campo `heranca` sem o efetivo conhecido não vai nunca.
import { cabecalhoParaRpc } from "./decisao";
import { ROTULO_SKU_DA_COR, soLeituraDaLinha } from "./export-adapter";
import type { CampoComparavel, DiffCampo, EntidadeAgregada, EntityImportDescriptor, ItemCitado, ValorAtual } from "./types";

const aparado = (v: unknown): string => (v == null ? "" : String(v).trim());

/** Número p/ exibir ("," decimal): `casas` fixas (preço = 2) ou, sem `casas`, até 4 casas sem zeros à direita. */
export function formatarNumero(n: number, casas?: number): string {
  const t = casas != null ? n.toFixed(casas) : String(Math.round(n * 10000) / 10000);
  return t.replace(".", ",");
}

/** Valor da planilha como número comparável, ou `null` = vazio (nada a mudar). `0` conta como vazio em `zeroVazio`. */
function paraNumero(v: unknown, c: CampoComparavel): number | null {
  if (v == null || aparado(v) === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  if (c.zeroVazio && n === 0) return null;
  return n;
}

const numAtual = (a: ValorAtual | undefined): number | null => {
  if (!a || a.valor == null || aparado(a.valor) === "") return null;
  const n = Number(a.valor);
  return Number.isFinite(n) ? n : null;
};

/** Mesma quantia? (vazio ≡ 0; diferença menor que meia unidade da última casa é "igual"). */
function numerosIguais(de: number | null, para: number, casas?: number): boolean {
  const tol = casas != null ? 0.5 * Math.pow(10, -casas) : 1e-9;
  return Math.abs((de ?? 0) - para) < tol;
}

function textoDeIdPara(ent: EntidadeAgregada, c: CampoComparavel, id: unknown): string {
  const raw = ent.linhas?.[0] ?? ent.raw;
  const digitado = c.textoKey ? aparado((raw as Record<string, unknown>)[c.textoKey]) : "";
  return digitado || String(id);
}

/** Campos do Export que o Importar não grava (1º valor não vazio entre as linhas da entidade; "SKU da cor" varia por cor → fora). */
function naoAlteraveis(ent: EntidadeAgregada): DiffCampo[] {
  const vistos = new Map<string, string>();
  for (const l of ent.linhas && ent.linhas.length > 0 ? ent.linhas : [ent.raw]) {
    for (const [rotulo, texto] of Object.entries(soLeituraDaLinha(l))) {
      if (rotulo === ROTULO_SKU_DA_COR) continue;
      const t = aparado(texto);
      if (t && !vistos.has(rotulo)) vistos.set(rotulo, t);
    }
  }
  return [...vistos].map(([rotulo, texto]) => ({ campo: rotulo, rotulo, de: null, para: texto, alteravel: false }));
}

export function compararComAlvo(
  ent: EntidadeAgregada,
  alvo: ItemCitado | undefined,
  desc: Pick<EntityImportDescriptor, "comparar">,
): DiffCampo[] {
  const out: DiffCampo[] = [];
  const atual = alvo?.atual;
  if (alvo && atual && desc.comparar) {
    for (const c of desc.comparar) {
      const bruto = c.para ? c.para(ent.cabecalho) : ent.cabecalho[c.campo];
      const a = atual[c.campo];
      let para: string; // texto exibido
      let mudou: boolean;

      if (c.tipo === "numero") {
        const n = paraNumero(bruto, c);
        if (n === null) continue; // a planilha não traz valor: nada a mudar
        para = formatarNumero(n, c.casas);
        mudou = !!a && !a.indisponivel && !numerosIguais(numAtual(a), n, c.casas);
      } else if (c.tipo === "id") {
        if (bruto == null || bruto === "") continue;
        para = textoDeIdPara(ent, c, bruto);
        mudou = !!a && !a.indisponivel && (a.valor ?? null) !== String(bruto);
      } else {
        const t = aparado(bruto);
        if (!t) continue;
        para = t;
        mudou = !!a && !a.indisponivel && aparado(a.valor) !== t;
      }

      // sem o atual/efetivo (não calculado ou indisponível): informativo, NUNCA decide nem envia
      if (!a || a.indisponivel) {
        out.push({ campo: c.campo, rotulo: c.rotulo, de: null, para, alteravel: false });
        continue;
      }
      if (!mudou) continue;

      const deNum = c.tipo === "numero" ? numAtual(a) : null;
      const de =
        c.tipo === "numero" ? (deNum === null ? null : formatarNumero(deNum, c.casas))
        : c.tipo === "id" ? (aparado(a.texto ?? a.valor) || null)
        : aparado(a.valor) || null;
      out.push({ campo: c.campo, rotulo: c.rotulo, de, para, alteravel: true });
    }
  }
  return [...out, ...naoAlteraveis(ent)];
}

/** Nenhuma alteração gravável (só há não-alteráveis ou nada muda). */
export function semAlteracao(diff: readonly DiffCampo[]): boolean {
  return !diff.some((d) => d.alteravel);
}

/** Chaves (`campo`) que o envio deve mandar: as alteráveis que realmente mudam. */
export function camposParaEnviar(diff: readonly DiffCampo[]): string[] {
  return diff.filter((d) => d.alteravel).map((d) => d.campo);
}

/**
 * `_cabecalho` que vai à RPC (substitui `cabecalhoParaRpc` nas entidades que comparam). Item NOVO / sem alvo: igual a antes (tudo o que
 * veio preenchido). Item que CASA (`alvo`): os campos `soSeDifere`/`heranca` só vão se REALMENTE diferem do atual/efetivo (Ruling R3);
 * sem o atual do alvo, o que é `heranca` NÃO vai (nunca mandar valor resolvido sem saber o efetivo); o resto segue como antes.
 */
export function cabecalhoParaEnvio(
  ent: EntidadeAgregada,
  alvo: ItemCitado | undefined,
  desc: Pick<EntityImportDescriptor, "comparar">,
): Record<string, unknown> {
  const out = cabecalhoParaRpc(ent.cabecalho);
  if (!alvo || !desc.comparar) return out;
  if (!alvo.atual) {
    for (const c of desc.comparar) if (c.heranca) delete out[c.campo];
    return out;
  }
  const enviar = new Set(camposParaEnviar(compararComAlvo(ent, alvo, desc)));
  for (const c of desc.comparar) if ((c.soSeDifere || c.heranca) && !enviar.has(c.campo)) delete out[c.campo];
  return out;
}
