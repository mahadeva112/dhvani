import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { Env, EValue } from './expression.ts';

let engine: QuickJSWASMModule | undefined;
let loading: Promise<void> | undefined;
export function loadSandbox() {
  return (loading ??= Promise.all([import('quickjs-emscripten-core'), import('@jitl/quickjs-singlefile-mjs-release-sync')])
    .then(async ([core, variant]) => {
      engine = await core.newQuickJSWASMModuleFromVariant(variant.default);
    })
    .catch((error) => {
      loading = undefined;
      throw error;
    }));
}

export function usesSandbox(o: unknown): boolean {
  if (!o || typeof o !== 'object') return false;
  return Object.entries(o).some(
    ([k, v]) => ((k === 'x' || k === 'amount') && typeof v === 'string' && v.startsWith('js:')) || usesSandbox(v)
  );
}

// Fresh VM per evaluation. Pass only data across the boundary, never host
// functions, DOM objects or handles to the editor's project.
export function runSandbox(src: string, env: Env): EValue {
  if (!engine) throw new Error('JavaScript engine is loading.');
  if (src.length > 12000) throw new Error('JavaScript expression exceeds 12000 characters.');
  const data = Object.fromEntries(
    ['time', 'value', 'velocity', 'index', 'audioLevel', 'beat', 'textIndex', 'textTotal', 'inPoint', 'outPoint', 'thisComp', 'thisLayer']
      .filter((key) => env[key] !== undefined)
      .map((key) => [key, env[key]])
  );
  const input = JSON.stringify(data);
  if (input.length > 131072) throw new Error('Expression input too large.');
  const runtime = engine.newRuntime();
  try {
    runtime.setMemoryLimit(8 * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);
    const deadline = performance.now() + 20;
    runtime.setInterruptHandler(() => performance.now() > deadline);
    const vm = runtime.newContext();
    try {
      const program =
        'Object.assign(globalThis, JSON.parse(' +
        JSON.stringify(input) +
        '));\n' +
        'JSON.stringify((function(){ "use strict";\n' +
        src.slice(3) +
        '\n})())';
      const result = vm.evalCode(program);
      if (!('value' in result)) {
        result.error.dispose();
        throw new Error('JavaScript failed or exceeded its time or memory limit.');
      }
      try {
        if (vm.typeof(result.value) !== 'string') throw new Error('Use return in a js: expression.');
        const out = vm.getString(result.value);
        if (out.length > 16384) throw new Error('Expression result too large.');
        const value = JSON.parse(out);
        const scalar = (x: unknown) => typeof x === 'string' || typeof x === 'boolean' || Number.isFinite(x);
        if (scalar(value) || (Array.isArray(value) && value.length <= 128 && value.every(scalar))) return value;
        throw new Error('Return a number, text, boolean or vector.');
      } finally {
        result.value.dispose();
      }
    } finally {
      vm.dispose();
    }
  } finally {
    runtime.dispose();
  }
}
