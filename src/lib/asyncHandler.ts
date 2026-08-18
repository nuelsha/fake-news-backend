import type { NextFunction, Request, RequestHandler, Response } from "express"

/**
 * Express 4 does not catch rejections from async handlers; without this wrapper a
 * thrown error inside an async route hangs the request instead of reaching the
 * error middleware.
 */
export const asyncHandler =
  <Req extends Request = Request>(
    fn: (req: Req, res: Response, next: NextFunction) => Promise<unknown>,
  ): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req as Req, res, next)).catch(next)
  }
