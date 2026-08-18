import { MongoMemoryServer } from "mongodb-memory-server"
import { afterAll, afterEach, beforeAll } from "vitest"

// Must be set before anything imports src/config, which validates the environment
// at module load and exits the process when it is incomplete.
process.env.NODE_ENV = "test"
process.env.LOG_LEVEL = "silent"
process.env.JWT_SECRET = "test-secret-that-is-long-enough-to-pass-validation-0001"
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-long-enough-to-pass-validation-02"
process.env.CORS_ORIGINS = "http://localhost:3000"
// src/config validates the environment at import time, and test files import the app
// before any hook runs, so a placeholder has to satisfy the schema up front. The real
// in-memory URI is passed to connectDatabase below.
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/placeholder"
delete process.env.ANTHROPIC_API_KEY
delete process.env.REDIS_URL

let mongo: MongoMemoryServer

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()

  const { connectDatabase } = await import("../src/db/connection")
  await connectDatabase(mongo.getUri("fake-news-test"))
})

afterEach(async () => {
  const mongoose = (await import("mongoose")).default
  const collections = await mongoose.connection.db!.collections()
  await Promise.all(collections.map((collection) => collection.deleteMany({})))
})

afterAll(async () => {
  const { disconnectDatabase } = await import("../src/db/connection")
  await disconnectDatabase()
  await mongo.stop()
})
