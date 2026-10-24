// Deep imports: the @effect/platform-node barrel eagerly pulls in undici,
// ioredis, and node:sqlite, which runtimes such as workerd cannot load.
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { Effect, FileSystem, Layer, Path } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { assertAllowedUrl } from "../network-policy.js"
import { makeGlobalNode } from "./app-node.js"

export const wrapHttpClient = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
  HttpClient.make((request) => {
    assertAllowedUrl(request.url)
    return client.execute(request)
  })

export const guardedHttpClientLayer = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const raw = yield* HttpClient.HttpClient
    return wrapHttpClient(raw)
  }),
).pipe(Layer.provide(FetchHttpClient.layer))

export const filesystem = makeGlobalNode({ service: FileSystem.FileSystem, layer: NodeFileSystem.layer, deps: [] })
export const path = makeGlobalNode({ service: Path.Path, layer: NodePath.layer, deps: [] })
export const httpClient = makeGlobalNode({ service: HttpClient.HttpClient, layer: guardedHttpClientLayer, deps: [] })

export * as LayerNodePlatform from "./app-node-platform.js"
