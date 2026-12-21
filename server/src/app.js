import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import env from './config/env.js';
import './models/index.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { globalLimiter } from './middleware/rateLimiters.js';
import { sanitize } from './middleware/sanitize.js';
import { cspDirectives, mountClient } from './middleware/serveClient.js';
import apiRoutes from './routes/index.js';

/** Express app (no listen) — imported by server.js and Supertest. */
const app = express();

app.disable('x-powered-by');
// Behind a reverse proxy (Render, Nginx…) trust that many hops so rate limits key on the real client IP.
if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);
app.set('query parser', 'simple'); // flat string values only (no nested objects from qs)
app.use(helmet({ contentSecurityPolicy: { directives: cspDirectives() } }));
app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(sanitize);

app.use('/api', globalLimiter, apiRoutes);

// In production the API also serves the built React site (client/dist), if there is one.
if (env.isProduction) mountClient(app);

app.use(notFound);
app.use(errorHandler);

export { app };
export default app;
