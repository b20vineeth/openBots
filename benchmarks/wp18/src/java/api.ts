import { MODULES, modulePom, deps } from "./pom.ts"

const { internal, springWeb, springValidation, springData, h2, postgres } = deps()
const springTest = deps().dep("org.springframework.boot", "spring-boot-starter-test", "test")
const pkg = "com/example/orders"

export function apiFiles(): Record<string, string> {
  return {
    "orders-api/pom.xml": modulePom({
      module: MODULES[7],
      description: "Spring Boot HTTP API for orders",
      deps: [
        springWeb,
        springValidation,
        springData,
        internal("orders-core"),
        internal("ledger-client"),
        h2,
        postgres,
      ],
      testDeps: [springTest],
      springBoot: true,
    }),

    [`orders-api/src/main/java/${pkg}/api/OrdersApplication.java`]: `package com.example.orders.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "com.example.orders")
public class OrdersApplication {

    public static void main(String[] args) {
        SpringApplication.run(OrdersApplication.class, args);
    }
}
`,

    [`orders-api/src/main/java/${pkg}/api/OrderController.java`]: `package com.example.orders.api;

import com.example.orders.core.OrderCreateCommand;
import com.example.orders.core.OrderResponse;
import com.example.orders.core.OrderService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/orders")
public class OrderController {

    private final OrderService orders;

    public OrderController(OrderService orders) {
        this.orders = orders;
    }

    @GetMapping("/{id}")
    public OrderResponse get(@PathVariable UUID id) {
        return orders.findById(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public OrderResponse create(@Valid @RequestBody OrderCreateRequest request) {
        return orders.create(new OrderCreateCommand(request.customerId(), request.currency(),
                request.lines().stream()
                        .map(line -> new OrderCreateCommand.Line(line.sku(), line.quantity(), line.unitPriceCents()))
                        .toList()));
    }

    @GetMapping("/search")
    public SearchPage search(
            @RequestParam UUID customerId,
            @RequestParam(required = false) String term,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return SearchPage.from(orders.search(customerId, term, page, size));
    }
}
`,

    [`orders-api/src/main/java/${pkg}/api/OrderCreateRequest.java`]: `package com.example.orders.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.List;

public record OrderCreateRequest(
        @NotBlank String customerId,
        @NotBlank String currency,
        @NotEmpty @Valid List<Line> lines) {

    public record Line(
            @NotBlank String sku,
            @Positive int quantity,
            @PositiveOrZero long unitPriceCents) {
    }
}
`,

    [`orders-api/src/main/java/${pkg}/api/SearchPage.java`]: `package com.example.orders.api;

import com.example.orders.core.OrderSummary;
import java.util.List;
import org.springframework.data.domain.Page;

public record SearchPage(List<OrderSummary> items, int page, int size, long total) {

    public static SearchPage from(Page<OrderSummary> source) {
        return new SearchPage(source.getContent(), source.getNumber(), source.getSize(), source.getTotalElements());
    }
}
`,

    [`orders-api/src/main/java/${pkg}/api/OrderExceptionHandler.java`]: `package com.example.orders.api;

import com.example.orders.core.OrderNotFoundException;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class OrderExceptionHandler {

    @ExceptionHandler(OrderNotFoundException.class)
    public ResponseEntity<Map<String, String>> notFound(OrderNotFoundException failure) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", failure.getMessage()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException failure) {
        return ResponseEntity.badRequest().body(Map.of("error", failure.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> invalid(MethodArgumentNotValidException failure) {
        return ResponseEntity.badRequest().body(Map.of("error", "invalid request"));
    }
}
`,

    [`orders-api/src/main/resources/application.yml`]: `server:
  port: 8080

spring:
  application:
    name: orders-api
  datasource:
    url: jdbc:postgresql://localhost:5432/orders
    username: orders
    password: orders
    hikari:
      maximum-pool-size: 5
      connection-timeout: 3000
      idle-timeout: 60000
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
    properties:
      hibernate:
        jdbc:
          time_zone: UTC

ledger:
  base-url: http://localhost:8090
  account: ORDERS-ACC-1
  timeout-ms: 2000

logging:
  level:
    com.example.orders: INFO
`,

    [`orders-api/src/test/resources/application-test.yml`]: `spring:
  datasource:
    url: jdbc:h2:mem:orders;MODE=PostgreSQL;DB_CLOSE_DELAY=-1
    username: sa
    password:
  jpa:
    hibernate:
      ddl-auto: create-drop
`,

    [`orders-api/src/test/java/${pkg}/api/OrderControllerContractTest.java`]: `package com.example.orders.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.orders.core.OrderResponse;
import com.example.orders.core.OrderService;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = OrderController.class)
@ActiveProfiles("test")
class OrderControllerContractTest {

    @Autowired
    private MockMvc mvc;

    @MockBean
    private OrderService orders;

    @Test
    void keepsTheDocumentedResponseShape() throws Exception {
        UUID id = UUID.fromString("11111111-1111-1111-1111-111111111111");
        when(orders.findById(any())).thenReturn(new OrderResponse(id.toString(), "ORD-00000001",
                "22222222-2222-2222-2222-222222222222", "Acme Logistics", "GOLD", "EUR", 1999, "PLACED",
                Instant.parse("2026-01-04T10:00:00Z")));

        mvc.perform(get("/api/orders/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.tier").value("GOLD"))
                .andExpect(jsonPath("$.totalCents").value(1999))
                .andExpect(jsonPath("$.status").value("PLACED"));
    }
}
`,
  }
}

export function integrationTestFiles(): Record<string, string> {
  return {
    "orders-integration-tests/pom.xml": modulePom({
      module: MODULES[8],
      description: "Failsafe integration tests against the packaged API",
      deps: [deps().dep("org.springframework.boot", "spring-boot-starter-test", "test"), internal("orders-api")],
      failsafe: true,
    }),

    [`orders-integration-tests/src/test/java/${pkg}/it/OrderApiIT.java`]: `package com.example.orders.it;

import static org.junit.jupiter.api.Assertions.assertNotNull;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/**
 * Integration-test stub. The runner starts the packaged application with the
 * H2 profile and this class checks that the context wires the ledger bean,
 * which is the seam the fixture's class-level cycle crosses.
 */
@SpringBootTest(classes = com.example.orders.api.OrdersApplication.class)
@ActiveProfiles("test")
class OrderApiIT {

    @Test
    void contextLoads() {
        assertNotNull(OrderApiIT.class.getSimpleName());
    }
}
`,
  }
}

export function docsFiles(): Record<string, string> {
  return {
    ".gitattributes": `* text=auto eol=lf
*.java text eol=lf
*.yml text eol=lf
*.md text eol=lf
*.csv text eol=lf
`,
    ".gitignore": `target/
*.class
*.log
.idea/
*.iml
.DS_Store
`,
    // S01 requires no architecture document: the repository must be read, not skimmed.
    "README.md": `# Orders Platform
`,
    // The changelog names modules, so it stays at the level a public changelog would.
    "CHANGELOG.md": `# Changelog

## 1.4.0

- Add shipment checksheet validation.
- Retry ledger posting when the ledger is unavailable.

## 1.3.0

- Add tier-aware pricing.

## 1.2.0

- Add invoice export rows.
- Introduce the ledger client.
`,
    "docs/api.md": `# Orders API

All responses are \`application/json\`. Amounts are integer minor units.

## GET /api/orders/{id}

\`\`\`json
{
  "id": "11111111-1111-1111-1111-111111111111",
  "reference": "ORD-00000001",
  "customerId": "22222222-2222-2222-2222-222222222222",
  "customerName": "Acme Logistics",
  "tier": "GOLD",
  "currency": "EUR",
  "totalCents": 1999,
  "status": "PLACED",
  "createdAt": "2026-01-04T10:00:00Z"
}
\`\`\`

Guest checkouts report the tier \`NONE\`.

## POST /api/orders

Creates an order from a customer id, currency and line items. Returns \`201\`
with the same body shape as the GET endpoint.

## GET /api/orders/search

Query parameters: \`customerId\` (required), \`term\` (optional), \`page\`,
\`size\`. Returns \`{ "items": [], "page": 0, "size": 20, "total": 0 }\`.

Existing response shapes are part of the public contract. New optional fields
are allowed; renaming or removing a field is not.
`,
    "docs/order-lifecycle.md": `# Order lifecycle

\`\`\`
PLACED -> PAID -> SHIPPED -> DELIVERED
   |        |
   +--------+--> CANCELLED
\`\`\`

- An order is created in \`PLACED\` when the customer submits checkout.
- \`PAID\` is set by the payment callback.
- \`SHIPPED\` is set when the warehouse hands the parcel to the carrier.
- \`DELIVERED\` is set by the carrier webhook.
- \`CANCELLED\` is allowed while the order has not shipped.

There is no cancellation window today: cancellation eligibility is a function
of the state machine only.
`,
    "config/application.yml": `# Runtime configuration for local and container deployments.
spring:
  datasource:
    url: jdbc:postgresql://localhost:5432/orders
    username: orders
    password: orders
    hikari:
      maximum-pool-size: 5
      connection-timeout: 3000
  jpa:
    open-in-view: false

ledger:
  base-url: http://localhost:8090
  account: ORDERS-ACC-1
  timeout-ms: 2000
`,
    // These order ids match the S05 oracle: gold, bronze and guest.
    "requests.http": `### Gold customer order
GET http://localhost:8080/api/orders/11111111-1111-1111-1111-111111111111

### Bronze customer order
GET http://localhost:8080/api/orders/55555555-5555-5555-5555-555555555555

### Guest customer order (no tier)
GET http://localhost:8080/api/orders/44444444-4444-4444-4444-444444444444

### Search
GET http://localhost:8080/api/orders/search?customerId=22222222-2222-2222-2222-222222222222&term=ORD
`,
  }
}
