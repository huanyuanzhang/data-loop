import { getData, postData } from './http';
import type { SceneEvalCatalogItem } from '../types';

export function fetchSceneEvalCatalog(): Promise<SceneEvalCatalogItem[]> {
  return getData<SceneEvalCatalogItem[]>('/scene-eval-catalog');
}

export function saveSceneEvalCatalog(items: SceneEvalCatalogItem[]): Promise<SceneEvalCatalogItem[]> {
  return postData<SceneEvalCatalogItem[]>('/scene-eval-catalog', { items });
}
