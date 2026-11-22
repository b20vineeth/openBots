# Spring and Java analysis playbook

Deterministic searches for the parts of a Spring application that matter most.
Run them with `grep`, then read the owning symbol with
`code_get_symbol_context`. Keep searches inside the module that owns the question.

## Repository topology

- Maven: `pom.xml`, `<modules>`, `<parent>`, `<properties>` (Java version,
  Spring Boot version), `<dependencyManagement>`.
- Gradle: `settings.gradle(.kts)` (`include`), `build.gradle(.kts)`
  (`plugins`, `sourceCompatibility`, `dependencies`).
- Applications: several `@SpringBootApplication` classes in one repository mean
  several services. Analyze one at a time.
- Prefer `code_repository_overview` for the module and configuration inventory.

## Spring stereotypes and request path

| Annotation | Meaning for the trace |
| --- | --- |
| `@RestController`, `@Controller` | HTTP entry point |
| `@RequestMapping`, `@GetMapping`, `@PostMapping`, `@PutMapping`, `@PatchMapping`, `@DeleteMapping` | Route; class-level path prefixes method-level path |
| `@RequestParam`, `@PathVariable`, `@RequestBody`, `@ModelAttribute` | Input shape |
| `@Valid`, `@Validated`, `@NotNull`, `@Size`, `@Min`, `@Max`, `@Pattern` | Validation |
| `@Service`, `@Component` | Business layer |
| `@Repository` | Persistence layer |
| `@Configuration`, `@Bean` | Wiring and conditional behavior |
| `@Transactional` | Transaction boundary; check propagation and rollbackFor |
| `@ExceptionHandler`, `@ControllerAdvice`, `@ResponseStatus` | Error mapping |
| `@Scheduled`, `@EventListener`, `@KafkaListener`, `@JmsListener`, `@RabbitListener` | Asynchronous entry points |
| `@PreAuthorize`, `@Secured`, `@RolesAllowed` | Authorization |
| `@Filter`, `@WebFilter`, `HandlerInterceptor`, `OncePerRequestFilter` | Cross-cutting request handling |

Search examples:

```text
grep "@(RestController|Controller|RequestMapping|GetMapping|PostMapping|PutMapping|PatchMapping|DeleteMapping)"
grep "@(Service|Repository|Component|Configuration|Bean)"
grep "@(Transactional|PreAuthorize|Secured|RolesAllowed|ControllerAdvice|ExceptionHandler)"
grep "@(Scheduled|EventListener|KafkaListener|JmsListener|RabbitListener)"
grep "SecurityFilterChain|WebSecurityConfigurerAdapter|authorizeHttpRequests|permitAll"
```

Trace order: endpoint → handler method → injected services → repositories →
external clients. Each hop needs a `path:line`; an interface with multiple
implementations is an inferred hop.

## Persistence

```text
grep "@(Entity|Table|Id|GeneratedValue|ManyToOne|OneToMany|ManyToMany|JoinColumn)"
grep "@Query|@Modifying|nativeQuery|@Procedure|@NamedQuery"
grep "JdbcTemplate|NamedParameterJdbcTemplate|EntityManager|createQuery|createNativeQuery"
grep "extends (JpaRepository|CrudRepository|PagingAndSortingRepository|MongoRepository)"
grep "findAll\\(|findById\\(|saveAll\\(|deleteAll\\("
```

Classify each database operation as discovered (literal SQL/JPQL), derived (Spring
Data method name) or inferred (dynamic string assembly). Note `@Transactional`
placement and whether a self-invocation bypasses the proxy. Never connect to a
database.

## Configuration

- Files: `application.properties`, `application.yml`, `application-<profile>.yml`,
  `bootstrap.yml`, `logback-spring.xml`, `web.xml`, plus profile-specific
  `@Profile` classes.
- `code_repository_overview` lists keys and duplicates without values.
- A key declared twice in one file is a finding: the last declaration wins.
- `${NAME}` and `${NAME:default}` are environment references; report the name and
  the default only if the default is not a secret.
- `@Value("${...}")`, `@ConfigurationProperties`, and `Environment.getProperty`
  bind keys to code; use them to connect a property to its consumer.
- Never reproduce a value, password, token, URL with credentials or keystore path.

## Concurrency and transactions

Look for shared mutable fields, `HashMap`/`SimpleDateFormat` in singletons,
`@Async` without an executor, `CompletableFuture` without timeouts, locks acquired
on the wrong object, `@Transactional` on private/self-invoked methods, checked
exceptions that do not roll back, and lazy associations read after the session
closes.

## Reactive (WebFlux)

`Mono`/`Flux` handlers, `RouterFunction` routes, `WebClient` calls. Flag blocking
calls (`block()`, JDBC, `Thread.sleep`) inside a reactive chain. Functional routes
built from constants may not be resolved by `code_find_spring_endpoints`; read the
router function directly and mark the route inferred.

## Exceptions and defect patterns

```text
grep "catch \\((Exception|Throwable)\\)"
grep "printStackTrace|System\\.out|System\\.err"
grep "Optional\\.get\\(|orElseThrow|Objects\\.requireNonNull"
grep "== .*String|equals\\(\\)"
grep "new BigDecimal\\((double|float)"
```

For a stack trace: ignore JDK and framework frames, take the first first-party
frame, resolve it with `code_find_definition`, read the failing line, then walk
callers with `code_find_references`. State the input or state that reaches the
failure and label the root cause confirmed or hypothesized.

## Security sinks

```text
grep "createQuery\\(|createNativeQuery\\(|JdbcTemplate.*\\+|Statement"
grep "Runtime\\.getRuntime|ProcessBuilder|exec\\("
grep "Paths\\.get|new File\\(|Files\\.(copy|move|delete)"
grep "ObjectInputStream|readObject|XMLDecoder|Yaml\\(" 
grep "(password|secret|token|apiKey)\\s*=\\s*\\\""
grep "log\\.(info|debug|warn|error).*(password|token|secret|authorization)"
grep "permitAll|csrf\\(\\)\\.disable|allowedOrigins\\(\\\"\\*\\\"\\)"
```

Each hit needs a path to a user-controlled value before it becomes a finding;
otherwise report it as an unsafe pattern with unknown reachability.

## Performance patterns

Queries inside loops, `findAll()` without paging, repeated repository calls for
the same key, nested stream loops over large collections, entity graphs loaded
eagerly, unbounded caches, `@Transactional` around remote calls, and missing
connection-pool or HTTP timeouts. These are static risks: never label them
measured bottlenecks without profiling evidence.
