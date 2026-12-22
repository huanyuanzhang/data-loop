import {
  assignJobProject,
  assignSetProject,
  createSimProject,
  fetchSimProjects,
} from '../api/simProject';
import type { SimTaskType } from '../types';

const CUSTOM_KEY = 'logsim.customProjects';
const MEMBER_KEY = 'logsim.projectMembership';
const REPAIR_FLAG = 'logsim.projectMembership.repair.v1';
const MIGRATED_FLAG = 'logsim.projectMembership.migrated.v1';

const TASK_TYPES: SimTaskType[] = ['perception', 'control', 'prediction', 'e2e', 'onnx'];

type CustomProject = { id: string; name: string; description?: string };
type CustomByType = Partial<Record<SimTaskType, CustomProject[]>>;

interface CustomStore extends CustomByType {
  custom?: CustomByType;
}

interface MembershipStore {
  jobs?: Record<string, string>;
  sets?: Record<string, string>;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function migrateLocalProjectBindings() {
  if (typeof localStorage === 'undefined' || localStorage.getItem(MIGRATED_FLAG)) {
    return;
  }
  const custom = readJson<CustomStore>(CUSTOM_KEY);
  const membership = readJson<MembershipStore>(MEMBER_KEY);
  if (!custom && !membership) {
    localStorage.setItem(MIGRATED_FLAG, '1');
    return;
  }

  const existing = await fetchSimProjects();
  const known = new Set(existing.map((item) => `${item.taskType}:${item.projectKey}`));

  const customByType = custom?.custom ?? custom;
  for (const taskType of TASK_TYPES) {
    const list = customByType?.[taskType] ?? [];
    for (const project of list) {
      if (!project?.id || project.id === 'unassigned') continue;
      const key = `${taskType}:${project.id}`;
      if (known.has(key)) continue;
      try {
        await createSimProject({
          taskType,
          name: project.name || project.id,
          description: project.description,
          projectKey: project.id,
        });
        known.add(key);
      } catch {
        /* already exists or invalid */
      }
    }
  }

  const jobs = membership?.jobs ?? {};
  for (const [jobId, projectKey] of Object.entries(jobs)) {
    if (!jobId || !projectKey || projectKey === 'unassigned') continue;
    try {
      await assignJobProject(jobId, projectKey);
    } catch {
      /* job missing or project missing */
    }
  }

  const sets = membership?.sets ?? {};
  for (const [setId, projectKey] of Object.entries(sets)) {
    if (!setId || !projectKey || projectKey === 'unassigned') continue;
    try {
      await assignSetProject(setId, projectKey);
    } catch {
      /* set missing or project missing */
    }
  }

  localStorage.removeItem(CUSTOM_KEY);
  localStorage.removeItem(MEMBER_KEY);
  localStorage.removeItem(REPAIR_FLAG);
  localStorage.setItem(MIGRATED_FLAG, '1');
}
