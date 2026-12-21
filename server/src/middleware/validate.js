import AppError from '../utils/AppError.js';

const toDetails = (issues) =>
  issues.map((i) => ({ field: i.path.map(String).join('.') || '_', message: i.message }));

/**
 * zod validation. Unknown keys are stripped (zod default). Results:
 *  body  -> req.body (replaced), params -> req.validatedParams, query -> req.validatedQuery.
 * Express 5: req.query is never mutated.
 */
export const validate = ({ body, params, query } = {}) => (req, res, next) => {
  const details = [];
  if (params) {
    const r = params.safeParse(req.params ?? {});
    if (r.success) req.validatedParams = r.data;
    else details.push(...toDetails(r.error.issues));
  }
  if (query) {
    const r = query.safeParse({ ...(req.query ?? {}) });
    if (r.success) req.validatedQuery = r.data;
    else details.push(...toDetails(r.error.issues));
  }
  if (body) {
    const r = body.safeParse(req.body ?? {});
    if (r.success) req.body = r.data;
    else details.push(...toDetails(r.error.issues));
  }
  if (details.length) return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', details));
  return next();
};

export default validate;
