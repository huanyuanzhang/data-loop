import type { ScenarioRecord, SimJobCase } from '../types';

export function buildBagSceneNameMap(scenarios: ScenarioRecord[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const scenario of scenarios) {
    map[scenario.dataId] = scenario.name;
  }
  return map;
}

export function enrichCasesWithSceneNames(
  cases: SimJobCase[],
  sceneNameByBag: Record<string, string>,
  bags: ScenarioRecord[] = [],
): SimJobCase[] {
  const bagByName = Object.fromEntries(bags.map((bag) => [bag.dataId, bag]));
  return cases.map((item) => {
    const bag = bagByName[item.bagName];
    return {
      ...item,
      dataId: item.dataId || item.bagName,
      sceneName: sceneNameByBag[item.bagName] ?? item.sceneName ?? item.bagName,
      pingcodeNumber: item.pingcodeNumber || bag?.pingcodeNumber || null,
    };
  });
}
