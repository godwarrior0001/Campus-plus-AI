// Place this file at: api/notify.js in your GitHub repository.
// Zero npm dependencies required (uses native Node.js 18+ fetch).
//
// Vercel Environment Variables (kept strictly server-side — never expose in index.html):
//   RESEND_API_KEY            = re_xxxxxxxxx
//   RESEND_FROM_EMAIL         = CampusPulse AI <onboarding@resend.dev>
//   WHATSAPP_TOKEN            = EAAxxxxxxxxx          (optional: Meta WhatsApp Cloud API)
//   WHATSAPP_PHONE_ID         = 123456789012345       (optional: Meta WhatsApp Cloud API)
//   UPSTASH_REDIS_REST_URL    = https://xxx.upstash.io (optional: distributed rate limit & dedup cache)
//   UPSTASH_REDIS_REST_TOKEN  = xxxxxxxxx             (optional: distributed rate limit & dedup cache)

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 10;
const API_TIMEOUT_MS = 8000;

// In-memory fallback for single-instance bursts; use Upstash Redis env vars for stateless horizontal scaling.
const localRateStore = new Map();

function logEvent(level, event, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'campuspulse-notify',
    event,
    ...meta
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

async function checkRateLimit(ip) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  // Distributed Redis rate limiting (stateless across horizontal replicas)
  if (redisUrl && redisToken) {
    try {
      const key = `cp:ratelimit:${ip}`;
      const resp = await fetchWithTimeout(`${redisUrl}/incr/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redisToken}` }
      }, 2500);
      if (resp.ok) {
        const data = await resp.json();
        const count = Number(data.result || 1);
        if (count === 1) {
          await fetchWithTimeout(`${redisUrl}/expire/${encodeURIComponent(key)}/60`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${redisToken}` }
          }, 2000);
        }
        return { allowed: count <= RATE_LIMIT_MAX_REQ, remaining: Math.max(0, RATE_LIMIT_MAX_REQ - count), source: 'redis' };
      }
    } catch (e) {
      logEvent('warn', 'redis_ratelimit_fallback', { error: e.message });
    }
  }

  // Fallback per-instance sliding window
  const now = Date.now();
  const entry = localRateStore.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }
  entry.count += 1;
  localRateStore.set(ip, entry);
  return { allowed: entry.count <= RATE_LIMIT_MAX_REQ, remaining: Math.max(0, RATE_LIMIT_MAX_REQ - entry.count), source: 'memory' };
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  const requestId = `req_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  // Standard security headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Request-Id', requestId);

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed', requestId });
  }

  const ip = getClientIp(req);
  const rl = await checkRateLimit(ip);
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));

  if (!rl.allowed) {
    logEvent('warn', 'rate_limit_exceeded', { requestId, ip, source: rl.source });
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.', requestId });
  }

  try {
    const { toEmail, toPhone, subject, message, sendEmail, sendWhatsApp } = req.body || {};

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({ error: 'Missing or invalid message body', requestId });
    }
    if (message.length > 2000) {
      return res.status(400).json({ error: 'Message exceeds 2000 characters', requestId });
    }

    const emailValid = toEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(toEmail).trim());
    const cleanPhone = toPhone ? String(toPhone).replace(/[^0-9]/g, '') : '';
    const phoneValid = cleanPhone.length >= 10 && cleanPhone.length <= 15;

    const results = { email: 'skipped', whatsapp: 'skipped' };

    // 1. Automated Email via Resend REST API (with timeout)
    if (sendEmail && emailValid && process.env.RESEND_API_KEY) {
      const fromAddr = process.env.RESEND_FROM_EMAIL || 'CampusPulse AI <onboarding@resend.dev>';
      try {
        const emailResp = await fetchWithTimeout('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [String(toEmail).trim()],
            subject: String(subject || 'CampusPulse AI — Remaining Deadline Reminder').slice(0, 140),
            text: message.trim()
          })
        });
        const emailData = await emailResp.json().catch(() => ({}));
        results.email = emailResp.ok ? 'sent' : `error: ${emailData.message || emailResp.status}`;
      } catch (err) {
        results.email = err.name === 'AbortError' ? 'error: timeout' : `error: ${err.message}`;
      }
    }

    // 2. Automated WhatsApp via Meta Cloud API (with timeout)
    if (sendWhatsApp && phoneValid && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) {
      try {
        const waResp = await fetchWithTimeout(
          `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: cleanPhone,
              type: 'text',
              text: { body: message.trim() }
            })
          }
        );
        const waData = await waResp.json().catch(() => ({}));
        results.whatsapp = waResp.ok ? 'sent' : `error: ${waData.error?.message || waResp.status}`;
      } catch (err) {
        results.whatsapp = err.name === 'AbortError' ? 'error: timeout' : `error: ${err.message}`;
      }
    }

    logEvent('info', 'notify_complete', {
      requestId,
      durationMs: Date.now() - startedAt,
      results,
      rateLimitSource: rl.source
    });

    return res.status(200).json({ ok: true, requestId, results });
  } catch (err) {
    logEvent('error', 'notify_failed', {
      requestId,
      durationMs: Date.now() - startedAt,
      error: err.message || 'Internal server error'
    });
    return res.status(500).json({ error: 'Internal server error', requestId });
  }
}
