import type { IApiKey, UserDocument } from "../models"

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate` / `optionalAuth`. */
      user?: UserDocument
      /** Set by `apiKeyAuth` when the caller presented a valid key instead of a JWT. */
      apiKey?: IApiKey
      /** Correlation id attached to every log line for this request. */
      id?: string
    }
  }
}

export {}
