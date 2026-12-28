export type DeadlineCategory =
  | 'Exam'
  | 'Assignment'
  | 'Hackathon'
  | 'Scholarship'
  | 'Internship'
  | 'Campus Event';

export type PriorityLevel = 'High' | 'Medium' | 'Low';

export interface PrepStep {
  id: string;
  label: string;
  completed: boolean;
}

export interface DeadlineItem {
  id: string;
  title: string;
  category: DeadlineCategory;
  theme_or_genre?: string;
  prizes_or_perks?: string;
  deadline_iso: string;
  display_time?: string;
  mode?: string;
  speaker?: string;
  organizer?: string;
  coordinator?: string;
  venue_or_platform: string;
  eligibility: string;
  action_url: string;
  priority: PriorityLevel;
  completed: boolean;
  source_snippet: string;
  prep_checklist: PrepStep[];
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  leadDays: number;
  emailAlerts: boolean;
  whatsapp: boolean;
}

export interface MessageLogEntry {
  id: string;
  timestamp: string;
  title: string;
  channel: string;
  body: string;
  deliveryMode: 'sent' | 'logged';
}

export interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'info' | 'error';
}
