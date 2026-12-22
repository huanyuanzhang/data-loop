import { buildArtifactPreviewUrl } from '../api/onnxReplay';
import type { ArtifactNode, CompareArtifactView } from '../types/onnxReplay';

export interface NnEvalClassRow {
  class: string;
  gt: number;
  det: number;
  tp: number;
  fp: number;
  fn: number;
  map?: number | null;
  recall?: number | null;
  precision?: number | null;
  f1?: number | null;
  ate2d_m?: number | null;
  ate3d_m?: number | null;
}

export interface NnEvalLaneSummary {
  gt: number;
  det: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface NnEvalMacroSummary {
  precision: number;
  recall: number;
  f1: number;
  map: number;
  n_classes: number;
}

export interface NnEvalReport {
  protocol?: string;
  task?: string;
  score_threshold?: number;
  case_id?: string;
  match?: string;
  gt_bos?: string;
  pred_bos?: string;
  eval_bos?: string;
  replay_task_id?: string;
  gt_file_count?: number;
  pred_file_count?: number;
  matched_file_count?: number;
  micro?: NnEvalLaneSummary;
  macro_over_gt_classes?: NnEvalMacroSummary;
  classes?: NnEvalClassRow[];
}

export function findNnEvalJsonUri(view: CompareArtifactView): string | null {
  const found = findNamedFile(view.eval, 'nn_eval.json');
  if (found) {
    return found;
  }
  const prefix = firstBosPrefix(view.compareEvalPrefix, view.evalMetricsUri);
  if (!prefix) {
    return null;
  }
  if (prefix.toLowerCase().endsWith('.json')) {
    return prefix;
  }
  return `${prefix.endsWith('/') ? prefix : `${prefix}/`}nn_eval.json`;
}

export function findNnEvalTxtUri(view: CompareArtifactView): string | null {
  const found = findNamedFile(view.eval, 'nn_eval.txt');
  if (found) {
    return found;
  }
  const jsonUri = findNnEvalJsonUri(view);
  if (!jsonUri) {
    return null;
  }
  return jsonUri.replace(/nn_eval\.json$/i, 'nn_eval.txt');
}

export async function fetchNnEvalReport(uri: string): Promise<NnEvalReport> {
  const response = await fetch(buildArtifactPreviewUrl(uri));
  if (!response.ok) {
    throw new Error(`加载评测报告失败（${response.status}）`);
  }
  const payload = (await response.json()) as NnEvalReport & {
    kind?: string;
    message?: string;
  };
  if (payload && payload.kind === 'external') {
    throw new Error(payload.message || '无法读取评测报告');
  }
  return payload;
}

export function formatEvalRatio(value?: number | null): string {
  if (value == null || Number.isNaN(value)) {
    return '-';
  }
  return `${(value * 100).toFixed(1)}%`;
}

export function formatEvalCount(value?: number | null): string {
  if (value == null || Number.isNaN(value)) {
    return '-';
  }
  return String(value);
}

export interface EvalMetricItem {
  key: string;
  label: string;
  value: string;
}

export function buildEvalSummaryMetrics(report: NnEvalReport): EvalMetricItem[] {
  const micro = report.micro;
  const macro = report.macro_over_gt_classes;
  return [
    { key: 'f1', label: 'F1', value: formatEvalRatio(micro?.f1) },
    { key: 'precision', label: 'Precision', value: formatEvalRatio(micro?.precision) },
    { key: 'recall', label: 'Recall', value: formatEvalRatio(micro?.recall) },
    { key: 'map', label: 'mAP', value: formatEvalRatio(macro?.map) },
    { key: 'gt', label: 'GT', value: formatEvalCount(micro?.gt) },
    { key: 'det', label: 'Det', value: formatEvalCount(micro?.det) },
    { key: 'tp', label: 'TP', value: formatEvalCount(micro?.tp) },
    { key: 'fp', label: 'FP', value: formatEvalCount(micro?.fp) },
    { key: 'fn', label: 'FN', value: formatEvalCount(micro?.fn) },
  ];
}

function ratio(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    return 0;
  }
  return numerator / denominator;
}

function f1Of(precision: number, recall: number): number {
  if (precision + recall <= 0) {
    return 0;
  }
  return (2 * precision * recall) / (precision + recall);
}

function addCount(current: number | null | undefined, next: number | null | undefined): number {
  return (current ?? 0) + (next ?? 0);
}

/** Pool micro counts across cases, then recompute precision / recall / F1. mAP is the mean of case mAP. */
export function aggregateNnEvalReports(reports: NnEvalReport[]): NnEvalReport | null {
  if (reports.length === 0) {
    return null;
  }
  let gt = 0;
  let det = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let gtFiles = 0;
  let predFiles = 0;
  let matchedFiles = 0;
  let mapSum = 0;
  let mapCount = 0;
  const byClass = new Map<string, NnEvalClassRow>();
  for (const report of reports) {
    gt += report.micro?.gt ?? 0;
    det += report.micro?.det ?? 0;
    tp += report.micro?.tp ?? 0;
    fp += report.micro?.fp ?? 0;
    fn += report.micro?.fn ?? 0;
    gtFiles += report.gt_file_count ?? 0;
    predFiles += report.pred_file_count ?? 0;
    matchedFiles += report.matched_file_count ?? 0;
    if (report.macro_over_gt_classes?.map != null && !Number.isNaN(report.macro_over_gt_classes.map)) {
      mapSum += report.macro_over_gt_classes.map;
      mapCount += 1;
    }
    for (const row of report.classes ?? []) {
      const current = byClass.get(row.class) ?? {
        class: row.class,
        gt: 0,
        det: 0,
        tp: 0,
        fp: 0,
        fn: 0,
      };
      current.gt = addCount(current.gt, row.gt);
      current.det = addCount(current.det, row.det);
      current.tp = addCount(current.tp, row.tp);
      current.fp = addCount(current.fp, row.fp);
      current.fn = addCount(current.fn, row.fn);
      byClass.set(row.class, current);
    }
  }
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const f1 = f1Of(precision, recall);
  const classes = [...byClass.values()]
    .map((row) => {
      const classPrecision = ratio(row.tp, row.tp + row.fp);
      const classRecall = ratio(row.tp, row.tp + row.fn);
      return {
        ...row,
        precision: classPrecision,
        recall: classRecall,
        f1: f1Of(classPrecision, classRecall),
      };
    })
    .sort((left, right) => left.class.localeCompare(right.class));
  const first = reports[0];
  return {
    protocol: first.protocol,
    task: first.task,
    score_threshold: first.score_threshold,
    match: first.match,
    gt_file_count: gtFiles,
    pred_file_count: predFiles,
    matched_file_count: matchedFiles,
    micro: { gt, det, tp, fp, fn, precision, recall, f1 },
    macro_over_gt_classes: {
      precision,
      recall,
      f1,
      map: mapCount > 0 ? mapSum / mapCount : 0,
      n_classes: classes.length,
    },
    classes,
  };
}

function findNamedFile(nodes: ArtifactNode[] | undefined, name: string): string | null {
  for (const node of nodes ?? []) {
    if (node.name === name && node.uri) {
      return node.uri;
    }
    const child = findNamedFile(node.children, name);
    if (child) {
      return child;
    }
  }
  return null;
}

function firstBosPrefix(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed && (trimmed.startsWith('bos:/') || trimmed.startsWith('bos://'))) {
      return trimmed;
    }
  }
  return null;
}
