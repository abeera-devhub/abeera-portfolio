// Starts dev/server.js in offline mode on a free port for a test file, and stops it afterwards.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const seed = JSON.parse(readFileSync(new URL('../mock-seed.json', import.meta.url), 'utf8'));

export async function startServer(port) {
  const child = spawn(process.execPath, ['server.js', '--mock'], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (d) => { errors += d; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('running at')) resolve(); });
    child.on('exit', (code) => reject(new Error(`server exited (${code}): ${errors}`)));
  });
  return { base: `http://localhost:${port}`, stop: () => child.kill(), logs: () => errors };
}
