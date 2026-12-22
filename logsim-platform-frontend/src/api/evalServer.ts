import { getData, postData } from './http';

export interface EvalServer {
  serverId: string;
  host: string;
  agentPort: number;
  labels?: string;
  status?: string;
  /** NOT_DEPLOYED | ONLINE | OFFLINE | ERROR | UNKNOWN */
  agentDeployStatus?: string;
  agentVersion?: string;
  lastHeartbeat?: string;
  currentPullImage?: string;
  sshUser?: string;
  /** Always masked as ****** when a password is stored */
  sshPassword?: string | null;
  hasSshPassword?: boolean;
  remoteDir?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EvalImagePullJob {
  id: number;
  evaluationId?: number;
  imageUrl: string;
  serverId: string;
  status: string;
  message?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt?: string;
}

export async function fetchEvalServers(): Promise<EvalServer[]> {
  return getData<EvalServer[]>('/runtime/eval-servers');
}

export async function registerEvalServer(body: {
  serverId: string;
  host: string;
  agentPort?: number;
  labels?: string;
  agentVersion?: string;
  sshUser?: string;
  sshPassword?: string;
  remoteDir?: string;
}): Promise<EvalServer> {
  return postData<EvalServer>('/runtime/eval-servers', body);
}

export async function deleteEvalServer(serverId: string): Promise<void> {
  await postData<void>(`/runtime/eval-servers/${encodeURIComponent(serverId)}/delete`);
}

export async function probeEvalServerHealth(serverId: string): Promise<{
  reachable: boolean;
  server: EvalServer;
  health?: Record<string, unknown>;
  error?: string;
}> {
  return getData(`/runtime/eval-servers/${encodeURIComponent(serverId)}/health`);
}

export async function fetchRecentPullJobs(limit = 50): Promise<EvalImagePullJob[]> {
  return getData<EvalImagePullJob[]>('/runtime/eval-servers/pull-jobs', { limit });
}

export async function fetchEvaluationPullJobs(
  evaluationId: string,
  limit = 50,
): Promise<EvalImagePullJob[]> {
  return getData<EvalImagePullJob[]>(`/evaluations/${evaluationId}/pull-jobs`, { limit });
}

export async function triggerEvaluationPull(
  evaluationId: string,
  labels?: string,
): Promise<EvalImagePullJob[]> {
  return postData<EvalImagePullJob[]>(
    `/evaluations/${evaluationId}/pull${labels ? `?labels=${encodeURIComponent(labels)}` : ''}`,
  );
}

export interface EvalServerProvisionCommand {
  serverId?: string;
  host: string;
  agentPort?: number;
  labels?: string;
  platformUrl?: string;
  sshUser?: string;
  sshPassword?: string;
  remoteDir?: string;
}

export interface EvalServerProvisionStep {
  name: string;
  ok: boolean;
  detail?: string;
  durationMs?: number;
}

export interface EvalServerProvisionResult {
  ok: boolean;
  reachable: boolean;
  server: EvalServer;
  steps: EvalServerProvisionStep[];
  message?: string;
  installScript?: string;
}

export async function provisionEvalServer(
  body: EvalServerProvisionCommand,
): Promise<EvalServerProvisionResult> {
  return postData<EvalServerProvisionResult>('/runtime/eval-servers/provision', body);
}

export async function bootstrapEvalServer(
  serverId: string,
  body?: { sshUser?: string; sshPassword?: string; remoteDir?: string },
): Promise<EvalServerProvisionResult> {
  return postData<EvalServerProvisionResult>(
    `/runtime/eval-servers/${encodeURIComponent(serverId)}/bootstrap`,
    body ?? {},
  );
}

export async function fetchEvalInstallScript(
  body: EvalServerProvisionCommand,
): Promise<{ script: string }> {
  return postData<{ script: string }>('/runtime/eval-servers/install-script', body);
}
