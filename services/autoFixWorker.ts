/// <reference lib="webworker" />
/** Auto-fix off the page (services/autoFixRun.ts): told the project's dub and the limits, answers with what autoDirect made of it. */
import { autoDirect, type AutoFixLimits, type AutoFixState } from './autoDirector.ts';
import { packAutoFix } from './autoFixRun.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<{ state: AutoFixState; limits: AutoFixLimits }>) => {
  try {
    const { state, limits } = event.data;
    scope.postMessage({ packed: packAutoFix(state, autoDirect(state, limits)) });
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
