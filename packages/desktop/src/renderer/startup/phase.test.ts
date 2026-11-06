import { expect, test } from "bun:test"
import { canTransition, type StartupPhase } from "./phase"

const phases: StartupPhase[] = ["initializing", "restoring", "onboarding", "creating-workspace", "ready", "recoverable-error"]

test("every phase can report a recoverable startup failure", () => {
  for (const phase of phases.filter((phase) => phase !== "recoverable-error")) {
    expect(canTransition(phase, "recoverable-error")).toBe(true)
  }
})

test("a revealed window never returns to an earlier startup phase", () => {
  expect(canTransition("ready", "initializing")).toBe(false)
  expect(canTransition("ready", "restoring")).toBe(false)
  expect(canTransition("ready", "onboarding")).toBe(false)
  expect(canTransition("ready", "creating-workspace")).toBe(false)
})

test("onboarding cannot run after restoration has been skipped", () => {
  expect(canTransition("initializing", "onboarding")).toBe(true)
  expect(canTransition("onboarding", "creating-workspace")).toBe(true)
  expect(canTransition("creating-workspace", "onboarding")).toBe(true)
  expect(canTransition("restoring", "creating-workspace")).toBe(false)
})

test("a failure can recover into readiness", () => {
  expect(canTransition("recoverable-error", "ready")).toBe(true)
  expect(canTransition("recoverable-error", "onboarding")).toBe(false)
})

test("repeating a phase is a no-op rather than a transition", () => {
  for (const phase of phases) expect(canTransition(phase, phase)).toBe(true)
})
