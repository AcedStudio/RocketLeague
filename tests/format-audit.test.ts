import { test } from "node:test";
import assert from "node:assert/strict";
import { isRegistrationOpen, effectiveCompStatus, PLATFORM_LABELS } from "../src/lib/format.ts";

test("isRegistrationOpen respects registration_deadline", () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0);
  const future = new Date(now + 3600_000);
  const past = new Date(now - 3600_000);

  assert.equal(isRegistrationOpen({ status: "registration", registration_deadline: null }, now), true);
  assert.equal(isRegistrationOpen({ status: "registration", registration_deadline: future }, now), true);
  assert.equal(isRegistrationOpen({ status: "registration", registration_deadline: past }, now), false);
  assert.equal(isRegistrationOpen({ status: "closed", registration_deadline: future }, now), false);
});

test("effectiveCompStatus flips expired registration to closed", () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0);
  const past = new Date(now - 60_000);
  assert.equal(effectiveCompStatus({ status: "registration", registration_deadline: past }, now), "closed");
  assert.equal(effectiveCompStatus({ status: "in_progress", registration_deadline: past }, now), "in_progress");
});

test("PLATFORM_LABELS includes Nintendo Switch", () => {
  assert.equal(PLATFORM_LABELS.switch, "Nintendo Switch");
});
