/**
 * Maven POM construction for FX-JAVA-ORDERS.
 *
 * POMs are built from data rather than pasted as XML so that a module cannot
 * drift from its declared dependencies, and so `${...}` property references
 * never collide with template interpolation.
 */

export type Dep = { group: string; artifact: string; version?: string; scope?: string; optional?: boolean }

export const JAVA_VERSION = "17"
export const SPRING_BOOT_VERSION = "3.2.11"
export const JUNIT_VERSION = "5.10.2"
export const JACOCO_VERSION = "0.8.12"
export const PROJECT_VERSION = "1.4.0"

export const MODULES = [
  "orders-common",
  "pricing",
  "orders-persistence",
  "ledger-spi",
  "ledger-client",
  "orders-core",
  "checksheet",
  "orders-api",
  "orders-integration-tests",
] as const

export const MODULE_ARTIFACT = (module: string) => module

const internal = (module: string, scope?: string): Dep => ({
  group: "com.example.orders",
  artifact: module,
  version: "${project.version}",
  scope,
})

const dep = (group: string, artifact: string, scope?: string, version?: string): Dep => ({
  group,
  artifact,
  scope,
  version,
})

function dependencyXml(entry: Dep) {
  const parts = [
    `      <groupId>${entry.group}</groupId>`,
    `      <artifactId>${entry.artifact}</artifactId>`,
    entry.version ? `      <version>${entry.version}</version>` : "",
    entry.scope ? `      <scope>${entry.scope}</scope>` : "",
    entry.optional ? "      <optional>true</optional>" : "",
  ].filter(Boolean)
  return `    <dependency>\n${parts.join("\n")}\n    </dependency>`
}

export function parentPom() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>com.example.orders</groupId>
  <artifactId>orders-parent</artifactId>
  <version>${PROJECT_VERSION}</version>
  <packaging>pom</packaging>
  <name>Orders Platform</name>
  <description>Order capture, pricing and shipment checksheet validation</description>

  <modules>
${MODULES.map((module) => `    <module>${module}</module>`).join("\n")}
  </modules>

  <properties>
    <java.version>${JAVA_VERSION}</java.version>
    <maven.compiler.release>${JAVA_VERSION}</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    <project.reporting.outputEncoding>UTF-8</project.reporting.outputEncoding>
    <spring-boot.version>${SPRING_BOOT_VERSION}</spring-boot.version>
    <junit.version>${JUNIT_VERSION}</junit.version>
    <jacoco.version>${JACOCO_VERSION}</jacoco.version>
  </properties>

  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-dependencies</artifactId>
        <version>\${spring-boot.version}</version>
        <type>pom</type>
        <scope>import</scope>
      </dependency>
${MODULES.map((module) => dependencyXml(internal(module))).join("\n")}
      <dependency>
        <groupId>org.junit.jupiter</groupId>
        <artifactId>junit-jupiter</artifactId>
        <version>\${junit.version}</version>
        <scope>test</scope>
      </dependency>
    </dependencies>
  </dependencyManagement>

  <build>
    <pluginManagement>
      <plugins>
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-compiler-plugin</artifactId>
          <version>3.13.0</version>
          <configuration>
            <release>\${maven.compiler.release}</release>
            <compilerArgs>
              <arg>-parameters</arg>
            </compilerArgs>
          </configuration>
        </plugin>
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-surefire-plugin</artifactId>
          <version>3.2.5</version>
          <configuration>
            <argLine>@{argLine} -Dfile.encoding=UTF-8 -Duser.timezone=UTC</argLine>
          </configuration>
        </plugin>
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-failsafe-plugin</artifactId>
          <version>3.2.5</version>
        </plugin>
        <plugin>
          <groupId>org.jacoco</groupId>
          <artifactId>jacoco-maven-plugin</artifactId>
          <version>\${jacoco.version}</version>
        </plugin>
      </plugins>
    </pluginManagement>
  </build>
</project>
`
}

export function modulePom(options: {
  module: string
  description: string
  deps: Dep[]
  packaging?: string
  springBoot?: boolean
  jaCoCo?: boolean
  failsafe?: boolean
  testDeps?: Dep[]
}) {
  const deps = [...options.deps, ...(options.testDeps ?? [])]
  const body = deps.length ? `\n  <dependencies>\n${deps.map(dependencyXml).join("\n")}\n  </dependencies>\n` : ""
  const bootPlugin = options.springBoot
    ? `
        <plugin>
          <groupId>org.springframework.boot</groupId>
          <artifactId>spring-boot-maven-plugin</artifactId>
          <version>\${spring-boot.version}</version>
          <executions>
            <execution>
              <goals>
                <goal>repackage</goal>
              </goals>
            </execution>
          </executions>
        </plugin>`
    : ""
  const jacocoPlugin = options.jaCoCo
    ? `
        <plugin>
          <groupId>org.jacoco</groupId>
          <artifactId>jacoco-maven-plugin</artifactId>
          <version>\${jacoco.version}</version>
          <executions>
            <execution>
              <goals>
                <goal>prepare-agent</goal>
              </goals>
            </execution>
            <execution>
              <id>report</id>
              <phase>verify</phase>
              <goals>
                <goal>report</goal>
              </goals>
            </execution>
          </executions>
        </plugin>`
    : ""
  const failsafePlugin = options.failsafe
    ? `
        <plugin>
          <groupId>org.apache.maven.plugins</groupId>
          <artifactId>maven-failsafe-plugin</artifactId>
          <executions>
            <execution>
              <goals>
                <goal>integration-test</goal>
                <goal>verify</goal>
              </goals>
            </execution>
          </executions>
        </plugin>`
    : ""

  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <parent>
    <groupId>com.example.orders</groupId>
    <artifactId>orders-parent</artifactId>
    <version>${PROJECT_VERSION}</version>
  </parent>

  <artifactId>${options.module}</artifactId>
  <packaging>${options.packaging ?? "jar"}</packaging>
  <name>${options.module}</name>
  <description>${options.description}</description>
${body}
  <build>
    <plugins>${bootPlugin}${jacocoPlugin}${failsafePlugin}
    </plugins>
  </build>
</project>
`
}


export function deps() {
  return {
    internal,
    dep,
    junit: dep("org.junit.jupiter", "junit-jupiter", "test"),
    springWeb: dep("org.springframework.boot", "spring-boot-starter-web"),
    springData: dep("org.springframework.boot", "spring-boot-starter-data-jpa"),
    springValidation: dep("org.springframework.boot", "spring-boot-starter-validation"),
    h2: dep("com.h2database", "h2", "runtime"),
    postgres: dep("org.postgresql", "postgresql", "runtime"),
  }
}
