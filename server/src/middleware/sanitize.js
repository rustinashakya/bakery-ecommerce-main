/** Recursively removes keys starting with "$" or containing "." (NoSQL operator injection). */
export function stripDangerousKeys(value) {
  if (Array.isArray(value)) {
    value.forEach(stripDangerousKeys);
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) delete value[key];
      else stripDangerousKeys(value[key]);
    }
  }
  return value;
}

/** Sanitises req.body and req.params in place. req.query (read-only in Express 5) is handled by zod. */
export function sanitize(req, res, next) {
  if (req.body && typeof req.body === 'object') stripDangerousKeys(req.body);
  if (req.params && typeof req.params === 'object') stripDangerousKeys(req.params);
  next();
}

export default sanitize;
