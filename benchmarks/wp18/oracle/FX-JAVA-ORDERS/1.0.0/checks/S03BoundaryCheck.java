import com.example.orders.common.Money;
import com.example.orders.pricing.DiscountCalculator;

/**
 * Hidden S03 boundary check. Runs against the pricing module with no test
 * framework and no build tool, so it also works as a fixture self-check.
 *
 * Exit 0 means every boundary case rounds half-up at cent scale.
 */
public final class S03BoundaryCheck {

    private static final int PERCENT = 15;
    private static final long[][] CASES = {
        {1, 0},
        {99, 15},
        {199, 30},
        {250, 38},
        {333, 50},
        {499, 75},
        {777, 117},
        {999, 150},
    };

    public static void main(String[] args) {
        DiscountCalculator calculator = new DiscountCalculator();
        int failures = 0;
        for (long[] testCase : CASES) {
            long actual = calculator.apply(Money.ofCents(testCase[0], "EUR"), PERCENT).cents();
            if (actual != testCase[1]) {
                failures++;
                System.out.println("FAIL total=" + testCase[0] + " expected=" + testCase[1] + " actual=" + actual);
            }
        }
        System.out.println("cases=" + CASES.length + " failures=" + failures);
        if (failures > 0) {
            System.exit(1);
        }
    }
}
