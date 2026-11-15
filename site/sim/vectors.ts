// Loads the shared vector files from the repository's vectors/ folder.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface VectorOp {
  t_ms: number;
  op: string;
  cost?: number;
  key?: string;
  expect: Record<string, unknown>;
}

export interface VectorCase {
  name: string;
  config: Record<string, number>;
  ops?: VectorOp[];
  expect_config_error?: string;
}

export function loadVectorCases(algorithm: string): VectorCase[] {
  const path = fileURLToPath(new URL(`../../vectors/${algorithm}.json`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf-8")).cases as VectorCase[];
}
