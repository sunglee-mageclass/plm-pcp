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
import { assinaturaVariante } from "./aggregate";
import { dataBrDeIso } from "./data-iso";
import { ROTULO_SKU_DA_COR, chaveCorShooting, shootingImportDaLinha, soLeituraDaLinha } from "./export-adapter";
import type {
  CampoComparavel, DiffCampo, EntidadeAgregada, EntityImportDescriptor, ItemCitado, ShootingPorCor, ShootingPorOrdem, ValorAtual,
} from "./types";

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

// ───────────────────────── Fase C: shooting POR COR (2º canal, `shooting_definir`) ─────────────────────────
// O arquivo baixado do Export NÃO traz a `ordem` da variante: a planilha vem chaveada pela COR (`_shootingImport`, cor base + apelido) e
// a `ordem` sai do CADASTRO (`ItemCitado.ordemPorSig`, de `produto_*_variantes`). Aqui só se PREPARA o diff e o payload — quem envia é o engine.

/** 1 linha do diff do shooting (compatível com `DiffCampo`: `campo` = "shooting_foto:<chaveCor>" / "shooting_data:<chaveCor>"). */
export type DiffShooting = DiffCampo & {
  tipo: "foto" | "data";
  /** chave da cor na planilha (`chaveCorShooting`). */
  chaveCor: string;
  /** rótulo legível da cor (ex.: "Azul (Azul Bebê)"). */
  cor: string;
  /** `ordem` da variante no cadastro; `null` = a cor não casa nenhuma variante (ou não há como resolver). */
  ordem: number | null;
  /** valor NOVO, cru, p/ o envio: foto (boolean) ou data ISO (string; null = limpar). */
  novo: boolean | string | null;
  /** quando `alteravel:false`: por que (p/ a tela). */
  motivo?: string;
};

export const MOTIVO_SHOOTING_SEM_CQ = "sem Controle de Qualidade";
export const MOTIVO_SHOOTING_COR_NAO_ENCONTRADA = "cor não encontrada no produto";
export const MOTIVO_SHOOTING_INDISPONIVEL = "não foi possível ler o shooting atual";

const simNao = (b: boolean): string => (b ? "Sim" : "Não");

/**
 * Diff do shooting por cor (PURO). Para cada cor da planilha:
 *  • `foto` só é comparada se a coluna "Shooting" EXISTIA (chave `foto` presente — R3); `data` só se "Data de shooting" existia;
 *  • ordem = `mapaCorParaOrdem[chaveCor]`; atual = `atualPorOrdem[ordem]` (ausente = foto Não, sem data — é como o banco guarda);
 *  • só entra o que MUDA (`alteravel:true`); igual ao atual = fora.
 * Não-alteráveis (só informativo, nunca enviados): `atualPorOrdem === null` (card sem CQ), `undefined` (leitura falhou) ou cor sem ordem
 * (não casa nenhuma variante) — nesses casos só listamos o que a planilha PREENCHEU (Sim / uma data): "Não" e data vazia não dizem nada.
 */
export function compararShooting(
  importPorCor: Readonly<ShootingPorCor>,
  mapaCorParaOrdem: Readonly<Record<string, number>>,
  atualPorOrdem: ShootingPorOrdem | null | undefined,
): DiffShooting[] {
  const out: DiffShooting[] = [];
  for (const [chaveCor, item] of Object.entries(importPorCor)) {
    const ordem = mapaCorParaOrdem[chaveCor] ?? null;
    const cor = item.rotulo || chaveCor;
    const base = { chaveCor, cor, ordem };
    const motivoFixo =
      atualPorOrdem === null ? MOTIVO_SHOOTING_SEM_CQ
      : atualPorOrdem === undefined ? MOTIVO_SHOOTING_INDISPONIVEL
      : ordem === null ? MOTIVO_SHOOTING_COR_NAO_ENCONTRADA
      : null;
    const atual = motivoFixo === null && atualPorOrdem && ordem !== null ? (atualPorOrdem[ordem] ?? { foto: false, data: null }) : null;

    if (item.foto !== undefined) {
      const rotulo = `Shooting (${cor})`;
      if (atual) {
        if (atual.foto !== item.foto) {
          out.push({ ...base, tipo: "foto", campo: `shooting_foto:${chaveCor}`, rotulo, de: simNao(atual.foto), para: simNao(item.foto), novo: item.foto, alteravel: true });
        }
      } else if (item.foto) {
        out.push({ ...base, tipo: "foto", campo: `shooting_foto:${chaveCor}`, rotulo, de: null, para: simNao(true), novo: true, alteravel: false, motivo: motivoFixo ?? undefined });
      }
    }
    if (item.data !== undefined) {
      const rotulo = `Data de shooting (${cor})`;
      const nova = item.data ?? null;
      if (atual) {
        if ((atual.data ?? null) !== nova) {
          out.push({ ...base, tipo: "data", campo: `shooting_data:${chaveCor}`, rotulo, de: dataBrDeIso(atual.data), para: dataBrDeIso(nova), novo: nova, alteravel: true });
        }
      } else if (nova) {
        out.push({ ...base, tipo: "data", campo: `shooting_data:${chaveCor}`, rotulo, de: null, para: dataBrDeIso(nova), novo: nova, alteravel: false, motivo: motivoFixo ?? undefined });
      }
    }
  }
  return out;
}

/** O que vai a `shooting_definir` (`_por_variante`): por `ordem`, só as cores que MUDAM e só os campos que a planilha trouxe (R3). */
export function camposShootingParaEnviar(diff: readonly DiffShooting[]): Record<number, { foto?: boolean; data?: string | null }> {
  const out: Record<number, { foto?: boolean; data?: string | null }> = {};
  for (const d of diff) {
    if (!d.alteravel || d.ordem === null) continue;
    const alvo = (out[d.ordem] ??= {});
    if (d.tipo === "foto") alvo.foto = d.novo as boolean;
    else alvo.data = d.novo as string | null;
  }
  return out;
}

/** Shooting da planilha de uma entidade: junta o `_shootingImport` de TODAS as suas linhas (a 1ª que cita a cor vale). `{}` se não traz. */
export function shootingImportDaEntidade(ent: EntidadeAgregada): ShootingPorCor {
  const out: ShootingPorCor = {};
  for (const l of ent.linhas && ent.linhas.length > 0 ? ent.linhas : [ent.raw]) {
    if (!l) continue;
    for (const [k, v] of Object.entries(shootingImportDaLinha(l))) if (!(k in out)) out[k] = v;
  }
  return out;
}

/**
 * Cor da planilha → `ordem` da variante do ITEM do cadastro (`alvo`): casa cor base + apelido da planilha com as variantes RESOLVIDAS da
 * entidade (`cor_id`/`cor_apelido_id`) e destas com as variantes do item (`ordemPorSig`). `ordem < 1` não vale (a RPC aceita 1..1000).
 */
export function mapaCorParaOrdemDaEntidade(ent: EntidadeAgregada, alvo: Pick<ItemCitado, "ordemPorSig">): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of ent.variantes) {
    const ordem = alvo.ordemPorSig?.[assinaturaVariante(v)];
    if (typeof ordem !== "number" || !Number.isInteger(ordem) || ordem < 1) continue;
    const chave = chaveCorShooting(v._corNome as string | undefined, v._apelidoNome as string | undefined);
    if (!(chave in out)) out[chave] = ordem;
  }
  return out;
}

/** Diff do shooting da entidade contra o item que casa. Sem shooting na planilha ou sem alvo (item novo não tem CQ) = `[]`. */
export function compararShootingDaEntidade(ent: EntidadeAgregada, alvo: ItemCitado | undefined): DiffShooting[] {
  if (!alvo) return [];
  const planilha = shootingImportDaEntidade(ent);
  if (Object.keys(planilha).length === 0) return [];
  return compararShooting(planilha, mapaCorParaOrdemDaEntidade(ent, alvo), alvo.shootingAtual);
}
