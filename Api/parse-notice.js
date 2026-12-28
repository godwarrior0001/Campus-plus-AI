// Place this file at: api/parse-notice.js in your GitHub repository.
// Zero npm dependencies required (uses native Node.js 18+ fetch).
//
// Add this Environment Variable in Vercel Project Settings -> Environment Variables:
//   GEMINI_API_KEY = AIzaSy...          (from Google AI Studio: https://aistudio.google.com/)
//   GEMINI_MODEL   = gemini-2.5-flash   (optional override)

const API_TIMEOUT_MS = 30000;

function logEvent(level, event, meta = {}) {
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: 'campuspulse-parse-notice',
    event,
    ...meta
  }));
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  const requestId = `parse_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Request-Id', requestId);

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed', requestId });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server.',
      fallback: true,
      requestId
    });
  }

  try {
    const { text, fileBase64, fileMimeType, fileName, referenceDate } = req.body || {};
    const hasText = typeof text === 'string' && text.trim().length > 0;
    const hasFile = typeof fileBase64 === 'string' && fileBase64.length > 0 && typeof fileMimeType === 'string';

    if (!hasText && !hasFile) {
      return res.status(400).json({ error: 'Provide notice text or attach a file (image, PDF, or doc).', requestId });
    }

    const refIso = referenceDate || new Date().toISOString();
    const systemPrompt = [
      'You are CampusPulse AI, a careful multimodal event, hackathon, and academic notice analyzer for Indian college students.',
      `Current local reference date/time: ${refIso}.`,
      'Take your time to read EVERY visible text element, logo, date, time, track, prize, sponsor, college/company/community name, speaker, coordinator, portal name, and URL inside the attached image, PDF, or text.',
      'Extract ALL actionable deadlines, exams, hackathons, assignments, scholarships, internships, or campus events (if one poster lists multiple dates/rounds, return each separately).',
      'Rules:',
      '- Resolve relative dates (e.g., "kal" = +1 day, "parso" = +2 days, "3 Jan" = next matching Jan 3 relative to reference date) to a valid ISO 8601 timestamp (deadline_iso). If no time is given, default to 17:00 local time.',
      '- Capture display_time (e.g., "10:00 AM to 5:00 PM") when shown.',
      '- Category must be one of: "Exam", "Assignment", "Hackathon", "Scholarship", "Internship", "Campus Event".',
      '- Priority must be one of: "High", "Medium", "Low".',
      '- Mode must be one of: "Online", "Offline", "Hybrid", or "".',
      '- organizer: company, college, club, or community hosting/scheduling it.',
      '- theme_or_genre: domain, tracks, genre, or topic (e.g., "AI/ML, Open Innovation", "DSA & Systems").',
      '- venue_or_platform: physical venue/room OR portal name (e.g., "Unstop", "Devfolio", "Auditorium Hall A").',
      '- action_url: extract ONLY if a real URL is visible in the notice; otherwise return "".',
      '- prep_checklist: generate 3 to 5 specific, smart preparation steps tailored to THIS exact event/exam/hackathon (what to build, carry, revise, verify, or submit).'
    ].join('\n');

    const parts = [{ text: systemPrompt }];
    if (hasText) parts.push({ text: `Notice / caption text:\n${text.trim()}` });
    if (hasFile) {
      parts.push({
        text: `Attached file: "${fileName || 'notice'}". Inspect carefully and extract every detail into the schema.`
      });
      parts.push({
        inline_data: {
          mime_type: fileMimeType,
          data: fileBase64
        }
      });
    }

    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    let geminiResp;
    try {
      geminiResp = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                events: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      title: { type: 'STRING' },
                      category: { type: 'STRING' },
                      theme_or_genre: { type: 'STRING' },
                      deadline_iso: { type: 'STRING' },
                      display_time: { type: 'STRING' },
                      mode: { type: 'STRING' },
                      organizer: { type: 'STRING' },
                      speaker: { type: 'STRING' },
                      coordinator: { type: 'STRING' },
                      prizes_or_perks: { type: 'STRING' },
                      venue_or_platform: { type: 'STRING' },
                      eligibility: { type: 'STRING' },
                      action_url: { type: 'STRING' },
                      priority: { type: 'STRING' },
                      prep_checklist: {
                        type: 'ARRAY',
                        items: { type: 'STRING' }
                      }
                    },
                    required: ['title', 'category', 'deadline_iso', 'priority', 'prep_checklist']
                  }
                }
              },
              required: ['events']
            }
          }
        })
      });
    } finally {
      clearTimeout(timer);
    }

    if (!geminiResp.ok) {
      const errBody = await geminiResp.text().catch(() => '');
      logEvent('error', 'gemini_http_error', { requestId, status: geminiResp.status, detail: errBody.slice(0, 200) });
      return res.status(502).json({ error: 'Gemini API request failed.', fallback: true, requestId });
    }

    const payload = await geminiResp.json();
    const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawJson);
    const events = Array.isArray(parsed.events) ? parsed.events : [];

    logEvent('info', 'gemini_parse_success', {
      requestId,
      model,
      durationMs: Date.now() - startedAt,
      eventCount: events.length,
      hasFile
    });

    return res.status(200).json({ ok: true, model, requestId, events });
  } catch (err) {
    const isTimeout = err.name === 'AbortError';
    logEvent('error', 'gemini_parse_exception', { requestId, timeout: isTimeout, error: err.message });
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout ? 'Gemini analysis timed out.' : 'Failed to parse notice with Gemini.',
      fallback: true,
      requestId
    });
  }
}
