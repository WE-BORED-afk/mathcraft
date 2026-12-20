export type AngleMode = 'DEG' | 'RAD';

export type ProblemDomain =
  | 'arithmetic'
  | 'algebra'
  | 'trig_log'
  | 'calculus'
  | 'graphing'
  | 'matrix_vector';

export interface SolutionStep {
  id: string;
  titleTh: string;
  summaryTh: string;
  detailRuleTh: string;
  formulaLatex?: string;
  expressionLatex: string;
}

export interface SolutionMethod {
  id: string;
  nameTh: string;
  descriptionTh: string;
  steps: SolutionStep[];
}

export interface GraphCurve {
  id: string;
  label: string;
  exprJs: string;
  color: string;
  dashed?: boolean;
}

export interface GraphPoint {
  x: number;
  y: number;
  kind: 'root' | 'y_intercept' | 'extremum' | 'intersection';
  labelTh: string;
}

export interface GraphData {
  curves: GraphCurve[];
  points: GraphPoint[];
  xRange?: [number, number];
  yRange?: [number, number];
}

export interface AlternativeForm {
  labelTh: string;
  latex: string;
}

export interface SolveResult {
  ok: boolean;
  engine: 'fast' | 'sympy';
  inputLatex: string;
  angleMode?: AngleMode;
  domain: ProblemDomain;
  domainLabelTh: string;
  finalAnswerLatex: string;
  finalAnswerPlain: string;
  decimalApprox?: string;
  alternativeForms: AlternativeForm[];
  methods: SolutionMethod[];
  graph?: GraphData;
  errorTh?: string;
}

export interface HistoryItem {
  id: string;
  latex: string;
  answerLatex: string;
  answerPlain: string;
  domain: ProblemDomain;
  domainLabelTh: string;
  angleMode: AngleMode;
  timestamp: number;
  bookmarked: boolean;
}

export type WorkerStatus = 'loading' | 'ready' | 'error';

export const DOMAIN_LABELS_TH: Record<ProblemDomain, string> = {
  arithmetic: 'เลขคณิตและพื้นฐาน',
  algebra: 'พีชคณิตและสมการ',
  trig_log: 'ตรีโกณมิติและลอการิทึม',
  calculus: 'แคลคูลัส',
  graphing: 'กราฟ 2 มิติ',
  matrix_vector: 'เมทริกซ์และเวกเตอร์',
};
