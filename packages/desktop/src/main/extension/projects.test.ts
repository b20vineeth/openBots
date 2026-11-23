import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Projects } from "./projects"

const project = (id: string, canonical: string, name?: string) => ({
  id,
  canonical,
  time: { created: 1, updated: 1, active: 1 },
  sandboxes: [],
  ...(name === undefined ? {} : { name }),
})

const session = (id: string, projectID: string, directory: string) => ({
  id,
  projectID,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  location: { directory },
})

let server: ReturnType<typeof Bun.serve>
let url = ""

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname

      if (request.headers.get("authorization") !== "Bearer test") return new Response("no", { status: 401 })

      if (path === "/api/project")
        return Response.json([project("project-a", "/work/a", "Alpha"), project("project-b", "/work/b")])
      if (path === "/api/session/session-a") return Response.json(session("session-a", "project-a", "/work/a"))
      if (path === "/api/session/session-b") return Response.json(session("session-b", "project-b", "/work/b"))

      return new Response("missing", { status: 404 })
    },
  })
  url = `http://127.0.0.1:${server.port}`
})

afterAll(() => server.stop(true))

const resolver = (endpoint: string = url) =>
  Projects.createResolver(() => ({ url: endpoint, headers: { authorization: "Bearer test" } }))

describe("trusted project resolution", () => {
  test("lists the projects the backend confirms", async () => {
    await expect(resolver().list()).resolves.toEqual([
      { id: "project-a", root: "/work/a", name: "Alpha" },
      { id: "project-b", root: "/work/b" },
    ])
  })

  test("resolves a project and the session routed inside it", async () => {
    await expect(resolver().resolve({ projectID: "project-a" })).resolves.toEqual({
      id: "project-a",
      root: "/work/a",
      name: "Alpha",
    })
    await expect(resolver().resolve({ projectID: "project-a", sessionID: "session-a" })).resolves.toMatchObject({
      id: "project-a",
    })
  })

  test("an unknown project never resolves, so a forged id authorizes nothing", async () => {
    await expect(resolver().resolve({ projectID: "project-z" })).resolves.toBeUndefined()
    await expect(resolver().resolve({ projectID: "../project-a" })).resolves.toBeUndefined()
    await expect(resolver().resolve({ projectID: "" })).resolves.toBeUndefined()
  })

  test("a session from another project refuses the resolution", async () => {
    await expect(resolver().resolve({ projectID: "project-a", sessionID: "session-b" })).resolves.toBeUndefined()
    await expect(resolver().resolve({ projectID: "project-a", sessionID: "session-z" })).resolves.toBeUndefined()
  })

  test("a missing server, a rejected credential or an unreachable server resolves nothing", async () => {
    await expect(Projects.createResolver(() => undefined).resolve({ projectID: "project-a" })).resolves.toBeUndefined()
    await expect(resolver("http://127.0.0.1:1").list()).resolves.toEqual([])

    const denied = Projects.createResolver(() => ({ url, headers: { authorization: "Bearer wrong" } }))
    await expect(denied.list()).resolves.toEqual([])
  })
})
