import express, { type Response } from "express"
import mongoose from "mongoose"
import { DataItem, Vote } from "../models"
import { authenticateToken, optionalAuth, type AuthenticatedRequest } from "../middleware/auth"

const router = express.Router()

// Get all data items (protected route)
router.get("/data", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Number.parseInt(req.query.page as string) || 1
    const limit = Number.parseInt(req.query.limit as string) || 10
    const sortBy = (req.query.sortBy as string) || "createdAt"
    const sortOrder = (req.query.sortOrder as string) || "desc"
    const search = req.query.search as string

    // Validate pagination parameters
    const validatedPage = Math.max(1, page)
    const validatedLimit = Math.min(Math.max(1, limit), 100) // Max 100 items per page
    const skip = (validatedPage - 1) * validatedLimit

    // Build query
    let query: any = {}

    if (search) {
      query = {
        $or: [
          { title: { $regex: search, $options: "i" } },
          { description: { $regex: search, $options: "i" } },
          { content: { $regex: search, $options: "i" } },
        ],
      }
    }

    // Validate sort parameters
    const validSortFields = ["createdAt", "updatedAt", "title", "upvotes", "downvotes", "totalVotes"]
    const validSortBy = validSortFields.includes(sortBy) ? sortBy : "createdAt"
    const validSortOrder = sortOrder === "asc" ? 1 : -1

    // Get data items with pagination
    const [items, totalCount] = await Promise.all([
      DataItem.find(query)
        .populate("author", "username email")
        .sort({ [validSortBy]: validSortOrder })
        .skip(skip)
        .limit(validatedLimit)
        .lean(),
      DataItem.countDocuments(query),
    ])

    const totalPages = Math.ceil(totalCount / validatedLimit)

    res.json({
      success: true,
      data: {
        items,
        pagination: {
          currentPage: validatedPage,
          totalPages,
          totalItems: totalCount,
          itemsPerPage: validatedLimit,
          hasNextPage: validatedPage < totalPages,
          hasPrevPage: validatedPage > 1,
        },
      },
    })
  } catch (error) {
    console.error("Get data items error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to fetch data items",
    })
  }
})

// Get single data item by ID (optional auth to show if user has voted)
router.get("/data/:id", optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params

    const item = await DataItem.findById(id).populate("author", "username email createdAt").lean()

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Data item not found",
      })
    }

    res.json({
      success: true,
      data: { item },
    })
  } catch (error) {
    console.error("Get data item error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to fetch data item",
    })
  }
})

// Create new data item (protected route)
router.post("/data", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { title, description, content } = req.body
    const userId = req.userId!

    // Validate required fields
    if (!title || !description || !content) {
      return res.status(400).json({
        success: false,
        message: "Title, description, and content are required",
      })
    }

    // Create new data item
    const dataItem = new DataItem({
      title: title.trim(),
      description: description.trim(),
      content: content.trim(),
      author: userId,
    })

    await dataItem.save()

    // Populate author information
    await dataItem.populate("author", "username email")

    res.status(201).json({
      success: true,
      message: "Data item created successfully",
      data: { item: dataItem },
    })
  } catch (error: any) {
    console.error("Create data item error:", error)

    // Handle validation errors
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((err: any) => err.message)
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: messages,
      })
    }

    res.status(500).json({
      success: false,
      message: "Failed to create data item",
    })
  }
})

// Update data item (protected route - only author can update)
router.put("/data/:id", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params
    const { title, description, content } = req.body
    const userId = req.userId!

    // Find the data item
    const dataItem = await DataItem.findById(id)

    if (!dataItem) {
      return res.status(404).json({
        success: false,
        message: "Data item not found",
      })
    }

    // Check if user is the author
    if (dataItem.author.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: "You can only update your own data items",
      })
    }

    // Update fields if provided
    if (title !== undefined) dataItem.title = title.trim()
    if (description !== undefined) dataItem.description = description.trim()
    if (content !== undefined) dataItem.content = content.trim()

    await dataItem.save()
    await dataItem.populate("author", "username email")

    res.json({
      success: true,
      message: "Data item updated successfully",
      data: { item: dataItem },
    })
  } catch (error: any) {
    console.error("Update data item error:", error)

    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((err: any) => err.message)
      return res.status(400).json({
        success: false,
        message: "Validation error",
        errors: messages,
      })
    }

    res.status(500).json({
      success: false,
      message: "Failed to update data item",
    })
  }
})

// Delete data item (protected route - only author can delete)
router.delete("/data/:id", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params
    const userId = req.userId!

    // Find the data item
    const dataItem = await DataItem.findById(id)

    if (!dataItem) {
      return res.status(404).json({
        success: false,
        message: "Data item not found",
      })
    }

    // Check if user is the author
    if (dataItem.author.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own data items",
      })
    }

    await DataItem.findByIdAndDelete(id)

    res.json({
      success: true,
      message: "Data item deleted successfully",
    })
  } catch (error) {
    console.error("Delete data item error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to delete data item",
    })
  }
})

// Get user's own data items (protected route)
router.get("/my-data", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!
    const page = Number.parseInt(req.query.page as string) || 1
    const limit = Number.parseInt(req.query.limit as string) || 10

    const validatedPage = Math.max(1, page)
    const validatedLimit = Math.min(Math.max(1, limit), 100)
    const skip = (validatedPage - 1) * validatedLimit

    const [items, totalCount] = await Promise.all([
      DataItem.find({ author: userId })
        .populate("author", "username email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(validatedLimit)
        .lean(),
      DataItem.countDocuments({ author: userId }),
    ])

    const totalPages = Math.ceil(totalCount / validatedLimit)

    res.json({
      success: true,
      data: {
        items,
        pagination: {
          currentPage: validatedPage,
          totalPages,
          totalItems: totalCount,
          itemsPerPage: validatedLimit,
          hasNextPage: validatedPage < totalPages,
          hasPrevPage: validatedPage > 1,
        },
      },
    })
  } catch (error) {
    console.error("Get user data items error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to fetch your data items",
    })
  }
})

// Vote on a data item (protected route)
router.post("/vote", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { itemId, voteType } = req.body
    const userId = req.userId!

    // Validate required fields
    if (!itemId || !voteType) {
      return res.status(400).json({
        success: false,
        message: "itemId and voteType are required",
      })
    }

    // Validate vote type
    if (!["upvote", "downvote"].includes(voteType)) {
      return res.status(400).json({
        success: false,
        message: "voteType must be either 'upvote' or 'downvote'",
      })
    }

    // Check if data item exists
    const dataItem = await DataItem.findById(itemId)
    if (!dataItem) {
      return res.status(404).json({
        success: false,
        message: "Data item not found",
      })
    }

    // Prevent users from voting on their own items
    if (dataItem.author.toString() === userId) {
      return res.status(403).json({
        success: false,
        message: "You cannot vote on your own data items",
      })
    }

    // Start a database session for transaction
    const session = await mongoose.startSession()
    let voteAction = ""

    try {
      await session.withTransaction(async () => {
        // Check if user has already voted on this item
        const existingVote = await Vote.findOne({
          user: userId,
          dataItem: itemId,
        }).session(session)

        let upvoteChange = 0
        let downvoteChange = 0

        if (existingVote) {
          if (existingVote.voteType === voteType) {
            // User is removing their vote (clicking same vote type again)
            await Vote.deleteOne({ _id: existingVote._id }).session(session)
            voteAction = "removed"

            if (voteType === "upvote") {
              upvoteChange = -1
            } else {
              downvoteChange = -1
            }
          } else {
            // User is changing their vote
            existingVote.voteType = voteType
            await existingVote.save({ session })
            voteAction = "changed"

            if (voteType === "upvote") {
              upvoteChange = 1
              downvoteChange = -1
            } else {
              upvoteChange = -1
              downvoteChange = 1
            }
          }
        } else {
          // User is casting a new vote
          const newVote = new Vote({
            user: userId,
            dataItem: itemId,
            voteType,
          })
          await newVote.save({ session })
          voteAction = "added"

          if (voteType === "upvote") {
            upvoteChange = 1
          } else {
            downvoteChange = 1
          }
        }

        // Update the data item vote counts
        await DataItem.findByIdAndUpdate(
          itemId,
          {
            $inc: {
              upvotes: upvoteChange,
              downvotes: downvoteChange,
            },
          },
          { session },
        )
      })

      // Get updated data item
      const updatedItem = await DataItem.findById(itemId).populate("author", "username email").lean()

      // Get user's current vote status
      const userVote = await Vote.findOne({
        user: userId,
        dataItem: itemId,
      }).lean()

      res.json({
        success: true,
        message: `Vote ${voteAction} successfully`,
        data: {
          item: updatedItem,
          userVote: userVote ? userVote.voteType : null,
        },
      })
    } finally {
      await session.endSession()
    }
  } catch (error) {
    console.error("Vote error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to process vote",
    })
  }
})

// Get user's vote status for a specific item (protected route)
router.get("/vote/:itemId", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { itemId } = req.params
    const userId = req.userId!

    // Check if data item exists
    const dataItem = await DataItem.findById(itemId)
    if (!dataItem) {
      return res.status(404).json({
        success: false,
        message: "Data item not found",
      })
    }

    // Get user's vote
    const userVote = await Vote.findOne({
      user: userId,
      dataItem: itemId,
    }).lean()

    res.json({
      success: true,
      data: {
        userVote: userVote ? userVote.voteType : null,
        hasVoted: !!userVote,
      },
    })
  } catch (error) {
    console.error("Get vote status error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to get vote status",
    })
  }
})

// Get user's voting history (protected route)
router.get("/my-votes", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!
    const page = Number.parseInt(req.query.page as string) || 1
    const limit = Number.parseInt(req.query.limit as string) || 10

    const validatedPage = Math.max(1, page)
    const validatedLimit = Math.min(Math.max(1, limit), 100)
    const skip = (validatedPage - 1) * validatedLimit

    const [votes, totalCount] = await Promise.all([
      Vote.find({ user: userId })
        .populate({
          path: "dataItem",
          populate: {
            path: "author",
            select: "username email",
          },
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(validatedLimit)
        .lean(),
      Vote.countDocuments({ user: userId }),
    ])

    const totalPages = Math.ceil(totalCount / validatedLimit)

    res.json({
      success: true,
      data: {
        votes,
        pagination: {
          currentPage: validatedPage,
          totalPages,
          totalItems: totalCount,
          itemsPerPage: validatedLimit,
          hasNextPage: validatedPage < totalPages,
          hasPrevPage: validatedPage > 1,
        },
      },
    })
  } catch (error) {
    console.error("Get user votes error:", error)
    res.status(500).json({
      success: false,
      message: "Failed to fetch your votes",
    })
  }
})

export default router
