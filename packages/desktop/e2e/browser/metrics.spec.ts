import { _electron as electron, expect, test } from "@playwright/test"
import electronPath from "electron"
import path from "node:path"

const main = path.join(import.meta.dirname, "out", "main", "index.mjs")
const SESSION = "ses_metrics"

/** A valid tab ID, distinct per index so each page gets its own partition. */
const tab = (index: number) =>
  `tab_${String(index).padStart(8, "0")}-0000-4000-8000-${String(index).padStart(12, "0")}`

type Sample = { label: string; workingSetMB: number; peakMB: number; processes: number }

/**
 * Records what the embedded views cost this machine, rather than asserting numbers that depend on
 * it: the file is evidence for the release report, and its assertions only check that the harness
 * really created and released the views it measured.
 */
test("records the process memory of embedded Chromium views", async () => {
  const app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  const page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harness !== "undefined")

  const sample = async (label: string): Promise<Sample> => {
    const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
    const rss = metrics.reduce((sum, metric) => sum + (metric.memory?.workingSetSize ?? 0), 0)
    const peak = metrics.reduce((sum, metric) => sum + (metric.memory?.peakWorkingSetSize ?? 0), 0)

    return {
      label,
      workingSetMB: Math.round((rss / 1024) * 10) / 10,
      peakMB: Math.round((peak / 1024) * 10) / 10,
      processes: metrics.length,
    }
  }

  const samples: Sample[] = []
  const timings: { label: string; ms: number }[] = []
  const time = async <A>(label: string, run: () => Promise<A>) => {
    const start = performance.now()
    const value = await run()
    timings.push({ label, ms: Math.round(performance.now() - start) })

    return value
  }

  // The window and its renderer, before any embedded page exists.
  await page.waitForTimeout(750)
  samples.push(await sample("startup, no tabs"))

  const openTab = (index: number) =>
    time(`open tab ${index}`, () =>
      page.evaluate(({ sessionID, tabID }) => window.harness.open(sessionID, tabID), {
        sessionID: SESSION,
        tabID: tab(index),
      }),
    )

  await openTab(1)
  await page.waitForTimeout(500)
  samples.push(await sample("1 embedded tab"))

  await openTab(2)
  await openTab(3)
  await page.waitForTimeout(500)
  samples.push(await sample("3 embedded tabs"))

  await openTab(4)
  await openTab(5)
  await page.waitForTimeout(500)
  samples.push(await sample("5 embedded tabs"))

  // A navigation in a live page, measured the way an agent's would be.
  const fixture = await page.evaluate(() => window.harness.fixtureURL())
  const first = (await page.evaluate(
    ({ sessionID, tabID }) => window.harness.lookup(sessionID, tabID),
    { sessionID: SESSION, tabID: tab(1) },
  )) as { embed: string }
  await time("navigate one page", () =>
    page.evaluate(
      ({ id, url }) => window.harness.navigate(id, url),
      { id: first.embed, url: `${fixture}?tab=navigated` },
    ),
  )

  const opened = await page.evaluate(() => window.harness.views())
  expect(opened).toHaveLength(5)

  for (const index of [1, 2, 3, 4, 5])
    await page.evaluate(({ sessionID, tabID }) => window.harness.close(sessionID, tabID), {
      sessionID: SESSION,
      tabID: tab(index),
    })
  await page.waitForTimeout(1_000)
  samples.push(await sample("after closing every tab"))
  expect(await page.evaluate(() => window.harness.views())).toHaveLength(0)

  const report = [
    `platform ${process.platform} ${process.arch}, electron ${(await app.evaluate(({ app }) => app.getVersion()))}`,
    ...samples.map(
      (value) =>
        `${value.label}: ${value.workingSetMB} MB working set across ${value.processes} processes (peak ${value.peakMB} MB)`,
    ),
    ...timings.map((value) => `${value.label}: ${value.ms} ms`),
  ]
  console.log(`\nBROWSER RESOURCES\n${report.join("\n")}\n`)

  // The measurement is only meaningful if the processes were there to measure.
  expect(samples[0]!.processes).toBeGreaterThan(0)
  expect(samples[3]!.processes).toBeGreaterThan(samples[0]!.processes)

  await app.close()
})
