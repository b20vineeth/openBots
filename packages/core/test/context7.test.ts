import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { concrete, declaredVersion } from "@openbots/core/context7"

const created: string[] = []

/** A real project directory on disk, so the readers run against files rather than a mocked filesystem. */
async function project(files: Readonly<Record<string, string>>) {
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-context7-"))
  created.push(directory)

  for (const [name, content] of Object.entries(files)) await writeFile(path.join(directory, name), content)

  return directory
}

afterAll(async () => {
  await Promise.all(created.map((directory) => rm(directory, { recursive: true, force: true })))
})

describe("Context7 library versions", () => {
  test("reduces a declared range to the version the project is written against", () => {
    expect(concrete("^2.1.0")).toBe("2.1.0")
    expect(concrete("~3.0.0-beta.2")).toBe("3.0.0")
    expect(concrete(">=1.2.3 <2.0.0")).toBe("1.2.3")
    expect(concrete("workspace:*")).toBeUndefined()
    expect(concrete("")).toBeUndefined()
  })

  test("reads a package.json dependency and names the manifest it came from", async () => {
    const directory = await project({
      "package.json": JSON.stringify({ dependencies: { express: "^4.18.2" }, devDependencies: { vite: "~5.0.0" } }),
    })

    expect(await declaredVersion(directory, "express")).toEqual({ version: "4.18.2", source: "package.json" })
    expect(await declaredVersion(directory, "vite")).toEqual({ version: "5.0.0", source: "package.json" })
  })

  test("a library mentioned outside a dependency map is not a declaration", async () => {
    const directory = await project({
      "package.json": JSON.stringify({ scripts: { express: "4.18.2" }, name: "express" }),
    })

    expect(await declaredVersion(directory, "express")).toBeUndefined()
  })

  test("reads a Maven dependency but ignores a plugin that shares the artifact id", async () => {
    const directory = await project({
      "pom.xml": `<project><build><plugins><plugin>
        <artifactId>spring-boot-maven-plugin</artifactId><version>3.2.0</version>
      </plugin></plugins></build><dependencies><dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
        <version>2.7.18</version>
      </dependency></dependencies></project>`,
    })

    expect(await declaredVersion(directory, "spring-boot-maven-plugin")).toEqual({
      version: "2.7.18",
      source: "pom.xml",
    })
  })

  test("reads Gradle coordinates in both the string and map forms", async () => {
    expect(
      await declaredVersion(
        await project({ "build.gradle": `dependencies { implementation 'org.springframework:spring-core:6.1.3' }` }),
        "spring-core",
      ),
    ).toEqual({ version: "6.1.3", source: "build.gradle" })

    expect(
      await declaredVersion(
        await project({
          "build.gradle.kts": `dependencies { implementation(group = "io.ktor", name = "ktor-server-core", version = "2.3.7") }`,
        }),
        "ktor-server-core",
      ),
    ).toEqual({ version: "2.3.7", source: "build.gradle.kts" })
  })

  test("a Gradle coordinate without a version declares nothing", async () => {
    const directory = await project({ "build.gradle": `dependencies { implementation 'g:managed-by-bom' }` })

    expect(await declaredVersion(directory, "managed-by-bom")).toBeUndefined()
  })

  test("reads pinned Python, Go, Rust and Dart versions", async () => {
    expect(
      await declaredVersion(await project({ "requirements.txt": `flask==3.0.1\nrequests>=2.31.0` }), "flask"),
    ).toEqual({ version: "3.0.1", source: "requirements.txt" })

    expect(
      await declaredVersion(await project({ "go.mod": `require github.com/gin-gonic/gin v1.9.1` }), "github.com/gin-gonic/gin"),
    ).toEqual({ version: "1.9.1", source: "go.mod" })

    expect(await declaredVersion(await project({ "Cargo.toml": `[dependencies]\nserde = "1.0.196"` }), "serde")).toEqual({
      version: "1.0.196",
      source: "Cargo.toml",
    })

    expect(
      await declaredVersion(await project({ "pubspec.yaml": `dependencies:\n  http: ^1.2.0` }), "http"),
    ).toEqual({ version: "1.2.0", source: "pubspec.yaml" })
  })

  test("the first manifest that names the library answers, not the last", async () => {
    const directory = await project({
      "package.json": JSON.stringify({ dependencies: { react: "^18.2.0" } }),
      "pom.xml": `<dependency><artifactId>react</artifactId><version>9.9.9</version></dependency>`,
    })

    expect(await declaredVersion(directory, "react")).toEqual({ version: "18.2.0", source: "package.json" })
  })

  test("a project that does not declare the library reports nothing rather than guessing", async () => {
    expect(await declaredVersion(await project({ "package.json": "{}" }), "next")).toBeUndefined()
    expect(await declaredVersion(await project({}), "next")).toBeUndefined()
  })
})
