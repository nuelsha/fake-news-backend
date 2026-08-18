import mongoose from "mongoose"
import { config } from "../config"
import { logger } from "../lib/logger"

mongoose.set("strictQuery", true)

export async function connectDatabase(uri: string = config.MONGODB_URI): Promise<void> {
  mongoose.connection.on("error", (error) => logger.error({ err: error }, "MongoDB connection error"))
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"))
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"))

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
    retryWrites: true,
  })

  logger.info({ host: mongoose.connection.host, db: mongoose.connection.name }, "MongoDB connected")
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.connection.close()
  logger.info("MongoDB connection closed")
}

export function isDatabaseHealthy(): boolean {
  return mongoose.connection.readyState === 1
}

/**
 * Multi-document writes need a session, but transactions require a replica set.
 * Standalone mongod is a legitimate dev setup, so fall back to running the same
 * work without a session instead of failing every vote with a 500.
 */
export async function withTransaction<T>(fn: (session?: mongoose.ClientSession) => Promise<T>): Promise<T> {
  if (!supportsTransactions()) return fn(undefined)

  const session = await mongoose.startSession()
  try {
    let result: T
    await session.withTransaction(async () => {
      result = await fn(session)
    })
    return result!
  } finally {
    await session.endSession()
  }
}

let transactionSupport: boolean | null = null

function supportsTransactions(): boolean {
  if (transactionSupport !== null) return transactionSupport
  // A replica set name is present only when the server is part of one.
  const topology = (mongoose.connection.db as unknown as { s?: { options?: { replicaSet?: string } } })?.s
  const client = mongoose.connection.getClient() as unknown as {
    topology?: { s?: { description?: { type?: string } } }
  }
  const type = client?.topology?.s?.description?.type
  transactionSupport =
    Boolean(topology?.options?.replicaSet) || type === "ReplicaSetWithPrimary" || type === "Sharded"
  if (!transactionSupport) {
    logger.warn("MongoDB is not a replica set; multi-document writes will run without a transaction")
  }
  return transactionSupport
}

/** Test helper: forces the next call to re-detect topology. */
export function resetTransactionSupportCache(): void {
  transactionSupport = null
}
