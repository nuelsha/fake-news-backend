import dotenv from "dotenv"

dotenv.config()

export const config = {
  PORT: process.env.PORT || 3000,
  MONGODB_URI: process.env.MONGODB_URI || "mongodb://localhost:27017/backend-app",
  JWT_SECRET: process.env.JWT_SECRET || "your-super-secret-jwt-key-change-this-in-production",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "24h",
}
