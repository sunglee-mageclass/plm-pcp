// Catálogo de SKU "até a cor" do Importar fotos por cor: lista os produtos × cor da loja com o SKU que o formato
// da loja gera SEM a parte `tamanho` (ex.: `OPVL1497AZ042`). É o que o matcher (casar.ts) indexa.
//
// É o espelho, no navegador, do NÍVEL 2 do Exportar (`_exportar_produtos_core`, campo `ref_sku`):
//   formatoAteCor   ⇄ o bloco "SKU ate a cor (nivel 2)" do Exportar (formato sem `tamanho`; o separador `tamanho|próx`
//                     passa a ligar a parte anterior à seguinte)
//   resolverSku     ⇄ `_sku_resolver` (sku-montar.ts, já ancorado por anti-drift próprio)
//   as cores do produto vêm das mesmas 3 origens de `_skus_calc_ref_tipo`: interno = Tecido 1, revenda = produtos
//   acabados, importado = produtos importados; uma linha por par (cor, apelido).
// Anti-drift contra o banco: tests/integration/fotos-cor-catalogo-antidrift.test.ts.
//
// Fora do catálogo (de propósito): produto SEM REF (o SKU degeneraria em só a sigla da cor, que se repete entre
// produtos) e cor SEM sigla (o resolvedor não gera SKU). Os dois são contados em `contagem`.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buscarTodas } from "@/lib/buscar-todas";
import { ehReprovadoStatus } from "@/lib/reprovado";
import {
  chaveSeparador,
  normalizarRefSku,
  normalizarSkuConfig,
  normalizarTamanhosSku,
  resolverSku,
  type SkuConfig,
} from "@/lib/sku-montar";
import type { ItemCatalogo } from "./tipos";

/** Uma cor de um produto: a cor base e, se houver, o apelido (`variantes_tecido` / variantes do produto comprado). */
export type ParCor = { cor_id: string | null; cor_apelido_id: string | null };

/** Tudo o que o catálogo precisa, já lido do banco (ver `carregarCatalogo`) e em formato plano. */
export type DadosCatalogo = {
  /** `tenant_config.sku_config` cru (jsonb); a regra do servidor é reaplicada aqui por `normalizarSkuConfig`. */
  skuConfig: unknown;
  /** `tenant_config.tamanhos_sku` cru (lado do tamanho → sigla). */
  tamanhosSku: unknown;
  modelos: {
    id: string;
    nome: string | null;
    ref: string | null;
    origem: string | null;
    versao: number | null;
    modelo_base_id: string | null;
    status_planejamento: string | null;
    status_desenvolvimento: string | null;
  }[];
  /** Linhas do Tecido 1 (`modelo_tecidos` tipo `tecido`, número 1) de produto interno; um modelo pode ter mais de uma linha. */
  tecido1: { modelo_id: string; empresa_id?: string | null; cores: ParCor[] }[];
  /** Cores dos produtos comprados (revenda = produtos acabados, importado = produtos importados). */
  produtos: { modelo_id: string; origem: "revenda" | "importado"; empresa_id?: string | null; cores: ParCor[] }[];
  cores: { id: string; nome: string; sigla_sku: string | null }[];
  apelidos: { id: string; nome: string; sigla_sku: string | null }[];
  /** Empresas (fornecedores) da loja com `sigla_sku` — usado quando o Formato do SKU inclui `fornecedor`. */
  empresas?: { id: string; nome_fantasia: string; sigla_sku: string | null }[];
};

export type Catalogo = {
  /**
   * Por que não dá para casar fotos pelo SKU nesta loja:
   *  - `sem_formato`: a loja não tem formato de SKU (nenhuma parte);
   *  - `formato_sem_ref`: o formato não usa a REF, então o SKU até a cor se repete entre produtos;
   *  - `formato_sem_cor`: o formato tem REF mas nenhuma cor (nem `cor_base` nem `cor_apelido`), então o SKU até a cor
   *    seria só a REF e todas as cores do produto dividiriam o mesmo SKU;
   *  - `formato_invalido`: o formato guardado não passa na regra do servidor.
   * Precedência, quando mais de um vale: `formato_invalido`, `sem_formato`, `formato_sem_ref`, `formato_sem_cor`.
   * Com bloqueio, `itens` é `[]`, `contagem` é toda zero e `tamanhoNoMeio` é `false`.
   */
  bloqueio: null | "sem_formato" | "formato_sem_ref" | "formato_sem_cor" | "formato_invalido";
  /**
   * O tamanho existe no formato e NÃO é a última parte (no meio ou no início). Nesse caso o SKU "até a cor" não é um
   * prefixo do SKU completo, e a loja precisa nomear as fotos pelo SKU do nível “Até cor” do Exportar (aviso na prévia).
   */
  tamanhoNoMeio: boolean;
  itens: ItemCatalogo[];
  /** `tenant_config.tamanhos_sku` normalizado (o matcher usa as siglas para reconhecer o tamanho colado no nome). */
  tamanhosSku: Record<string, string> | null;
  /**
   * Unidades diferentes de propósito (o que a prévia mostra):
   *  - `produtos`: produtos (cards) com pelo menos 1 cor no catálogo;
   *  - `semRef`: produtos sem REF, fora do catálogo (conta o produto, mesmo sem cor);
   *  - `semSigla`: cores (pares cor + apelido de um produto) fora por falta de sigla de cor;
   *  - `reprovados`: produtos do `produtos` que estão reprovados (as cores deles entram no catálogo com `reprovado: true`).
   */
  contagem: { produtos: number; semRef: number; semSigla: number; reprovados: number };
};

/**
 * O formato do SKU sem a parte `tamanho` (o SKU "até a cor"). Espelha o Exportar: o separador anda com a parte que
 * vem DEPOIS dele, então com o tamanho no meio o `tamanho|próx` passa a ligar a parte anterior à seguinte
 * (`ant|próx`). Tamanho no início ou no fim só sai das partes. Os demais separadores e `cor_no_nome` ficam.
 */
export function formatoAteCor(cfg: SkuConfig): SkuConfig {
  const pos = cfg.partes.indexOf("tamanho");
  if (pos < 0) return cfg;
  const separadores = { ...cfg.separadores };
  if (pos > 0 && pos < cfg.partes.length - 1) {
    const proxima = cfg.partes[pos + 1];
    const depois = separadores[chaveSeparador("tamanho", proxima)];
    if (depois !== undefined) separadores[chaveSeparador(cfg.partes[pos - 1], proxima)] = depois;
  }
  return { ...cfg, partes: cfg.partes.filter((p) => p !== "tamanho"), separadores };
}

function bloqueado(
  bloqueio: NonNullable<Catalogo["bloqueio"]>,
  tamanhosSku: Catalogo["tamanhosSku"],
): Catalogo {
  return {
    bloqueio,
    tamanhoNoMeio: false,
    itens: [],
    tamanhosSku,
    contagem: { produtos: 0, semRef: 0, semSigla: 0, reprovados: 0 },
  };
}

/** Junta as cores por chave (um modelo pode ter várias linhas de Tecido 1 / de produto), na ordem em que vieram. */
function juntarPorChave(linhas: { chave: string; cores: ParCor[] }[]): Map<string, ParCor[]> {
  const mapa = new Map<string, ParCor[]>();
  for (const l of linhas) {
    const atual = mapa.get(l.chave);
    if (atual) atual.push(...l.cores);
    else mapa.set(l.chave, [...l.cores]);
  }
  return mapa;
}

/** Monta o catálogo (puro): aplica o formato da loja a cada produto × cor. */
export function montarCatalogo(d: DadosCatalogo): Catalogo {
  const tamanhos = normalizarTamanhosSku(d.tamanhosSku);
  const tamanhosSku = tamanhos.ok ? tamanhos.valor : null;

  const formato = normalizarSkuConfig(d.skuConfig);
  if (!formato.ok) return bloqueado("formato_invalido", tamanhosSku);
  const cfg = formato.valor;
  if (cfg === null || cfg.partes.length === 0) return bloqueado("sem_formato", tamanhosSku);
  if (!cfg.partes.includes("ref")) return bloqueado("formato_sem_ref", tamanhosSku);
  if (!cfg.partes.includes("cor_base") && !cfg.partes.includes("cor_apelido")) {
    return bloqueado("formato_sem_cor", tamanhosSku);
  }

  const posTamanho = cfg.partes.indexOf("tamanho");
  const tamanhoNoMeio = posTamanho >= 0 && posTamanho < cfg.partes.length - 1;
  const cfgCor = formatoAteCor(cfg);

  const corPorId = new Map(d.cores.map((c) => [c.id, c]));
  const apelidoPorId = new Map(d.apelidos.map((a) => [a.id, a]));
  const empresaPorId = new Map((d.empresas ?? []).map((e) => [e.id, e]));
  const doTecido1 = juntarPorChave(d.tecido1.map((t) => ({ chave: t.modelo_id, cores: t.cores })));
  const doProduto = juntarPorChave(
    d.produtos.map((p) => ({ chave: `${p.modelo_id}|${p.origem}`, cores: p.cores })),
  );
  // Fornecedor por produto (espelho de `_sku_fornecedor_modelo`): 1ª linha (por ordem de id) com empresa da loja.
  const fornTecido1 = new Map<string, string>();
  for (const t of d.tecido1) {
    if (!fornTecido1.has(t.modelo_id) && t.empresa_id && empresaPorId.has(t.empresa_id)) {
      fornTecido1.set(t.modelo_id, t.empresa_id);
    }
  }
  const fornProduto = new Map<string, string>();
  for (const p of d.produtos) {
    const ch = `${p.modelo_id}|${p.origem}`;
    if (!fornProduto.has(ch) && p.empresa_id && empresaPorId.has(p.empresa_id)) {
      fornProduto.set(ch, p.empresa_id);
    }
  }

  const itens: ItemCatalogo[] = [];
  const contagem = { produtos: 0, semRef: 0, semSigla: 0, reprovados: 0 };

  for (const m of d.modelos) {
    if (normalizarRefSku(m.ref) === "") {
      contagem.semRef++;
      continue;
    }
    const origem = m.origem ?? "interno"; // igual ao `coalesce(origem, 'interno')` do Exportar
    if (origem !== "interno" && origem !== "revenda" && origem !== "importado") continue; // origem que o Exportar também não lê
    const pares =
      origem === "interno"
        ? (doTecido1.get(m.id) ?? [])
        : (doProduto.get(`${m.id}|${origem}`) ?? []);
    const empId =
      origem === "interno"
        ? (fornTecido1.get(m.id) ?? null)
        : (fornProduto.get(`${m.id}|${origem}`) ?? null);
    const emp = empId ? (empresaPorId.get(empId) ?? null) : null;
    const fornecedor = emp ? { id: emp.id, nome: emp.nome_fantasia, sigla: emp.sigla_sku } : null;
    const reprovado = ehReprovadoStatus(m.status_desenvolvimento, m.status_planejamento);

    const vistos = new Set<string>();
    let entrou = false;
    for (const par of pares) {
      if (!par.cor_id) continue; // variante sem cor base não tem SKU até a cor
      const chave = `${par.cor_id}|${par.cor_apelido_id ?? ""}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);

      const cor = corPorId.get(par.cor_id) ?? null;
      const apelido = par.cor_apelido_id ? (apelidoPorId.get(par.cor_apelido_id) ?? null) : null;
      const { sku } = resolverSku({
        cfg: cfgCor,
        ref: m.ref,
        cor: cor && { id: cor.id, nome: cor.nome, sigla: cor.sigla_sku },
        apelido: apelido && { id: apelido.id, nome: apelido.nome, sigla: apelido.sigla_sku },
        tamanhoKey: "",
        tipo: "letra",
        tamanhosSku: null,
        fornecedor,
      });
      if (sku === null) {
        contagem.semSigla++;
        continue;
      }
      itens.push({
        skuCor: sku,
        modeloId: m.id,
        familiaId: m.modelo_base_id ?? m.id,
        versao: m.versao,
        nome: m.nome ?? "",
        ref: (m.ref ?? "").trim(),
        origem,
        corId: par.cor_id,
        corApelidoId: par.cor_apelido_id,
        corNome: cor?.nome ?? null,
        apelidoNome: apelido?.nome ?? null,
        reprovado,
      });
      entrou = true;
    }
    if (entrou) {
      contagem.produtos++;
      if (reprovado) contagem.reprovados++;
    }
  }

  return { bloqueio: null, tamanhoNoMeio, itens, tamanhosSku, contagem };
}

// ──────────────────────────────── leitura (RLS da loja) ────────────────────────────────

type LinhaModelo = DadosCatalogo["modelos"][number];
type LinhaCor = DadosCatalogo["cores"][number];
type LinhaEmpresa = NonNullable<DadosCatalogo["empresas"]>[number];
type Embutido<T> = T | T[] | null | undefined;
type VarianteCor = { cor_id?: string | null; cor_apelido_id?: string | null };
type LinhaTecido = {
  modelo_id: string | null;
  artigo?: Embutido<{ empresa_id?: string | null }>;
  modelo_tecido_variantes: Embutido<{ variantes_tecido: Embutido<VarianteCor> }>;
};
type LinhaAcabado = {
  modelo_id: string | null;
  empresa_id?: string | null;
  produto_acabado_variantes: Embutido<VarianteCor>;
};
type LinhaImportado = {
  modelo_id: string | null;
  empresa_id?: string | null;
  produto_importado_variantes: Embutido<VarianteCor>;
};

/** Um embed to-one do PostgREST vem como objeto (ou nulo); um to-many, como lista. Aceita as duas formas. */
function comoLista<T>(v: Embutido<T>): T[] {
  if (v === null || v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

const parCor = (v: VarianteCor): ParCor => ({
  cor_id: v.cor_id ?? null,
  cor_apelido_id: v.cor_apelido_id ?? null,
});

/**
 * Lê o que o catálogo precisa, com a RLS da loja (nenhuma outra loja aparece). Defesa em profundidade: toda leitura
 * de tabela que tem `tenant_id` também filtra por ele (`tenant_config`, `modelos`, `produtos_acabados`,
 * `produtos_importados`, `cores`, `cores_apelido`); `modelo_tecidos` não tem a coluna e fica só pela RLS (pelo `modelos`
 * pai), e as variantes embutidas vêm junto da linha do pai. O PostgREST corta cada resposta em
 * 1.000 linhas: toda lista passa por `buscarTodas` (blocos de 1.000, ordem estável por `id`). Falha de leitura LANÇA:
 * um catálogo incompleto deixaria fotos caírem em "sem SKU" sem ninguém saber por quê.
 * Os produtos comprados só são lidos quando o módulo da loja existe (`comRevenda`, `comImportado`).
 */
export async function carregarCatalogo(
  sb: SupabaseClient,
  o: { tenantId: string; comRevenda: boolean; comImportado: boolean },
): Promise<DadosCatalogo> {
  const config = async () => {
    const { data, error } = await sb
      .from("tenant_config")
      .select("sku_config, tamanhos_sku")
      .eq("tenant_id", o.tenantId)
      .maybeSingle();
    if (error) throw error;
    return data as { sku_config?: unknown; tamanhos_sku?: unknown } | null;
  };

  const [cfg, modelos, tecidos, acabados, importados, cores, apelidos, empresas] = await Promise.all([
    config(),
    buscarTodas<LinhaModelo>((de, ate) =>
      sb
        .from("modelos")
        .select(
          "id, nome, ref, origem, versao, modelo_base_id, status_planejamento, status_desenvolvimento",
        )
        .eq("tenant_id", o.tenantId)
        .order("id")
        .range(de, ate),
    ),
    buscarTodas<LinhaTecido>((de, ate) =>
      sb
        .from("modelo_tecidos")
        .select("id, modelo_id, artigo:artigo_id(empresa_id), modelo_tecido_variantes(variantes_tecido(cor_id, cor_apelido_id))")
        .eq("tipo", "tecido")
        .eq("numero", 1)
        .order("id")
        .range(de, ate),
    ),
    o.comRevenda
      ? buscarTodas<LinhaAcabado>((de, ate) =>
          sb
            .from("produtos_acabados")
            .select("id, modelo_id, empresa_id, produto_acabado_variantes(cor_id, cor_apelido_id)")
            .eq("tenant_id", o.tenantId)
            .order("id")
            .range(de, ate),
        )
      : Promise.resolve<LinhaAcabado[]>([]),
    o.comImportado
      ? buscarTodas<LinhaImportado>((de, ate) =>
          sb
            .from("produtos_importados")
            .select("id, modelo_id, empresa_id, produto_importado_variantes(cor_id, cor_apelido_id)")
            .eq("tenant_id", o.tenantId)
            .order("id")
            .range(de, ate),
        )
      : Promise.resolve<LinhaImportado[]>([]),
    buscarTodas<LinhaCor>((de, ate) =>
      sb
        .from("cores")
        .select("id, nome, sigla_sku")
        .eq("tenant_id", o.tenantId)
        .order("id")
        .range(de, ate),
    ),
    buscarTodas<LinhaCor>((de, ate) =>
      sb
        .from("cores_apelido")
        .select("id, nome, sigla_sku")
        .eq("tenant_id", o.tenantId)
        .order("id")
        .range(de, ate),
    ),
    buscarTodas<LinhaEmpresa>((de, ate) =>
      sb
        .from("empresas")
        .select("id, nome_fantasia, sigla_sku")
        .eq("tenant_id", o.tenantId)
        .order("id")
        .range(de, ate),
    ),
  ]);

  const tecido1: DadosCatalogo["tecido1"] = [];
  for (const t of tecidos) {
    if (!t.modelo_id) continue; // linha órfã: sem produto não há SKU
    const cores1 = comoLista(t.modelo_tecido_variantes)
      .flatMap((v) => comoLista(v.variantes_tecido))
      .map(parCor);
    const empId = comoLista(t.artigo)[0]?.empresa_id ?? null;
    tecido1.push({ modelo_id: t.modelo_id, empresa_id: empId, cores: cores1 });
  }

  const produtos: DadosCatalogo["produtos"] = [];
  for (const p of acabados) {
    if (!p.modelo_id) continue; // produto ainda sem card: não tem REF do card
    produtos.push({
      modelo_id: p.modelo_id,
      origem: "revenda",
      empresa_id: p.empresa_id ?? null,
      cores: comoLista(p.produto_acabado_variantes).map(parCor),
    });
  }
  for (const p of importados) {
    if (!p.modelo_id) continue;
    produtos.push({
      modelo_id: p.modelo_id,
      origem: "importado",
      empresa_id: p.empresa_id ?? null,
      cores: comoLista(p.produto_importado_variantes).map(parCor),
    });
  }

  const sigla = (c: LinhaCor): LinhaCor => ({
    id: c.id,
    nome: c.nome,
    sigla_sku: c.sigla_sku ?? null,
  });
  return {
    skuConfig: cfg?.sku_config ?? null,
    tamanhosSku: cfg?.tamanhos_sku ?? null,
    modelos: modelos.map((m) => ({
      id: m.id,
      nome: m.nome,
      ref: m.ref,
      origem: m.origem,
      versao: m.versao,
      modelo_base_id: m.modelo_base_id,
      status_planejamento: m.status_planejamento,
      status_desenvolvimento: m.status_desenvolvimento,
    })),
    tecido1,
    produtos,
    cores: cores.map(sigla),
    apelidos: apelidos.map(sigla),
    empresas: empresas.map((e) => ({
      id: e.id,
      nome_fantasia: e.nome_fantasia,
      sigla_sku: e.sigla_sku ?? null,
    })),
  };
}
