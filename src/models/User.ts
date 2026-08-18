import bcrypt from "bcryptjs"
import { defineModel } from "./defineModel"
import { Schema, type HydratedDocument, type Model, type Types } from "mongoose"

export const ROLES = ["user", "reviewer", "moderator", "admin"] as const
export type Role = (typeof ROLES)[number]

/** Ordered by privilege, so `requireRole` can express "reviewer or above". */
export const ROLE_RANK: Record<Role, number> = { user: 0, reviewer: 1, moderator: 2, admin: 3 }

const BCRYPT_ROUNDS = 12

export interface IUser {
  _id: Types.ObjectId
  username: string
  email: string
  password: string
  role: Role
  /** Earned by agreeing with resolved verdicts; scales the weight of this user's votes. */
  reputation: number
  status: "active" | "suspended"
  emailVerified: boolean
  lastLoginAt?: Date
  createdAt: Date
  updatedAt: Date
}

export interface IUserMethods {
  comparePassword(candidate: string): Promise<boolean>
  /** Vote weight from reputation, capped so no single account can dominate a verdict. */
  voteWeight(): number
}

export type UserDocument = HydratedDocument<IUser, IUserMethods>
export type UserModel = Model<IUser, Record<string, never>, IUserMethods>

const UserSchema = new Schema<IUser, UserModel, IUserMethods>(
  {
    username: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      minlength: [3, "Username must be at least 3 characters long"],
      maxlength: [30, "Username cannot exceed 30 characters"],
      match: [/^[a-zA-Z0-9_-]+$/, "Username can only contain letters, numbers, underscores, and hyphens"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    password: { type: String, required: [true, "Password is required"], select: false },
    role: { type: String, enum: ROLES, default: "user", index: true },
    reputation: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["active", "suspended"], default: "active", index: true },
    emailVerified: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
)

UserSchema.pre("save", async function hashPassword(next) {
  if (!this.isModified("password")) return next()
  this.password = await bcrypt.hash(this.password, await bcrypt.genSalt(BCRYPT_ROUNDS))
  next()
})

UserSchema.methods.comparePassword = function comparePassword(candidate: string) {
  return bcrypt.compare(candidate, this.password)
}

UserSchema.methods.voteWeight = function voteWeight() {
  // Logarithmic so a 10,000-reputation account is worth ~3 newcomers, not 10,000.
  return Math.min(5, 1 + Math.log10(Math.max(1, this.reputation)))
}

UserSchema.set("toJSON", {
  transform(_doc, ret) {
    const plain = ret as unknown as Record<string, unknown>
    delete plain.password
    delete plain.__v
    return plain
  },
})

export const User = defineModel<IUser, UserModel>("User", UserSchema)
