/**
 * ESTADO DA COR e textos da SOBRA pela proporção (frente E1, delta da sobra — desenho §13.3 e §13.7). Puro, sem I/O: o estado de uma cor da grade planejada (Tecido 1 do
 * card interno / vaga do Plan. Tecido), as 5 mensagens (em ordem fixa, uma por vez), os textos do diálogo de confirmação e o resultado dele.
 *
 * A conta é a de `src/lib/grade-proporcao.ts` (`destrincharGrade`/`sobraDaProporcao`/`sobraAceita`, espelho do banco): a sobra pela proporção NÃO é repartida — 74 em 1-2-3-3
 * = 8/16/24/24 (72) com o total digitado (74) gravado; a sobra só fica gravada depois de CONFIRMADA no diálogo (`ConfirmarSobraDialog`).
 *
 * CONTRATO para quem usa (Sheet do Planejamento — D5; Plan. Tecido — D6):
 *  - `estadoDaGrade` NÃO sabe o que foi digitado nesta sessão: o chamador passa `marca: null` sempre que a linha (total, proporção OU tamanhos) é DIFERENTE da base lida do
 *    servidor — a confirmação vale só para aquele (total, proporção) e o servidor a apaga ao mudar. Sem isso, 74 → 75 (que dá os MESMOS tamanhos 8/16/24/24) seguiria "confirmada".
 *  - A cor DISTRIBUÍDA por loja (`distribuida`) fica FORA das mensagens "sobra"/"confirmada"/"não encaixa" (os tamanhos são a soma das lojas, no maior resto — Ruling 50).
 *  - `textoEstado` devolve só o texto; a COR é `CLASSE_ESTADO` (tokens do tema, nunca valor solto).
 */
import {
  destrincharGrade,
  foraDaProporcao,
  sobraAceita,
  sobraDaProporcao,
  somaGravada,
  type Grade,
} from "@/lib/grade-proporcao";
import { proporcaoDoTamanho } from "@/lib/distribuicao-produto";
import type { TamanhoTipo } from "@/lib/tamanho";

// ---------------------------------------------------------------------------------------------------------------------------------
// O ESTADO DA COR

export type EstadoGrade =
  /** vermelho — total ≠ Σ tamanhos e NÃO é a sobra aceita (grade à mão, ou a confirmação que ficou inválida porque a proporção mudou). */
  | { tipo: "nao_fecha"; soma: number }
  /** vermelho — tamanhos = a conta nova, total > Σ (sobram `sobra` peças) e SEM confirmação válida (editada nesta sessão, ou carregada sem a marca). */
  | { tipo: "sobra"; sobra: number }
  /** cinza — a mesma forma, COM a confirmação gravada (quem e quando). */
  | { tipo: "confirmada"; sobra: number; por: string | null; em: string }
  /** âmbar — total = Σ tamanhos mas o total não se encaixa na proporção (T mod S > 0): as linhas que o sistema já tinha repartido. `por` = quem colocou o total. */
  | { tipo: "nao_encaixa"; sobra: number; por: string | null }
  /** âmbar — total = Σ, T mod S = 0 e os tamanhos não são a conta (grade à mão que fecha). */
  | { tipo: "fora" }
  | { tipo: "ok" };

export type EntradaEstadoGrade = {
  /** os tamanhos da cor (mapa tamanho → peças) */
  grades: Grade | null | undefined;
  /** o TOTAL digitado da cor (`grade_total` / o pç do Plan. Tecido) */
  total: number;
  proporcoes: Grade | null | undefined;
  /** a grade da loja (`tenant_config.tamanhos_grade`) */
  tamanhos: string[];
  /** `modelos.tamanho_tipo` ("Tamanho em"; nulo = letra) */
  tipo: TamanhoTipo | null;
  /** a cor tem distribuição por loja (Tecido 1) — tamanhos = Σ lojas */
  distribuida: boolean;
  /** … e alguma célula dessa distribuição foi corrigida à mão (só então o âmbar "fora da proporção" acende) */
  celulaManualDist: boolean;
  /** a confirmação gravada da cor (`sobra_confirmada_por/_em`) — ou NULL quando a linha difere da base do servidor (ver o contrato no topo) */
  marca: { por: string | null; em: string | null } | null;
  /** quem colocou o total (`grade_total_por`) — alimenta o nome do aviso "não se encaixa" */
  totalPor: string | null;
};

/**
 * O estado da cor, pela ORDEM fixa (a 1ª que valer): não fecha > sobra > confirmada > não encaixa > fora > ok.
 *  - total ≠ Σ: se NÃO distribuída e a forma é a sobra aceita (`sobraAceita`) → "confirmada" (com `marca.em`) ou "sobra"; senão "não fecha" (inclui a marca que ficou inválida
 *    porque a proporção mudou, e toda cor distribuída com Σ ≠ total).
 *  - total = Σ: distribuída → "fora" só com célula à mão (Ruling 50), senão "ok"; não distribuída → "não encaixa" se T mod S > 0 (as linhas repartidas pelo sistema),
 *    "fora" se os tamanhos não são a conta, senão "ok".
 * Σ = `somaGravada` (a leitura de célula do banco); para células inteiras é a soma comum.
 */
export function estadoDaGrade(i: EntradaEstadoGrade): EstadoGrade {
  const total = Math.round(Number(i.total));
  const t = Number.isFinite(total) ? total : 0;
  const soma = somaGravada(i.grades);
  if (t !== soma) {
    if (!i.distribuida && sobraAceita(i.grades, t, i.proporcoes, i.tamanhos, i.tipo)) {
      const sobra = t - soma;
      return i.marca?.em ? { tipo: "confirmada", sobra, por: i.marca.por ?? null, em: i.marca.em } : { tipo: "sobra", sobra };
    }
    return { tipo: "nao_fecha", soma };
  }
  if (i.distribuida) return i.celulaManualDist ? { tipo: "fora" } : { tipo: "ok" };
  const sobra = sobraDaProporcao(t, i.proporcoes, i.tamanhos, i.tipo);
  if (sobra > 0) return { tipo: "nao_encaixa", sobra, por: i.totalPor ?? null };
  return foraDaProporcao(i.grades, t, i.proporcoes, i.tamanhos, i.tipo) ? { tipo: "fora" } : { tipo: "ok" };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// OS TEXTOS (EXATOS — §13.3 e §13.7)

const pecas = (x: number): string => (x === 1 ? "1 peça" : `${x} peças`);

/**
 * O texto de cada estado (null = "ok", nada a mostrar). `nomeDe` resolve o id do usuário no nome (S6, `useNomesUsuarios`; sem nome = texto sem nome); `fmtData` formata o ISO em dd/mm/aaaa
 * NO FUSO DA LOJA (quem chama; `fmtDataHoraFuso(iso, fuso).slice(0, 10)`).
 *  não fecha → "não fecha" · fora → "fora da proporção" (os rótulos de hoje)
 *  sobra → "Sobram {x} peças pela proporção nesse total" (x = 1: "Sobra 1 peça pela proporção nesse total")
 *  confirmada → "Confirmado por {nome} em {dd/mm/aaaa} · sobram {x}" (x = 1: "sobra 1"; sem nome: "Confirmado em {dd/mm/aaaa} · sobram {x}")
 *  não encaixa → "{nome}, esta cor está com total que não se encaixa na proporção, sobrando {x} peças." (x = 1: "sobrando 1 peça."; sem nome: "Esta cor está com …")
 */
export function textoEstado(e: EstadoGrade, nomeDe: (id: string | null) => string | null, fmtData: (iso: string) => string): string | null {
  switch (e.tipo) {
    case "ok":
      return null;
    case "nao_fecha":
      return "não fecha";
    case "fora":
      return "fora da proporção";
    case "sobra":
      return e.sobra === 1 ? "Sobra 1 peça pela proporção nesse total" : `Sobram ${e.sobra} peças pela proporção nesse total`;
    case "confirmada": {
      const nome = nomeLimpo(nomeDe, e.por);
      const sobra = e.sobra === 1 ? "sobra 1" : `sobram ${e.sobra}`;
      return `${nome ? `Confirmado por ${nome} em` : "Confirmado em"} ${fmtData(e.em)} · ${sobra}`;
    }
    case "nao_encaixa": {
      const nome = nomeLimpo(nomeDe, e.por);
      const cauda = `cor está com total que não se encaixa na proporção, sobrando ${pecas(e.sobra)}.`;
      return nome ? `${nome}, esta ${cauda}` : `Esta ${cauda}`;
    }
  }
}

function nomeLimpo(nomeDe: (id: string | null) => string | null, id: string | null): string | null {
  if (id == null) return null;
  const n = nomeDe(id);
  return typeof n === "string" && n.trim() ? n.trim() : null;
}

/** A cor de cada estado — SÓ tokens do tema (anti-drift `ui-padroes-antidrift`): vermelho = `destructive`, cinza = `muted-foreground`, âmbar = o do aviso "fora da proporção" de hoje. */
export const CLASSE_ESTADO: Record<EstadoGrade["tipo"], string> = {
  nao_fecha: "text-destructive",
  sobra: "text-destructive",
  confirmada: "text-muted-foreground",
  nao_encaixa: "text-amber-600 dark:text-amber-400",
  fora: "text-amber-600 dark:text-amber-400",
  ok: "",
};

/** Erro `sobra_nao_confirmada` / a frase do servidor ficam em `erro-mensagem.ts`; os textos do DIÁLOGO ficam aqui (e NÃO em `confirmacoes-textos.ts`, que guarda só textos já
 *  aprovados pelo dono — estes vão à aprovação dele na prévia 5190). */
export const TEXTOS_SOBRA = {
  titulo: "Confirmar a sobra pela proporção?",
  descricao: "O total digitado continua valendo para o tecido e o pedido; a grade fica exatamente na proporção. Confira cada cor:",
  vazio: "Nenhuma cor com sobra agora.",
  confirmar: "Confirmar",
  cancelar: "Cancelar",
  // os rótulos de cada cor (também vão à aprovação do dono — um lugar só)
  total: "Total",
  sku: "SKU",
  cor: "Cor",
  proporcao: "Proporção",
} as const;

// ---------------------------------------------------------------------------------------------------------------------------------
// O DIÁLOGO

/** Uma cor com sobra no diálogo. `chave` identifica a cor para quem chama (o Sheet usa o nº da variante; o Plan. Tecido `slotId|varKey`). */
export type ItemSobra = {
  chave: string;
  /** o caminho da foto (bucket `modelos`) pela hierarquia modelo > croqui > desenho técnico > referência (`fotoPrincipal`); vaga sem card: `referencia_paths[0]`; sem foto = null */
  fotoPath: string | null;
  nome: string;
  /** o SKU-pai = `modelos.ref`; vaga sem card = null ("—") */
  sku: string | null;
  cor: string;
  proporcoes: Grade;
  tamanhos: string[];
  tipo: TamanhoTipo | null;
  /** o total digitado da cor */
  total: number;
};

/** "1-2-3-3": os pesos > 0 da proporção, na ordem da grade (a proporção como foi digitada, não a reduzida). Sem proporção = "—". */
export function proporcaoTexto(prop: Grade | null | undefined, tamanhos: string[]): string {
  const pesos = (Array.isArray(tamanhos) ? tamanhos : []).map((t) => proporcaoDoTamanho(prop, t)).filter((p) => p > 0);
  return pesos.length ? pesos.join("-") : "—";
}

/** A grade da cor para um total (a conta nova): refaz a grade ali mesmo quando o total é editado no diálogo. */
export function gradeDoItem(item: ItemSobra, total: number): Grade {
  return destrincharGrade(total, item.proporcoes, item.tamanhos, item.tipo);
}

/** A sobra da cor para um total (0 = a cor sai da lista do diálogo). */
export function sobraDoItem(item: ItemSobra, total: number): number {
  return sobraDaProporcao(total, item.proporcoes, item.tamanhos, item.tipo);
}

/** O total que vale para o item: o editado se for um inteiro >= 1, senão o original (vazio/0/negativo/NaN são ignorados). */
export function totalDoItem(item: ItemSobra, totais: Record<string, number>): number {
  const n = Math.round(Number(totais[item.chave]));
  return Number.isFinite(n) && n >= 1 ? n : item.total;
}

/**
 * O que o Confirmar devolve a quem chamou: `totais` = SÓ os totais que a pessoa editou (diferentes do original; a edição de uma cor que saiu da lista também vale) e `confirmadas`
 * = as chaves que AINDA têm sobra com o total final (as que o servidor recebe com `confirma_sobra: true`). Editar 74 → 72 tira a cor da lista e vale o 72; 74 → 75 continua com sobra 3.
 */
export function resultadoDoDialogo(itens: ItemSobra[], totais: Record<string, number>): { totais: Record<string, number>; confirmadas: string[] } {
  const editados: Record<string, number> = {};
  const confirmadas: string[] = [];
  for (const item of itens ?? []) {
    const final = totalDoItem(item, totais);
    if (final !== item.total) editados[item.chave] = final;
    if (sobraDoItem(item, final) > 0) confirmadas.push(item.chave);
  }
  return { totais: editados, confirmadas };
}
