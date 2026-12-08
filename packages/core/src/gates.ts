import { spawn } from 'node:child_process';
import type { GateConfig, GateResult } from './types.js';

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const OUTPUT_TAIL_CHARS = 8_000;

export interface GateEvents {
  onStart?(gate: GateConfig): void;
  onFinish?(result: GateResult): void;
}

/** Runs one gate command in `cwd` through the shell. Never throws. */
export function runGate(gate: GateConfig, cwd: string): Promise<GateResult> {
  const required = gate.required ?? true;
  const timeoutMs = gate.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const started = Date.now();
  let output = '';
  const append = (chunk: Buffer) => {
    output += chunk.toString('utf8');
    if (output.length > OUTPUT_TAIL_CHARS * 2) output = output.slice(-OUTPUT_TAIL_CHARS);
  };

  return new Promise((resolve) => {
    let timedOut = false;
    const child = spawn(gate.command, {
      cwd,
      shell: true,
      // Own process group so a timeout can kill the whole tree (ng → node → browsers).
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0', NG_CLI_ANALYTICS: 'false' },
    });
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        /* already exited */
      }
    }, timeoutMs);

    const finish = (exitCode: number | null, failureReason?: GateResult['failureReason']) => {
      clearTimeout(timer);
      const passed = !failureReason && exitCode === 0;
      resolve({
        name: gate.name,
        command: gate.command,
        required,
        passed,
        exitCode,
        durationMs: Date.now() - started,
        output: output.slice(-OUTPUT_TAIL_CHARS).trimEnd(),
        ...(passed ? {} : { failureReason: failureReason ?? 'exit-code' }),
      });
    };

    child.on('error', (err) => {
      append(Buffer.from(String(err)));
      finish(null, 'spawn-error');
    });
    child.on('close', (code) => finish(code, timedOut ? 'timeout' : undefined));
  });
}

/** Runs all gates in order (no fail-fast: the report shows every failure at once). */
export async function runGates(gates: GateConfig[], cwd: string, events: GateEvents = {}): Promise<GateResult[]> {
  const results: GateResult[] = [];
  for (const gate of gates) {
    events.onStart?.(gate);
    const result = await runGate(gate, cwd);
    events.onFinish?.(result);
    results.push(result);
  }
  return results;
}
