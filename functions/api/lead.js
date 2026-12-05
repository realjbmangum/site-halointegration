// POST /api/lead: every form on the site posts here.
//
// 1. Check the Turnstile token with Cloudflare (secret TURNSTILE_SECRET_KEY,
//    a Pages secret for both production and preview).
// 2. Validate the submission and build a plain-text email (lib/lead-email.ts).
// 3. Hand it to the lead-mailer Worker over the LEAD_MAILER service binding.
//    That Worker owns the send_email binding, the sender
//    (leads@mail.halointegration.com) and the only recipient
//    (info@halointegration.com). See workers/lead-mailer/.
//
// Responses are JSON { ok: true } or { ok: false, error }. The browser only
// shows a generic message, so error text is for logs and debugging.

import { buildLeadEmail, SubmissionError } from "../../lib/lead-email.ts"

const MAX_BODY_BYTES = 20_000
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

export async function onRequestPost(context) {
  const { request, env } = context

  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return reply(413, "Too large")

  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(400, "Bad JSON")
  }

  const human = await verifyTurnstile(
    env.TURNSTILE_SECRET_KEY,
    body?.turnstileToken,
    request.headers.get("CF-Connecting-IP"),
  )
  if (!human) return reply(403, "Verification failed")

  let email
  try {
    email = buildLeadEmail(body)
  } catch (error) {
    if (error instanceof SubmissionError) return reply(400, error.message)
    throw error
  }

  const sent = await env.LEAD_MAILER.fetch("https://lead-mailer/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(email),
  })
  if (!sent.ok) {
    console.error("lead-mailer failed", sent.status, await sent.text())
    return reply(502, "Could not send")
  }

  return reply(200)
}

async function verifyTurnstile(secret, token, ip) {
  if (!secret || typeof token !== "string" || !token || token.length > 2048) return false
  const form = new FormData()
  form.append("secret", secret)
  form.append("response", token)
  if (ip) form.append("remoteip", ip)
  try {
    const response = await fetch(SITEVERIFY, { method: "POST", body: form })
    const result = await response.json()
    return result.success === true
  } catch (error) {
    console.error("turnstile siteverify failed", error)
    return false
  }
}

function reply(status, error) {
  return Response.json(status === 200 ? { ok: true } : { ok: false, error }, { status })
}
