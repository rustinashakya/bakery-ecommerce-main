import env, { assertEnv } from './src/config/env.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import { EXPIRY_JOB_INTERVAL_MS } from './src/config/business.js';
import app from './src/app.js';
import { seedIfEmpty } from './seed/seed.js';
import { expireStaleEsewaOrders } from './src/services/order.service.js';

async function start() {
  assertEnv();
  await connectDB();
  // eslint-disable-next-line no-console
  console.log(`[db] connected (${new URL(env.MONGODB_URI).pathname.slice(1)})`);

  if (!env.ORDER_EMAILS_ENABLED) console.log('[email] order emails are off (ORDER_EMAILS_ENABLED)');

  if (env.SEED_IF_EMPTY) await seedIfEmpty();

  // Unpaid eSewa order expiry job — server only, never in app.js / tests.
  let timer = null;
  if (!env.isTest) {
    const runJob = () =>
      expireStaleEsewaOrders()
        .then((n) => n && console.log(`[jobs] expired ${n} unpaid eSewa order(s)`))
        .catch((err) => console.error('[jobs] expiry failed:', err.message));
    runJob();
    timer = setInterval(runJob, EXPIRY_JOB_INTERVAL_MS);
    timer.unref();
  }

  const server = app.listen(env.PORT, () => {
    console.log(`[server] Artisan Bakery API listening on http://localhost:${env.PORT}/api (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} received, shutting down`);
    if (timer) clearInterval(timer);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});
