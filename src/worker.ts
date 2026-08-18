import { config } from "./config"
import { connectDatabase, disconnectDatabase } from "./db/connection"
import { logger } from "./lib/logger"
import { closeQueue, startAnalysisWorker } from "./queue/analysisQueue"

/**
 * The analysis consumer, run as its own process. Keeping it separate means a long
 * verification run cannot starve the API, and the two can be scaled independently.
 */
async function main(): Promise<void> {
  if (!config.queueEnabled) {
    logger.fatal("REDIS_URL is not set. Either configure Redis or run analysis inline via the API process.")
    process.exit(1)
  }
  if (!config.aiEnabled) {
    logger.fatal("ANTHROPIC_API_KEY is not set. The worker has nothing to run without it.")
    process.exit(1)
  }

  await connectDatabase()
  const worker = await startAnalysisWorker()

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Worker shutting down; finishing in-flight jobs")
    // close() waits for active jobs so a deploy does not abandon a half-paid analysis.
    await worker.close()
    await closeQueue()
    await disconnectDatabase()
    process.exit(0)
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"))
  process.on("SIGINT", () => void shutdown("SIGINT"))
}

main().catch((error) => {
  logger.fatal({ err: error }, "Worker failed to start")
  process.exit(1)
})
