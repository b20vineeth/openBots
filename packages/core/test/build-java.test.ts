import { describe, expect, test } from "bun:test"
import { detect, type Platform, type Targets, type Workspace } from "../src/build.js"

const workspace = (paths: readonly string[], contents: Readonly<Record<string, string>> = {}): Workspace => ({
  paths: [...paths],
  contents,
})

const plan = (
  paths: readonly string[],
  contents: Readonly<Record<string, string>> = {},
  targets?: Targets,
  platform: Platform = "linux",
) =>
  detect({
    workspace: workspace(paths, contents),
    platform,
    complete: true,
    ...(targets === undefined ? {} : { targets }),
  })

const POM = `<?xml version="1.0"?>
<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>dev.openbots</groupId>
  <artifactId>profile-service</artifactId>
  <modules>
    <module>service-api</module>
    <module>service-web</module>
  </modules>
</project>`

const SPRING_POM = `<?xml version="1.0"?>
<project>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.0</version>
  </parent>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
  </dependencies>
</project>`

describe("Maven verification planning", () => {
  test("plans the project's own verify lifecycle, which already runs its tests", () => {
    const detection = plan(["pom.xml"], { "pom.xml": POM })
    const maven = detection.plans[0]

    expect(detection.plans).toHaveLength(1)
    expect(maven?.stack).toBe("maven")
    expect(maven?.build?.argv).toEqual(["mvn", "-B", "verify"])
    expect(maven?.build?.coversTests).toBe(true)
    expect(maven?.test).toBeUndefined()
    expect(maven?.notes.some((note) => note.includes("2 declared modules"))).toBe(true)
  })

  test("uses the shipped wrapper instead of a PATH toolchain", () => {
    const detection = plan(["pom.xml", "mvnw"], { "pom.xml": POM })
    const maven = detection.plans[0]

    expect(maven?.wrapper).toBe(true)
    expect(maven?.executable).toBe("./mvnw")
    expect(maven?.build?.argv[0]).toBe("./mvnw")
  })

  test("detects Spring Boot so a reader knows verify runs the application context", () => {
    const detection = plan(["pom.xml"], { "pom.xml": SPRING_POM })
    const maven = detection.plans[0]

    expect(maven?.framework).toBe("spring-boot")
    expect(maven?.notes.some((note) => note.includes("Spring Boot"))).toBe(true)
  })

  test("a targeted module run keeps the dependency modules in the build", () => {
    const detection = plan(["pom.xml"], { "pom.xml": POM }, { modules: ["service-api"] })
    const maven = detection.plans[0]

    expect(maven?.build?.argv).toEqual(["mvn", "-B", "verify", "-pl", "service-api", "-am"])
    expect(detection.ambiguous).toEqual([])
  })

  test("a targeted test-class run compiles without tests and then runs only that class", () => {
    const detection = plan(["pom.xml"], { "pom.xml": POM }, { tests: ["ProfileTest"] })
    const maven = detection.plans[0]

    expect(maven?.build?.argv).toEqual(["mvn", "-B", "-DskipTests", "compile"])
    expect(maven?.build?.coversTests).toBe(false)
    expect(maven?.test?.argv).toEqual(["mvn", "-B", "test", "-Dtest=ProfileTest"])
  })

  test("a target that could be read as an argument is refused, not run", () => {
    const detection = plan(["pom.xml"], { "pom.xml": POM }, { modules: ["-Dexec.args=calc"], tests: ["../../etc"] })
    const maven = detection.plans[0]

    expect(maven?.build?.argv).toEqual(["mvn", "-B", "verify"])
    expect(detection.ambiguous).toHaveLength(2)
    expect(detection.ambiguous.every((note) => note.includes("not a plain module or test selector"))).toBe(true)
  })

  test("a Windows wrapper is planned as the .cmd file the project ships", () => {
    const detection = plan(["pom.xml", "mvnw.cmd"], { "pom.xml": POM }, undefined, "win32")

    expect(detection.plans[0]?.executable).toBe("mvnw.cmd")
  })
})

describe("Gradle verification planning", () => {
  const settings = "include 'app'\ninclude 'lib'\n"

  test("a subproject run addresses the task path its settings declare", () => {
    const detection = plan(["build.gradle", "settings.gradle"], { "settings.gradle": settings }, { modules: ["app"] })
    const gradle = detection.plans[0]

    expect(gradle?.stack).toBe("gradle")
    expect(gradle?.build?.argv).toEqual(["gradle", "assemble", ":app:build"])
    expect(gradle?.build?.coversTests).toBe(false)
  })

  test("a test filter runs test rather than build", () => {
    const detection = plan(["build.gradle"], {}, { tests: ["*ProfileTest"] })
    const gradle = detection.plans[0]

    expect(gradle?.build?.argv).toEqual(["gradle", "assemble"])
    expect(gradle?.test?.argv).toEqual(["gradle", "test", "--tests", "*ProfileTest"])
  })

  test("an untargeted project runs its own build lifecycle", () => {
    const detection = plan(["build.gradle", "settings.gradle"], { "settings.gradle": settings })
    const gradle = detection.plans[0]

    expect(gradle?.build?.argv).toEqual(["gradle", "build"])
    expect(gradle?.build?.coversTests).toBe(true)
  })
})
