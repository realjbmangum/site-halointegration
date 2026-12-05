"use client"

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react"

/**
 * Cloudflare Turnstile, the bot check in front of every form.
 *
 * The site key is public and belongs in the bundle. The matching secret is
 * the Pages secret TURNSTILE_SECRET_KEY, checked in functions/api/lead.js.
 * The widget ("halointegration.com forms", managed mode) allows
 * halointegration.com, halointegration.pages.dev and its preview
 * subdomains, and localhost.
 *
 * Rendered explicitly so it works after client-side navigation. A token is
 * single-use, so forms call reset() after every submit attempt.
 */
export const TURNSTILE_SITE_KEY = "0x4AAAAAAGhpjZUQrErYzTqm"

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

type TurnstileApi = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script")
      script.src = SCRIPT_SRC
      script.async = true
      script.defer = true
      script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile missing")))
      script.onerror = () => {
        scriptPromise = null
        reject(new Error("Turnstile failed to load"))
      }
      document.head.appendChild(script)
    })
  }
  return scriptPromise
}

export type TurnstileHandle = { reset: () => void }

type TurnstileProps = {
  /** Called with a token when the check passes, and with null when it expires or fails. */
  onToken: (token: string | null) => void
  className?: string
}

export const Turnstile = forwardRef<TurnstileHandle, TurnstileProps>(function Turnstile(
  { onToken, className },
  ref,
) {
  const container = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const callback = useRef(onToken)
  callback.current = onToken

  useImperativeHandle(ref, () => ({
    reset() {
      callback.current(null)
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current)
    },
  }))

  useEffect(() => {
    let cancelled = false
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !container.current || widgetId.current) return
        widgetId.current = turnstile.render(container.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: "dark",
          callback: (token: string) => callback.current(token),
          "expired-callback": () => callback.current(null),
          "error-callback": () => callback.current(null),
        })
      })
      .catch(() => callback.current(null))

    return () => {
      cancelled = true
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current)
      widgetId.current = null
    }
  }, [])

  return <div ref={container} className={className} />
})
