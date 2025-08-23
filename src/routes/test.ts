import express, { type Request, type Response } from "express"
import { User, DataItem, Vote } from "../models"
import { authenticateToken, type AuthenticatedRequest } from "../middleware/auth"

const router = express.Router()

// Health check endpoint
router.get("/health", (req: Request, res: Response) => {
  res.json({
    success: true,
    message: "Server is healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || "development",
  })
})

// Database connection test
router.get("/db-test", async (req: Request, res: Response) => {
  try {
    const [userCount, itemCount, voteCount] = await Promise.all([
      User.countDocuments(),
      DataItem.countDocuments(),
      Vote.countDocuments(),
    ])

    res.json({
      success: true,
      message: "Database connection successful",
      data: {
        collections: {
          users: userCount,
          dataItems: itemCount,
          votes: voteCount,
        },
      },
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Database connection failed",
      error: error instanceof Error ? error.message : "Unknown error",
    })
  }
})

// API stats endpoint
router.get("/stats", async (req: Request, res: Response) => {
  try {
    const [totalUsers, totalItems, totalVotes, totalUpvotes, totalDownvotes, mostVotedItem, recentItems] =
      await Promise.all([
        User.countDocuments(),
        DataItem.countDocuments(),
        Vote.countDocuments(),
        Vote.countDocuments({ voteType: "upvote" }),
        Vote.countDocuments({ voteType: "downvote" }),
        DataItem.findOne().sort({ totalVotes: -1 }).populate("author", "username"),
        DataItem.find().sort({ createdAt: -1 }).limit(5).populate("author", "username"),
      ])

    res.json({
      success: true,
      data: {
        overview: {
          totalUsers,
          totalItems,
          totalVotes,
          totalUpvotes,
          totalDownvotes,
        },
        mostVotedItem,
        recentItems,
      },
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch stats",
      error: error instanceof Error ? error.message : "Unknown error",
    })
  }
})

// Test authentication endpoint
router.get("/auth-test", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    success: true,
    message: "Authentication test successful",
    user: {
      id: req.user?._id,
      username: req.user?.username,
      email: req.user?.email,
    },
  })
})

// Reset database endpoint (development only)
router.post("/reset-db", async (req: Request, res: Response) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      message: "Database reset not allowed in production",
    })
  }

  try {
    await Promise.all([User.deleteMany({}), DataItem.deleteMany({}), Vote.deleteMany({})])

    res.json({
      success: true,
      message: "Database reset successful",
    })
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Database reset failed",
      error: error instanceof Error ? error.message : "Unknown error",
    })
  }
})

export default router
