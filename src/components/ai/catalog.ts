// What Citadel AI is allowed to do, per role. The server builds Gemini's
// tool list from whatever this sends, and the browser re-checks every
// request against it before acting -- so the AI can only open pages and
// start guides that the visitor could reach by clicking anyway.

export type AiRole = 'guest' | 'student' | 'teacher' | 'teacher_pending' | 'admin';

export interface AiPage {
  key: string;
  label: string;
  path: string;
  roles: AiRole[];
}

const EVERYONE: AiRole[] = ['guest', 'student', 'teacher', 'teacher_pending', 'admin'];
const GUEST: AiRole[] = ['guest'];
const PUPIL: AiRole[] = ['student'];
const TEACHER: AiRole[] = ['teacher'];
const ADMIN: AiRole[] = ['admin'];
const PUPIL_TEACHER: AiRole[] = ['student', 'teacher'];
const SIGNED_IN: AiRole[] = ['student', 'teacher', 'admin'];

export const PAGES: AiPage[] = [
  // Public website
  { key: 'home', label: 'Website home page', path: '/', roles: EVERYONE },
  { key: 'admissions', label: 'Apply for admission (new pupils)', path: '/admissions', roles: EVERYONE },
  // Portal users only: fees are private (the school's decision).
  { key: 'fees', label: 'School fees sheet (Financial Involvement)', path: '/fees', roles: SIGNED_IN },
  // The school's bank details, on a page with NO fee amounts -- anyone may see it.
  { key: 'bank_details', label: 'School bank details (account number, where to pay)', path: '/bank-details', roles: EVERYONE },
  { key: 'founders', label: 'Founders and management team', path: '/founders', roles: EVERYONE },
  { key: 'gallery', label: 'Photo gallery', path: '/gallery', roles: EVERYONE },
  { key: 'login', label: 'Portal log in page', path: '/login', roles: GUEST },
  { key: 'sign_up', label: 'Create a portal account (sign up / register a pupil)', path: '/login?register=student', roles: GUEST },
  { key: 'staff_sign_up', label: 'Create a staff (teacher) account', path: '/login?register=staff', roles: GUEST },
  { key: 'forgot_password', label: 'Forgot password (explains that the admin changes passwords)', path: '/forgot-password', roles: GUEST },

  // Portal -- pupils
  { key: 'dashboard', label: 'My portal dashboard', path: '/portal', roles: PUPIL },
  { key: 'assignments', label: 'My assignments (homework)', path: '/portal/assignments', roles: PUPIL },
  { key: 'tests', label: 'My tests', path: '/portal/tests', roles: PUPIL },
  { key: 'exams', label: 'My exams', path: '/portal/exams', roles: PUPIL },
  { key: 'results', label: 'My results and report cards', path: '/portal/results', roles: PUPIL },
  { key: 'attendance', label: 'My attendance', path: '/portal/attendance', roles: PUPIL },
  { key: 'portal_fees', label: 'My fees and payment receipts', path: '/portal/fees', roles: PUPIL },

  // Portal -- teachers
  { key: 'teacher_dashboard', label: 'Teacher dashboard', path: '/portal/teacher', roles: TEACHER },
  { key: 'attendance_register', label: 'Daily attendance register (mark pupils present/absent)', path: '/portal/teacher/register', roles: TEACHER },
  { key: 'my_pupils', label: 'My pupils (class list)', path: '/portal/teacher/students', roles: TEACHER },
  { key: 'teacher_assignments', label: 'Post and mark assignments', path: '/portal/teacher/assignments', roles: TEACHER },
  { key: 'teacher_tests', label: 'Create and manage tests', path: '/portal/teacher/tests', roles: TEACHER },
  { key: 'teacher_exams', label: 'Create and manage exams', path: '/portal/teacher/exams', roles: TEACHER },
  { key: 'report_cards', label: 'Enter results / report cards', path: '/portal/teacher/results', roles: TEACHER },

  // Portal -- admins
  { key: 'admin_dashboard', label: 'Admin dashboard', path: '/portal/admin', roles: ADMIN },
  { key: 'user_management', label: 'User management (pupils and staff accounts)', path: '/portal/admin/users', roles: ADMIN },
  { key: 'admin_admissions', label: 'Admission applications', path: '/portal/admin/admissions', roles: ADMIN },
  { key: 'admin_payments', label: 'Payment receipts', path: '/portal/admin/payments', roles: ADMIN },
  { key: 'admin_calendar', label: 'Set the academic calendar / term', path: '/portal/admin/calendar', roles: ADMIN },
  { key: 'admin_attendance', label: 'Attendance overview', path: '/portal/admin/attendance', roles: ADMIN },
  { key: 'graduates', label: 'Graduated pupils', path: '/portal/admin/graduates', roles: ADMIN },
  { key: 'ai_admin', label: 'Citadel AI questions and FAQ answers', path: '/portal/admin/citadel-ai', roles: ADMIN },

  // Portal -- shared
  { key: 'school_calendar', label: 'School calendar for this term', path: '/portal/calendar', roles: PUPIL_TEACHER },
  { key: 'timetable', label: 'Class timetable', path: '/portal/timetable', roles: SIGNED_IN },
  { key: 'messages', label: 'Messages', path: '/portal/messages', roles: SIGNED_IN },
  { key: 'profile', label: 'My profile (change photo, details, password)', path: '/portal/profile', roles: SIGNED_IN },
  { key: 'support', label: 'Help and support', path: '/portal/support', roles: SIGNED_IN },
  { key: 'pending', label: 'Waiting for approval page', path: '/portal/pending', roles: ['teacher_pending'] },
];

export const DATA_TOOLS_BY_ROLE: Record<AiRole, string[]> = {
  guest: [],
  teacher_pending: ['get_my_profile'],
  student: ['get_my_assignments', 'get_school_calendar', 'get_my_profile', 'get_my_tests', 'get_my_timetable'],
  teacher: ['get_my_assignments', 'get_school_calendar', 'get_my_profile', 'get_my_tests'],
  admin: ['get_my_profile'],
};

export const pagesFor = (role: AiRole) => PAGES.filter((p) => p.roles.includes(role));

// What Citadel AI says when it opens a page. One wording everywhere, so
// the voice clip for each line can be recorded in advance (voiceLines.ts).
export const openingLine = (page: AiPage) => {
  if (SPOKEN_OPENING[page.key]) return SPOKEN_OPENING[page.key];
  const label = page.label.replace(/\s*\(.*\)/, '').replace(/^My /, 'your ');
  return `Opening ${label.charAt(0).toLowerCase()}${label.slice(1)}.`;
};

// Where the page label (written for Gemini) doesn't read well aloud.
const SPOKEN_OPENING: Record<string, string> = {
  home: 'Opening the home page.',
  admissions: 'Opening the admissions page.',
  fees: 'Opening the school fees page.',
  bank_details: 'Opening the school bank details.',
  founders: 'Opening the founders page.',
  gallery: 'Opening the photo gallery.',
  login: 'Opening the log in page.',
  sign_up: 'Opening the sign-up page.',
  staff_sign_up: 'Opening the staff sign-up page.',
  forgot_password: 'Opening the page that explains how to get a new password.',
  teacher_assignments: 'Opening your assignments page.',
  teacher_tests: 'Opening your tests page.',
  report_cards: 'Opening report cards.',
  attendance_register: 'Opening the attendance register.',
  admin_calendar: 'Opening the academic calendar settings.',
  ai_admin: 'Opening the Citadel AI page.',
  pending: 'Opening the approval page.',
};

// Starter questions shown when the chat opens, per role.
export const SUGGESTIONS: Record<AiRole, string[]> = {
  guest: ['How do I register my child?', 'What is your vision and mission?', 'Help me log in'],
  student: ['Do I have any assignment?', 'Show me the school calendar', 'Open my results'],
  teacher: ['Open the register', 'Post an assignment', 'Show me the school calendar'],
  teacher_pending: ['Why can’t I use the portal yet?', 'How do I contact the school?'],
  admin: ['Open admission applications', 'Open user management', 'Show payment receipts'],
};
