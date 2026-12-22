// GERADO por .superpowers/sdd/2026-12-18-deploy-b/mig/650-gera.py - NAO edite a mao (regere). md5 do pg_get_functiondef DEPOIS da 20261231650000 (Task 4 do deploy da Auditoria global).
// MD5_650 = as funcoes NOVAS (ANTES ausente). MD5_650_ALTERADAS = as JA EXISTENTES que a 650000 redefine (a unica: historico_modelo, da 20261231120000), com o md5 de ANTES e de DEPOIS.
export const MD5_650: Record<string, string> = {
  "public._auditoria_area(text)": "e961103cf0f1f5c2ca0adcad6880dca4",
  "public._auditoria_campo_sensivel(text,text)": "c6d0f759294b4f8e1aed5e37c7250587",
  "public._auditoria_sem_valor(text)": "be87516a15b32f29fb8982f89462f8cb",
  "public._auditoria_numjson_ok(text,text)": "174c19ff1ae94ea7658a40e10e1eac09",
  "public._auditoria_dados_mascarados(text,jsonb,integer)": "178a44acc89ac8fa82e41a2b1d8ea017",
  "public._auditoria_rotulo_ef(text,text)": "1b7467e4f96ba1ab45b4db1f10dff00d",
  "public._auditoria_descricao_segura(text,text,text,text)": "200b6e979a9117e1a2d8d70d266eb9ac",
  "public._auditoria_origem_ef(text,uuid)": "82c514c73786cc117e91f0d64434e027",
  "public._auditoria_pessoa_nome(uuid,text,text,text,text)": "b17a9580cfcf02b8d059a731287f92bb",
  "public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)": "076e8caa0deb7ed4d527893ef811c0bf",
  "public._auditoria_verbo_ef(text,text,text,jsonb)": "8ad42d761e8daf02791b8a3bf6d21506",
  "public._auditoria_verbo_grupo(text[])": "dd93846507b7eb4bd4ae2020a1bbeb2e",
  "public._auditoria_busca_modelos(text,boolean,uuid,uuid)": "c0cdca5648f3657097f64422b1182c26",
  "public._auditoria_pode_loja()": "58cb0d3d4a38dc2cf3548a1d72d75811",
  "public._auditoria_where(jsonb,boolean,uuid,boolean)": "aa7c602e6cbacd6a8d5dee958c9cd471",
  "public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)": "dd18aed86c4ea3ef86645d3a19228e9a",
  "public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)": "328513ff0eb4b4afef848a2c4bf0e6a3",
  "public.auditoria_listar(jsonb,jsonb,integer)": "67306c6e65933479a6b64829f869e43f",
  "public.auditoria_pessoas(uuid)": "996d490cefbf8243ef0869a850033e70",
  "public.auditoria_falhas_listar(integer,uuid)": "ab5c2139c88b80e1aee8c7a599f2a03d",
  "public.auditoria_registrar_exportacao(jsonb,integer)": "41d3110ba2ad45a794c302d3778b8ad4",
};
export const MD5_650_ALTERADAS: Record<string, { antes: string; depois: string }> = {
  "public.historico_modelo(uuid)": { antes: "dc0828e89f5c166a0802b6d36ca60523", depois: "0068c1b72c42582d297ceed3b0791a5f" },
};
// ESCRITO A MAO (NAO vem do 650-gera.py: se o arquivo for regerado, reponha este bloco). SUCESSORES: funcoes que uma frente POSTERIOR a 650000 redefine, com o md5 do texto da 650000 (antes) e o do texto novo (depois).
// A `_auditoria_area` e redefinida pela 20261231950000_mural_adesivos_referencias (Mural: toda tabela `mural_*` cai na area Planejamento; o `_down` dela devolve o texto da 650000). MD5_650 continua o da 650000
// (o teste do arquivo dela o confere contra o texto do SQL); quem confere o banco usa `md5AudgSucessor` (audg-helpers), que aceita o DEPOIS daqui. LIFO: o `_down` da 950000 vem ANTES de reaplicar ou desfazer a 650000.
export const MD5_650_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_area(text)": { antes: MD5_650["public._auditoria_area(text)"], depois: "4d0254b7752424a01a8c9d5292fc5e11" },
};
