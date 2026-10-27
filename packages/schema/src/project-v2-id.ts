import { Schema } from "effect"
import { ascending } from "./identifier.js"
import { statics } from "./schema.js"

export const ProjectV2ID = Schema.String.check(Schema.isStartingWith("prj")).pipe(
  Schema.brand("ProjectV2.ID"),
  Schema.annotate({ identifier: "ProjectV2.ID" }),
  statics((schema) => {
    const create = () => schema.make("prj_" + ascending())
    return {
      ascending: (id?: string) => {
        if (!id) return create()
        return schema.make(id)
      },
      create,
    }
  }),
)
export type ProjectV2ID = typeof ProjectV2ID.Type
