package com.example.orders.pricing;

import com.example.orders.common.Money;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Reference repair for DEF-ROUND: compute the percentage in decimal space and
 * round half-up once, at cent scale. Used only to prove the hidden boundary
 * check passes on a correct implementation.
 */
public final class DiscountCalculator {

    public Money apply(Money total, int percent) {
        if (percent < 0 || percent > 100) {
            throw new IllegalArgumentException("percent out of range: " + percent);
        }
        long discount = BigDecimal.valueOf(total.cents())
                .multiply(BigDecimal.valueOf(percent))
                .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP)
                .longValueExact();
        return Money.ofCents(discount, total.currency());
    }

    public Money applyToTotal(Money total, int percent) {
        return total.minus(apply(total, percent));
    }
}
