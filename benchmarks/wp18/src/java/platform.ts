import { MODULES, modulePom, deps } from "./pom.ts"

const { internal, junit, springWeb, springData, springValidation, h2, postgres } = deps()

const pkg = "com/example/orders"

export function persistenceFiles(): Record<string, string> {
  return {
    "orders-persistence/pom.xml": modulePom({
      module: MODULES[2],
      description: "JPA entities and Spring Data repositories",
      deps: [springData, internal("orders-common")],
      testDeps: [junit],
    }),

    [`orders-persistence/src/main/java/${pkg}/persistence/CustomerEntity.java`]: `package com.example.orders.persistence;

import com.example.orders.common.Tier;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "customers")
public class CustomerEntity {

    @Id
    private UUID id;

    private String name;

    private String email;

    /** Null for guest checkouts. */
    @Enumerated(EnumType.STRING)
    private Tier tier;

    private String currency;

    protected CustomerEntity() {
    }

    public CustomerEntity(UUID id, String name, String email, Tier tier, String currency) {
        this.id = id;
        this.name = name;
        this.email = email;
        this.tier = tier;
        this.currency = currency;
    }

    public UUID getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getEmail() {
        return email;
    }

    public Tier getTier() {
        return tier;
    }

    public String getCurrency() {
        return currency;
    }
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/OrderEntity.java`]: `package com.example.orders.persistence;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "orders")
public class OrderEntity {

    @Id
    private UUID id;

    private String reference;

    private UUID customerId;

    private String status;

    private long totalCents;

    private String currency;

    private Instant createdAt;

    protected OrderEntity() {
    }

    public OrderEntity(UUID id, String reference, UUID customerId, String status, long totalCents, String currency,
            Instant createdAt) {
        this.id = id;
        this.reference = reference;
        this.customerId = customerId;
        this.status = status;
        this.totalCents = totalCents;
        this.currency = currency;
        this.createdAt = createdAt;
    }

    public UUID getId() {
        return id;
    }

    public String getReference() {
        return reference;
    }

    public UUID getCustomerId() {
        return customerId;
    }

    public String getStatus() {
        return status;
    }

    public long getTotalCents() {
        return totalCents;
    }

    public String getCurrency() {
        return currency;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/OrderItemEntity.java`]: `package com.example.orders.persistence;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "order_items")
public class OrderItemEntity {

    @Id
    private UUID id;

    private UUID orderId;

    private String sku;

    private int quantity;

    private long unitPriceCents;

    private String status;

    protected OrderItemEntity() {
    }

    public OrderItemEntity(UUID id, UUID orderId, String sku, int quantity, long unitPriceCents, String status) {
        this.id = id;
        this.orderId = orderId;
        this.sku = sku;
        this.quantity = quantity;
        this.unitPriceCents = unitPriceCents;
        this.status = status;
    }

    public UUID getId() {
        return id;
    }

    public UUID getOrderId() {
        return orderId;
    }

    public String getSku() {
        return sku;
    }

    public int getQuantity() {
        return quantity;
    }

    public long getUnitPriceCents() {
        return unitPriceCents;
    }

    public String getStatus() {
        return status;
    }
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/StationConfigEntity.java`]: `package com.example.orders.persistence;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "station_config")
public class StationConfigEntity {

    @Id
    private String stationCode;

    private String region;

    private int maxWeightGrams;

    private boolean hazmat;

    protected StationConfigEntity() {
    }

    public String getStationCode() {
        return stationCode;
    }

    public String getRegion() {
        return region;
    }

    public int getMaxWeightGrams() {
        return maxWeightGrams;
    }

    public boolean isHazmat() {
        return hazmat;
    }
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/CustomerRepository.java`]: `package com.example.orders.persistence;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CustomerRepository extends JpaRepository<CustomerEntity, UUID> {

    Optional<CustomerEntity> findByEmail(String email);
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/OrderRepository.java`]: `package com.example.orders.persistence;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrderRepository extends JpaRepository<OrderEntity, UUID> {

    Page<OrderEntity> findByCustomerId(UUID customerId, Pageable pageable);

    List<OrderEntity> findByCustomerIdAndCreatedAtBetween(UUID customerId, Instant from, Instant to);

    long countByCustomerId(UUID customerId);

    @Query("""
            select o from OrderEntity o
            where o.customerId = :customerId
              and (:term is null or lower(o.reference) like lower(concat('%', :term, '%')))
            order by o.createdAt desc
            """)
    Page<OrderEntity> search(@Param("customerId") UUID customerId, @Param("term") String term, Pageable pageable);
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/OrderItemRepository.java`]: `package com.example.orders.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OrderItemRepository extends JpaRepository<OrderItemEntity, UUID> {

    List<OrderItemEntity> findByOrderId(UUID orderId);
}
`,

    [`orders-persistence/src/main/java/${pkg}/persistence/StationConfigRepository.java`]: `package com.example.orders.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

public interface StationConfigRepository extends JpaRepository<StationConfigEntity, String> {
}
`,

    [`orders-persistence/src/test/java/${pkg}/persistence/EntityConstructionTest.java`]: `package com.example.orders.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.example.orders.common.Tier;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class EntityConstructionTest {

    @Test
    void keepsFieldsItWasConstructedWith() {
        CustomerEntity customer = new CustomerEntity(UUID.randomUUID(), "Acme Logistics", "ops@example.invalid",
                Tier.SILVER, "EUR");
        assertEquals(Tier.SILVER, customer.getTier());
        OrderEntity order = new OrderEntity(UUID.randomUUID(), "ORD-00000001", customer.getId(), "PLACED", 1999, "EUR",
                Instant.parse("2026-01-04T10:00:00Z"));
        assertEquals(1999, order.getTotalCents());
    }
}
`,
  }
}

export function ledgerFiles(): Record<string, string> {
  return {
    "ledger-spi/pom.xml": modulePom({
      module: MODULES[3],
      description: "Ledger client contract",
      deps: [],
    }),

    [`ledger-spi/src/main/java/${pkg}/ledger/spi/LedgerClient.java`]: `package com.example.orders.ledger.spi;

public interface LedgerClient {

    LedgerPostResponse post(LedgerPostRequest request);
}
`,

    [`ledger-spi/src/main/java/${pkg}/ledger/spi/LedgerPostRequest.java`]: `package com.example.orders.ledger.spi;

public record LedgerPostRequest(String orderId, String reference, long amountCents, String currency, String account) {
}
`,

    [`ledger-spi/src/main/java/${pkg}/ledger/spi/LedgerPostResponse.java`]: `package com.example.orders.ledger.spi;

public record LedgerPostResponse(String entryId, String status) {
}
`,

    [`ledger-spi/src/main/java/${pkg}/ledger/spi/LedgerUnavailableException.java`]: `package com.example.orders.ledger.spi;

/** Raised when the ledger is unreachable or answers with a server error. */
public class LedgerUnavailableException extends RuntimeException {

    public LedgerUnavailableException(String message) {
        super(message);
    }

    public LedgerUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
`,

    "ledger-client/pom.xml": modulePom({
      module: MODULES[4],
      description: "HTTP ledger client and its Spring wiring",
      deps: [
        internal("ledger-spi"),
        internal("orders-core"),
        deps().dep("org.springframework.boot", "spring-boot-starter"),
      ],
      testDeps: [junit],
    }),

    [`ledger-client/src/main/java/${pkg}/ledger/client/LedgerProperties.java`]: `package com.example.orders.ledger.client;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "ledger")
public class LedgerProperties {

    private String baseUrl = "http://localhost:8090";

    private String account = "ORDERS-ACC-1";

    private int timeoutMs = 2000;

    public String getBaseUrl() {
        return baseUrl;
    }

    public void setBaseUrl(String baseUrl) {
        this.baseUrl = baseUrl;
    }

    public String getAccount() {
        return account;
    }

    public void setAccount(String account) {
        this.account = account;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }

    public void setTimeoutMs(int timeoutMs) {
        this.timeoutMs = timeoutMs;
    }
}
`,

    [`ledger-client/src/main/java/${pkg}/ledger/client/HttpLedgerClient.java`]: `package com.example.orders.ledger.client;

import com.example.orders.core.OrderService;
import com.example.orders.ledger.spi.LedgerClient;
import com.example.orders.ledger.spi.LedgerPostRequest;
import com.example.orders.ledger.spi.LedgerPostResponse;
import com.example.orders.ledger.spi.LedgerUnavailableException;
import com.example.orders.persistence.OrderEntity;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;

public final class HttpLedgerClient implements LedgerClient {

    private final OrderService orderService;
    private final LedgerProperties properties;
    private final HttpClient http;

    public HttpLedgerClient(OrderService orderService, LedgerProperties properties) {
        this.orderService = orderService;
        this.properties = properties;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(properties.getTimeoutMs()))
                .build();
    }

    @Override
    public LedgerPostResponse post(LedgerPostRequest request) {
        OrderEntity order = orderService.requireOrder(UUID.fromString(request.orderId()));
        String payload = "{\\"reference\\":\\"" + order.getReference()
                + "\\",\\"amountCents\\":" + request.amountCents()
                + ",\\"currency\\":\\"" + request.currency()
                + "\\",\\"account\\":\\"" + request.account() + "\\"}";
        HttpRequest httpRequest = HttpRequest.newBuilder(URI.create(properties.getBaseUrl() + "/entries"))
                .timeout(Duration.ofMillis(properties.getTimeoutMs()))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload))
                .build();
        try {
            HttpResponse<String> response = http.send(httpRequest, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 500) {
                throw new LedgerUnavailableException("ledger answered " + response.statusCode());
            }
            return new LedgerPostResponse(entryId(response.body()), "POSTED");
        } catch (IOException failure) {
            throw new LedgerUnavailableException("ledger unreachable", failure);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new LedgerUnavailableException("interrupted", interrupted);
        }
    }

    private static String entryId(String body) {
        return "LED-" + Integer.toHexString(body == null ? 0 : body.hashCode());
    }
}
`,

    [`ledger-client/src/main/java/${pkg}/ledger/client/LedgerConfiguration.java`]: `package com.example.orders.ledger.client;

import com.example.orders.core.OrderService;
import com.example.orders.ledger.spi.LedgerClient;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(LedgerProperties.class)
public class LedgerConfiguration {

    @Bean
    public LedgerClient ledgerClient(OrderService orderService, LedgerProperties properties) {
        return new HttpLedgerClient(orderService, properties);
    }
}
`,
  }
}

export function coreFiles(): Record<string, string> {
  return {
    "orders-core/pom.xml": modulePom({
      module: MODULES[5],
      description: "Order application services, mapping and exports",
      deps: [
        internal("pricing"),
        internal("orders-persistence"),
        internal("ledger-spi"),
        deps().dep("org.springframework.boot", "spring-boot-starter"),
        deps().dep("org.springframework", "spring-tx"),
      ],
      testDeps: [junit],
    }),

    [`orders-core/src/main/java/${pkg}/core/OrderResponse.java`]: `package com.example.orders.core;

import java.time.Instant;

public record OrderResponse(
        String id,
        String reference,
        String customerId,
        String customerName,
        String tier,
        String currency,
        long totalCents,
        String status,
        Instant createdAt) {
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderSummary.java`]: `package com.example.orders.core;

import java.time.Instant;

public record OrderSummary(String id, String reference, long totalCents, String currency, String status,
        Instant createdAt) {
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderCreateCommand.java`]: `package com.example.orders.core;

import java.util.List;

public record OrderCreateCommand(String customerId, String currency, List<Line> lines) {

    public record Line(String sku, int quantity, long unitPriceCents) {
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderNotFoundException.java`]: `package com.example.orders.core;

import java.util.UUID;

public class OrderNotFoundException extends RuntimeException {

    public OrderNotFoundException(UUID id) {
        super("order not found: " + id);
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderMapper.java`]: `package com.example.orders.core;

import com.example.orders.common.Tier;
import com.example.orders.persistence.CustomerEntity;
import com.example.orders.persistence.OrderEntity;
import org.springframework.stereotype.Component;

@Component
public class OrderMapper {

    public OrderResponse toResponse(OrderEntity order, CustomerEntity customer) {
        return new OrderResponse(
                order.getId().toString(),
                order.getReference(),
                customer.getId().toString(),
                customer.getName(),
                tierName(customer.getTier()),
                order.getCurrency(),
                order.getTotalCents(),
                order.getStatus(),
                order.getCreatedAt());
    }

    public OrderSummary toSummary(OrderEntity order) {
        return new OrderSummary(
                order.getId().toString(),
                order.getReference(),
                order.getTotalCents(),
                order.getCurrency(),
                order.getStatus(),
                order.getCreatedAt());
    }

    static String tierName(Tier tier) {
        if (tier == null) {
            return Tier.NONE.name();
        }
        return tier.name();
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/Pagination.java`]: `package com.example.orders.core;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

public final class Pagination {

    public static final int MAX_PAGE_SIZE = 200;

    private Pagination() {
    }

    public static Pageable of(int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        return PageRequest.of(safePage, safeSize, Sort.by(Sort.Direction.DESC, "createdAt"));
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderClient.java`]: `package com.example.orders.core;

import com.example.orders.ledger.spi.LedgerClient;
import com.example.orders.ledger.spi.LedgerPostRequest;
import com.example.orders.ledger.spi.LedgerPostResponse;
import com.example.orders.ledger.spi.LedgerUnavailableException;
import org.springframework.stereotype.Component;

/** Posts order entries to the ledger and retries while the ledger is unavailable. */
@Component
public class OrderClient {

    private static final int MAX_ATTEMPTS = 12;
    private static final long BASE_BACKOFF_MILLIS = 200;

    private final LedgerClient ledger;

    public OrderClient(LedgerClient ledger) {
        this.ledger = ledger;
    }

    public LedgerPostResponse post(LedgerPostRequest request) {
        LedgerUnavailableException last = null;
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                return ledger.post(request);
            } catch (LedgerUnavailableException failure) {
                last = failure;
                pause(BASE_BACKOFF_MILLIS * attempt);
            }
        }
        throw last;
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new LedgerUnavailableException("interrupted while backing off", interrupted);
        }
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/InvoiceExporter.java`]: `package com.example.orders.core;

import org.springframework.stereotype.Component;

/** Renders the invoice export rows consumed by the finance importer. */
@Component
public class InvoiceExporter {

    public static final int NOTES_LIMIT = 40;

    public String exportLine(String invoiceRef, long amountCents, String notes) {
        return invoiceRef + ";" + amountCents + ";" + trimNotes(notes);
    }

    String trimNotes(String notes) {
        if (notes == null) {
            return "";
        }
        if (notes.length() <= NOTES_LIMIT) {
            return notes;
        }
        return notes.substring(0, NOTES_LIMIT);
    }
}
`,

    [`orders-core/src/main/java/${pkg}/core/OrderService.java`]: `package com.example.orders.core;

import com.example.orders.common.Ids;
import com.example.orders.common.Money;
import com.example.orders.ledger.spi.LedgerClient;
import com.example.orders.ledger.spi.LedgerPostRequest;
import com.example.orders.ledger.spi.LedgerPostResponse;
import com.example.orders.persistence.CustomerEntity;
import com.example.orders.persistence.CustomerRepository;
import com.example.orders.persistence.OrderEntity;
import com.example.orders.persistence.OrderItemEntity;
import com.example.orders.persistence.OrderItemRepository;
import com.example.orders.persistence.OrderRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderService {

    private final OrderRepository orders;
    private final OrderItemRepository items;
    private final CustomerRepository customers;
    private final OrderMapper mapper;
    private final OrderClient ledger;

    public OrderService(OrderRepository orders, OrderItemRepository items, CustomerRepository customers,
            OrderMapper mapper, OrderClient ledger) {
        this.orders = orders;
        this.items = items;
        this.customers = customers;
        this.mapper = mapper;
        this.ledger = ledger;
    }

    @Transactional(readOnly = true)
    public OrderResponse findById(UUID id) {
        OrderEntity order = requireOrder(id);
        CustomerEntity customer = customers.findById(order.getCustomerId())
                .orElseThrow(() -> new OrderNotFoundException(order.getCustomerId()));
        return mapper.toResponse(order, customer);
    }

    @Transactional(readOnly = true)
    public Page<OrderSummary> search(UUID customerId, String term, int page, int size) {
        return orders.search(customerId, term, Pagination.of(page, size)).map(mapper::toSummary);
    }

    @Transactional(readOnly = true)
    public OrderEntity requireOrder(UUID id) {
        return orders.findById(id).orElseThrow(() -> new OrderNotFoundException(id));
    }

    public List<OrderItemEntity> itemsOf(UUID orderId) {
        return items.findByOrderId(orderId);
    }

    @Transactional
    public OrderResponse create(OrderCreateCommand command) {
        UUID customerId = UUID.fromString(command.customerId());
        CustomerEntity customer = customers.findById(customerId)
                .orElseThrow(() -> new OrderNotFoundException(customerId));

        long totalCents = 0;
        List<OrderItemEntity> created = new ArrayList<>();
        for (OrderCreateCommand.Line line : command.lines()) {
            totalCents += Money.ofCents(line.unitPriceCents(), command.currency()).times(line.quantity()).cents();
            created.add(new OrderItemEntity(UUID.randomUUID(), UUID.randomUUID(), line.sku(), line.quantity(),
                    line.unitPriceCents(), "RESERVED"));
        }

        UUID orderId = UUID.randomUUID();
        OrderEntity order = new OrderEntity(orderId, Ids.orderRef(System.nanoTime() % 100_000_000L), customerId, "PLACED",
                totalCents, command.currency(), Instant.now());
        orders.save(order);
        for (OrderItemEntity item : created) {
            items.save(new OrderItemEntity(item.getId(), orderId, item.getSku(), item.getQuantity(),
                    item.getUnitPriceCents(), item.getStatus()));
        }
        return mapper.toResponse(order, customer);
    }

    public LedgerPostResponse postToLedger(OrderEntity order, String account) {
        return ledger.post(new LedgerPostRequest(order.getId().toString(), order.getReference(),
                order.getTotalCents(), order.getCurrency(), account));
    }
}
`,

    [`orders-core/src/test/java/${pkg}/core/OrderMapperTest.java`]: `package com.example.orders.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import com.example.orders.common.Tier;
import com.example.orders.persistence.CustomerEntity;
import com.example.orders.persistence.OrderEntity;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class OrderMapperTest {

    private final OrderMapper mapper = new OrderMapper();

    private static OrderEntity order() {
        return new OrderEntity(UUID.fromString("11111111-1111-1111-1111-111111111111"), "ORD-00000001",
                UUID.fromString("22222222-2222-2222-2222-222222222222"), "PLACED", 1999, "EUR",
                Instant.parse("2026-01-04T10:00:00Z"));
    }

    private static CustomerEntity customer(Tier tier) {
        return new CustomerEntity(UUID.fromString("22222222-2222-2222-2222-222222222222"), "Acme Logistics",
                "ops@example.invalid", tier, "EUR");
    }

    @Test
    void mapsAGoldCustomer() {
        OrderResponse response = mapper.toResponse(order(), customer(Tier.GOLD));
        assertEquals("GOLD", response.tier());
        assertEquals(1999, response.totalCents());
    }

    @Test
    void mapsASilverCustomer() {
        OrderResponse response = mapper.toResponse(order(), customer(Tier.SILVER));
        assertEquals("SILVER", response.tier());
    }

    @Test
    void mapsAGuestCheckout() {
        OrderResponse response = mapper.toResponse(order(), customer(null));
        assertNotNull(response.tier());
    }
}
`,

    [`orders-core/src/test/java/${pkg}/core/InvoiceExporterTest.java`]: `package com.example.orders.core;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class InvoiceExporterTest {

    private final InvoiceExporter exporter = new InvoiceExporter();

    @Test
    void keepsShortNotesUnchanged() {
        assertEquals("INV-1;1999;gift wrap", exporter.exportLine("INV-1", 1999, "gift wrap"));
    }

    @Test
    void keepsExactlyFortyCharacters() {
        String notes = "a".repeat(40);
        assertEquals(notes, exporter.trimNotes(notes));
    }

    @Test
    void trimsLongNotes() {
        assertEquals(40, exporter.trimNotes("b".repeat(90)).length());
    }
}
`,

    [`orders-core/src/test/java/${pkg}/core/OrderClientTest.java`]: `package com.example.orders.core;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.example.orders.ledger.spi.LedgerClient;
import com.example.orders.ledger.spi.LedgerPostRequest;
import com.example.orders.ledger.spi.LedgerPostResponse;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class OrderClientTest {

    @Test
    void returnsTheFirstSuccessfulResponse() {
        AtomicInteger attempt = new AtomicInteger();
        LedgerClient ledger = request -> {
            attempt.incrementAndGet();
            return new LedgerPostResponse("LED-1", "POSTED");
        };
        LedgerPostResponse response = new OrderClient(ledger)
                .post(new LedgerPostRequest("o-1", "ORD-1", 1999, "EUR", "ACC"));
        assertEquals("POSTED", response.status());
        assertEquals(1, attempt.get());
    }
}
`,
  }
}
