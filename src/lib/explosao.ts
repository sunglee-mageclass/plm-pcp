// Fonte ÚNICA da Situação da Explosão — lista (entrada-saida.explosao.index.tsx) e
// detalhe (ExplosaoDetail.tsx) usam a MESMA regra, pra nunca divergir (ex.: lista mostra
// "Faltou estoque" mas o Sheet abre como se estivesse tudo certo).
import { emCentavos, textoQtd } from "@/lib/explosao-baixa";

export type ExplosaoSituacao = "aguardando" | "enviado" | "faltou_estoque";

/** "Faltou estoque" ⊂ "Enviado" — só é declarado quando ficou déficit no ÚLTIMO envio,
 *  persistido em `cad.deficit_corte` (regravado do zero / limpo a cada envio-reenvio
 *  por `_baixar_estoque_tecido_corte_core`). */
export function situacaoExplosao(enviadoCorte: boolean, deficitCorte: unknown): ExplosaoSituacao {
  if (!enviadoCorte) return "aguardando";
  return Array.isArray(deficitCorte) && deficitCorte.length > 0 ? "faltou_estoque" : "enviado";
}

// ── "Baixa diferente da metragem" (Deploy B, plano D7) ───────────────────────────────────────────────────────────────────────────────────────────────
// Aviso do detector único `explosao_baixa_divergencias()` (metragem gravada × baixa + falta, por cor). NÃO é uma 4ª situação: um produto pode estar "Faltou estoque"
// E com a baixa diferente da metragem ao mesmo tempo, e `ExplosaoSituacao` alimenta o chip da lista e do detalhe (3 valores) — o aviso é um chip/faixa À PARTE.
// Nada é corrigido sozinho: a pessoa resolve com "Reenviar para PCP", que fica registrado.

export const ROTULO_BAIXA_DIFERENTE = "Baixa diferente da metragem";

/**
 * `variante` é o RÓTULO pronto do banco (nome, senão cor e apelido): a tela o imprime como veio, sem tradução própria. `variante_tecido_id` é OPCIONAL (o banco velho não manda) e só serve de CHAVE
 * de lista — duas cores podem ter o mesmo rótulo.
 */
export type BaixaDivergenciaCor = { variante: string; variante_tecido_id?: string; enviada: number; baixada: number; falta: number; diferenca: number };
export type BaixaDivergencia = { cad_id: string; modelo_id: string | null; cores: BaixaDivergenciaCor[] };

const numeroOuNull = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

// `baixada`/`falta` do detector: NULA ou ausente = 0 (a cor sem nenhuma linha de baixa); só o que NÃO é nulo e não vira número devolve `null` (a cor é descartada).
const nulaVale0 = (v: unknown): number | null => (v === null || v === undefined ? 0 : numeroOuNull(v));

/**
 * O JSON de `explosao_baixa_divergencias()` (`[{cad_id, modelo_id, cores:[{variante, enviada, baixada, falta, diferenca}]}]`) → lista tipada. Tolerante: nunca lança.
 *
 * CONTRATO do detector (a Task 1 e o Passo 0 têm de cumprir o mesmo):
 *  • LIMITE do "diferente": 1 centavo, em TODO lugar — |diferença| ≥ 0,01 DEPOIS de arredondar a 2 casas (meio centavo sobe: 0,005 já é diferença; 0,004 não). `corDifere` é a conta do TS;
 *    a consulta do banco (e qualquer lista do Passo 0) deve filtrar por `abs(round(diferença, 2)) >= 0.01`, nunca por `> 0.001` nem por `<> 0`.
 *  • `enviada` e `variante` são obrigatórias: sem elas a cor não tem como ser conta e é DESCARTADA (item sem `cad_id` ou sem a lista `cores` também).
 *  • `baixada` ou `falta` NULA (ou ausente) conta como 0, e a cor FICA. É uma exceção deliberada à regra "nunca `?? 0`" deste lado: cor acrescentada depois do envio ainda não tem linha de baixa, o
 *    `SUM` dá NULL, e é exatamente a divergência que o aviso procura — descartá-la calado a esconderia. Texto que não é número ainda descarta a cor.
 *  • Sem `diferenca` vale enviada − (baixada + falta).
 */
export function lerBaixaDivergencias(json: unknown): BaixaDivergencia[] {
  if (!Array.isArray(json)) return [];
  const out: BaixaDivergencia[] = [];
  for (const it of json) {
    if (!it || typeof it !== "object" || Array.isArray(it)) continue;
    const o = it as Record<string, unknown>;
    if (typeof o.cad_id !== "string" || o.cad_id === "" || !Array.isArray(o.cores)) continue;
    const cores: BaixaDivergenciaCor[] = [];
    for (const c of o.cores as unknown[]) {
      if (!c || typeof c !== "object" || Array.isArray(c)) continue;
      const k = c as Record<string, unknown>;
      const enviada = numeroOuNull(k.enviada);
      const baixada = nulaVale0(k.baixada); // NULA = 0 (ver o contrato acima); texto que não é número = null → descarta
      const falta = nulaVale0(k.falta);
      if (typeof k.variante !== "string" || enviada === null || baixada === null || falta === null) continue;
      const cor: BaixaDivergenciaCor = { variante: k.variante, enviada, baixada, falta, diferenca: numeroOuNull(k.diferenca) ?? enviada - (baixada + falta) };
      if (typeof k.variante_tecido_id === "string" && k.variante_tecido_id !== "") cor.variante_tecido_id = k.variante_tecido_id; // ausente (banco velho) = sem a chave
      cores.push(cor);
    }
    out.push({ cad_id: o.cad_id, modelo_id: typeof o.modelo_id === "string" ? o.modelo_id : null, cores });
  }
  return out;
}

// `diferenca` sempre chega como número finito (a leitura calcula quando falta); sem número válido NÃO é diferença (nunca `?? 0` numa comparação).
const corDifere = (c: BaixaDivergenciaCor): boolean => {
  const centavos = emCentavos(c.diferenca, false);
  return centavos !== null && centavos !== 0;
};

/** Alguma cor com diferença de pelo menos 1 centavo (|diferença| ≥ 0,01 depois de arredondar a 2 casas, a precisão da coluna; nunca `!== 0` em ponto flutuante). Ver o contrato em `lerBaixaDivergencias`. */
export function temBaixaDiferente(d: BaixaDivergencia | null | undefined): boolean {
  return !!d && d.cores.some(corDifere);
}

/** A divergência DESTE produto (pelo `cad_id`), só se há diferença; senão `null`. */
export function baixaDiferenteDoCad(lista: ReadonlyArray<BaixaDivergencia> | null | undefined, cadId: string): BaixaDivergencia | null {
  const d = lista?.find((x) => x.cad_id === cadId) ?? null;
  return temBaixaDiferente(d) ? d : null;
}

/** Uma linha por cor que difere, com a CHAVE da lista (o `variante_tecido_id` quando o banco manda; senão a posição + o texto): "Preto: metragem 100 m, baixada 80 m, falta 10 m". */
export function linhasBaixaDiferente(d: BaixaDivergencia): { chave: string; texto: string }[] {
  return d.cores.filter(corDifere).map((c, i) => {
    const texto = `${c.variante}: metragem ${textoQtd(c.enviada, " m")}, baixada ${textoQtd(c.baixada, " m")}, falta ${textoQtd(c.falta, " m")}`;
    return { chave: c.variante_tecido_id ? `${c.variante_tecido_id}-${i}` : `${i}-${texto}`, texto };
  });
}

/** Uma linha por cor que difere: "Preto: metragem 100 m, baixada 80 m, falta 10 m". */
export function textoBaixaDiferente(d: BaixaDivergencia): string[] {
  return linhasBaixaDiferente(d).map((l) => l.texto);
}
