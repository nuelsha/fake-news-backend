import cors from "cors"
import express, { type Express } from "express"
import helmet from "helmet"
import swaggerUi from "swagger-ui-express"
import { config } from "./config"
import { openApiDocument } from "./docs/openapi"
import { errorHandler, notFoundHandler } from "./middleware/errorHandler"
import { globalRateLimit } from "./middleware/rateLimit"
import { httpLogger, requestId } from "./middleware/requestContext"
import v1Routes from "./routes/v1"

export function createApp(): Express {
  const app = express()

  // Behind a proxy, req.ip must be the client address or every rate limit keys on
  // the load balancer and the whole platform shares one budget.
  app.set("trust proxy", 1)
  app.disable("x-powered-by")

  app.use(helmet())
  app.use(
    cors({
      origin: config.isProduction ? config.corsOrigins : true,
      credentials: true,
      maxAge: 86_400,
    }),
  )

  app.use(requestId)
  app.use(httpLogger)
  app.use(express.json({ limit: "2mb" }))
  app.use(express.urlencoded({ extended: true, limit: "2mb" }))
  app.use(globalRateLimit)

  app.get("/", (_req, res) => {
    res.json({
      name: "Fake News Analysis API",
      version: "2.0.0",
      documentation: "/docs",
      openapi: "/openapi.json",
      health: "/api/v1/health/ready",
    })
  })

  app.get("/openapi.json", (_req, res) => res.json(openApiDocument))
  app.use(
    "/docs",
    // Swagger UI needs inline styles that helmet's default CSP forbids.
    helmet({ contentSecurityPolicy: false }),
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, { customSiteTitle: "Fake News Analysis API" }),
  )

  app.use("/api/v1", v1Routes)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
