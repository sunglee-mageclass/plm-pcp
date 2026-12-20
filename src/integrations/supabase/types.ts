export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      anos: {
        Row: {
          ano: string
          created_at: string | null
          id: string
          tenant_id: string | null
        }
        Insert: {
          ano: string
          created_at?: string | null
          id?: string
          tenant_id?: string | null
        }
        Update: {
          ano?: string
          created_at?: string | null
          id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "anos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      artigo_categorias_tecido: {
        Row: {
          artigo_id: string
          categoria_tecido_id: string
          created_at: string
          id: string
          tenant_id: string | null
        }
        Insert: {
          artigo_id: string
          categoria_tecido_id: string
          created_at?: string
          id?: string
          tenant_id?: string | null
        }
        Update: {
          artigo_id?: string
          categoria_tecido_id?: string
          created_at?: string
          id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "artigo_categorias_tecido_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigo_categorias_tecido_categoria_tecido_id_fkey"
            columns: ["categoria_tecido_id"]
            isOneToOne: false
            referencedRelation: "categorias_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      artigos: {
        Row: {
          ano_id: string | null
          categoria_tecido_id: string | null
          composicao: string | null
          created_at: string | null
          empresa_id: string | null
          etiqueta_lavagem_urls: string[]
          historico_precos: Json | null
          id: string
          largura_estimada: number | null
          mes_id: string | null
          ncm: string | null
          nome: string
          preco: number | null
          preco_por_metro: number | null
          rendimento: number | null
          representante_id: string | null
          sem_etiqueta_lavagem: boolean
          tenant_id: string | null
          unidade_medida: string
        }
        Insert: {
          ano_id?: string | null
          categoria_tecido_id?: string | null
          composicao?: string | null
          created_at?: string | null
          empresa_id?: string | null
          etiqueta_lavagem_urls?: string[]
          historico_precos?: Json | null
          id?: string
          largura_estimada?: number | null
          mes_id?: string | null
          ncm?: string | null
          nome: string
          preco?: number | null
          preco_por_metro?: number | null
          rendimento?: number | null
          representante_id?: string | null
          sem_etiqueta_lavagem?: boolean
          tenant_id?: string | null
          unidade_medida?: string
        }
        Update: {
          ano_id?: string | null
          categoria_tecido_id?: string | null
          composicao?: string | null
          created_at?: string | null
          empresa_id?: string | null
          etiqueta_lavagem_urls?: string[]
          historico_precos?: Json | null
          id?: string
          largura_estimada?: number | null
          mes_id?: string | null
          ncm?: string | null
          nome?: string
          preco?: number | null
          preco_por_metro?: number | null
          rendimento?: number | null
          representante_id?: string | null
          sem_etiqueta_lavagem?: boolean
          tenant_id?: string | null
          unidade_medida?: string
        }
        Relationships: [
          {
            foreignKeyName: "artigos_ano_id_fkey"
            columns: ["ano_id"]
            isOneToOne: false
            referencedRelation: "anos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigos_categoria_tecido_id_fkey"
            columns: ["categoria_tecido_id"]
            isOneToOne: false
            referencedRelation: "categorias_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigos_mes_id_fkey"
            columns: ["mes_id"]
            isOneToOne: false
            referencedRelation: "meses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigos_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artigos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          acao: string
          created_at: string
          dados: Json | null
          descricao: string | null
          entidade: string
          id: string
          registro_id: string | null
          tabela: string
          tenant_id: string | null
          user_id: string | null
          user_nome: string | null
        }
        Insert: {
          acao: string
          created_at?: string
          dados?: Json | null
          descricao?: string | null
          entidade: string
          id?: string
          registro_id?: string | null
          tabela: string
          tenant_id?: string | null
          user_id?: string | null
          user_nome?: string | null
        }
        Update: {
          acao?: string
          created_at?: string
          dados?: Json | null
          descricao?: string | null
          entidade?: string
          id?: string
          registro_id?: string | null
          tabela?: string
          tenant_id?: string | null
          user_id?: string | null
          user_nome?: string | null
        }
        Relationships: []
      }
      aviamentos: {
        Row: {
          categoria_aviamento_id: string | null
          codigo: string | null
          codigo_nome: string
          composicao: string | null
          cor_apelido_id: string | null
          cor_id: string | null
          created_at: string | null
          empresa_id: string | null
          foto_url: string | null
          id: string
          intervalo_largura_id: string | null
          intervalo_vazado_id: string | null
          largura_exata: number | null
          largura_exata_vazado: number | null
          material_aviamento_id: string | null
          ncm: string | null
          observacoes: string | null
          preco: number | null
          representante_id: string | null
          subcategoria_aviamento_id: string | null
          tenant_id: string | null
        }
        Insert: {
          categoria_aviamento_id?: string | null
          codigo?: string | null
          codigo_nome: string
          composicao?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          empresa_id?: string | null
          foto_url?: string | null
          id?: string
          intervalo_largura_id?: string | null
          intervalo_vazado_id?: string | null
          largura_exata?: number | null
          largura_exata_vazado?: number | null
          material_aviamento_id?: string | null
          ncm?: string | null
          observacoes?: string | null
          preco?: number | null
          representante_id?: string | null
          subcategoria_aviamento_id?: string | null
          tenant_id?: string | null
        }
        Update: {
          categoria_aviamento_id?: string | null
          codigo?: string | null
          codigo_nome?: string
          composicao?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          empresa_id?: string | null
          foto_url?: string | null
          id?: string
          intervalo_largura_id?: string | null
          intervalo_vazado_id?: string | null
          largura_exata?: number | null
          largura_exata_vazado?: number | null
          material_aviamento_id?: string | null
          ncm?: string | null
          observacoes?: string | null
          preco?: number | null
          representante_id?: string | null
          subcategoria_aviamento_id?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "aviamentos_categoria_aviamento_id_fkey"
            columns: ["categoria_aviamento_id"]
            isOneToOne: false
            referencedRelation: "categorias_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_intervalo_largura_id_fkey"
            columns: ["intervalo_largura_id"]
            isOneToOne: false
            referencedRelation: "intervalos_largura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_intervalo_vazado_id_fkey"
            columns: ["intervalo_vazado_id"]
            isOneToOne: false
            referencedRelation: "intervalos_largura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_material_aviamento_id_fkey"
            columns: ["material_aviamento_id"]
            isOneToOne: false
            referencedRelation: "materiais_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_subcategoria_aviamento_id_fkey"
            columns: ["subcategoria_aviamento_id"]
            isOneToOne: false
            referencedRelation: "subcategorias_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aviamentos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cad: {
        Row: {
          created_at: string | null
          data_corte_pronto: string | null
          data_enviado_corte: string | null
          data_previsao_corte: string | null
          deficit_corte: Json | null
          direcionamento_confirmado_at: string | null
          direcionamento_status: string
          enviado_corte: boolean | null
          ficha_medida_url: string | null
          id: string
          modelo_id: string | null
          observacoes_molde: string | null
          observacoes_tecnicas: string | null
          proporcoes_replanejadas: Json | null
          sem_acabamento: boolean
          status_corte: string | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          data_corte_pronto?: string | null
          data_enviado_corte?: string | null
          data_previsao_corte?: string | null
          deficit_corte?: Json | null
          direcionamento_confirmado_at?: string | null
          direcionamento_status?: string
          enviado_corte?: boolean | null
          ficha_medida_url?: string | null
          id?: string
          modelo_id?: string | null
          observacoes_molde?: string | null
          observacoes_tecnicas?: string | null
          proporcoes_replanejadas?: Json | null
          sem_acabamento?: boolean
          status_corte?: string | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          data_corte_pronto?: string | null
          data_enviado_corte?: string | null
          data_previsao_corte?: string | null
          deficit_corte?: Json | null
          direcionamento_confirmado_at?: string | null
          direcionamento_status?: string
          enviado_corte?: boolean | null
          ficha_medida_url?: string | null
          id?: string
          modelo_id?: string | null
          observacoes_molde?: string | null
          observacoes_tecnicas?: string | null
          proporcoes_replanejadas?: Json | null
          sem_acabamento?: boolean
          status_corte?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cad_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cad_aviamentos: {
        Row: {
          aviamento_id: string | null
          cad_id: string | null
          consumo: number | null
          created_at: string | null
          id: string
          numero: number
          quantidade_enviar: number | null
          quantidade_separar: number | null
          variante_aviamento_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          cad_id?: string | null
          consumo?: number | null
          created_at?: string | null
          id?: string
          numero: number
          quantidade_enviar?: number | null
          quantidade_separar?: number | null
          variante_aviamento_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          cad_id?: string | null
          consumo?: number | null
          created_at?: string | null
          id?: string
          numero?: number
          quantidade_enviar?: number | null
          quantidade_separar?: number | null
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cad_aviamentos_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_aviamentos_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_aviamentos_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      cad_etiquetas: {
        Row: {
          cad_id: string | null
          consumo: number | null
          cor_id: string | null
          created_at: string | null
          enviar_por_tamanho: Json
          etiqueta_id: string | null
          id: string
          quantidade_enviar: number | null
          quantidade_planejada: number | null
        }
        Insert: {
          cad_id?: string | null
          consumo?: number | null
          cor_id?: string | null
          created_at?: string | null
          enviar_por_tamanho?: Json
          etiqueta_id?: string | null
          id?: string
          quantidade_enviar?: number | null
          quantidade_planejada?: number | null
        }
        Update: {
          cad_id?: string | null
          consumo?: number | null
          cor_id?: string | null
          created_at?: string | null
          enviar_por_tamanho?: Json
          etiqueta_id?: string | null
          id?: string
          quantidade_enviar?: number | null
          quantidade_planejada?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cad_etiquetas_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_etiquetas_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_etiquetas_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas"
            referencedColumns: ["id"]
          },
        ]
      }
      cad_grades: {
        Row: {
          cad_id: string | null
          created_at: string | null
          grade_total_planejada: number | null
          grade_total_real: number | null
          grades_planejadas: Json
          grades_reais: Json | null
          id: string
          variante_numero: number
        }
        Insert: {
          cad_id?: string | null
          created_at?: string | null
          grade_total_planejada?: number | null
          grade_total_real?: number | null
          grades_planejadas: Json
          grades_reais?: Json | null
          id?: string
          variante_numero: number
        }
        Update: {
          cad_id?: string | null
          created_at?: string | null
          grade_total_planejada?: number | null
          grade_total_real?: number | null
          grades_planejadas?: Json
          grades_reais?: Json | null
          id?: string
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "cad_grades_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
        ]
      }
      cad_tecido_variantes: {
        Row: {
          cad_tecido_id: string | null
          complementa_variante_ids: string[] | null
          created_at: string | null
          id: string
          metragem_enviada: number | null
          metragem_planejada: number | null
          multiplicador: number
          ordem: number
          quantidade_folhas: number | null
          variante_tecido_id: string | null
        }
        Insert: {
          cad_tecido_id?: string | null
          complementa_variante_ids?: string[] | null
          created_at?: string | null
          id?: string
          metragem_enviada?: number | null
          metragem_planejada?: number | null
          multiplicador?: number
          ordem: number
          quantidade_folhas?: number | null
          variante_tecido_id?: string | null
        }
        Update: {
          cad_tecido_id?: string | null
          complementa_variante_ids?: string[] | null
          created_at?: string | null
          id?: string
          metragem_enviada?: number | null
          metragem_planejada?: number | null
          multiplicador?: number
          ordem?: number
          quantidade_folhas?: number | null
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cad_tecido_variantes_cad_tecido_id_fkey"
            columns: ["cad_tecido_id"]
            isOneToOne: false
            referencedRelation: "cad_tecidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_tecido_variantes_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      cad_tecidos: {
        Row: {
          artigo_id: string | null
          cad_id: string | null
          consumo_cad: number | null
          created_at: string | null
          custo_cad: number | null
          id: string
          loss_percent_cad: number | null
          numero: number
          tamanho_folha: number | null
          tipo: string
        }
        Insert: {
          artigo_id?: string | null
          cad_id?: string | null
          consumo_cad?: number | null
          created_at?: string | null
          custo_cad?: number | null
          id?: string
          loss_percent_cad?: number | null
          numero: number
          tamanho_folha?: number | null
          tipo?: string
        }
        Update: {
          artigo_id?: string | null
          cad_id?: string | null
          consumo_cad?: number | null
          created_at?: string | null
          custo_cad?: number | null
          id?: string
          loss_percent_cad?: number | null
          numero?: number
          tamanho_folha?: number | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "cad_tecidos_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cad_tecidos_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_aviamento: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categorias_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_fornecedor: {
        Row: {
          ativo: boolean
          created_at: string | null
          fixa: boolean
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          ativo?: boolean
          created_at?: string | null
          fixa?: boolean
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          ativo?: boolean
          created_at?: string | null
          fixa?: boolean
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categorias_fornecedor_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_produto: {
        Row: {
          created_at: string | null
          grupo_id: string | null
          id: string
          nome: string
          sla_oficina: number | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          grupo_id?: string | null
          id?: string
          nome: string
          sla_oficina?: number | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          grupo_id?: string | null
          id?: string
          nome?: string
          sla_oficina?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categorias_produto_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categorias_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_tecido: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categorias_tecido_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_terceirizado: {
        Row: {
          ativo: boolean
          created_at: string | null
          etapa: string
          exige_peca_teste: boolean
          id: string
          nome: string
          ordem: number
          tenant_id: string | null
          valor_padrao: number | null
        }
        Insert: {
          ativo?: boolean
          created_at?: string | null
          etapa?: string
          exige_peca_teste?: boolean
          id?: string
          nome: string
          ordem?: number
          tenant_id?: string | null
          valor_padrao?: number | null
        }
        Update: {
          ativo?: boolean
          created_at?: string | null
          etapa?: string
          exige_peca_teste?: boolean
          id?: string
          nome?: string
          ordem?: number
          tenant_id?: string | null
          valor_padrao?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "categorias_terceirizado_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      colaboradores: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
          tipo: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
          tipo: string
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "colaboradores_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao_mixes: {
        Row: {
          colecao_id: string | null
          created_at: string
          id: string
          nome: string
          ordem: number
          subcolecao: string | null
          tenant_id: string | null
        }
        Insert: {
          colecao_id?: string | null
          created_at?: string
          id?: string
          nome: string
          ordem?: number
          subcolecao?: string | null
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string | null
          created_at?: string
          id?: string
          nome?: string
          ordem?: number
          subcolecao?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "colecao_mixes_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao_pv_itens: {
        Row: {
          a_parte: boolean
          colecao_id: string
          cores: number
          id: string
          linha_id: string | null
          ordem: number
          preco_max: number
          preco_min: number
          prof_cor: number
          qtd_semanas: Json
          subcolecao_id: string
          tenant_id: string | null
        }
        Insert: {
          a_parte?: boolean
          colecao_id: string
          cores?: number
          id?: string
          linha_id?: string | null
          ordem?: number
          preco_max?: number
          preco_min?: number
          prof_cor?: number
          qtd_semanas?: Json
          subcolecao_id: string
          tenant_id?: string | null
        }
        Update: {
          a_parte?: boolean
          colecao_id?: string
          cores?: number
          id?: string
          linha_id?: string | null
          ordem?: number
          preco_max?: number
          preco_min?: number
          prof_cor?: number
          qtd_semanas?: Json
          subcolecao_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "colecao_pv_itens_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecao_pv_itens_linha_id_fkey"
            columns: ["linha_id"]
            isOneToOne: false
            referencedRelation: "linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecao_pv_itens_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "colecao_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao_semana_categorias: {
        Row: {
          categoria_id: string
          colecao_id: string
          created_at: string
          id: string
          qtd: number
          semana: string
          subcolecao_id: string | null
          tenant_id: string | null
        }
        Insert: {
          categoria_id: string
          colecao_id: string
          created_at?: string
          id?: string
          qtd?: number
          semana: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string
          colecao_id?: string
          created_at?: string
          id?: string
          qtd?: number
          semana?: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "colecao_semana_categorias_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecao_semana_categorias_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecao_semana_categorias_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "colecao_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao_semanas: {
        Row: {
          colecao_id: string
          data: string | null
          id: string
          qtd_planejada: number
          semana: string
          subcolecao_id: string | null
          tenant_id: string | null
          texto: string | null
        }
        Insert: {
          colecao_id: string
          data?: string | null
          id?: string
          qtd_planejada?: number
          semana: string
          subcolecao_id?: string | null
          tenant_id?: string | null
          texto?: string | null
        }
        Update: {
          colecao_id?: string
          data?: string | null
          id?: string
          qtd_planejada?: number
          semana?: string
          subcolecao_id?: string | null
          tenant_id?: string | null
          texto?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "colecao_semanas_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecao_semanas_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "colecao_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao_subcolecoes: {
        Row: {
          colecao_id: string
          created_at: string
          data_lancamento: string | null
          datas_semanas: Json
          id: string
          nome: string
          ordem: number
          semanas: number[]
          tenant_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          data_lancamento?: string | null
          datas_semanas?: Json
          id?: string
          nome: string
          ordem?: number
          semanas?: number[]
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          data_lancamento?: string | null
          datas_semanas?: Json
          id?: string
          nome?: string
          ordem?: number
          semanas?: number[]
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "colecao_subcolecoes_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      colecoes: {
        Row: {
          ano_id: string | null
          created_at: string
          id: string
          mes_id: string | null
          mix_padrao_id: string | null
          nome: string
          orcamento: number | null
          perda_markup: number
          plan_rev: number
          poder_venda_meta: number | null
          status: string
          tenant_id: string | null
          tipo: string
        }
        Insert: {
          ano_id?: string | null
          created_at?: string
          id?: string
          mes_id?: string | null
          mix_padrao_id?: string | null
          nome: string
          orcamento?: number | null
          perda_markup?: number
          plan_rev?: number
          poder_venda_meta?: number | null
          status?: string
          tenant_id?: string | null
          tipo?: string
        }
        Update: {
          ano_id?: string | null
          created_at?: string
          id?: string
          mes_id?: string | null
          mix_padrao_id?: string | null
          nome?: string
          orcamento?: number | null
          perda_markup?: number
          plan_rev?: number
          poder_venda_meta?: number | null
          status?: string
          tenant_id?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "colecoes_ano_id_fkey"
            columns: ["ano_id"]
            isOneToOne: false
            referencedRelation: "anos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecoes_mes_id_fkey"
            columns: ["mes_id"]
            isOneToOne: false
            referencedRelation: "meses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "colecoes_mix_padrao_id_fkey"
            columns: ["mix_padrao_id"]
            isOneToOne: false
            referencedRelation: "mix_padroes"
            referencedColumns: ["id"]
          },
        ]
      }
      controle_qualidade: {
        Row: {
          cad_id: string | null
          confirmado_at: string | null
          confirmado_pos_at: string | null
          created_at: string | null
          data_conserto_entregue: string | null
          data_conserto_enviado: string | null
          data_conserto_prevista: string | null
          data_lavagem_entregue: string | null
          data_lavagem_enviado: string | null
          data_recebimento_entregue: string | null
          data_recebimento_enviado_oficina: string | null
          data_recebimento_prevista: string | null
          datas_conserto_pos: Json
          fotografado_variantes: Json
          fotografado_variantes_pos: Json
          id: string
          observacoes_cq: string | null
          observacoes_cq_pos: string | null
          pecas_faltantes: number | null
          pecas_incompletas: number | null
          pecas_sem_etiqueta: number | null
          rev: number
          status: string
          status_pos: string
          tenant_id: string | null
        }
        Insert: {
          cad_id?: string | null
          confirmado_at?: string | null
          confirmado_pos_at?: string | null
          created_at?: string | null
          data_conserto_entregue?: string | null
          data_conserto_enviado?: string | null
          data_conserto_prevista?: string | null
          data_lavagem_entregue?: string | null
          data_lavagem_enviado?: string | null
          data_recebimento_entregue?: string | null
          data_recebimento_enviado_oficina?: string | null
          data_recebimento_prevista?: string | null
          datas_conserto_pos?: Json
          fotografado_variantes?: Json
          fotografado_variantes_pos?: Json
          id?: string
          observacoes_cq?: string | null
          observacoes_cq_pos?: string | null
          pecas_faltantes?: number | null
          pecas_incompletas?: number | null
          pecas_sem_etiqueta?: number | null
          rev?: number
          status?: string
          status_pos?: string
          tenant_id?: string | null
        }
        Update: {
          cad_id?: string | null
          confirmado_at?: string | null
          confirmado_pos_at?: string | null
          created_at?: string | null
          data_conserto_entregue?: string | null
          data_conserto_enviado?: string | null
          data_conserto_prevista?: string | null
          data_lavagem_entregue?: string | null
          data_lavagem_enviado?: string | null
          data_recebimento_entregue?: string | null
          data_recebimento_enviado_oficina?: string | null
          data_recebimento_prevista?: string | null
          datas_conserto_pos?: Json
          fotografado_variantes?: Json
          fotografado_variantes_pos?: Json
          id?: string
          observacoes_cq?: string | null
          observacoes_cq_pos?: string | null
          pecas_faltantes?: number | null
          pecas_incompletas?: number | null
          pecas_sem_etiqueta?: number | null
          rev?: number
          status?: string
          status_pos?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "controle_qualidade_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "controle_qualidade_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cores: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cores_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cores_apelido: {
        Row: {
          cor_base_id: string
          created_at: string
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          cor_base_id: string
          created_at?: string
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          cor_base_id?: string
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cores_apelido_cor_base_id_fkey"
            columns: ["cor_base_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
        ]
      }
      cq_pos_variantes: {
        Row: {
          controle_qualidade_id: string
          created_at: string
          destino_defeito: string | null
          etapa: string
          grade_total: number
          grades: Json
          id: string
          producao_terceirizado_id: string
          variante_numero: number
        }
        Insert: {
          controle_qualidade_id: string
          created_at?: string
          destino_defeito?: string | null
          etapa: string
          grade_total?: number
          grades?: Json
          id?: string
          producao_terceirizado_id: string
          variante_numero: number
        }
        Update: {
          controle_qualidade_id?: string
          created_at?: string
          destino_defeito?: string | null
          etapa?: string
          grade_total?: number
          grades?: Json
          id?: string
          producao_terceirizado_id?: string
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "cq_pos_variantes_controle_qualidade_id_fkey"
            columns: ["controle_qualidade_id"]
            isOneToOne: false
            referencedRelation: "controle_qualidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cq_pos_variantes_producao_terceirizado_id_fkey"
            columns: ["producao_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "producao_terceirizados"
            referencedColumns: ["id"]
          },
        ]
      }
      cq_variantes: {
        Row: {
          controle_qualidade_id: string | null
          created_at: string | null
          destino_defeito: string | null
          etapa: string
          grade_total: number | null
          grades: Json
          id: string
          variante_numero: number
        }
        Insert: {
          controle_qualidade_id?: string | null
          created_at?: string | null
          destino_defeito?: string | null
          etapa: string
          grade_total?: number | null
          grades: Json
          id?: string
          variante_numero: number
        }
        Update: {
          controle_qualidade_id?: string | null
          created_at?: string | null
          destino_defeito?: string | null
          etapa?: string
          grade_total?: number | null
          grades?: Json
          id?: string
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "cq_variantes_controle_qualidade_id_fkey"
            columns: ["controle_qualidade_id"]
            isOneToOne: false
            referencedRelation: "controle_qualidade"
            referencedColumns: ["id"]
          },
        ]
      }
      destinos_saida: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "destinos_saida_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      direcionamento: {
        Row: {
          cad_id: string | null
          created_at: string | null
          ecommerce: Json | null
          ecommerce_total: number | null
          grade_real_total: number | null
          id: string
          loja_fisica: Json | null
          loja_fisica_total: number | null
          real: Json | null
          tenant_id: string | null
          variante_numero: number
        }
        Insert: {
          cad_id?: string | null
          created_at?: string | null
          ecommerce?: Json | null
          ecommerce_total?: number | null
          grade_real_total?: number | null
          id?: string
          loja_fisica?: Json | null
          loja_fisica_total?: number | null
          real?: Json | null
          tenant_id?: string | null
          variante_numero: number
        }
        Update: {
          cad_id?: string | null
          created_at?: string | null
          ecommerce?: Json | null
          ecommerce_total?: number | null
          grade_real_total?: number | null
          id?: string
          loja_fisica?: Json | null
          loja_fisica_total?: number | null
          real?: Json | null
          tenant_id?: string | null
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "direcionamento_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direcionamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      direcionamento_lojas: {
        Row: {
          cad_id: string
          created_at: string
          grades: Json
          id: string
          loja_id: string
          tenant_id: string
          updated_at: string
          variante_numero: number
        }
        Insert: {
          cad_id: string
          created_at?: string
          grades?: Json
          id?: string
          loja_id: string
          tenant_id: string
          updated_at?: string
          variante_numero: number
        }
        Update: {
          cad_id?: string
          created_at?: string
          grades?: Json
          id?: string
          loja_id?: string
          tenant_id?: string
          updated_at?: string
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "direcionamento_lojas_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direcionamento_lojas_loja_id_fkey"
            columns: ["loja_id"]
            isOneToOne: false
            referencedRelation: "lojas_direcionamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direcionamento_lojas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa_categorias_fornecedor: {
        Row: {
          categoria_fornecedor_id: string
          created_at: string
          empresa_id: string
          tenant_id: string | null
        }
        Insert: {
          categoria_fornecedor_id: string
          created_at?: string
          empresa_id: string
          tenant_id?: string | null
        }
        Update: {
          categoria_fornecedor_id?: string
          created_at?: string
          empresa_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresa_categorias_fornecedor_categoria_fornecedor_id_fkey"
            columns: ["categoria_fornecedor_id"]
            isOneToOne: false
            referencedRelation: "categorias_fornecedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "empresa_categorias_fornecedor_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa_categorias_servico: {
        Row: {
          categoria_terceirizado_id: string
          created_at: string | null
          empresa_id: string
          tenant_id: string | null
        }
        Insert: {
          categoria_terceirizado_id: string
          created_at?: string | null
          empresa_id: string
          tenant_id?: string | null
        }
        Update: {
          categoria_terceirizado_id?: string
          created_at?: string | null
          empresa_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresa_categorias_servico_categoria_terceirizado_id_fkey"
            columns: ["categoria_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "categorias_terceirizado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "empresa_categorias_servico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      empresas: {
        Row: {
          categoria_fornecedor_id: string | null
          cep: string | null
          cnpj: string | null
          contato: string | null
          created_at: string | null
          email: string | null
          id: string
          logradouro: string | null
          municipio: string | null
          nome_fantasia: string
          observacoes: string | null
          prazo_pagamento: string | null
          razao_social: string | null
          situacao_cadastral: string | null
          telefone: string | null
          tenant_id: string | null
          tipo: string
          uf: string | null
        }
        Insert: {
          categoria_fornecedor_id?: string | null
          cep?: string | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          municipio?: string | null
          nome_fantasia: string
          observacoes?: string | null
          prazo_pagamento?: string | null
          razao_social?: string | null
          situacao_cadastral?: string | null
          telefone?: string | null
          tenant_id?: string | null
          tipo?: string
          uf?: string | null
        }
        Update: {
          categoria_fornecedor_id?: string | null
          cep?: string | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          municipio?: string | null
          nome_fantasia?: string
          observacoes?: string | null
          prazo_pagamento?: string | null
          razao_social?: string | null
          situacao_cadastral?: string | null
          telefone?: string | null
          tenant_id?: string | null
          tipo?: string
          uf?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresas_categoria_fornecedor_id_fkey"
            columns: ["categoria_fornecedor_id"]
            isOneToOne: false
            referencedRelation: "categorias_fornecedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "empresas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      enderecamento_tecido: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          oc_tecido_item_id: string | null
          prateleira: string | null
          quantidade: number | null
          rolo_id: string | null
          rua: string | null
          tenant_id: string
          variante_tecido_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          oc_tecido_item_id?: string | null
          prateleira?: string | null
          quantidade?: number | null
          rolo_id?: string | null
          rua?: string | null
          tenant_id: string
          variante_tecido_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          oc_tecido_item_id?: string | null
          prateleira?: string | null
          quantidade?: number | null
          rolo_id?: string | null
          rua?: string | null
          tenant_id?: string
          variante_tecido_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enderecamento_tecido_oc_tecido_item_id_fkey"
            columns: ["oc_tecido_item_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enderecamento_tecido_rolo_id_fkey"
            columns: ["rolo_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enderecamento_tecido_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_peca_teste_baixas: {
        Row: {
          aviamento_id: string | null
          cor_id: string | null
          created_at: string
          created_by: string | null
          etiqueta_id: string | null
          familia: string
          id: string
          modelo_id: string | null
          origem: string
          quantidade: number
          rotulo: string
          tamanho: string | null
          tenant_id: string
          tentativa_id: string | null
          variante_aviamento_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          cor_id?: string | null
          created_at?: string
          created_by?: string | null
          etiqueta_id?: string | null
          familia: string
          id?: string
          modelo_id?: string | null
          origem: string
          quantidade: number
          rotulo: string
          tamanho?: string | null
          tenant_id: string
          tentativa_id?: string | null
          variante_aviamento_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          cor_id?: string | null
          created_at?: string
          created_by?: string | null
          etiqueta_id?: string | null
          familia?: string
          id?: string
          modelo_id?: string | null
          origem?: string
          quantidade?: number
          rotulo?: string
          tamanho?: string | null
          tenant_id?: string
          tentativa_id?: string | null
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estoque_peca_teste_baixas_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_peca_teste_baixas_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_peca_teste_baixas_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_peca_teste_baixas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_peca_teste_baixas_tentativa_id_fkey"
            columns: ["tentativa_id"]
            isOneToOne: false
            referencedRelation: "modelo_peca_teste_tentativas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_peca_teste_baixas_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_tecido_baixas: {
        Row: {
          cad_id: string | null
          created_at: string
          created_by: string | null
          id: string
          motivo: string | null
          oc_tecido_item_id: string
          origem: string
          peca_teste_tentativa_id: string | null
          quantidade: number
          rolo_id: string | null
          tenant_id: string
          variante_tecido_id: string
        }
        Insert: {
          cad_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          motivo?: string | null
          oc_tecido_item_id: string
          origem: string
          peca_teste_tentativa_id?: string | null
          quantidade: number
          rolo_id?: string | null
          tenant_id: string
          variante_tecido_id: string
        }
        Update: {
          cad_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          motivo?: string | null
          oc_tecido_item_id?: string
          origem?: string
          peca_teste_tentativa_id?: string | null
          quantidade?: number
          rolo_id?: string | null
          tenant_id?: string
          variante_tecido_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "estoque_tecido_baixas_peca_teste_tentativa_id_fkey"
            columns: ["peca_teste_tentativa_id"]
            isOneToOne: false
            referencedRelation: "modelo_peca_teste_tentativas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_tecido_baixas_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_tecido_baixas_oc_tecido_item_id_fkey"
            columns: ["oc_tecido_item_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_tecido_baixas_rolo_id_fkey"
            columns: ["rolo_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_tecido_baixas_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      etiquetas: {
        Row: {
          created_at: string | null
          empresa_id: string | null
          formato_tamanho: string
          foto_url: string | null
          id: string
          nome: string
          observacoes: string | null
          preco: number | null
          representante_id: string | null
          tamanho: string | null
          tenant_id: string | null
          tipo_insumo_id: string | null
          unidade: string
        }
        Insert: {
          created_at?: string | null
          empresa_id?: string | null
          formato_tamanho?: string
          foto_url?: string | null
          id?: string
          nome: string
          observacoes?: string | null
          preco?: number | null
          representante_id?: string | null
          tamanho?: string | null
          tenant_id?: string | null
          tipo_insumo_id?: string | null
          unidade?: string
        }
        Update: {
          created_at?: string | null
          empresa_id?: string | null
          formato_tamanho?: string
          foto_url?: string | null
          id?: string
          nome?: string
          observacoes?: string | null
          preco?: number | null
          representante_id?: string | null
          tamanho?: string | null
          tenant_id?: string | null
          tipo_insumo_id?: string | null
          unidade?: string
        }
        Relationships: [
          {
            foreignKeyName: "etiquetas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiquetas_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiquetas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiquetas_tipo_insumo_id_fkey"
            columns: ["tipo_insumo_id"]
            isOneToOne: false
            referencedRelation: "tipos_insumo"
            referencedColumns: ["id"]
          },
        ]
      }
      grupos_produto: {
        Row: {
          created_at: string
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: []
      }
      intervalos_largura: {
        Row: {
          created_at: string | null
          id: string
          intervalo: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          intervalo: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          intervalo?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "intervalos_largura_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lancamentos: {
        Row: {
          ano_lancamento: string | null
          cad_id: string | null
          created_at: string | null
          data_lancamento: string | null
          foto_peca_amostra: string | null
          id: string
          mes_lancamento: string | null
          modelo_id: string | null
          semana_lancamento: string | null
          tenant_id: string | null
          verificado: boolean | null
        }
        Insert: {
          ano_lancamento?: string | null
          cad_id?: string | null
          created_at?: string | null
          data_lancamento?: string | null
          foto_peca_amostra?: string | null
          id?: string
          mes_lancamento?: string | null
          modelo_id?: string | null
          semana_lancamento?: string | null
          tenant_id?: string | null
          verificado?: boolean | null
        }
        Update: {
          ano_lancamento?: string | null
          cad_id?: string | null
          created_at?: string | null
          data_lancamento?: string | null
          foto_peca_amostra?: string | null
          id?: string
          mes_lancamento?: string | null
          modelo_id?: string | null
          semana_lancamento?: string | null
          tenant_id?: string | null
          verificado?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "lancamentos_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamentos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      linhas: {
        Row: {
          created_at: string | null
          custo_ideal: number | null
          custo_max: number | null
          custo_min: number | null
          id: string
          markup: number | null
          markup_max: number | null
          markup_min: number | null
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          custo_ideal?: number | null
          custo_max?: number | null
          custo_min?: number | null
          id?: string
          markup?: number | null
          markup_max?: number | null
          markup_min?: number | null
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          custo_ideal?: number | null
          custo_max?: number | null
          custo_min?: number | null
          id?: string
          markup?: number | null
          markup_max?: number | null
          markup_min?: number | null
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "linhas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lojas_direcionamento: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          is_default: boolean
          nome: string
          ordem: number | null
          tenant_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          nome: string
          ordem?: number | null
          tenant_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          nome?: string
          ordem?: number | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lojas_direcionamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      materiais_aviamento: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "materiais_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      meses: {
        Row: {
          created_at: string | null
          id: string
          mes: string
          ordem: number
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          mes: string
          ordem: number
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          mes?: string
          ordem?: number
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      mix_padrao_linhas: {
        Row: {
          a_parte: boolean
          cores: number
          id: string
          linha_id: string | null
          num_modelos: number
          ordem: number
          padrao_id: string
          preco_max: number
          preco_min: number
          prof_cor: number
          tenant_id: string | null
        }
        Insert: {
          a_parte?: boolean
          cores?: number
          id?: string
          linha_id?: string | null
          num_modelos?: number
          ordem?: number
          padrao_id: string
          preco_max?: number
          preco_min?: number
          prof_cor?: number
          tenant_id?: string | null
        }
        Update: {
          a_parte?: boolean
          cores?: number
          id?: string
          linha_id?: string | null
          num_modelos?: number
          ordem?: number
          padrao_id?: string
          preco_max?: number
          preco_min?: number
          prof_cor?: number
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mix_padrao_linhas_linha_id_fkey"
            columns: ["linha_id"]
            isOneToOne: false
            referencedRelation: "linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mix_padrao_linhas_padrao_id_fkey"
            columns: ["padrao_id"]
            isOneToOne: false
            referencedRelation: "mix_padroes"
            referencedColumns: ["id"]
          },
        ]
      }
      mix_padroes: {
        Row: {
          created_at: string
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: []
      }
      modelo_aviamentos: {
        Row: {
          aviamento_id: string | null
          consumo: number | null
          created_at: string | null
          custo_previsto: number | null
          id: string
          loss_percent: number | null
          modelo_id: string | null
          numero: number
          variante_aviamento_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          consumo?: number | null
          created_at?: string | null
          custo_previsto?: number | null
          id?: string
          loss_percent?: number | null
          modelo_id?: string | null
          numero: number
          variante_aviamento_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          consumo?: number | null
          created_at?: string | null
          custo_previsto?: number | null
          id?: string
          loss_percent?: number | null
          modelo_id?: string | null
          numero?: number
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_aviamentos_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_aviamentos_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_aviamentos_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_bom_snapshots: {
        Row: {
          created_at: string
          id: string
          modelo_id: string
          origem: string | null
          payload: Json
          tenant_id: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          modelo_id: string
          origem?: string | null
          payload: Json
          tenant_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          modelo_id?: string
          origem?: string | null
          payload?: Json
          tenant_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      modelo_etiquetas: {
        Row: {
          consumo: number | null
          cor_id: string | null
          created_at: string
          custo_previsto: number | null
          etiqueta_id: string | null
          id: string
          loss_percent: number | null
          modelo_id: string
          numero: number | null
          tenant_id: string | null
        }
        Insert: {
          consumo?: number | null
          cor_id?: string | null
          created_at?: string
          custo_previsto?: number | null
          etiqueta_id?: string | null
          id?: string
          loss_percent?: number | null
          modelo_id: string
          numero?: number | null
          tenant_id?: string | null
        }
        Update: {
          consumo?: number | null
          cor_id?: string | null
          created_at?: string
          custo_previsto?: number | null
          etiqueta_id?: string | null
          id?: string
          loss_percent?: number | null
          modelo_id?: string
          numero?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_etiquetas_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_etiquetas_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_etiquetas_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_etiquetas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_grades: {
        Row: {
          created_at: string | null
          grade_total: number | null
          grades: Json
          id: string
          modelo_id: string | null
          variante_numero: number
        }
        Insert: {
          created_at?: string | null
          grade_total?: number | null
          grades: Json
          id?: string
          modelo_id?: string | null
          variante_numero: number
        }
        Update: {
          created_at?: string | null
          grade_total?: number | null
          grades?: Json
          id?: string
          modelo_id?: string | null
          variante_numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "modelo_grades_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_kanban_historico: {
        Row: {
          created_at: string
          entrou_at: string
          id: string
          modelo_id: string
          status: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          entrou_at?: string
          id?: string
          modelo_id: string
          status: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          entrou_at?: string
          id?: string
          modelo_id?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "modelo_kanban_historico_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_observacoes: {
        Row: {
          created_at: string | null
          descricao: string | null
          id: string
          modelo_id: string
          observacao: string | null
          ordem: number | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          descricao?: string | null
          id?: string
          modelo_id: string
          observacao?: string | null
          ordem?: number | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          descricao?: string | null
          id?: string
          modelo_id?: string
          observacao?: string | null
          ordem?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_observacoes_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_observacoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_peca_teste_mini: {
        Row: {
          baixa_em: string | null
          baixa_por: string | null
          created_at: string
          mesma_oc: boolean
          modelo_id: string
          tamanho: string | null
          tenant_id: string
          tentativa_id: string
          updated_at: string
          variante_tecido_id: string | null
        }
        Insert: {
          baixa_em?: string | null
          baixa_por?: string | null
          created_at?: string
          mesma_oc?: boolean
          modelo_id: string
          tamanho?: string | null
          tenant_id: string
          tentativa_id: string
          updated_at?: string
          variante_tecido_id?: string | null
        }
        Update: {
          baixa_em?: string | null
          baixa_por?: string | null
          created_at?: string
          mesma_oc?: boolean
          modelo_id?: string
          tamanho?: string | null
          tenant_id?: string
          tentativa_id?: string
          updated_at?: string
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_peca_teste_mini_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_tentativa_id_fkey"
            columns: ["tentativa_id"]
            isOneToOne: true
            referencedRelation: "modelo_peca_teste_tentativas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_peca_teste_mini_linhas: {
        Row: {
          a_enviar: number | null
          b_a_enviar: number | null
          b_baixado: number | null
          b_consumo: number | null
          b_faltou: number | null
          b_fontes: Json | null
          b_loss_percent: number | null
          b_necessaria: number | null
          b_rotulo: string | null
          b_unidade: string | null
          b_variante: string | null
          chave: string
          consumo: number | null
          familia: string
          id: string
          loss_percent: number | null
          oc_tecido_item_id: string | null
          tenant_id: string
          tentativa_id: string
          variante_aviamento_id: string | null
        }
        Insert: {
          a_enviar?: number | null
          b_a_enviar?: number | null
          b_baixado?: number | null
          b_consumo?: number | null
          b_faltou?: number | null
          b_fontes?: Json | null
          b_loss_percent?: number | null
          b_necessaria?: number | null
          b_rotulo?: string | null
          b_unidade?: string | null
          b_variante?: string | null
          chave: string
          consumo?: number | null
          familia: string
          id?: string
          loss_percent?: number | null
          oc_tecido_item_id?: string | null
          tenant_id: string
          tentativa_id: string
          variante_aviamento_id?: string | null
        }
        Update: {
          a_enviar?: number | null
          b_a_enviar?: number | null
          b_baixado?: number | null
          b_consumo?: number | null
          b_faltou?: number | null
          b_fontes?: Json | null
          b_loss_percent?: number | null
          b_necessaria?: number | null
          b_rotulo?: string | null
          b_unidade?: string | null
          b_variante?: string | null
          chave?: string
          consumo?: number | null
          familia?: string
          id?: string
          loss_percent?: number | null
          oc_tecido_item_id?: string | null
          tenant_id?: string
          tentativa_id?: string
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_peca_teste_mini_linhas_oc_tecido_item_id_fkey"
            columns: ["oc_tecido_item_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_linhas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_linhas_tentativa_id_fkey"
            columns: ["tentativa_id"]
            isOneToOne: false
            referencedRelation: "modelo_peca_teste_mini"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_mini_linhas_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_peca_teste_tentativas: {
        Row: {
          aprovacao: string | null
          categoria_terceirizado_id: string
          created_at: string
          created_by: string | null
          data_entrada: string | null
          data_saida: string | null
          decidido_em: string | null
          decidido_por: string | null
          empresa_id: string | null
          id: string
          legado_bloco_id: string | null
          mo_linha_id: string | null
          modelo_id: string
          numero: number
          origem: string
          rev: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          aprovacao?: string | null
          categoria_terceirizado_id: string
          created_at?: string
          created_by?: string | null
          data_entrada?: string | null
          data_saida?: string | null
          decidido_em?: string | null
          decidido_por?: string | null
          empresa_id?: string | null
          id?: string
          legado_bloco_id?: string | null
          mo_linha_id?: string | null
          modelo_id: string
          numero: number
          origem?: string
          rev?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          aprovacao?: string | null
          categoria_terceirizado_id?: string
          created_at?: string
          created_by?: string | null
          data_entrada?: string | null
          data_saida?: string | null
          decidido_em?: string | null
          decidido_por?: string | null
          empresa_id?: string | null
          id?: string
          legado_bloco_id?: string | null
          mo_linha_id?: string | null
          modelo_id?: string
          numero?: number
          origem?: string
          rev?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "modelo_peca_teste_tentativas_categoria_terceirizado_id_fkey"
            columns: ["categoria_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "categorias_terceirizado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_tentativas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_tentativas_mo_linha_id_fkey"
            columns: ["mo_linha_id"]
            isOneToOne: false
            referencedRelation: "modelo_servico_mo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_tentativas_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_peca_teste_tentativas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_prova_comentarios: {
        Row: {
          created_at: string
          id: string
          modelo_id: string
          parent_id: string | null
          resolvido: boolean
          resolvido_at: string | null
          resolvido_por: string | null
          tenant_id: string
          texto: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          modelo_id: string
          parent_id?: string | null
          resolvido?: boolean
          resolvido_at?: string | null
          resolvido_por?: string | null
          tenant_id: string
          texto: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          modelo_id?: string
          parent_id?: string | null
          resolvido?: boolean
          resolvido_at?: string | null
          resolvido_por?: string | null
          tenant_id?: string
          texto?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_prova_comentarios_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_prova_comentarios_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "modelo_prova_comentarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_prova_comentarios_resolvido_por_fkey"
            columns: ["resolvido_por"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_prova_comentarios_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_servico_mo: {
        Row: {
          aprovado: boolean | null
          categoria_terceirizado_id: string | null
          created_at: string
          empresa_id: string | null
          id: string
          modelo_id: string
          motivo_reprovacao: string | null
          observacoes: string | null
          tenant_id: string | null
          updated_at: string
          valor: number
        }
        Insert: {
          aprovado?: boolean | null
          categoria_terceirizado_id?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          modelo_id: string
          motivo_reprovacao?: string | null
          observacoes?: string | null
          tenant_id?: string | null
          updated_at?: string
          valor?: number
        }
        Update: {
          aprovado?: boolean | null
          categoria_terceirizado_id?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          modelo_id?: string
          motivo_reprovacao?: string | null
          observacoes?: string | null
          tenant_id?: string | null
          updated_at?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "modelo_servico_mo_categoria_terceirizado_id_fkey"
            columns: ["categoria_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "categorias_terceirizado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_servico_mo_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_servico_mo_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_servico_mo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_tecido_oc_links: {
        Row: {
          created_at: string
          id: string
          modelo_id: string
          numero: number
          oc_tecido_item_id: string
          ordem: number
          prioridade: number
          quantidade_m: number
          tenant_id: string
          tipo: string
          updated_at: string
          variante_tecido_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          modelo_id: string
          numero: number
          oc_tecido_item_id: string
          ordem: number
          prioridade?: number
          quantidade_m?: number
          tenant_id: string
          tipo: string
          updated_at?: string
          variante_tecido_id: string
        }
        Update: {
          created_at?: string
          id?: string
          modelo_id?: string
          numero?: number
          oc_tecido_item_id?: string
          ordem?: number
          prioridade?: number
          quantidade_m?: number
          tenant_id?: string
          tipo?: string
          updated_at?: string
          variante_tecido_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "modelo_tecido_oc_links_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_tecido_oc_links_oc_tecido_item_id_fkey"
            columns: ["oc_tecido_item_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_tecido_oc_links_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_tecido_variantes: {
        Row: {
          complementa_variante_ids: string[] | null
          created_at: string | null
          id: string
          modelo_tecido_id: string | null
          multiplicador: number
          ordem: number
          variante_tecido_id: string | null
        }
        Insert: {
          complementa_variante_ids?: string[] | null
          created_at?: string | null
          id?: string
          modelo_tecido_id?: string | null
          multiplicador?: number
          ordem: number
          variante_tecido_id?: string | null
        }
        Update: {
          complementa_variante_ids?: string[] | null
          created_at?: string | null
          id?: string
          modelo_tecido_id?: string | null
          multiplicador?: number
          ordem?: number
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelo_tecido_variantes_modelo_tecido_id_fkey"
            columns: ["modelo_tecido_id"]
            isOneToOne: false
            referencedRelation: "modelo_tecidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_tecido_variantes_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      modelo_tecidos: {
        Row: {
          artigo_id: string | null
          consumo: number | null
          created_at: string | null
          custo_previsto: number | null
          id: string
          loss_percent: number | null
          modelo_id: string | null
          numero: number
          tipo: string
        }
        Insert: {
          artigo_id?: string | null
          consumo?: number | null
          created_at?: string | null
          custo_previsto?: number | null
          id?: string
          loss_percent?: number | null
          modelo_id?: string | null
          numero: number
          tipo?: string
        }
        Update: {
          artigo_id?: string | null
          consumo?: number | null
          created_at?: string | null
          custo_previsto?: number | null
          id?: string
          loss_percent?: number | null
          modelo_id?: string | null
          numero?: number
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "modelo_tecidos_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelo_tecidos_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
        ]
      }
      modelos: {
        Row: {
          ajustes_prova: string | null
          ano_id: string | null
          categoria_principal_id: string | null
          categoria_secundaria_id: string | null
          colecao: string | null
          colecao_id: string | null
          conjunto_id: string | null
          created_at: string | null
          croqui_url: string | null
          custo_aviamento_total: number | null
          custo_entretela_total: number | null
          custo_forro_total: number | null
          custo_peca_previsto: number | null
          custo_simulado: Json | null
          custo_tecido_total: number | null
          custo_terceirizados_aprovado: boolean | null
          custo_terceirizados_previsto: number | null
          custos_adicionais: Json
          data_aprovacao: string | null
          data_desenho_tecnico: string | null
          data_lancamento: string | null
          data_lancamento_real: string | null
          data_piloto1: string | null
          data_piloto2: string | null
          data_piloto3: string | null
          desenho_tecnico_url: string | null
          enviado_cad: boolean | null
          estilista_id: string | null
          ficha_medida_url: string | null
          fotos_modelo: string[] | null
          fotos_referencia: string[] | null
          id: string
          lancado: boolean
          linha_id: string | null
          markup_editado: number | null
          mes_id: string | null
          mix_id: string | null
          modelista_id: string | null
          modelo_base_id: string | null
          motivo_cancelamento: string | null
          motivo_reprovacao_mao_obra: string | null
          nome: string
          observacoes_gerais: string | null
          observacoes_mao_obra: string | null
          observacoes_tecnicas: string | null
          ordem_criacao_enviada: boolean
          ordem_criacao_enviada_at: string | null
          origem: string
          piloteiro1_id: string | null
          piloteiro2_id: string | null
          piloteiro3_id: string | null
          preco_atacado: number | null
          preco_venda: number | null
          proporcoes: Json | null
          ref: string | null
          ref_auto: string | null
          rev: number
          revisao_pendente: Json
          semana: string | null
          status_desenvolvimento: string | null
          status_planejamento: string | null
          subcategoria1_id: string | null
          subcategoria2_id: string | null
          subcolecao: string | null
          tecidos_planejados: string[]
          tenant_id: string | null
          versao: number
        }
        Insert: {
          ajustes_prova?: string | null
          ano_id?: string | null
          categoria_principal_id?: string | null
          categoria_secundaria_id?: string | null
          colecao?: string | null
          colecao_id?: string | null
          conjunto_id?: string | null
          created_at?: string | null
          croqui_url?: string | null
          custo_aviamento_total?: number | null
          custo_entretela_total?: number | null
          custo_forro_total?: number | null
          custo_peca_previsto?: number | null
          custo_simulado?: Json | null
          custo_tecido_total?: number | null
          custo_terceirizados_aprovado?: boolean | null
          custo_terceirizados_previsto?: number | null
          custos_adicionais?: Json
          data_aprovacao?: string | null
          data_desenho_tecnico?: string | null
          data_lancamento?: string | null
          data_lancamento_real?: string | null
          data_piloto1?: string | null
          data_piloto2?: string | null
          data_piloto3?: string | null
          desenho_tecnico_url?: string | null
          enviado_cad?: boolean | null
          estilista_id?: string | null
          ficha_medida_url?: string | null
          fotos_modelo?: string[] | null
          fotos_referencia?: string[] | null
          id?: string
          lancado?: boolean
          linha_id?: string | null
          markup_editado?: number | null
          mes_id?: string | null
          mix_id?: string | null
          modelista_id?: string | null
          modelo_base_id?: string | null
          motivo_cancelamento?: string | null
          motivo_reprovacao_mao_obra?: string | null
          nome: string
          observacoes_gerais?: string | null
          observacoes_mao_obra?: string | null
          observacoes_tecnicas?: string | null
          ordem_criacao_enviada?: boolean
          ordem_criacao_enviada_at?: string | null
          origem?: string
          piloteiro1_id?: string | null
          piloteiro2_id?: string | null
          piloteiro3_id?: string | null
          preco_atacado?: number | null
          preco_venda?: number | null
          proporcoes?: Json | null
          ref?: string | null
          ref_auto?: string | null
          rev?: number
          revisao_pendente?: Json
          semana?: string | null
          status_desenvolvimento?: string | null
          status_planejamento?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tecidos_planejados?: string[]
          tenant_id?: string | null
          versao?: number
        }
        Update: {
          ajustes_prova?: string | null
          ano_id?: string | null
          categoria_principal_id?: string | null
          categoria_secundaria_id?: string | null
          colecao?: string | null
          colecao_id?: string | null
          conjunto_id?: string | null
          created_at?: string | null
          croqui_url?: string | null
          custo_aviamento_total?: number | null
          custo_entretela_total?: number | null
          custo_forro_total?: number | null
          custo_peca_previsto?: number | null
          custo_simulado?: Json | null
          custo_tecido_total?: number | null
          custo_terceirizados_aprovado?: boolean | null
          custo_terceirizados_previsto?: number | null
          custos_adicionais?: Json
          data_aprovacao?: string | null
          data_desenho_tecnico?: string | null
          data_lancamento?: string | null
          data_lancamento_real?: string | null
          data_piloto1?: string | null
          data_piloto2?: string | null
          data_piloto3?: string | null
          desenho_tecnico_url?: string | null
          enviado_cad?: boolean | null
          estilista_id?: string | null
          ficha_medida_url?: string | null
          fotos_modelo?: string[] | null
          fotos_referencia?: string[] | null
          id?: string
          lancado?: boolean
          linha_id?: string | null
          markup_editado?: number | null
          mes_id?: string | null
          mix_id?: string | null
          modelista_id?: string | null
          modelo_base_id?: string | null
          motivo_cancelamento?: string | null
          motivo_reprovacao_mao_obra?: string | null
          nome?: string
          observacoes_gerais?: string | null
          observacoes_mao_obra?: string | null
          observacoes_tecnicas?: string | null
          ordem_criacao_enviada?: boolean
          ordem_criacao_enviada_at?: string | null
          origem?: string
          piloteiro1_id?: string | null
          piloteiro2_id?: string | null
          piloteiro3_id?: string | null
          preco_atacado?: number | null
          preco_venda?: number | null
          proporcoes?: Json | null
          ref?: string | null
          ref_auto?: string | null
          rev?: number
          revisao_pendente?: Json
          semana?: string | null
          status_desenvolvimento?: string | null
          status_planejamento?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tecidos_planejados?: string[]
          tenant_id?: string | null
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "modelos_ano_id_fkey"
            columns: ["ano_id"]
            isOneToOne: false
            referencedRelation: "anos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_categoria_principal_id_fkey"
            columns: ["categoria_principal_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_categoria_secundaria_id_fkey"
            columns: ["categoria_secundaria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_estilista_id_fkey"
            columns: ["estilista_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_linha_id_fkey"
            columns: ["linha_id"]
            isOneToOne: false
            referencedRelation: "linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_mes_id_fkey"
            columns: ["mes_id"]
            isOneToOne: false
            referencedRelation: "meses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_mix_id_fkey"
            columns: ["mix_id"]
            isOneToOne: false
            referencedRelation: "colecao_mixes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_modelista_id_fkey"
            columns: ["modelista_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_modelo_base_id_fkey"
            columns: ["modelo_base_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_piloteiro1_id_fkey"
            columns: ["piloteiro1_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_piloteiro2_id_fkey"
            columns: ["piloteiro2_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_piloteiro3_id_fkey"
            columns: ["piloteiro3_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_subcategoria1_id_fkey"
            columns: ["subcategoria1_id"]
            isOneToOne: false
            referencedRelation: "subcategorias1_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_subcategoria2_id_fkey"
            columns: ["subcategoria2_id"]
            isOneToOne: false
            referencedRelation: "subcategorias2_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modelos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_aviamento: {
        Row: {
          created_at: string | null
          data_entrega: string | null
          data_pedido: string | null
          data_prevista_entrega: string | null
          empresa_id: string | null
          id: string
          nf_url: string | null
          nfs: Json
          numero_pedido: string | null
          parcelas_recebimento: Json
          prazo_pagamento: string | null
          quantidade_prazos: number | null
          representante_id: string | null
          responsavel_nome: string | null
          status: string | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          id?: string
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          representante_id?: string | null
          responsavel_nome?: string | null
          status?: string | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          id?: string
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          representante_id?: string | null
          responsavel_nome?: string | null
          status?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_aviamento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_aviamento_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_aviamento_itens: {
        Row: {
          aviamento_id: string | null
          cancelado: boolean
          created_at: string | null
          id: string
          oc_aviamento_id: string | null
          quantidade_pedida: number | null
          quantidade_recebida: number | null
          variante_aviamento_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          cancelado?: boolean
          created_at?: string | null
          id?: string
          oc_aviamento_id?: string | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          variante_aviamento_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          cancelado?: boolean
          created_at?: string | null
          id?: string
          oc_aviamento_id?: string | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_aviamento_itens_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_aviamento_itens_oc_aviamento_id_fkey"
            columns: ["oc_aviamento_id"]
            isOneToOne: false
            referencedRelation: "ocs_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_aviamento_itens_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_etiqueta: {
        Row: {
          created_at: string | null
          data_entrega: string | null
          data_pedido: string | null
          data_prevista_entrega: string | null
          empresa_id: string | null
          id: string
          nf_url: string | null
          nfs: Json
          numero_pedido: string | null
          parcelas_recebimento: Json
          prazo_pagamento: string | null
          quantidade_prazos: number | null
          representante_id: string | null
          responsavel_nome: string | null
          status: string | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          id?: string
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          representante_id?: string | null
          responsavel_nome?: string | null
          status?: string | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          id?: string
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          representante_id?: string | null
          responsavel_nome?: string | null
          status?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_etiqueta_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_etiqueta_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_etiqueta_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_etiqueta_itens: {
        Row: {
          cancelado: boolean
          created_at: string | null
          etiqueta_id: string | null
          id: string
          oc_etiqueta_id: string | null
          preco: number | null
          quantidade_pedida: number | null
          quantidade_recebida: number | null
          variante_etiqueta_id: string | null
        }
        Insert: {
          cancelado?: boolean
          created_at?: string | null
          etiqueta_id?: string | null
          id?: string
          oc_etiqueta_id?: string | null
          preco?: number | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          variante_etiqueta_id?: string | null
        }
        Update: {
          cancelado?: boolean
          created_at?: string | null
          etiqueta_id?: string | null
          id?: string
          oc_etiqueta_id?: string | null
          preco?: number | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          variante_etiqueta_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_etiqueta_itens_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_etiqueta_itens_oc_etiqueta_id_fkey"
            columns: ["oc_etiqueta_id"]
            isOneToOne: false
            referencedRelation: "ocs_etiqueta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_etiqueta_itens_variante_etiqueta_id_fkey"
            columns: ["variante_etiqueta_id"]
            isOneToOne: false
            referencedRelation: "variantes_etiqueta"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_importado: {
        Row: {
          anexo_nf_url: string | null
          anexo_pedido_url: string | null
          categoria_id: string | null
          composicao: string | null
          cotacao_final: number
          cotacao_ref: number
          created_at: string
          custo_unitario_landed_real: number
          data_entrega: string | null
          data_pedido: string
          data_prevista: string | null
          desconto_pct: number
          devolucao: string | null
          empresa_id: string | null
          grade_detalhe: Json
          grade_proporcao: Json
          grupo_id: string | null
          id: string
          moeda_compra: string
          moeda_intermediaria: string | null
          nome_produto: string
          nota_fiscal: string | null
          numero: string | null
          peso_kg: number
          produto_importado_id: string | null
          qtd_total: number
          ref_fornecedor: string | null
          representante_id: string | null
          responsavel_recebimento_id: string | null
          revisao: string | null
          status: string
          subcategoria1_id: string | null
          subcategoria2_id: string | null
          tenant_id: string
          transporte_m2: number
          updated_at: string
          valor_bruto: number
          valor_total_desconto: number
          valor_unitario_m1: number
          valor_unitario_real: number
          variantes: Json
        }
        Insert: {
          anexo_nf_url?: string | null
          anexo_pedido_url?: string | null
          categoria_id?: string | null
          composicao?: string | null
          cotacao_final?: number
          cotacao_ref?: number
          created_at?: string
          custo_unitario_landed_real?: number
          data_entrega?: string | null
          data_pedido?: string
          data_prevista?: string | null
          desconto_pct?: number
          devolucao?: string | null
          empresa_id?: string | null
          grade_detalhe?: Json
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          moeda_compra?: string
          moeda_intermediaria?: string | null
          nome_produto: string
          nota_fiscal?: string | null
          numero?: string | null
          peso_kg?: number
          produto_importado_id?: string | null
          qtd_total?: number
          ref_fornecedor?: string | null
          representante_id?: string | null
          responsavel_recebimento_id?: string | null
          revisao?: string | null
          status?: string
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          tenant_id: string
          transporte_m2?: number
          updated_at?: string
          valor_bruto?: number
          valor_total_desconto?: number
          valor_unitario_m1?: number
          valor_unitario_real?: number
          variantes?: Json
        }
        Update: {
          anexo_nf_url?: string | null
          anexo_pedido_url?: string | null
          categoria_id?: string | null
          composicao?: string | null
          cotacao_final?: number
          cotacao_ref?: number
          created_at?: string
          custo_unitario_landed_real?: number
          data_entrega?: string | null
          data_pedido?: string
          data_prevista?: string | null
          desconto_pct?: number
          devolucao?: string | null
          empresa_id?: string | null
          grade_detalhe?: Json
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          moeda_compra?: string
          moeda_intermediaria?: string | null
          nome_produto?: string
          nota_fiscal?: string | null
          numero?: string | null
          peso_kg?: number
          produto_importado_id?: string | null
          qtd_total?: number
          ref_fornecedor?: string | null
          representante_id?: string | null
          responsavel_recebimento_id?: string | null
          revisao?: string | null
          status?: string
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          tenant_id?: string
          transporte_m2?: number
          updated_at?: string
          valor_bruto?: number
          valor_total_desconto?: number
          valor_unitario_m1?: number
          valor_unitario_real?: number
          variantes?: Json
        }
        Relationships: [
          {
            foreignKeyName: "ocs_importado_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_produto_importado_id_fkey"
            columns: ["produto_importado_id"]
            isOneToOne: false
            referencedRelation: "produtos_importados"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_responsavel_recebimento_id_fkey"
            columns: ["responsavel_recebimento_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_subcategoria1_id_fkey"
            columns: ["subcategoria1_id"]
            isOneToOne: false
            referencedRelation: "subcategorias1_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_subcategoria2_id_fkey"
            columns: ["subcategoria2_id"]
            isOneToOne: false
            referencedRelation: "subcategorias2_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_importado_etapas: {
        Row: {
          base: string
          cotacao: number
          data_vencimento: string | null
          id: string
          oc_importado_id: string
          ordem: number
          percentual: number
          rotulo: string | null
          tenant_id: string
        }
        Insert: {
          base: string
          cotacao?: number
          data_vencimento?: string | null
          id?: string
          oc_importado_id: string
          ordem: number
          percentual?: number
          rotulo?: string | null
          tenant_id: string
        }
        Update: {
          base?: string
          cotacao?: number
          data_vencimento?: string | null
          id?: string
          oc_importado_id?: string
          ordem?: number
          percentual?: number
          rotulo?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ocs_importado_etapas_oc_importado_id_fkey"
            columns: ["oc_importado_id"]
            isOneToOne: false
            referencedRelation: "ocs_importado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_importado_etapas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_p_acabado: {
        Row: {
          anexo_nf_url: string | null
          anexo_pedido_url: string | null
          categoria_id: string | null
          composicao: string | null
          created_at: string
          data_entrega: string | null
          data_pedido: string
          data_prevista: string | null
          desconto_pct: number
          devolucao: string | null
          empresa_id: string | null
          grade_detalhe: Json
          grade_proporcao: Json
          grupo_id: string | null
          id: string
          nome_produto: string
          nota_fiscal: string | null
          numero: string | null
          parcelas_entrega: number
          prazo_pagamento: string
          produto_acabado_id: string | null
          qtd_total: number
          ref_fornecedor: string | null
          representante_id: string | null
          responsavel_recebimento_id: string | null
          revisao: string | null
          status: string
          subcategoria1_id: string | null
          subcategoria2_id: string | null
          tenant_id: string
          updated_at: string
          valor_bruto: number
          valor_total_desconto: number
          valor_unitario: number
          valor_unitario_real: number
          variantes: Json
        }
        Insert: {
          anexo_nf_url?: string | null
          anexo_pedido_url?: string | null
          categoria_id?: string | null
          composicao?: string | null
          created_at?: string
          data_entrega?: string | null
          data_pedido?: string
          data_prevista?: string | null
          desconto_pct?: number
          devolucao?: string | null
          empresa_id?: string | null
          grade_detalhe?: Json
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          nome_produto: string
          nota_fiscal?: string | null
          numero?: string | null
          parcelas_entrega?: number
          prazo_pagamento?: string
          produto_acabado_id?: string | null
          qtd_total?: number
          ref_fornecedor?: string | null
          representante_id?: string | null
          responsavel_recebimento_id?: string | null
          revisao?: string | null
          status?: string
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          tenant_id: string
          updated_at?: string
          valor_bruto?: number
          valor_total_desconto?: number
          valor_unitario?: number
          valor_unitario_real?: number
          variantes?: Json
        }
        Update: {
          anexo_nf_url?: string | null
          anexo_pedido_url?: string | null
          categoria_id?: string | null
          composicao?: string | null
          created_at?: string
          data_entrega?: string | null
          data_pedido?: string
          data_prevista?: string | null
          desconto_pct?: number
          devolucao?: string | null
          empresa_id?: string | null
          grade_detalhe?: Json
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          nome_produto?: string
          nota_fiscal?: string | null
          numero?: string | null
          parcelas_entrega?: number
          prazo_pagamento?: string
          produto_acabado_id?: string | null
          qtd_total?: number
          ref_fornecedor?: string | null
          representante_id?: string | null
          responsavel_recebimento_id?: string | null
          revisao?: string | null
          status?: string
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          tenant_id?: string
          updated_at?: string
          valor_bruto?: number
          valor_total_desconto?: number
          valor_unitario?: number
          valor_unitario_real?: number
          variantes?: Json
        }
        Relationships: [
          {
            foreignKeyName: "ocs_p_acabado_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_produto_acabado_id_fkey"
            columns: ["produto_acabado_id"]
            isOneToOne: false
            referencedRelation: "produtos_acabados"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_responsavel_recebimento_id_fkey"
            columns: ["responsavel_recebimento_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_subcategoria1_id_fkey"
            columns: ["subcategoria1_id"]
            isOneToOne: false
            referencedRelation: "subcategorias1_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_subcategoria2_id_fkey"
            columns: ["subcategoria2_id"]
            isOneToOne: false
            referencedRelation: "subcategorias2_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_p_acabado_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_tecido: {
        Row: {
          anexo_pedido_url: string | null
          created_at: string | null
          data_entrega: string | null
          data_pedido: string | null
          data_prevista_entrega: string | null
          empresa_id: string | null
          entrada: string | null
          entrada_ano: string | null
          entrada_colecao: string | null
          entrada_colecao_id: string | null
          entrada_mes: number | null
          entrada_subcolecao: string | null
          etiqueta_lavagem_url_1: string | null
          etiqueta_lavagem_url_2: string | null
          etiqueta_lavagem_urls: string[] | null
          id: string
          is_rolo: boolean
          modelo_sugerido_url: string | null
          nf_historico: Json
          nf_url: string | null
          nfs: Json
          numero_pedido: string | null
          observacoes_defeitos: string | null
          observacoes_entrega: string | null
          parcelas_recebimento: Json
          prazo_pagamento: string | null
          quantidade_prazos: number | null
          recebimento_responsavel_id: string | null
          recebimento_responsavel_nome: string | null
          representante_id: string | null
          responsavel_id: string | null
          responsavel_nome: string | null
          rev: number
          rolo_codigo: string | null
          rolo_origem_item_id: string | null
          rolo_prateleira: string | null
          rolo_rua: string | null
          status: string | null
          tenant_id: string | null
          valor_previsto_total: number | null
          valor_real_total: number | null
        }
        Insert: {
          anexo_pedido_url?: string | null
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          entrada?: string | null
          entrada_ano?: string | null
          entrada_colecao?: string | null
          entrada_colecao_id?: string | null
          entrada_mes?: number | null
          entrada_subcolecao?: string | null
          etiqueta_lavagem_url_1?: string | null
          etiqueta_lavagem_url_2?: string | null
          etiqueta_lavagem_urls?: string[] | null
          id?: string
          is_rolo?: boolean
          modelo_sugerido_url?: string | null
          nf_historico?: Json
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          observacoes_defeitos?: string | null
          observacoes_entrega?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          recebimento_responsavel_id?: string | null
          recebimento_responsavel_nome?: string | null
          representante_id?: string | null
          responsavel_id?: string | null
          responsavel_nome?: string | null
          rev?: number
          rolo_codigo?: string | null
          rolo_origem_item_id?: string | null
          rolo_prateleira?: string | null
          rolo_rua?: string | null
          status?: string | null
          tenant_id?: string | null
          valor_previsto_total?: number | null
          valor_real_total?: number | null
        }
        Update: {
          anexo_pedido_url?: string | null
          created_at?: string | null
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista_entrega?: string | null
          empresa_id?: string | null
          entrada?: string | null
          entrada_ano?: string | null
          entrada_colecao?: string | null
          entrada_colecao_id?: string | null
          entrada_mes?: number | null
          entrada_subcolecao?: string | null
          etiqueta_lavagem_url_1?: string | null
          etiqueta_lavagem_url_2?: string | null
          etiqueta_lavagem_urls?: string[] | null
          id?: string
          is_rolo?: boolean
          modelo_sugerido_url?: string | null
          nf_historico?: Json
          nf_url?: string | null
          nfs?: Json
          numero_pedido?: string | null
          observacoes_defeitos?: string | null
          observacoes_entrega?: string | null
          parcelas_recebimento?: Json
          prazo_pagamento?: string | null
          quantidade_prazos?: number | null
          recebimento_responsavel_id?: string | null
          recebimento_responsavel_nome?: string | null
          representante_id?: string | null
          responsavel_id?: string | null
          responsavel_nome?: string | null
          rev?: number
          rolo_codigo?: string | null
          rolo_origem_item_id?: string | null
          rolo_prateleira?: string | null
          rolo_rua?: string | null
          status?: string | null
          tenant_id?: string | null
          valor_previsto_total?: number | null
          valor_real_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_tecido_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_recebimento_responsavel_id_fkey"
            columns: ["recebimento_responsavel_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ocs_tecido_itens: {
        Row: {
          artigo_id: string | null
          artigo_numero: number | null
          cancelado: boolean
          cq_alerta_status: Database["public"]["Enums"]["cq_alerta_status"]
          cq_alertar_estilo: boolean
          cq_estilo_ok: boolean
          cq_observacao: string | null
          cq_ok: boolean
          cq_pendente_troca: boolean
          created_at: string | null
          estoque_zerado: boolean
          id: string
          oc_tecido_id: string | null
          preco: number | null
          quantidade_pedida: number | null
          quantidade_recebida: number | null
          rendimento: number | null
          rolos_planejados: Json | null
          substitui_item_id: string | null
          variante_tecido_id: string | null
        }
        Insert: {
          artigo_id?: string | null
          artigo_numero?: number | null
          cancelado?: boolean
          cq_alerta_status?: Database["public"]["Enums"]["cq_alerta_status"]
          cq_alertar_estilo?: boolean
          cq_estilo_ok?: boolean
          cq_observacao?: string | null
          cq_ok?: boolean
          cq_pendente_troca?: boolean
          created_at?: string | null
          estoque_zerado?: boolean
          id?: string
          oc_tecido_id?: string | null
          preco?: number | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          rendimento?: number | null
          rolos_planejados?: Json | null
          substitui_item_id?: string | null
          variante_tecido_id?: string | null
        }
        Update: {
          artigo_id?: string | null
          artigo_numero?: number | null
          cancelado?: boolean
          cq_alerta_status?: Database["public"]["Enums"]["cq_alerta_status"]
          cq_alertar_estilo?: boolean
          cq_estilo_ok?: boolean
          cq_observacao?: string | null
          cq_ok?: boolean
          cq_pendente_troca?: boolean
          created_at?: string | null
          estoque_zerado?: boolean
          id?: string
          oc_tecido_id?: string | null
          preco?: number | null
          quantidade_pedida?: number | null
          quantidade_recebida?: number | null
          rendimento?: number | null
          rolos_planejados?: Json | null
          substitui_item_id?: string | null
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocs_tecido_itens_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_itens_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocs_tecido_itens_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_saida_aviamento: {
        Row: {
          baixado: boolean
          created_at: string | null
          created_by: string | null
          data_corte: string | null
          data_solicitacao: string | null
          destino_id: string | null
          id: string
          numero: number | null
          observacao: string | null
          responsavel: string | null
          tenant_id: string | null
        }
        Insert: {
          baixado?: boolean
          created_at?: string | null
          created_by?: string | null
          data_corte?: string | null
          data_solicitacao?: string | null
          destino_id?: string | null
          id?: string
          numero?: number | null
          observacao?: string | null
          responsavel?: string | null
          tenant_id?: string | null
        }
        Update: {
          baixado?: boolean
          created_at?: string | null
          created_by?: string | null
          data_corte?: string | null
          data_solicitacao?: string | null
          destino_id?: string | null
          id?: string
          numero?: number | null
          observacao?: string | null
          responsavel?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_saida_aviamento_destino_id_fkey"
            columns: ["destino_id"]
            isOneToOne: false
            referencedRelation: "destinos_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_saida_aviamento_itens: {
        Row: {
          aviamento_id: string | null
          baixa: number | null
          created_at: string | null
          id: string
          ordem_saida_id: string
          reserva: number | null
          tenant_id: string | null
          variante_aviamento_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          baixa?: number | null
          created_at?: string | null
          id?: string
          ordem_saida_id: string
          reserva?: number | null
          tenant_id?: string | null
          variante_aviamento_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          baixa?: number | null
          created_at?: string | null
          id?: string
          ordem_saida_id?: string
          reserva?: number | null
          tenant_id?: string | null
          variante_aviamento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_saida_aviamento_itens_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_aviamento_itens_ordem_saida_id_fkey"
            columns: ["ordem_saida_id"]
            isOneToOne: false
            referencedRelation: "ordens_saida_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_aviamento_itens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_aviamento_itens_variante_aviamento_id_fkey"
            columns: ["variante_aviamento_id"]
            isOneToOne: false
            referencedRelation: "variantes_aviamento"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_saida_tecido: {
        Row: {
          baixado: boolean
          created_at: string | null
          created_by: string | null
          data_corte: string | null
          data_solicitacao: string | null
          destino_id: string | null
          id: string
          numero: number | null
          observacao: string | null
          responsavel: string | null
          tenant_id: string | null
        }
        Insert: {
          baixado?: boolean
          created_at?: string | null
          created_by?: string | null
          data_corte?: string | null
          data_solicitacao?: string | null
          destino_id?: string | null
          id?: string
          numero?: number | null
          observacao?: string | null
          responsavel?: string | null
          tenant_id?: string | null
        }
        Update: {
          baixado?: boolean
          created_at?: string | null
          created_by?: string | null
          data_corte?: string | null
          data_solicitacao?: string | null
          destino_id?: string | null
          id?: string
          numero?: number | null
          observacao?: string | null
          responsavel?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_saida_tecido_destino_id_fkey"
            columns: ["destino_id"]
            isOneToOne: false
            referencedRelation: "destinos_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_tecido_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_saida_tecido_itens: {
        Row: {
          baixa: number | null
          created_at: string | null
          id: string
          ordem_saida_id: string
          reserva: number | null
          tenant_id: string | null
          variante_tecido_id: string | null
        }
        Insert: {
          baixa?: number | null
          created_at?: string | null
          id?: string
          ordem_saida_id: string
          reserva?: number | null
          tenant_id?: string | null
          variante_tecido_id?: string | null
        }
        Update: {
          baixa?: number | null
          created_at?: string | null
          id?: string
          ordem_saida_id?: string
          reserva?: number | null
          tenant_id?: string | null
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_saida_tecido_itens_ordem_saida_id_fkey"
            columns: ["ordem_saida_id"]
            isOneToOne: false
            referencedRelation: "ordens_saida_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_tecido_itens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_saida_tecido_itens_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_simulacao_linhas: {
        Row: {
          cores: number
          id: string
          linha_id: string | null
          num_modelos: number
          ordem: number
          prof_cor: number
          tenant_id: string | null
          unidade_id: string
        }
        Insert: {
          cores?: number
          id?: string
          linha_id?: string | null
          num_modelos?: number
          ordem?: number
          prof_cor?: number
          tenant_id?: string | null
          unidade_id: string
        }
        Update: {
          cores?: number
          id?: string
          linha_id?: string | null
          num_modelos?: number
          ordem?: number
          prof_cor?: number
          tenant_id?: string | null
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "otb_simulacao_linhas_linha_id_fkey"
            columns: ["linha_id"]
            isOneToOne: false
            referencedRelation: "linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_simulacao_linhas_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "otb_simulacao_unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_simulacao_modelos: {
        Row: {
          categoria_id: string | null
          consumo: number
          id: string
          linha_ref_id: string
          modelo_id: string | null
          prof_por_cor: Json
          slot_index: number
          tenant_id: string | null
        }
        Insert: {
          categoria_id?: string | null
          consumo?: number
          id?: string
          linha_ref_id: string
          modelo_id?: string | null
          prof_por_cor?: Json
          slot_index?: number
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string | null
          consumo?: number
          id?: string
          linha_ref_id?: string
          modelo_id?: string | null
          prof_por_cor?: Json
          slot_index?: number
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "otb_simulacao_modelos_linha_ref_id_fkey"
            columns: ["linha_ref_id"]
            isOneToOne: false
            referencedRelation: "otb_simulacao_linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_simulacao_modelos_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_simulacao_unidades: {
        Row: {
          id: string
          oc_tecido_id: string | null
          simulacao_id: string
          subcolecao_id: string | null
          tenant_id: string | null
        }
        Insert: {
          id?: string
          oc_tecido_id?: string | null
          simulacao_id: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Update: {
          id?: string
          oc_tecido_id?: string | null
          simulacao_id?: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "otb_simulacao_unidades_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_simulacao_unidades_simulacao_id_fkey"
            columns: ["simulacao_id"]
            isOneToOne: false
            referencedRelation: "otb_simulacoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_simulacao_unidades_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "colecao_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_simulacao_variantes: {
        Row: {
          id: string
          oc_tecido_item_id: string | null
          ordem: number
          tenant_id: string | null
          unidade_id: string
        }
        Insert: {
          id?: string
          oc_tecido_item_id?: string | null
          ordem?: number
          tenant_id?: string | null
          unidade_id: string
        }
        Update: {
          id?: string
          oc_tecido_item_id?: string | null
          ordem?: number
          tenant_id?: string | null
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "otb_simulacao_variantes_oc_tecido_item_id_fkey"
            columns: ["oc_tecido_item_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_simulacao_variantes_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "otb_simulacao_unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_simulacoes: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "otb_simulacoes_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      papeis: {
        Row: {
          created_at: string
          descricao: string | null
          id: string
          nome: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          descricao?: string | null
          id?: string
          nome: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          descricao?: string | null
          id?: string
          nome?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "papeis_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      papel_permissoes: {
        Row: {
          created_at: string
          id: string
          pagina: string
          papel_id: string
          pode_editar: boolean
          pode_ver: boolean
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          pagina: string
          papel_id: string
          pode_editar?: boolean
          pode_ver?: boolean
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          pagina?: string
          papel_id?: string
          pode_editar?: boolean
          pode_ver?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "papel_permissoes_papel_id_fkey"
            columns: ["papel_id"]
            isOneToOne: false
            referencedRelation: "papeis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "papel_permissoes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      parcelas: {
        Row: {
          comprovante_url: string | null
          created_at: string | null
          data_pagamento: string | null
          data_vencimento: string
          dias_offset: number | null
          empresa_id: string | null
          id: string
          numero_parcela: number
          oc_aviamento_id: string | null
          oc_etiqueta_id: string | null
          oc_importado_id: string | null
          oc_p_acabado_id: string | null
          oc_tecido_id: string | null
          status: string | null
          tenant_id: string | null
          tipo_oc: string
          valor: number
        }
        Insert: {
          comprovante_url?: string | null
          created_at?: string | null
          data_pagamento?: string | null
          data_vencimento: string
          dias_offset?: number | null
          empresa_id?: string | null
          id?: string
          numero_parcela: number
          oc_aviamento_id?: string | null
          oc_etiqueta_id?: string | null
          oc_importado_id?: string | null
          oc_p_acabado_id?: string | null
          oc_tecido_id?: string | null
          status?: string | null
          tenant_id?: string | null
          tipo_oc: string
          valor: number
        }
        Update: {
          comprovante_url?: string | null
          created_at?: string | null
          data_pagamento?: string | null
          data_vencimento?: string
          dias_offset?: number | null
          empresa_id?: string | null
          id?: string
          numero_parcela?: number
          oc_aviamento_id?: string | null
          oc_etiqueta_id?: string | null
          oc_importado_id?: string | null
          oc_p_acabado_id?: string | null
          oc_tecido_id?: string | null
          status?: string | null
          tenant_id?: string | null
          tipo_oc?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "parcelas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_oc_aviamento_id_fkey"
            columns: ["oc_aviamento_id"]
            isOneToOne: false
            referencedRelation: "ocs_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_oc_etiqueta_id_fkey"
            columns: ["oc_etiqueta_id"]
            isOneToOne: false
            referencedRelation: "ocs_etiqueta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_oc_importado_id_fkey"
            columns: ["oc_importado_id"]
            isOneToOne: false
            referencedRelation: "ocs_importado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_oc_p_acabado_id_fkey"
            columns: ["oc_p_acabado_id"]
            isOneToOne: false
            referencedRelation: "ocs_p_acabado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcelas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      parcelas_servico: {
        Row: {
          comprovante_url: string | null
          created_at: string | null
          data_pagamento: string | null
          data_vencimento: string | null
          id: string
          numero_parcela: number
          producao_terceirizado_id: string
          status: string
          tenant_id: string
        }
        Insert: {
          comprovante_url?: string | null
          created_at?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          id?: string
          numero_parcela: number
          producao_terceirizado_id: string
          status?: string
          tenant_id: string
        }
        Update: {
          comprovante_url?: string | null
          created_at?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          id?: string
          numero_parcela?: number
          producao_terceirizado_id?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parcelas_servico_producao_terceirizado_id_fkey"
            columns: ["producao_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "producao_terceirizados"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          tenant_id: string | null
          updated_at: string
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: true
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_linhas: {
        Row: {
          categoria_id: string | null
          id: string
          linha_id: string | null
          ordem: number
          sub_id: string
          tenant_id: string | null
        }
        Insert: {
          categoria_id?: string | null
          id?: string
          linha_id?: string | null
          ordem?: number
          sub_id: string
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string | null
          id?: string
          linha_id?: string | null
          ordem?: number
          sub_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_linhas_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_linhas_linha_id_fkey"
            columns: ["linha_id"]
            isOneToOne: false
            referencedRelation: "linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_linhas_sub_id_fkey"
            columns: ["sub_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_materiais: {
        Row: {
          artigo_id: string | null
          consumo: number
          id: string
          loss_percent: number
          numero: number
          ordem: number
          slot_id: string
          tenant_id: string | null
          tipo: string
        }
        Insert: {
          artigo_id?: string | null
          consumo?: number
          id?: string
          loss_percent?: number
          numero?: number
          ordem?: number
          slot_id: string
          tenant_id?: string | null
          tipo?: string
        }
        Update: {
          artigo_id?: string | null
          consumo?: number
          id?: string
          loss_percent?: number
          numero?: number
          ordem?: number
          slot_id?: string
          tenant_id?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_materiais_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_materiais_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_slots"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_oc_aplicada: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          oc_tecido_id: string
          tenant_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          oc_tecido_id: string
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          oc_tecido_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_oc_aplicada_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_oc_aplicada_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_ocs: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          oc_tecido_id: string
          tenant_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          oc_tecido_id: string
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          oc_tecido_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_ocs_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_ocs_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_paleta: {
        Row: {
          artigo_id: string
          colecao_id: string
          created_at: string
          id: string
          papel: string
          tenant_id: string | null
        }
        Insert: {
          artigo_id: string
          colecao_id: string
          created_at?: string
          id?: string
          papel?: string
          tenant_id?: string | null
        }
        Update: {
          artigo_id?: string
          colecao_id?: string
          created_at?: string
          id?: string
          papel?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_paleta_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_paleta_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_slot_oc: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          oc_tecido_id: string
          slot_id: string
          tenant_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          oc_tecido_id: string
          slot_id: string
          tenant_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          oc_tecido_id?: string
          slot_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_slot_oc_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slot_oc_oc_tecido_id_fkey"
            columns: ["oc_tecido_id"]
            isOneToOne: false
            referencedRelation: "ocs_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slot_oc_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_slots"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_slots: {
        Row: {
          categoria_id: string | null
          categoria_tecido_id: string | null
          custo_simulado: Json | null
          custo_terceirizados_previsto: number | null
          custos_adicionais: Json
          id: string
          linha_ref_id: string
          mix_id: string | null
          modelo_id: string | null
          nome: string | null
          preco_venda: number | null
          proporcoes: Json | null
          referencia_paths: string[]
          slot_index: number
          tenant_id: string | null
          usar_estoque: boolean
        }
        Insert: {
          categoria_id?: string | null
          categoria_tecido_id?: string | null
          custo_simulado?: Json | null
          custo_terceirizados_previsto?: number | null
          custos_adicionais?: Json
          id?: string
          linha_ref_id: string
          mix_id?: string | null
          modelo_id?: string | null
          nome?: string | null
          preco_venda?: number | null
          proporcoes?: Json | null
          referencia_paths?: string[]
          slot_index?: number
          tenant_id?: string | null
          usar_estoque?: boolean
        }
        Update: {
          categoria_id?: string | null
          categoria_tecido_id?: string | null
          custo_simulado?: Json | null
          custo_terceirizados_previsto?: number | null
          custos_adicionais?: Json
          id?: string
          linha_ref_id?: string
          mix_id?: string | null
          modelo_id?: string | null
          nome?: string | null
          preco_venda?: number | null
          proporcoes?: Json | null
          referencia_paths?: string[]
          slot_index?: number
          tenant_id?: string | null
          usar_estoque?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_slots_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slots_categoria_tecido_id_fkey"
            columns: ["categoria_tecido_id"]
            isOneToOne: false
            referencedRelation: "categorias_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slots_linha_ref_id_fkey"
            columns: ["linha_ref_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_linhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slots_mix_id_fkey"
            columns: ["mix_id"]
            isOneToOne: false
            referencedRelation: "colecao_mixes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_slots_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_snapshots: {
        Row: {
          colecao_id: string
          created_at: string
          id: string
          payload: Json
          plan_id: string
          tenant_id: string
          user_id: string | null
        }
        Insert: {
          colecao_id: string
          created_at?: string
          id?: string
          payload: Json
          plan_id: string
          tenant_id: string
          user_id?: string | null
        }
        Update: {
          colecao_id?: string
          created_at?: string
          id?: string
          payload?: Json
          plan_id?: string
          tenant_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      plan_tecido_subcolecao_categorias: {
        Row: {
          categoria_id: string
          created_at: string | null
          id: string
          ordem: number
          subcolecao_id: string
          tenant_id: string | null
        }
        Insert: {
          categoria_id: string
          created_at?: string | null
          id?: string
          ordem?: number
          subcolecao_id: string
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string
          created_at?: string | null
          id?: string
          ordem?: number
          subcolecao_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_subcolecao_categorias_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_subcolecao_categorias_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_subcolecoes: {
        Row: {
          id: string
          ordem: number
          plan_id: string
          subcolecao_id: string | null
          tenant_id: string | null
        }
        Insert: {
          id?: string
          ordem?: number
          plan_id: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Update: {
          id?: string
          ordem?: number
          plan_id?: string
          subcolecao_id?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_subcolecoes_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_subcolecoes_subcolecao_id_fkey"
            columns: ["subcolecao_id"]
            isOneToOne: false
            referencedRelation: "colecao_subcolecoes"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tecido_variantes: {
        Row: {
          cor_apelido_id: string | null
          cor_id: string | null
          grade_total: number
          grades: Json
          id: string
          material_id: string
          multiplicador: number
          ordem: number
          tenant_id: string | null
          variante_tecido_id: string | null
        }
        Insert: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          grade_total?: number
          grades?: Json
          id?: string
          material_id: string
          multiplicador?: number
          ordem?: number
          tenant_id?: string | null
          variante_tecido_id?: string | null
        }
        Update: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          grade_total?: number
          grades?: Json
          id?: string
          material_id?: string
          multiplicador?: number
          ordem?: number
          tenant_id?: string | null
          variante_tecido_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_tecido_variantes_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_variantes_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_variantes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "plan_tecido_materiais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_tecido_variantes_variante_tecido_id_fkey"
            columns: ["variante_tecido_id"]
            isOneToOne: false
            referencedRelation: "variantes_tecido"
            referencedColumns: ["id"]
          },
        ]
      }
      producao_oficina: {
        Row: {
          cad_id: string | null
          colaborador_id: string | null
          created_at: string | null
          data_entregue: string | null
          data_enviado: string | null
          data_prevista: string | null
          id: string
          interno: boolean
          observacao: string | null
          observacoes_molde: string | null
          preco_por_peca: number | null
          quantidade_defeito: number | null
          quantidade_enviada: number | null
          quantidade_recebida: number | null
          status: string | null
          tenant_id: string | null
          terceirizado_id: string | null
        }
        Insert: {
          cad_id?: string | null
          colaborador_id?: string | null
          created_at?: string | null
          data_entregue?: string | null
          data_enviado?: string | null
          data_prevista?: string | null
          id?: string
          interno?: boolean
          observacao?: string | null
          observacoes_molde?: string | null
          preco_por_peca?: number | null
          quantidade_defeito?: number | null
          quantidade_enviada?: number | null
          quantidade_recebida?: number | null
          status?: string | null
          tenant_id?: string | null
          terceirizado_id?: string | null
        }
        Update: {
          cad_id?: string | null
          colaborador_id?: string | null
          created_at?: string | null
          data_entregue?: string | null
          data_enviado?: string | null
          data_prevista?: string | null
          id?: string
          interno?: boolean
          observacao?: string | null
          observacoes_molde?: string | null
          preco_por_peca?: number | null
          quantidade_defeito?: number | null
          quantidade_enviada?: number | null
          quantidade_recebida?: number | null
          status?: string | null
          tenant_id?: string | null
          terceirizado_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "producao_oficina_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_oficina_colaborador_id_fkey"
            columns: ["colaborador_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_oficina_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      producao_terceirizados: {
        Row: {
          aprovado: boolean
          ativo: boolean | null
          aviamentos_enviados: Json | null
          cad_id: string | null
          categoria_terceirizado_id: string | null
          colaborador_id: string | null
          created_at: string | null
          data_entregue: string | null
          data_enviado: string | null
          data_prevista: string | null
          desconto_total: number
          detalhado: boolean
          empresa_id: string | null
          grade_detalhe: Json
          id: string
          interno: boolean
          mo_linha_id: string | null
          multa_total: number
          nf_entrada: Json
          nf_saida: Json
          numero_parcelas: number
          observacao: string | null
          peca_foto: boolean
          peca_foto_data: string | null
          peca_foto_previsao: string | null
          preco_metro_unidade: number | null
          pt_aprovacao: string | null
          pt_data_entrada: string | null
          pt_data_saida: string | null
          quantidade_defeito: number | null
          quantidade_enviada: number | null
          quantidade_recebida: number | null
          representante_id: string | null
          rev: number
          status: string | null
          tecidos_enviados: Json | null
          tenant_id: string | null
        }
        Insert: {
          aprovado?: boolean
          ativo?: boolean | null
          aviamentos_enviados?: Json | null
          cad_id?: string | null
          categoria_terceirizado_id?: string | null
          colaborador_id?: string | null
          created_at?: string | null
          data_entregue?: string | null
          data_enviado?: string | null
          data_prevista?: string | null
          desconto_total?: number
          detalhado?: boolean
          empresa_id?: string | null
          grade_detalhe?: Json
          id?: string
          interno?: boolean
          mo_linha_id?: string | null
          multa_total?: number
          nf_entrada?: Json
          nf_saida?: Json
          numero_parcelas?: number
          observacao?: string | null
          peca_foto?: boolean
          peca_foto_data?: string | null
          peca_foto_previsao?: string | null
          preco_metro_unidade?: number | null
          pt_aprovacao?: string | null
          pt_data_entrada?: string | null
          pt_data_saida?: string | null
          quantidade_defeito?: number | null
          quantidade_enviada?: number | null
          quantidade_recebida?: number | null
          representante_id?: string | null
          rev?: number
          status?: string | null
          tecidos_enviados?: Json | null
          tenant_id?: string | null
        }
        Update: {
          aprovado?: boolean
          ativo?: boolean | null
          aviamentos_enviados?: Json | null
          cad_id?: string | null
          categoria_terceirizado_id?: string | null
          colaborador_id?: string | null
          created_at?: string | null
          data_entregue?: string | null
          data_enviado?: string | null
          data_prevista?: string | null
          desconto_total?: number
          detalhado?: boolean
          empresa_id?: string | null
          grade_detalhe?: Json
          id?: string
          interno?: boolean
          mo_linha_id?: string | null
          multa_total?: number
          nf_entrada?: Json
          nf_saida?: Json
          numero_parcelas?: number
          observacao?: string | null
          peca_foto?: boolean
          peca_foto_data?: string | null
          peca_foto_previsao?: string | null
          preco_metro_unidade?: number | null
          pt_aprovacao?: string | null
          pt_data_entrada?: string | null
          pt_data_saida?: string | null
          quantidade_defeito?: number | null
          quantidade_enviada?: number | null
          quantidade_recebida?: number | null
          representante_id?: string | null
          rev?: number
          status?: string | null
          tecidos_enviados?: Json | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "producao_terceirizados_cad_id_fkey"
            columns: ["cad_id"]
            isOneToOne: false
            referencedRelation: "cad"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_categoria_terceirizado_id_fkey"
            columns: ["categoria_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "categorias_terceirizado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_colaborador_id_fkey"
            columns: ["colaborador_id"]
            isOneToOne: false
            referencedRelation: "colaboradores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_mo_linha_id_fkey"
            columns: ["mo_linha_id"]
            isOneToOne: false
            referencedRelation: "modelo_servico_mo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "producao_terceirizados_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produto_acabado_variantes: {
        Row: {
          cor_apelido_id: string | null
          cor_id: string | null
          id: string
          ordem: number
          peso: number
          produto_acabado_id: string
          qtd: number
          tenant_id: string
        }
        Insert: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          id?: string
          ordem: number
          peso?: number
          produto_acabado_id: string
          qtd?: number
          tenant_id: string
        }
        Update: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          id?: string
          ordem?: number
          peso?: number
          produto_acabado_id?: string
          qtd?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_acabado_variantes_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_acabado_variantes_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_acabado_variantes_produto_acabado_id_fkey"
            columns: ["produto_acabado_id"]
            isOneToOne: false
            referencedRelation: "produtos_acabados"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_acabado_variantes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produto_importado_etapas: {
        Row: {
          base: string
          cotacao: number
          data_vencimento: string | null
          id: string
          ordem: number
          percentual: number
          produto_importado_id: string
          rotulo: string | null
          tenant_id: string
        }
        Insert: {
          base: string
          cotacao?: number
          data_vencimento?: string | null
          id?: string
          ordem: number
          percentual?: number
          produto_importado_id: string
          rotulo?: string | null
          tenant_id: string
        }
        Update: {
          base?: string
          cotacao?: number
          data_vencimento?: string | null
          id?: string
          ordem?: number
          percentual?: number
          produto_importado_id?: string
          rotulo?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_importado_etapas_produto_importado_id_fkey"
            columns: ["produto_importado_id"]
            isOneToOne: false
            referencedRelation: "produtos_importados"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_importado_etapas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produto_importado_variantes: {
        Row: {
          cor_apelido_id: string | null
          cor_id: string | null
          id: string
          ordem: number
          peso: number
          produto_importado_id: string
          qtd: number
          tenant_id: string
        }
        Insert: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          id?: string
          ordem: number
          peso?: number
          produto_importado_id: string
          qtd?: number
          tenant_id: string
        }
        Update: {
          cor_apelido_id?: string | null
          cor_id?: string | null
          id?: string
          ordem?: number
          peso?: number
          produto_importado_id?: string
          qtd?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_importado_variantes_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_importado_variantes_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_importado_variantes_produto_importado_id_fkey"
            columns: ["produto_importado_id"]
            isOneToOne: false
            referencedRelation: "produtos_importados"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_importado_variantes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos_acabados: {
        Row: {
          categoria_id: string | null
          colecao_id: string | null
          composicao: string | null
          created_at: string
          desconto_pct: number
          empresa_id: string | null
          foto_url: string | null
          grade_proporcao: Json
          grupo_id: string | null
          id: string
          insumos_total: number
          markup_atacado: number | null
          markup_varejo: number | null
          mix_id: string | null
          modelo_id: string | null
          nome: string
          qtd_total: number
          ref: string | null
          ref_fornecedor: string | null
          representante_id: string | null
          semana: string | null
          subcategoria1_id: string | null
          subcategoria2_id: string | null
          subcolecao: string | null
          tenant_id: string
          updated_at: string
          valor_unitario: number
        }
        Insert: {
          categoria_id?: string | null
          colecao_id?: string | null
          composicao?: string | null
          created_at?: string
          desconto_pct?: number
          empresa_id?: string | null
          foto_url?: string | null
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          insumos_total?: number
          markup_atacado?: number | null
          markup_varejo?: number | null
          mix_id?: string | null
          modelo_id?: string | null
          nome: string
          qtd_total?: number
          ref?: string | null
          ref_fornecedor?: string | null
          representante_id?: string | null
          semana?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tenant_id: string
          updated_at?: string
          valor_unitario?: number
        }
        Update: {
          categoria_id?: string | null
          colecao_id?: string | null
          composicao?: string | null
          created_at?: string
          desconto_pct?: number
          empresa_id?: string | null
          foto_url?: string | null
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          insumos_total?: number
          markup_atacado?: number | null
          markup_varejo?: number | null
          mix_id?: string | null
          modelo_id?: string | null
          nome?: string
          qtd_total?: number
          ref?: string | null
          ref_fornecedor?: string | null
          representante_id?: string | null
          semana?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tenant_id?: string
          updated_at?: string
          valor_unitario?: number
        }
        Relationships: [
          {
            foreignKeyName: "produtos_acabados_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_mix_id_fkey"
            columns: ["mix_id"]
            isOneToOne: false
            referencedRelation: "colecao_mixes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_subcategoria1_id_fkey"
            columns: ["subcategoria1_id"]
            isOneToOne: false
            referencedRelation: "subcategorias1_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_subcategoria2_id_fkey"
            columns: ["subcategoria2_id"]
            isOneToOne: false
            referencedRelation: "subcategorias2_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_acabados_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos_importados: {
        Row: {
          categoria_id: string | null
          colecao_id: string | null
          composicao: string | null
          cotacao_final: number
          cotacao_ref: number
          created_at: string
          data_entrega: string | null
          data_pedido: string | null
          data_prevista: string | null
          desconto_pct: number
          empresa_id: string | null
          foto_url: string | null
          grade_proporcao: Json
          grupo_id: string | null
          id: string
          markup_atacado: number | null
          markup_varejo: number | null
          mix_id: string | null
          modelo_id: string | null
          moeda_compra: string
          moeda_intermediaria: string | null
          nome: string
          peso_kg: number
          qtd_total: number
          ref: string | null
          ref_fornecedor: string | null
          representante_id: string | null
          semana: string | null
          subcategoria1_id: string | null
          subcategoria2_id: string | null
          subcolecao: string | null
          tenant_id: string
          transporte_m2: number
          updated_at: string
          valor_unitario_m1: number
        }
        Insert: {
          categoria_id?: string | null
          colecao_id?: string | null
          composicao?: string | null
          cotacao_final?: number
          cotacao_ref?: number
          created_at?: string
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista?: string | null
          desconto_pct?: number
          empresa_id?: string | null
          foto_url?: string | null
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          markup_atacado?: number | null
          markup_varejo?: number | null
          mix_id?: string | null
          modelo_id?: string | null
          moeda_compra?: string
          moeda_intermediaria?: string | null
          nome: string
          peso_kg?: number
          qtd_total?: number
          ref?: string | null
          ref_fornecedor?: string | null
          representante_id?: string | null
          semana?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tenant_id: string
          transporte_m2?: number
          updated_at?: string
          valor_unitario_m1?: number
        }
        Update: {
          categoria_id?: string | null
          colecao_id?: string | null
          composicao?: string | null
          cotacao_final?: number
          cotacao_ref?: number
          created_at?: string
          data_entrega?: string | null
          data_pedido?: string | null
          data_prevista?: string | null
          desconto_pct?: number
          empresa_id?: string | null
          foto_url?: string | null
          grade_proporcao?: Json
          grupo_id?: string | null
          id?: string
          markup_atacado?: number | null
          markup_varejo?: number | null
          mix_id?: string | null
          modelo_id?: string | null
          moeda_compra?: string
          moeda_intermediaria?: string | null
          nome?: string
          peso_kg?: number
          qtd_total?: number
          ref?: string | null
          ref_fornecedor?: string | null
          representante_id?: string | null
          semana?: string | null
          subcategoria1_id?: string | null
          subcategoria2_id?: string | null
          subcolecao?: string | null
          tenant_id?: string
          transporte_m2?: number
          updated_at?: string
          valor_unitario_m1?: number
        }
        Relationships: [
          {
            foreignKeyName: "produtos_importados_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_colecao_id_fkey"
            columns: ["colecao_id"]
            isOneToOne: false
            referencedRelation: "colecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_mix_id_fkey"
            columns: ["mix_id"]
            isOneToOne: false
            referencedRelation: "colecao_mixes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "modelos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "representantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_subcategoria1_id_fkey"
            columns: ["subcategoria1_id"]
            isOneToOne: false
            referencedRelation: "subcategorias1_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_subcategoria2_id_fkey"
            columns: ["subcategoria2_id"]
            isOneToOne: false
            referencedRelation: "subcategorias2_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_importados_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      representantes: {
        Row: {
          cep: string | null
          cnpj: string | null
          contato: string | null
          created_at: string | null
          email: string | null
          empresa_id: string | null
          id: string
          logradouro: string | null
          municipio: string | null
          nome: string | null
          observacoes: string | null
          razao_social: string | null
          situacao_cadastral: string | null
          telefone: string | null
          tenant_id: string | null
          uf: string | null
        }
        Insert: {
          cep?: string | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          email?: string | null
          empresa_id?: string | null
          id?: string
          logradouro?: string | null
          municipio?: string | null
          nome?: string | null
          observacoes?: string | null
          razao_social?: string | null
          situacao_cadastral?: string | null
          telefone?: string | null
          tenant_id?: string | null
          uf?: string | null
        }
        Update: {
          cep?: string | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          email?: string | null
          empresa_id?: string | null
          id?: string
          logradouro?: string | null
          municipio?: string | null
          nome?: string | null
          observacoes?: string | null
          razao_social?: string | null
          situacao_cadastral?: string | null
          telefone?: string | null
          tenant_id?: string | null
          uf?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "representantes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "representantes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      rolo_counters: {
        Row: {
          seq: number
          tenant_id: string
        }
        Insert: {
          seq?: number
          tenant_id: string
        }
        Update: {
          seq?: number
          tenant_id?: string
        }
        Relationships: []
      }
      subcategorias_aviamento: {
        Row: {
          categoria_aviamento_id: string
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          categoria_aviamento_id: string
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          categoria_aviamento_id?: string
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subcategorias_aviamento_categoria_aviamento_id_fkey"
            columns: ["categoria_aviamento_id"]
            isOneToOne: false
            referencedRelation: "categorias_aviamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subcategorias_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      subcategorias1_produto: {
        Row: {
          categoria_id: string
          created_at: string
          id: string
          nome: string
          sla_oficina: number | null
          tenant_id: string | null
        }
        Insert: {
          categoria_id: string
          created_at?: string
          id?: string
          nome: string
          sla_oficina?: number | null
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string
          created_at?: string
          id?: string
          nome?: string
          sla_oficina?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subcategorias1_produto_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
        ]
      }
      subcategorias2_produto: {
        Row: {
          categoria_id: string
          created_at: string
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          categoria_id: string
          created_at?: string
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          categoria_id?: string
          created_at?: string
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subcategorias2_produto_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produto"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          created_at: string
          favicon_url: string | null
          id: string
          logo_url: string | null
          nome_sistema: string
          singleton: boolean
          subtitulo: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          nome_sistema?: string
          singleton?: boolean
          subtitulo?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          nome_sistema?: string
          singleton?: boolean
          subtitulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      tenant_config: {
        Row: {
          aprovar_custo_auto_por_versao: string
          plan_tecido_oc_bloqueia_lancado: boolean
          campos_editaveis: Json | null
          confeccao_prioridade: Json
          corte_interno: boolean | null
          created_at: string | null
          estoque_critico_aviamento: number | null
          estoque_critico_threshold: number
          etapas_acabamento: Json | null
          explosao_envio_status: string | null
          formato_mes: string | null
          id: string
          kanban_requisitos: Json
          kanban_requisitos_excecoes: Json
          kanban_transicoes: Json
          leadtime: Json | null
          markup_analise_faixa: boolean
          modo_baixa_estoque: string
          modo_oc_rolo: string
          modules: Json
          oficina_interna: boolean | null
          pcp_etapas: Json | null
          ref_exibir_status: string | null
          revenda_campos: Json
          revenda_kanban_colunas: Json
          revenda_kanban_requisitos: Json
          revenda_kanban_transicoes: Json
          status_kanban: Json | null
          tab_labels: Json
          tamanhos_grade: Json | null
          tenant_id: string | null
          timezone: string
          usa_pl: boolean | null
        }
        Insert: {
          aprovar_custo_auto_por_versao?: string
          plan_tecido_oc_bloqueia_lancado?: boolean
          campos_editaveis?: Json | null
          confeccao_prioridade?: Json
          corte_interno?: boolean | null
          created_at?: string | null
          estoque_critico_aviamento?: number | null
          estoque_critico_threshold?: number
          etapas_acabamento?: Json | null
          explosao_envio_status?: string | null
          formato_mes?: string | null
          id?: string
          kanban_requisitos?: Json
          kanban_requisitos_excecoes?: Json
          kanban_transicoes?: Json
          leadtime?: Json | null
          markup_analise_faixa?: boolean
          modo_baixa_estoque?: string
          modo_oc_rolo?: string
          modules?: Json
          oficina_interna?: boolean | null
          pcp_etapas?: Json | null
          ref_exibir_status?: string | null
          revenda_campos?: Json
          revenda_kanban_colunas?: Json
          revenda_kanban_requisitos?: Json
          revenda_kanban_transicoes?: Json
          status_kanban?: Json | null
          tab_labels?: Json
          tamanhos_grade?: Json | null
          tenant_id?: string | null
          timezone?: string
          usa_pl?: boolean | null
        }
        Update: {
          aprovar_custo_auto_por_versao?: string
          plan_tecido_oc_bloqueia_lancado?: boolean
          campos_editaveis?: Json | null
          confeccao_prioridade?: Json
          corte_interno?: boolean | null
          created_at?: string | null
          estoque_critico_aviamento?: number | null
          estoque_critico_threshold?: number
          etapas_acabamento?: Json | null
          explosao_envio_status?: string | null
          formato_mes?: string | null
          id?: string
          kanban_requisitos?: Json
          kanban_requisitos_excecoes?: Json
          kanban_transicoes?: Json
          leadtime?: Json | null
          markup_analise_faixa?: boolean
          modo_baixa_estoque?: string
          modo_oc_rolo?: string
          modules?: Json
          oficina_interna?: boolean | null
          pcp_etapas?: Json | null
          ref_exibir_status?: string | null
          revenda_campos?: Json
          revenda_kanban_colunas?: Json
          revenda_kanban_requisitos?: Json
          revenda_kanban_transicoes?: Json
          status_kanban?: Json | null
          tab_labels?: Json
          tamanhos_grade?: Json | null
          tenant_id?: string | null
          timezone?: string
          usa_pl?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_config_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          ativo: boolean | null
          cnpj: string | null
          contato: string | null
          created_at: string | null
          id: string
          logo_url: string | null
          nome: string
        }
        Insert: {
          ativo?: boolean | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          nome: string
        }
        Update: {
          ativo?: boolean | null
          cnpj?: string | null
          contato?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          nome?: string
        }
        Relationships: []
      }
      tipos_colaborador: {
        Row: {
          categoria_terceirizado_id: string | null
          created_at: string | null
          id: string
          nome: string
          tenant_id: string | null
        }
        Insert: {
          categoria_terceirizado_id?: string | null
          created_at?: string | null
          id?: string
          nome: string
          tenant_id?: string | null
        }
        Update: {
          categoria_terceirizado_id?: string | null
          created_at?: string | null
          id?: string
          nome?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tipos_colaborador_categoria_terceirizado_id_fkey"
            columns: ["categoria_terceirizado_id"]
            isOneToOne: false
            referencedRelation: "categorias_terceirizado"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipos_colaborador_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tipos_insumo: {
        Row: {
          created_at: string
          id: string
          nome: string
          protegido: boolean
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          protegido?: boolean
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          protegido?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tipos_insumo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          created_at: string | null
          id: string
          pagina: string
          pode_editar: boolean | null
          pode_ver: boolean | null
          tenant_id: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          pagina: string
          pode_editar?: boolean | null
          pode_ver?: boolean | null
          tenant_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          pagina?: string
          pode_editar?: boolean | null
          pode_ver?: boolean | null
          tenant_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_permissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_ui_prefs: {
        Row: {
          id: string
          pref_key: string
          scope: string
          tenant_id: string | null
          updated_at: string | null
          user_id: string
          value: Json
        }
        Insert: {
          id?: string
          pref_key: string
          scope: string
          tenant_id?: string | null
          updated_at?: string | null
          user_id: string
          value: Json
        }
        Update: {
          id?: string
          pref_key?: string
          scope?: string
          tenant_id?: string | null
          updated_at?: string | null
          user_id?: string
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: "user_ui_prefs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_ui_prefs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          ativo: boolean | null
          created_at: string | null
          email: string
          id: string
          nome: string
          papel_id: string | null
          role: string
          tenant_id: string | null
        }
        Insert: {
          ativo?: boolean | null
          created_at?: string | null
          email: string
          id: string
          nome: string
          papel_id?: string | null
          role?: string
          tenant_id?: string | null
        }
        Update: {
          ativo?: boolean | null
          created_at?: string | null
          email?: string
          id?: string
          nome?: string
          papel_id?: string | null
          role?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_papel_id_fkey"
            columns: ["papel_id"]
            isOneToOne: false
            referencedRelation: "papeis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "users_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      variantes_aviamento: {
        Row: {
          aviamento_id: string | null
          codigo_variante: string | null
          cor_apelido_id: string | null
          cor_id: string | null
          created_at: string | null
          foto_url: string | null
          historico_precos: Json
          id: string
          nome_variante: string | null
          preco: number | null
          tenant_id: string | null
        }
        Insert: {
          aviamento_id?: string | null
          codigo_variante?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          foto_url?: string | null
          historico_precos?: Json
          id?: string
          nome_variante?: string | null
          preco?: number | null
          tenant_id?: string | null
        }
        Update: {
          aviamento_id?: string | null
          codigo_variante?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          foto_url?: string | null
          historico_precos?: Json
          id?: string
          nome_variante?: string | null
          preco?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "variantes_aviamento_aviamento_id_fkey"
            columns: ["aviamento_id"]
            isOneToOne: false
            referencedRelation: "aviamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_aviamento_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_aviamento_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_aviamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      variantes_etiqueta: {
        Row: {
          cor_id: string | null
          created_at: string
          etiqueta_id: string
          id: string
          preco: number | null
          tamanho: string | null
          tenant_id: string | null
          updated_at: string
        }
        Insert: {
          cor_id?: string | null
          created_at?: string
          etiqueta_id: string
          id?: string
          preco?: number | null
          tamanho?: string | null
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          cor_id?: string | null
          created_at?: string
          etiqueta_id?: string
          id?: string
          preco?: number | null
          tamanho?: string | null
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "variantes_etiqueta_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_etiqueta_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_etiqueta_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      variantes_tecido: {
        Row: {
          artigo_id: string | null
          codigo_variante: string | null
          cor_apelido_id: string | null
          cor_id: string | null
          created_at: string | null
          enderecos: Json
          foto_url: string | null
          historico_precos: Json
          id: string
          nome_variante: string | null
          prateleira: string | null
          preco: number | null
          rua: string | null
          tenant_id: string | null
        }
        Insert: {
          artigo_id?: string | null
          codigo_variante?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          enderecos?: Json
          foto_url?: string | null
          historico_precos?: Json
          id?: string
          nome_variante?: string | null
          prateleira?: string | null
          preco?: number | null
          rua?: string | null
          tenant_id?: string | null
        }
        Update: {
          artigo_id?: string | null
          codigo_variante?: string | null
          cor_apelido_id?: string | null
          cor_id?: string | null
          created_at?: string | null
          enderecos?: Json
          foto_url?: string | null
          historico_precos?: Json
          id?: string
          nome_variante?: string | null
          prateleira?: string | null
          preco?: number | null
          rua?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "variantes_tecido_artigo_id_fkey"
            columns: ["artigo_id"]
            isOneToOne: false
            referencedRelation: "artigos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_tecido_cor_apelido_id_fkey"
            columns: ["cor_apelido_id"]
            isOneToOne: false
            referencedRelation: "cores_apelido"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_tecido_cor_id_fkey"
            columns: ["cor_id"]
            isOneToOne: false
            referencedRelation: "cores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variantes_tecido_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _ajustar_rolo_core: {
        Args: { _nova_qtd: number; _rolo_id: string }
        Returns: undefined
      }
      _aplicar_plan_tecido_grade_core: {
        Args: { _slot_id: string; _variantes: Json }
        Returns: Json
      }
      _aplicar_produto_ao_modelo_core: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _aplicar_reais_do_grade_detalhe: {
        Args: { _cad_id: string; _fonte: string }
        Returns: undefined
      }
      _aplicar_resolucao_alerta_tecido_core: {
        Args: {
          _acao: string
          _item_id: string
          _rep_artigo_id?: string
          _rep_metragem?: number
          _rep_variante_id?: string
        }
        Returns: undefined
      }
      _aplicar_sim_no_modelo_core: {
        Args: {
          _grade: Json
          _modelo_id: string
          _oc_id: string
          _variantes: Json
        }
        Returns: undefined
      }
      _aprovar_servico_mo_core: {
        Args: {
          _aprovado: boolean
          _categoria_terceirizado_id: string
          _modelo_id: string
          _motivo: string
        }
        Returns: undefined
      }
      _avaliar_condicoes_kanban_core: {
        Args: { _ids: string[]; _tenant: string }
        Returns: Json
      }
      _aviamento_sigla: { Args: { _nome: string }; Returns: string }
      _baixar_estoque_tecido_corte_core: {
        Args: { _cad_id: string }
        Returns: Json
      }
      _cancelar_rolo_core: { Args: { _rolo_id: string }; Returns: undefined }
      _categoria_eh_confeccao: { Args: { _nome: string }; Returns: boolean }
      _categoria_eh_pl: { Args: { _nome: string }; Returns: boolean }
      _cq_liberado: { Args: { _cad_id: string }; Returns: boolean }
      _criar_card_produto_acabado_core: {
        Args: { _produto_id: string }
        Returns: string
      }
      _criar_card_produto_importado_core: {
        Args: { _produto_id: string }
        Returns: string
      }
      _criar_cards_produto_acabado_lote_core: {
        Args: { _produto_ids: string[] }
        Returns: Json
      }
      _criar_cards_produto_importado_lote_core: {
        Args: { _produto_ids: string[] }
        Returns: Json
      }
      _criar_rolo_core: {
        Args: {
          _artigo_id: string
          _codigo: string
          _origem_item_id?: string
          _prateleira?: string
          _rua?: string
          _variantes: Json
        }
        Returns: string
      }
      _custo_unitario_modelos_core: { Args: { _ids: string[] }; Returns: Json }
      _dashboard_colecao_core: {
        Args: {
          p_colecao?: string
          p_estilista?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      _dashboard_custos_core: {
        Args: {
          p_categoria?: string
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      _dashboard_estoque_core: { Args: never; Returns: Json }
      _dashboard_estoque_parado_core: { Args: never; Returns: Json }
      _dashboard_financeiro_core: {
        Args: { p_fim?: string; p_inicio?: string }
        Returns: Json
      }
      _dashboard_leadtime_core: { Args: never; Returns: Json }
      _dashboard_leadtime_itens_core: {
        Args: { p_colecao?: string; p_semana?: string; p_subcolecao?: string }
        Returns: Json
      }
      _dashboard_producao_core: {
        Args: {
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      _dashboard_producao_servicos_core: {
        Args: {
          p_categoria?: string
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      _desmarcar_cq_core: { Args: { _cad_id: string }; Returns: Json }
      _desmarcar_cq_pos_core: { Args: { _cad_id: string }; Returns: Json }
      _desmarcar_recebimento_oc_core: {
        Args: { _oc_id: string; _tipo: string }
        Returns: undefined
      }
      _enviar_modelo_para_cad_core: {
        Args: {
          _ficha_medida_url?: string
          _modelo_id: string
          _observacoes_tecnicas?: string
        }
        Returns: string
      }
      _estoque_aviamento_core: {
        Args: { _tenant: string }
        Returns: {
          apelido: string
          baixa: number
          categoria: string
          categoria_id: string
          cor: string
          fisico: number
          fornecedor: string
          fornecedor_id: string
          id: string
          nome: string
          prev_receb: number
          previsto: number
          recebido: number
          reservado: number
          variante_codigo: string
          variante_id: string
          variante_nome: string
        }[]
      }
      _estoque_etiqueta_core: {
        Args: { _tenant: string }
        Returns: {
          baixa: number
          cor_nome: string
          etiqueta_id: string
          etiqueta_nome: string
          fisico: number
          prev_receb: number
          recebido: number
          tamanho: string
          variante_id: string
        }[]
      }
      _estoque_p_acabado_core: { Args: { _tenant: string }; Returns: Json }
      _estoque_p_importado_core: { Args: { _tenant: string }; Returns: Json }
      _estoque_tecido_core: {
        Args: { _tenant: string }
        Returns: {
          artigo_id: string
          baixa: number
          fisico: number
          prev_receb_m: number
          previsto: number
          recebido_m: number
          reservado: number
          variante_tecido_id: string
        }[]
      }
      _excluir_oc_importado_core: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      _excluir_oc_p_acabado_core: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      _excluir_oc_tecido_core: { Args: { _oc_id: string }; Returns: undefined }
      _excluir_produto_acabado_core: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _excluir_produto_importado_core: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _excluir_rolo_core: { Args: { _rolo_id: string }; Returns: undefined }
      _explosao_envio_gate: {
        Args: { _status: string; _tenant: string }
        Returns: Record<string, unknown>
      }
      _gerar_parcelas_importado: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      _gerar_rolos_recebimento_core: {
        Args: { _oc_id: string; _rolos: Json }
        Returns: number
      }
      _grade_soma_pares: {
        Args: { _complementa_ids: string[]; _modelo_id: string }
        Returns: number
      }
      _grupo_eh_acessorio: { Args: { _grupo_id: string }; Returns: boolean }
      _imp_custo_landed: { Args: { _produto_id: string }; Returns: number }
      _imp_etapas_brl_oc: {
        Args: { _oc_id: string }
        Returns: {
          base: string
          data_vencimento: string
          ordem: number
          rotulo: string
          valor_brl: number
        }[]
      }
      _imp_recalcular_landed_real_oc: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      _imp_recomputar_precos_modelo: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _kanban_regredir_modelo: {
        Args: { _modelo_id: string }
        Returns: undefined
      }
      _kanban_resolve_key: { Args: { _label_or_key: string }; Returns: string }
      _kanban_slug: { Args: { _s: string }; Returns: string }
      _kanban_status_rows: {
        Args: { _tenant: string }
        Returns: {
          key: string
          lbl: string
          ord: number
        }[]
      }
      _limpar_produto_acabado_core: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _limpar_produto_importado_core: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _mo_liberada: { Args: { _modelo_id: string }; Returns: boolean }
      _modelo_bom_snapshot: {
        Args: { _modelo_id: string; _origem?: string }
        Returns: undefined
      }
      _modelo_mo_resumo_core: { Args: { _ids: string[] }; Returns: Json }
      _modelo_no_periodo: {
        Args: {
          p_ano_id: string
          p_fim: string
          p_inicio: string
          p_mes_id: string
        }
        Returns: boolean
      }
      _modelo_ref_next_num: { Args: { _tenant: string }; Returns: number }
      _modelo_ref_sigla: {
        Args: { _cat: string; _grupo: string; _sub: string }
        Returns: string
      }
      _modelos_mo_a_aprovar_count_core: { Args: never; Returns: number }
      _norm3: { Args: { _s: string }; Returns: string }
      _otb_colecao_totais: {
        Args: { _tenant: string }
        Returns: {
          colecao_id: string
          nome: string
          realizado: number
          tipo: string
          total: number
        }[]
      }
      _otb_orcamento_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: Json
      }
      _pa_grade_pedida_only: { Args: { _grade: Json }; Returns: Json }
      _pa_grade_variante: {
        Args: { _grade_proporcao: Json; _grupo_id: string; _qtd: number }
        Returns: Json
      }
      _pa_recomputar_precos_modelo: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      _papel_tenant_autorizado: {
        Args: { _tenant_id: string }
        Returns: string
      }
      _perm_efetiva: {
        Args: { _user_id: string }
        Returns: {
          pagina: string
          pode_editar: boolean
          pode_ver: boolean
        }[]
      }
      _plan_tecido_aplicar_ao_modelo_core: {
        Args: {
          _confirmar_sobrescrita?: boolean
          _materiais: Json
          _slot_id: string
        }
        Returns: string
      }
      _plan_tecido_arvore_core: { Args: { _colecao_id: string }; Returns: Json }
      _plan_tecido_cobertura_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: {
          coberto_m: number
          variante_tecido_id: string
        }[]
      }
      _plan_tecido_cobertura_ocs_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: {
          coberto_m: number
          numero_pedido: string
          oc_tecido_id: string
          status: string
          variante_tecido_id: string
        }[]
      }
      _plan_tecido_criar_card_core: {
        Args: { _colecao_id: string; _slot: Json; _tenant: string }
        Returns: string
      }
      _plan_tecido_criar_cards_core: {
        Args: { _colecao_id: string; _slots: Json; _tenant: string }
        Returns: Json
      }
      _plan_tecido_desfazer_pedido_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: number
      }
      _plan_tecido_estoque_core: {
        Args: { _tenant: string; _variante_ids: string[] }
        Returns: {
          a_receber: number
          fisico: number
          previsto: number
          reservado: number
          variante_tecido_id: string
        }[]
      }
      _plan_tecido_fases_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: Json
      }
      _plan_tecido_fazer_pedido_core: {
        Args: {
          _colecao_id: string
          _pedidos: Json
          _slot_ids?: string[]
          _tenant: string
        }
        Returns: Json
      }
      _plan_tecido_gravar_bom_core: {
        Args: { _materiais: Json; _modelo: string }
        Returns: undefined
      }
      _plan_tecido_nec_variante_core: {
        Args: { _colecao_id: string; _slot_ids?: string[]; _tenant: string }
        Returns: {
          artigo_id: string
          nec_m: number
          variante_tecido_id: string
        }[]
      }
      _plan_tecido_previa_pedido_core: {
        Args: { _colecao_id: string; _slot_ids?: string[]; _tenant: string }
        Returns: Json
      }
      _plan_tecido_set_oc_aplicada_core: {
        Args: { _colecao_id: string; _oc_ids: string[]; _tenant: string }
        Returns: number
      }
      _plan_tecido_set_paleta_core: {
        Args: { _colecao_id: string; _itens: Json; _tenant: string }
        Returns: number
      }
      _plan_tecido_set_referencia_core: {
        Args: { _modelo_id: string; _paths: string[]; _tenant: string }
        Returns: undefined
      }
      _plan_tecido_set_slot_oc_core: {
        Args: {
          _colecao_id: string
          _oc_ids: string[]
          _slot_id: string
          _tenant: string
        }
        Returns: number
      }
      _plan_tecido_situacao_ocs_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: {
          artigo_id: string
          artigo_nome: string
          comprometida_m: number
          data_pedido: string
          entregue_m: number
          numero: string
          oc_tecido_id: string
          pedida_m: number
          status: string
          usada_m: number
          variante_label: string
          variante_tecido_id: string
        }[]
      }
      _plan_tecido_snapshot: { Args: { _plan_id: string }; Returns: undefined }
      _plan_tecido_status_pedidos_core: {
        Args: { _tenant: string }
        Returns: {
          colecao_id: string
          status: string
        }[]
      }
      _plan_tecido_vinculos_modelo_core: {
        Args: { _colecao_id: string; _tenant: string }
        Returns: {
          modelo_id: string
          numero_pedido: string
          oc_tecido_id: string
          tecidos: string
        }[]
      }
      _poda_variantes_cad: {
        Args: { _cad_id: string; _modelo_id: string }
        Returns: undefined
      }
      _pode_ver_custos: { Args: never; Returns: boolean }
      _preco_tecido_por_metro: {
        Args: {
          _artigo_id: string
          _modelo_id: string
          _numero: number
          _tipo: string
        }
        Returns: number
      }
      _produto_acabado_ref_next: { Args: { _tenant: string }; Returns: number }
      _produto_importado_ref_next: {
        Args: { _tenant: string }
        Returns: number
      }
      _ranking_oficinas_core: {
        Args: { p_categoria_produto?: string }
        Returns: Json
      }
      _ranking_servicos_core: { Args: { p_categoria?: string }; Returns: Json }
      _reabrir_rolo_core: { Args: { _rolo_id: string }; Returns: undefined }
      _recalcular_parcelas_core: {
        Args: { _oc_id: string; _tipo: string }
        Returns: Json
      }
      _receber_oc_importado_core: {
        Args: { _dados: Json; _grade: Json; _oc_id: string }
        Returns: Json
      }
      _receber_oc_p_acabado_core: {
        Args: { _dados: Json; _grade: Json; _oc_id: string }
        Returns: Json
      }
      _receber_reposicao_troca_core: {
        Args: { _data: string; _metragem: number; _original_item_id: string }
        Returns: undefined
      }
      _ref_exibir_gate: {
        Args: { _status: string; _tenant: string }
        Returns: boolean
      }
      _ref_norm: { Args: { _s: string }; Returns: string }
      _remover_metragem_oc_core: {
        Args: {
          _metragem: number
          _motivo?: string
          _oc_tecido_item_id: string
        }
        Returns: string
      }
      _replicar_cards_plan_tecido_core: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _modelo_ids: string[]
          _rev_base: number
          _tenant: string
        }
        Returns: Json
      }
      _replicar_produtos_acabados_core: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _produto_ids: string[]
          _tenant: string
        }
        Returns: Json
      }
      _replicar_produtos_importados_core: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _produto_ids: string[]
          _tenant: string
        }
        Returns: Json
      }
      _resolver_fonte_confeccao: { Args: { _cad_id: string }; Returns: string }
      _reverter_ajuste_estoque_core: {
        Args: { _baixa_id: string }
        Returns: undefined
      }
      _reverter_corte_tecido_core: {
        Args: { _cad_id: string }
        Returns: undefined
      }
      _reverter_rolos_oc_core: { Args: { _oc_id: string }; Returns: number }
      _rolo_em_uso: { Args: { _rolo_id: string }; Returns: boolean }
      _salvar_cad_completo_core: {
        Args: {
          _aviamentos: Json
          _data_previsao_corte: string
          _etiquetas: Json
          _grades: Json
          _modelo_id: string
          _observacoes_molde: string
          _proporcoes: Json
          _tecidos: Json
        }
        Returns: string
      }
      _salvar_cq_core: {
        Args: {
          _cad_id: string
          _confirmar?: boolean
          _cq: Json
          _reais: Json
          _rev_base?: Json
          _variantes: Json
        }
        Returns: Json
      }
      _salvar_cq_pos_core: {
        Args: {
          _cad_id: string
          _confirmar?: boolean
          _cq_pos: Json
          _itens: Json
        }
        Returns: Json
      }
      _salvar_direcionamento_core: {
        Args: {
          _cad_id: string
          _confirmar: boolean
          _rows: Json
          _strict: boolean
        }
        Returns: undefined
      }
      _salvar_grade_revenda_core: {
        Args: { _grades: Json; _modelo_id: string; _rev_base?: number }
        Returns: undefined
      }
      _salvar_markups_produto_acabado_core: {
        Args: {
          _markup_atacado: number
          _markup_varejo: number
          _produto_id: string
        }
        Returns: undefined
      }
      _salvar_modelo_bom_core: {
        Args: {
          _aviamentos: Json
          _grades: Json
          _modelo_id: string
          _rev_base?: number
          _tecidos: Json
        }
        Returns: undefined
      }
      _salvar_modelo_servico_mo_core: {
        Args: { _linhas: Json; _modelo_id: string }
        Returns: undefined
      }
      _salvar_oc_aviamento_core: {
        Args: { _itens: Json; _oc: Json; _oc_id: string }
        Returns: string
      }
      _salvar_oc_importado_core: {
        Args: { _dados: Json; _etapas: Json; _grade: Json; _id: string }
        Returns: string
      }
      _salvar_oc_p_acabado_core: {
        Args: { _dados: Json; _grade: Json; _id: string }
        Returns: string
      }
      _salvar_oc_tecido_core: {
        Args: { _itens: Json; _oc: Json; _oc_id: string; _rev_base?: number }
        Returns: string
      }
      _salvar_plan_tecido_core: {
        Args: { _arvore: Json; _colecao_id: string; _rev_base?: number }
        Returns: string
      }
      _salvar_produto_acabado_core: {
        Args: { _dados: Json; _id: string; _variantes: Json }
        Returns: string
      }
      _salvar_produto_importado_core: {
        Args: { _dados: Json; _etapas: Json; _id: string; _variantes: Json }
        Returns: string
      }
      _seed_tenant_defaults: { Args: { _tid: string }; Returns: undefined }
      _split_maior_resto: {
        Args: { _pesos: Json; _total: number }
        Returns: Json
      }
      _trocar_rolo_core: {
        Args: { _nova_metragem?: number; _rolo_id: string }
        Returns: string
      }
      _variante_aviamento_em_uso: {
        Args: { _variante_id: string }
        Returns: number
      }
      _vincular_oc_p_acabado_core: {
        Args: { _oc_id: string; _produto_id: string }
        Returns: undefined
      }
      _voltar_cq_para_servico_core: {
        Args: { _cad_id: string }
        Returns: undefined
      }
      _wipe_tenant_core: {
        Args: { _full: boolean; _tid: string }
        Returns: undefined
      }
      ajustar_rolo: {
        Args: { _nova_qtd: number; _rolo_id: string }
        Returns: undefined
      }
      ajustes_estoque_lista: { Args: never; Returns: Json }
      aplicar_plan_tecido_grade: {
        Args: { _slot_id: string; _variantes: Json }
        Returns: Json
      }
      aplicar_produto_ao_modelo: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      aplicar_resolucao_alerta_tecido: {
        Args: {
          _acao: string
          _item_id: string
          _rep_artigo_id?: string
          _rep_metragem?: number
          _rep_variante_id?: string
        }
        Returns: undefined
      }
      aplicar_simulacao: {
        Args: { _simulacao_id: string; _unidade_id: string }
        Returns: Json
      }
      aplicar_simulacao_modelo: {
        Args: {
          _grade: Json
          _modelo_id: string
          _oc_id: string
          _variantes: Json
        }
        Returns: undefined
      }
      aprovar_servico_mo: {
        Args: {
          _aprovado: boolean
          _categoria_terceirizado_id: string
          _modelo_id: string
          _motivo: string
        }
        Returns: undefined
      }
      audit_resolver_referencias: { Args: { _pares: Json }; Returns: Json }
      avaliar_condicoes_kanban: { Args: { _ids: string[] }; Returns: Json }
      baixar_estoque_tecido_corte: { Args: { _cad_id: string }; Returns: Json }
      baixar_os: {
        Args: { _os_id: string; _tipo: string; _utilizado: Json }
        Returns: undefined
      }
      cancelar_rolo: { Args: { _rolo_id: string }; Returns: undefined }
      confirmar_direcionamento: {
        Args: { _cad_id: string; _rows: Json }
        Returns: undefined
      }
      conjunto_adicionar: {
        Args: { _add_id: string; _modelo_id: string }
        Returns: string
      }
      conjunto_remover: { Args: { _modelo_id: string }; Returns: undefined }
      consumo_por_oc: { Args: never; Returns: Json }
      cq_oficina_servico: { Args: { _cad_id: string }; Returns: Json }
      cq_set_oficina_desconto_multa: {
        Args: { _cad_id: string; _desconto: number; _multa: number }
        Returns: undefined
      }
      criar_card_produto_acabado: {
        Args: { _produto_id: string }
        Returns: string
      }
      criar_card_produto_importado: {
        Args: { _produto_id: string }
        Returns: string
      }
      criar_card_simulacao: {
        Args: {
          _categoria_id: string
          _colecao_id: string
          _grade: Json
          _linha_id: string
          _oc_id: string
          _semana: string
          _subcolecao_id: string
          _variantes: Json
        }
        Returns: string
      }
      criar_cards_produto_acabado: {
        Args: { _produto_ids: string[] }
        Returns: Json
      }
      criar_cards_produto_importado: {
        Args: { _produto_ids: string[] }
        Returns: Json
      }
      criar_rolo: {
        Args: {
          _artigo_id: string
          _codigo: string
          _origem_item_id?: string
          _prateleira?: string
          _rua?: string
          _variantes: Json
        }
        Returns: string
      }
      custo_real_total_variantes: { Args: { _ids: string[] }; Returns: Json }
      custo_unitario_modelos: { Args: { _ids: string[] }; Returns: Json }
      dashboard_colecao: {
        Args: {
          p_colecao?: string
          p_estilista?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      dashboard_custos: {
        Args: {
          p_categoria?: string
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      dashboard_estoque: { Args: never; Returns: Json }
      dashboard_estoque_parado: { Args: never; Returns: Json }
      dashboard_financeiro: {
        Args: { p_fim?: string; p_inicio?: string }
        Returns: Json
      }
      dashboard_leadtime: { Args: never; Returns: Json }
      dashboard_leadtime_itens: {
        Args: { p_colecao?: string; p_semana?: string; p_subcolecao?: string }
        Returns: Json
      }
      dashboard_producao: {
        Args: {
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      dashboard_producao_servicos: {
        Args: {
          p_categoria?: string
          p_colecao?: string
          p_fim?: string
          p_inicio?: string
          p_linha?: string
        }
        Returns: Json
      }
      definir_papel_usuario: {
        Args: { _papel_id: string; _tenant_id: string; _user_id: string }
        Returns: undefined
      }
      desmarcar_cq: { Args: { _cad_id: string }; Returns: Json }
      desmarcar_cq_pos: { Args: { _cad_id: string }; Returns: Json }
      desmarcar_os: {
        Args: { _os_id: string; _tipo: string }
        Returns: undefined
      }
      desmarcar_recebimento_oc: {
        Args: { _oc_id: string; _tipo: string }
        Returns: undefined
      }
      desmarcar_recebimento_oc_etiqueta: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      detalhe_estoque_variante: {
        Args: { _variante_id: string }
        Returns: Json
      }
      enderecos_tecido: {
        Args: never
        Returns: {
          endereco_id: string
          origem: string
          origem_label: string
          prateleira: string
          rolo_id: string
          rua: string
          variante_tecido_id: string
        }[]
      }
      enviar_modelo_para_cad: {
        Args: {
          _ficha_medida_url?: string
          _modelo_id: string
          _observacoes_tecnicas?: string
        }
        Returns: string
      }
      estoque_aviamento: {
        Args: never
        Returns: {
          apelido: string
          baixa: number
          categoria: string
          categoria_id: string
          cor: string
          fisico: number
          fornecedor: string
          fornecedor_id: string
          id: string
          nome: string
          prev_receb: number
          previsto: number
          recebido: number
          reservado: number
          variante_codigo: string
          variante_id: string
          variante_nome: string
        }[]
      }
      estoque_etiqueta: {
        Args: never
        Returns: {
          baixa: number
          cor_nome: string
          etiqueta_id: string
          etiqueta_nome: string
          fisico: number
          prev_receb: number
          recebido: number
          tamanho: string
          variante_id: string
        }[]
      }
      estoque_p_acabado: { Args: never; Returns: Json }
      estoque_p_importado: { Args: never; Returns: Json }
      estoque_tecido: {
        Args: never
        Returns: {
          artigo_id: string
          baixa: number
          fisico: number
          prev_receb_m: number
          previsto: number
          recebido_m: number
          reservado: number
          variante_tecido_id: string
        }[]
      }
      estoque_tecido_por_artigo: { Args: never; Returns: Json }
      excluir_cad: { Args: { _cad_id: string }; Returns: undefined }
      excluir_colecao_mix: { Args: { _id: string }; Returns: undefined }
      excluir_loja: { Args: { _tenant_id: string }; Returns: undefined }
      excluir_loja_direcionamento: {
        Args: { _loja_id: string }
        Returns: undefined
      }
      excluir_mix_padrao: { Args: { _id: string }; Returns: undefined }
      excluir_oc_importado: { Args: { _oc_id: string }; Returns: undefined }
      excluir_oc_p_acabado: { Args: { _oc_id: string }; Returns: undefined }
      excluir_oc_tecido: { Args: { _oc_id: string }; Returns: undefined }
      excluir_papel: {
        Args: { _id: string; _tenant_id: string }
        Returns: undefined
      }
      excluir_produto_acabado: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      excluir_produto_importado: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      excluir_rolo: { Args: { _rolo_id: string }; Returns: undefined }
      excluir_simulacao: { Args: { _id: string }; Returns: undefined }
      excluir_tecido: { Args: { _artigo_id: string }; Returns: Json }
      excluir_variante_aviamento: {
        Args: { _variante_id: string }
        Returns: Json
      }
      excluir_variante_tecido: { Args: { _variante_id: string }; Returns: Json }
      forcar_logout: { Args: { _user_id: string }; Returns: undefined }
      gerar_rolos_recebimento: {
        Args: { _oc_id: string; _rolos: Json }
        Returns: number
      }
      get_user_tenant_id: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_super_admin: { Args: never; Returns: boolean }
      is_tenant_admin: { Args: never; Returns: boolean }
      lancar_modelo: {
        Args: { _data_lancamento: string; _modelo_id: string; _send?: boolean }
        Returns: undefined
      }
      limpar_produto_acabado: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      limpar_produto_importado: {
        Args: { _produto_id: string }
        Returns: undefined
      }
      marcar_etapa_verificada: {
        Args: { _etapa: string; _modelo_id: string }
        Returns: undefined
      }
      marcar_revisao_pendente: {
        Args: { _etapas: string[]; _modelo_id: string }
        Returns: undefined
      }
      marcar_revisao_por_mudanca: {
        Args: {
          _aviamentos: boolean
          _consumo: boolean
          _grade: boolean
          _modelo_id: string
        }
        Returns: Json
      }
      meu_tenant_ativo: { Args: never; Returns: boolean }
      minhas_permissoes_efetivas: {
        Args: never
        Returns: {
          pagina: string
          pode_editar: boolean
          pode_ver: boolean
        }[]
      }
      modelo_etapas_afetadas: { Args: { _modelo_id: string }; Returns: Json }
      modelo_mo_resumo: { Args: { _ids: string[] }; Returns: Json }
      modelos_mo_a_aprovar_count: { Args: never; Returns: number }
      ocs_disponiveis_variante: {
        Args: { _modelo_id?: string; _variante_id: string }
        Returns: Json
      }
      ocs_para_rolo: { Args: never; Returns: Json }
      otb_atribuir_card: {
        Args: { _modelo_id: string; _semana: string; _subcolecao_id: string }
        Returns: undefined
      }
      otb_confirmar: { Args: { _colecao_id: string }; Returns: Json }
      otb_confirmar_pv: { Args: { _colecao_id: string }; Returns: Json }
      otb_desconfirmar: { Args: { _colecao_id: string }; Returns: Json }
      otb_excluir_colecao: { Args: { _colecao_id: string }; Returns: undefined }
      otb_importar_colecoes: { Args: never; Returns: Json }
      otb_orcamento: { Args: { _colecao_id?: string }; Returns: Json }
      otb_salvar_colecao: { Args: { _payload: Json }; Returns: string }
      peca_teste_mini_estoque: { Args: { _modelo_id: string }; Returns: Json }
      peca_teste_modelo: { Args: { _modelo_id: string }; Returns: Json }
      peca_teste_quadro: { Args: never; Returns: Json }
      plan_tecido_aplicar_ao_modelo: {
        Args: {
          _confirmar_sobrescrita?: boolean
          _materiais: Json
          _slot_id: string
        }
        Returns: string
      }
      plan_tecido_arvore: { Args: { _colecao_id: string }; Returns: Json }
      plan_tecido_cobertura: {
        Args: { _colecao_id: string }
        Returns: {
          coberto_m: number
          variante_tecido_id: string
        }[]
      }
      plan_tecido_cobertura_ocs: {
        Args: { _colecao_id: string }
        Returns: {
          coberto_m: number
          numero_pedido: string
          oc_tecido_id: string
          status: string
          variante_tecido_id: string
        }[]
      }
      plan_tecido_criar_card: {
        Args: { _colecao_id: string; _slot: Json }
        Returns: string
      }
      plan_tecido_criar_cards: {
        Args: { _colecao_id: string; _slots: Json }
        Returns: Json
      }
      plan_tecido_desfazer_pedido: {
        Args: { _colecao_id: string }
        Returns: number
      }
      plan_tecido_estoque: {
        Args: { _variante_ids: string[] }
        Returns: {
          a_receber: number
          fisico: number
          previsto: number
          reservado: number
          variante_tecido_id: string
        }[]
      }
      plan_tecido_fases: { Args: { _colecao_id: string }; Returns: Json }
      plan_tecido_fazer_pedido: {
        Args: { _colecao_id: string; _pedidos: Json; _slot_ids?: string[] }
        Returns: Json
      }
      plan_tecido_previa_pedido: {
        Args: { _colecao_id: string; _slot_ids?: string[] }
        Returns: Json
      }
      plan_tecido_set_oc_aplicada: {
        Args: { _colecao_id: string; _oc_ids: string[] }
        Returns: number
      }
      plan_tecido_set_paleta: {
        Args: { _colecao_id: string; _itens: Json }
        Returns: number
      }
      plan_tecido_set_referencia: {
        Args: { _modelo_id: string; _paths: string[] }
        Returns: undefined
      }
      plan_tecido_set_slot_oc: {
        Args: { _colecao_id: string; _oc_ids: string[]; _slot_id: string }
        Returns: number
      }
      plan_tecido_situacao_ocs: {
        Args: { _colecao_id: string }
        Returns: {
          artigo_id: string
          artigo_nome: string
          comprometida_m: number
          data_pedido: string
          entregue_m: number
          numero: string
          oc_tecido_id: string
          pedida_m: number
          status: string
          usada_m: number
          variante_label: string
          variante_tecido_id: string
        }[]
      }
      plan_tecido_status_pedidos: {
        Args: never
        Returns: {
          colecao_id: string
          status: string
        }[]
      }
      plan_tecido_vinculos_modelo: {
        Args: { _colecao_id: string }
        Returns: {
          modelo_id: string
          numero_pedido: string
          oc_tecido_id: string
          tecidos: string
        }[]
      }
      precos_tecido_congelado: { Args: { _modelo_id: string }; Returns: Json }
      prova_comentar: {
        Args: { _modelo_id: string; _parent_id?: string; _texto: string }
        Returns: string
      }
      prova_excluir: { Args: { _id: string }; Returns: undefined }
      prova_resolver: {
        Args: { _id: string; _resolvido: boolean }
        Returns: undefined
      }
      proximo_codigo_rolo: { Args: { _artigo_id?: string }; Returns: string }
      proximo_numero_oc: {
        Args: { _fornecedor_id: string; _material_id: string; _tipo: string }
        Returns: string
      }
      ranking_oficinas: {
        Args: { p_categoria_produto?: string }
        Returns: Json
      }
      ranking_servicos: { Args: { p_categoria?: string }; Returns: Json }
      reabrir_rolo: { Args: { _rolo_id: string }; Returns: undefined }
      recalcular_parcelas: {
        Args: { _oc_id: string; _tipo: string }
        Returns: Json
      }
      recalcular_parcelas_etiqueta: {
        Args: { _oc_id: string }
        Returns: undefined
      }
      receber_oc_importado: {
        Args: { _dados: Json; _grade: Json; _oc_id: string }
        Returns: Json
      }
      receber_oc_p_acabado: {
        Args: { _dados: Json; _grade: Json; _oc_id: string }
        Returns: Json
      }
      receber_reposicao_troca: {
        Args: { _data: string; _metragem: number; _original_item_id: string }
        Returns: undefined
      }
      remover_metragem_oc: {
        Args: {
          _metragem: number
          _motivo?: string
          _oc_tecido_item_id: string
        }
        Returns: string
      }
      renomear_tipo_colaborador: {
        Args: { _categoria_id?: string; _id: string; _novo_nome: string }
        Returns: undefined
      }
      replicar_cards_plan_tecido: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _modelo_ids: string[]
          _rev_base?: number
        }
        Returns: Json
      }
      replicar_produtos_acabados: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _produto_ids: string[]
        }
        Returns: Json
      }
      replicar_produtos_importados: {
        Args: {
          _destino_colecao_id: string
          _destino_subcolecao_id: string
          _produto_ids: string[]
        }
        Returns: Json
      }
      reset_loja: { Args: { _tenant_id: string }; Returns: undefined }
      reverter_ajuste_estoque: {
        Args: { _baixa_id: string }
        Returns: undefined
      }
      reverter_corte_tecido: { Args: { _cad_id: string }; Returns: undefined }
      reverter_rolos_oc: { Args: { _oc_id: string }; Returns: number }
      saldo_oc_item_m: {
        Args: { _item_id: string }
        Returns: {
          saldo_m: number
        }[]
      }
      salvar_cad_completo: {
        Args: {
          _aviamentos: Json
          _data_previsao_corte: string
          _etiquetas: Json
          _grades: Json
          _modelo_id: string
          _observacoes_molde: string
          _proporcoes: Json
          _tecidos: Json
        }
        Returns: string
      }
      salvar_colecao_mix: {
        Args: {
          _colecao_id: string
          _id: string
          _nome: string
          _subcolecao: string
        }
        Returns: string
      }
      salvar_colecao_pv: {
        Args: { _header: Json; _id: string; _subcolecoes: Json }
        Returns: string
      }
      salvar_cq: {
        Args: {
          _cad_id: string
          _confirmar?: boolean
          _cq: Json
          _reais: Json
          _rev_base?: Json
          _variantes: Json
        }
        Returns: Json
      }
      salvar_cq_pos: {
        Args: {
          _cad_id: string
          _confirmar?: boolean
          _cq_pos: Json
          _itens: Json
        }
        Returns: Json
      }
      salvar_direcionamento: {
        Args: { _cad_id: string; _rows: Json }
        Returns: undefined
      }
      salvar_explosao_aviamento_separar: {
        Args: { _cad_id: string; _linhas: Json }
        Returns: string
      }
      salvar_explosao_metragem: {
        Args: { _cad_id: string; _variantes: Json }
        Returns: string
      }
      salvar_grade_revenda: {
        Args: { _grades: Json; _modelo_id: string; _rev_base?: number }
        Returns: undefined
      }
      salvar_loja: {
        Args: {
          _cnpj: string
          _contato: string
          _id: string
          _logo_url: string
          _modules: Json
          _nome: string
        }
        Returns: undefined
      }
      salvar_markups_produto_acabado: {
        Args: {
          _markup_atacado: number
          _markup_varejo: number
          _produto_id: string
        }
        Returns: undefined
      }
      salvar_mix_padrao: {
        Args: { _id: string; _linhas: Json; _nome: string }
        Returns: string
      }
      salvar_modelo_bom: {
        Args: {
          _aviamentos: Json
          _grades: Json
          _modelo_id: string
          _rev_base?: number
          _tecidos: Json
        }
        Returns: undefined
      }
      salvar_modelo_servico_mo: {
        Args: { _linhas: Json; _modelo_id: string }
        Returns: undefined
      }
      salvar_oc_aviamento: {
        Args: { _itens: Json; _oc: Json; _oc_id: string }
        Returns: string
      }
      salvar_oc_etiqueta: {
        Args: { _itens: Json; _oc: Json; _oc_id: string }
        Returns: string
      }
      salvar_oc_importado: {
        Args: { _dados: Json; _etapas: Json; _grade: Json; _id: string }
        Returns: string
      }
      salvar_oc_p_acabado: {
        Args: { _dados: Json; _grade: Json; _id: string }
        Returns: string
      }
      salvar_oc_tecido: {
        Args: { _itens: Json; _oc: Json; _oc_id: string; _rev_base?: number }
        Returns: string
      }
      salvar_os: {
        Args: { _header: Json; _itens: Json; _os_id: string; _tipo: string }
        Returns: string
      }
      salvar_papel: {
        Args: {
          _descricao: string
          _id: string
          _nome: string
          _perms: Json
          _tenant_id: string
        }
        Returns: string
      }
      salvar_peca_teste: {
        Args: { _modelo_id: string; _rev_base: Json; _trilhas: Json }
        Returns: undefined
      }
      salvar_plan_tecido: {
        Args: { _arvore: Json; _colecao_id: string; _rev_base?: number }
        Returns: string
      }
      salvar_produto_acabado: {
        Args: { _dados: Json; _id: string; _variantes: Json }
        Returns: string
      }
      salvar_produto_importado: {
        Args: { _dados: Json; _etapas: Json; _id: string; _variantes: Json }
        Returns: string
      }
      salvar_simulacao: {
        Args: { _arvore: Json; _header: Json; _id: string }
        Returns: string
      }
      salvar_terceirizados: {
        Args: {
          _blocos: Json
          _cad_id: string
          _observacoes_molde?: string
          _rev_base?: Json
        }
        Returns: undefined
      }
      salvar_variantes_aviamento: {
        Args: { _aviamento_id: string; _variantes: Json }
        Returns: Json
      }
      servico_aprovacao_por_modelo: { Args: { _ids: string[] }; Returns: Json }
      servicos_financeiro: { Args: never; Returns: Json }
      set_artigo_categorias: {
        Args: { _artigo_id: string; _cat_ids: string[] }
        Returns: undefined
      }
      set_empresa_categorias: {
        Args: { _cats: string[]; _empresa: Json }
        Returns: string
      }
      set_user_permissions: {
        Args: { _perms: Json; _tenant_id: string; _user_id: string }
        Returns: undefined
      }
      sidebar_badges: { Args: never; Returns: Json }
      tenant_module_enabled: { Args: { _module: string }; Returns: boolean }
      trocar_rolo: {
        Args: { _nova_metragem?: number; _rolo_id: string }
        Returns: string
      }
      unaccent_simple: { Args: { _s: string }; Returns: string }
      user_can_edit: { Args: { _pagina: string }; Returns: boolean }
      user_can_view: { Args: { _pagina: string }; Returns: boolean }
      vincular_oc_p_acabado: {
        Args: { _oc_id: string; _produto_id: string }
        Returns: undefined
      }
      voltar_cq_para_servico: { Args: { _cad_id: string }; Returns: undefined }
      voltar_modelo_desenvolvimento: {
        Args: { _modelo_id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "user" | "super_admin" | "tenant_admin"
      cq_alerta_status:
        | "sem_alerta"
        | "alertado"
        | "troca_pendente"
        | "trocado"
        | "estilo_ok"
        | "cancelado"
        | "devolucao"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user", "super_admin", "tenant_admin"],
      cq_alerta_status: [
        "sem_alerta",
        "alertado",
        "troca_pendente",
        "trocado",
        "estilo_ok",
        "cancelado",
        "devolucao",
      ],
    },
  },
} as const
