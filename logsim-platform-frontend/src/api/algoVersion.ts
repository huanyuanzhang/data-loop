import http, { getData, postData } from './http';
import type { ApiResponse } from './types';
import type { AlgoVersion, SimTaskType } from '../types';

interface AlgoVersionDto {
  id: number;
  name: string;
  algoType?: string;
  image?: string;
  branch?: string;
  commitHash?: string;
  useSimTime?: boolean;
  status?: string;
  updatedAt?: string;
  packageBosUri?: string;
  packageSha256?: string;
  packageSizeBytes?: number;
  packageFileName?: string;
  packageUploadedAt?: string;
}

function toAlgoVersion(d: AlgoVersionDto): AlgoVersion {
  return {
    id: String(d.id),
    name: d.name,
    algoType: d.algoType,
    image: d.image ?? '',
    branch: d.branch ?? '',
    commit: d.commitHash ?? '',
    useSimTime: d.useSimTime ?? true,
    status: d.status === 'DEPRECATED' ? 'DEPRECATED' : 'ACTIVE',
    updatedAt: d.updatedAt ?? '',
    packageBosUri: d.packageBosUri,
    packageSha256: d.packageSha256,
    packageSizeBytes: d.packageSizeBytes,
    packageFileName: d.packageFileName,
    packageUploadedAt: d.packageUploadedAt,
  };
}

export async function fetchAlgoVersions(): Promise<AlgoVersion[]> {
  const data = await getData<AlgoVersionDto[]>('/algo/versions');
  return data.map(toAlgoVersion);
}

export async function fetchAlgoVersion(id: string): Promise<AlgoVersion> {
  const d = await getData<AlgoVersionDto>(`/algo/versions/${id}`);
  return toAlgoVersion(d);
}

export async function createAlgoVersion(body: {
  name: string;
  algoType: SimTaskType | string;
  image?: string;
  branch?: string;
  commitHash?: string;
  useSimTime?: boolean;
  status?: string;
}): Promise<AlgoVersion> {
  const d = await postData<AlgoVersionDto>('/algo/versions', body);
  return toAlgoVersion(d);
}

export async function updateAlgoVersion(
  id: string,
  body: {
    name: string;
    algoType?: SimTaskType | string;
    image?: string;
    branch?: string;
    commitHash?: string;
    useSimTime?: boolean;
    status?: string;
  },
): Promise<AlgoVersion> {
  const d = await postData<AlgoVersionDto>(`/algo/versions/${id}`, body);
  return toAlgoVersion(d);
}

export async function deleteAlgoVersion(id: string): Promise<void> {
  await postData<void>(`/algo/versions/${id}/delete`);
}

export async function uploadAlgoPackage(
  file: File,
  meta?: {
    name?: string;
    algoType?: SimTaskType | string;
    branch?: string;
    commitHash?: string;
    image?: string;
  },
  onUploadProgress?: (percent: number) => void,
): Promise<AlgoVersion> {
  const formData = new FormData();
  formData.append('file', file);
  if (meta?.name) formData.append('name', meta.name);
  if (meta?.algoType) formData.append('algoType', meta.algoType);
  if (meta?.branch) formData.append('branch', meta.branch);
  if (meta?.commitHash) formData.append('commitHash', meta.commitHash);
  if (meta?.image) formData.append('image', meta.image);

  const { data } = await http.post<ApiResponse<AlgoVersionDto>>('/algo/versions/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60 * 60 * 1000,
    onUploadProgress: (event) => {
      if (!onUploadProgress) return;
      const total = event.total ?? file.size;
      if (!total) {
        onUploadProgress(0);
        return;
      }
      onUploadProgress(Math.min(99, Math.round((event.loaded / total) * 100)));
    },
  });
  onUploadProgress?.(100);
  return toAlgoVersion(data.data);
}
