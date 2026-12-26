/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — a parte PURA da tela da Config da Loja (Task 8). Zero React, zero Supabase.
 *
 *  - Nível 1 (super admin): a lista do que a loja PODE exigir — a tela só marca/desmarca chaves do catálogo (`OBRIG_CAMPOS`).
 *  - Nível 2 (a loja): o PONTO DE PARTIDA de cada kanban (`inicio`: o botão "Exigir campos obrigatórios a partir daqui" da coluna) e, por campo liberado, uma coluna PRÓPRIA opcional (vence o
 *    ponto de partida), num mapa `{ proprio: {campo: coluna}, comprado: {campo: coluna}, inicio?: {proprio?: coluna, comprado?: coluna} }` (`tenant_config.obrig_colunas`) + o interruptor
 *    `obrig_exige_envio`. Esse mapa entra no rascunho `cfg` da página e grava no Salvar da página (compare-and-set por coluna).
 *
 * Regras que esta camada guarda:
 *  - o mapa é editado por CÓPIA e só na chave tocada: a entrada de um campo que a tela não mostra (o super admin tirou da lista; a loja não usa comprados) SOBREVIVE
 *    ("a coluna escolhida fica guardada"); "Seguir o kanban" REMOVE a chave (nunca grava texto vazio); mexer num fluxo não toca o outro;
 *  - o `inicio` é UMA coluna por fluxo (ligar o botão noutra coluna troca a anterior); desligar OMITE a chave (o banco recusa null, vazio e chave fora de proprio/comprado) e `inicio` vazio sai do mapa;
 *  - o "Reprovado" nunca é opção dos seletores (a coluna do fluxo em que nada é exigido: escolhê-la criaria um teto invisível). A coluna MANUAL pode (R6);
 *  - config gravada por fora que a tela não deixaria escolher (Reprovado, coluna que sumiu do quadro) é MOSTRADA com aviso e continua valendo no banco como está até
 *    a pessoa trocar e salvar: montar as linhas nunca altera o mapa.
 */
import { normKey } from "../kanban-auto";
import { CONDICAO_BY_KEY } from "../kanban-condicoes";
import { revendaCampoVisivel } from "../revenda-config";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO, OBRIG_ROTULO } from "./catalogo";
import { colunaDaRef, colunasOrfas, inicioDoFluxo, lerObrigConfig, lerRefDaLoja, type Fluxo } from "./regra";

/** `inicio`: o ponto de partida padrão de cada kanban (a chave só existe quando algum fluxo tem um; o banco aceita `{}` mas a tela nem a manda). */
export type ObrigInicioMapa = { proprio?: string; comprado?: string };
export type ObrigColunasMapa = { proprio: Record<string, string>; comprado: Record<string, string>; inicio?: ObrigInicioMapa };
export type ColunaBoard = { key: string; label: string };
export type GrupoObrig = "Planejamento" | "Desenvolvimento";

/** O valor do item "Seguir o kanban" dos seletores (nunca é uma chave de coluna: as chaves do quadro são texto de rótulo em minúsculas, sem `__`). */
export const SEGUIR_KANBAN = "__seguir_kanban__";

export const TEXTO_SEM_CAMPOS = "Nenhum campo obrigatório marcado para esta loja.";
export const TEXTO_COLUNA_ORFA = "A coluna escolhida não existe mais: este campo não está sendo exigido.";
export const TEXTO_COLUNA_REPROVADO = 'Reprovado não pode ser a coluna de um campo obrigatório. Escolha outra coluna ou "Seguir o kanban".';
/** O campo marcado pelo super admin sem coluna própria, num fluxo em que nenhuma coluna do kanban tem o botão ligado: ele ainda não vale em lugar nenhum. */
export const TEXTO_NENHUMA_COLUNA_EXIGE = 'Nenhuma coluna exige ainda: ligue "Exigir campos obrigatórios a partir daqui" numa coluna do kanban ou escolha uma coluna para este campo.';
/** O ponto de partida do kanban foi desligado/renomeado/excluído: nada é exigido por ele até alguém ligar o botão em outra coluna (ninguém fica travado). */
export const TEXTO_INICIO_ORFAO = 'A coluna de partida do kanban não existe mais: este campo não está sendo exigido. Ligue "Exigir campos obrigatórios a partir daqui" em outra coluna.';
export const TEXTO_INICIO_REPROVADO = 'A coluna de partida do kanban está em Reprovado (gravada fora desta tela, que não oferece o botão nela): os campos já são exigidos nas colunas DEPOIS dela. Para mudar, ligue "Exigir campos obrigatórios a partir daqui" em outra coluna.';
export const TEXTO_BOTAO_INICIO = "Exigir campos obrigatórios a partir daqui";
export const TEXTO_COLUNA_INCLUIDA = "incluída";
/** O estado LIGADO do botão, em texto (nunca só a cor do preenchimento): aparece ao lado do botão da coluna de partida; as colunas depois dela mostram "incluída". */
export const TEXTO_INICIO_LIGADO = "Ligado — a partir daqui";
export const TEXTO_DICA_GRADE = "A grade também pode ser preenchida pela Lista tipo Excel.";

const CHAVES_DO_CATALOGO: ReadonlySet<string> = new Set(OBRIG_CAMPOS.map((c) => c.key));
const NA_COMPRADO: ReadonlySet<string> = new Set(OBRIG_NA_COMPRADO);

/**
 * `tenant_config.obrig_colunas` → o mapa limpo, SEMPRE com os 2 fluxos (a mesma leitura do banco: só chave do catálogo com coluna escrita, na ordem do catálogo) e, SÓ quando algum fluxo tem ponto de partida,
 * a chave `inicio` com os fluxos que têm (texto não vazio): quem nunca ligou o botão continua gravando o mesmo mapa de antes.
 */
export function normalizarObrigColunas(v: unknown): ObrigColunasMapa {
  const { colunas, inicio } = lerObrigConfig({ obrig_colunas: v }, null);
  const mapa: ObrigColunasMapa = { proprio: { ...colunas.proprio }, comprado: { ...colunas.comprado } };
  const ini: ObrigInicioMapa = {};
  if (inicio.proprio !== null) ini.proprio = inicio.proprio;
  if (inicio.comprado !== null) ini.comprado = inicio.comprado;
  if (ini.proprio !== undefined || ini.comprado !== undefined) mapa.inicio = ini;
  return mapa;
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
  if (coluna === null || coluna.trim() === "" || coluna === SEGUIR_KANBAN) delete nivel[campo];
  else nivel[campo] = coluna;
  return { ...mapa, [fluxo]: nivel };
}

/**
 * Liga o ponto de partida de UM fluxo numa coluna (o botão "Exigir campos obrigatórios a partir daqui") ou o desliga (`null`/vazio = OMITE a chave: o banco recusa null). Só existe UM ponto de partida por fluxo:
 * ligar outra coluna troca a anterior; o outro fluxo e as colunas próprias de cada campo ficam intactos. `inicio` sem nenhum fluxo sai do mapa. Fluxo inválido = o mesmo mapa. Não decide se a coluna é permitida
 * (Reprovado, fora do fluxo): quem desenha o botão já não o oferece nesses casos (`estadoInicioDaColuna`); o banco aceitaria.
 */
export function definirInicioObrig(mapa: ObrigColunasMapa, fluxo: Fluxo, coluna: string | null): ObrigColunasMapa {
  if (fluxo !== "proprio" && fluxo !== "comprado") return mapa;
  const ini: ObrigInicioMapa = { ...(mapa.inicio ?? {}) };
  if (coluna === null || coluna.trim() === "") delete ini[fluxo];
  else ini[fluxo] = coluna;
  const { inicio: _antigo, ...resto } = mapa;
  return ini.proprio === undefined && ini.comprado === undefined ? resto : { ...resto, inicio: ini };
}

export type EstadoInicioColuna = "sem_botao" | "ligado" | "incluida" | "desligado";
/**
 * O que a linha de uma coluna do kanban mostra do ponto de partida: "sem_botao" (Reprovado e coluna que não está no fluxo — a tela não oferece o botão nelas), "ligado" (é a coluna de partida), "incluida"
 * (vem DEPOIS da coluna de partida no fluxo: os campos já valem ali, inclusive depois de um Reprovado gravado por fora) ou "desligado". Ponto de partida que sumiu do fluxo = ninguém está ligado nem "incluída" (a Config avisa à parte). `fluxoKeys` = as colunas do fluxo, na ordem.
 */
export function estadoInicioDaColuna(inicio: string | null | undefined, coluna: string, fluxoKeys: readonly string[]): EstadoInicioColuna {
  const k = normKey(coluna);
  const keys = fluxoKeys.map((x) => normKey(x));
  if (k === "reprovado" || !keys.includes(k)) return "sem_botao";
  if (inicio === null || inicio === undefined || inicio.trim() === "") return "desligado";
  const i = normKey(inicio);
  const posInicio = keys.indexOf(i);
  // Reprovado gravado por fora como ponto de partida (a tela não o oferece, mas a coluna aceita): o BANCO exige nas colunas DEPOIS dele (`_obrig_colunas_efetivas` não tira o Reprovado), então a tela mostra
  // "incluída" nelas. Ninguém aparece "ligado" (o Reprovado não tem o botão); o aviso do card explica. Fora do fluxo = nada é exigido = "desligado".
  if (posInicio < 0) return "desligado";
  if (k === i) return "ligado";
  return keys.indexOf(k) > posInicio ? "incluida" : "desligado";
}

/** "segue_kanban" = o campo não tem coluna própria: vale o ponto de partida do kanban (`inicio`). */
export type EstadoColunaObrig = "segue_kanban" | "ok" | "orfa" | "reprovado";
/** O ponto de partida do fluxo como o seletor o mostra: a coluna, o rótulo dela no quadro e como ela está em relação ao quadro ("ausente" = nenhuma coluna tem o botão ligado). */
export type InicioObrig = { coluna: string | null; rotulo: string | null; estado: "ausente" | "ok" | "orfa" | "reprovado" };
/** O que a tela mostra num seletor: a coluna PRÓPRIA gravada (como está no banco), como ela está em relação ao quadro, e o ponto de partida que o campo segue quando não tem coluna própria. */
export type SeletorObrig = { gravada: string | null; estado: EstadoColunaObrig; inicio: InicioObrig };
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
  /** Só em `ref_sku_definidos`, por fluxo: a coluna escolhida (própria ou ponto de partida) vem ANTES da coluna em que a REF nasce — "Vale a partir da coluna da REF (X)". */
  avisoRef?: Partial<Record<Fluxo, string>>;
};

/**
 * Os 4 campos da Integração (999600) não são condições do kanban (`CONDICAO_BY_KEY` não os conhece): o grupo vem desta tabela, escolhido um a um. Todos ficam em "Planejamento": a REF / SKU nasce e é regerada
 * na seção Códigos do Planejamento, o Preço de custo é a seção de custos do Planejamento, e as cores vêm do cadastro do tecido / variantes do produto, que o Planejamento escolhe.
 */
export const GRUPO_DAS_DA_INTEGRACAO: Readonly<Record<string, GrupoObrig>> = {
  ref_sku_definidos: "Planejamento",
  preco_custo_calculado: "Planejamento",
  cor_base_definida: "Planejamento",
  cor_apelido_definida: "Planejamento",
};

export const grupoDoCampo = (key: string): GrupoObrig =>
  Object.hasOwn(GRUPO_DAS_DA_INTEGRACAO, key) ? GRUPO_DAS_DA_INTEGRACAO[key] : CONDICAO_BY_KEY.get(key)?.modulo === "desenvolvimento" ? "Desenvolvimento" : "Planejamento";

/** O texto sob o seletor do REF / SKU quando a coluna escolhida vem antes da coluna em que a REF nasce. */
export const textoValeAPartirDaRef = (rotuloColunaRef: string): string => `Vale a partir da coluna da REF (${rotuloColunaRef})`;

function seletor(gravada: string | undefined, orfas: ReadonlySet<string>, fluxoKeys: ReadonlySet<string>, campo: string, inicio: InicioObrig): SeletorObrig {
  if (gravada === undefined || gravada.trim() === "") return { gravada: null, estado: "segue_kanban", inicio };
  if (orfas.has(campo)) return { gravada, estado: "orfa", inicio };
  return { gravada, estado: normKey(gravada) === "reprovado" && fluxoKeys.has("reprovado") ? "reprovado" : "ok", inicio };
}

/** O ponto de partida de um fluxo como o seletor o mostra (o rótulo vem do quadro; sem ele, a chave em palavras). */
function inicioDoSeletor(coluna: string | null, colunasDoFluxo: readonly ColunaBoard[]): InicioObrig {
  if (coluna === null) return { coluna: null, rotulo: null, estado: "ausente" };
  const k = normKey(coluna);
  const achada = colunasDoFluxo.find((c) => normKey(c.key) === k);
  const rotulo = achada?.label ?? humanizarColuna(coluna);
  if (k === "reprovado") return { coluna, rotulo, estado: achada ? "reprovado" : "orfa" };
  return { coluna, rotulo, estado: achada ? "ok" : "orfa" };
}

/** O texto do 1º item do seletor do campo: "Seguir o kanban (a partir de Em ajuste)"; sem ponto de partida válido, o texto diz por quê (o aviso do card explica). */
export function textoSeguirKanban(inicio: InicioObrig): string {
  if (inicio.estado === "ok" && inicio.rotulo) return `Seguir o kanban (a partir de ${inicio.rotulo})`;
  if (inicio.estado === "orfa") return "Seguir o kanban (a coluna de partida não existe mais)";
  if (inicio.estado === "reprovado") return "Seguir o kanban (a partir de Reprovado)";
  return "Seguir o kanban (nenhuma coluna exige ainda)";
}

const NOME_DO_FLUXO: Record<Fluxo, string> = { proprio: "Cards fabricados", comprado: "Produtos comprados" };

/**
 * Os avisos do card, UM por fluxo (não um por campo: seriam até 39 iguais): há campo que segue o kanban e o ponto de partida do fluxo não vale — nenhuma coluna ligada ("Nenhuma coluna exige ainda"), a coluna
 * sumiu do quadro ou é o Reprovado. Em todos os casos nada é exigido por ele e ninguém fica travado. Fluxo sem campo seguindo o kanban, ou com ponto de partida válido, não avisa.
 */
export function avisosInicio(linhas: readonly LinhaObrig[]): { fluxo: Fluxo; texto: string }[] {
  const out: { fluxo: Fluxo; texto: string }[] = [];
  for (const fluxo of ["proprio", "comprado"] as const) {
    const seguem = linhas
      .map((l) => (fluxo === "proprio" ? l.proprio : l.comprado))
      .filter((s): s is SeletorObrig => typeof s === "object" && s !== null && s.estado === "segue_kanban");
    if (seguem.length === 0) continue;
    const estado = seguem[0].inicio.estado;
    if (estado === "ok") continue;
    out.push({ fluxo, texto: `${NOME_DO_FLUXO[fluxo]}: ${estado === "orfa" ? TEXTO_INICIO_ORFAO : estado === "reprovado" ? TEXTO_INICIO_REPROVADO : TEXTO_NENHUMA_COLUNA_EXIGE}` });
  }
  return out;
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
  /** O rascunho de `status_kanban` e de `ref_exibir_status` da página: com eles se sabe em que coluna a REF nasce (REF / SKU só vale a partir dela). Sem eles a linha do REF / SKU não avisa. */
  refDaLoja?: { statusKanban: unknown; refExibirStatus: unknown };
}): LinhaObrig[] {
  const liberados = new Set(a.permitidos);
  const keysProprio = a.fluxoProprio.map((c) => normKey(c.key));
  const keysComprado = (a.fluxoComprado ?? []).map((c) => normKey(c.key));
  const cfg = {
    permitidos: [...liberados], colunas: a.colunas, inicio: { proprio: a.colunas.inicio?.proprio ?? null, comprado: a.colunas.inicio?.comprado ?? null }, exigeEnvio: true,
    ref: a.refDaLoja ? lerRefDaLoja({ status_kanban: a.refDaLoja.statusKanban, ref_exibir_status: a.refDaLoja.refExibirStatus }) : undefined,
  };
  const inicioProprio = inicioDoSeletor(inicioDoFluxo(cfg, "proprio"), a.fluxoProprio);
  const inicioComprado = inicioDoSeletor(inicioDoFluxo(cfg, "comprado"), a.fluxoComprado ?? []);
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
      proprio: seletor(Object.hasOwn(a.colunas.proprio, c.key) ? a.colunas.proprio[c.key] : undefined, orfasProprio, setProprio, c.key, inicioProprio),
      comprado: a.fluxoComprado === null
        ? null
        : NA_COMPRADO.has(c.key)
          ? "nao_se_aplica"
          : seletor(Object.hasOwn(a.colunas.comprado, c.key) ? a.colunas.comprado[c.key] : undefined, orfasComprado, setComprado, c.key, inicioComprado),
    };
    if (c.aviso) linha.aviso = c.aviso;
    if (c.key === "grade_preenchida" && a.fluxoComprado !== null && gradeSemSecao) linha.dicaGrade = TEXTO_DICA_GRADE;
    if (c.key === "ref_sku_definidos") {
      const avisoRef: Partial<Record<Fluxo, string>> = {};
      const um = (fluxo: Fluxo, sel: SeletorObrig | "nao_se_aplica" | null, board: readonly ColunaBoard[], keys: readonly string[]) => {
        if (typeof sel !== "object" || sel === null) return;
        // a coluna que vale para o campo: a própria (sem ser órfã) ou, se segue o kanban, o ponto de partida
        const escolhida = sel.estado === "segue_kanban" ? sel.inicio.coluna : sel.estado === "ok" ? sel.gravada : null;
        if (escolhida === null) return;
        const col = normKey(escolhida);
        const pos = keys.indexOf(col);
        if (pos < 0) return;
        const colRef = colunaDaRef(cfg, keys);
        if (colRef === null) return;
        const posRef = keys.indexOf(normKey(colRef));
        if (posRef > pos) avisoRef[fluxo] = textoValeAPartirDaRef(board.find((b) => normKey(b.key) === normKey(colRef))?.label ?? humanizarColuna(colRef));
      };
      um("proprio", linha.proprio, a.fluxoProprio, keysProprio);
      um("comprado", linha.comprado, a.fluxoComprado ?? [], keysComprado);
      if (Object.keys(avisoRef).length > 0) linha.avisoRef = avisoRef;
    }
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

/** O ponto de partida de cada kanban em palavras, para a Auditoria e o banner de conflito: "Exigir a partir de: Em ajuste (cards fabricados)". Fluxo sem ponto de partida não entra. */
const NOME_INICIO: Record<Fluxo, string> = { proprio: "cards fabricados", comprado: "produtos comprados" };
function partesDoInicio(inicio: ObrigInicioMapa | undefined, rotuloColuna: (key: string) => string): string[] {
  const out: string[] = [];
  for (const f of ["proprio", "comprado"] as const) {
    const col = inicio?.[f];
    if (col !== undefined) out.push(`Exigir a partir de: ${rotuloColuna(col)} (${NOME_INICIO[f]})`);
  }
  return out;
}

/**
 * Resumo do mapa para a Auditoria: "Próprios: NCM → Em ajuste · Comprados: nenhum · Exigir a partir de: Em ajuste (cards fabricados)" (o ponto de partida só aparece quando existe). LISTA TODOS os campos
 * (no máximo os 39 do catálogo, por fluxo): um corte faria o "de" e o "para" de uma gravação saírem iguais quando só o 4º campo em diante mudou. `rotuloColuna` troca a chave pelo rótulo do quadro (se souber).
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
  return [parte("Próprios", "proprio", m.proprio), parte("Comprados", "comprado", m.comprado), ...partesDoInicio(m.inicio, rotuloColuna)].join(" · ");
}

/**
 * As entradas do mapa que o banco ESCONDEU de quem não vê custo (migration 998800: dentro de `obrig_colunas` ele esconde, uma a uma, as chaves com palavra de dinheiro — os 3 `preco_*_preenchido`),
 * por fluxo, e o texto que a Auditoria mostra no lugar da coluna. Quem lê a marca do banco (`audit-legivel.ts`) monta isto; este arquivo não conhece a marca.
 */
export type ObrigEntradasEscondidas = { proprio: ReadonlySet<string>; comprado: ReadonlySet<string>; texto: string };

/** O texto do campo que um dos lados não tem (o outro lado tem coluna própria escolhida): "NCM → segue o kanban". */
export const TEXTO_SEGUE_O_KANBAN = "segue o kanban";
/** O texto do ponto de partida que um dos lados não tem (o outro lado ligou o botão): "Exigir a partir de: nenhuma coluna (cards fabricados)". */
export const TEXTO_SEM_COLUNA_DE_PARTIDA = "nenhuma coluna";

/**
 * Resumo de UM lado do conflito do mapa (banner "meu … · novo …"), SÓ nas entradas que DIFEREM entre os 2 lados — o mesmo critério do "pode ir para": o que é igual nos
 * dois lados não entra, então "meu" e "novo" nunca saem com o mesmo texto quando há diferença (um corte por quantidade esconderia justamente o campo que mudou e o "manter meu"
 * sobrescreveria o colega sem ninguém ver). Só entram os fluxos que diferem; o campo que o lado não tem diz "segue o kanban" e o ponto de partida que o lado não tem diz "nenhuma coluna". Sem corte. `undefined` = nenhuma entrada diferente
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
      itens.push(`${c.rotulo} → ${x === undefined ? TEXTO_SEGUE_O_KANBAN : rotuloColuna(x)}`);
    }
    return itens.length === 0 ? null : `${titulo}: ${itens.join(", ")}`;
  };
  const inicio = (f: Fluxo): string | null => {
    const x = a.inicio?.[f];
    const y = b.inicio?.[f];
    return x === y ? null : `Exigir a partir de: ${x === undefined ? TEXTO_SEM_COLUNA_DE_PARTIDA : rotuloColuna(x)} (${NOME_INICIO[f]})`;
  };
  const partes = [parte("Próprios", a.proprio, b.proprio), parte("Comprados", a.comprado, b.comprado), inicio("proprio"), inicio("comprado")].filter((p): p is string => p !== null);
  return partes.length === 0 ? undefined : partes.join(" · ");
}
