// GERADO por .superpowers/sdd/2026-12-18-baixa-salvar-explosao-enviada/mig/gera.py junto com a migration 20261231700000 (nunca editar a mao; regerou a migration, regera este arquivo).
// md5(pg_get_functiondef) das 5 funcoes TROCADAS (ANTES = o texto que a 420000 do loss deixou; DEPOIS = o da 700000) e das 5 NOVAS.
export const MD5_700_ANTES: Record<string, string> = {
  "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)": "d7849ee9f7515a4bce1fef719df8dde4",
  "public.baixar_estoque_tecido_corte(uuid,integer)": "479cdb6b622619c568872ec6de81f556",
  "public.salvar_explosao_metragem(uuid,jsonb,integer)": "c113acb773c52f6d0b5e334e00cbc251",
  "public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)": "0cbf27161f527e91b13a1e625884ec3e",
  "public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)": "cbe72977377fe1d243e89aae65fdab74",
};
export const MD5_700_DEPOIS: Record<string, string> = {
  "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)": "220e8dc770609975faa51f15d21a226b",
  "public.baixar_estoque_tecido_corte(uuid,integer)": "dda4d222f3117ee89d33b27215aeecb1",
  "public.salvar_explosao_metragem(uuid,jsonb,integer)": "8ef396958f9307dd1113edc0adcc94d6",
  "public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)": "367e4c76b6881f3bd0ffbd0376c916a2",
  "public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)": "dcecd52a92d317b42a0e749a6d6e27f8",
};
export const MD5_700_NOVAS: Record<string, string> = {
  "public._explosao_baixa_foto(uuid)": "e923923954fef22f0c6b45939f3cdd9a",
  "public._explosao_baixa_conta(uuid[])": "4ec2357d2fca48ba7045ce2fd3317b30",
  "public._explosao_baixa_divergencia(uuid)": "be7d5ef97877bc79bff1a3b2e5ee2dbf",
  "public.explosao_baixa_divergencias()": "a944027e839848bb171daba24c07bfd4",
  "public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)": "4055b78466a9a9b1fa4b32bdb1c8e97a",
};
