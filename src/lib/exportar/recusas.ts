// Visão Geral (Exportar dados editável) — o que a pessoa vê quando o banco RECUSA um produto no Salvar, e o que sai das células tocadas.
//   idsRecusadosPorLacre → produtos cuja GRADE o banco recusou por lacre (`lacrado_grade_travada`): o produto foi fechado depois que a prévia abriu
//   idsGradeVoltouAoSalvo → idem + os recusados porque a grade já tem DONO (OC encomendada / recebido: `donoGrade`) — a prévia não sabe a OC, quem decide é o banco (Ruling T10-x)
//   tirarGradeRecusadaPorLacre → volta as células desses produtos ao valor salvo (sai de `sujas`), para a mesma recusa não se repetir a cada Salvar; as outras células do produto ficam
//   textoRecusas → "Produto: motivo" de cada recusa (até 3, depois "e mais N"), em português simples: código do banco conhecido vira frase, código desconhecido vira uma frase geral (nunca o código cru);
//     produto sem nome na prévia = REF/SKU, senão "Um dos produtos"
//   lembrarRotulo / rotuloDoProduto → o nome (ou REF/SKU) de cada produto visto na prévia, para o aviso dizer QUAL produto foi recusado
//   restamMarcados → sobrou alguma célula marcada que a pessoa ainda precisa resolver? (a recusa por lacre ou por dono da grade não conta: a célula já voltou)
import { lerGradeForaProporcao, mensagemBackend, mensagemGradeComprado } from "@/lib/erro-mensagem";
import { TEXTO_VERIFIQUE_PROPORCAO } from "@/lib/grade-comprado";
import { ladoTamanho } from "@/lib/tamanho";
import { ehChaveGradeSuja } from "./salvar-grades";
import type { ResultadoExport } from "./salvar-produtos";

/** Produtos cuja grade o banco recusou por lacre. */
export function idsRecusadosPorLacre(rg: ResultadoExport): Set<string> {
  const ids = new Set<string>();
  for (const [id, r] of rg.porLinha) if (r.status === "erro" && r.lacrado === true) ids.add(id);
  return ids;
}

/** A grade deste item voltou ao valor salvo: o banco recusou por lacre OU porque a grade já tem dono (OC encomendada / recebido). */
const gradeVoltouAoSalvo = (r: { status: string; lacrado?: boolean; donoGrade?: boolean }): boolean =>
  r.status === "erro" && (r.lacrado === true || r.donoGrade === true);

/** Produtos cuja grade o banco recusou por lacre ou por dono da grade (OC / recebido): a célula digitada volta ao valor salvo. */
export function idsGradeVoltouAoSalvo(rg: ResultadoExport): Set<string> {
  const ids = new Set<string>();
  for (const [id, r] of rg.porLinha) if (gradeVoltouAoSalvo(r)) ids.add(id);
  return ids;
}

/**
 * `sujas` sem as células de GRADE (`gplan__*`) dos produtos recusados por lacre ou por dono da grade — só as que foram MANDADAS e não foram editadas de novo durante o envio (`Object.is`, como o resto do Salvar).
 * Sem nada a tirar devolve o MESMO Map. Produto que fica sem nenhuma célula sai do Map (e `produtosLimpos` o diz, para quem chama soltar a base de `rev` dele).
 */
export function tirarGradeRecusadaPorLacre(
  sujas: ReadonlyMap<string, Record<string, unknown>>,
  enviados: ReadonlyMap<string, Record<string, unknown>>,
  rg: ResultadoExport,
): { sujas: Map<string, Record<string, unknown>>; produtosLimpos: string[] } {
  const prox = new Map(sujas);
  const produtosLimpos: string[] = [];
  for (const id of idsGradeVoltouAoSalvo(rg)) {
    const mandado = enviados.get(id);
    const atual = sujas.get(id);
    if (!mandado || !atual) continue;
    const resto = { ...atual };
    for (const k of Object.keys(mandado)) if (ehChaveGradeSuja(k) && k in resto && Object.is(resto[k], mandado[k])) delete resto[k];
    if (Object.keys(resto).length === Object.keys(atual).length) continue;
    if (Object.keys(resto).length === 0) { prox.delete(id); produtosLimpos.push(id); } else prox.set(id, resto);
  }
  return { sujas: prox, produtosLimpos };
}

const LIMITE_LINHAS = 3;
const PRODUTO_SEM_NOME = "Um dos produtos";
const MOTIVO_GERAL = "O sistema não aceitou a alteração deste produto.";

// Motivos fixos (ASCII) que `exportar_salvar_grades` devolve por produto (migration 20261216110000: "o front traduz").
const MOTIVOS_DO_BANCO: Readonly<Record<string, string>> = {
  nao_encontrado_nesta_loja: "Este produto não foi encontrado nesta loja.",
  grade_so_revenda: "A grade planejada só pode ser alterada aqui em produto de revenda.",
  variante_inexistente: "Uma das cores da grade não existe mais neste produto.",
};

/** Cara de código do banco (`codigo_assim` ou `codigo_assim: detalhe`): minúsculo, ASCII, sem espaço antes dos dois pontos. Texto em português nunca casa. */
const PARECE_CODIGO = /^[a-z][a-z0-9_]*(?::|$)/;

/**
 * `grade_fora_proporcao: v<n> esperado {…}` com o NOME da cor: "A grade da cor Azul não segue a proporção do produto. Para o total dela, a linha certa é: PP 6 · P 6. Verifique a proporção."
 * A linha certa vem do banco (a prévia não tem a proporção do produto); tamanho que chegou com '?' (acento perdido no texto do erro) tira a linha: melhor sem ela do que errada.
 */
function textoForaProporcaoComCor(bruto: string, cor: string): string | null {
  const f = lerGradeForaProporcao(bruto);
  if (!f) return null;
  const base = `A grade da cor ${cor} não segue a proporção do produto.`;
  const itens = Object.entries(f.esperado).filter(([, q]) => q > 0);
  // Sem linha certa para mostrar (produto sem proporção): devolve `null` e o texto geral do banco ("Defina a proporção no produto…") assume, sem o "Verifique" enganoso.
  if (itens.length === 0) return null;
  if (itens.some(([t]) => t.includes("?"))) return `${base} ${TEXTO_VERIFIQUE_PROPORCAO}`;
  const linha = itens.map(([t, q]) => `${ladoTamanho(t, "letra") ?? t} ${q}`).join(" · ");
  return `${base} Para o total dela, a linha certa é: ${linha}. ${TEXTO_VERIFIQUE_PROPORCAO}`;
}

/**
 * O motivo que o banco mandou, em português simples: código conhecido → frase; código que o front já traduz em outro lugar → esse texto; código desconhecido → frase geral. Texto que já é português passa.
 * E2 (grade da revenda × OC × recebimento): `grade_pela_oc: <nº>` ("Ajuste pela OC nº …"), `grade_real_existe` e `grade_fora_proporcao` têm texto próprio; `cor` = nome da cor recusada.
 */
export function motivoEmPortugues(bruto: string, cor?: string): string {
  if (Object.prototype.hasOwnProperty.call(MOTIVOS_DO_BANCO, bruto)) return MOTIVOS_DO_BANCO[bruto];
  if (!PARECE_CODIGO.test(bruto)) return bruto;
  if (cor) {
    const comCor = textoForaProporcaoComCor(bruto, cor);
    if (comCor) return comCor;
  }
  return mensagemGradeComprado("P0001", bruto) ?? mensagemGradeComprado("42501", bruto) ?? mensagemBackend("P0001", bruto) ?? mensagemBackend("42501", bruto) ?? MOTIVO_GERAL;
}

/**
 * As recusas do Salvar em português, uma por produto: "Nome: motivo". `canais` = o resultado de cada canal (escalar, grade, shooting). Só entra item com status `erro` e motivo.
 * O código do banco nunca aparece cru (`motivoEmPortugues`). Produto sem nome na prévia = "Um dos produtos". Recusa por lacre diz que a grade voltou ao valor salvo. `sem_resposta` vira "o servidor não respondeu".
 * Mais de 3: mostra 3 e "e mais N". Sem recusa nenhuma: `null`.
 */
export function textoRecusas(canais: readonly ResultadoExport[], nomeDe: (id: string) => string | null | undefined): string | null {
  const vistos = new Set<string>();
  const linhas: string[] = [];
  for (const res of canais) {
    for (const [id, r] of res.porLinha) {
      if (r.status !== "erro") continue;
      const bruto = String(r.motivo ?? "").trim();
      if (!bruto) continue;
      const motivo = bruto === "sem_resposta" ? "o servidor não respondeu" : motivoEmPortugues(bruto, r.cor);
      const chave = `${id}|${motivo}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      const nome = String(nomeDe(id) ?? "").trim() || PRODUTO_SEM_NOME;
      const fim = gradeVoltouAoSalvo(r) ? " A grade que você digitou voltou ao valor salvo." : "";
      linhas.push(`${nome}: ${motivo}${/[.!?]$/.test(motivo) ? "" : "."}${fim}`);
    }
  }
  if (linhas.length === 0) return null;
  const mostradas = linhas.slice(0, LIMITE_LINHAS).join(" ");
  const mais = linhas.length - LIMITE_LINHAS;
  return mais > 0 ? `${mostradas} E mais ${mais} ${mais === 1 ? "recusa" : "recusas"}.` : mostradas;
}

/** Depois do Salvar, ficou alguma célula marcada para a pessoa resolver? Conflito e erro mantêm as marcas; erro de grade por lacre ou por dono da grade não (a célula voltou ao valor salvo). */
export function restamMarcados(rp: ResultadoExport, rg: ResultadoExport, rs: ResultadoExport): boolean {
  const ruim = (r: { status: string }) => r.status !== "salvo";
  for (const r of rp.porLinha.values()) if (ruim(r)) return true;
  for (const r of rs.porLinha.values()) if (ruim(r)) return true;
  for (const r of rg.porLinha.values()) if (ruim(r) && !gradeVoltouAoSalvo(r)) return true;
  return false;
}

/** Nome e REF/SKU de cada produto visto na prévia (chave = `_modelo_id`), ACUMULADOS entre páginas. */
export type RotulosProdutos = Map<string, { nome: string; ref: string }>;

const texto = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

/** Guarda o Nome e a REF/SKU (`ref_sku`, só vem se a coluna foi marcada) de uma linha da prévia. O 1º valor não vazio de cada um vale. */
export function lembrarRotulo(mapa: RotulosProdutos, modeloId: string, linha: Record<string, unknown>): void {
  const nome = texto(linha.nome);
  const ref = texto(linha.ref_sku);
  if (!nome && !ref) return;
  const atual = mapa.get(modeloId);
  mapa.set(modeloId, { nome: atual?.nome || nome, ref: atual?.ref || ref });
}

/** Como chamar o produto no aviso: o Nome; sem ele, a REF/SKU; sem nenhum dos dois, `null` (o aviso diz "Um dos produtos"). */
export function rotuloDoProduto(mapa: RotulosProdutos, modeloId: string): string | null {
  const r = mapa.get(modeloId);
  return r ? r.nome || r.ref || null : null;
}
