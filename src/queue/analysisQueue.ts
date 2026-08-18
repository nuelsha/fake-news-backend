import { Queue, Worker, type Job } from "bullmq"
import IORedis, { type Redis } from "ioredis"
import { config } from "../config"
import { logger } from "../lib/logger"

export interface AnalysisJob {
  articleId: string
}

export const ANALYSIS_QUEUE = "article-analysis"

let connection: Redis | null = null
let queue: Queue<AnalysisJob> | null = null

function redis(): Redis {
  connection ??= new IORedis(config.REDIS_URL!, { maxRetriesPerRequest: null })
  return connection
}

function getQueue(): Queue<AnalysisJob> {
  queue ??= new Queue<AnalysisJob>(ANALYSIS_QUEUE, {
    connection: redis(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 15_000 },
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  })
  return queue
}

/**
 * Analysis takes tens of seconds and costs money per run, so it never happens inside
 * a request. With Redis configured it goes to BullMQ; without it, the job runs in
 * this process on the next tick, which keeps local development a one-command affair.
 */
export async function enqueueAnalysis(articleId: string): Promise<void> {
  if (config.queueEnabled) {
    // jobId dedupes: submitting the same article twice does not pay for two analyses.
    await getQueue().add("analyze", { articleId }, { jobId: `analysis:${articleId}` })
    return
  }

  setImmediate(() => {
    void runInline(articleId)
  })
}

async function runInline(articleId: string): Promise<void> {
  const { analyzeArticle } = await import("../services/analysisService")
  try {
    await analyzeArticle(articleId)
  } catch (error) {
    // analyzeArticle already recorded the failure on the article and logged it.
    logger.debug({ articleId, err: error }, "Inline analysis job finished with an error")
  }
}

/** Starts the BullMQ consumer. Only the worker process calls this. */
export async function startAnalysisWorker(): Promise<Worker<AnalysisJob>> {
  if (!config.queueEnabled) {
    throw new Error("REDIS_URL is not set, so there is no queue for a worker to consume")
  }

  const { analyzeArticle } = await import("../services/analysisService")

  const worker = new Worker<AnalysisJob>(
    ANALYSIS_QUEUE,
    async (job: Job<AnalysisJob>) => analyzeArticle(job.data.articleId),
    { connection: redis(), concurrency: config.ANALYSIS_CONCURRENCY },
  )

  worker.on("completed", (job) => logger.info({ jobId: job.id }, "Analysis job completed"))
  worker.on("failed", (job, error) => logger.error({ jobId: job?.id, err: error }, "Analysis job failed"))

  logger.info({ concurrency: config.ANALYSIS_CONCURRENCY }, "Analysis worker started")
  return worker
}

export async function closeQueue(): Promise<void> {
  await queue?.close()
  connection?.disconnect()
  queue = null
  connection = null
}

export async function queueDepth(): Promise<{ waiting: number; active: number; failed: number } | null> {
  if (!config.queueEnabled) return null
  const q = getQueue()
  const [waiting, active, failed] = await Promise.all([
    q.getWaitingCount(),
    q.getActiveCount(),
    q.getFailedCount(),
  ])
  return { waiting, active, failed }
}
