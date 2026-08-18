import type { Server } from "node:http"
import { createApp } from "./app"
import { config } from "./config"
import { connectDatabase, disconnectDatabase } from "./db/connection"
import { logger } from "./lib/logger"
import { closeQueue } from "./queue/analysisQueue"

async function main(): Promise<void> {
  await connectDatabase()

  const app = createApp()
  const server: Server = app.listen(config.PORT, () => {
    logger.info(
      {
        port: config.PORT,
        env: config.NODE_ENV,
        ai: config.aiEnabled ? config.AI_MODEL : "disabled",
        queue: config.queueEnabled ? "redis" : "inline",
      },
      `API listening on http://localhost:${config.PORT}`,
    )
    if (!config.aiEnabled) {
      logger.warn("ANTHROPIC_API_KEY is not set: article analysis will fail until it is configured")
    }
    if (!config.queueEnabled && config.isProduction) {
      logger.warn("REDIS_URL is not set: analysis runs in the API process, which will not survive a restart")
    }
  })

  registerShutdown(server)
}

/**
 * Drains in-flight requests before exiting. The previous version closed the database
 * on SIGINT but left the HTTP server running, so requests mid-flight failed on deploy.
 */
function registerShutdown(server: Server): void {
  let shuttingDown = false

  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, "Shutting down")

    const forceExit = setTimeout(() => {
      logger.error("Graceful shutdown timed out; exiting")
      process.exit(1)
    }, 15_000)
    forceExit.unref()

    server.close(async () => {
      try {
        await closeQueue()
        await disconnectDatabase()
        clearTimeout(forceExit)
        process.exit(0)
      } catch (error) {
        logger.error({ err: error }, "Error during shutdown")
        process.exit(1)
      }
    })
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"))
  process.on("SIGINT", () => void shutdown("SIGINT"))

  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection")
  })
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception; exiting")
    process.exit(1)
  })
}

main().catch((error) => {
  logger.fatal({ err: error }, "Failed to start server")
  process.exit(1)
})
