import { spawnSync } from 'node:child_process';
import { buildSync } from 'esbuild';

// Isolate global fetch replacements, D1 instances and the preview store by suite.
// Check the compiler result before starting Node: empty stdin also exits with 0.
for (const suite of ['balance', 'failures', 'feed', 'probe', 'index', 'publish']) {
  const entry = `scripts/verify-geo-${suite}.ts`;
  console.log(`\n${entry}`);
  // Miniflare starts a Node worker which inherits execArgv. Never pass
  // --input-type=module to it (the worker loads a script from disk).
  const d1 = suite === 'balance' || suite === 'publish';
  const { outputFiles } = buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: d1 ? 'cjs' : 'esm', write: false });
  const result = spawnSync(process.execPath, d1 ? ['-'] : ['--input-type=module', '-'], {
    input: outputFiles[0].contents, stdio: ['pipe', 'inherit', 'inherit'], timeout: 45000, killSignal: 'SIGKILL',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
