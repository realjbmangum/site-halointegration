import assert from "node:assert/strict"
import test from "node:test"
import { buildLeadEmail, SubmissionError } from "../lib/lead-email.ts"

const NOW = "2026-12-05T12:00:00.000Z"

const quote = {
  kind: "quote",
  turnstileToken: "token",
  lead: {
    name: " Ada ",
    business: "North Shop",
    phone: "2545550100",
    email: "ada@example.com",
    need: "New cameras",
    page: "/cameras",
    campaign: "cameras",
    fields: { numberOfLocations: "1", cameraCount: " 8 " },
  },
}

const contact = {
  kind: "contact",
  turnstileToken: "token",
  fields: {
    firstName: "Ada",
    lastName: "Lovelace",
    companyName: "North Shop",
    email: "ada@example.com",
    phone: "2545550100",
    message: "Line one\nLine two",
    "cf-turnstile-response": "ignored",
  },
}

test("quote email keeps the old subject, labels extras, and replies to the visitor", () => {
  const email = buildLeadEmail(quote, NOW)

  assert.equal(email.subject, "Quote request from /cameras")
  assert.equal(email.replyTo, "ada@example.com")
  assert.match(email.text, /^Name: Ada$/m)
  assert.match(email.text, /^Rough number of cameras: 8$/m)
  assert.match(email.text, /^Number of locations: 1$/m)
  assert.match(email.text, /^Campaign: cameras$/m)
  assert.match(email.text, /^Submitted: 2026-12-05T12:00:00.000Z$/m)
})

test("an extra field cannot impersonate a core field", () => {
  const email = buildLeadEmail(
    { ...quote, lead: { ...quote.lead, fields: { email: "evil@example.com", cameraCount: "8" } } },
    NOW,
  )
  assert.equal(email.replyTo, "ada@example.com")
  assert.doesNotMatch(email.text, /evil@example.com/)
})

test("newlines cannot reach the subject or a header-like line", () => {
  const email = buildLeadEmail(
    { ...quote, lead: { ...quote.lead, page: "/cameras\nBcc: x@example.com" } },
    NOW,
  )
  assert.doesNotMatch(email.subject, /[\r\n]/)
  assert.doesNotMatch(email.text, /^Bcc:/m)
})

test("quote validation rejects missing fields, bad email and oversize values", () => {
  assert.throws(() => buildLeadEmail({ ...quote, lead: { ...quote.lead, name: " " } }, NOW), SubmissionError)
  assert.throws(() => buildLeadEmail({ ...quote, lead: { ...quote.lead, email: "nope" } }, NOW), /Email/)
  assert.throws(
    () => buildLeadEmail({ ...quote, lead: { ...quote.lead, business: "x".repeat(301) } }, NOW),
    /too long/,
  )
  assert.throws(
    () => buildLeadEmail({ ...quote, lead: { ...quote.lead, fields: { "bad key": "1" } } }, NOW),
    /field name/,
  )
})

test("contact email lists known fields, keeps message lines, and drops unknown keys", () => {
  const email = buildLeadEmail(contact, NOW)

  assert.equal(email.subject, "Website contact from Ada Lovelace")
  assert.equal(email.replyTo, "ada@example.com")
  assert.match(email.text, /^Company or property: North Shop$/m)
  assert.match(email.text, /^Message:\nLine one\nLine two$/m)
  assert.doesNotMatch(email.text, /cf-turnstile-response|ignored/)
})

test("contact validation requires name, email and phone", () => {
  const { phone, ...noPhone } = contact.fields
  assert.throws(() => buildLeadEmail({ ...contact, fields: noPhone }, NOW), /missing phone/)
})

test("unknown form kinds are rejected", () => {
  assert.throws(() => buildLeadEmail({ kind: "other" }, NOW), /Unknown form/)
  assert.throws(() => buildLeadEmail(null, NOW), SubmissionError)
})
