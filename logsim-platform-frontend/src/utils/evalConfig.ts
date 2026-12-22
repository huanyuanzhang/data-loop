import type { EvaluationConfig, SelectedEvalItem } from '../types';

export function selectedEvalItemKey(evalId: string, itemIndex: number) {
  return `${evalId}:${itemIndex}`;
}

/** 将选中的评测模版展开为 check_image_dict 所需的评测项列表 */
export function configsToSelectedItems(configs: EvaluationConfig[]): SelectedEvalItem[] {
  const items: SelectedEvalItem[] = [];
  for (const config of configs) {
    config.items.forEach((item, index) => {
      items.push({
        key: selectedEvalItemKey(config.id, index),
        evalId: config.id,
        evalName: config.name,
        evalCmd: item.evalCmd,
        evalDesc: item.evalDesc ?? '',
        imageUrl: config.imageUrl,
        dockerRunTemplate: config.dockerRunTemplate,
      });
    });
  }
  return items;
}

function evalCmdParameterScore(cmd: string): number {
  const trimmed = cmd.trim();
  if (!trimmed) return 0;
  return trimmed.includes(' ') ? trimmed.length + 2 : 1;
}

function firstEvalFlag(cmd: string): string {
  const matched = cmd.trim().match(/^(-[A-Za-z][\w-]*)/);
  return matched ? matched[1] : cmd.trim();
}

function splitCheckerCmds(cmd: string): string[] {
  const trimmed = cmd.trim();
  const starts: number[] = [];
  const flag = /(?<!\S)(-[A-Za-z][\w-]*)/g;
  let match = flag.exec(trimmed);
  while (match) {
    starts.push(match.index);
    match = flag.exec(trimmed);
  }
  return starts
    .map((from, index) => trimmed.slice(from, starts[index + 1] ?? trimmed.length).trim())
    .filter(Boolean);
}

function mergeCheckerCmds(left: string, right: string): string {
  const flags = new Map<string, string>();
  for (const piece of splitCheckerCmds(`${left} ${right}`)) {
    const key = firstEvalFlag(piece);
    const prev = flags.get(key);
    if (!prev || evalCmdParameterScore(piece) > evalCmdParameterScore(prev)) {
      flags.set(key, piece);
    }
  }
  return Array.from(flags.values()).join(' ');
}

/** 将选中的评测项组装为 sim_task.check_image_dict JSON 字符串 */
export function buildCheckImageDict(items: SelectedEvalItem[]): string {
  const map: Record<string, { image: string; cmd: string; dockerRunTemplate?: string }> = {};

  for (const item of items) {
    const name = item.evalName;
    const image = item.imageUrl?.trim() || name;
    const cmd = item.evalCmd.trim();
    const template = item.dockerRunTemplate?.trim() || undefined;
    const existing = map[name];
    if (existing) {
      existing.cmd = mergeCheckerCmds(existing.cmd, cmd);
      if (!existing.dockerRunTemplate && template) {
        existing.dockerRunTemplate = template;
      }
    } else {
      map[name] = template ? { image, cmd, dockerRunTemplate: template } : { image, cmd };
    }
  }

  return JSON.stringify(map);
}

/** 展示为「描述:命令」以匹配评测树选型样式，如 距离检测:-dt */
export function formatEvalItemLabel(desc: string, cmd: string) {
  if (desc && cmd) return `${desc}:${cmd}`;
  return desc || cmd || '未命名评测项';
}
