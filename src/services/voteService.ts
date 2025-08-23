import mongoose from "mongoose"
import { DataItem, Vote } from "../models"

export interface VoteResult {
  success: boolean
  action: "added" | "removed" | "changed"
  item: any
  userVote: string | null
}

export class VoteService {
  static async processVote(userId: string, itemId: string, voteType: "upvote" | "downvote"): Promise<VoteResult> {
    const session = await mongoose.startSession()

    try {
      const result: VoteResult = {
        success: false,
        action: "added",
        item: null,
        userVote: null,
      }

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
            // Remove vote
            await Vote.deleteOne({ _id: existingVote._id }).session(session)
            result.action = "removed"
            result.userVote = null

            if (voteType === "upvote") {
              upvoteChange = -1
            } else {
              downvoteChange = -1
            }
          } else {
            // Change vote
            existingVote.voteType = voteType
            await existingVote.save({ session })
            result.action = "changed"
            result.userVote = voteType

            if (voteType === "upvote") {
              upvoteChange = 1
              downvoteChange = -1
            } else {
              upvoteChange = -1
              downvoteChange = 1
            }
          }
        } else {
          // Add new vote
          const newVote = new Vote({
            user: userId,
            dataItem: itemId,
            voteType,
          })
          await newVote.save({ session })
          result.action = "added"
          result.userVote = voteType

          if (voteType === "upvote") {
            upvoteChange = 1
          } else {
            downvoteChange = 1
          }
        }

        // Update the data item vote counts
        const updatedItem = await DataItem.findByIdAndUpdate(
          itemId,
          {
            $inc: {
              upvotes: upvoteChange,
              downvotes: downvoteChange,
            },
          },
          { session, new: true },
        ).populate("author", "username email")

        result.item = updatedItem
        result.success = true
      })

      return result
    } finally {
      await session.endSession()
    }
  }

  static async getUserVoteStatus(userId: string, itemId: string) {
    const vote = await Vote.findOne({
      user: userId,
      dataItem: itemId,
    }).lean()

    return {
      userVote: vote ? vote.voteType : null,
      hasVoted: !!vote,
    }
  }

  static async getItemVoteStats(itemId: string) {
    const [upvotes, downvotes] = await Promise.all([
      Vote.countDocuments({ dataItem: itemId, voteType: "upvote" }),
      Vote.countDocuments({ dataItem: itemId, voteType: "downvote" }),
    ])

    return {
      upvotes,
      downvotes,
      totalVotes: upvotes + downvotes,
    }
  }
}
