import mongoose from "mongoose"
import bcrypt from "bcryptjs"
import { User, DataItem, Vote } from "../models"
import { config } from "../config"

const sampleUsers = [
  {
    username: "john_doe",
    email: "john@example.com",
    password: "password123",
  },
  {
    username: "jane_smith",
    email: "jane@example.com",
    password: "password123",
  },
  {
    username: "bob_wilson",
    email: "bob@example.com",
    password: "password123",
  },
]

const sampleDataItems = [
  {
    title: "Getting Started with Node.js",
    description: "A comprehensive guide to building backend applications with Node.js",
    content:
      "Node.js is a powerful runtime environment that allows you to run JavaScript on the server side. In this guide, we'll explore the fundamentals of building scalable backend applications...",
  },
  {
    title: "Understanding MongoDB Aggregation",
    description: "Learn how to use MongoDB's powerful aggregation framework",
    content:
      "MongoDB's aggregation framework is a powerful tool for data processing and analysis. It allows you to perform complex operations on your data collections...",
  },
  {
    title: "JWT Authentication Best Practices",
    description: "Security considerations when implementing JWT authentication",
    content:
      "JSON Web Tokens (JWT) are a popular method for handling authentication in modern web applications. However, there are several security considerations...",
  },
  {
    title: "Building RESTful APIs",
    description: "Design principles for creating maintainable REST APIs",
    content:
      "REST (Representational State Transfer) is an architectural style for designing networked applications. When building APIs, following REST principles...",
  },
  {
    title: "Database Indexing Strategies",
    description: "Optimize your database queries with proper indexing",
    content:
      "Database indexing is crucial for query performance. Understanding when and how to create indexes can significantly improve your application's speed...",
  },
]

export const seedDatabase = async (): Promise<void> => {
  try {
    console.log("🌱 Starting database seeding...")

    // Connect to database
    await mongoose.connect(config.MONGODB_URI)
    console.log("✅ Connected to MongoDB")

    // Clear existing data
    await Promise.all([User.deleteMany({}), DataItem.deleteMany({}), Vote.deleteMany({})])
    console.log("🗑️  Cleared existing data")

    // Create users
    const createdUsers = []
    for (const userData of sampleUsers) {
      const hashedPassword = await bcrypt.hash(userData.password, 12)
      const user = new User({
        ...userData,
        password: hashedPassword,
      })
      await user.save()
      createdUsers.push(user)
    }
    console.log(`👥 Created ${createdUsers.length} users`)

    // Create data items
    const createdItems = []
    for (let i = 0; i < sampleDataItems.length; i++) {
      const itemData = sampleDataItems[i]
      const randomAuthor = createdUsers[Math.floor(Math.random() * createdUsers.length)]

      const dataItem = new DataItem({
        ...itemData,
        author: randomAuthor._id,
      })
      await dataItem.save()
      createdItems.push(dataItem)
    }
    console.log(`📄 Created ${createdItems.length} data items`)

    // Create some sample votes
    const votesCreated = []
    for (const item of createdItems) {
      // Each item gets 1-3 random votes from different users
      const numVotes = Math.floor(Math.random() * 3) + 1
      const shuffledUsers = [...createdUsers].sort(() => 0.5 - Math.random())

      for (let i = 0; i < numVotes; i++) {
        const voter = shuffledUsers[i]

        // Skip if user is the author
        if (voter._id.toString() === item.author.toString()) continue

        const voteType = Math.random() > 0.3 ? "upvote" : "downvote" // 70% upvotes

        const vote = new Vote({
          user: voter._id,
          dataItem: item._id,
          voteType,
        })
        await vote.save()
        votesCreated.push(vote)

        // Update item vote counts
        if (voteType === "upvote") {
          item.upvotes += 1
        } else {
          item.downvotes += 1
        }
      }

      await item.save()
    }
    console.log(`🗳️  Created ${votesCreated.length} votes`)

    console.log("🎉 Database seeding completed successfully!")
    console.log("\n📊 Summary:")
    console.log(`   Users: ${createdUsers.length}`)
    console.log(`   Data Items: ${createdItems.length}`)
    console.log(`   Votes: ${votesCreated.length}`)

    console.log("\n🔑 Sample Login Credentials:")
    sampleUsers.forEach((user) => {
      console.log(`   Email: ${user.email} | Password: ${user.password}`)
    })
  } catch (error) {
    console.error("❌ Error seeding database:", error)
    throw error
  } finally {
    await mongoose.connection.close()
    console.log("🔌 Database connection closed")
  }
}

// Run seeding if this file is executed directly
if (require.main === module) {
  seedDatabase()
    .then(() => {
      console.log("✅ Seeding completed")
      process.exit(0)
    })
    .catch((error) => {
      console.error("❌ Seeding failed:", error)
      process.exit(1)
    })
}
