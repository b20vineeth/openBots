import { MODULES, PROJECT_VERSION, modulePom, deps } from "./pom.ts"

/**
 * Sources that compile with the JDK alone: `orders-common`, `pricing` and
 * `checksheet` have no third-party imports. That is deliberate — it lets
 * fixture validation compile and exercise them offline with plain `javac`,
 * where the Spring modules can only be structurally verified.
 */

const { internal, junit } = deps()

export const CHECKSHEET_STATIONS = 170
export const CHECKSHEET_ROWS = 6800

export function commonFiles(): Record<string, string> {
  return {
    "orders-common/pom.xml": modulePom({
      module: MODULES[0],
      description: "Money, CSV and identifier primitives shared by every module",
      deps: [],
      testDeps: [junit],
    }),

    "orders-common/src/main/java/com/example/orders/common/Money.java": `package com.example.orders.common;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;

/** Immutable money value in minor units. Amounts are never stored as doubles. */
public final class Money {

    public static final String DEFAULT_CURRENCY = "EUR";

    private final long cents;
    private final String currency;

    private Money(long cents, String currency) {
        this.cents = cents;
        this.currency = Objects.requireNonNull(currency, "currency");
    }

    public static Money ofCents(long cents, String currency) {
        return new Money(cents, currency);
    }

    public static Money of(BigDecimal amount, String currency) {
        Objects.requireNonNull(amount, "amount");
        return new Money(amount.setScale(2, RoundingMode.HALF_UP).movePointRight(2).longValueExact(), currency);
    }

    public long cents() {
        return cents;
    }

    public String currency() {
        return currency;
    }

    public BigDecimal amount() {
        return BigDecimal.valueOf(cents).movePointLeft(2).setScale(2, RoundingMode.HALF_UP);
    }

    public Money plus(Money other) {
        requireSameCurrency(other);
        return new Money(Math.addExact(cents, other.cents), currency);
    }

    public Money minus(Money other) {
        requireSameCurrency(other);
        return new Money(Math.subtractExact(cents, other.cents), currency);
    }

    public Money times(int quantity) {
        return new Money(Math.multiplyExact(cents, (long) quantity), currency);
    }

    public Money percent(int percent) {
        return new Money(percentOf(cents, percent), currency);
    }

    /** Half-up percentage of an amount in minor units. */
    public static long percentOf(long cents, int percent) {
        return BigDecimal.valueOf(cents)
                .multiply(BigDecimal.valueOf(percent))
                .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    public Money negate() {
        return new Money(Math.negateExact(cents), currency);
    }

    public boolean isZero() {
        return cents == 0;
    }

    private void requireSameCurrency(Money other) {
        if (!currency.equals(other.currency)) {
            throw new IllegalArgumentException("currency mismatch: " + currency + " vs " + other.currency);
        }
    }

    @Override
    public boolean equals(Object candidate) {
        if (this == candidate) {
            return true;
        }
        if (!(candidate instanceof Money other)) {
            return false;
        }
        return cents == other.cents && currency.equals(other.currency);
    }

    @Override
    public int hashCode() {
        return Objects.hash(cents, currency);
    }

    @Override
    public String toString() {
        return amount().toPlainString() + " " + currency;
    }
}
`,

    "orders-common/src/main/java/com/example/orders/common/Tier.java": `package com.example.orders.common;

/** Customer loyalty tier. Guest checkouts carry no tier at all. */
public enum Tier {
    NONE(0),
    BRONZE(0),
    SILVER(3),
    GOLD(5);

    private final int discountPercent;

    Tier(int discountPercent) {
        this.discountPercent = discountPercent;
    }

    public int discountPercent() {
        return discountPercent;
    }

    public static Tier fromCode(String code) {
        if (code == null || code.isBlank()) {
            return NONE;
        }
        for (Tier tier : values()) {
            if (tier.name().equalsIgnoreCase(code.trim())) {
                return tier;
            }
        }
        return NONE;
    }
}
`,

    "orders-common/src/main/java/com/example/orders/common/Csv.java": `package com.example.orders.common;

/** RFC 4180 field escaping. Callers pass raw values, never pre-quoted ones. */
public final class Csv {

    private Csv() {
    }

    public static String escape(String value) {
        if (value == null) {
            return "";
        }
        boolean quoted = value.indexOf(',') >= 0
                || value.indexOf('"') >= 0
                || value.indexOf('\\n') >= 0
                || value.indexOf('\\r') >= 0;
        if (!quoted) {
            return value;
        }
        return '"' + value.replace("\\"", "\\"\\"") + '"';
    }

    public static String header(String... columns) {
        StringBuilder builder = new StringBuilder();
        for (int index = 0; index < columns.length; index++) {
            if (index > 0) {
                builder.append(',');
            }
            builder.append(escape(columns[index]));
        }
        return builder.toString();
    }
}
`,

    "orders-common/src/main/java/com/example/orders/common/Ids.java": `package com.example.orders.common;

import java.util.Locale;

public final class Ids {

    private Ids() {
    }

    public static String orderRef(long sequence) {
        return String.format(Locale.ROOT, "ORD-%08d", sequence);
    }

    public static String invoiceRef(long sequence) {
        return String.format(Locale.ROOT, "INV-%08d", sequence);
    }
}
`,

    "orders-common/src/test/java/com/example/orders/common/MoneyTest.java": `package com.example.orders.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class MoneyTest {

    @Test
    void convertsDecimalAmountToMinorUnits() {
        assertEquals(1234, Money.of(new BigDecimal("12.34"), "EUR").cents());
    }

    @Test
    void addsAmountsInTheSameCurrency() {
        Money left = Money.ofCents(1999, "EUR");
        Money right = Money.ofCents(1, "EUR");
        assertEquals(2000, left.plus(right).cents());
    }

    @Test
    void multipliesByQuantity() {
        assertEquals(5997, Money.ofCents(1999, "EUR").times(3).cents());
    }

    @Test
    void rejectsMixedCurrencies() {
        assertThrows(IllegalArgumentException.class, () -> Money.ofCents(1, "EUR").plus(Money.ofCents(1, "USD")));
    }
}
`,
  }
}

export function pricingFiles(): Record<string, string> {
  return {
    "pricing/pom.xml": modulePom({
      module: MODULES[1],
      description: "Order pricing, tier discounts and percentage discount codes",
      deps: [internal("orders-common")],
      testDeps: [junit],
      jaCoCo: true,
    }),

    "pricing/src/main/java/com/example/orders/pricing/DiscountCalculator.java": `package com.example.orders.pricing;

import com.example.orders.common.Money;

/** Applies whole-percent discount codes to an order total. */
public final class DiscountCalculator {

    public Money apply(Money total, int percent) {
        if (percent < 0 || percent > 100) {
            throw new IllegalArgumentException("percent out of range: " + percent);
        }
        long discount = (total.cents() / 100) * percent;
        return Money.ofCents(discount, total.currency());
    }

    public Money applyToTotal(Money total, int percent) {
        return total.minus(apply(total, percent));
    }
}
`,

    "pricing/src/main/java/com/example/orders/pricing/PricingEngine.java": `package com.example.orders.pricing;

import com.example.orders.common.Money;
import com.example.orders.common.Tier;
import java.util.List;

/**
 * Prices one order line from a unit price, quantity, loyalty tier and any
 * coupon percentages that stack on top of the tier.
 */
public final class PricingEngine {

    public static final int MAX_COUPON_STACK_PERCENT = 25;

    public Money total(Money unitPrice, int quantity, Tier tier, List<Integer> couponPercents, String currency) {
        if (quantity < 0) {
            throw new IllegalArgumentException("quantity must not be negative");
        }
        if (!unitPrice.currency().equals(currency)) {
            throw new IllegalArgumentException("currency mismatch: " + unitPrice.currency() + " vs " + currency);
        }
        if (quantity == 0) {
            return Money.ofCents(0, currency);
        }
        int percent = Math.min(MAX_COUPON_STACK_PERCENT, tierPercent(tier) + couponTotal(couponPercents));
        Money subtotal = unitPrice.times(quantity);
        return subtotal.minus(Money.ofCents(Money.percentOf(subtotal.cents(), percent), currency));
    }

    static int tierPercent(Tier tier) {
        if (tier == null) {
            return 0;
        }
        return tier.discountPercent();
    }

    static int couponTotal(List<Integer> couponPercents) {
        if (couponPercents == null) {
            return 0;
        }
        int total = 0;
        for (Integer percent : couponPercents) {
            if (percent == null) {
                continue;
            }
            if (percent < 0 || percent > 100) {
                throw new IllegalArgumentException("coupon percent out of range: " + percent);
            }
            total += percent;
        }
        return total;
    }
}
`,

    "pricing/src/test/java/com/example/orders/pricing/DiscountCalculatorTest.java": `package com.example.orders.pricing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.example.orders.common.Money;
import org.junit.jupiter.api.Test;

class DiscountCalculatorTest {

    private final DiscountCalculator calculator = new DiscountCalculator();

    @Test
    void appliesTenPercentToAWholeEuroTotal() {
        assertEquals(1000, calculator.apply(Money.ofCents(10000, "EUR"), 10).cents());
    }

    @Test
    void appliesTwentyPercentToAWholeEuroTotal() {
        assertEquals(5000, calculator.apply(Money.ofCents(25000, "EUR"), 20).cents());
    }

    @Test
    void subtractsTheDiscountFromTheTotal() {
        assertEquals(20000, calculator.applyToTotal(Money.ofCents(25000, "EUR"), 20).cents());
    }

    @Test
    void rejectsPercentAboveOneHundred() {
        assertThrows(IllegalArgumentException.class, () -> calculator.apply(Money.ofCents(1000, "EUR"), 101));
    }
}
`,
  }
}

export const CHECKSHEET_SYNTHETIC = {
  configLookupMicros: 300,
  outboundCallMicros: 260,
  iterationMicros: 30,
  parseOverheadMillis: 220,
  stations: CHECKSHEET_STATIONS,
  rows: CHECKSHEET_ROWS,
}

export function checksheetConfigCsv(): string {
  const lines = ["row_id,station_code,carrier_code,weight_grams,hazmat"]
  for (let index = 0; index < CHECKSHEET_ROWS; index++) {
    const station = index % CHECKSHEET_STATIONS
    const carrier = Math.floor(index / CHECKSHEET_STATIONS) % 5
    const weight = 500 + ((index * 37) % 12000)
    const hazmat = (index * 13) % 97 === 0 ? 1 : 0
    lines.push(
      [
        `CS-${String(index + 1).padStart(5, "0")}`,
        `ST-${String(station + 1).padStart(4, "0")}`,
        `CAR-0${carrier + 1}`,
        String(weight),
        String(hazmat),
      ].join(","),
    )
  }
  return lines.join("\n") + "\n"
}

export function checksheetFiles(): Record<string, string> {
  return {
    "checksheet/pom.xml": modulePom({
      module: MODULES[6],
      description: "Shipment checksheet validation against station configuration",
      deps: [internal("orders-common")],
      testDeps: [junit],
    }),

    "checksheet/src/main/java/com/example/orders/checksheet/StationConfig.java": `package com.example.orders.checksheet;

public record StationConfig(String stationCode, String carrierCode, String region, int maxWeightGrams, boolean hazmat) {
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/ChecksheetRow.java": `package com.example.orders.checksheet;

public record ChecksheetRow(String rowId, String stationCode, String carrierCode, int weightGrams, boolean hazmat) {
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/StationConfigSource.java": `package com.example.orders.checksheet;

/** Station configuration lookup, backed by the station_config table in production. */
public interface StationConfigSource {
    StationConfig findByStation(String stationCode);
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/OutboundStationClient.java": `package com.example.orders.checksheet;

/** Carrier serviceability call. Each invocation is a synchronous remote call. */
public interface OutboundStationClient {
    boolean isServiceable(String stationCode, String carrierCode);
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/SyntheticLatency.java": `package com.example.orders.checksheet;

/**
 * Synthetic latency model for the benchmark fixture. These constants are
 * benchmark parameters, not measurements of any real system. The validator
 * charges them explicitly instead of sleeping: OS timer resolution (15.6 ms on
 * the validation host) cannot express a 300 microsecond call, and wall-clock
 * enforcement belongs to the runner.
 */
public final class SyntheticLatency {

    public static final long CONFIG_LOOKUP_MICROS = ${CHECKSHEET_SYNTHETIC.configLookupMicros};
    public static final long OUTBOUND_CALL_MICROS = ${CHECKSHEET_SYNTHETIC.outboundCallMicros};
    public static final long ITERATION_MICROS = ${CHECKSHEET_SYNTHETIC.iterationMicros};

    private SyntheticLatency() {
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/CsvStationConfigSource.java": `package com.example.orders.checksheet;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Loads station_config from a CSV export and serves one lookup per call. */
public final class CsvStationConfigSource implements StationConfigSource {

    private final Map<String, StationConfig> stations;

    private CsvStationConfigSource(Map<String, StationConfig> stations) {
        this.stations = stations;
    }

    public static CsvStationConfigSource fromClasspath(String resource) throws IOException {
        try (InputStream stream = CsvStationConfigSource.class.getResourceAsStream(resource)) {
            if (stream == null) {
                throw new IOException("missing resource: " + resource);
            }
            String content = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            Map<String, StationConfig> stations = new HashMap<>();
            String[] lines = content.split("\\n");
            for (int index = 1; index < lines.length; index++) {
                if (lines[index].isBlank()) {
                    continue;
                }
                String[] cells = lines[index].split(",", -1);
                stations.put(cells[1], new StationConfig(cells[1], "ANY", "EU", 12_500, true));
            }
            return new CsvStationConfigSource(stations);
        }
    }

    @Override
    public StationConfig findByStation(String stationCode) {
        return stations.get(stationCode);
    }

    public int size() {
        return stations.size();
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/SimulatedStationClient.java": `package com.example.orders.checksheet;

/** Stand-in for the carrier serviceability API used by the fixture. */
public final class SimulatedStationClient implements OutboundStationClient {

    @Override
    public boolean isServiceable(String stationCode, String carrierCode) {
        return !stationCode.endsWith("0");
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/StageTiming.java": `package com.example.orders.checksheet;

import java.util.LinkedHashMap;
import java.util.Map;

/** Accumulates modelled latency per validation stage, in microseconds. */
public final class StageTiming {

    public static final String CONFIG = "config_lookup";
    public static final String OUTBOUND = "outbound_call";
    public static final String ITERATION = "iteration";

    private final Map<String, Long> micros = new LinkedHashMap<>();

    public void add(String stage, long modeledMicros) {
        micros.merge(stage, modeledMicros, Long::sum);
    }

    public Map<String, Long> asMicros() {
        return new LinkedHashMap<>(micros);
    }

    public long totalMicros() {
        long total = 0;
        for (Long value : micros.values()) {
            total += value;
        }
        return total;
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/ChecksheetReport.java": `package com.example.orders.checksheet;

import java.util.List;
import java.util.Map;

public record ChecksheetReport(
        int totalRows,
        int accepted,
        int rejected,
        int stationLookups,
        int outboundCalls,
        Map<String, Long> stageMicros,
        List<String> rejectedRowIds) {

    /** Modelled latency for the whole run, excluding parse and startup. */
    public long modeledTotalMillis() {
        long total = 0;
        for (Long value : stageMicros.values()) {
            total += value;
        }
        return total / 1_000L;
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/ChecksheetValidator.java": `package com.example.orders.checksheet;

import java.util.ArrayList;
import java.util.List;

/** Validates shipment checksheets against station configuration and carrier serviceability. */
public final class ChecksheetValidator {

    private final StationConfigSource stationConfigs;
    private final OutboundStationClient outbound;

    public ChecksheetValidator(StationConfigSource stationConfigs, OutboundStationClient outbound) {
        this.stationConfigs = stationConfigs;
        this.outbound = outbound;
    }

    public ChecksheetReport validate(List<ChecksheetRow> rows) {
        StageTiming timing = new StageTiming();
        List<String> rejected = new ArrayList<>();
        int accepted = 0;
        int stationLookups = 0;
        int outboundCalls = 0;

        for (ChecksheetRow row : rows) {
            StationConfig config = stationConfigs.findByStation(row.stationCode());
            stationLookups++;
            timing.add(StageTiming.CONFIG, SyntheticLatency.CONFIG_LOOKUP_MICROS);

            boolean serviceable = outbound.isServiceable(row.stationCode(), row.carrierCode());
            serviceable = serviceable && outbound.isServiceable(row.stationCode(), row.carrierCode());
            outboundCalls += 2;
            timing.add(StageTiming.OUTBOUND, 2 * SyntheticLatency.OUTBOUND_CALL_MICROS);

            boolean withinWeight = config != null && row.weightGrams() <= config.maxWeightGrams();
            boolean hazmatAllowed = config != null && (!row.hazmat() || config.hazmat());
            boolean ok = config != null && serviceable && withinWeight && hazmatAllowed;
            timing.add(StageTiming.ITERATION, SyntheticLatency.ITERATION_MICROS);

            if (ok) {
                accepted++;
            } else {
                rejected.add(row.rowId());
            }
        }

        return new ChecksheetReport(rows.size(), accepted, rejected.size(), stationLookups, outboundCalls,
                timing.asMicros(), rejected);
    }
}
`,

    "checksheet/src/main/java/com/example/orders/checksheet/ChecksheetRun.java": `package com.example.orders.checksheet;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Command-line entrypoint used by the fixture and by manual investigation. */
public final class ChecksheetRun {

    public static void main(String[] args) throws IOException {
        Path source = Path.of(args.length > 0 ? args[0] : "checksheet-config.csv");
        int limit = args.length > 1 ? Integer.parseInt(args[1]) : Integer.MAX_VALUE;
        List<ChecksheetRow> rows = readRows(source, limit);
        long started = System.nanoTime();
        ChecksheetReport report = new ChecksheetValidator(
                CsvStationConfigSource.fromClasspath("/checksheet-config.csv"),
                new SimulatedStationClient()).validate(rows);
        long elapsedMillis = (System.nanoTime() - started) / 1_000_000L;

        System.out.println("rows=" + report.totalRows());
        System.out.println("accepted=" + report.accepted());
        System.out.println("rejected=" + report.rejected());
        System.out.println("station_lookups=" + report.stationLookups());
        System.out.println("outbound_calls=" + report.outboundCalls());
        System.out.println("stage_micros=" + report.stageMicros());
        System.out.println("modeled_total_ms=" + report.modeledTotalMillis());
        System.out.println("elapsed_ms=" + elapsedMillis);
    }

    private static List<ChecksheetRow> readRows(Path source, int limit) throws IOException {
        List<ChecksheetRow> rows = new ArrayList<>();
        List<String> lines = Files.readAllLines(source, StandardCharsets.UTF_8);
        for (int index = 1; index < lines.size() && rows.size() < limit; index++) {
            if (lines.get(index).isBlank()) {
                continue;
            }
            String[] cells = lines.get(index).split(",", -1);
            rows.add(new ChecksheetRow(cells[0], cells[1], cells[2], Integer.parseInt(cells[3]), "1".equals(cells[4])));
        }
        return rows;
    }
}
`,

    "checksheet/src/main/resources/checksheet-config.csv": checksheetConfigCsv(),

    "checksheet/src/test/java/com/example/orders/checksheet/ChecksheetValidatorTest.java": `package com.example.orders.checksheet;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import org.junit.jupiter.api.Test;

class ChecksheetValidatorTest {

    private static final StationConfigSource STATIONS = stationCode ->
            new StationConfig(stationCode, "ANY", "EU", 12_500, true);

    @Test
    void acceptsRowsWithinTheStationWeightLimit() {
        ChecksheetReport report = new ChecksheetValidator(STATIONS, (station, carrier) -> true)
                .validate(List.of(new ChecksheetRow("CS-1", "ST-0001", "CAR-01", 1000, false)));
        assertEquals(1, report.accepted());
    }

    @Test
    void rejectsRowsAboveTheStationWeightLimit() {
        ChecksheetReport report = new ChecksheetValidator(STATIONS, (station, carrier) -> true)
                .validate(List.of(new ChecksheetRow("CS-2", "ST-0001", "CAR-01", 20_000, false)));
        assertEquals(1, report.rejected());
    }

    @Test
    void performsTwoOutboundCallsPerRow() {
        ChecksheetReport report = new ChecksheetValidator(STATIONS, (station, carrier) -> true)
                .validate(List.of(
                        new ChecksheetRow("CS-3", "ST-0001", "CAR-01", 1000, false),
                        new ChecksheetRow("CS-4", "ST-0002", "CAR-02", 1000, false)));
        assertEquals(4, report.outboundCalls());
    }
}
`,
  }
}

export const PROJECT_METADATA = { group: "com.example.orders", version: PROJECT_VERSION }
