import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Propage les erreurs des handlers async vers le middleware d'erreurs. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };
