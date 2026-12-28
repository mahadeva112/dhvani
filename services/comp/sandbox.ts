import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { Env, EValue } from './expression.ts';

let engine: QuickJSWASMModule | undefined;
let loading: Promise<void> | undefined;

/** The values put on the globals, the expression's own code run, and what it returns as JSON. */
const programOf = (input: string, body: string) =>
  'Object.assign(globalThis, JSON.parse(' +
  JSON.stringify(input) +
  '));\n' +
  'JSON.stringify((function(){ "use strict";\n' +
  body +
  '\n})())';

/**
 * A little of everything expressions use. The engine compiles each part of
 * itself the first time it is needed, which takes most of an expression's
 * 20 ms on a busy computer. Run as the engine loads, that is never counted
 * against the first expression.
 */
const WARM_UP =
  'const f=(a,b=1)=>a*b; let v=0; for(let i=0;i<3;i++)v+=f(i); const {x,...r}={x:1,y:2};' +
  'const a=[3,1,2].map(n=>Math.sin(n)+Math.pow(n,2)).filter(n=>n>0).sort((p,q)=>p-q);' +
  'return [v+x+r.y+time, `${a.length}`.split("").join("")+(1.25).toFixed(1), a.length>2&&Math.random()<2]';
const warmUp = (made: QuickJSWASMModule) => {
  const runtime = made.newRuntime();
  try {
    const vm = runtime.newContext();
    try {
      const result = vm.evalCode(programOf('{"time":0}', WARM_UP));
      ('value' in result ? result.value : result.error).dispose();
    } finally {
      vm.dispose();
    }
  } finally {
    runtime.dispose();
  }
};

export function loadSandbox() {
  return (loading ??= Promise.all([import('quickjs-emscripten-core'), import('@jitl/quickjs-singlefile-mjs-release-sync')])
    .then(async ([core, variant]) => {
      const made = await core.newQuickJSWASMModuleFromVariant(variant.default);
      warmUp(made);
      engine = made;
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
    ['time', 'value', 'velocity', 'index', 'audioLevel', 'beat', 'music', 'voice', 'textIndex', 'textTotal', 'inPoint', 'outPoint', 'thisComp', 'thisLayer']
      .filter((key) => env[key] !== undefined)
      .map((key) => [key, env[key]])
  );
  const input = JSON.stringify(data);
  if (input.length > 131072) throw new Error('Expression input too large.');
  const runtime = engine.newRuntime();
  try {
    runtime.setMemoryLimit(8 * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);
    const vm = runtime.newContext();
    try {
      const program = programOf(input, src.slice(3));
      // Counted from here: only the expression's own work is held to its time.
      const deadline = performance.now() + 20;
      runtime.setInterruptHandler(() => performance.now() > deadline);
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
