import { corApelidoLabel } from "@/lib/variante";
import { marcasDe, type ModeloReal, type ModeloRealMaterial } from "@/lib/plan-tecido/engine";

type Nome = { id: string; nome: string };

/**
 * Os cards da coleção (a leitura `plan-tecido-modelos` + as subcoleções) no formato que o motor semeia (`ModeloReal`). Era o corpo do `useMemo` do `PlanTecidoSheet`, extraído (Debugger 2ª rodada,
 * C-051/C-054) para o retry do P0409 montar a árvore fresca com a lista de cards RECÉM-LIDA — e não com a do render em que o Salvar foi clicado. Pura: mesma entrada, mesma saída.
 */
export function modelosReaisDe(modelosDb: ReadonlyArray<any> | null | undefined, subNomes: ReadonlyArray<Nome>): ModeloReal[] {
  if (!modelosDb) return [];
  const subIdPorNome = new Map<string, string>((subNomes as Nome[]).map((s) => [s.nome, s.id]));
  return modelosDb.map((m: any): ModeloReal => {
    const grade: ModeloReal["grade"] = {};
    for (const g of m.modelo_grades ?? []) {
      // E1 delta da sobra: o CARD é a fonte do estado da cor (vivo vence) — as 4 marcas do `modelo_grades` vêm junto (a cópia dela no plano pode estar sem a marca até a próxima derivação, O4).
      grade[Number(g.variante_numero)] = { grades: (g.grades ?? {}) as Record<string, number>, grade_total: Number(g.grade_total) || 0, ...marcasDe(g) };
    }
    // PARTICIONA por artigo REAL de cada variante: no BOM do Dev, variantes de OUTRO tecido podem
    // vir penduradas num bloco (mecanismo de "substitutos"). Aqui cada variante vai pro material do
    // SEU artigo (Malha Tessa com as dela, Fiore num material próprio) — sem lumpar/duplicar cor.
    const blocks = (m.modelo_tecidos ?? []).filter((t: any) => t.tipo === "tecido" || t.tipo === "forro");
    // Consumo confirmado no CAD por (tipo, numero) — fonte MAIS adiantada (item 3c). `cad` é to-many
    // (1:1 por trigger): pega o 1º. Só entra se > 0 ("vence se preenchido"), casado por tipo+numero.
    const cadConsumo = new Map<string, number>();
    for (const ct of (m.cad?.[0]?.cad_tecidos ?? []) as any[]) {
      const c = Number(ct?.consumo_cad) || 0;
      if (c > 0) cadConsumo.set(`${ct.tipo ?? "tecido"}|${Number(ct.numero) || 1}`, c);
    }
    // LOSS do tecido (17/dez) — [RF-2]/I1: card JÁ cortado (`cad.enviado_corte`) com ALGUMA metragem enviada à Explosão > 0 conta por ela, não pelo plano. A regra é a do ramo (b) do SERVIDOR
    // (`_plan_tecido_nec_variante_core`, migration 370000): a enviada é SOMADA POR VARIANTE (`group by artigo, variante`) sobre TODAS as linhas da Explosão do card — o tipo/número do bloco
    // da Explosão NÃO entra (mesmo artigo em 2 blocos, ou a mesma cor em 2 blocos, conta junto). `enviadas` = `variante_tecido_id` → Σ da `cad_tecido_variantes.metragem_enviada` (só > 0 e só com variante).
    // Cortado: o total da cor vai para a 1ª ocorrência dela nos materiais do card (as repetidas levam 0 — `necVivoPorVariante` soma as ocorrências, então o total não conta 2×) e TODA cor sem linha
    // na Explosão recebe 0 (o servidor também conta 0 nela). Não cortado — ou cortado SEM nenhuma enviada > 0 (§9: segue pelo plano) — recebe `null` e a tela conta consumo × (1 + perda) × grade.
    // MESMA regra de `marcadoresCortadoDo` (tests/integration/loss-helpers.ts), que prova a paridade tela × servidor (8.f).
    const enviadas = new Map<string, number>();
    for (const ct of (m.cad?.[0]?.cad_tecidos ?? []) as any[]) {
      for (const cv of (ct?.cad_tecido_variantes ?? []) as any[]) {
        const env = Number(cv?.metragem_enviada) || 0;
        if (env > 0 && cv?.variante_tecido_id) enviadas.set(cv.variante_tecido_id, (enviadas.get(cv.variante_tecido_id) ?? 0) + env);
      }
    }
    const cortado = !!m.cad?.[0]?.enviado_corte && enviadas.size > 0;
    const jaEntregues = new Set<string>(); // variantes cujo total já foi para a 1ª ocorrência
    const enviadaDaOcorrencia = (vid: string): number | null => {
      if (!cortado) return null;
      if (jaEntregues.has(vid)) return 0;
      jaEntregues.add(vid);
      return enviadas.get(vid) ?? 0;
    };
    const matByArtigo = new Map<string, ModeloRealMaterial>();
    const materialFor = (artigoId: string | null, artigoDet: any, refBlock: any): ModeloRealMaterial => {
      const key = artigoId ?? `__null_${refBlock?.numero ?? "x"}`;
      let mat = matByArtigo.get(key);
      if (!mat) {
        const ownBlock = blocks.find((b: any) => (b.artigo_id ?? null) === artigoId); // bloco do próprio artigo (consumo/tipo/numero)
        const block = ownBlock ?? refBlock;
        const det = ownBlock?.artigo ?? artigoDet ?? refBlock?.artigo ?? null;
        const tipo = (block?.tipo ?? "tecido") as "tecido" | "forro";
        const numero = Number(block?.numero) || 1;
        // Hierarquia do consumo (item 3c): CAD preenchido (>0) VENCE o BOM Dev; senão o BOM; o
        // fallback p/ o plano salvo (0 aqui) segue no merge (comConsumoDoPlano). `consumo_cad` é só
        // marcador de EXIBIÇÃO (tooltip "consumo do CAD") — não é gravado no plano.
        const consumoBom = Number(block?.consumo) || 0;
        const consumoCad = cadConsumo.get(`${tipo}|${numero}`) ?? 0;
        mat = {
          tipo,
          numero,
          artigo_id: artigoId,
          artigo_nome: (det?.nome ?? null) as string | null,
          artigo_unidade_medida: (det?.unidade_medida ?? null) as string | null,
          artigo_rendimento: det?.rendimento != null ? Number(det.rendimento) : null,
          preco_por_metro: det?.preco_por_metro != null ? Number(det.preco_por_metro) : null,
          consumo: consumoCad > 0 ? consumoCad : consumoBom,
          consumo_cad: consumoCad > 0 ? consumoCad : null,
          loss_percent: Number(block?.loss_percent) || 0,
          variantes: [],
        };
        matByArtigo.set(key, mat);
      }
      return mat;
    };
    for (const block of blocks) {
      const vs = (block.modelo_tecido_variantes ?? []) as any[];
      if (vs.length === 0) { materialFor(block.artigo_id ?? null, block.artigo, block); continue; }
      for (const v of vs) {
        const artigoReal = (v.variante?.artigo_id ?? block.artigo_id ?? null) as string | null;
        const mat = materialFor(artigoReal, v.variante?.artigo, block);
        mat.variantes.push({
          variante_tecido_id: v.variante_tecido_id,
          ordem: Number(v.ordem) || 0,
          multiplicador: Number(v.multiplicador) || 1,
          cor_nome: (v.variante?.cor?.nome ?? null) as string | null,
          label: corApelidoLabel(v.variante?.cor?.nome ?? null, v.variante?.apelido?.nome ?? null),
          cor_id: (v.variante?.cor_id ?? null) as string | null,
          cor_apelido_id: (v.variante?.cor_apelido_id ?? null) as string | null,
          complementa_variante_ids: Array.isArray(v.complementa_variante_ids) ? (v.complementa_variante_ids as string[]) : null,
          metragem_enviada: enviadaDaOcorrencia(v.variante_tecido_id),
        });
      }
    }
    const materiais: ModeloRealMaterial[] = [...matByArtigo.values()];
    // categoria de TECIDO do card = categoria do Tecido 1 (artigo.categoria_tecido_id) → categoriza
    // o card AUTOMATICAMENTE no canvas (mesma leitura que o botão "Agrupar por tecido" fazia manual).
    const tec1 = (blocks as any[]).find((b) => b.tipo === "tecido" && Number(b.numero) === 1) ?? (blocks as any[]).find((b) => b.tipo === "tecido");
    const categoria_tecido_id = (tec1?.artigo?.categoria_tecido_id ?? null) as string | null;
    return {
      id: m.id,
      created_at: (m.created_at ?? null) as string | null,
      ref: m.ref ?? null,
      nome: m.nome ?? null,
      categoria_tecido_id,
      // hierarquia de imagem (decisão do dono, G4): foto de modelo → desenho técnico →
      // croqui → foto de REFERÊNCIA → vazio. A referência só entra quando o modelo não tem
      // foto própria — a foto do modelo sempre vence.
      thumb_path:
        (Array.isArray(m.fotos_modelo) ? m.fotos_modelo[0] : null) ||
        m.desenho_tecnico_url ||
        m.croqui_url ||
        (Array.isArray(m.fotos_referencia) ? m.fotos_referencia[0] : null) ||
        null,
      subcolecao: m.subcolecao ?? null,
      subcolecao_id: m.subcolecao ? (subIdPorNome.get(m.subcolecao) ?? null) : null,
      linha_id: m.linha_id ?? null,
      markup_editado: m.markup_editado ?? null,
      categoria_id: m.categoria_principal_id ?? null,
      // fotos de referência do modelo (G4) — mesma coluna do Plan. Produto/Dev (interop)
      fotos_referencia: (m.fotos_referencia ?? []) as string[],
      proporcoes: (m.proporcoes ?? null) as Record<string, number> | null,
      tamanho_tipo: (m.tamanho_tipo ?? null) as "letra" | "numero" | null,
      materiais,
      // custo de materiais = Σ aviamentos/insumos do desenvolvimento (custo_previsto)
      materiais_custo: (m.modelo_aviamentos ?? []).reduce((s: number, a: any) => s + (Number(a.custo_previsto) || 0), 0),
      grade,
    };
  });
}
