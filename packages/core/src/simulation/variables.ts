/** Runtime variable values for the simulator. */
import type { Variable } from "../models/variable.js";

export type VariableValue = boolean | number | string;
export type VariableEnvironment = Record<string, VariableValue>;

/**
 * Initializes runtime variable environment from a project.
 * Uses both variable ID and variable Name as keys for flexible lookups.
 */
export function createVariableEnvironment(
  variables: Variable[],
  overrides?: Record<string, VariableValue>
): VariableEnvironment {
  const env: VariableEnvironment = {};

  for (const v of variables) {
    let val: VariableValue = v.initialValue;
    if (overrides && overrides[v.name] !== undefined) {
      val = overrides[v.name];
    } else if (overrides && overrides[v.id] !== undefined) {
      val = overrides[v.id];
    }
    env[v.id] = val;
    env[v.name] = val;
  }

  return env;
}
