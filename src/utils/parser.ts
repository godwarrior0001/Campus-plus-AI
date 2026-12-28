import { DeadlineCategory, DeadlineItem, PriorityLevel, UserProfile } from '../types';
import { formatDisplayDate, getTimeRemaining, sanitizeURL } from './storage';

const VALID_CATEGORIES: DeadlineCategory[] = [
  'Exam',
  'Assignment',
  'Hackathon',
  'Scholarship',
  'Internship',
  'Campus Event'
];

const VALID_PRIORITIES: PriorityLevel[] = ['High', 'Medium', 'Low'];

export function addDaysISO(days: number, hour = 17, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function normalizeGeminiEvent(
  ev: Partial<DeadlineItem> & { prep_checklist?: Array<string | { label: string }> },
  fallbackLabel: string
): DeadlineItem {
  const cat = VALID_CATEGORIES.includes(ev.category as DeadlineCategory)
    ? (ev.category as DeadlineCategory)
    : 'Campus Event';
  const pri = VALID_PRIORITIES.includes(ev.priority as PriorityLevel)
    ? (ev.priority as PriorityLevel)
    : 'Medium';
  const dt = new Date(ev.deadline_iso || '');
  const deadline_iso = !Number.isNaN(dt.getTime()) ? dt.toISOString() : addDaysISO(3, 17, 0);

  const rawSteps = Array.isArray(ev.prep_checklist) ? ev.prep_checklist : [];
  const prep_checklist =
    rawSteps.length > 0
      ? rawSteps.slice(0, 6).map((step, i) => ({
          id: `gem-step-${Date.now()}-${Math.random().toString(36).slice(2, 5)}-${i}`,
          label: typeof step === 'string' ? step.trim() : String(step?.label || '').trim(),
          completed: false
        }))
      : [
          {
            id: `gem-step-${Date.now()}`,
            label: 'Review full notice guidelines and complete registration',
            completed: false
          }
        ];

  return {
    id: `gem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(ev.title || 'Scheduled Deadline').trim(),
    category: cat,
    theme_or_genre: String(ev.theme_or_genre || '').trim(),
    prizes_or_perks: String(ev.prizes_or_perks || '').trim(),
    deadline_iso,
    display_time: String(ev.display_time || '').trim(),
    mode: String(ev.mode || '').trim(),
    speaker: String(ev.speaker || '').trim(),
    organizer: String(ev.organizer || '').trim(),
    coordinator: String(ev.coordinator || '').trim(),
    venue_or_platform: String(ev.venue_or_platform || 'Campus / Online').trim(),
    eligibility: String(ev.eligibility || 'All Students').trim(),
    action_url: sanitizeURL(ev.action_url || ''),
    priority: pri,
    completed: false,
    source_snippet: `Analyzed by Gemini AI · ${fallbackLabel}`,
    prep_checklist
  };
}

export function parseNoticeTextFallback(text: string): DeadlineItem {
  const raw = text.trim();
  const lower = raw.toLowerCase();

  let category: DeadlineCategory = 'Campus Event';
  if (/hackathon|ideathon|buildathon|exhibition|competition|dipex|unstop|devfolio/.test(lower)) {
    category = 'Hackathon';
  } else if (/exam|mid-sem|end-sem|viva|practical|quiz|test/.test(lower)) {
    category = 'Exam';
  } else if (/assignment|lab|submission|report|record|journal/.test(lower)) {
    category = 'Assignment';
  } else if (/scholarship|fellowship|stipend|grant/.test(lower)) {
    category = 'Scholarship';
  } else if (/internship|placement|drive|hiring|resume/.test(lower)) {
    category = 'Internship';
  }

  let priority: PriorityLevel = 'Medium';
  if (/urgent|extended|mandatory|final call|last date|tomorrow|today|asap/.test(lower)) {
    priority = 'High';
  } else if (/optional|informal|club meetup/.test(lower)) {
    priority = 'Low';
  }

  const months: Record<string, number> = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
    apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
    aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
    nov: 10, november: 10, dec: 11, december: 11
  };
  let deadline_iso = addDaysISO(3, 17, 0);
  const dateMatch = raw.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?/i
  );
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = months[dateMatch[2].toLowerCase()];
    const year = dateMatch[3] ? Number(dateMatch[3]) : new Date().getFullYear();
    const parsed = new Date(year, month, day, 23, 59, 0, 0);
    if (!Number.isNaN(parsed.getTime())) {
      deadline_iso = parsed.toISOString();
    }
  }

  const urlMatch = raw.match(/(https?:\/\/[^\s)]+|www\.[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)]*)?)/i);
  const action_url = sanitizeURL(urlMatch ? urlMatch[1] : '');

  const lines = raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 3);
  const title = (lines[0] || 'Campus Notice').slice(0, 80);

  const orgMatch = raw.match(/(?:organized by|organizer|hosted by|presented by)[:\s]*([^\n]{3,70})/i);
  const genreMatch = raw.match(/(?:theme|genre|tracks?|domain)[:\s]*([^\n]{3,70})/i);
  const prizeMatch = raw.match(/(?:prize(?:s| pool)?|rewards?|perks?)[:\s]*([^\n]{3,70})/i);
  const speakerMatch = raw.match(/(?:speaker|by)[:\s]+([A-Z][a-zA-Z. ]{2,40})/);
  const coordMatch = raw.match(/(?:coordinator)[:\s]+([^\n]{3,50})/i);
  const mode = /\boffline\b/i.test(lower)
    ? 'Offline'
    : /\bhybrid\b/i.test(lower)
    ? 'Hybrid'
    : /\bonline\b|unstop|zoom|meet/i.test(lower)
    ? 'Online'
    : '';
  const timeRangeMatch = raw.match(
    /(\d{1,2}:\d{2}\s*(?:AM|PM)\s*(?:to|-)\s*\d{1,2}:\d{2}\s*(?:AM|PM))/i
  );

  const keyLines = lines.filter((l) =>
    /submit|upload|bring|register|must|eligib|cgpa|verify|fee|id card|laptop|deadline|ppt|pdf|form|link|mandatory/i.test(
      l
    )
  );
  const chosenSteps = (keyLines.length >= 2 ? keyLines : lines.slice(1)).slice(0, 4);
  const fallbackSteps = [
    'Review notice guidelines and confirm all dates',
    'Prepare required documents, prototype, or team details',
    action_url ? 'Complete submission via the linked portal before deadline' : 'Attend / complete schedule on time'
  ];

  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    category,
    theme_or_genre: genreMatch ? genreMatch[1].trim() : '',
    prizes_or_perks: prizeMatch ? prizeMatch[1].trim() : '',
    deadline_iso,
    display_time: timeRangeMatch ? timeRangeMatch[1] : '',
    mode,
    speaker: speakerMatch ? speakerMatch[1].trim() : '',
    organizer: orgMatch ? orgMatch[1].trim() : '',
    coordinator: coordMatch ? coordMatch[1].trim() : '',
    venue_or_platform: action_url ? new URL(action_url).hostname.replace(/^www\./, '') : 'Campus / Portal',
    eligibility: 'All Students',
    action_url,
    priority,
    completed: false,
    source_snippet: 'Parsed locally from notice text (connect GEMINI_API_KEY for deep AI analysis)',
    prep_checklist: (chosenSteps.length >= 2 ? chosenSteps : fallbackSteps).map((label, idx) => ({
      id: `step-${Date.now()}-${idx}`,
      label,
      completed: false
    }))
  };
}

export function buildReminderMessage(item: DeadlineItem, profile: UserProfile): string {
  const rem = getTimeRemaining(item.deadline_iso);
  const recipientName = profile.name.trim() || 'John Doe';
  const pendingList = item.prep_checklist
    .filter((s) => !s.completed)
    .map((s) => `• ${s.label}`)
    .join('\n');
  const safeUrl = sanitizeURL(item.action_url);
  const dueText = formatDisplayDate(item.deadline_iso);
  const venueText = item.venue_or_platform || 'Campus / Online';

  if (safeUrl) {
    return [
      `Hello ${recipientName},`,
      '',
      'Action Required — Your submission is still pending:',
      `📌 ${item.title} (${item.category} · ${item.priority} Priority)`,
      `⏰ Deadline: ${dueText} (${rem.label})`,
      `📍 Platform / Venue: ${venueText}`,
      item.organizer ? `🏢 Hosted By: ${item.organizer}` : '',
      pendingList ? `\nRemaining Checklist:\n${pendingList}` : '',
      '',
      '🔗 Submit Directly Here (no need to reopen the app):',
      safeUrl,
      '',
      '— CampusPulse AI Reminder'
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello ${recipientName},`,
    '',
    'Upcoming Reminder — This scheduled item is still pending:',
    `📌 ${item.title} (${item.category} · ${item.priority} Priority)`,
    `⏰ Date & Time: ${dueText} (${rem.label})`,
    `📍 Venue / Location: ${venueText}`,
    item.organizer ? `🏢 Hosted By: ${item.organizer}` : '',
    pendingList ? `\nRemaining Preparation Steps:\n${pendingList}` : '',
    '',
    'No online submission link is required for this item.',
    '— CampusPulse AI Reminder'
  ]
    .filter(Boolean)
    .join('\n');
}

