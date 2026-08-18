import type { FilterQuery, Model, PopulateOptions, SortOrder } from "mongoose"

export interface PaginationInput {
  page?: number
  limit?: number
}

export interface Paginated<T> {
  items: T[]
  pagination: {
    currentPage: number
    totalPages: number
    totalItems: number
    itemsPerPage: number
    hasNextPage: boolean
    hasPrevPage: boolean
  }
}

export const MAX_PAGE_SIZE = 100

export async function paginate<T>(
  model: Model<T>,
  filter: FilterQuery<T>,
  { page = 1, limit = 20 }: PaginationInput,
  options: {
    sort?: Record<string, SortOrder>
    populate?: PopulateOptions | PopulateOptions[]
    select?: string
  } = {},
): Promise<Paginated<T>> {
  const currentPage = Math.max(1, page)
  const itemsPerPage = Math.min(Math.max(1, limit), MAX_PAGE_SIZE)

  let query = model
    .find(filter)
    .sort(options.sort ?? { createdAt: -1 })
    .skip((currentPage - 1) * itemsPerPage)
    .limit(itemsPerPage)

  if (options.populate) query = query.populate(options.populate as PopulateOptions)
  if (options.select) query = query.select(options.select)

  const [items, totalItems] = await Promise.all([
    query.lean<T[]>().exec(),
    model.countDocuments(filter).exec(),
  ])
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage))

  return {
    items,
    pagination: {
      currentPage,
      totalPages,
      totalItems,
      itemsPerPage,
      hasNextPage: currentPage < totalPages,
      hasPrevPage: currentPage > 1,
    },
  }
}
