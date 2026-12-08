// Reforma do Direcionamento — T3: cola PURA entre o detalhe (`DirecionamentoDetail`) e o motor.
//
// A tela já carrega tudo que o motor precisa (grade real, lojas, rótulos de variante, tamanhos, modelo); aqui só se MONTA a
// entrada do motor a partir disso e se decide QUANDO ele pode rodar sozinho. Mora fora do componente para ser testável sem
// router/supabase. PURO (sem I/O, sem React). O servidor do Direcionamento NÃO muda (invariante #10): o plano só preenche o
// RASCUNHO no cliente; o Confirmar segue exigindo Σ = Grade Real no servidor.
import { parseTamanho, type TamanhoTipo } from "@/lib/tamanho";
import type {
  MotivoSemPlano,
  PlanoLoja,
  PlanoModelo,
  PlanoVariante,
} from "@/lib/direcionamento-plano";
import { distribuir, type EntradaDistribuir, type ProdutoContexto } from "./motor";
import { normalizarLeitura, normalizarRegras } from "./tipos";

/** Loja como a tela a carrega (`lojas_direcionamento`). */
export type LojaTela = {
  id: string;
  nome: string;
  ativo: boolean;
  is_default: boolean;
  ordem: number | null;
};

/** O que o detalhe sabe do modelo e é útil às condições das regras. Tudo opcional: o que faltar vira `undefined` (condição falsa). */
export type ModeloParaRegras = {
  /** `modelos.origem`: 'interno' | 'revenda' | 'importado' (ausente = interno). */
  origem?: string | null;
  categoria?: string | null;
  linha?: string | null;
  colecao?: string | null;
  /** `modelos.preco_venda` (varejo) — campo `faixa_preco`. */
  preco?: number | null;
};

export type DadosDetalhe = {
  /** `cad_grades` (variante_numero + grades_reais) — a grade REAL recebida (autoritativa no Confirmar). */
  cadGrades: ReadonlyArray<{
    variante_numero: number;
    grades_reais?: Record<string, unknown> | null;
  }>;
  lojas: readonly LojaTela[];
  /** tamanhos da tela, NA ORDEM da grade (as regras falam da posição). */
  tamanhos: readonly string[];
  tamanhoTipo: TamanhoTipo;
  /** A ORDEM configurada da loja (`tenant_config.tamanhos_grade`, já passada por `tamanhosConfigurados`); `null` = ainda não
   *  chegou / loja sem config. O motor é POSICIONAL: sem a ordem real a tela cairia no fallback (PP|P|M|G|GG) e leria uma grade
   *  PPP|PP|P|M|G|GG na ordem trocada — distribuição errada com Σ = real (falha MUDA). Por isso NÃO há plano sem ela, e tamanho
   *  presente na grade real fora dela também recusa (nunca "extras" anexados em silêncio). */
  ordemConfigurada: readonly string[] | null;
  /** variante_numero → rótulo (o mesmo que a tela mostra). */
  rotuloVariante: Record<number, string>;
  /** `tenant_config.direcionamento_regras` CRU (jsonb) — o motor re-filtra. */
  regras: unknown;
  /** `tenant_config.direcionamento_leitura` CRU (jsonb) — normalizado aqui. */
  leitura: unknown;
  modelo: ModeloParaRegras;
};

export type TipoProduto = "interno" | "revenda" | "importado";

/** `modelos.origem` → valor do campo de condição `tipo_produto`. Origem ausente/desconhecida = interno (regra do resto do sistema). */
export function tipoProdutoDaOrigem(origem: string | null | undefined): TipoProduto {
  return origem === "revenda" || origem === "importado" ? origem : "interno";
}

/** Acessório = a grade inteira é UM tamanho "UN" (grade única, sem tamanho — invariante 13). O motor também infere isto sozinho; a
 *  tela passa explícito para o contrato ficar claro. */
export function ehGradeAcessorio(tamanhos: readonly string[]): boolean {
  if (tamanhos.length !== 1) return false;
  const l = parseTamanho(tamanhos[0]);
  return (l.letra ?? l.numero ?? "").toUpperCase() === "UN";
}

const texto = (v: string | null | undefined): string | undefined => {
  const s = (v ?? "").trim();
  return s === "" ? undefined : s;
};
const numero = (v: number | null | undefined): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

/** `tenant_config.tamanhos_grade` (jsonb cru) → a ordem configurada, ou `null` quando ausente/vazia/malformada (loja sem linha
 *  de config incluída). Derivar do DADO, não do status da query: `maybeSingle` dá sucesso com `null`. */
export function tamanhosConfigurados(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const lista = raw.map((t) => String(t ?? "").trim()).filter((t) => t !== "");
  return lista.length > 0 ? lista : null;
}

/** Algum tamanho presente na grade real NÃO está na ordem configurada? (grade UN de acessório é isenta: não tem tamanho.) */
function tamanhoForaDaOrdem(d: DadosDetalhe): boolean {
  if (ehGradeAcessorio(d.tamanhos)) return false;
  const ordem = new Set(d.ordemConfigurada ?? []);
  return d.cadGrades.some((g) => Object.keys(g.grades_reais ?? {}).some((t) => !ordem.has(t)));
}

/** Monta a entrada do motor com o que a tela já tem. */
export function montarEntradaMotor(d: DadosDetalhe): EntradaDistribuir {
  const gradeReal: Record<number, Record<string, number>> = {};
  const variantes: PlanoVariante[] = [];
  for (const g of d.cadGrades) {
    const vn = g.variante_numero;
    const real: Record<string, number> = {};
    for (const [t, q] of Object.entries(g.grades_reais ?? {})) real[t] = Number(q) || 0;
    gradeReal[vn] = real;
    if (!variantes.some((v) => v.variante_numero === vn))
      variantes.push({
        variante_numero: vn,
        variante_tecido_id: null,
        cor_nome: d.rotuloVariante[vn] ?? null,
        apelido_nome: null,
      });
  }
  variantes.sort((a, b) => (a.variante_numero ?? 0) - (b.variante_numero ?? 0));
  const lojas: PlanoLoja[] = d.lojas.map((l) => ({
    loja_id: l.id,
    nome: l.nome,
    ativo: l.ativo,
    is_default: l.is_default,
    ordem: l.ordem,
  }));
  const produto: ProdutoContexto = {
    num_cores: variantes.length,
    categoria: texto(d.modelo.categoria),
    linha: texto(d.modelo.linha),
    colecao: texto(d.modelo.colecao),
    tipo_produto: tipoProdutoDaOrigem(d.modelo.origem),
    preco: numero(d.modelo.preco),
  };
  return {
    gradeReal,
    variantes,
    lojas,
    tamanhos: [...d.tamanhos],
    tamanho_tipo: d.tamanhoTipo,
    ehAcessorio: ehGradeAcessorio(d.tamanhos),
    regras: Array.isArray(d.regras) ? d.regras : [],
    leitura: normalizarLeitura(d.leitura),
    produto,
  };
}

/** Há ao menos uma regra VÁLIDA e não pausada? Sem isso o motor jogaria tudo na loja de sobra — não é plano, é "não configurado". */
export function temRegrasAtivas(regras: unknown): boolean {
  return normalizarRegras(regras).some((r) => !r.pausada);
}

export type PlanoDoMotor = { plano: PlanoModelo | null; motivo: MotivoSemPlano | null };

/** O plano da tela, pelo MOTOR (vale para interno E comprado). Sem regras ativas / grade real / loja ativa ⇒ sem plano + o motivo. */
export function planoPeloMotor(d: DadosDetalhe): PlanoDoMotor {
  if (!d.ordemConfigurada || d.ordemConfigurada.length === 0 || tamanhoForaDaOrdem(d))
    return { plano: null, motivo: "sem_tamanhos" };
  if (!temRegrasAtivas(d.regras)) return { plano: null, motivo: "sem_regras" };
  if (d.cadGrades.length === 0) return { plano: null, motivo: "sem_grade_real" };
  if (!d.lojas.some((l) => l.ativo)) return { plano: null, motivo: "sem_lojas" };
  return { plano: distribuir(montarEntradaMotor(d)), motivo: null };
}

type FluxoQuery = { fetched: boolean; fetching: boolean; ok: boolean };
type FontesDoPayload = {
  grades: FluxoQuery;
  existing: FluxoQuery;
  lojas: { fetched: boolean; ok: boolean };
};

/** O MERGE 3-vias pode rodar? Só as 3 fontes que formam o payload do Salvar assentaram (grade real, linhas salvas, lojas).
 *  ⚠️ NENHUMA query de REFERÊNCIA entra (tamanhos, regras, modelo, plano) — I1/S1 da revisão T3: o merge roda quando `existing`
 *  chega e NÃO re-roda quando uma referência volta a `fetching=false`; esperá-la o faria ser PULADO num refetch por foco e a
 *  pessoa salvaria com rev novo + estado velho (lost update: apaga as linhas da outra). */
export function podeMergear(a: FontesDoPayload): boolean {
  const q = (f: FluxoQuery) => f.fetched && !f.fetching && f.ok;
  return q(a.grades) && q(a.existing) && a.lojas.fetched && a.lojas.ok;
}

/** A HIDRATAÇÃO / auto-preenchimento pode rodar? = `podeMergear` + as referências que o PLANO usa: a query de tamanhos já
 *  entregou (`tamanhosAssentou`; a ORDEM válida é checada em `planoPeloMotor`), regras, modelo e — SEM regras — a RPC do plano
 *  (na 1ª carga; com regras ela não gateia). Re-roda quando assenta (é effect de hidratação, não de merge). */
export function podeHidratar(
  a: FontesDoPayload & {
    regrasOk: boolean;
    modeloOk: boolean;
    tamanhosAssentou: boolean;
    usaMotor: boolean;
    planoFetched: boolean;
  },
): boolean {
  return (
    podeMergear(a) &&
    a.tamanhosAssentou &&
    a.regrasOk &&
    a.modeloOk &&
    (a.usaMotor || a.planoFetched)
  );
}

export type FontePlano = "regras" | "plano_tecido";

/** Escolhe a FONTE do plano da tela (reforma ADITIVA — decisão do dono):
 *  - com regras ativas na loja → o MOTOR (interno e comprado);
 *  - sem regras → o plano de sempre, o do Plan. Tecido › Distribuir por loja (RPC `direcionamento_plano_modelo`; para o
 *    comprado ela devolve sem plano, motivo 'comprado' — segue como era). Nada muda para quem não configurou regras;
 *  - confirmado e travado → SEM plano em qualquer fonte (o salvo está congelado; comparar com plano de hoje enganaria). */
export function escolherFontePlano(a: {
  temRegras: boolean;
  travado: boolean;
  planoMotor: PlanoModelo | null;
  motivoMotor: MotivoSemPlano | null;
  planoRpc: PlanoModelo | null;
  motivoRpc: MotivoSemPlano | null;
}): { plano: PlanoModelo | null; motivo: MotivoSemPlano | null; fonte: FontePlano } {
  if (a.temRegras)
    return { plano: a.travado ? null : a.planoMotor, motivo: a.motivoMotor, fonte: "regras" };
  return {
    plano: a.travado ? null : a.planoRpc,
    motivo: a.planoRpc ? null : (a.motivoRpc ?? "sem_distribuicao"),
    fonte: "plano_tecido",
  };
}

/** Guarda de quando o plano pode preencher o rascunho SOZINHO, na abertura (spec §3.4/§4.2):
 *  só se há plano, o produto NÃO está confirmado ('separado') e NÃO há `direcionamento_lojas` salvo (senão mostra o salvo). */
export function deveAutoPreencher(a: {
  temPlano: boolean;
  linhasSalvas: number;
  statusServidor: string | null | undefined;
  readOnly: boolean;
}): boolean {
  return a.temPlano && a.linhasSalvas === 0 && a.statusServidor !== "separado" && !a.readOnly;
}
