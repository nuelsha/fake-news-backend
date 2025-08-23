import express from "express"
import cors from "cors"
import { config } from "./config"
import { connectDatabase } from "./database/connection"
import { errorHandler, notFoundHandler } from "./middleware/errorHandler"
// Importing routes
import authRoutes from "./routes/auth"
import dataRoutes from "./routes/data"
import testRoutes from "./routes/test"

const app = express()

// Middleware
app.use(cors())
app.use(express.json({ limit: "10mb" }))
app.use(express.urlencoded({ extended: true, limit: "10mb" }))

// Request logging middleware (development only)
if (process.env.NODE_ENV === "development") {
  app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`)
    next()
  })
}

// Routes
app.use("/", authRoutes)
app.use("/", dataRoutes)
app.use("/test", testRoutes)

// Basic health check route
app.get("/", (req, res) => {
  res.json({
    message: "Backend App API is running!",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    endpoints: {
      auth: ["/register", "/login", "/profile"],
      data: ["/data", "/data/:id", "/my-data"],
      voting: ["/vote", "/vote/:itemId", "/my-votes"],
      test: ["/test/health", "/test/db-test", "/test/stats", "/test/auth-test"],
    },
    documentation: {
      postman: "Import the API collection for testing",
      curl: "Use the provided cURL examples in README.md",
    },
  })
})

// Error handling middleware (must be last)
app.use(notFoundHandler)
app.use(errorHandler)

const startServer = async () => {
  try {
    // Connect to database
    await connectDatabase()

    // Start server
    app.listen(config.PORT, () => {
      console.log(`🚀 Server is running on port ${config.PORT}`)
      console.log(`🌍 Environment: ${process.env.NODE_ENV || "development"}`)
      console.log(`📚 API Documentation: http://localhost:${config.PORT}`)
      console.log(`🏥 Health Check: http://localhost:${config.PORT}/test/health`)

      if (process.env.NODE_ENV === "development") {
        console.log(`\n🔧 Development Tools:`)
        console.log(`   Database Stats: http://localhost:${config.PORT}/test/stats`)
        console.log(`   DB Connection Test: http://localhost:${config.PORT}/test/db-test`)
        console.log(`   Seed Database: npm run seed`)
      }
    })
  } catch (error) {
    console.error("❌ Failed to start server:", error)
    process.exit(1)
  }
}

startServer()

export default app
