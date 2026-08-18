import mongoose, { type Model, type Schema } from "mongoose"

/**
 * Registers a model, reusing the existing one if this module is evaluated twice.
 *
 * Mongoose keeps a process-wide registry, so a second `mongoose.model("User", ...)`
 * throws OverwriteModelError. That happens whenever the module graph is re-evaluated
 * against a cached mongoose instance: test runners isolating files, and dev-server
 * hot reload both do it.
 */
export function defineModel<TSchema, TModel extends Model<TSchema> = Model<TSchema>>(
  name: string,
  schema: Schema<TSchema, TModel>,
): TModel {
  const existing = mongoose.models[name] as TModel | undefined
  return existing ?? mongoose.model<TSchema, TModel>(name, schema)
}
