/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — a parte PURA da tela da Config da Loja (Task 8). Zero React, zero Supabase.
 *
 *  - Nível 1 (super admin): a lista do que a loja PODE exigir — a tela só marca/desmarca chaves do catálogo (`OBRIG_CAMPOS`).
 *  - Nível 2 (a loja): por campo liberado, a coluna a partir da qual ele é exigido, num mapa `{ proprio: {campo: coluna}, comprado: {campo: coluna} }`
 *    (`tenant_config.obrig_colunas`) + o interruptor `obrig_exige_envio`. Esse mapa entra no rascunho `cfg` da página e grava no Salvar da página (compare-and-set por coluna).
 *
 * Regras que esta camada guarda:
 *  - o mapa é editado por CÓPIA e só na chave tocada: a entrada de um campo que a tela não mostra (o super admin tirou da lista; a loja não usa comprados) SOBREVIVE
 *    ("a coluna escolhida fica guardada"); "Não exigir" REMOVE a chave (nunca grava texto vazio); mexer num fluxo não toca o outro;
 *  - o "Reprovado" nunca é opção dos seletores (a coluna do fluxo em que nada é exigido: escolhê-la criaria um teto invisível). A coluna MANUAL pode (R6);
 *  - config gravada por fora que a tela não deixaria escolher (Reprovado, coluna que sumiu do quadro) é MOSTRADA com aviso e continua valendo no banco como está até
 *    a pessoa trocar e salvar: montar as linhas nunca altera o mapa.
 */
import { normKey } from "../kanban-auto";
import { CONDICAO_BY_KEY } from "../kanban-condicoes";
import { revendaCampoVisivel } from "../revenda-config";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO, OBRIG_ROTULO } from "./catalogo";
import { colunasOrfas, lerObrigConfig, type Fluxo } from "./regra";

export type ObrigColunasMapa = { proprio: Record<string, string>; comprado: Record<string, string> };
export type ColunaBoard = { key: string; label: string };
export type GrupoObrig = "Planejamento" | "Desenvolvimento";

/** O valor do item "Não exigir" dos seletores (nunca é uma chave de coluna: as chaves do quadro são texto de rótulo em minúsculas, sem `__`). */
export const NAO_EXIGIR = "__nao_exigir__";

export const TEXTO_SEM_CAMPOS = "Nenhum campo liberado para esta loja.";
export const TEXTO_COLUNA_ORFA = "A coluna escolhida não existe mais: este campo não está sendo exigido.";
export const TEXTO_COLUNA_REPROVADO = 'Reprovado não pode ser a coluna de um campo obrigatório. Escolha outra coluna ou "Não exigir".';
export const TEXTO_DICA_GRADE = "A grade também pode ser preenchida pela Lista tipo Excel.";

const CHAVES_DO_CATALOGO: ReadonlySet<string> = new Set(OBRIG_CAMPOS.map((c) => c.key));
const NA_COMPRADO: ReadonlySet<string> = new Set(OBRIG_NA_COMPRADO);

/** `tenant_config.obrig_colunas` → o mapa limpo, SEMPRE com os 2 fluxos (a mesma leitura do banco: só chave do catálogo com coluna escrita, na ordem do catálogo). */
export function normalizarObrigColunas(v: unknown): ObrigColunasMapa {
  const { colunas } = lerObrigConfig({ obrig_colunas: v }, null);
  return { proprio: { ...colunas.proprio }, comprado: { ...colunas.comprado } };
}

/** `tenant_config.obrig_exige_envio`: só `false` desliga; ausente ou de outro tipo = ligado (o padrão do banco). */
export function normalizarExigeEnvio(v: unknown): boolean {
  return typeof v === "boolean" ? v : true;
}

/** As opções dos seletores: as colunas do quadro MENOS o "Reprovado" (por chave, nunca por rótulo). Coluna manual fica. */
export function opcoesColunaObrig(colunas: readonly ColunaBoard[]): ColunaBoard[] {
  return colunas.filter((c) => normKey(c.key) !== "reprovado");
}

/**
 * Escolhe (ou tira) a coluna de UM campo num fluxo. Devolve um mapa NOVO que reaproveita o objeto do outro fluxo; campo fora do catálogo, nome de protótipo
 * ou fluxo inválido = devolve o mesmo mapa. `coluna` vazia/`null`/"Não exigir" REMOVE a chave.
 */
export function definirColunaObrig(mapa: ObrigColunasMapa, fluxo: Fluxo, campo: string, coluna: string | null): ObrigColunasMapa {
  if ((fluxo !== "proprio" && fluxo !== "comprado") || !CHAVES_DO_CATALOGO.has(campo)) return mapa;
  const nivel = { ...mapa[fluxo] };
  if (coluna === null || coluna.trim() === "" || coluna === NAO_EXIGIR) delete nivel[campo];
  else nivel[campo] = coluna;
  return { ...mapa, [fluxo]: nivel };
}

export type EstadoColunaObrig = "nao_exigido" | "ok" | "orfa" | "reprovado";
/** O que a tela mostra num seletor: a coluna gravada (como está no banco) e como ela está em relação ao quadro. */
export type SeletorObrig = { gravada: string | null; estado: EstadoColunaObrig };
export type LinhaObrig = {
  key: string;
  rotulo: string;
  aviso?: string;
  grupo: GrupoObrig;
  proprio: SeletorObrig;
  /** `null` = a loja não usa Produto Acabado/Importado (sem 2º seletor); "nao_se_aplica" = o campo nunca vale para o comprado. */
  comprado: SeletorObrig | "nao_se_aplica" | null;
  /** M-6: só em `grade_preenchida`, no fluxo comprado, com a seção s4 desligada no Fluxo de Revenda. */
  dicaGrade?: string;
};

export const grupoDoCampo = (key: string): GrupoObrig => (CONDICAO_BY_KEY.get(key)?.modulo === "desenvolvimento" ? "Desenvolvimento" : "Planejamento");

function seletor(gravada: string | undefined, orfas: ReadonlySet<string>, fluxoKeys: ReadonlySet<string>, campo: string): SeletorObrig {
  if (gravada === undefined || gravada.trim() === "") return { gravada: null, estado: "nao_exigido" };
  if (orfas.has(campo)) return { gravada, estado: "orfa" };
  return { gravada, estado: normKey(gravada) === "reprovado" && fluxoKeys.has("reprovado") ? "reprovado" : "ok" };
}

/**
 * O modelo do card do nível 2: uma linha por campo LIBERADO (na ordem do catálogo). `fluxoProprio`/`fluxoComprado` = TODAS as colunas do fluxo (com o Reprovado:
 * é com elas que se sabe se a coluna gravada ainda existe); as opções dos seletores saem de `opcoesColunaObrig`. `fluxoComprado: null` = a loja não usa comprados.
 * `revendaCampos` = o rascunho de `revenda_campos` (a seção s4 é a que mostra a grade).
 */
export function linhasObrig(a: {
  permitidos: readonly string[];
  colunas: ObrigColunasMapa;
  fluxoProprio: readonly ColunaBoard[];
  fluxoComprado: readonly ColunaBoard[] | null;
  revendaCampos?: Record<string, boolean>;
}): LinhaObrig[] {
  const liberados = new Set(a.permitidos);
  const keysProprio = a.fluxoProprio.map((c) => normKey(c.key));
  const keysComprado = (a.fluxoComprado ?? []).map((c) => normKey(c.key));
  const cfg = { permitidos: [...liberados], colunas: a.colunas, exigeEnvio: true };
  const orfasProprio = new Set(colunasOrfas(cfg, "proprio", keysProprio));
  const orfasComprado = new Set(colunasOrfas(cfg, "comprado", keysComprado));
  const setProprio = new Set(keysProprio);
  const setComprado = new Set(keysComprado);
  const gradeSemSecao = !revendaCampoVisivel({ colunas: [], requisitos: {}, campos: a.revendaCampos ?? {} }, "s4");
  const out: LinhaObrig[] = [];
  for (const c of OBRIG_CAMPOS) {
    if (!liberados.has(c.key)) continue;
    const linha: LinhaObrig = {
      key: c.key,
      rotulo: c.rotulo,
      grupo: grupoDoCampo(c.key),
      proprio: seletor(Object.hasOwn(a.colunas.proprio, c.key) ? a.colunas.proprio[c.key] : undefined, orfasProprio, setProprio, c.key),
      comprado: a.fluxoComprado === null
        ? null
        : NA_COMPRADO.has(c.key)
          ? "nao_se_aplica"
          : seletor(Object.hasOwn(a.colunas.comprado, c.key) ? a.colunas.comprado[c.key] : undefined, orfasComprado, setComprado, c.key),
    };
    if (c.aviso) linha.aviso = c.aviso;
    if (c.key === "grade_preenchida" && a.fluxoComprado !== null && gradeSemSecao) linha.dicaGrade = TEXTO_DICA_GRADE;
    out.push(linha);
  }
  return out;
}

/** As linhas por grupo (Planejamento primeiro), sem grupo vazio. */
export function agruparLinhas<T extends { grupo: GrupoObrig }>(linhas: readonly T[]): { grupo: GrupoObrig; linhas: T[] }[] {
  const grupos: GrupoObrig[] = ["Planejamento", "Desenvolvimento"];
  return grupos.map((grupo) => ({ grupo, linhas: linhas.filter((l) => l.grupo === grupo) })).filter((g) => g.linhas.length > 0);
}

/** A chave da coluna em palavras: "em_ajuste" → "Em ajuste" (a Auditoria e o banner não sabem o rótulo do quadro). */
export function humanizarColuna(key: string): string {
  const t = key.replace(/_/g, " ").trim();
  return t === "" ? key : t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Resumo do mapa para a Auditoria: "Próprios: NCM → Em ajuste · Comprados: nenhum". LISTA TODOS os campos (no máximo os 39 do catálogo, por fluxo): um corte
 * faria o "de" e o "para" de uma gravação saírem iguais quando só o 4º campo em diante mudou. `rotuloColuna` troca a chave pelo rótulo do quadro (se souber).
 */
export function resumirObrigColunas(v: unknown, rotuloColuna: (key: string) => string = humanizarColuna, escondidas?: ObrigEntradasEscondidas): string {
  const m = normalizarObrigColunas(v);
  const parte = (titulo: string, fluxo: Fluxo, nivel: Record<string, string>) => {
    // Na ordem do catálogo (a mesma de `normalizarObrigColunas`): a entrada escondida pelo banco entra no lugar dela, com o texto de aviso no lugar da coluna.
    const itens: string[] = [];
    for (const c of OBRIG_CAMPOS) {
      if (Object.hasOwn(nivel, c.key)) itens.push(`${c.rotulo} → ${rotuloColuna(nivel[c.key])}`);
      else if (escondidas?.[fluxo].has(c.key)) itens.push(`${c.rotulo} → ${escondidas.texto}`);
    }
    return itens.length === 0 ? `${titulo}: nenhum` : `${titulo}: ${itens.join(", ")}`;
  };
  return `${parte("Próprios", "proprio", m.proprio)} · ${parte("Comprados", "comprado", m.comprado)}`;
}

/**
 * As entradas do mapa que o banco ESCONDEU de quem não vê custo (migration 998800: dentro de `obrig_colunas` ele esconde, uma a uma, as chaves com palavra de dinheiro — os 3 `preco_*_preenchido`),
 * por fluxo, e o texto que a Auditoria mostra no lugar da coluna. Quem lê a marca do banco (`audit-legivel.ts`) monta isto; este arquivo não conhece a marca.
 */
export type ObrigEntradasEscondidas = { proprio: ReadonlySet<string>; comprado: ReadonlySet<string>; texto: string };

/** O texto do campo que um dos lados não tem (o outro lado tem coluna escolhida): "NCM → não exigido". */
export const TEXTO_NAO_EXIGIDO = "não exigido";

/**
 * Resumo de UM lado do conflito do mapa (banner "meu … · novo …"), SÓ nas entradas que DIFEREM entre os 2 lados — o mesmo critério do "pode ir para": o que é igual nos
 * dois lados não entra, então "meu" e "novo" nunca saem com o mesmo texto quando há diferença (um corte por quantidade esconderia justamente o campo que mudou e o "manter meu"
 * sobrescreveria o colega sem ninguém ver). Só entram os fluxos que diferem; o campo que o lado não tem diz "não exigido". Sem corte. `undefined` = nenhuma entrada diferente
 * (só a ordem das chaves, ou chave fora do catálogo): o banner cai no resumo genérico. `lado` e `outroLado` são os valores crus (qualquer um pode ser `meu` ou `dele`).
 */
export function resumirObrigColunasDiferenca(lado: unknown, outroLado: unknown, rotuloColuna: (key: string) => string = humanizarColuna): string | undefined {
  const a = normalizarObrigColunas(lado);
  const b = normalizarObrigColunas(outroLado);
  const parte = (titulo: string, meu: Record<string, string>, dele: Record<string, string>) => {
    const itens: string[] = [];
    for (const c of OBRIG_CAMPOS) {
      const x = Object.hasOwn(meu, c.key) ? meu[c.key] : undefined;
      const y = Object.hasOwn(dele, c.key) ? dele[c.key] : undefined;
      if (x === y) continue;
      itens.push(`${c.rotulo} → ${x === undefined ? TEXTO_NAO_EXIGIDO : rotuloColuna(x)}`);
    }
    return itens.length === 0 ? null : `${titulo}: ${itens.join(", ")}`;
  };
  const partes = [parte("Próprios", a.proprio, b.proprio), parte("Comprados", a.comprado, b.comprado)].filter((p): p is string => p !== null);
  return partes.length === 0 ? undefined : partes.join(" · ");
}
