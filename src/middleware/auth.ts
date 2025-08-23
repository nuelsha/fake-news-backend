import type { Request, Response, NextFunction } from "express"
import jwt from "jsonwebtoken"
import { User, type IUser } from "../models"
import { config } from "../config"

// Extend Express Request interface to include user
export interface AuthenticatedRequest extends Request {
  user?: IUser
  userId?: string
}

// JWT verification middleware
export const authenticateToken = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Access token required. Please provide a valid Bearer token.",
      })
      return
    }

    const token = authHeader.substring(7) // Remove "Bearer " prefix

    if (!token) {
      res.status(401).json({
        success: false,
        message: "Access token required",
      })
      return
    }

    // Verify JWT token
    const decoded = jwt.verify(token, config.JWT_SECRET) as any

    // Find user in database
    const user = await User.findById(decoded.userId)

    if (!user) {
      res.status(401).json({
        success: false,
        message: "Invalid token: User not found",
      })
      return
    }

    // Add user information to request object
    req.user = user
    req.userId = user._id.toString()

    next()
  } catch (error: any) {
    console.error("Authentication error:", error)

    // Handle specific JWT errors
    if (error.name === "JsonWebTokenError") {
      res.status(401).json({
        success: false,
        message: "Invalid token format",
      })
      return
    }

    if (error.name === "TokenExpiredError") {
      res.status(401).json({
        success: false,
        message: "Token has expired. Please login again.",
      })
      return
    }

    if (error.name === "NotBeforeError") {
      res.status(401).json({
        success: false,
        message: "Token not active yet",
      })
      return
    }

    res.status(500).json({
      success: false,
      message: "Authentication failed",
    })
  }
}

// Optional authentication middleware (doesn't fail if no token)
export const optionalAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      // No token provided, continue without authentication
      next()
      return
    }

    const token = authHeader.substring(7)

    if (!token) {
      next()
      return
    }

    // Verify JWT token
    const decoded = jwt.verify(token, config.JWT_SECRET) as any
    const user = await User.findById(decoded.userId)

    if (user) {
      req.user = user
      req.userId = user._id.toString()
    }

    next()
  } catch (error) {
    // If token is invalid, continue without authentication
    console.warn("Optional auth failed:", error)
    next()
  }
}

// Role-based authorization middleware (for future use)
export const requireRole = (roles: string[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      })
      return
    }

    // For now, we don't have roles in our User model
    // This is a placeholder for future role-based access control
    next()
  }
}
