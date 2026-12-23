/**
 * Mural — a PALETA da aparência (Task 12C; desenho § 5.9, D35/D41): as cores que a janela oferece para o FUNDO da faixa e do painel e para o TÍTULO. É o ÚNICO arquivo da aparência com cor literal (`#rrggbb`):
 * a cor escolhida é um DADO que a pessoa grava (fica igual no tema claro e no escuro), não um acento de UI do tema. Por isso o arquivo está em `EXCECAO_DADO_REAL` do teste anti-drift. `aparencia.ts` e as telas só leem daqui.
 * A ordem é a da janela. Todas em `#rrggbb` minúsculo (o formato que o banco aceita: `^#[0-9a-f]{6}$`).
 */
export type CorDaPaleta = { chave: string; nome: string; hex: string };

/** Os 12 fundos: 9 claros e suaves, o Terracota (meio-tom, onde a tinta a 70% fica mais fraca) e 2 escuros. */
export const PALETA_FUNDO: readonly CorDaPaleta[] = [
  { chave: "branco", nome: "Branco", hex: "#ffffff" },
  { chave: "areia", nome: "Areia", hex: "#f5efe6" },
  { chave: "creme", nome: "Creme", hex: "#fbf3d9" },
  { chave: "rosa", nome: "Rosa", hex: "#f8dfe3" },
  { chave: "pessego", nome: "Pêssego", hex: "#fbe3d0" },
  { chave: "lilas", nome: "Lilás", hex: "#e9e2f5" },
  { chave: "azul", nome: "Azul", hex: "#dde9f7" },
  { chave: "menta", nome: "Menta", hex: "#dcefe4" },
  { chave: "cinza", nome: "Cinza", hex: "#e8eaee" },
  { chave: "terracota", nome: "Terracota", hex: "#b5533c" },
  { chave: "navy", nome: "Navy", hex: "#1c2742" },
  { chave: "preto", nome: "Preto", hex: "#1a1a1a" },
];

/** As 8 cores do título. */
export const PALETA_TITULO: readonly CorDaPaleta[] = [
  { chave: "preto", nome: "Preto", hex: "#1a1a1a" },
  { chave: "branco", nome: "Branco", hex: "#ffffff" },
  { chave: "navy", nome: "Navy", hex: "#1c2742" },
  { chave: "vinho", nome: "Vinho", hex: "#6b1f33" },
  { chave: "terracota", nome: "Terracota", hex: "#b5533c" },
  { chave: "dourado", nome: "Dourado", hex: "#8a6a1f" },
  { chave: "verde", nome: "Verde", hex: "#1f4033" },
  { chave: "cinza", nome: "Cinza", hex: "#5b6270" },
];

/** As duas tintas do texto que fica direto sobre o fundo do painel (mês, nome da fila, "Sem peças") e a cor que o título ganha quando só o fundo é escolhido: `tintaPara` escolhe a de maior contraste. */
export const TINTA_ESCURA = "#1a1a1a";
export const TINTA_CLARA = "#ffffff";
