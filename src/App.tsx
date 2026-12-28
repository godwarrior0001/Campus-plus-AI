import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  Calendar,
  Check,
  Clock,
  Download,
  ExternalLink,
  Filter,
  Globe,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Trophy,
  Undo2,
  UserCheck,
  Users,
  Wand2,
  X
} from 'lucide-react';
import {
  DeadlineCategory,
  DeadlineItem,
  MessageLogEntry,
  PriorityLevel,
  ToastMessage,
  UserProfile
} from './types';
import {
  STORAGE_KEYS,
  convertImageToWebP,
  detectConflicts,
  exportDeadlinesToCSV,
  extractReadableTextFromPDF,
  formatDisplayDate,
  getDaysRemaining,
  getTimeRemaining,
  readFileAsBase64,
  sanitizeURL,
  toDateTimeLocalValue,
  toLocalDateKey
} from './utils/storage';
import {
  addDaysISO,
  buildReminderMessage,
  normalizeGeminiEvent,
  parseNoticeTextFallback
} from './utils/parser';

const CATEGORIES: Array<'All' | DeadlineCategory> = [
  'All',
  'Exam',
  'Assignment',
  'Hackathon',
  'Scholarship',
  'Internship',
  'Campus Event'
];

const PAGE_SIZE = 6;

const DEFAULT_PROFILE: UserProfile = {
  name: '',
  email: '',
  phone: '',
  leadDays: 3,
  emailAlerts: true,
  whatsapp: true
};

export default function App() {
  // Theme
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.THEME) === 'dark';
    } catch {
      return false;
    }
  });

  // Core persisted state (empty on first load)
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.DEADLINES);
      return saved ? (JSON.parse(saved) as DeadlineItem[]) : [];
    } catch {
      return [];
    }
  });

  const [profile, setProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PROFILE);
      return saved ? { ...DEFAULT_PROFILE, ...JSON.parse(saved) } : DEFAULT_PROFILE;
    } catch {
      return DEFAULT_PROFILE;
    }
  });

  const [logs, setLogs] = useState<MessageLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LOGS);
      return saved ? (JSON.parse(saved) as MessageLogEntry[]) : [];
    } catch {
      return [];
    }
  });

  // Ingestor state
  const [noticeText, setNoticeText] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [previewImgUrl, setPreviewImgUrl] = useState('');
  const [ingestError, setIngestError] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [phase, setPhase] = useState<{ step: number; label: string; pct: number } | null>(null);
  const [previewEvents, setPreviewEvents] = useState<DeadlineItem[]>([]);
  const [previewUsedGemini, setPreviewUsedGemini] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Filters & view
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | DeadlineCategory>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | PriorityLevel>('All');
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  // Modals & menus
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [logsDrawerOpen, setLogsDrawerOpen] = useState(false);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);

  // Manual form state (no Submission Status dropdown!)
  const [manTitle, setManTitle] = useState('');
  const [manCategory, setManCategory] = useState<DeadlineCategory>('Hackathon');
  const [manPriority, setManPriority] = useState<PriorityLevel>('High');
  const [manDeadline, setManDeadline] = useState('');
  const [manVenue, setManVenue] = useState('');
  const [manOrganizer, setManOrganizer] = useState('');
  const [manGenre, setManGenre] = useState('');
  const [manPrizes, setManPrizes] = useState('');
  const [manEligibility, setManEligibility] = useState('All Students');
  const [manUrl, setManUrl] = useState('');
  const [manPrep, setManPrep] = useState('');

  // Profile form draft
  const [profDraft, setProfDraft] = useState<UserProfile>(profile);

  // Undo deleted log
  const [undoLog, setUndoLog] = useState<{ entry: MessageLogEntry; index: number } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (text: string, type: ToastMessage['type'] = 'info') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  // Sync theme
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Persist data
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.DEADLINES, JSON.stringify(deadlines));
    } catch {
      // ignore
    }
  }, [deadlines]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }, [profile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs));
    } catch {
      // ignore
    }
  }, [logs]);

  // Clean up preview blob URL
  useEffect(() => {
    return () => {
      if (previewImgUrl) URL.revokeObjectURL(previewImgUrl);
    };
  }, [previewImgUrl]);

  // Keyboard Escape closes modals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileModalOpen(false);
        setManualModalOpen(false);
        setLogsDrawerOpen(false);
        setClearAllConfirmOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Derived conflicts & filtered items
  const conflictMap = useMemo(() => detectConflicts(deadlines), [deadlines]);

  const conflictDatesSummary = useMemo(() => {
    if (conflictMap.size === 0) return '';
    const parts: string[] = [];
    conflictMap.forEach((items, dateKey) => {
      const label = new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
      parts.push(`${label} (${items.length} items)`);
    });
    return `Overlapping active schedules on: ${parts.join(', ')}.`;
  }, [conflictMap]);

  const filteredDeadlines = useMemo(() => {
    return [...deadlines]
      .filter((item) => {
        if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
        if (priorityFilter !== 'All' && item.priority !== priorityFilter) return false;
        if (conflictsOnly && (item.completed || !conflictMap.has(toLocalDateKey(item.deadline_iso)))) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const haystack = [
            item.title,
            item.category,
            item.organizer,
            item.theme_or_genre,
            item.venue_or_platform,
            item.speaker
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return new Date(a.deadline_iso).getTime() - new Date(b.deadline_iso).getTime();
      });
  }, [deadlines, selectedCategory, priorityFilter, conflictsOnly, searchQuery, conflictMap]);

  const totalPages = Math.max(1, Math.ceil(filteredDeadlines.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedDeadlines = filteredDeadlines.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // KPI metrics
  const stats = useMemo(() => {
    const active = deadlines.filter((d) => !d.completed);
    const dueSoon = active.filter((d) => getDaysRemaining(d.deadline_iso) <= 3);
    const completed = deadlines.filter((d) => d.completed);
    return {
      total: deadlines.length,
      active: active.length,
      dueSoon: dueSoon.length,
      completed: completed.length
    };
  }, [deadlines]);

  // Handlers: File upload
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setIngestError('File is larger than 10 MB. Please upload a smaller image, PDF, or document.');
      return;
    }
    setIngestError('');
    if (previewImgUrl) URL.revokeObjectURL(previewImgUrl);

    if (file.type.startsWith('image/')) {
      const optimized = await convertImageToWebP(file);
      setAttachedFile(optimized);
      setPreviewImgUrl(URL.createObjectURL(optimized));
    } else {
      setAttachedFile(file);
      setPreviewImgUrl('');
    }
  };

  const clearAttachedFile = () => {
    setAttachedFile(null);
    if (previewImgUrl) URL.revokeObjectURL(previewImgUrl);
    setPreviewImgUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const clearIngestor = () => {
    setNoticeText('');
    setIngestError('');
    clearAttachedFile();
    setPreviewEvents([]);
    setPhase(null);
  };

  // Handlers: Gemini AI Deep Analysis
  const handleAnalyzeNotice = async () => {
    const trimmed = noticeText.trim();
    if (!trimmed && !attachedFile) {
      setIngestError('Paste notice text or attach an image, PDF, or document first.');
      return;
    }
    setIngestError('');
    setAnalyzing(true);
    setPreviewEvents([]);
    setPhase({
      step: 1,
      label: attachedFile
        ? `Reading attached file (${attachedFile.name})...`
        : 'Reading notice text...',
      pct: 28
    });

    let docText = '';
    let fileBase64 = '';
    let fileMimeType = '';
    const fileName = attachedFile ? attachedFile.name : '';

    if (attachedFile) {
      const lowerName = attachedFile.name.toLowerCase();
      if (attachedFile.type === 'text/plain' || lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
        docText = await attachedFile.text().catch(() => '');
      } else if (attachedFile.type === 'application/pdf' || attachedFile.type.startsWith('image/')) {
        fileMimeType = attachedFile.type;
        fileBase64 = await readFileAsBase64(attachedFile).catch(() => '');
        if (attachedFile.type === 'application/pdf') {
          docText = await extractReadableTextFromPDF(attachedFile);
        }
      } else {
        fileMimeType = attachedFile.type || 'application/octet-stream';
        fileBase64 = await readFileAsBase64(attachedFile).catch(() => '');
      }
    }

    const combinedText = [trimmed, docText].filter(Boolean).join('\n').trim();
    let extracted: DeadlineItem[] = [];
    let usedGemini = false;
    let apiErrorMsg = '';

    setPhase({
      step: 2,
      label: 'Sending to Gemini AI for deep analysis (takes a few seconds)...',
      pct: 66
    });

    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 32000);
      const resp = await fetch('/api/parse-notice', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: combinedText,
          fileBase64,
          fileMimeType,
          fileName,
          referenceDate: new Date().toISOString()
        })
      });
      window.clearTimeout(timer);

      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.events) && data.events.length > 0) {
          extracted = data.events.map((ev: Partial<DeadlineItem>) =>
            normalizeGeminiEvent(ev, fileName || 'Notice Text')
          );
          usedGemini = true;
        } else {
          apiErrorMsg = 'Gemini returned no structured events. Try adding a short note with the image.';
        }
      } else {
        const errData = await resp.json().catch(() => ({}));
        apiErrorMsg =
          errData?.error ||
          'Gemini AI API is not configured yet on this server. Add GEMINI_API_KEY in Vercel Environment Variables.';
      }
    } catch {
      apiErrorMsg =
        'Gemini AI endpoint (/api/parse-notice) is unavailable here. Deploy to Vercel with GEMINI_API_KEY set to read images/PDFs/docs.';
    }

    if (extracted.length === 0) {
      if (attachedFile && !combinedText) {
        // Honest behavior: NEVER fabricate "Circular: 115840" from a filename!
        setAnalyzing(false);
        setPhase(null);
        setIngestError(apiErrorMsg);
        showToast('Connect GEMINI_API_KEY on Vercel to analyze images & documents', 'error');
        return;
      }
      extracted = [parseNoticeTextFallback(combinedText)];
    }

    setPhase({ step: 3, label: 'Building structured schedule & prep plan...', pct: 100 });
    setPreviewEvents(extracted);
    setPreviewUsedGemini(usedGemini);

    window.setTimeout(() => {
      setAnalyzing(false);
      setPhase(null);
    }, 350);

    showToast(
      usedGemini
        ? `Gemini AI extracted ${extracted.length} event(s) — review & confirm below`
        : 'Text preview ready — review & edit details before adding',
      usedGemini ? 'success' : 'info'
    );
  };

  const confirmPreviewEvents = () => {
    if (previewEvents.length === 0) return;
    const count = previewEvents.length;
    setDeadlines((prev) => [...previewEvents, ...prev]);
    setPreviewEvents([]);
    setNoticeText('');
    clearAttachedFile();
    setCurrentPage(1);
    showToast(`Added ${count} schedule item${count === 1 ? '' : 's'} to your timeline`, 'success');
  };

  // Manual Add / Edit modal
  const openAddManual = () => {
    setEditingId(null);
    setManTitle('');
    setManCategory('Hackathon');
    setManPriority('High');
    setManDeadline(toDateTimeLocalValue(addDaysISO(3, 23, 59)));
    setManVenue('');
    setManOrganizer('');
    setManGenre('');
    setManPrizes('');
    setManEligibility('All Students');
    setManUrl('');
    setManPrep('');
    setManualModalOpen(true);
  };

  const openEditModal = (item: DeadlineItem) => {
    setEditingId(item.id);
    setManTitle(item.title);
    setManCategory(item.category);
    setManPriority(item.priority);
    setManDeadline(toDateTimeLocalValue(item.deadline_iso));
    setManVenue(item.venue_or_platform || '');
    setManOrganizer(item.organizer || '');
    setManGenre(item.theme_or_genre || '');
    setManPrizes(item.prizes_or_perks || '');
    setManEligibility(item.eligibility || 'All Students');
    setManUrl(item.action_url || '');
    setManPrep(item.prep_checklist.map((s) => s.label).join('\n'));
    setManualModalOpen(true);
  };

  const loadHackathonExample = () => {
    setManTitle('DIPEX-2027 — Antyodaya Working Model Competition');
    setManCategory('Hackathon');
    setManPriority('High');
    setManDeadline(toDateTimeLocalValue(new Date('2026-12-31T23:59:00').toISOString()));
    setManVenue('srijan.org.in');
    setManOrganizer('ABVP & SRIJAN');
    setManGenre('Innovating for the Last Mile of Bharat');
    setManPrizes('State-level awards & mentorship');
    setManEligibility('Diploma & Degree Students');
    setManUrl('https://www.srijan.org.in');
    setManPrep(
      'Finalize working-model prototype concept\nPrepare project summary & team IDs\nSubmit registration form on portal'
    );
  };

  const loadExamExample = () => {
    setManTitle('Database Management Systems — Mid-Semester Exam');
    setManCategory('Exam');
    setManPriority('High');
    setManDeadline(toDateTimeLocalValue(addDaysISO(4, 10, 0)));
    setManVenue('Exam Hall B-204');
    setManOrganizer('Dept. of Computer Engineering');
    setManGenre('Normalization, SQL & Transactions');
    setManPrizes('');
    setManEligibility('SY / TY Students');
    setManUrl('');
    setManPrep(
      'Revise ER diagrams & normalization (1NF–BCNF)\nPractice SQL joins and indexing queries\nCarry college ID card and hall ticket'
    );
  };

  const saveManualSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manTitle.trim() || !manDeadline) {
      showToast('Please enter a title and deadline date/time.', 'error');
      return;
    }
    const iso = new Date(manDeadline).toISOString();
    const prepLines = manPrep
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const prepSteps = (
      prepLines.length > 0 ? prepLines : ['Complete preparation and submit before deadline']
    ).map((label, idx) => ({
      id: `mstep-${Date.now()}-${idx}`,
      label,
      completed: false
    }));

    if (editingId) {
      setDeadlines((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                title: manTitle.trim(),
                category: manCategory,
                priority: manPriority,
                deadline_iso: iso,
                venue_or_platform: manVenue.trim() || 'Campus / Online',
                organizer: manOrganizer.trim(),
                theme_or_genre: manGenre.trim(),
                prizes_or_perks: manPrizes.trim(),
                eligibility: manEligibility.trim() || 'All Students',
                action_url: sanitizeURL(manUrl),
                prep_checklist: prepSteps
              }
            : item
        )
      );
      showToast('Schedule updated', 'success');
    } else {
      const next: DeadlineItem = {
        id: `man-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: manTitle.trim(),
        category: manCategory,
        priority: manPriority,
        deadline_iso: iso,
        venue_or_platform: manVenue.trim() || 'Campus / Online',
        organizer: manOrganizer.trim(),
        theme_or_genre: manGenre.trim(),
        prizes_or_perks: manPrizes.trim(),
        eligibility: manEligibility.trim() || 'All Students',
        action_url: sanitizeURL(manUrl),
        completed: false,
        source_snippet: 'Added manually',
        prep_checklist: prepSteps
      };
      setDeadlines((prev) => [next, ...prev]);
      showToast('Schedule added', 'success');
    }
    setManualModalOpen(false);
  };

  // Card actions
  const toggleComplete = (id: string) => {
    setDeadlines((prev) => prev.map((d) => (d.id === id ? { ...d, completed: !d.completed } : d)));
  };

  const toggleStep = (itemId: string, stepId: string) => {
    setDeadlines((prev) =>
      prev.map((d) =>
        d.id === itemId
          ? {
              ...d,
              prep_checklist: d.prep_checklist.map((s) =>
                s.id === stepId ? { ...s, completed: !s.completed } : s
              )
            }
          : d
      )
    );
  };

  const deleteDeadline = (id: string) => {
    const previous = deadlines;
    setDeadlines((prev) => prev.filter((d) => d.id !== id));
    try {
      showToast('Schedule deleted', 'info');
    } catch {
      setDeadlines(previous);
    }
  };

  const updatePriority = (id: string, priority: PriorityLevel) => {
    setDeadlines((prev) => prev.map((d) => (d.id === id ? { ...d, priority } : d)));
  };

  // Send reminders via /api/notify + log locally
  const sendReminders = async (items: DeadlineItem[]) => {
    if (!profile.email && !profile.phone) {
      setProfDraft(profile);
      setProfileModalOpen(true);
      showToast('Enter your email or phone number first to send alerts.', 'info');
      return;
    }
    if (items.length === 0) {
      showToast('All caught up! No remaining items to notify.', 'success');
      return;
    }

    const channels: string[] = [];
    if (profile.whatsapp && profile.phone) channels.push(`WhatsApp/SMS (${profile.phone})`);
    if (profile.emailAlerts && profile.email) channels.push(`Email (${profile.email})`);
    const channelLabel = channels.length > 0 ? channels.join(' + ') : 'In-App Alert';

    let backendSent = 0;
    const newLogs: MessageLogEntry[] = [];

    for (const item of items) {
      const body = buildReminderMessage(item, profile);
      let deliveryMode: 'sent' | 'logged' = 'logged';
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const resp = await fetch('/api/notify', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipientName: profile.name.trim() || 'John Doe',
            email: profile.emailAlerts ? profile.email : '',
            phone: profile.whatsapp ? profile.phone : '',
            subject: `Reminder: ${item.title} (${item.category})`,
            message: body,
            actionUrl: sanitizeURL(item.action_url)
          })
        });
        window.clearTimeout(timer);
        if (resp.ok) {
          deliveryMode = 'sent';
          backendSent++;
        }
      } catch {
        deliveryMode = 'logged';
      }

      newLogs.push({
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        title: item.title,
        channel: channelLabel,
        body,
        deliveryMode
      });
    }

    setLogs((prev) => [...newLogs, ...prev]);
    setLogsDrawerOpen(true);
    showToast(
      backendSent > 0
        ? `Sent ${backendSent} reminder(s) via ${channelLabel}`
        : `Generated ${newLogs.length} formatted reminder(s) in Message Log (connect RESEND_API_KEY / WhatsApp token on Vercel for live dispatch).`,
      backendSent > 0 ? 'success' : 'info'
    );
  };

  // Delete single message log with 5s Undo
  const deleteLogEntry = (id: string) => {
    const idx = logs.findIndex((l) => l.id === id);
    if (idx === -1) return;
    const entry = logs[idx];
    setLogs((prev) => prev.filter((l) => l.id !== id));
    setUndoLog({ entry, index: idx });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoLog(null), 5000);
  };

  const handleUndoLog = () => {
    if (!undoLog) return;
    setLogs((prev) => {
      const next = [...prev];
      next.splice(Math.min(undoLog.index, next.length), 0, undoLog.entry);
      return next;
    });
    setUndoLog(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    showToast('Message restored', 'success');
  };

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfile({
      ...profDraft,
      name: profDraft.name.trim(),
      email: profDraft.email.trim(),
      phone: profDraft.phone.trim()
    });
    setProfileModalOpen(false);
    showToast('Profile & alert preferences saved', 'success');
  };

  const priorityBadgeClass = (p: PriorityLevel) =>
    p === 'High'
      ? 'text-rose-700 dark:text-rose-400'
      : p === 'Medium'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-600 dark:text-slate-400';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 text-left group shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight leading-none">
                CampusPulse <span className="text-sky-600">AI</span>
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Academic &amp; Deadline Copilot
              </div>
            </div>
          </button>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title="Toggle light/dark mode"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
            <button
              type="button"
              onClick={() => setLogsDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Message Log</span>
              {logs.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 font-mono-num text-[11px]">
                  {logs.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setProfDraft(profile);
                setProfileModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition whitespace-nowrap"
            >
              <Settings className="w-4 h-4" />
              <span>Profile &amp; Alerts</span>
            </button>
            <button
              type="button"
              onClick={() => sendReminders(deadlines.filter((d) => !d.completed))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition whitespace-nowrap btn-primary-shadow"
            >
              <Bell className="w-4 h-4" />
              <span>Notify Pending</span>
            </button>
          </div>

          {/* Mobile controls */}
          <div className="flex md:hidden items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Open menu"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 space-y-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setLogsDrawerOpen(true);
              }}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold"
            >
              <MessageSquare className="w-4 h-4" />
              Message Log ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setProfDraft(profile);
                setProfileModalOpen(true);
              }}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold"
            >
              <Settings className="w-4 h-4" />
              Profile &amp; Alerts
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                sendReminders(deadlines.filter((d) => !d.completed));
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-sky-600 text-white text-sm font-semibold"
            >
              <Bell className="w-4 h-4" />
              Notify Pending
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* KPI Row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Total Scheduled', value: stats.total, color: 'text-slate-900 dark:text-white' },
            { label: 'Pending Action', value: stats.active, color: 'text-sky-700 dark:text-sky-400' },
            { label: 'Due in 3 Days', value: stats.dueSoon, color: 'text-rose-700 dark:text-rose-400' },
            { label: 'Submitted / Done', value: stats.completed, color: 'text-emerald-700 dark:text-emerald-400' }
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
              <p className={`text-2xl font-extrabold font-mono-num mt-1 ${kpi.color}`}>{kpi.value}</p>
            </div>
          ))}
        </section>

        {/* Two-column workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Capture New Notice */}
          <section
            aria-label="Capture New Notice"
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">Capture New Notice</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Paste text or attach a poster, PDF, or doc for Gemini AI analysis.
                </p>
              </div>
              <button
                type="button"
                onClick={clearIngestor}
                className="text-xs font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition whitespace-nowrap"
              >
                Clear
              </button>
            </div>

            <textarea
              value={noticeText}
              onChange={(e) => setNoticeText(e.target.value)}
              rows={5}
              placeholder="Paste WhatsApp notice, circular text, hackathon details, or extra notes..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm leading-relaxed outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 resize-y"
            />

            {/* File Attachment */}
            <div className="space-y-2">
              <label className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 hover:bg-sky-50/50 dark:hover:bg-sky-950/30 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300 transition">
                <Paperclip className="w-4 h-4 text-sky-600" />
                <span>{attachedFile ? attachedFile.name : 'Attach Poster / PDF / Doc (max 10 MB)'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf,.doc,.docx,.txt,.md"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {attachedFile && (
                <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {previewImgUrl && (
                      <img
                        src={previewImgUrl}
                        alt="Attached notice preview"
                        width={44}
                        height={44}
                        loading="lazy"
                        className="w-11 h-11 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{attachedFile.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono-num">
                        {(attachedFile.size / 1024).toFixed(0)} KB · Ready for Gemini AI
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearAttachedFile}
                    aria-label="Remove attachment"
                    className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950 text-slate-500 hover:text-rose-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {ingestError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{ingestError}</span>
              </div>
            )}

            {/* Phase-by-phase progress bar */}
            {phase && (
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-2 fade-in">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-800 dark:text-sky-300">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
                    {phase.label}
                  </span>
                  <span className="font-mono-num text-[11px]">{phase.step}/3</span>
                </div>
                <div className="w-full h-1.5 bg-sky-100 dark:bg-sky-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 rounded-full transition-all duration-300"
                    style={{ width: `${phase.pct}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={analyzing}
              onClick={handleAnalyzeNotice}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold btn-primary-shadow transition disabled:opacity-60 min-h-[44px]"
            >
              <Wand2 className="w-4 h-4" />
              <span>{analyzing ? 'Analyzing with Gemini AI...' : 'Analyze & Preview Schedule'}</span>
            </button>

            {/* AI Analysis Preview Card */}
            {previewEvents.length > 0 && (
              <div className="p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 space-y-3 fade-in">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 dark:text-sky-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    {previewUsedGemini
                      ? `Gemini AI Analysis (${previewEvents.length})`
                      : `Smart Text Preview (${previewEvents.length})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewEvents([])}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600"
                  >
                    Discard
                  </button>
                </div>

                <div className="space-y-2.5 text-xs">
                  {previewEvents.map((ev) => {
                    const dt = formatDisplayDate(ev.deadline_iso);
                    const timeText = ev.display_time ? `${dt.split(' · ')[0]} · ${ev.display_time}` : dt;
                    return (
                      <div
                        key={ev.id}
                        className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-700 space-y-1"
                      >
                        <p className="font-bold text-sm leading-snug">{ev.title}</p>
                        <div>
                          <strong>Category:</strong> {ev.category} · <strong>Priority:</strong>{' '}
                          {ev.priority}
                        </div>
                        {ev.theme_or_genre && (
                          <div>
                            <strong>Domain / Genre / Track:</strong> {ev.theme_or_genre}
                          </div>
                        )}
                        {ev.organizer && (
                          <div>
                            <strong>Hosted By:</strong> {ev.organizer}
                          </div>
                        )}
                        {ev.prizes_or_perks && (
                          <div>
                            <strong>Prizes / Perks:</strong> {ev.prizes_or_perks}
                          </div>
                        )}
                        {ev.speaker && (
                          <div>
                            <strong>Speaker:</strong> {ev.speaker}
                          </div>
                        )}
                        <div>
                          <strong>Date &amp; Time:</strong>{' '}
                          <span className="font-mono-num">{timeText}</span>
                        </div>
                        <div>
                          <strong>Mode / Venue:</strong>{' '}
                          {[ev.mode, ev.venue_or_platform].filter(Boolean).join(' · ') ||
                            'Campus / Online'}
                        </div>
                        {ev.coordinator && (
                          <div>
                            <strong>Coordinator:</strong> {ev.coordinator}
                          </div>
                        )}
                        <div>
                          <strong>Submission Link:</strong>{' '}
                          {ev.action_url ? (
                            <a
                              href={ev.action_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sky-700 dark:text-sky-400 underline break-all"
                            >
                              {ev.action_url}
                            </a>
                          ) : (
                            'None required'
                          )}
                        </div>
                        <div className="pt-1">
                          <strong>Prep Checklist:</strong>
                          <ul className="list-disc pl-4 mt-1 space-y-0.5">
                            {ev.prep_checklist.map((st) => (
                              <li key={st.id}>{st.label}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={confirmPreviewEvents}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {previewEvents.length > 1
                      ? `Confirm & Add All ${previewEvents.length} Events`
                      : 'Confirm & Add to Schedule'}
                  </span>
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Prefer manual entry?</span>
              <button
                type="button"
                onClick={openAddManual}
                className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Schedule
              </button>
            </div>
          </section>

          {/* Right Column: Timeline */}
          <section aria-label="Smart Timeline" className="lg:col-span-8 space-y-4 min-w-0">
            {/* Conflict Banner */}
            {conflictMap.size > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 fade-in">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Schedule Conflict Detected
                    </h3>
                    <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                      {conflictDatesSummary}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConflictsOnly((v) => !v);
                    setCurrentPage(1);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition whitespace-nowrap"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>{conflictsOnly ? 'Show All' : 'Show Conflicting Only'}</span>
                </button>
              </div>
            )}

            {/* Filter bar */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 shadow-sm">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Search title, organizer, track, venue..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-sky-600"
                  />
                </div>
                <select
                  value={priorityFilter}
                  onChange={(e) => {
                    setPriorityFilter(e.target.value as 'All' | PriorityLevel);
                    setCurrentPage(1);
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none focus:border-sky-600"
                >
                  <option value="All">All Priorities</option>
                  <option value="High">High Priority</option>
                  <option value="Medium">Medium Priority</option>
                  <option value="Low">Low Priority</option>
                </select>
                <button
                  type="button"
                  onClick={() => exportDeadlinesToCSV(deadlines)}
                  disabled={deadlines.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                {deadlines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setClearAllConfirmOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/50 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear All
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        setCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                        active
                          ? 'bg-slate-900 dark:bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Schedule Cards */}
            {pagedDeadlines.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950 text-sky-600 flex items-center justify-center mx-auto">
                  <Calendar className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold">
                  {deadlines.length === 0 ? 'No schedules yet' : 'No matching schedules'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {deadlines.length === 0
                    ? 'Paste a notice or attach a poster/PDF/doc on the left, or click Add Schedule to enter your first deadline.'
                    : 'Try clearing your search or switching category/priority filters.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pagedDeadlines.map((item) => {
                  const rem = getTimeRemaining(item.deadline_iso);
                  const isConflict =
                    !item.completed && conflictMap.has(toLocalDateKey(item.deadline_iso));
                  const doneCount = item.prep_checklist.filter((s) => s.completed).length;
                  const totalCount = item.prep_checklist.length;
                  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
                  const safeUrl = sanitizeURL(item.action_url);

                  return (
                    <article
                      key={item.id}
                      className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm transition fade-in ${
                        isConflict
                          ? 'border-amber-300 dark:border-amber-700'
                          : 'border-slate-200 dark:border-slate-800'
                      } ${item.completed ? 'opacity-75' : ''}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-sky-700 dark:text-sky-400 font-semibold">
                              {item.category}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className={`font-semibold ${priorityBadgeClass(item.priority)}`}>
                              {item.priority} Priority
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-mono-num font-semibold text-slate-600 dark:text-slate-300">
                              {item.completed ? 'Submitted' : rem.label}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                item.completed
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {item.completed ? 'Submitted' : 'Remaining'}
                            </span>
                            {isConflict && (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Conflict
                              </span>
                            )}
                          </div>
                          <h3
                            className={`text-base font-bold leading-snug break-words ${
                              item.completed ? 'line-through text-slate-500' : ''
                            }`}
                          >
                            {item.title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <select
                            value={item.priority}
                            onChange={(e) =>
                              updatePriority(item.id, e.target.value as PriorityLevel)
                            }
                            aria-label="Priority"
                            className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none"
                          >
                            <option value="High">High</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-950 text-xs font-semibold transition"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => sendReminders([item])}
                            title="Send reminder"
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-950 text-sky-600 transition"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleComplete(item.id)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                              item.completed
                                ? 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {item.completed ? 'Reopen' : 'Mark Done'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDeadline(item.id)}
                            aria-label="Delete schedule"
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950 text-slate-500 hover:text-rose-600 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Metadata row */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5 font-mono-num">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {item.display_time
                            ? `${formatDisplayDate(item.deadline_iso).split(' · ')[0]} · ${item.display_time}`
                            : formatDisplayDate(item.deadline_iso)}
                        </span>
                        {item.organizer && (
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {item.organizer}
                          </span>
                        )}
                        {item.theme_or_genre && (
                          <span className="inline-flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {item.theme_or_genre}
                          </span>
                        )}
                        {item.prizes_or_perks && (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                            <Trophy className="w-3.5 h-3.5 shrink-0" />
                            {item.prizes_or_perks}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {item.eligibility}
                        </span>
                        {item.mode && (
                          <span className="inline-flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {item.mode}
                          </span>
                        )}
                        {item.speaker && (
                          <span className="inline-flex items-center gap-1.5">
                            <Mic className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {item.speaker}
                          </span>
                        )}
                        {item.coordinator && (
                          <span className="inline-flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            Coord: {item.coordinator}
                          </span>
                        )}
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline font-semibold"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Open Link
                          </a>
                        )}
                      </div>

                      {/* Prep Checklist */}
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">Action Checklist</span>
                          <span className="font-mono-num text-slate-500">
                            {doneCount}/{totalCount} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-sky-600 rounded-full transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <ul className="space-y-1.5 pt-1">
                          {item.prep_checklist.map((step) => (
                            <li key={step.id}>
                              <label className="flex items-start gap-2.5 text-xs cursor-pointer group">
                                <input
                                  type="checkbox"
                                  checked={step.completed}
                                  onChange={() => toggleStep(item.id, step.id)}
                                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 shrink-0"
                                />
                                <span
                                  className={`leading-relaxed ${
                                    step.completed
                                      ? 'line-through text-slate-400'
                                      : 'text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white'
                                  }`}
                                >
                                  {step.label}
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono-num text-slate-500">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>© {new Date().getFullYear()} CampusPulse AI. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a href="mailto:john.doe@example.com" className="hover:text-sky-600 transition">
              {profile.email || 'john.doe@example.com'}
            </a>
            <a href="tel:+919000000000" className="hover:text-sky-600 transition font-mono-num">
              {profile.phone || '+91 90000 00000'}
            </a>
          </div>
        </div>
      </footer>

      {/* Manual Add / Edit Modal (no Submission Status dropdown) */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setManualModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{editingId ? 'Edit Schedule' : 'Add Schedule'}</h3>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingId && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500">Quick examples:</span>
                <button
                  type="button"
                  onClick={loadHackathonExample}
                  className="px-2.5 py-1 rounded-md bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-semibold"
                >
                  Load Hackathon Example
                </button>
                <button
                  type="button"
                  onClick={loadExamExample}
                  className="px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-semibold"
                >
                  Load Exam Example
                </button>
              </div>
            )}

            <form onSubmit={saveManualSchedule} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Title *</label>
                <input
                  required
                  value={manTitle}
                  onChange={(e) => setManTitle(e.target.value)}
                  placeholder="e.g., DIPEX-2027 Working Model Competition"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-sky-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Category</label>
                  <select
                    value={manCategory}
                    onChange={(e) => setManCategory(e.target.value as DeadlineCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Priority</label>
                  <select
                    value={manPriority}
                    onChange={(e) => setManPriority(e.target.value as PriorityLevel)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Deadline Date &amp; Time *</label>
                <input
                  required
                  type="datetime-local"
                  value={manDeadline}
                  onChange={(e) => setManDeadline(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Hosted By (Organizer)</label>
                  <input
                    value={manOrganizer}
                    onChange={(e) => setManOrganizer(e.target.value)}
                    placeholder="e.g., ABVP & SRIJAN"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Venue / Portal</label>
                  <input
                    value={manVenue}
                    onChange={(e) => setManVenue(e.target.value)}
                    placeholder="e.g., srijan.org.in"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Domain / Genre / Track</label>
                  <input
                    value={manGenre}
                    onChange={(e) => setManGenre(e.target.value)}
                    placeholder="e.g., AI / Agritech"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Prizes / Perks</label>
                  <input
                    value={manPrizes}
                    onChange={(e) => setManPrizes(e.target.value)}
                    placeholder="e.g., ₹50,000 + Certificates"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Submission Link (optional)</label>
                <input
                  value={manUrl}
                  onChange={(e) => setManUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Preparation Steps (one per line)</label>
                <textarea
                  rows={3}
                  value={manPrep}
                  onChange={(e) => setManPrep(e.target.value)}
                  placeholder={'Finalize prototype\nPrepare PPT slides\nComplete portal registration'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
                >
                  {editingId ? 'Save Changes' : 'Add Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setProfileModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Profile &amp; Alert Settings</h3>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveProfile} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Full Name</label>
                <input
                  value={profDraft.name}
                  onChange={(e) => setProfDraft({ ...profDraft, name: e.target.value })}
                  placeholder="John Doe"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email Address</label>
                <input
                  type="email"
                  value={profDraft.email}
                  onChange={(e) => setProfDraft({ ...profDraft, email: e.target.value })}
                  placeholder="john.doe@example.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">WhatsApp / Phone Number</label>
                <input
                  value={profDraft.phone}
                  onChange={(e) => setProfDraft({ ...profDraft, phone: e.target.value })}
                  placeholder="+91 90000 00000"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                />
              </div>
              <div className="flex items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={profDraft.emailAlerts}
                    onChange={(e) => setProfDraft({ ...profDraft, emailAlerts: e.target.checked })}
                  />
                  Email Alerts
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={profDraft.whatsapp}
                    onChange={(e) => setProfDraft({ ...profDraft, whatsapp: e.target.checked })}
                  />
                  WhatsApp / SMS Alerts
                </label>
              </div>
              <p className="text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                Live email &amp; WhatsApp delivery requires server-side API keys (
                <code>RESEND_API_KEY</code>, <code>WHATSAPP_TOKEN</code>) in Vercel Environment
                Variables.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
                >
                  Save Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Message Log Drawer */}
      {logsDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex justify-end"
          onClick={() => setLogsDrawerOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md h-full border-l border-slate-200 dark:border-slate-800 shadow-xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold">Message Log ({logs.length})</h3>
              <button
                type="button"
                onClick={() => setLogsDrawerOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {logs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No reminders sent yet.</p>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold">{entry.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {entry.channel} · {formatDisplayDate(entry.timestamp)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteLogEntry(entry.id)}
                        aria-label="Delete message log"
                        className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      {entry.body}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirm Modal */}
      {clearAllConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setClearAllConfirmOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">Clear all schedules?</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              This removes all {deadlines.length} saved schedule item(s) from this browser.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearAllConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeadlines([]);
                  setClearAllConfirmOpen(false);
                  showToast('All schedules cleared', 'info');
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5-second Undo Banner */}
      {undoLog && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs shadow-lg">
          <span>Message deleted</span>
          <button
            type="button"
            onClick={handleUndoLog}
            className="inline-flex items-center gap-1 font-bold text-sky-400 hover:text-sky-300"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>
        </div>
      )}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-xs w-full pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold shadow-lg border fade-in ${
              t.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : t.type === 'error'
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
