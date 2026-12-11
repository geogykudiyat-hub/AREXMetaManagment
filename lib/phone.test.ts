import { test } from "node:test"; import assert from "node:assert/strict";
import { joinPhone, splitPhone, phoneText } from "./phone.ts";
test("join", () => {
  assert.equal(joinPhone("IN", "98765 43210"), "9876543210");
  assert.equal(joinPhone("IN", "098765 43210"), "9876543210");
  assert.equal(joinPhone("IN", "91 98765 43210"), "9876543210");
  assert.equal(joinPhone("IN", "+91 98765 43210"), "9876543210");
  assert.equal(joinPhone("IN", "12345"), null);
  assert.equal(joinPhone("AE", "050 123 4567"), "+971501234567");
  assert.equal(joinPhone("GB", "07700 900123"), "+447700900123");
  assert.equal(joinPhone("IN", "+44 7700 900123"), "+447700900123");
  assert.equal(joinPhone("AE", "0044 7700 900123"), "+447700900123");
  assert.equal(joinPhone("US", "12"), null);
});
test("split + show", () => {
  assert.deepEqual(splitPhone("+971501234567"), { iso: "AE", local: "501234567" });
  assert.deepEqual(splitPhone("+12025550123", "CA"), { iso: "CA", local: "2025550123" });
  assert.deepEqual(splitPhone("9876543210", "AE"), { iso: "IN", local: "9876543210" });
  assert.deepEqual(splitPhone("0484 2345678"), { iso: "IN", local: "0484 2345678" });
  assert.equal(joinPhone("IN", "0484 2345678"), "4842345678");
  assert.equal(phoneText("+447700900123"), "+44 7700900123");
  assert.equal(phoneText("9876543210"), "98765 43210");
});
