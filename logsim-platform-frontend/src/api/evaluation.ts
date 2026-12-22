import { getData, postData } from './http';
import type { PageResult } from './types';
import type { EvaluationConfig, EvaluationItemInput } from '../types';

export const DEFAULT_DOCKER_RUN_TEMPLATE = `docker run --rm --entrypoint python3 -w /app \\
  -v {{bag_dir}}:/code \\
  -v {{result_dir}}:/result \\
  {{image}} \\
  msim_bag_checker/case_checker.py \\
  --bag=/code \\
  --output=/result \\
  --config={{config}} \\
  --msg_type={{msg_type}} \\
  --msg_path={{msg_path}}`;

interface EvaluationDto {
  id: number;
  name: string;
  imageUrl?: string;
  dockerRunTemplate?: string;
  label?: string;
  creator?: string;
  workspace: string;
  items?: EvaluationItemDto[];
  createdAt?: string;
}

interface EvaluationItemDto {
  id?: number;
  evaluationId?: number;
  evalCmd: string;
  evalDesc?: string;
}

function toEvaluation(d: EvaluationDto): EvaluationConfig {
  return {
    id: String(d.id),
    name: d.name,
    imageUrl: d.imageUrl ?? '',
    dockerRunTemplate: d.dockerRunTemplate ?? '',
    label: d.label ?? '',
    creator: d.creator ?? '',
    workspace: d.workspace,
    itemCount: d.items?.length ?? 0,
    items: (d.items ?? []).map((item) => ({
      id: item.id ? String(item.id) : undefined,
      evalCmd: item.evalCmd,
      evalDesc: item.evalDesc ?? '',
    })),
    createdAt: d.createdAt ?? '',
  };
}

function toPayload(body: {
  name: string;
  imageUrl: string;
  dockerRunTemplate: string;
  label?: string;
  creator?: string;
  workspace: string;
  items: EvaluationItemInput[];
}): EvaluationDto {
  return {
    id: 0,
    name: body.name,
    imageUrl: body.imageUrl,
    dockerRunTemplate: body.dockerRunTemplate,
    label: body.label,
    creator: body.creator,
    workspace: body.workspace,
    items: body.items.map((item) => ({
      evalCmd: item.evalCmd,
      evalDesc: item.evalDesc,
    })),
  };
}

export async function fetchEvaluations(params: {
  page: number;
  pageSize: number;
  workspace?: string;
}): Promise<PageResult<EvaluationConfig>> {
  const data = await getData<PageResult<EvaluationDto>>('/evaluations', params);
  return { ...data, records: data.records.map(toEvaluation) };
}

export async function fetchEvaluation(id: string): Promise<EvaluationConfig> {
  const d = await getData<EvaluationDto>(`/evaluations/${id}`);
  return toEvaluation(d);
}

export async function createEvaluation(body: {
  name: string;
  imageUrl: string;
  dockerRunTemplate: string;
  label?: string;
  creator?: string;
  workspace: string;
  items: EvaluationItemInput[];
}): Promise<EvaluationConfig> {
  const d = await postData<EvaluationDto>('/evaluations', toPayload(body));
  return toEvaluation(d);
}

export async function updateEvaluation(
  id: string,
  body: {
    name: string;
    imageUrl: string;
    dockerRunTemplate: string;
    label?: string;
    creator?: string;
    workspace: string;
    items: EvaluationItemInput[];
  },
): Promise<EvaluationConfig> {
  const d = await postData<EvaluationDto>(`/evaluations/${id}`, toPayload(body));
  return toEvaluation(d);
}

export async function deleteEvaluation(id: string): Promise<void> {
  await postData<void>(`/evaluations/${id}/delete`);
}
