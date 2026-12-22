export const SCENARIO_LIBRARY_PATH = '/scenario/library';
export const DATA_LOGS_PATH = '/data/logs';

export function buildScenarioLibraryDetailPath(id: string) {
  return `${SCENARIO_LIBRARY_PATH}/${id}`;
}

export function buildDataLogsPath(params?: { scenarioId?: string; name?: string }) {
  const qs = new URLSearchParams();
  if (params?.scenarioId) qs.set('scenarioId', params.scenarioId);
  if (params?.name) qs.set('name', params.name);
  const query = qs.toString();
  return query ? `${DATA_LOGS_PATH}?${query}` : DATA_LOGS_PATH;
}
