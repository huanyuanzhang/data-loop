import { buildArtifactPreviewUrl } from '../api/onnxReplay';
import type { ArtifactNode } from '../types/onnxReplay';

export function findVideoByNames(nodes: ArtifactNode[] | undefined, names: string[]): ArtifactNode | null {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const walk = (list?: ArtifactNode[]): ArtifactNode | null => {
    for (const node of list ?? []) {
      if ((node.type === 'video' || node.name.toLowerCase().endsWith('.mp4')) && wanted.has(node.name.toLowerCase())) {
        return node;
      }
      const child = walk(node.children);
      if (child) {
        return child;
      }
    }
    return null;
  };
  return walk(nodes);
}

export function findFirstVideo(nodes: ArtifactNode[] | undefined): ArtifactNode | null {
  for (const node of nodes ?? []) {
    if (node.type === 'video' || node.name.toLowerCase().endsWith('.mp4')) {
      return node;
    }
    const child = findFirstVideo(node.children);
    if (child) {
      return child;
    }
  }
  return null;
}

export async function resolveArtifactPlayUrl(uri: string): Promise<string> {
  const response = await fetch(buildArtifactPreviewUrl(uri));
  if (!response.ok) {
    throw new Error(`视频预览失败（${response.status}）`);
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const payload = (await response.json()) as {
      kind?: string;
      playUrl?: string;
      downloadUrl?: string;
      message?: string;
    };
    if (payload.playUrl) {
      return payload.playUrl;
    }
    if (payload.downloadUrl) {
      return payload.downloadUrl;
    }
    throw new Error(payload.message || '无法生成视频播放地址');
  }
  return buildArtifactPreviewUrl(uri);
}
