import type { SceneDefinition } from "./scene.ts";
import { sharedIpScene } from "./shared-ip.ts";
import { tokenBucketScene } from "./token-bucket-basics.ts";
import { windowEdgeScene } from "./window-edge.ts";

export const scenes: SceneDefinition[] = [tokenBucketScene, windowEdgeScene, sharedIpScene];

export function findScene(slug: string): SceneDefinition | undefined {
  return scenes.find((scene) => scene.slug === slug);
}
