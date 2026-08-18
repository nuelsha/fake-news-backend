import pino from "pino"
import { config } from "../config"

/**
 * Field names that must never reach the logs, at any nesting depth.
 * The previous error handler logged whole request bodies, which meant every
 * failed login wrote a plaintext password to stdout.
 */
const SECRET_FIELDS = [
  "password",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "apiKey",
  "secret",
]

export const logger = pino({
  level: config.isTest ? "silent" : config.LOG_LEVEL,
  redact: {
    paths: [
      ...SECRET_FIELDS,
      ...SECRET_FIELDS.map((field) => `*.${field}`),
      ...SECRET_FIELDS.map((field) => `*.*.${field}`),
      "req.headers.authorization",
      "req.headers.cookie",
      'req.headers["x-api-key"]',
    ],
    censor: "[redacted]",
  },
  base: { service: "fake-news-backend" },
  transport:
    config.isProduction || config.isTest
      ? undefined
      : {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname,service" },
        },
})

export type Logger = typeof logger
