import mongoose from 'mongoose';
import env from './env.js';

/**
 * Connect to MongoDB. In NODE_ENV=test, refuses to connect to a database whose
 * name does not contain "test" (protects the dev DB from test resets).
 */
export async function connectDB(uri = env.MONGODB_URI) {
  if (env.isTest && !/test/i.test(new URL(uri).pathname)) {
    throw new Error(`Refusing to connect to non-test database in NODE_ENV=test: ${new URL(uri).pathname}`);
  }
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  await syncIndexes();
  return mongoose.connection;
}

/** Build indexes for every registered model (ensures unique constraints exist). */
export async function syncIndexes() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

/** Delete all documents in every collection. Test-only helper for QA. */
export async function clearDatabase() {
  if (!env.isTest) throw new Error('clearDatabase() is only allowed when NODE_ENV=test');
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
  // In-memory caches derived from the DB must not leak between tests.
  const [{ invalidateSettingsCache }, { resetGatewayStatusCache }] = await Promise.all([
    import('../services/settings.service.js'),
    import('../services/gatewayStatus.service.js'),
  ]);
  invalidateSettingsCache();
  resetGatewayStatusCache();
}

export default connectDB;
