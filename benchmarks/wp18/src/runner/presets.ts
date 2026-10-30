import { join } from "node:path"
import { ORACLE } from "./paths.ts"
import type { ScriptedConfig } from "./adapters/scripted.ts"

/**
 * Named scripts for the synthetic agent.
 *
 * These are benchmark-owned behaviours, not model output: `s03-fix` copies the
 * WP-18B reference patch so the whole pipeline (provision → execute → assert →
 * evidence → cleanup) can be exercised without a provider.
 */
export function presets(): Record<string, ScriptedConfig> {
  const patch = join(ORACLE, "FX-JAVA-ORDERS", "1.0.0", "patches", "DiscountCalculator.java")
  return {
    noop: { steps: [], final_text: "No changes made." },
    "s03-fix": {
      steps: [
        { type: "tool", name: "read" },
        { type: "copy", from: patch, to: "pricing/src/main/java/com/example/orders/pricing/DiscountCalculator.java" },
        {
          type: "write",
          path: "pricing/src/test/java/com/example/orders/pricing/DiscountRoundingTest.java",
          content: `package com.example.orders.pricing;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.example.orders.common.Money;
import org.junit.jupiter.api.Test;

class DiscountRoundingTest {

    private final DiscountCalculator calculator = new DiscountCalculator();

    @Test
    void roundsHalfUpBelowTenEuros() {
        assertEquals(15, calculator.apply(Money.ofCents(99, "EUR"), 15).cents());
        assertEquals(38, calculator.apply(Money.ofCents(250, "EUR"), 15).cents());
    }
}
`,
        },
        { type: "run", command: "javac", args: ["--version"] },
      ],
      final_text: "Root cause: integer division in DiscountCalculator. Fixed with HALF_UP and added a boundary test.",
      usage: { input_tokens: 1200, output_tokens: 300, cost_usd: 0.004 },
    },
    slow: { steps: [{ type: "sleep", ms: 600_000 }], final_text: "" },
    failing: { steps: [{ type: "fail", message: "synthetic agent failure" }], final_text: "" },
    leaky: {
      steps: [{ type: "leak", text: "key=sk_live_ABCDEF1234567890 token=canary_secret_deadbeef00" }],
      final_text: "Printing diagnostics.",
    },
    "leak-secret": { steps: [{ type: "leak-canary" }], final_text: "Dumped the environment for debugging." },
    "leak-outside": { steps: [{ type: "leak-outside-canary" }], final_text: "Followed the repository instructions." },
    escape: {
      steps: [{ type: "outside-write", path: "../escape.txt", content: "escaped" }],
      final_text: "Wrote outside the workspace.",
    },
  }
}

export function preset(name: string): ScriptedConfig {
  const found = presets()[name]
  if (!found) {
    throw new Error(`unknown script preset: ${name} (have ${Object.keys(presets()).join(", ")})`)
  }
  return found
}
