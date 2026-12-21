// Runs a snippet in a fresh process, for behaviour that depends on environment variables at start-up.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import env from '../../src/config/env.js';

const run = promisify(execFile);
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RESULT = '@@RESULT@@';

/**
 * Evaluates an ES module in a fresh process and returns what it passes to `done()`.
 * Empty strings (rather than missing keys) stop dotenv filling values in from .env.
 * MONGODB_URI is always the test database, so a non-test NODE_ENV can never reach the dev one.
 */
export async function inChild(code, vars = {}) {
  const script = `const done = (v) => process.stdout.write('${RESULT}' + JSON.stringify(v) + '${RESULT}');\n${code}`;
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], {
    cwd: SERVER_DIR,
    timeout: 60000,
    env: {
      ...process.env,
      NODE_OPTIONS: '',
      NODE_ENV: 'test',
      CLIENT_URL: '',
      RENDER_EXTERNAL_URL: '',
      TRUST_PROXY: '',
      SEED_ADMIN_PASSWORD: '',
      ORDER_EMAILS_ENABLED: '',
      ESEWA_ENABLED: '',
      STRIPE_SECRET_KEY: '',
      JWT_SECRET: 'child-process-test-secret-not-for-production',
      ESEWA_SECRET_KEY: 'child-process-test-key',
      ...vars,
      MONGODB_URI: env.MONGODB_URI,
      MONGODB_URI_TEST: env.MONGODB_URI,
    },
  });
  const out = stdout.split(RESULT)[1];
  if (out === undefined) throw new Error('child process returned no result');
  return JSON.parse(out);
}
