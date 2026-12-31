import type { AssessmentRule, PowerBIBaseline } from './power-bi-assessment.ts';

export const powerBIMaxFile = 128 * 1024 * 1024;

type PowerBIPartition = {
  nome: string;
  modo: string | null;
  tipo_fonte: string | null;
  assinatura: string | null;
  conectores: string[];
  sql_nativo: boolean;
  objeto_uc_candidato: string | null;
};

export type PowerBIInventory = {
  layout_disponivel?: boolean;
  modelo_binario_no_arquivo?: boolean;
  filtros_relatorio?: number | null;
  assinatura_filtros_relatorio?: string | null;
  paginas: { id: string; nome: string; filtros?: number | null; assinatura_filtros?: string | null; visuais: {
    id: string; tipo: string; filtros?: number | null; assinatura_filtros?: string | null; posicao?: Record<string, number>; campos?: { tabela: string; campo: string; tipo: string }[];
  }[] }[];
  marcadores: string[];
  origem_remota?: { workspace: string; dataset: string } | null;
  linhagem_visual: { pagina: string; visual: string; tabela: string; campo: string; tipo: string }[];
  modelo: null | {
    tabelas: { nome: string; colunas: string[]; medidas: string[]; conectores: string[]; objetos_uc_candidatos?: string[]; particoes?: PowerBIPartition[] }[];
    referencias_dax: { tabela: string; medida: string; descricao?: string; assinatura?: string; referencias: string[]; soma?: { tabela: string; coluna: string } }[];
    relacionamentos: Record<string, unknown>[];
    papeis: string[];
    regras?: AssessmentRule[];
    kpis?: AssessmentRule[];
    cobertura_regras?: string;
  };
  lacunas: string[];
};

export type PowerBIValidation = {
  tabela: string;
  coluna: string;
  medida: string;
  origem: string;
  minimo: number;
  metadados: string;
  linhagem: string;
  acesso: string;
  identidade?: string;
  execucao?: string;
  latenciaConsultaMs?: number;
  candidatoUC?: string;
  particoesCandidatasUC?: string[];
  referencia?: string;
  referenciaOrigem?: string;
  descricao?: string;
  diagnostico?: { regra: string; primeiraLeitura: string; segundaLeitura?: string; registros?: string;
    valoresNulos?: string; consulta?: string; acao: string };
  paridade?: { destino: string; criterio: string; original?: string; reconstruido?: string;
    estado: 'Coincide' | 'Diverge' | 'Pendente'; evidencia: string }[];
  comparacao: string;
  valor?: string;
  valorEmBranco?: true;
  aibi?: string;
  html?: string;
  matriz: { destino: string; medida: string; visual: string; permissoes: string }[];
};

export type PowerBIAnalysis = {
  id?: string;
  referenciaAutomatica?: boolean;
  baseline?: PowerBIBaseline;
  inventario: PowerBIInventory;
  recomendado: string;
  matriz: { destino: string; vantagem: string; limite: string; estado: string }[];
  exemplo?: {
    dados: { pagina: string; medida: string; porPeriodo: Record<string, number>; totalCentavos: number };
    aibi: string;
    html: string;
  };
};

export function powerBIAnalysis(inventario: PowerBIInventory, demo: boolean, link: boolean): PowerBIAnalysis {
  const conector = inventario.modelo?.tabelas.some(({ conectores }) => conectores.length > 0);
  const comModelo = Boolean(inventario.modelo?.tabelas.length);
  const status = demo ? 'Cartão do exemplo gerado' : 'Mapeamento e conferência pendentes';
  return {
    inventario,
    recomendado: demo ? 'Compare o cartão e os valores nos três formatos.'
      : !comModelo ? 'Obtenha a definição do modelo antes de traduzir medidas e permissões.'
      : conector ? 'Confirme os objetos do Unity Catalog e use AI/BI como primeiro candidato para reconstrução.'
      : 'Confirme a origem física das tabelas antes de escolher um destino.',
    matriz: [
      { destino: 'Databricks AI/BI', vantagem: 'Atualização pelo warehouse e governança do Unity Catalog.',
        limite: 'Revise medidas, segurança e equivalência de visuais.', estado: status },
      { destino: 'AI/BI incorporado em React', vantagem: 'Combina o dashboard nativo com o portal corporativo.',
        limite: 'Exige incorporação e identidade por usuário homologadas.', estado: 'Avaliar configuração do workspace' },
      { destino: 'React com backend', vantagem: 'Controle sobre layout, gráficos e interações.',
        limite: 'Dados reais exigem backend autenticado e testes de permissões.', estado: status },
      { destino: 'HTML offline', vantagem: 'Arquivo portátil e filtros sobre o recorte exportado.',
        limite: 'Atualização por nova exportação. O arquivo não aplica RLS dinâmica.', estado: status },
      { destino: 'Power BI original ou incorporado', vantagem: 'Preserva o relatório e o modelo existentes.',
        limite: 'Depende de acesso, licenciamento e configuração de incorporação.',
        estado: link ? 'Link original disponível' : 'Requer relatório publicado' },
      { destino: 'PDF ou PowerPoint', vantagem: 'Distribuição e apresentação estáticas.',
        limite: 'Filtros e navegação interativa ficam no relatório original.', estado: 'Avaliar exportação autorizada' },
    ],
  };
}

export function normalizePowerBIDecimal(value: string): string | null {
  if (!/^-?\d{1,38}(?:\.\d{1,38})?$/.test(value)) return null;
  const sign = value.startsWith('-') ? '-' : '';
  const [integer, fraction = ''] = value.replace(/^-/, '').split('.');
  const whole = integer.replace(/^0+(?=\d)/, '');
  const tail = fraction.replace(/0+$/, '');
  return whole === '0' && !tail ? '0' : sign + whole + (tail ? '.' + tail : '');
}

/** Null is a confirmed blank. Undefined means an absent or malformed observation. */
export function normalizePowerBIReviewValue(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' ? normalizePowerBIDecimal(value) ?? undefined : undefined;
}

export type PowerBIReviewReceipt = {
  versao: 1;
  escopo: 'dois-recortes' | 'paridade-genie';
  intencaoSha256: string;
  resultadoSha256: string;
};
