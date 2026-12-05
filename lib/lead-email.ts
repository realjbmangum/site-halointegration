/**
 * Server-side half of form delivery. Runs inside the Pages Function at
 * functions/api/lead.js, never in the browser.
 *
 * The browser posts one of two shapes to /api/lead:
 *
 *   { kind: "quote",   lead: LeadInput,               turnstileToken }
 *   { kind: "contact", fields: Record<string,string>, turnstileToken }
 *
 * This module re-validates everything the browser sent (the browser's own
 * checks are a convenience, not a control) and turns it into a plain-text
 * email. Plain text on purpose: nothing a visitor types can become markup
 * in Kyle's inbox.
 *
 * Sending is not done here. The Pages Function hands the result to the
 * lead-mailer Worker over a service binding, because Pages Functions cannot
 * hold a send_email binding. See workers/lead-mailer/.
 */

import { createLeadPayload, type LeadInput, type LeadPayload } from "./leads.ts"

export type LeadEmail = {
  subject: string
  text: string
  replyTo: string
}

export class SubmissionError extends Error {}

/** Longest value accepted for any single field, the message excepted. */
const MAX_FIELD = 300
const MAX_MESSAGE = 5000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Contact form fields, in the order they appear on /contact/. */
const CONTACT_FIELDS = [
  ["firstName", "First name"],
  ["lastName", "Last name"],
  ["companyName", "Company or property"],
  ["propertyType", "Property type"],
  ["city", "City"],
  ["state", "State"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["message", "Message"],
] as const

const CONTACT_REQUIRED = ["firstName", "lastName", "email", "phone"] as const

/** Labels for the extra answers the landing forms collect. */
const EXTRA_LABELS: Record<string, string> = {
  numberOfLocations: "Number of locations",
  cameraCount: "Rough number of cameras",
  squareFootageOrDrops: "Square footage or number of drops",
  timeline: "Timeline",
}

/** Collapse whitespace so a value cannot add lines to a header. */
function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim()
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function checkLength(label: string, value: string, max = MAX_FIELD): void {
  if (value.length > max) throw new SubmissionError(`${label} is too long`)
}

function checkEmail(value: string): void {
  if (!EMAIL_PATTERN.test(value)) throw new SubmissionError("Email is not valid")
}

function labelFor(key: string): string {
  if (EXTRA_LABELS[key]) return EXTRA_LABELS[key]
  const spaced = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function validateQuote(raw: unknown, submittedAt?: string): LeadPayload {
  if (!raw || typeof raw !== "object") throw new SubmissionError("Missing lead")
  const input = raw as Record<string, unknown>

  const fields: Record<string, string> = {}
  const rawFields = input.fields
  if (rawFields && typeof rawFields === "object") {
    const entries = Object.entries(rawFields as Record<string, unknown>)
    if (entries.length > 10) throw new SubmissionError("Too many fields")
    for (const [key, value] of entries) {
      if (!/^[a-zA-Z]{1,40}$/.test(key)) throw new SubmissionError("Bad field name")
      fields[key] = oneLine(asString(value))
    }
  }

  const lead: LeadInput = {
    name: oneLine(asString(input.name)),
    business: oneLine(asString(input.business)),
    phone: oneLine(asString(input.phone)),
    email: oneLine(asString(input.email)),
    need: oneLine(asString(input.need)),
    page: oneLine(asString(input.page)),
    campaign: oneLine(asString(input.campaign)),
    fields,
  }

  for (const [key, value] of Object.entries(lead)) {
    if (typeof value === "string") checkLength(key, value)
  }
  for (const [key, value] of Object.entries(fields)) checkLength(key, value)

  let payload: LeadPayload
  try {
    payload = createLeadPayload(lead, submittedAt)
  } catch (error) {
    throw new SubmissionError((error as Error).message)
  }
  checkEmail(payload.email)
  if (!payload.page.startsWith("/")) throw new SubmissionError("Bad page")
  return payload
}

export function quoteEmail(lead: LeadPayload): LeadEmail {
  // Core fields are written after the extras, and extras that reuse a core
  // name are skipped, so an extra answer cannot impersonate name or email.
  const core = new Set(["name", "business", "phone", "email", "need", "page", "campaign"])
  const extras = Object.entries(lead.fields)
    .filter(([key]) => !core.has(key))
    .map(([key, value]) => `${labelFor(key)}: ${value}`)

  const lines = [
    `New quote request from ${lead.page}`,
    "",
    `Name: ${lead.name}`,
    `Business: ${lead.business}`,
    `Phone: ${lead.phone}`,
    `Email: ${lead.email}`,
    `Need: ${lead.need}`,
    ...extras,
    "",
    `Page: ${lead.page}`,
    `Campaign: ${lead.campaign}`,
    `Submitted: ${lead.submittedAt}`,
    "",
    "Reply to this email to answer the customer directly.",
  ]

  return {
    subject: oneLine(`Quote request from ${lead.page}`),
    text: lines.join("\n"),
    replyTo: lead.email,
  }
}

export function validateContact(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") throw new SubmissionError("Missing fields")
  const input = raw as Record<string, unknown>

  const clean: Record<string, string> = {}
  for (const [key, label] of CONTACT_FIELDS) {
    const value = asString(input[key])
    const tidy = key === "message" ? value.trim() : oneLine(value)
    checkLength(label, tidy, key === "message" ? MAX_MESSAGE : MAX_FIELD)
    if (tidy) clean[key] = tidy
  }

  const missing = CONTACT_REQUIRED.filter((key) => !clean[key])
  if (missing.length > 0) {
    throw new SubmissionError(`Contact form is missing ${missing.join(", ")}`)
  }
  checkEmail(clean.email)
  return clean
}

export function contactEmail(fields: Record<string, string>, submittedAt: string): LeadEmail {
  const name = `${fields.firstName} ${fields.lastName}`
  const lines = ["New message from the website contact form", ""]
  for (const [key, label] of CONTACT_FIELDS) {
    if (!fields[key] || key === "message") continue
    lines.push(`${label}: ${fields[key]}`)
  }
  lines.push("", "Message:", fields.message || "(none)", "", `Submitted: ${submittedAt}`, "")
  lines.push("Reply to this email to answer the customer directly.")

  return {
    subject: oneLine(`Website contact from ${name}`),
    text: lines.join("\n"),
    replyTo: fields.email,
  }
}

/**
 * Turns a parsed request body into the email to send. Throws
 * SubmissionError for anything the visitor could fix or a bot could send.
 */
export function buildLeadEmail(body: unknown, now = new Date().toISOString()): LeadEmail {
  if (!body || typeof body !== "object") throw new SubmissionError("Bad request")
  const { kind } = body as { kind?: unknown }
  if (kind === "quote") return quoteEmail(validateQuote((body as { lead?: unknown }).lead, now))
  if (kind === "contact") {
    return contactEmail(validateContact((body as { fields?: unknown }).fields), now)
  }
  throw new SubmissionError("Unknown form")
}
