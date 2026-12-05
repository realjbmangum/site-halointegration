// lead-mailer: sends website form submissions to info@halointegration.com.
//
// Only the halointegration Pages project can reach this Worker, through the
// LEAD_MAILER service binding in the site's wrangler.json. It has no
// workers.dev URL and no route, so nothing on the internet can call it
// directly. Turnstile and form validation happen in functions/api/lead.js
// before anything gets here.
//
// The sender and recipient are fixed here and enforced again by the
// send_email binding's allowlists in wrangler.jsonc, so a bug upstream can
// never turn this into a relay.
//
// Sender domain mail.halointegration.com is onboarded for Cloudflare Email
// Sending. It is a subdomain on purpose: the apex keeps its Microsoft 365
// MX, SPF and (absent) DMARC untouched.

const FROM = { email: "leads@mail.halointegration.com", name: "Halo Integration Website" }
const TO = "info@halointegration.com"
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 })

    let message
    try {
      message = await request.json()
    } catch {
      return new Response("Bad JSON", { status: 400 })
    }

    const subject = typeof message.subject === "string" ? message.subject.replace(/[\r\n]+/g, " ").slice(0, 200) : ""
    const text = typeof message.text === "string" ? message.text.slice(0, 20_000) : ""
    const replyTo = typeof message.replyTo === "string" && EMAIL_PATTERN.test(message.replyTo) ? message.replyTo : undefined
    if (!subject || !text) return new Response("Missing subject or text", { status: 400 })

    try {
      const result = await env.EMAIL.send({ from: FROM, to: TO, subject, text, replyTo })
      return Response.json({ ok: true, messageId: result?.messageId })
    } catch (error) {
      console.error("send failed", error?.code, error?.message)
      return Response.json({ ok: false, code: error?.code ?? "UNKNOWN" }, { status: 502 })
    }
  },
}
