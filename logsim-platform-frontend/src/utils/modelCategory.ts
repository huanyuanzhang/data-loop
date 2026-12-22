import type { ModelVersion } from '../types/onnxReplay';

export const MODEL_CATEGORY_OPTIONS = ['AVM', 'FUMT', 'LOD', 'FISHOD', 'FUOD', 'VLD', 'OCC', 'TAN', 'DEMO'] as const;

export function getModelCategory(model: Pick<ModelVersion, 'name' | 'modelType'>) {
  const stored = (model.modelType || model.name).trim().toUpperCase();
  return MODEL_CATEGORY_OPTIONS.find((category) => stored.includes(category)) || stored;
}
