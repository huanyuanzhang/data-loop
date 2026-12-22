import { getData, postData } from './http';
import type { SimTaskType } from '../types';

export const DEFAULT_PROJECT_KEY = 'default';

export interface SimProjectDto {
  id: number;
  projectKey: string;
  taskType: SimTaskType;
  name: string;
  description?: string | null;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
  jobCount?: number;
  setCount?: number;
}

export async function fetchSimProjects(taskType?: SimTaskType | null): Promise<SimProjectDto[]> {
  const data = await getData<SimProjectDto[]>('/sim/projects', taskType ? { taskType } : undefined);
  return data ?? [];
}

export async function fetchSimProject(taskType: SimTaskType, projectKey: string): Promise<SimProjectDto> {
  return getData<SimProjectDto>(`/sim/projects/${taskType}/${projectKey}`);
}

export async function createSimProject(body: {
  taskType: SimTaskType;
  name: string;
  description?: string;
  createdBy?: string;
  projectKey?: string;
}): Promise<SimProjectDto> {
  return postData<SimProjectDto>('/sim/projects', body);
}

export async function updateSimProject(
  id: number,
  body: { name?: string; description?: string },
): Promise<SimProjectDto> {
  return postData<SimProjectDto>(`/sim/projects/${id}`, body);
}

export async function deleteSimProject(id: number): Promise<void> {
  await postData<void>(`/sim/projects/${id}/delete`, {});
}

export async function assignJobProject(jobId: string, projectKey: string): Promise<void> {
  await postData(`/sim/jobs/${jobId}/assign-project`, { projectKey });
}

export async function assignSetProject(setId: string, projectKey: string): Promise<void> {
  await postData(`/scenario-sets/${setId}/assign-project`, { projectKey });
}
