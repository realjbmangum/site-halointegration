import assert from "node:assert/strict"
import test from "node:test"
import { createLeadPayload } from "../lib/leads.ts"

const input = {
  name: " Ada ",
  business: "North Shop",
  phone: "2545550100",
  email: "ada@example.com",
  need: "New cameras",
  page: "/cameras",
  campaign: "cameras",
  fields: { cameraCount: " 8 ", blank: "   " },
}

test("createLeadPayload trims core fields, drops blank extras, and stamps the time", () => {
  const lead = createLeadPayload(input, "2026-11-12T12:00:00.000Z")

  assert.deepEqual(lead, {
    name: "Ada",
    business: "North Shop",
    phone: "2545550100",
    email: "ada@example.com",
    need: "New cameras",
    page: "/cameras",
    campaign: "cameras",
    fields: { cameraCount: "8" },
    submittedAt: "2026-11-12T12:00:00.000Z",
  })
})

test("a blank name is rejected before anything is sent", () => {
  assert.throws(() => createLeadPayload({ ...input, name: " " }), /missing name/)
})
