// Textos do Importar fotos por cor (motivos de cada foto que fica de fora e avisos da tela). Fonte ÚNICA: a tela e o
// relatório só usam estas funções e constantes. Os textos são os aprovados pelo dono; mudar um deles exige a aprovação
// dele. Não há texto de tela fora deste arquivo.
import { corApelidoLabel } from "@/lib/variante";
import type { Catalogo } from "./catalogo";
import { LIMITES } from "./plano";
import type { ItemCatalogo, Motivo } from "./tipos";

const MIB = 1024 * 1024;

/** `{c}`: o rótulo da cor como o card mostra em Anexos › Foto por cor ("COR - APELIDO", ou só a cor). */
const rotuloCor = (i: ItemCatalogo): string => corApelidoLabel(i.corNome, i.apelidoNome);

/** `{p} · {c}`: produto e cor. */
const produtoECor = (i: ItemCatalogo): string => `${i.nome} · ${rotuloCor(i)}`;

/** Número no jeito da tela (vírgula decimal): 25 → "25", 20,5 → "20,5". */
const numeroPtBr = (n: number): string => n.toLocaleString("pt-BR");

/** Um produto por `modeloId`, na ordem em que aparece (várias cores do mesmo produto contam uma vez). */
function produtosDistintos(itens: ItemCatalogo[]): ItemCatalogo[] {
  const vistos = new Set<string>();
  const out: ItemCatalogo[] = [];
  for (const i of itens) {
    if (vistos.has(i.modeloId)) continue;
    vistos.add(i.modeloId);
    out.push(i);
  }
  return out;
}

/** `{p} vN` (a versão do produto); sem versão, só o nome. */
const nomeComVersao = (i: ItemCatalogo): string =>
  i.versao == null ? i.nome : `${i.nome} v${i.versao}`;

/** O motivo de um arquivo ficar de fora, em português, para a prévia e o relatório. */
export function textoMotivo(m: Motivo): string {
  switch (m.codigo) {
    case "nao_imagem":
      return "Não é uma imagem.";
    case "formato_nao_suportado":
      return `Formato ${m.extensao.toUpperCase()} não aceito — envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG).`;
    case "grande_demais":
      return `Arquivo de ${numeroPtBr(m.mb)} MB — o limite é ${numeroPtBr(LIMITES.maxBytes / MIB)} MB por foto.`;
    case "sem_sku":
      return "Nenhum SKU da loja no começo do nome. O nome precisa começar pelo SKU até a cor do produto.";
    case "ambiguo": {
      // O candidato reprovado vem na lista (ele entra no mesmo casamento dos ativos): marcado, para a loja saber qual é.
      const lista = m.candidatos
        .map((c) => `${c.skuCor} (${produtoECor(c)}${c.reprovado ? " — reprovado" : ""})`)
        .join(", ");
      return `Mais de um SKU serve para este nome: ${lista}. Renomeie deixando só um possível.`;
    }
    case "sku_repetido": {
      const produtos = produtosDistintos(m.itens);
      const sku = m.itens[0]?.skuCor ?? "";
      if (produtos.length >= 2) {
        const lista = produtos.map(nomeComVersao).join(", ");
        return `O SKU ${sku} pertence a ${produtos.length} produtos: ${lista}. Corrija o cadastro para importar.`;
      }
      // Um produto só: duas cores dele (cor ou apelido sem sigla) caem no mesmo SKU.
      const nome = produtos[0]?.nome ?? "";
      return `O SKU ${sku} aparece em mais de uma cor de ${nome} (cor ou apelido sem sigla). Corrija as siglas no cadastro para importar.`;
    }
    case "reprovado":
      return `${produtoECor(m.item)} está reprovado — não recebe foto.`;
    case "cor_nao_encontrada":
      return `A cor ${rotuloCor(m.item)} não está no produto ${m.item.nome} (confira o Tecido 1 ou as cores do produto e salve o card).`;
    case "cor_repetida_no_produto":
      return `A cor ${rotuloCor(m.item)} aparece mais de uma vez no produto ${m.item.nome} — envie pelo card (Anexos › Foto por cor).`;
    case "ja_tinha_foto":
      return `${produtoECor(m.item)} já tem foto — a importação não troca foto. Para trocar, use o card (Anexos › Foto por cor).`;
    case "outra_foto_no_lote":
      return `Outra foto deste lote vai para ${produtoECor(m.item)}: ${m.vencedor}.`;
    case "desmarcada":
      return "Você marcou para não importar.";
    default: {
      const _exaustivo: never = m;
      return _exaustivo;
    }
  }
}

/**
 * Por que a loja não pode usar o modo (aviso âmbar no lugar da seleção). Tipado pelo `bloqueio` do catálogo: um motivo
 * novo lá faz o tsc exigir o texto aqui. `catalogo_vazio` é o caso sem bloqueio, mas sem nenhum produto com SKU até a cor.
 */
export const TEXTO_BLOQUEIO: Record<NonNullable<Catalogo["bloqueio"]> | "catalogo_vazio", string> =
  {
    sem_formato:
      "A loja ainda não tem Formato do SKU. Configure em Config da Loja › Formato do SKU para importar fotos por cor.",
    formato_sem_ref:
      "O Formato do SKU da loja não usa a REF — o SKU até a cor se repete entre produtos e não serve para casar fotos.",
    formato_sem_cor:
      "O Formato do SKU da loja não usa a cor — o SKU até a cor seria só a REF e se repetiria entre as cores do produto.",
    formato_invalido: "O Formato do SKU da loja está inválido. Revise em Config da Loja.",
    catalogo_vazio: "Nenhum produto da loja tem SKU até a cor (faltam REF ou siglas de cor).",
  };

/** Aviso quando o tamanho fica no meio do SKU (o SKU até a cor deixa de ser prefixo do SKU completo). */
export const TEXTO_TAMANHO_NO_MEIO =
  "No formato da loja o tamanho fica no meio do SKU: o nome do arquivo precisa começar pelo SKU até a cor sem o tamanho " +
  "(o mesmo do Exportar dados › nível Cor).";

/** Aviso quando a seleção passa de `LIMITES.maxArquivos`. */
export const TEXTO_LIMITE_LOTE = `Selecione no máximo ${LIMITES.maxArquivos} fotos por vez.`;
