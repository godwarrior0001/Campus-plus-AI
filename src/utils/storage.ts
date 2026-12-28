import { DeadlineItem } from '../types';

export const STORAGE_KEYS = {
  DEADLINES: 'campuspulse_ai_deadlines_v2',
  PROFILE: 'campuspulse_ai_profile_v1',
  LOGS: 'campuspulse_ai_logs_v1',
  THEME: 'campuspulse_ai_theme_v1'
} as const;

export function sanitizeURL(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let candidate = raw.trim();
  if (!candidate) return '';
  if (/^www\./i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function formatDisplayDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Date TBD';
  const datePart = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  return `${datePart} · ${timePart}`;
}

export function toLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'invalid';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toDateTimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getDaysRemaining(iso: string): number {
  const now = new Date();
  const target = new Date(iso);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function getTimeRemaining(iso: string): { label: string; isOverdue: boolean } {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs < 0) return { label: 'Overdue', isOverdue: true };
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) return { label: 'Due < 1 hr', isOverdue: false };
  if (hours < 24) return { label: `${hours}h left`, isOverdue: false };
  const days = Math.ceil(hours / 24);
  return { label: `${days} day${days === 1 ? '' : 's'} left`, isOverdue: false };
}

export function detectConflicts(items: DeadlineItem[]): Map<string, DeadlineItem[]> {
  const byDate = new Map<string, DeadlineItem[]>();
  for (const item of items) {
    if (item.completed) continue;
    const key = toLocalDateKey(item.deadline_iso);
    if (key === 'invalid') continue;
    const arr = byDate.get(key) || [];
    arr.push(item);
    byDate.set(key, arr);
  }
  const conflicts = new Map<string, DeadlineItem[]>();
  byDate.forEach((list, dateKey) => {
    if (list.length > 1) {
      conflicts.set(dateKey, list);
    }
  });
  return conflicts;
}

export async function convertImageToWebP(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/webp') {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(url);
            if (!blob) {
              resolve(file);
              return;
            }
            const nextName = file.name.replace(/\.[^.]+$/, '') + '.webp';
            resolve(new File([blob], nextName, { type: 'image/webp' }));
          },
          'image/webp',
          0.84
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read attached file.'));
    reader.readAsDataURL(file);
  });
}

export async function extractReadableTextFromPDF(file: File): Promise<string> {
  try {
    const buf = await file.arrayBuffer();
    const raw = new TextDecoder('latin1').decode(buf.slice(0, 600000));
    const matches = raw.match(/\(([^()\\]{4,200})\)\s*Tj/g) || [];
    const lines = matches
      .map((m) => m.replace(/^\(/, '').replace(/\)\s*Tj$/, '').trim())
      .filter((l) => /[a-zA-Z]{3,}/.test(l));
    return lines.slice(0, 120).join('\n');
  } catch {
    return '';
  }
}

export function exportDeadlinesToCSV(items: DeadlineItem[]): void {
  const headers = [
    'Title',
    'Category',
    'Priority',
    'Status',
    'Deadline',
    'Hosted By',
    'Domain/Genre',
    'Prizes/Perks',
    'Venue/Portal',
    'Mode',
    'Eligibility',
    'Submission Link'
  ];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = items.map((i) => [
    esc(i.title),
    esc(i.category),
    esc(i.priority),
    esc(i.completed ? 'Submitted' : 'Remaining'),
    esc(formatDisplayDate(i.deadline_iso)),
    esc(i.organizer || ''),
    esc(i.theme_or_genre || ''),
    esc(i.prizes_or_perks || ''),
    esc(i.venue_or_platform),
    esc(i.mode || ''),
    esc(i.eligibility),
    esc(i.action_url || '')
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `campuspulse-deadlines-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

