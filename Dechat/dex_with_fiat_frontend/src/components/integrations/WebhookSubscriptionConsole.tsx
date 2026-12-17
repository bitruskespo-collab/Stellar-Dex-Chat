'use client';
import { useState } from 'react';

/**
 * Integration webhook subscription console (#476).
 * Explains data categories and delivery semantics before an endpoint is
 * added; all authorization is enforced server-side by the API routes.
 */
const EVENT_TYPES = [
  'payout.quoted',
  'payout.initiated',
  'payout.succeeded',
  'payout.failed',
  'payout.reversed',
] as const;

export function WebhookSubscriptionConsole() {
  const [url, setUrl] = useState('');
  const [selected, setSelected] = useState<string[]>(['payout.succeeded']);
  const [message, setMessage] = useState<string | null>(null);

  async function create() {
    const res = await fetch('/api/integrations/webhooks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, eventTypes: selected }),
    });
    const data = await res.json().catch(() => ({}));
    setMessage(
      res.ok
        ? 'Subscription created paused. Echo the verification token from your endpoint to activate it.'
        : (data.error ?? 'Could not create subscription'),
    );
  }

  return (
    <section aria-label="Webhook subscriptions">
      <h2>Webhook subscriptions</h2>
      <p>
        We send payout lifecycle metadata only (IDs, status, amounts,
        currency) — never bank details or secrets. Delivery is
        at-least-once with signed payloads and bounded retries; deduplicate
        on the event ID. Endpoints must be https and prove ownership before
        activation.
      </p>
      <label>
        Endpoint URL
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhooks" />
      </label>
      {EVENT_TYPES.map((t) => (
        <label key={t}>
          <input
            type="checkbox"
            checked={selected.includes(t)}
            onChange={(e) =>
              setSelected((s) => (e.target.checked ? [...s, t] : s.filter((x) => x !== t)))
            }
          />
          {t}
        </label>
      ))}
      <button type="button" onClick={create}>Create subscription</button>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
