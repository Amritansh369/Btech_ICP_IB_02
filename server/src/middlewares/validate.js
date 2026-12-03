import { AppError } from '../utils/appError.js';

export function validate(schema, target = 'body') {
  return (req, res, next) => {
    const parsed = schema.safeParse(req[target]);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
      const message = first ? `${path}${first.message}` : 'Validation failed';
      return next(new AppError(400, 'VALIDATION_ERROR', message));
    }
    req[target] = parsed.data;
    next();
  };
}
