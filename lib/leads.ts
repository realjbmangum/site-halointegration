/**
 * Form delivery, browser side.
 *
 * Every form on the site posts to /api/lead (functions/api/lead.js) with a
 * Turnstile token. That function checks the token, re-validates the
 * submission with lib/lead-email.ts, and has the lead-mailer Worker email it
 * from leads@mail.halointegration.com to info@halointegration.com. Formspree
 * is no longer used.
 *
 * Landing-page quotes go through submitLead with one payload, which is the
 * contract:
 *   name, business, phone, email, need, page, campaign, fields, submittedAt
 *
 * `fields` holds answers that are not on every form (camera count, drops,
 * timeline). `page` is the path ("/cameras"). `campaign` is the stable
 * slug ("cameras", "structured-cabling"). `submittedAt` is an ISO timestamp;
 * the server stamps its own on the email.
 *
 * If the planned Halo back-office gets an intake API, the Pages Function is
 * the place to forward the same LeadPayload to it.
 *
 * The contact page calls submitContact with its own field names
 * (firstName, lastName, companyName, ...).
 */

export const LEAD_ENDPOINT = "/api/lead"

export type LeadInput = {
  name: string
  business: string
  phone: string
  email: string
  need: string
  page: string
  campaign: string
  fields?: Record<string, string>
}

export type LeadPayload = {
  name: string
  business: string
  phone: string
  email: string
  need: string
  page: string
  campaign: string
  fields: Record<string, string>
  submittedAt: string
}

const CORE_KEYS = [
  "name",
  "business",
  "phone",
  "email",
  "need",
  "page",
  "campaign",
] as const

export function createLeadPayload(
  input: LeadInput,
  submittedAt = new Date().toISOString(),
): LeadPayload {
  const trimmed = {
    name: input.name?.trim() ?? "",
    business: input.business?.trim() ?? "",
    phone: input.phone?.trim() ?? "",
    email: input.email?.trim() ?? "",
    need: input.need?.trim() ?? "",
    page: input.page?.trim() ?? "",
    campaign: input.campaign?.trim() ?? "",
  }

  const missing = CORE_KEYS.filter((key) => !trimmed[key])
  if (missing.length > 0) {
    throw new Error(`Lead is missing ${missing.join(", ")}`)
  }

  const fields: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.fields ?? {})) {
    const clean = value.trim()
    if (clean) fields[key] = clean
  }

  return { ...trimmed, fields, submittedAt }
}

async function postLead(body: object): Promise<void> {
  const response = await fetch(LEAD_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    throw new Error("Form submission failed")
  }
}

export async function submitLead(input: LeadInput, turnstileToken: string): Promise<LeadPayload> {
  const lead = createLeadPayload(input)
  await postLead({ kind: "quote", lead, turnstileToken })
  return lead
}

export async function submitContact(
  fields: Record<string, string>,
  turnstileToken: string,
): Promise<void> {
  await postLead({ kind: "contact", fields, turnstileToken })
}
