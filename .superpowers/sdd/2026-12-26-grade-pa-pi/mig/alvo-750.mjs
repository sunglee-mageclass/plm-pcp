// Alvo 750 do gerador `gerar-e2.mjs` (Tarefa 5: aposentar o "Aplicar ao modelo" do Produto Acabado no banco, migration 20261231999750). Dados do alvo: nenhuma funcao nova; UMA funcao redefinida
// (`_aplicar_produto_ao_modelo_core(uuid)`: o corpo vira so o RAISE; a funcao FICA, o DROP e da faxina). O wrapper `aplicar_produto_ao_modelo(uuid)` NAO muda: mantem os portoes de hoje (modulo,
// permissao de pagina) e chama o nucleo. Nada de corpo editado a mao na migration: mude este arquivo e gere de novo (`node gerar-e2.mjs 750`).
import { DEPS_720 } from "./alvo-730.mjs";
import { DEPS_730 } from "./alvo-740.mjs";

// as 2 funcoes novas da 999740 (Tarefa 4): so conferidas (o espelho automatico do produto, do card e da OC tem de existir antes de aposentar o botao antigo)
export const DEPS_740 = [
  ["public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)", "cf597db25b1ef389e88c6a3696430953"],
  ["public._grade_comprado_oc_para_produto(text,uuid,text,boolean)", "223211bef9699d6afc3d2e229e908a12"],
];

// o corpo VIVO de ANTES (md5 do texto inteiro = 24c3488391ac79b8d9646517eaf97b44; a ancora e o corpo todo e aparece 1x)
const CORPO_ANTES = `declare
  v_tenant uuid;
  p record;
  v_grade jsonb;
  v_total numeric;
  rec record;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  select * into p from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Produto não encontrado';
  end if;
  if p.modelo_id is null then
    raise exception 'Este produto ainda não tem card no Planejamento — crie o card antes de aplicar.'
      using errcode = 'P0001';
  end if;

  -- Re-empurra APENAS modelo_grades (o modelo é o dono de nome/taxonomia depois de criado).
  delete from public.modelo_grades where modelo_id = p.modelo_id;
  for rec in select ordem, qtd from public.produto_acabado_variantes where produto_acabado_id = _produto_id loop
    v_grade := public._pa_grade_variante(p.grupo_id, p.grade_proporcao, rec.qtd);
    select coalesce(sum((value)::numeric), 0) into v_total from jsonb_each_text(v_grade);
    insert into public.modelo_grades (modelo_id, variante_numero, grades, grade_total)
    values (p.modelo_id, rec.ordem, v_grade, v_total::int);
  end loop;
end;
`;

// o corpo de DEPOIS: so a recusa (ASCII; nenhum comentario cita nome de funcao ou tabela)
const CORPO_DEPOIS = `begin
  -- aposentado (E2): o espelho entre o produto e o card agora e automatico a cada Salvar, respeitando pedido, recebimento e Explosao; refazer a grade do card a partir do produto nao existe mais.
  raise exception 'aplicar_ao_modelo_aposentado' using errcode = 'P0001';
end;
`;

export const T750 = {
  _aplicar_produto_ao_modelo_core: [[CORPO_ANTES, CORPO_DEPOIS]],
};

export const REDEF_750 = [
  { arq: "_aplicar_produto_ao_modelo_core", fn: "public._aplicar_produto_ao_modelo_core(uuid)", antes: "24c3488391ac79b8d9646517eaf97b44" },
];

export const A750 = {
  ts: "20261231999750",
  nome: "e2_aplicar_aposentado",
  tag: "e2g9975",
  guc: null,
  novas: [],
  redef: REDEF_750,
  trocas: T750,
  titulo: "Tarefa 5: aposentar o Aplicar ao modelo do Produto Acabado no banco",
  deps720: [...DEPS_720, ...DEPS_730, ...DEPS_740],
  lifo: "LIFO: antes da 999740_down, da 999730_down, da 999720_down e da 999710_down",
  oQueFaz: [
    "--   Aposentar o \"Aplicar ao modelo\" do Produto Acabado: `_aplicar_produto_ao_modelo_core(uuid)` passa a SO recusar (P0001 'aplicar_ao_modelo_aposentado', para qualquer usuario, super admin inclusive); antes ele APAGAVA e refazia",
    "--     a grade do card a partir do produto sem olhar pedido (OC) nem Explosao. Agora o espelho produto -> card e card -> produto -> OC e automatico (999720, 999730 e 999740).",
    "--   O wrapper `aplicar_produto_ao_modelo(uuid)` NAO muda: mantem os portoes de hoje (modulo ligado, permissao de pagina; sem login = a recusa de login) e so entao chama o nucleo, que recusa. Nada grava, nada vai para a Auditoria.",
    "--   A funcao FICA (aposentada): o DROP e da faxina. A tela que chama o menu 'Aplicar ao modelo' sai na Tarefa 11. Nao cria objeto: nao ha `_down_drop`.",
  ].join("\n"),
};
