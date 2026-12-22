import { useCallback, useEffect, useState } from 'react';
import {
  createSimProject,
  deleteSimProject,
  fetchSimProjects,
  updateSimProject,
  type SimProjectDto,
} from '../api/simProject';
import type { SimProject } from '../constants/simulation';
import type { SimTaskType } from '../types';
import { currentUserLabel } from '../utils/simProjectsStorage';

export type SimProjectWithType = SimProject & {
  taskType: SimTaskType;
  numericId?: number;
  jobCount: number;
  setCount: number;
  createdBy?: string | null;
};

function toView(project: SimProjectDto): SimProjectWithType {
  return {
    id: project.projectKey,
    numericId: project.id,
    taskType: project.taskType,
    name: project.name,
    description: project.description ?? undefined,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    createdBy: project.createdBy,
    jobCount: project.jobCount ?? 0,
    setCount: project.setCount ?? 0,
  };
}

export function useSimProjects(taskType?: SimTaskType | null) {
  const [projects, setProjects] = useState<SimProjectWithType[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setProjects((await fetchSimProjects(taskType)).map(toView));
    } finally {
      setLoading(false);
    }
  }, [taskType]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createProject = useCallback(
    async (input: { name: string; description?: string; taskType?: SimTaskType }) => {
      const type = input.taskType ?? taskType;
      if (!type) {
        throw new Error('请选择任务类型');
      }
      const saved = await createSimProject({
        taskType: type,
        name: input.name.trim(),
        description: input.description?.trim() || undefined,
        createdBy: currentUserLabel(),
      });
      await reload();
      return toView(saved);
    },
    [taskType, reload],
  );

  const renameProject = useCallback(
    async (target: SimProjectWithType, input: { name: string; description?: string }) => {
      if (!target.numericId) {
        throw new Error('项目不存在');
      }
      const saved = await updateSimProject(target.numericId, {
        name: input.name,
        description: input.description,
      });
      await reload();
      return toView(saved);
    },
    [reload],
  );

  const removeProject = useCallback(
    async (target: SimProjectWithType) => {
      if (!target.numericId) {
        throw new Error('项目不存在');
      }
      await deleteSimProject(target.numericId);
      await reload();
    },
    [reload],
  );

  const canDeleteProject = useCallback((project: SimProjectWithType) => {
    return Boolean(project.numericId) && (project.jobCount ?? 0) + (project.setCount ?? 0) === 0;
  }, []);

  return {
    projects,
    loading,
    createProject,
    renameProject,
    removeProject,
    canDeleteProject,
    reload,
  };
}
