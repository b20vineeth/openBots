# Technology support

What the existing OpenBots analysis tools can prove, and what they cannot.
Anything in the second table must be reported as a limitation, not guessed.

## Supported

| Technology | Support | How it is analyzed |
| --- | --- | --- |
| Java 8–21 | Parsed | Tree-sitter Java grammar: classes, interfaces, records, enums, constructors, methods, fields, annotations, imports, visibility, line ranges |
| Maven | Discovered | `pom.xml` modules and artifactIds via `code_repository_overview`; `<modules>` and dependencies read directly |
| Gradle | Discovered | `build.gradle` / `build.gradle.kts` modules via `code_repository_overview`; `settings.gradle(.kts)` read directly |
| Spring Boot | Parsed | Stereotype roles, request mappings, dependency injection, transactions |
| Spring MVC | Parsed | `@RequestMapping` family, class-level path prefix, constants resolvable in the same file |
| Spring WebFlux | Partial | `RouterFunction.route()` chains with literal paths; annotations on reactive controllers |
| Spring Data JPA | Discovered | Repository interfaces through `code_find_references` and entity annotations via `grep` |
| Hibernate / JPA | Discovered | `@Entity`, relationships, `@Query`, JPQL strings |
| JDBC | Discovered | `JdbcTemplate`, `EntityManager`, `createNativeQuery`, `@Procedure` occurrences |
| REST APIs | Parsed | Endpoint method, path, handler; request parameters and body types from the handler signature |
| Configuration | Discovered | `application*.properties`, `application*.yml`, duplicate keys, `${REFERENCE}` names, values redacted |
| SQL in source | Discovered | Literal strings only; dynamic concatenation is inferred |
| XML configuration | Discovered | Read as text; Spring XML bean wiring is not resolved into the reference graph |
| YAML / properties | Discovered | Key inventory and duplication |
| Angular / React clients | Discovered | HTTP calls and route strings found with `grep`; no cross-language type resolution |
| Git changes | Supported | Read-only `git diff`, `git show`, `git log` via `shell` |

## Partial or not supported

| Technology | Limitation |
| --- | --- |
| SOAP / JAX-WS | WSDL-generated stubs and `@WebService` behavior are not resolved; only source declarations are visible |
| Kafka / JMS | Listener annotations are found; topic wiring, serializers and broker behavior are runtime concerns |
| Lombok | Generated getters, setters, builders and constructors do not appear in the outline |
| MapStruct / annotation processors | Generated implementations do not exist in source |
| Reflection, `Class.forName`, Spring XML wiring, `@Conditional` profiles | Runtime selection is inferred, never confirmed |
| Feign clients, `RestTemplate`/`WebClient` calls | The call site is visible; the remote contract is not |
| Dynamic queries (Criteria API, string assembly) | Inferred only |
| Multi-module type resolution across modules | Import-based; no language server, so identical simple names can be ambiguous |
| Kotlin, Groovy, Scala, .NET, Python, Go | Java grammar only; other languages are text-level |
| Live databases, running services, profilers | Out of scope: analysis is static and read-only |
| Generated sources and build output | Excluded by policy (`target`, `build`, `out`, `dist`, `node_modules`) |

## Claiming compatibility

State the Java version you verified from the build file, not from the language
level you assume. If a technology is in the second table, say the analysis is
partial and name the specific limitation that affected the answer. Do not claim
runtime verification from static analysis.
