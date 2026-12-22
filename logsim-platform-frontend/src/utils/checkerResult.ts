/** msim_bag_checker result.json → checkers_result 结构 */

export interface CheckerItemResult {
  evalName: string;
  checkerKey: string;
  cnName: string;
  passed: boolean;
  msg: string;
  data: unknown;
}

export interface DockerCheckerRun {
  image?: string;
  cmd?: string;
  returncode?: number | null;
  stderr_tail?: string;
  error?: string;
  name?: string;
}

export interface ParsedCheckerBundle {
  items: CheckerItemResult[];
  evalNames: string[];
  passCount: number;
  failCount: number;
  totalCount: number;
  /** Top-level bag checker result_code when present */
  resultCode?: number | null;
  /** Orchestrator docker wrapper runs (not checker items) */
  dockerRuns?: DockerCheckerRun[];
  /** True when payload is docker metadata without checkers_result */
  dockerOnly?: boolean;
}

export interface EvalScoreSummary {
  safety: number | null;
  compliance: number | null;
  comfort: number | null;
  progress: number | null;
  totalScore: number | null;
}

export interface TaskEvalColumn {
  evalName: string;
  checkerKey: string;
  cnName: string;
  fullKey: string;
}

export interface TaskEvalCaseRow {
  instanceId: string;
  caseId: number;
  dataId: string;
  sceneName?: string;
  status: string;
  result?: string | null;
  perCase: Record<string, 'pass' | 'fail' | 'pending'>;
  checkerDetail: Record<string, { msg: string; data: unknown }>;
}

export interface TaskEvalSummary {
  taskId: string;
  taskName: string;
  taskType: string;
  totalCases: number;
  evaluatedCases: number;
  passedCases: number;
  failedCases: number;
  checkerPassRate: number;
  checkerColumns: TaskEvalColumn[];
  cases: TaskEvalCaseRow[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCheckerLeaf(value: unknown): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  return (
    'result_code' in value ||
    'cn_name' in value ||
    'result' in value ||
    'score' in value ||
    'data' in value
  );
}

function parseCheckerEntry(
  evalName: string,
  checkerKey: string,
  checkerVal: unknown,
): CheckerItemResult {
  if (!isPlainObject(checkerVal)) {
    return {
      evalName,
      checkerKey,
      cnName: checkerKey,
      passed: false,
      msg: '无评价结果',
      data: null,
    };
  }
  const cnName = typeof checkerVal.cn_name === 'string' ? checkerVal.cn_name : checkerKey;
  const resultCode = checkerVal.result_code ?? checkerVal.result;
  const passed = resultCode === 0 || resultCode === '0';
  const msg =
    typeof checkerVal.msg === 'string'
      ? checkerVal.msg
      : checkerVal.msg == null
        ? ''
        : String(checkerVal.msg);
  const data = checkerVal.data ?? null;
  return { evalName, checkerKey, cnName, passed, msg, data };
}

function parseCheckersMap(
  evalName: string,
  checkers: Record<string, unknown>,
): CheckerItemResult[] {
  return Object.entries(checkers).map(([checkerKey, checkerVal]) =>
    parseCheckerEntry(evalName, checkerKey, checkerVal),
  );
}

function emptyBundle(partial?: Partial<ParsedCheckerBundle>): ParsedCheckerBundle {
  return {
    items: [],
    evalNames: [],
    passCount: 0,
    failCount: 0,
    totalCount: 0,
    ...partial,
  };
}

function finalize(items: CheckerItemResult[], extra?: Partial<ParsedCheckerBundle>): ParsedCheckerBundle {
  const passCount = items.filter((item) => item.passed).length;
  const evalNames = [...new Set(items.map((item) => item.evalName))];
  return {
    items,
    evalNames,
    passCount,
    failCount: items.length - passCount,
    totalCount: items.length,
    ...extra,
  };
}

function extractDockerRuns(parsed: Record<string, unknown>): DockerCheckerRun[] | undefined {
  const runs = parsed.runs;
  if (!Array.isArray(runs)) return undefined;
  return runs.filter(isPlainObject) as DockerCheckerRun[];
}

/**
 * 解析 sim_case.checker_result。
 * 支持：
 * 1) msim result.json：{ result_code, checkers_result: { Checker: {...} } }
 * 2) 多评测项 map：{ EvalName: { Checker: {...} } }
 * 3) orchestrator docker 包装：{ docker, runs }（不算评测项）
 */
export function parseCheckerBundle(raw: unknown): ParsedCheckerBundle {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return emptyBundle();
    try {
      parsed = JSON.parse(text);
    } catch {
      return emptyBundle();
    }
  }
  if (!isPlainObject(parsed)) {
    return emptyBundle();
  }

  const dockerRuns = extractDockerRuns(parsed);
  const hasDockerWrapper =
    parsed.docker != null || (Array.isArray(parsed.runs) && !('checkers_result' in parsed) && !isCheckerLeaf(parsed));

  // Format: msim_bag_checker result.json
  if (isPlainObject(parsed.checkers_result)) {
    const scenario =
      typeof parsed.scenario_name === 'string' && parsed.scenario_name
        ? parsed.scenario_name
        : 'bag_checker';
    const items = parseCheckersMap(scenario, parsed.checkers_result);
    const resultCode =
      typeof parsed.result_code === 'number'
        ? parsed.result_code
        : typeof parsed.result_code === 'string'
          ? Number(parsed.result_code)
          : null;
    return finalize(items, {
      resultCode: Number.isFinite(resultCode as number) ? (resultCode as number) : null,
      dockerRuns,
      dockerOnly: false,
    });
  }

  // Format: orchestrator docker wrapper without checkers
  if (hasDockerWrapper && !isPlainObject(parsed.checkers_result)) {
    const onlyMetaKeys = Object.keys(parsed).every((k) =>
      ['docker', 'runs', 'stub', 'detail', 'error'].includes(k),
    );
    if (onlyMetaKeys || parsed.docker != null) {
      return emptyBundle({
        dockerRuns,
        dockerOnly: true,
        resultCode: null,
      });
    }
  }

  // Format: multi-eval map { evalName: { checkerKey: {...} } }
  const items: CheckerItemResult[] = [];
  for (const [evalName, checkers] of Object.entries(parsed)) {
    if (['docker', 'runs', 'stub', 'detail', 'error', 'result_code', 'error_code', 'bag_path', 'scenario_name', 'error_report'].includes(evalName)) {
      continue;
    }
    if (!isPlainObject(checkers) || Object.keys(checkers).length === 0) {
      continue;
    }
    // Nested checkers_result under an eval bucket
    if (isPlainObject(checkers.checkers_result)) {
      items.push(...parseCheckersMap(evalName, checkers.checkers_result));
      continue;
    }
    // Skip non-checker maps (e.g. accidental arrays serialized oddly)
    const values = Object.values(checkers);
    if (values.length > 0 && values.every((v) => isCheckerLeaf(v))) {
      items.push(...parseCheckersMap(evalName, checkers));
    }
  }

  return finalize(items, { dockerRuns, dockerOnly: false });
}

/** 由 checker 明细推导评测结论（优先于仿真阶段写入的 result=PASS） */
export function deriveEvalVerdict(
  bundle: ParsedCheckerBundle,
  storedResult?: string | null,
): 'PASS' | 'FAIL' | 'PENDING' | 'UNKNOWN' {
  if (bundle.totalCount > 0) {
    return bundle.failCount === 0 && (bundle.resultCode == null || bundle.resultCode === 0)
      ? 'PASS'
      : 'FAIL';
  }
  if (bundle.resultCode === 0) return 'PASS';
  if (bundle.resultCode != null && bundle.resultCode !== 0) return 'FAIL';
  if (bundle.dockerOnly) {
    const runs = bundle.dockerRuns ?? [];
    if (runs.length > 0) {
      const allOk = runs.every((r) => r.returncode === 0 || r.returncode === undefined);
      // docker 退出 0 但未落库明细 → 评测未完成解析
      return allOk ? 'PENDING' : 'FAIL';
    }
    return 'PENDING';
  }
  if (storedResult === 'PASS' || storedResult === 'FAIL') {
    return storedResult;
  }
  return 'UNKNOWN';
}

export interface CheckerEvalGroup {
  evalName: string;
  items: CheckerItemResult[];
  failCount: number;
}

export function groupCheckerItemsByEval(items: CheckerItemResult[]): CheckerEvalGroup[] {
  const groups = new Map<string, CheckerItemResult[]>();
  for (const item of items) {
    const key = item.evalName?.trim() || '评测结果';
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([evalName, groupItems]) => ({
    evalName,
    items: groupItems,
    failCount: groupItems.filter((item) => !item.passed).length,
  }));
}

/** Collapse per-bag eval names so the job list shows one tag per checker. */
export function aggregateCheckerItemsByChecker(items: CheckerItemResult[]): CheckerItemResult[] {
  const merged = new Map<string, CheckerItemResult>();
  for (const item of items) {
    const key = item.checkerKey?.trim() || item.cnName?.trim() || item.evalName;
    const label = item.cnName?.trim() || item.checkerKey || '评测';
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { ...item, evalName: label, cnName: label });
      continue;
    }
    if (!item.passed) {
      merged.set(key, {
        ...prev,
        passed: false,
        msg: item.msg || prev.msg,
      });
    }
  }
  return [...merged.values()];
}

/** Same checker failing in any case makes the aggregated item fail. */
export function aggregateCheckerItems(items: CheckerItemResult[]): CheckerItemResult[] {
  const merged = new Map<string, CheckerItemResult>();
  for (const item of items) {
    const key = `${item.evalName}/${item.checkerKey}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { ...item });
      continue;
    }
    if (!item.passed) {
      merged.set(key, {
        ...prev,
        passed: false,
        msg: item.msg || prev.msg,
      });
    }
  }
  return [...merged.values()];
}

function categoryOf(item: CheckerItemResult): keyof EvalScoreSummary | null {
  const text = `${item.checkerKey} ${item.cnName} ${item.evalName}`.toLowerCase();
  if (/collision|crash|碰撞|安全|aeb/.test(text)) return 'safety';
  if (/lane|合规|红灯|超速|offroad|压线|车道|signal|light|speed/.test(text)) return 'compliance';
  if (/jerk|comfort|舒适|加速度|accel|brake/.test(text)) return 'comfort';
  if (/progress|route|进度|到达|goal|time|时间|recall|召回|map|ade|fde|l2|duration|时长/.test(text)) {
    return 'progress';
  }
  return 'progress';
}

/** 从 checker 明细推导四维度得分（0–100），无数据则为 null */
export function computeEvalScores(items: CheckerItemResult[]): EvalScoreSummary {
  const buckets: Record<keyof EvalScoreSummary, number[]> = {
    safety: [],
    compliance: [],
    comfort: [],
    progress: [],
    totalScore: [],
  };

  for (const item of items) {
    const cat = categoryOf(item);
    if (!cat || cat === 'totalScore') continue;
    buckets[cat].push(item.passed ? 100 : 0);
  }

  const avg = (arr: number[]) =>
    arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;

  const safety = avg(buckets.safety);
  const compliance = avg(buckets.compliance);
  const comfort = avg(buckets.comfort);
  const progress = avg(buckets.progress);

  const parts = [safety, compliance, comfort, progress].filter((v): v is number => v !== null);
  let totalScore: number | null = null;
  if (parts.length > 0) {
    if (safety === 0) {
      totalScore = 0;
    } else {
      totalScore = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
    }
  }

  return { safety, compliance, comfort, progress, totalScore };
}

export function buildTaskEvalSummaryFromCases(
  taskId: string,
  taskName: string,
  taskType: string,
  cases: Array<{
    id: string;
    caseId: number;
    dataId: string;
    sceneName?: string;
    status: string;
    result?: string | null;
    checkerResult?: string | null;
  }>,
): TaskEvalSummary {
  const checkerColumns: TaskEvalColumn[] = [];
  const columnKeys = new Set<string>();
  const rows: TaskEvalCaseRow[] = [];

  for (const c of cases) {
    const bundle = parseCheckerBundle(c.checkerResult ?? '');
    const perCase: Record<string, 'pass' | 'fail' | 'pending'> = {};
    const checkerDetail: Record<string, { msg: string; data: unknown }> = {};

    for (const item of bundle.items) {
      const fullKey = `${item.evalName}/${item.checkerKey}`;
      if (!columnKeys.has(fullKey)) {
        columnKeys.add(fullKey);
        checkerColumns.push({
          evalName: item.evalName,
          checkerKey: item.checkerKey,
          cnName: item.cnName,
          fullKey,
        });
      }
      perCase[fullKey] = item.passed ? 'pass' : 'fail';
      if (!item.passed) {
        checkerDetail[fullKey] = { msg: item.msg, data: item.data };
      }
    }

    const evaluated = c.status === 'SUCCEEDED' || c.status === 'FAILED';
    if (evaluated && bundle.totalCount === 0) {
      for (const col of checkerColumns) {
        if (!(col.fullKey in perCase)) {
          perCase[col.fullKey] = 'pending';
        }
      }
    }

    rows.push({
      instanceId: c.id,
      caseId: c.caseId,
      dataId: c.dataId,
      sceneName: c.sceneName,
      status: c.status,
      result: c.result,
      perCase,
      checkerDetail,
    });
  }

  const evaluatedCases = rows.filter((r) => r.status === 'SUCCEEDED' || r.status === 'FAILED').length;
  const passedCases = rows.filter((r) => r.result === 'PASS').length;
  const failedCases = rows.filter((r) => r.result === 'FAIL' || r.status === 'FAILED').length;

  let checkerPass = 0;
  let checkerTotal = 0;
  for (const row of rows) {
    for (const v of Object.values(row.perCase)) {
      if (v === 'pass' || v === 'fail') {
        checkerTotal += 1;
        if (v === 'pass') checkerPass += 1;
      }
    }
  }

  return {
    taskId,
    taskName,
    taskType,
    totalCases: rows.length,
    evaluatedCases,
    passedCases,
    failedCases,
    checkerPassRate: checkerTotal ? Math.round((checkerPass / checkerTotal) * 100) : 0,
    checkerColumns,
    cases: rows,
  };
}

export function formatCheckerData(data: unknown): string {
  if (data == null) return '-';
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

export function prettyCheckerJson(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
