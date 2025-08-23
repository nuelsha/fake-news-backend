import type { Request, Response, NextFunction } from "express"

export interface ApiError extends Error {
  statusCode?: number
  isOperational?: boolean
}

// Global error handling middleware
export const errorHandler = (error: ApiError, req: Request, res: Response, next: NextFunction): void => {
  console.error("Error occurred:", {
    message: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    body: req.body,
    params: req.params,
    query: req.query,
  })

  // Default error values
  let statusCode = error.statusCode || 500
  let message = error.message || "Internal Server Error"

  // Handle specific error types
  if (error.name === "ValidationError") {
    statusCode = 400
    message = "Validation Error"
  }

  if (error.name === "CastError") {
    statusCode = 400
    message = "Invalid ID format"
  }

  if (error.name === "MongoServerError" && (error as any).code === 11000) {
    statusCode = 409
    message = "Duplicate field value"
  }

  if (error.name === "JsonWebTokenError") {
    statusCode = 401
    message = "Invalid token"
  }

  if (error.name === "TokenExpiredError") {
    statusCode = 401
    message = "Token expired"
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === "development" && { stack: error.stack }),
  })
}

// 404 handler for undefined routes
export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
  })
}

// Async error wrapper
export const asyncHandler = (fn: Function) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}
