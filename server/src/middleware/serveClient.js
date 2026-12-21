import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';

const DEFAULT_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/dist');

/** Helmet CSP directives for the served React site (merged over helmet's defaults). */
export function cspDirectives() {
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'], // admins can enter any https image URL
    connectSrc: ["'self'"],
    // The browser posts a form to eSewa, and redirects after that post are checked too.
    formAction: ["'self'", new URL(env.ESEWA_GATEWAY_URL).origin, 'https://*.esewa.com.np'],
    frameAncestors: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
  };
}

/**
 * Serve the built React site from the API's origin. Mount after the /api routes and before notFound.
 * Returns false (and mounts nothing) when there is no build in distDir.
 */
export function mountClient(app, distDir = DEFAULT_DIST) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) return false;

  // Vite puts a content hash in these file names, so they can be cached forever.
  app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '1y', immutable: true, index: false, redirect: false }));
  app.use(
    express.static(distDir, {
      redirect: false,
      setHeaders: (res, file) => {
        if (path.basename(file) === 'index.html') res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  // SPA fallback: client-side routes get index.html; /api and missing files fall through to the 404.
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || /^\/api(\/|$)/i.test(req.path)) return next();
    let file;
    try {
      file = path.posix.basename(decodeURIComponent(req.path));
    } catch {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Malformed URL'));
    }
    if (file.includes('.')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile('index.html', { root: distDir });
  });
  return true;
}
