import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { gradeFromScore } from '../lib/grading';
import type { CalendarTable } from '../lib/calendarExtract';
import { siblingLoginEmail, isEmailTakenError, CLASSES } from '../lib/accounts';
import { unlinkPushFromThisPhone } from '../lib/push';
import { withTimeout } from '../lib/withTimeout';
import type { UnreadTarget } from '../lib/messageNav';

// supabase-js's functions.invoke() only ever surfaces a generic
// "Edge Function returned a non-2xx status code" on error -- the
// actual reason our function sent back (e.g. "User already
// registered") is on the raw Response at error.context. This digs
// that out so the UI can show admins something they can act on.
async function describeFunctionError(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json();
        if (body && typeof body.error === 'string') return body.error;
      } catch {
        // response body wasn't JSON -- fall through to the generic message
      }
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

// True for failures worth retrying: the function crashed or was
// unreachable, so nothing was created. A 4xx (bad input, duplicate
// email, not an admin) is a real answer and must not be retried.
async function isTransientFunctionError(error: unknown): Promise<boolean> {
  if (error && typeof error === 'object' && 'context' in error) {
    const status = (error as { context?: Response }).context?.status;
    if (typeof status === 'number') return status >= 500 || status === 408 || status === 429;
  }
  // No response at all (DNS, offline, CORS-level failure) -- worth one retry.
  return true;
}

// The auth API's wording for an email clash doesn't tell the admin what
// to do about it, and the likeliest cause here is an account that
// already exists under that address.
function friendlyCreateUserError(message: string, email: string): string {
  if (/already been registered|already exists|duplicate/i.test(message)) {
    return `${email} already has an account. Search for them in User Management -- if they were removed before, that email may still be attached to the old account.`;
  }
  return message;
}

export interface Result {
  id?: string;
  subject: string;
  score: number;
  grade: string;
  term: '1st Term' | '2nd Term' | '3rd Term';
  session: string;
  createdAt?: string;
  ca1?: number;
  ca2?: number;
  exam?: number;
  // Whether this mark is live on the pupil's report card yet. A
  // teacher's save leaves it false (a draft only they can see) until
  // they hit "Publish Results" for the whole class -- see
  // publishResults below. Defaults true for rows read by anyone who
  // isn't a teacher/admin (RLS hides drafts from pupils entirely), so
  // this only ever reads false in a teacher/admin view.
  published?: boolean;
}

export interface NewResultInput {
  subject: string;
  term: Result['term'];
  session: string;
  ca1: number;
  ca2: number;
  exam: number;
}

// One row per student per term -- the data that doesn't fit on the
// per-subject results table: term dates, remarks/signatures, and the
// fixed psychomotor/affective domain ratings from the official sheet.
export interface ReportCardData {
  termEnds?: string;
  nextTermBegins?: string;
  remark?: string;
  headmasterComment?: string;
  classTeacherComment?: string;
  headmasterSignature?: string;
  classTeacherSignature?: string;
  commOralRating?: string;
  creativityRating?: string;
  drawingPaintingRating?: string;
  musicRating?: string;
  sportsRating?: string;
  honestyRating?: string;
  punctualityRating?: string;
  attentivenessRating?: string;
  politenessRating?: string;
  obedienceRating?: string;
  independenceRating?: string;
  socialRating?: string;
}

export interface SubjectStats {
  lowest: number;
  average: number;
  highest: number;
  classPosition: number | null;
  totalInClass: number;
}

export interface PastRecord {
  grade: string;
  session: string;
  results: Result[];
}

export interface User {
  id: string;              // Supabase auth UUID -- the real primary key
  displayId: string;       // human-readable ID, e.g. "CH 001", "CH-STAFF-01"
  name: string;
  role: 'student' | 'teacher' | 'teacher_pending' | 'admin';
  email: string;
  status: 'Active' | 'Inactive';
  createdAt: string;
  grade?: string;
  phone?: string;
  location?: string;
  assignedClass?: string;
  // 'main' = class teacher (as before); 'sub' = subject teacher who teaches
  // some subjects in one or more classes (patch_45). assignedClass is the
  // class a subject teacher is working in right now.
  teacherKind?: 'main' | 'sub';
  avatarUrl?: string;
  results?: Result[];
  history?: PastRecord[];
  // Set once a pupil is promoted out of the final class (patch_29).
  // Non-null means they are in the Graduated archive.
  graduatedAt?: string;
  finalClass?: string;
  graduatingSession?: string;
  // Pupil bio + guardian details (patch_22). Filled either by the admit
  // step copying them off the admission application, or by a returning
  // pupil filling them in when they create their own account. Visible
  // to the pupil, their class teacher and admins -- same as the rest of
  // the profile row.
  sex?: 'Male' | 'Female';
  dateOfBirth?: string;
  homeAddress?: string;
  nationality?: string;
  stateOfOrigin?: string;
  lga?: string;
  religion?: string;
  bloodGroup?: string;
  genotype?: string;
  healthNotes?: string;
  fatherName?: string;
  fatherOccupation?: string;
  fatherPhone?: string;
  motherName?: string;
  motherOccupation?: string;
  motherPhone?: string;
  pickupPerson?: string;
  pickupPhone?: string;
  welcomeSeenAt?: string;
  admissionApplicationId?: string;
  // Still on a password someone else knows (the school's default, or one
  // an admin set): the portal sends them to choose their own (patch_37).
  mustChangePassword?: boolean;
}

// The bio/guardian half of a pupil's profile -- the block the admission
// form, the sign-up form and the admin profile screen all read & write.
export type StudentDetails = Pick<User,
  | 'sex' | 'dateOfBirth' | 'homeAddress' | 'nationality' | 'stateOfOrigin' | 'lga'
  | 'religion' | 'bloodGroup' | 'genotype' | 'healthNotes'
  | 'fatherName' | 'fatherOccupation' | 'fatherPhone'
  | 'motherName' | 'motherOccupation' | 'motherPhone'
  | 'pickupPerson' | 'pickupPhone'
>;

export interface Assignment {
  id: string;
  className: string;
  subject: string;
  title: string;
  description?: string;
  dueDate?: string;
  attachmentPath?: string;
  attachmentName?: string;
  createdBy: string;
  createdAt: string;
  // False once the teacher has closed it; it vanishes for pupils until
  // re-published. Nothing is ever lost by closing.
  isOpen: boolean;
}

// How a question is answered: none = pupil writes it in their notebook,
// box = open typing box, lines = numbered i, ii, iii ... lines.
export type AnswerMode = 'none' | 'box' | 'lines';

export interface AssignmentQuestion {
  id: string;
  assignmentId: string;
  orderIndex: number;
  prompt: string;
  answerMode: AnswerMode;
  lineCount: number;
  // 'written' (typed / notebook) or 'objective' (multiple choice).
  type: 'written' | 'objective';
  options?: TestQuestionOption[];
}

export interface NewAssignmentQuestionInput {
  prompt: string;
  answerMode: AnswerMode;
  lineCount: number;
  type?: 'written' | 'objective';
  options?: TestQuestionOption[];
  // The teacher's answer key for a multiple-choice question. Stored apart
  // from the question so pupils can never read it (patch_44).
  correctOption?: string;
}

export interface AssignmentAnswerRow {
  questionId: string;
  studentId: string;
  studentName?: string;
  studentDisplayId?: string;
  answerText: string;
  updatedAt: string;
}

export interface AssignmentView {
  studentId: string;
  studentName?: string;
  studentDisplayId?: string;
  firstViewedAt: string;
}

export interface ClassSeenRow {
  userId: string;
  userName: string;
  lastReadAt: string;
}

export interface EditAssignmentQuestionInput {
  id?: string;
  prompt: string;
  answerMode: AnswerMode;
  lineCount: number;
  type?: 'written' | 'objective';
  options?: TestQuestionOption[];
  correctOption?: string;
}

// A class (and the subjects in it) that a subject teacher covers.
export interface TeachingClass {
  className: string;
  subjects: string[];
}

// One row per private chat, used to put chats with something new at the
// top of the list and to show an unread badge on them.
export interface DmSummary {
  lastAt: string;
  lastText: string;
  lastMine: boolean;
  unread: number;
}

export interface ClassMessage {
  id: string;
  className: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  content: string;
  createdAt: string;
  pinnedAt?: string;
}

export interface BlockedTerm {
  term: string;
  kind: 'word' | 'emoji';
}

export interface NewAssignmentInput {
  subject: string;
  title: string;
  description?: string;
  dueDate?: string;
  questions?: NewAssignmentQuestionInput[];
  // false = save as a draft: hidden from pupils, no notification, until published.
  publish?: boolean;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  studentDisplayId?: string;
  filePath: string;
  fileName: string;
  submittedAt: string;
  grade?: string;
  feedback?: string;
}

export interface TimetableEntry {
  day: string;
  time: string;
  subject: string;
  teacher: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  date: string;
  type: 'info' | 'warning' | 'success';
  // Who it was meant for. 'direct' rows carry a recipient_id; the rest
  // are deliberate announcements aimed at a role (or everyone).
  audience?: 'all' | 'students' | 'teachers' | 'admins' | 'direct';
  recipientId?: string;
  // Poster / flyer attached to the notice (public URL), if any.
  imageUrl?: string;
  // While this date is in the future the notice pops up at every login.
  popupUntil?: string;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  recipientId: string;
  content: string;
  createdAt: string;
  readAt?: string;
  attachmentPath?: string;
  attachmentName?: string;
}

export interface TestQuestionOption {
  key: string;
  text: string;
}

// Teacher-side: the full row, including the answer key. Never sent
// to a student -- see get_attempt_questions()/AttemptQuestion.
export interface TestQuestion {
  id: string;
  testId: string;
  orderIndex: number;
  type: 'objective' | 'essay';
  prompt: string;
  points: number;
  options?: TestQuestionOption[];
  correctOption?: string;
  modelAnswer?: string;
  keywords?: { phrase: string; points: number }[];
  // Essay answer sheet: 'box' or numbered 'lines' (i, ii, iii ...).
  answerMode: 'box' | 'lines';
  lineCount: number;
}

// The single shape both a hand-typed question and a future
// AI-extracted-then-reviewed question flow through into saveQuestion().
export interface NewTestQuestionInput {
  id?: string;
  type: 'objective' | 'essay';
  prompt: string;
  points: number;
  options?: TestQuestionOption[];
  correctOption?: string;
  modelAnswer?: string;
  keywords?: { phrase: string; points: number }[];
  answerMode?: 'box' | 'lines';
  lineCount?: number;
}

// Student-side: sanitized shape from the get_attempt_questions RPC --
// structurally cannot include correctOption/modelAnswer/keywords.
export interface AttemptQuestion {
  questionId: string;
  orderIndex: number;
  type: 'objective' | 'essay';
  prompt: string;
  points: number;
  options?: TestQuestionOption[];
  selectedOption?: string;
  essayText?: string;
  answerMode: 'box' | 'lines';
  lineCount: number;
}

export interface Test {
  id: string;
  className: string;
  subject: string;
  title: string;
  instructions?: string;
  durationMinutes: number;
  kind: 'test' | 'exam';
  status: 'draft' | 'published' | 'closed';
  totalPoints: number;
  createdBy: string;
  createdAt: string;
  publishedAt?: string;
}

export interface NewTestInput {
  subject: string;
  title: string;
  instructions?: string;
  durationMinutes: number;
  kind?: 'test' | 'exam';
}

export interface TestAttempt {
  id: string;
  testId: string;
  studentId: string;
  studentName?: string;
  studentDisplayId?: string;
  status: 'in_progress' | 'submitted' | 'terminated' | 'expired';
  startedAt: string;
  expiresAt: string;
  submittedAt?: string;
  score?: number;
  maxScore: number;
  violationCount: number;
  terminatedReason?: string;
}

export interface TestAnswerForGrading {
  id: string;
  attemptId: string;
  questionId: string;
  questionPrompt?: string;
  questionType?: 'objective' | 'essay';
  questionPoints?: number;
  selectedOption?: string;
  essayText?: string;
  isCorrect?: boolean;
  pointsAwarded?: number;
  feedback?: string;
  aiFeedback?: string; // note left by the rubric auto-scorer (essays)
}

export interface NewAdmissionApplicationInput {
  surname: string;
  firstName: string;
  otherNames?: string;
  email: string;
  // Optional since patch_22: families no longer pick a class on the
  // form -- the admin chooses one when they admit the child, which is
  // when the school actually knows where they fit. Older applications
  // still carry whatever was chosen at the time.
  classApplyingFor?: string;
  sex: 'Male' | 'Female';
  dateOfBirth: string;
  homeAddress: string;
  nationality: string;
  stateOfOrigin: string;
  lga: string;
  religion?: string;
  bloodGroup?: string;
  genotype?: string;
  fatherName?: string;
  fatherOccupation?: string;
  fatherOfficeAddress?: string;
  fatherPhone?: string;
  motherName?: string;
  motherOccupation?: string;
  motherOfficeAddress?: string;
  motherPhone?: string;
  healthChallenge?: string;
  healthChallengeDetails?: string;
  schoolLastAttended?: string;
  pickupPerson: string;
  pickupPhone: string;
  siblingNames?: string;
}

export interface AdmissionApplication extends NewAdmissionApplicationInput {
  id: string;
  photoPath?: string;
  documents?: { path: string; name: string }[];
  status: 'pending' | 'reviewed' | 'admitted' | 'declined';
  adminNote?: string;
  createdAt: string;
  wantsPhysicalCopy: boolean;
  paymentAmount?: number;
  paymentReceiptPath?: string;
  paymentStatus: 'unpaid' | 'submitted' | 'confirmed';
  // How the family said they paid (patch_23). Cash payments have no
  // receipt to upload -- the office confirms them by hand.
  paymentMethod?: 'cash' | 'transfer';
}

export interface PortalLock {
  studentId: string;
  lockedAt: string;
  note?: string;
  parentNotifiedAt?: string;
}

export interface PaymentReceipt {
  reference?: string;
  paidOn?: string;
  duplicateOf?: string;
  duplicateReason?: string;
  id: string;
  studentId: string;
  studentName?: string;
  studentDisplayId?: string;
  amount: number;
  note?: string;
  filePath: string;
  fileName: string;
  status: 'pending' | 'acknowledged' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface AcademicCalendar {
  term: string;
  totalWeeks: number;
  termStartDate: string | null;
  documentPath: string | null;
  documentName: string | null;
  // The calendar document read out as a grid, so pupils and staff see
  // it rendered in the portal instead of downloading the file. Empty
  // until an admin converts the upload and publishes the result.
  documentTables: CalendarTable[];
  // The calendar as pictures (one per page) shown straight on the page.
  documentImages: string[];
  updatedAt: string;
  // The structured "which term/session are we in right now" that
  // results and report cards read so teachers never re-type it per
  // pupil. Always resolved by mapAcademicCalendarRow (parsed from the
  // free-text `term` when the dedicated columns aren't set yet).
  currentTerm: '1st Term' | '2nd Term' | '3rd Term';
  currentSession: string;
}

// "This Term Ends" / "Next Term Begins" for one term, set once by the
// admin and shown on every report card of that term (patch_50).
export interface TermDates {
  term: Result['term'];
  session: string;
  termEnds?: string;
  nextTermBegins?: string;
}

// The signatures currently registered for a pupil's report card.
export interface RegisteredSignatures {
  headmaster?: string;
  classTeacher?: string;
}

export type AttendanceStatus = 'present' | 'absent' | 'holiday';

export interface AttendanceRecord {
  id: string;
  className: string;
  studentId: string;
  attendanceDate: string;
  status: AttendanceStatus;
}

export interface AttendanceNote {
  id: string;
  className: string;
  studentId: string;
  noteDate: string; // the specific school day this note is about
  note: string;
  updatedAt: string;
}

export interface ExamViolation {
  id: string;
  attemptId: string;
  testId: string;
  studentId: string;
  studentName?: string;
  occurredAt: string;
}

// Live "how far along is each pupil" row for the teacher's monitor.
export interface AttemptProgress {
  attemptId: string;
  answeredCount: number;
  totalQuestions: number;
  lastActivityAt: string | null;
}

// One ephemeral webcam frame, relayed over a Realtime broadcast channel
// and never stored anywhere.
export interface TestSnapshot {
  attemptId: string;
  studentId: string;
  studentName: string;
  image: string; // small JPEG data URL
  at: number;    // epoch ms, captured client-side
}

interface AuthContextType {
  students: User[];
  staff: User[];
  currentUser: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ error: string | null }>;
  logout: () => Promise<void>;
  registerStudent: (name: string, email: string, password: string, grade: string, details?: StudentDetails, photo?: File | null) => Promise<{ error: string | null }>;
  markWelcomeSeen: () => Promise<void>;
  registerStaff: (name: string, email: string, password: string) => Promise<{ error: string | null }>;
  requestPasswordReset: (email: string) => Promise<{ error: string | null }>;
  verifyRecoveryOtp: (email: string, token: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  createUser: (name: string, email: string, role: 'student' | 'teacher', grade?: string) => Promise<{ error: string | null; password?: string; userId?: string }>;
  adminSetPassword: (userId: string, newPassword: string) => Promise<{ error: string | null }>;
  updateUser: (id: string, data: Partial<User>) => Promise<{ error: string | null }>;
  uploadAvatar: (file: File) => Promise<{ error: string | null }>;
  removeAvatar: () => Promise<{ error: string | null }>;
  adminUploadAvatar: (userId: string, file: File) => Promise<{ error: string | null }>;
  adminRemoveAvatar: (userId: string) => Promise<{ error: string | null }>;
  deleteUser: (id: string) => Promise<{ error: string | null }>;
  approveTeacher: (id: string) => Promise<void>;
  promoteStudent: (id: string) => Promise<{ error: string | null; previousClass?: string; newClass?: string; graduated?: boolean }>;
  addResult: (studentId: string, result: NewResultInput) => Promise<void>;
  importAdmissionDetails: (studentId: string) => Promise<{ error: string | null; filled?: number }>;
  linkProfileToApplication: (studentId: string, applicationId: string) => Promise<void>;
  getUnassignedStudents: () => Promise<Pick<User, 'id' | 'displayId' | 'name' | 'email' | 'createdAt'>[]>;
  assignStudentToClass: (studentId: string, className: string) => Promise<{ error: string | null }>;
  saveSubjectResults: (
    studentId: string,
    term: Result['term'],
    sessionValue: string,
    rows: { subject: string; ca1: number; ca2: number; exam: number }[],
    opts?: { skipLimits?: boolean },
  ) => Promise<{ error: string | null }>;
  publishResults: (
    studentIds: string[],
    subjects: string[],
    term: Result['term'],
    sessionValue: string,
  ) => Promise<{ error: string | null }>;
  getReportCard: (studentId: string, term: Result['term'], session: string) => Promise<ReportCardData | null>;
  upsertReportCard: (studentId: string, term: Result['term'], session: string, data: ReportCardData) => Promise<void>;
  getSubjectStats: (studentId: string, subject: string, term: Result['term'], session: string) => Promise<SubjectStats | null>;
  subjectsByClass: Record<string, string[]>;
  updateSubjects: (className: string, subjects: string[]) => Promise<void>;
  timetables: Record<string, TimetableEntry[]>;
  updateTimetable: (className: string, entries: TimetableEntry[]) => Promise<void>;
  notifications: Notification[];
  addNotification: (
    notification: Omit<Notification, 'id' | 'date' | 'imageUrl' | 'popupUntil'> & {
      recipientId?: string; audience?: Notification['audience'];
      // Public URL from uploadAnnouncementImage, and how many days the
      // notice should keep popping up at login (0/undefined = list only).
      imageUrl?: string; popupDays?: number;
    }
  ) => Promise<{ error: string | null }>;
  uploadAnnouncementImage: (file: File) => Promise<{ error: string | null; url?: string }>;
  unreadMessageCount: number;
  refreshUnreadMessages: () => Promise<void>;
  exportData: () => void;
  assignments: Assignment[];
  mySubmissions: Record<string, AssignmentSubmission>;
  createAssignment: (input: NewAssignmentInput, file: File | null) => Promise<{ error: string | null }>;
  deleteAssignment: (id: string) => Promise<void>;
  setAssignmentOpen: (id: string, open: boolean) => Promise<{ error: string | null }>;
  updateAssignment: (id: string, input: { subject: string; title: string; description?: string; dueDate?: string; publish?: boolean }, questions: EditAssignmentQuestionInput[], file: File | null) => Promise<{ error: string | null }>;
  getAssignmentKeys: (assignmentId: string) => Promise<Record<string, string>>;
  recordAssignmentView: (assignmentId: string) => Promise<void>;
  getAssignmentViews: (assignmentId: string) => Promise<AssignmentView[]>;
  getAssignmentViewCounts: () => Promise<Record<string, number>>;
  getClassSeen: (className: string) => Promise<ClassSeenRow[]>;
  unreadTarget: UnreadTarget;
  dmSummaries: Record<string, DmSummary>;
  dmUnread: number;
  groupUnread: number;
  refreshDmSummaries: () => Promise<void>;
  getAssignmentQuestions: (assignmentId: string) => Promise<AssignmentQuestion[]>;
  getMyAnswers: (assignmentId: string) => Promise<Record<string, string>>;
  saveMyAnswer: (assignmentId: string, questionId: string, text: string) => Promise<{ error: string | null }>;
  getAnswersForAssignment: (assignmentId: string) => Promise<AssignmentAnswerRow[]>;
  getClassMessages: (className: string) => Promise<ClassMessage[]>;
  sendClassMessage: (className: string, content: string) => Promise<{ error: string | null }>;
  subscribeToClassMessages: (className: string, onChange: (message: ClassMessage, change: 'INSERT' | 'UPDATE' | 'DELETE') => void) => () => void;
  deleteClassMessage: (id: string) => Promise<{ error: string | null }>;
  pinClassMessage: (id: string, pin: boolean) => Promise<{ error: string | null }>;
  getBlockedTerms: () => Promise<BlockedTerm[]>;
  addBlockedTerm: (term: string, kind: 'word' | 'emoji') => Promise<{ error: string | null }>;
  removeBlockedTerm: (term: string) => Promise<{ error: string | null }>;
  markClassChatRead: (className: string) => Promise<void>;
  classChatNames: string[];
  // Subject teachers: the classes/subjects they cover, and a switch for
  // which class they are working in. Empty for everyone else.
  teachingClasses: TeachingClass[];
  setActiveTeachingClass: (className: string) => Promise<{ error: string | null }>;
  // Admin: read / change whether a teacher is a class teacher or a subject teacher.
  getTeacherSetup: (teacherId: string) => Promise<TeachingClass[]>;
  saveTeacherSetup: (teacherId: string, kind: 'main' | 'sub', classes: TeachingClass[]) => Promise<{ error: string | null }>;
  submitAssignment: (assignmentId: string, file: File) => Promise<{ error: string | null }>;
  getSubmissionsForAssignment: (assignmentId: string) => Promise<AssignmentSubmission[]>;
  gradeSubmission: (submissionId: string, grade: string, feedback: string) => Promise<{ error: string | null }>;
  getAssignmentFileUrl: (path: string) => Promise<string | null>;
  messageContacts: User[];
  getConversation: (otherUserId: string) => Promise<DirectMessage[]>;
  sendDirectMessage: (recipientId: string, content: string, attachment?: { path: string; name: string }) => Promise<{ error: string | null }>;
  markConversationRead: (otherUserId: string) => Promise<void>;
  subscribeToDirectMessages: (otherUserId: string, onMessage: (message: DirectMessage) => void) => () => void;
  uploadChatAttachment: (recipientId: string, file: File) => Promise<{ error: string | null; path?: string; name?: string }>;
  getChatAttachmentUrl: (path: string) => Promise<string | null>;
  submitAdmissionApplication: (input: NewAdmissionApplicationInput, photo: File | null, documents?: File[]) => Promise<{ error: string | null; applicationId?: string }>;
  submitAdmissionPayment: (applicationId: string, method: 'cash' | 'transfer', paymentAmount: number, receipt: File | null) => Promise<{ error: string | null }>;
  confirmAdmissionPayment: (applicationId: string) => Promise<{ error: string | null }>;
  getAdmissionApplications: () => Promise<AdmissionApplication[]>;
  reviewAdmissionApplication: (id: string, status: 'reviewed' | 'admitted' | 'declined', adminNote: string) => Promise<{ error: string | null }>;
  deleteAdmissionApplication: (id: string) => Promise<{ error: string | null }>;
  getAdmissionPhotoUrl: (path: string) => Promise<string | null>;
  submitPaymentReceipt: (amount: number, note: string, file: File, reference: string, paidOn: string) => Promise<{ error: string | null }>;
  portalLocked: boolean;
  lockChecked: boolean;
  getPortalLocks: () => Promise<PortalLock[]>;
  setPortalLock: (studentIds: string[], locked: boolean, note?: string) => Promise<{ error: string | null }>;
  markParentsNotified: (studentIds: string[]) => Promise<{ error: string | null }>;
  emailParentsAboutLock: (studentIds: string[]) => Promise<{ error: string | null; sent?: number; skipped?: number; notConfigured?: boolean }>;
  getMyPaymentReceipts: () => Promise<PaymentReceipt[]>;
  getAllPaymentReceipts: () => Promise<PaymentReceipt[]>;
  reviewPaymentReceipt: (id: string, status: 'acknowledged' | 'rejected', adminNote: string) => Promise<{ error: string | null }>;
  getPaymentReceiptUrl: (path: string) => Promise<string | null>;
  tests: Test[];
  createTest: (input: NewTestInput) => Promise<{ error: string | null; testId?: string }>;
  updateTest: (id: string, input: Partial<NewTestInput>) => Promise<{ error: string | null }>;
  publishTest: (id: string) => Promise<{ error: string | null }>;
  closeTest: (id: string) => Promise<{ error: string | null }>;
  syncExamToResults: (testId: string) => Promise<{ error: string | null; count?: number }>;
  deleteTest: (id: string) => Promise<void>;
  getTestQuestions: (testId: string) => Promise<TestQuestion[]>;
  saveQuestion: (testId: string, input: NewTestQuestionInput) => Promise<{ error: string | null; id?: string }>;
  deleteQuestion: (id: string) => Promise<void>;
  reorderQuestions: (orderedIds: string[]) => Promise<void>;
  getAttemptsForTest: (testId: string) => Promise<TestAttempt[]>;
  getAnswersForAttempt: (attemptId: string) => Promise<TestAnswerForGrading[]>;
  gradeEssayAnswer: (answerId: string, pointsAwarded: number, feedback: string) => Promise<{ error: string | null }>;
  getViolationsForTest: (testId: string) => Promise<ExamViolation[]>;
  subscribeToTestAttempts: (testId: string, onChange: (attempt: TestAttempt) => void) => () => void;
  subscribeToTestViolations: (testId: string, onViolation: (violation: ExamViolation) => void) => () => void;
  sweepExpiredAttempts: (testId: string) => Promise<void>;
  reopenTestAttempt: (attemptId: string, mode: 'resume' | 'restart') => Promise<{ error: string | null }>;
  getAttemptProgress: (testId: string) => Promise<AttemptProgress[]>;
  createTestSnapshotSender: (testId: string) => { send: (payload: TestSnapshot) => void; close: () => void };
  subscribeToTestSnapshots: (testId: string, onSnap: (s: TestSnapshot) => void) => () => void;
  getMyAttemptForTest: (testId: string) => Promise<TestAttempt | null>;
  getAttemptById: (attemptId: string) => Promise<TestAttempt | null>;
  startTestAttempt: (testId: string) => Promise<{ error: string | null; attemptId?: string; expiresAt?: string }>;
  getAttemptQuestions: (attemptId: string) => Promise<{ questions: AttemptQuestion[]; error: string | null }>;
  saveTestAnswer: (attemptId: string, questionId: string, answer: { selectedOption?: string; essayText?: string }) => Promise<{ error: string | null }>;
  submitTestAttempt: (attemptId: string) => Promise<{ error: string | null; score?: number; maxScore?: number; status?: string }>;
  recordTestViolation: (attemptId: string) => Promise<{ error: string | null; violationCount?: number; status?: string }>;
  finalizeMyExpiredAttempts: () => Promise<void>;
  termDates: TermDates[];
  saveTermDates: (input: TermDates) => Promise<{ error: string | null }>;
  getMySignature: () => Promise<{ signature: string | null; error: string | null }>;
  saveMySignature: (signature: string | null) => Promise<{ error: string | null }>;
  getRegisteredSignatures: (studentId: string) => Promise<RegisteredSignatures>;
  academicCalendar: AcademicCalendar | null;
  updateAcademicCalendar: (input: { term: string; totalWeeks: number; termStartDate: string | null; currentTerm?: string; currentSession?: string }) => Promise<{ error: string | null }>;
  uploadAcademicCalendarDocument: (file: File) => Promise<{ error: string | null }>;
  publishAcademicCalendarTables: (tables: CalendarTable[]) => Promise<{ error: string | null }>;
  publishAcademicCalendarImages: (images: Blob[]) => Promise<{ error: string | null }>;
  getAcademicCalendarDocumentUrl: () => string | null;
  getClassAttendanceForRange: (className: string, startDate: string, endDate: string) => Promise<AttendanceRecord[]>;
  markClassAttendanceBulk: (className: string, records: { studentId: string; date: string; status: AttendanceStatus }[]) => Promise<{ error: string | null }>;
  getMyAttendance: () => Promise<AttendanceRecord[]>;
  getStudentAttendance: (studentId: string) => Promise<AttendanceRecord[]>;
  getClassAttendanceNotes: (className: string, fromDate: string, toDate: string) => Promise<AttendanceNote[]>;
  upsertAttendanceNote: (className: string, studentId: string, noteDate: string, note: string) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapProfileRow = (row: any): User => ({
  id: row.id,
  displayId: row.display_id,
  name: row.name,
  role: row.role,
  email: row.email ?? '',
  status: row.status,
  createdAt: row.created_at,
  grade: row.grade ?? undefined,
  phone: row.phone ?? undefined,
  location: row.location ?? undefined,
  assignedClass: row.assigned_class ?? undefined,
  teacherKind: row.teacher_kind === 'sub' ? 'sub' : 'main',
  avatarUrl: row.avatar_url ?? undefined,
  graduatedAt: row.graduated_at ?? undefined,
  finalClass: row.final_class ?? undefined,
  graduatingSession: row.graduating_session ?? undefined,
  sex: row.sex ?? undefined,
  dateOfBirth: row.date_of_birth ?? undefined,
  homeAddress: row.home_address ?? undefined,
  nationality: row.nationality ?? undefined,
  stateOfOrigin: row.state_of_origin ?? undefined,
  lga: row.lga ?? undefined,
  religion: row.religion ?? undefined,
  bloodGroup: row.blood_group ?? undefined,
  genotype: row.genotype ?? undefined,
  healthNotes: row.health_notes ?? undefined,
  fatherName: row.father_name ?? undefined,
  fatherOccupation: row.father_occupation ?? undefined,
  fatherPhone: row.father_phone ?? undefined,
  motherName: row.mother_name ?? undefined,
  motherOccupation: row.mother_occupation ?? undefined,
  motherPhone: row.mother_phone ?? undefined,
  pickupPerson: row.pickup_person ?? undefined,
  pickupPhone: row.pickup_phone ?? undefined,
  welcomeSeenAt: row.welcome_seen_at ?? undefined,
  admissionApplicationId: row.admission_application_id ?? undefined,
  mustChangePassword: !!row.must_change_password,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  results: (row.results ?? []).map((r: any) => ({
    id: r.id, subject: r.subject, score: r.score, grade: r.grade, term: r.term, session: r.session, createdAt: r.created_at,
    ca1: r.ca1 ?? undefined, ca2: r.ca2 ?? undefined, exam: r.exam ?? undefined,
    published: r.published ?? true,
  })),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  history: (row.academic_history ?? []).map((h: any) => ({
    grade: h.grade, session: h.session, results: h.results ?? [],
  })),
});
//
const PROFILE_SELECT = '*, results(*), academic_history(*)';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAssignmentRow = (row: any): Assignment => ({
  id: row.id,
  className: row.class_name,
  subject: row.subject,
  title: row.title,
  description: row.description ?? undefined,
  dueDate: row.due_date ?? undefined,
  attachmentPath: row.attachment_path ?? undefined,
  attachmentName: row.attachment_name ?? undefined,
  createdBy: row.created_by,
  createdAt: row.created_at,
  isOpen: row.is_open !== false,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapTestRow = (row: any): Test => ({
  id: row.id,
  className: row.class_name,
  subject: row.subject,
  title: row.title,
  instructions: row.instructions ?? undefined,
  durationMinutes: row.duration_minutes,
  kind: row.kind === 'exam' ? 'exam' : 'test',
  status: row.status,
  totalPoints: Number(row.total_points ?? 0),
  createdBy: row.created_by,
  createdAt: row.created_at,
  publishedAt: row.published_at ?? undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapTestQuestionRow = (row: any): TestQuestion => ({
  id: row.id,
  testId: row.test_id,
  orderIndex: row.order_index,
  type: row.type,
  prompt: row.prompt,
  points: Number(row.points),
  options: row.options ?? undefined,
  correctOption: row.correct_option ?? undefined,
  modelAnswer: row.model_answer ?? undefined,
  keywords: row.keywords ?? undefined,
  answerMode: row.answer_mode === 'lines' ? 'lines' : 'box',
  lineCount: Number(row.line_count ?? 5),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAttemptQuestionRow = (row: any): AttemptQuestion => ({
  questionId: row.question_id,
  orderIndex: row.order_index,
  type: row.type,
  prompt: row.prompt,
  points: Number(row.points),
  options: row.options ?? undefined,
  selectedOption: row.selected_option ?? undefined,
  essayText: row.essay_text ?? undefined,
  answerMode: row.answer_mode === 'lines' ? 'lines' : 'box',
  lineCount: Number(row.line_count ?? 5),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapTestAttemptRow = (row: any): TestAttempt => ({
  id: row.id,
  testId: row.test_id,
  studentId: row.student_id,
  studentName: row.profiles?.name ?? undefined,
  studentDisplayId: row.profiles?.display_id ?? undefined,
  status: row.status,
  startedAt: row.started_at,
  expiresAt: row.expires_at,
  submittedAt: row.submitted_at ?? undefined,
  score: row.score != null ? Number(row.score) : undefined,
  maxScore: Number(row.max_score ?? 0),
  violationCount: row.violation_count,
  terminatedReason: row.terminated_reason ?? undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapTestAnswerRow = (row: any): TestAnswerForGrading => ({
  id: row.id,
  attemptId: row.attempt_id,
  questionId: row.question_id,
  questionPrompt: row.test_questions?.prompt ?? undefined,
  questionType: row.test_questions?.type ?? undefined,
  questionPoints: row.test_questions?.points != null ? Number(row.test_questions.points) : undefined,
  selectedOption: row.selected_option ?? undefined,
  essayText: row.essay_text ?? undefined,
  isCorrect: row.is_correct ?? undefined,
  pointsAwarded: row.points_awarded != null ? Number(row.points_awarded) : undefined,
  feedback: row.feedback ?? undefined,
  aiFeedback: row.ai_feedback ?? undefined,
});

// Pull "1st/2nd/3rd Term" and a "2024/2025"-style session out of the
// free-text term name, so the structured currentTerm/currentSession are
// still populated on installs where patch_21 (the dedicated columns)
// hasn't been applied yet.
const parseTermName = (name: string | null | undefined): { term: AcademicCalendar['currentTerm']; session: string } => {
  const text = (name ?? '').toLowerCase();
  const term: AcademicCalendar['currentTerm'] =
    text.includes('2nd') || text.includes('second') ? '2nd Term'
    : text.includes('3rd') || text.includes('third') ? '3rd Term'
    : '1st Term';
  const sessionMatch = (name ?? '').match(/\d{4}\s*\/\s*\d{4}/);
  const now = new Date();
  const fallbackSession = now.getMonth() >= 7 // Aug+ -> new session started
    ? `${now.getFullYear()}/${now.getFullYear() + 1}`
    : `${now.getFullYear() - 1}/${now.getFullYear()}`;
  return { term, session: sessionMatch ? sessionMatch[0].replace(/\s+/g, '') : fallbackSession };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAcademicCalendarRow = (row: any): AcademicCalendar => {
  const parsed = parseTermName(row.term);
  const validTerm = row.current_term === '1st Term' || row.current_term === '2nd Term' || row.current_term === '3rd Term';
  return {
    term: row.term,
    totalWeeks: row.total_weeks,
    termStartDate: row.term_start_date,
    documentPath: row.document_path,
    documentName: row.document_name,
    documentTables: Array.isArray(row.document_tables) ? row.document_tables : [],
    documentImages: Array.isArray(row.document_images) ? row.document_images : [],
    updatedAt: row.updated_at,
    currentTerm: validTerm ? row.current_term : parsed.term,
    currentSession: row.current_session || parsed.session,
  };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAttendanceRow = (row: any): AttendanceRecord => ({
  id: row.id,
  className: row.class_name,
  studentId: row.student_id,
  attendanceDate: row.attendance_date,
  status: row.status,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAttendanceNoteRow = (row: any): AttendanceNote => ({
  id: row.id,
  className: row.class_name,
  studentId: row.student_id,
  noteDate: row.note_date,
  note: row.note,
  updatedAt: row.updated_at,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAdmissionApplicationRow = (row: any): AdmissionApplication => ({
  id: row.id,
  surname: row.surname,
  firstName: row.first_name,
  otherNames: row.other_names ?? undefined,
  email: row.email ?? '',
  classApplyingFor: row.class_applying_for ?? '',
  sex: row.sex,
  dateOfBirth: row.date_of_birth,
  homeAddress: row.home_address,
  nationality: row.nationality,
  stateOfOrigin: row.state_of_origin,
  lga: row.lga,
  religion: row.religion ?? undefined,
  bloodGroup: row.blood_group ?? undefined,
  genotype: row.genotype ?? undefined,
  fatherName: row.father_name ?? undefined,
  fatherOccupation: row.father_occupation ?? undefined,
  fatherOfficeAddress: row.father_office_address ?? undefined,
  fatherPhone: row.father_phone ?? undefined,
  motherName: row.mother_name ?? undefined,
  motherOccupation: row.mother_occupation ?? undefined,
  motherOfficeAddress: row.mother_office_address ?? undefined,
  motherPhone: row.mother_phone ?? undefined,
  healthChallenge: row.health_challenge ?? undefined,
  healthChallengeDetails: row.health_challenge_details ?? undefined,
  schoolLastAttended: row.school_last_attended ?? undefined,
  pickupPerson: row.pickup_person,
  pickupPhone: row.pickup_phone,
  siblingNames: row.sibling_names ?? undefined,
  photoPath: row.photo_path ?? undefined,
  documents: Array.isArray(row.documents) ? row.documents : [],
  status: row.status,
  adminNote: row.admin_note ?? undefined,
  createdAt: row.created_at,
  wantsPhysicalCopy: row.wants_physical_copy ?? false,
  paymentAmount: row.payment_amount != null ? Number(row.payment_amount) : undefined,
  paymentReceiptPath: row.payment_receipt_path ?? undefined,
  paymentStatus: row.payment_status ?? 'unpaid',
  paymentMethod: row.payment_method ?? undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapPaymentReceiptRow = (row: any): PaymentReceipt => ({
  id: row.id,
  studentId: row.student_id,
  studentName: row.profiles?.name ?? undefined,
  studentDisplayId: row.profiles?.display_id ?? undefined,
  amount: Number(row.amount),
  note: row.note ?? undefined,
  filePath: row.file_path,
  fileName: row.file_name,
  status: row.status,
  adminNote: row.admin_note ?? undefined,
  reviewedBy: row.reviewed_by ?? undefined,
  reviewedAt: row.reviewed_at ?? undefined,
  createdAt: row.created_at,
  reference: row.reference ?? undefined,
  paidOn: row.paid_on ?? undefined,
  duplicateOf: row.duplicate_of ?? undefined,
  duplicateReason: row.duplicate_reason ?? undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapViolationRow = (row: any): ExamViolation => ({
  id: row.id,
  attemptId: row.attempt_id,
  testId: row.test_id,
  studentId: row.student_id,
  studentName: row.profiles?.name ?? undefined,
  occurredAt: row.occurred_at,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
// One account per name (patch_41). The database refuses a duplicate too;
// this just lets the forms say so clearly first.
const DUPLICATE_NAME_MESSAGE = 'An account with this exact name already exists in the system, so a second one cannot be created. If this is you or your child, please log in with the existing account or contact the school office.';
const isDuplicateNameError = (message: string) => /DUPLICATE_NAME|Database error (saving|creating) new user/i.test(message);
const nameAlreadyUsed = async (name: string): Promise<boolean> => {
  const { data, error } = await supabase.rpc('name_exists', { p_name: name });
  return !error && data === true;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapClassMessageRow = (row: any): ClassMessage => ({
  id: row.id,
  className: row.class_name,
  senderId: row.sender_id,
  senderName: row.sender_name ?? 'Someone',
  senderRole: row.sender_role ?? 'student',
  content: row.content,
  createdAt: row.created_at,
  pinnedAt: row.pinned_at ?? undefined,
});

// Child-safe chat: pupils can't send blocked words or emojis (the database
// enforces it; this checks first so the pupil gets a friendly message).
let blockedTermsCache: { at: number; terms: BlockedTerm[] } | null = null;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const findBlockedTerm = (text: string, terms: BlockedTerm[]): BlockedTerm | null => {
  const clean = text.replace(/\s+/g, ' ');
  for (const t of terms) {
    if (t.kind === 'emoji' ? clean.includes(t.term) : new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(t.term)}($|[^\\p{L}\\p{N}])`, 'iu').test(clean)) return t;
  }
  return null;
};
const blockedMessage = (t: { term: string; kind: string }) =>
  t.kind === 'emoji'
    ? "That emoji isn't allowed in our school chat. Please choose a kind one."
    : `The word "${t.term}" isn't allowed in our school chat. Please use kind words.`;
const blockedFromError = (message: string): string | null => {
  const m = message.match(/BLOCKED_CONTENT:(.+)/);
  if (!m) return null;
  const term = m[1].trim();
  return blockedMessage({ term, kind: /^[\x00-\x7F]+$/.test(term) ? 'word' : 'emoji' });
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapAssignmentQuestionRow = (row: any): AssignmentQuestion => ({
  id: row.id,
  assignmentId: row.assignment_id,
  orderIndex: row.order_index,
  prompt: row.prompt,
  answerMode: row.answer_mode,
  lineCount: Number(row.line_count ?? 5),
  type: row.qtype === 'objective' ? 'objective' : 'written',
  options: row.options ?? undefined,
});

const mapMessageRow = (row: any): DirectMessage => ({
  id: row.id,
  senderId: row.sender_id,
  recipientId: row.recipient_id,
  content: row.content,
  createdAt: row.created_at,
  readAt: row.read_at ?? undefined,
  attachmentPath: row.attachment_path ?? undefined,
  attachmentName: row.attachment_name ?? undefined,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapSubmissionRow = (row: any): AssignmentSubmission => ({
  id: row.id,
  assignmentId: row.assignment_id,
  studentId: row.student_id,
  studentName: row.profiles?.name ?? undefined,
  studentDisplayId: row.profiles?.display_id ?? undefined,
  filePath: row.file_path,
  fileName: row.file_name,
  submittedAt: row.submitted_at,
  grade: row.grade ?? undefined,
  feedback: row.feedback ?? undefined,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [students, setStudents] = useState<User[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [subjectsByClass, setSubjectsByClass] = useState<Record<string, string[]>>({});
  const [timetables, setTimetables] = useState<Record<string, TimetableEntry[]>>({});
  const [rawNotifications, setNotifications] = useState<Notification[]>([]);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [unreadTarget, setUnreadTarget] = useState<UnreadTarget>(null);
  const [dmSummaries, setDmSummaries] = useState<Record<string, DmSummary>>({});
  const [dmUnread, setDmUnread] = useState(0);
  const [groupUnread, setGroupUnread] = useState(0);
  const [teachingRows, setTeachingRows] = useState<TeachingClass[]>([]);
  // Whether this pupil's portal is locked (patch_43). lockChecked stops the
  // portal flashing open for a moment before the answer arrives.
  const [portalLocked, setPortalLocked] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [mySubmissions, setMySubmissions] = useState<Record<string, AssignmentSubmission>>({});
  const [tests, setTests] = useState<Test[]>([]);
  const [academicCalendar, setAcademicCalendar] = useState<AcademicCalendar | null>(null);
  const [termDates, setTermDates] = useState<TermDates[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshProfiles = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select(PROFILE_SELECT).order('created_at');
    if (error) { console.error('Failed to load profiles', error); return; }
    const rows = (data ?? []).map(mapProfileRow);
    setStudents(rows.filter(u => u.role === 'student'));
    setStaff(rows.filter(u => u.role !== 'student'));
  }, []);

  const refreshCurrentProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase.from('profiles').select(PROFILE_SELECT).eq('id', userId).single();
    if (error) { console.error('Failed to load current profile', error); setCurrentUser(null); return; }
    setCurrentUser(mapProfileRow(data));
  }, []);

  // A subject teacher's classes + subjects (the table is only readable by
  // that teacher and admins).
  const subTeacherId = currentUser?.role === 'teacher' && currentUser.teacherKind === 'sub' ? currentUser.id : undefined;
  useEffect(() => {
    if (!subTeacherId) return;
    let cancelled = false;
    supabase.from('teacher_classes').select('class_name, subjects').eq('teacher_id', subTeacherId).order('class_name')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Failed to load teaching classes', error); return; }
        setTeachingRows((data ?? []).map((r) => ({ className: r.class_name as string, subjects: (r.subjects ?? []) as string[] })));
      });
    return () => { cancelled = true; };
  }, [subTeacherId]);
  const teachingClasses = useMemo<TeachingClass[]>(() => (subTeacherId ? teachingRows : []), [subTeacherId, teachingRows]);

  const getTeacherSetup = async (teacherId: string): Promise<TeachingClass[]> => {
    const { data, error } = await supabase.from('teacher_classes').select('class_name, subjects').eq('teacher_id', teacherId).order('class_name');
    if (error) { console.error('getTeacherSetup failed', error); return []; }
    return (data ?? []).map((r) => ({ className: r.class_name as string, subjects: (r.subjects ?? []) as string[] }));
  };

  const saveTeacherSetup = async (teacherId: string, kind: 'main' | 'sub', classes: TeachingClass[]) => {
    const { error } = await supabase.rpc('admin_set_teacher_setup', {
      p_teacher: teacherId,
      p_kind: kind,
      p_assignments: classes.map((c) => ({ class: c.className, subjects: c.subjects })),
    });
    if (error) return { error: error.message };
    await refreshProfiles();
    return { error: null };
  };

  // Move a subject teacher to another of their classes. Pupils, chat,
  // assignments, tests and marks all follow "your class", so everything
  // is reloaded afterwards.
  const setActiveTeachingClass = async (className: string) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const { error } = await supabase.rpc('set_my_active_class', { p_class: className });
    if (error) return { error: error.message };
    await refreshAll(session.user.id);
    return { error: null };
  };

  const lockUid = currentUser?.role === 'student' ? currentUser.id : undefined;
  useEffect(() => {
    if (!lockUid) { setPortalLocked(false); setLockChecked(true); return; }
    let cancelled = false;
    setLockChecked(false);
    const check = async () => {
      const { data, error } = await supabase.from('portal_locks').select('student_id').eq('student_id', lockUid).maybeSingle();
      if (cancelled) return;
      if (!error) setPortalLocked(!!data);
      setLockChecked(true);
    };
    check();
    const poll = setInterval(check, 60_000);
    return () => { cancelled = true; clearInterval(poll); };
  }, [lockUid]);

  const refreshSubjects = useCallback(async () => {
    const { data, error } = await supabase.from('class_subjects').select('*');
    if (error) { console.error('Failed to load subjects', error); return; }
    const map: Record<string, string[]> = {};
    (data ?? []).forEach((row) => { map[row.class_name] = row.subjects ?? []; });
    setSubjectsByClass(map);
  }, []);

  const refreshTimetables = useCallback(async () => {
    const { data, error } = await supabase.from('timetable_entries').select('*');
    if (error) { console.error('Failed to load timetables', error); return; }
    const map: Record<string, TimetableEntry[]> = {};
    (data ?? []).forEach((row) => {
      if (!map[row.class_name]) map[row.class_name] = [];
      map[row.class_name].push({ day: row.day, time: row.time, subject: row.subject, teacher: row.teacher });
    });
    setTimetables(map);
  }, []);

  const refreshNotifications = useCallback(async () => {
    const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false });
    if (error) { console.error('Failed to load notifications', error); return; }
    setNotifications((data ?? []).map((row) => ({
      id: row.id, title: row.title, message: row.message, date: row.created_at, type: row.type,
      audience: row.audience ?? 'all',
      recipientId: row.recipient_id ?? undefined,
      imageUrl: row.image_url ?? undefined,
      popupUntil: row.popup_until ?? undefined,
    })));
  }, []);

  const refreshAssignments = useCallback(async () => {
    const { data, error } = await supabase.from('assignments').select('*').order('due_date', { ascending: true, nullsFirst: false });
    if (error) { console.error('Failed to load assignments', error); return; }
    setAssignments((data ?? []).map(mapAssignmentRow));
  }, []);

  const refreshMySubmissions = useCallback(async () => {
    const { data, error } = await supabase.from('assignment_submissions').select('*');
    if (error) { console.error('Failed to load submissions', error); return; }
    const map: Record<string, AssignmentSubmission> = {};
    (data ?? []).forEach((row) => { map[row.assignment_id] = mapSubmissionRow(row); });
    setMySubmissions(map);
  }, []);

  const refreshTests = useCallback(async () => {
    const { data, error } = await supabase.from('tests').select('*').order('created_at', { ascending: false });
    if (error) { console.error('Failed to load tests', error); return; }
    setTests((data ?? []).map(mapTestRow));
  }, []);

  const refreshAcademicCalendar = useCallback(async () => {
    const { data, error } = await supabase.from('academic_calendar').select('*').eq('id', 1).single();
    if (error) { console.error('Failed to load academic calendar', error); return; }
    setAcademicCalendar(mapAcademicCalendarRow(data));
  }, []);

  const refreshTermDates = useCallback(async () => {
    const { data, error } = await supabase.from('term_dates').select('term, session, term_ends, next_term_begins');
    if (error) { console.error('Failed to load term dates', error); return; }
    setTermDates((data ?? []).map((row) => ({
      term: row.term, session: row.session,
      termEnds: row.term_ends ?? undefined, nextTermBegins: row.next_term_begins ?? undefined,
    })));
  }, []);

  const refreshAll = useCallback(async (userId: string) => {
    await Promise.all([
      refreshCurrentProfile(userId),
      refreshProfiles(),
      refreshSubjects(),
      refreshTimetables(),
      refreshNotifications(),
      refreshAssignments(),
      refreshMySubmissions(),
      refreshTests(),
      refreshAcademicCalendar(),
      refreshTermDates(),
    ]);
  }, [refreshCurrentProfile, refreshProfiles, refreshSubjects, refreshTimetables, refreshNotifications, refreshAssignments, refreshMySubmissions, refreshTests, refreshAcademicCalendar, refreshTermDates]);

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!isMounted) return;
      setSession(session);
      if (session?.user) await refreshAll(session.user.id);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      setSession(session);
      if (session?.user) {
        await refreshAll(session.user.id);
      } else {
        setCurrentUser(null);
        setStudents([]);
        setStaff([]);
        setSubjectsByClass({});
        setTimetables({});
        setNotifications([]);
        setAssignments([]);
        setMySubmissions({});
        setTests([]);
        setAcademicCalendar(null);
        setTermDates([]);
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshAll]);

  const login = async (identifier: string, password: string) => {
    let email = identifier.trim();
    // Supabase's password login only accepts an email. If what was typed
    // isn't one, treat it as a login ID (profiles.display_id, e.g.
    // "CH 001") or a full name and resolve it to the account's email
    // first -- see email_for_login_id() in patch_3/patch_13.
    if (!email.includes('@')) {
      const { data, error: lookupError } = await supabase.rpc('email_for_login_id', { p_login_id: email });
      if (lookupError || !data) return { error: 'Invalid login credentials' };
      email = data as string;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  const logout = async () => {
    try { sessionStorage.removeItem('citadel:loginPopupsShown'); } catch { /* storage blocked */ }
    // This phone stops getting this account's notifications until the next login.
    await unlinkPushFromThisPhone();
    await supabase.auth.signOut();
  };

  // Stamped the first time a pupil sees the welcome letter, so it shows
  // once on their first visit and not on every login afterwards.
  const markWelcomeSeen = async () => {
    const userId = session?.user.id;
    if (!userId) return;
    const { error } = await supabase.from('profiles')
      .update({ welcome_seen_at: new Date().toISOString() }).eq('id', userId);
    if (error) { console.error('markWelcomeSeen failed', error); return; }
    await refreshCurrentProfile(userId);
  };

  // A returning pupil creating their own account now fills in the same
  // bio/guardian block a new applicant does. signUp only carries name /
  // role / grade into the profile-creation trigger, so the rest is
  // written straight after, on the session the sign-up just established.
  const registerStudent = async (
    name: string, email: string, password: string, grade: string,
    details?: StudentDetails, photo?: File | null,
  ) => {
    // A brother or sister may already be registered under this email.
    // Pupils log in by name, so the second child quietly gets a
    // plus-address as their login and the profile keeps the family
    // email (see siblingLoginEmail and patch_31).
    const signUp = (loginEmail: string) => supabase.auth.signUp({
      email: loginEmail, password,
      options: { data: { name, role: 'student', grade, contact_email: email } },
    });
    if (await nameAlreadyUsed(name)) return { error: DUPLICATE_NAME_MESSAGE };
    let { data, error } = await signUp(email);
    for (let attempt = 0; attempt < 3 && error && isEmailTakenError(error.message); attempt++) {
      ({ data, error } = await signUp(siblingLoginEmail(email)));
    }
    if (error) return { error: isDuplicateNameError(error.message) ? DUPLICATE_NAME_MESSAGE : error.message };

    const newId = data.user?.id;
    if (newId && details) {
      // Best-effort: the account exists and the pupil is signed in
      // either way, so a failure here must not read as "sign-up
      // failed". It surfaces as a console warning and the admin can
      // fill the gaps from the pupil's profile screen.
      const { error: detailsError } = await supabase.from('profiles').update({
        sex: details.sex || null,
        date_of_birth: details.dateOfBirth || null,
        home_address: details.homeAddress || null,
        nationality: details.nationality || null,
        state_of_origin: details.stateOfOrigin || null,
        lga: details.lga || null,
        religion: details.religion || null,
        blood_group: details.bloodGroup || null,
        genotype: details.genotype || null,
        health_notes: details.healthNotes || null,
        father_name: details.fatherName || null,
        father_occupation: details.fatherOccupation || null,
        father_phone: details.fatherPhone || null,
        mother_name: details.motherName || null,
        mother_occupation: details.motherOccupation || null,
        mother_phone: details.motherPhone || null,
        pickup_person: details.pickupPerson || null,
        pickup_phone: details.pickupPhone || null,
      }).eq('id', newId);
      if (detailsError) console.error('registerStudent: saving pupil details failed', detailsError);
    }

    if (photo) {
      const { error: photoError } = await uploadAvatarFor(newId, photo);
      if (photoError) console.error('registerStudent: photo upload failed', photoError);
    }

    return { error: null };
  };

  const registerStaff = async (name: string, email: string, password: string) => {
    // Always lands as 'teacher_pending' -- an admin must approve before
    // it becomes a real 'teacher' account. See approveTeacher().
    if (await nameAlreadyUsed(name)) return { error: DUPLICATE_NAME_MESSAGE };
    const { error } = await supabase.auth.signUp({
      email, password,
      options: { data: { name, role: 'teacher' } },
    });
    if (error && isDuplicateNameError(error.message)) return { error: DUPLICATE_NAME_MESSAGE };
    return { error: error?.message ?? null };
  };

  const requestPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error: error?.message ?? null };
  };

  const verifyRecoveryOtp = async (email: string, token: string) => {
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' });
    return { error: error?.message ?? null };
  };

  // Used by "Choose your own password" and the reset-password page. Once
  // the new password is saved, the "must change password" flag is
  // cleared (patch_37) and the profile reloaded, so the portal opens up.
  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { error: error.message };
    const { error: flagError } = await supabase.rpc('password_changed');
    if (flagError) console.error('updatePassword: clearing must_change_password failed', flagError);
    const userId = session?.user.id;
    if (userId) await refreshCurrentProfile(userId);
    return { error: null };
  };

  // Creates the account directly and returns it usable right away -- no
  // invite email, no verification step. The server generates a temporary
  // password and hands it back once so the admin can share it; it's never
  // stored or shown again after this call (the admin can always issue a
  // new one later via adminSetPassword).
  const createUser = async (name: string, email: string, role: 'student' | 'teacher', grade?: string) => {
    // The Edge Function occasionally 502s on a cold start: the account
    // isn't created, and the admin sees a generic failure that goes
    // away if they refresh and try again. Retry that once ourselves --
    // but only for a transient server/network failure, never for a
    // real answer like "this email is already registered", which would
    // just fail again identically.
    if (await nameAlreadyUsed(name)) return { error: DUPLICATE_NAME_MESSAGE };
    let data, error;
    for (let attempt = 0; attempt < 2; attempt++) {
      ({ data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'create', name, email, role, grade },
      }));
      if (!error || !(await isTransientFunctionError(error))) break;
      await new Promise((r) => setTimeout(r, 800));
    }
    if (error) return { error: await describeFunctionError(error) };
    if (data?.error) return { error: friendlyCreateUserError(data.error as string, email) };
    await refreshProfiles();
    return { error: null, password: data?.password as string | undefined, userId: data?.id as string | undefined };
  };

  // Sets a user's password directly, no reset email involved -- for
  // when the admin needs to get someone back into their account on
  // the spot (e.g. they've lost access to the email on file).
  const adminSetPassword = async (userId: string, newPassword: string) => {
    const { data, error } = await supabase.functions.invoke('admin-create-user', {
      body: { action: 'set_password', userId, newPassword },
    });
    if (error) return { error: await describeFunctionError(error) };
    if (data?.error) return { error: data.error as string };
    return { error: null };
  };

  const updateUser = async (id: string, data: Partial<User>) => {
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.phone !== undefined) patch.phone = data.phone;
    if (data.location !== undefined) patch.location = data.location;
    if (data.grade !== undefined) patch.grade = data.grade;
    if (data.assignedClass !== undefined) patch.assigned_class = data.assignedClass;
    if (data.status !== undefined) patch.status = data.status;
    if (data.role !== undefined) patch.role = data.role;
    // Pupil bio + guardian details (patch_22). Empty strings are stored
    // as NULL so a cleared field reads back as "not provided" rather
    // than as a blank that looks filled in.
    const BIO_COLUMNS: [keyof User, string][] = [
      ['sex', 'sex'], ['dateOfBirth', 'date_of_birth'], ['homeAddress', 'home_address'],
      ['nationality', 'nationality'], ['stateOfOrigin', 'state_of_origin'], ['lga', 'lga'],
      ['religion', 'religion'], ['bloodGroup', 'blood_group'], ['genotype', 'genotype'],
      ['healthNotes', 'health_notes'],
      ['fatherName', 'father_name'], ['fatherOccupation', 'father_occupation'], ['fatherPhone', 'father_phone'],
      ['motherName', 'mother_name'], ['motherOccupation', 'mother_occupation'], ['motherPhone', 'mother_phone'],
      ['pickupPerson', 'pickup_person'], ['pickupPhone', 'pickup_phone'],
    ];
    for (const [key, column] of BIO_COLUMNS) {
      if (data[key] !== undefined) patch[column] = (data[key] as string) || null;
    }
    if (data.avatarUrl !== undefined) patch.avatar_url = data.avatarUrl;

    // .select() forces Postgres to hand back the rows it actually
    // touched. Without it, a row-level-security policy that silently
    // matches zero rows looks identical to a real success -- no error,
    // just nothing written -- which is exactly the "says Saved but the
    // change reverts on next login" bug this guards against.
    const { data: updated, error } = await supabase.from('profiles').update(patch).eq('id', id).select('id');
    if (error) { console.error('updateUser failed', error); return { error: error.message }; }
    if (!updated || updated.length === 0) {
      return { error: 'The save was blocked by a permissions rule and nothing was changed. Contact the developer to check the profiles update policy.' };
    }

    if (session?.user.id === id) await refreshCurrentProfile(id);
    await refreshProfiles();
    return { error: null };
  };

  // Shared by uploadAvatar (the signed-in user's own photo) and the
  // sign-up form, which uploads the child's photo for the account it
  // has just created.
  const uploadAvatarFor = async (userId: string | undefined, file: File) => {
    if (!userId) return { error: 'No account to attach the photo to' };
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `${userId}/avatar.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true });
    if (uploadError) return { error: uploadError.message };

    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    const publicUrl = `${data.publicUrl}?v=${Date.now()}`;

    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId);
    if (dbError) return { error: dbError.message };

    await refreshCurrentProfile(userId);
    await refreshProfiles();
    return { error: null };
  };

  const uploadAvatar = async (file: File) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const userId = session.user.id;
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `${userId}/avatar.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true });
    if (uploadError) return { error: uploadError.message };

    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    // Cache-bust so the new image shows immediately instead of a stale
    // cached copy at the same URL.
    const publicUrl = `${data.publicUrl}?v=${Date.now()}`;

    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId);
    if (dbError) return { error: dbError.message };

    await refreshCurrentProfile(userId);
    await refreshProfiles();
    return { error: null };
  };

  // The office can set or clear anyone's photo (pupils who have none, or
  // whose picture is being taken at school). Admin only -- storage RLS
  // (patch_38) and the profiles update policy both enforce it too.
  const adminUploadAvatar = async (userId: string, file: File) => {
    if (currentUser?.role !== 'admin') return { error: 'Only the office can change another person\'s photo.' };
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `${userId}/avatar.${ext}`;
    const { error: uploadError } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
    if (uploadError) return { error: uploadError.message };
    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    const publicUrl = `${data.publicUrl}?v=${Date.now()}`;
    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId);
    if (dbError) return { error: dbError.message };
    // Refresh the lists only -- never the signed-in profile, which is the admin.
    await refreshProfiles();
    return { error: null };
  };

  const adminRemoveAvatar = async (userId: string) => {
    if (currentUser?.role !== 'admin') return { error: 'Only the office can change another person\'s photo.' };
    const { data: files } = await supabase.storage.from('avatars').list(userId);
    if (files && files.length > 0) {
      await supabase.storage.from('avatars').remove(files.map(f => `${userId}/${f.name}`));
    }
    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId);
    if (dbError) return { error: dbError.message };
    await refreshProfiles();
    return { error: null };
  };

  const removeAvatar = async () => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const userId = session.user.id;

    const { data: files } = await supabase.storage.from('avatars').list(userId);
    if (files && files.length > 0) {
      await supabase.storage.from('avatars').remove(files.map(f => `${userId}/${f.name}`));
    }

    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId);
    if (dbError) return { error: dbError.message };

    await refreshCurrentProfile(userId);
    await refreshProfiles();
    return { error: null };
  };

  // Runs through the edge function (service_role only) because deleting
  // just the profiles row left the auth.users login behind forever --
  // Supabase enforces unique emails there, so every "deleted" test
  // account permanently squatted on its email and a new account with
  // that same address would fail as "already registered" even though
  // nothing showed up in the portal anymore. Deleting the auth user
  // cascades to the profile (and everything hung off it) in one step.
  const deleteUser = async (id: string) => {
    const { data, error } = await supabase.functions.invoke('admin-create-user', {
      body: { action: 'delete_user', userId: id },
    });
    if (error) { const message = await describeFunctionError(error); console.error('deleteUser failed', message); return { error: message }; }
    if (data?.error) { console.error('deleteUser failed', data.error); return { error: data.error as string }; }
    await refreshProfiles();
    return { error: null };
  };

  const approveTeacher = async (id: string) => {
    await updateUser(id, { role: 'teacher' });
  };

  // Goes through promote_student() -- see supabase/patch_30.sql. The
  // browser used to write profiles.grade directly, which RLS refused
  // (a teacher may only write rows that stay in their own class), so
  // every promotion silently did nothing. The server also decides the
  // next class, archives the term's results and handles graduation, so
  // all of it is one transaction that can actually report a failure.
  const promoteStudent = async (id: string) => {
    const { data, error } = await supabase.rpc('promote_student', { p_student_id: id });
    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    await refreshProfiles();
    return {
      error: null,
      previousClass: row?.previous_class as string | undefined,
      newClass: row?.new_class as string | undefined,
      graduated: Boolean(row?.graduated),
    };
  };

  const addResult = async (studentId: string, result: NewResultInput) => {
    const score = result.ca1 + result.ca2 + result.exam;
    const { grade } = gradeFromScore(score);
    const { error } = await supabase.from('results').insert({
      student_id: studentId,
      subject: result.subject,
      score,
      grade,
      term: result.term,
      session: result.session,
      ca1: result.ca1,
      ca2: result.ca2,
      exam: result.exam,
    });
    if (error) { console.error('addResult failed', error); return; }
    if (session?.user.id === studentId) await refreshCurrentProfile(studentId);
    await refreshProfiles();
  };

  // Save a whole subject-score grid for one pupil in one term/session.
  // Replaces that pupil's rows for exactly the subjects passed in (so
  // re-saving the grid can't create duplicates even though `results`
  // has no unique key on databases without patch_21), then inserts the
  // rows that actually have marks. Totals + grades are computed here so
  // the sheet "adds up like a spreadsheet" with no extra entry step.
  const saveSubjectResults = async (
    studentId: string,
    term: Result['term'],
    sessionValue: string,
    rows: { subject: string; ca1: number; ca2: number; exam: number }[],
    opts?: { skipLimits?: boolean },
  ): Promise<{ error: string | null }> => {
    const subjects = rows.map((r) => r.subject).filter(Boolean);
    if (subjects.length === 0) return { error: null };

    const outOfRange = opts?.skipLimits ? undefined : rows.find((r) =>
      (r.ca1 || 0) < 0 || (r.ca1 || 0) > 20 || (r.ca2 || 0) < 0 || (r.ca2 || 0) > 20 || (r.exam || 0) < 0 || (r.exam || 0) > 60);
    if (outOfRange) return { error: `Marks for ${outOfRange.subject} are out of range (CA is out of 20, exam out of 60).` };

    const { error: delError } = await supabase.from('results').delete()
      .eq('student_id', studentId).eq('term', term).eq('session', sessionValue)
      .in('subject', subjects);
    if (delError) return { error: delError.message };

    const payload = rows
      .filter((r) => r.subject && ((r.ca1 || 0) > 0 || (r.ca2 || 0) > 0 || (r.exam || 0) > 0))
      .map((r) => {
        const ca1 = r.ca1 || 0, ca2 = r.ca2 || 0, exam = r.exam || 0;
        // results.score is an int column bounded 0-100 -- round the sum
        // and clamp so a typo in one field can't fail the whole save
        // with a raw check-constraint error.
        const score = Math.min(100, Math.max(0, Math.round(ca1 + ca2 + exam)));
        return {
          student_id: studentId, subject: r.subject, term, session: sessionValue,
          ca1, ca2, exam, score, grade: gradeFromScore(score).grade,
        };
      });

    if (payload.length > 0) {
      const { error: insError } = await supabase.from('results').insert(payload);
      if (insError) return { error: insError.message };
    }
    if (session?.user.id === studentId) await refreshCurrentProfile(studentId);
    await refreshProfiles();
    return { error: null };
  };

  // Makes a batch of draft results live on pupils' report cards at
  // once -- the "Publish Results" button. Every save through
  // saveSubjectResults lands as a draft (published = false by default
  // in the database) that only the teacher/admin can see; nothing
  // reaches a pupil's own report card until this flips it to true.
  // Scoped to rows that are still drafts, for the subjects and pupils
  // passed in, so a sub-teacher publishing only touches their own
  // subjects and a re-save after publishing needs its own publish.
  // RLS still enforces that a teacher can only update their own
  // class's rows, same as insert/delete.
  const publishResults = async (
    studentIds: string[],
    subjects: string[],
    term: Result['term'],
    sessionValue: string,
  ): Promise<{ error: string | null }> => {
    if (studentIds.length === 0 || subjects.length === 0) return { error: null };
    const { error } = await supabase.from('results')
      .update({ published: true })
      .in('student_id', studentIds)
      .in('subject', subjects)
      .eq('term', term)
      .eq('session', sessionValue)
      .eq('published', false);
    if (error) return { error: error.message };
    await refreshProfiles();
    return { error: null };
  };

  // Pupils who have registered but haven't been placed in a class yet.
  // Goes through an RPC because RLS deliberately hides them from
  // teachers -- the "students in their class" policy matches on grade,
  // and an unplaced pupil hasn't got one.
  const getUnassignedStudents = async (): Promise<Pick<User, 'id' | 'displayId' | 'name' | 'email' | 'createdAt'>[]> => {
    const { data, error } = await supabase.rpc('list_unassigned_students');
    if (error) {
      if (!/list_unassigned_students|does not exist|schema cache/i.test(error.message)) {
        console.error('getUnassignedStudents failed', error);
      }
      return [];
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.id, displayId: r.display_id, name: r.name, email: r.email ?? '', createdAt: r.created_at,
    }));
  };

  const assignStudentToClass = async (studentId: string, className: string) => {
    const { error } = await supabase.rpc('assign_student_to_class', {
      p_student_id: studentId, p_class: className,
    });
    if (error) return { error: error.message };
    await refreshProfiles();
    return { error: null };
  };

  // Records which admission application a pupil came from, so their
  // details can always be re-imported even if the copy-on-admit failed.
  const linkProfileToApplication = async (studentId: string, applicationId: string) => {
    const { error } = await supabase.from('profiles')
      .update({ admission_application_id: applicationId }).eq('id', studentId);
    if (error) console.error('linkProfileToApplication failed', error);
  };

  // Pull a pupil's bio/guardian details off their admission application
  // onto their profile.
  //
  // Anyone admitted before the admit step started copying these across
  // has a profile full of blanks while the data sits intact in
  // admission_applications. This recovers it on demand, matching first
  // on an explicit link and then on email. It only ever fills a field
  // that is currently empty, so it can't clobber something the office
  // has since typed in by hand, and it's safe to run twice.
  const importAdmissionDetails = async (studentId: string): Promise<{ error: string | null; filled?: number }> => {
    const student = students.find((s) => s.id === studentId);
    if (!student) return { error: 'Pupil not found.' };

    let query = supabase.from('admission_applications').select('*');
    query = student.admissionApplicationId
      ? query.eq('id', student.admissionApplicationId)
      : query.ilike('email', student.email ?? '');

    const { data, error } = await query.order('created_at', { ascending: false }).limit(1);
    if (error) return { error: error.message };
    const app = (data ?? [])[0];
    if (!app) return { error: 'No admission application matches this pupil (looked for one with the same email address).' };

    const health = [app.health_challenge, app.health_challenge_details].filter((v) => v && String(v).trim()).join(' — ');
    const candidates: Partial<User> = {
      sex: app.sex ?? undefined,
      dateOfBirth: app.date_of_birth ?? undefined,
      homeAddress: app.home_address ?? undefined,
      nationality: app.nationality ?? undefined,
      stateOfOrigin: app.state_of_origin ?? undefined,
      lga: app.lga ?? undefined,
      religion: app.religion ?? undefined,
      bloodGroup: app.blood_group ?? undefined,
      genotype: app.genotype ?? undefined,
      healthNotes: health || undefined,
      fatherName: app.father_name ?? undefined,
      fatherOccupation: app.father_occupation ?? undefined,
      fatherPhone: app.father_phone ?? undefined,
      motherName: app.mother_name ?? undefined,
      motherOccupation: app.mother_occupation ?? undefined,
      motherPhone: app.mother_phone ?? undefined,
      pickupPerson: app.pickup_person ?? undefined,
      pickupPhone: app.pickup_phone ?? undefined,
      phone: student.phone || app.father_phone || app.mother_phone || app.pickup_phone || undefined,
    };

    const patch: Partial<User> = {};
    let filled = 0;
    for (const [key, value] of Object.entries(candidates) as [keyof User, string | undefined][]) {
      const existing = student[key] as string | undefined;
      if (!existing?.trim() && value?.trim()) {
        (patch as Record<string, string>)[key] = value.trim();
        filled += 1;
      }
    }

    const { error: linkError } = await supabase.from('profiles')
      .update({ admission_application_id: app.id }).eq('id', studentId);
    if (linkError) console.error('importAdmissionDetails: linking the application failed', linkError);

    if (filled === 0) { await refreshProfiles(); return { error: null, filled: 0 }; }

    const { error: saveError } = await updateUser(studentId, patch);
    if (saveError) return { error: saveError };
    return { error: null, filled };
  };

  const REPORT_CARD_COLUMNS = 'term_ends, next_term_begins, remark, headmaster_comment, class_teacher_comment, headmaster_signature, class_teacher_signature, comm_oral_rating, creativity_rating, drawing_painting_rating, music_rating, sports_rating, honesty_rating, punctuality_rating, attentiveness_rating, politeness_rating, obedience_rating, independence_rating, social_rating';

  const getReportCard = async (studentId: string, term: Result['term'], session: string): Promise<ReportCardData | null> => {
    const { data, error } = await supabase
      .from('report_cards')
      .select(REPORT_CARD_COLUMNS)
      .eq('student_id', studentId).eq('term', term).eq('session', session)
      .maybeSingle();
    if (error || !data) return null;
    return {
      termEnds: data.term_ends ?? undefined,
      nextTermBegins: data.next_term_begins ?? undefined,
      remark: data.remark ?? undefined,
      headmasterComment: data.headmaster_comment ?? undefined,
      classTeacherComment: data.class_teacher_comment ?? undefined,
      headmasterSignature: data.headmaster_signature ?? undefined,
      classTeacherSignature: data.class_teacher_signature ?? undefined,
      commOralRating: data.comm_oral_rating ?? undefined,
      creativityRating: data.creativity_rating ?? undefined,
      drawingPaintingRating: data.drawing_painting_rating ?? undefined,
      musicRating: data.music_rating ?? undefined,
      sportsRating: data.sports_rating ?? undefined,
      honestyRating: data.honesty_rating ?? undefined,
      punctualityRating: data.punctuality_rating ?? undefined,
      attentivenessRating: data.attentiveness_rating ?? undefined,
      politenessRating: data.politeness_rating ?? undefined,
      obedienceRating: data.obedience_rating ?? undefined,
      independenceRating: data.independence_rating ?? undefined,
      socialRating: data.social_rating ?? undefined,
    };
  };

  const upsertReportCard = async (studentId: string, term: Result['term'], session: string, data: ReportCardData) => {
    const { error } = await supabase.from('report_cards').upsert({
      student_id: studentId,
      term,
      session,
      term_ends: data.termEnds || null,
      next_term_begins: data.nextTermBegins || null,
      remark: data.remark || null,
      headmaster_comment: data.headmasterComment || null,
      class_teacher_comment: data.classTeacherComment || null,
      headmaster_signature: data.headmasterSignature || null,
      class_teacher_signature: data.classTeacherSignature || null,
      comm_oral_rating: data.commOralRating || null,
      creativity_rating: data.creativityRating || null,
      drawing_painting_rating: data.drawingPaintingRating || null,
      music_rating: data.musicRating || null,
      sports_rating: data.sportsRating || null,
      honesty_rating: data.honestyRating || null,
      punctuality_rating: data.punctualityRating || null,
      attentiveness_rating: data.attentivenessRating || null,
      politeness_rating: data.politenessRating || null,
      obedience_rating: data.obedienceRating || null,
      independence_rating: data.independenceRating || null,
      social_rating: data.socialRating || null,
    }, { onConflict: 'student_id,term,session' });
    if (error) console.error('upsertReportCard failed', error);
  };

  const getSubjectStats = async (studentId: string, subject: string, term: Result['term'], session: string): Promise<SubjectStats | null> => {
    const { data, error } = await supabase.rpc('subject_class_stats', {
      p_student_id: studentId, p_subject: subject, p_term_value: term, p_session: session,
    }).maybeSingle();
    if (error || !data) return null;
    // No generated Database types are wired into the supabase-js client,
    // so .rpc() rows come back as `{}` -- cast to the shape the SQL
    // function actually returns.
    const row = data as { lowest: number; average: number; highest: number; class_position: number | null; total_in_class: number };
    return {
      lowest: Number(row.lowest ?? 0),
      average: Number(row.average ?? 0),
      highest: Number(row.highest ?? 0),
      classPosition: row.class_position != null ? Number(row.class_position) : null,
      totalInClass: Number(row.total_in_class ?? 0),
    };
  };

  const updateSubjects = async (className: string, subjects: string[]) => {
    const { error } = await supabase.from('class_subjects').upsert({ class_name: className, subjects });
    if (error) { console.error('updateSubjects failed', error); return; }
    await refreshSubjects();
  };

  const updateTimetable = async (className: string, entries: TimetableEntry[]) => {
    await supabase.from('timetable_entries').delete().eq('class_name', className);
    if (entries.length > 0) {
      await supabase.from('timetable_entries').insert(
        entries.map(e => ({ class_name: className, day: e.day, time: e.time, subject: e.subject, teacher: e.teacher }))
      );
    }
    await refreshTimetables();
  };

  // Saves one question (new or existing) and its answer key if it is
  // multiple choice. The key goes in its own teacher-only table.
  const saveAssignmentQuestion = async (assignmentId: string, index: number, q: EditAssignmentQuestionInput): Promise<{ error: string | null }> => {
    const objective = q.type === 'objective';
    const row = {
      assignment_id: assignmentId, order_index: index, prompt: q.prompt.trim(),
      answer_mode: objective ? 'none' : q.answerMode, line_count: q.lineCount,
      qtype: objective ? 'objective' : 'written',
      options: objective ? (q.options ?? []) : null,
    };
    let questionId = q.id;
    if (questionId) {
      const { error } = await supabase.from('assignment_questions').update(row).eq('id', questionId);
      if (error) return { error: error.message };
    } else {
      const { data, error } = await supabase.from('assignment_questions').insert(row).select('id').single();
      if (error || !data) return { error: error?.message ?? 'Could not save the question' };
      questionId = data.id as string;
    }
    if (objective && q.correctOption) {
      const { error } = await supabase.from('assignment_question_keys').upsert({ question_id: questionId, correct_option: q.correctOption });
      if (error) return { error: error.message };
    } else {
      await supabase.from('assignment_question_keys').delete().eq('question_id', questionId);
    }
    return { error: null };
  };

  const getAssignmentKeys = async (assignmentId: string): Promise<Record<string, string>> => {
    const { data, error } = await supabase.from('assignment_question_keys')
      .select('question_id, correct_option, assignment_questions!inner(assignment_id)')
      .eq('assignment_questions.assignment_id', assignmentId);
    if (error) { console.error('getAssignmentKeys failed', error); return {}; }
    return Object.fromEntries((data ?? []).map((r) => [r.question_id as string, r.correct_option as string]));
  };

  const createAssignment = async (input: NewAssignmentInput, file: File | null) => {
    if (!currentUser?.assignedClass) return { error: 'No class assigned to your account.' };

    const { data: inserted, error: insertError } = await supabase.from('assignments').insert({
      class_name: currentUser.assignedClass,
      subject: input.subject,
      title: input.title,
      description: input.description || null,
      due_date: input.dueDate || null,
      created_by: currentUser.id,
      is_open: input.publish !== false,
    }).select().single();
    if (insertError || !inserted) return { error: insertError?.message ?? 'Failed to create assignment' };

    const qs = (input.questions ?? []).filter((q) => q.prompt.trim());
    for (let i = 0; i < qs.length; i++) {
      const { error: qError } = await saveAssignmentQuestion(inserted.id, i, qs[i]);
      if (qError) { await refreshAssignments(); return { error: `Assignment saved, but a question could not be saved: ${qError}` }; }
    }

    if (file) {
      const path = `${inserted.id}/brief/${file.name}`;
      const { error: uploadError } = await supabase.storage.from('assignment-files').upload(path, file, { upsert: true });
      if (uploadError) return { error: `Assignment created, but the attachment failed to upload: ${uploadError.message}` };
      await supabase.from('assignments').update({ attachment_path: path, attachment_name: file.name }).eq('id', inserted.id);
    }

    await refreshAssignments();
    return { error: null };
  };

  const deleteAssignment = async (id: string) => {
    const { error } = await supabase.from('assignments').delete().eq('id', id);
    if (error) { console.error('deleteAssignment failed', error); return; }
    await refreshAssignments();
  };

  const submitAssignment = async (assignmentId: string, file: File) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const studentId = session.user.id;

    // Phone file names often carry spaces, brackets or emoji that the
    // storage service refuses as a key ("Invalid key"). The pupil still
    // sees their own file name; only the stored path is cleaned.
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'work';
    const path = `${assignmentId}/submissions/${studentId}/${Date.now()}-${safeName}`;

    // Upload FIRST. If the connection drops mid-upload (common on a phone),
    // the pupil keeps the submission they already had instead of losing it.
    const { error: uploadError } = await supabase.storage.from('assignment-files').upload(path, file, { upsert: true });
    if (uploadError) return { error: uploadError.message };

    // Resubmitting: clear out any prior (ungraded) submission -- RLS only
    // allows this delete while grade is still null, so a graded submission
    // simply won't be removed and the insert below will fail on the unique
    // constraint, surfacing as an error.
    await supabase.from('assignment_submissions').delete().eq('assignment_id', assignmentId).eq('student_id', studentId);

    const { error: insertError } = await supabase.from('assignment_submissions').insert({
      assignment_id: assignmentId,
      student_id: studentId,
      file_path: path,
      file_name: file.name,
    });
    if (insertError) {
      const message = insertError.code === '23505'
        ? 'This assignment has already been graded and can no longer be resubmitted.'
        : insertError.message;
      return { error: message };
    }

    await refreshMySubmissions();
    return { error: null };
  };

  // Closing hides it from pupils; re-publishing brings it back (and
  // notifies them again). Questions and answers are kept either way.
  const setAssignmentOpen = async (id: string, open: boolean) => {
    const { error } = await supabase.from('assignments').update({ is_open: open }).eq('id', id);
    if (error) return { error: error.message };
    await refreshAssignments();
    return { error: null };
  };

  const getAssignmentQuestions = async (assignmentId: string): Promise<AssignmentQuestion[]> => {
    const { data, error } = await supabase.from('assignment_questions').select('*').eq('assignment_id', assignmentId).order('order_index');
    if (error) { console.error('getAssignmentQuestions failed', error); return []; }
    return (data ?? []).map(mapAssignmentQuestionRow);
  };

  const getMyAnswers = async (assignmentId: string): Promise<Record<string, string>> => {
    if (!session?.user.id) return {};
    const { data, error } = await supabase.from('assignment_answers').select('question_id, answer_text')
      .eq('assignment_id', assignmentId).eq('student_id', session.user.id);
    if (error) { console.error('getMyAnswers failed', error); return {}; }
    return Object.fromEntries((data ?? []).map((r) => [r.question_id as string, r.answer_text as string]));
  };

  const saveMyAnswer = async (assignmentId: string, questionId: string, text: string) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const { error } = await supabase.from('assignment_answers').upsert({
      assignment_id: assignmentId, question_id: questionId, student_id: session.user.id,
      answer_text: text, updated_at: new Date().toISOString(),
    }, { onConflict: 'question_id,student_id' });
    return { error: error?.message ?? null };
  };

  const getAnswersForAssignment = async (assignmentId: string): Promise<AssignmentAnswerRow[]> => {
    const { data, error } = await supabase.from('assignment_answers')
      .select('question_id, student_id, answer_text, updated_at, profiles(name, display_id)')
      .eq('assignment_id', assignmentId);
    if (error) { console.error('getAnswersForAssignment failed', error); return []; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({
      questionId: r.question_id, studentId: r.student_id,
      studentName: r.profiles?.name ?? undefined, studentDisplayId: r.profiles?.display_id ?? undefined,
      answerText: r.answer_text, updatedAt: r.updated_at,
    }));
  };

  // Teacher edits an assignment after posting (e.g. a new due date). Questions
  // with an id are updated, new ones added, and any not listed any more are
  // removed (along with pupils' answers to them).
  const updateAssignment = async (
    id: string,
    input: { subject: string; title: string; description?: string; dueDate?: string; publish?: boolean },
    questions: EditAssignmentQuestionInput[],
    file: File | null,
  ) => {
    const patch: Record<string, unknown> = {
      subject: input.subject, title: input.title,
      description: input.description || null, due_date: input.dueDate || null,
    };
    if (input.publish !== undefined) patch.is_open = input.publish;
    if (file) {
      const path = `${id}/brief/${file.name}`;
      const { error: uploadError } = await supabase.storage.from('assignment-files').upload(path, file, { upsert: true });
      if (uploadError) return { error: `The attachment failed to upload: ${uploadError.message}` };
      patch.attachment_path = path;
      patch.attachment_name = file.name;
    }
    const { error } = await supabase.from('assignments').update(patch).eq('id', id);
    if (error) return { error: error.message };

    const { data: existing, error: loadError } = await supabase.from('assignment_questions').select('id').eq('assignment_id', id);
    if (loadError) return { error: loadError.message };
    const keep = questions.filter((q) => q.prompt.trim());
    const keepIds = new Set(keep.filter((q) => q.id).map((q) => q.id as string));
    const removeIds = (existing ?? []).map((r) => r.id as string).filter((qid) => !keepIds.has(qid));
    if (removeIds.length > 0) {
      const { error: delError } = await supabase.from('assignment_questions').delete().in('id', removeIds);
      if (delError) return { error: delError.message };
    }
    for (let i = 0; i < keep.length; i++) {
      const { error: qError } = await saveAssignmentQuestion(id, i, keep[i]);
      if (qError) return { error: qError };
    }
    await refreshAssignments();
    return { error: null };
  };

  // Read receipt: stamped the first time a pupil opens an assignment.
  const recordAssignmentView = async (assignmentId: string) => {
    if (!session?.user.id) return;
    const now = new Date().toISOString();
    const { error } = await supabase.from('assignment_views').upsert(
      { assignment_id: assignmentId, student_id: session.user.id, last_viewed_at: now },
      { onConflict: 'assignment_id,student_id', ignoreDuplicates: false },
    );
    if (error) console.error('recordAssignmentView failed', error);
  };

  const getAssignmentViews = async (assignmentId: string): Promise<AssignmentView[]> => {
    const { data, error } = await supabase.from('assignment_views')
      .select('student_id, first_viewed_at, profiles(name, display_id)').eq('assignment_id', assignmentId);
    if (error) { console.error('getAssignmentViews failed', error); return []; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({
      studentId: r.student_id, firstViewedAt: r.first_viewed_at,
      studentName: r.profiles?.name ?? undefined, studentDisplayId: r.profiles?.display_id ?? undefined,
    }));
  };

  const getAssignmentViewCounts = async (): Promise<Record<string, number>> => {
    const { data, error } = await supabase.from('assignment_views').select('assignment_id');
    if (error) { console.error('getAssignmentViewCounts failed', error); return {}; }
    const counts: Record<string, number> = {};
    (data ?? []).forEach((r) => { counts[r.assignment_id as string] = (counts[r.assignment_id as string] ?? 0) + 1; });
    return counts;
  };

  const getClassSeen = async (className: string): Promise<ClassSeenRow[]> => {
    const { data, error } = await supabase.rpc('class_message_seen', { p_class: className });
    if (error) { console.error('getClassSeen failed', error); return []; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({ userId: r.user_id, userName: r.user_name, lastReadAt: r.last_read_at }));
  };

  const getSubmissionsForAssignment = async (assignmentId: string): Promise<AssignmentSubmission[]> => {
    const { data, error } = await supabase
      .from('assignment_submissions')
      .select('*, profiles(name, display_id)')
      .eq('assignment_id', assignmentId)
      .order('submitted_at', { ascending: false });
    if (error) { console.error('getSubmissionsForAssignment failed', error); return []; }
    return (data ?? []).map(mapSubmissionRow);
  };

  const gradeSubmission = async (submissionId: string, grade: string, feedback: string) => {
    const { error } = await supabase.from('assignment_submissions').update({ grade, feedback }).eq('id', submissionId);
    return { error: error?.message ?? null };
  };

  const getAssignmentFileUrl = async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage.from('assignment-files').createSignedUrl(path, 3600);
    if (error || !data) { console.error('getAssignmentFileUrl failed', error); return null; }
    return data.signedUrl;
  };

  // Notifications are addressed, never broadcast by accident.
  //
  // This used to insert a row with no recipient into a table every
  // signed-in user could read, so a teacher saving a report card put
  // "Report Card Updated" into every pupil's notification box. Callers
  // now say who a notification is for: `recipientId` for one person, or
  // `audience` for a deliberate announcement. Anything that is really
  // just a "your change saved" confirmation should not be a
  // notification at all -- show it in the page.
  const addNotification = async (
    notif: Omit<Notification, 'id' | 'date' | 'imageUrl' | 'popupUntil'> & {
      recipientId?: string; audience?: Notification['audience']; imageUrl?: string; popupDays?: number;
    }
  ) => {
    const popupUntil = notif.popupDays && notif.popupDays > 0
      ? new Date(Date.now() + notif.popupDays * 86_400_000).toISOString()
      : null;
    const { error } = await supabase.from('notifications').insert({
      image_url: notif.imageUrl ?? null,
      popup_until: popupUntil,
      title: notif.title,
      message: notif.message,
      type: notif.type,
      recipient_id: notif.recipientId ?? null,
      audience: notif.recipientId ? 'direct' : (notif.audience ?? 'all'),
      created_by: currentUser?.id ?? null,
    });
    if (error) { console.error('addNotification failed', error); return { error: error.message }; }
    await refreshNotifications();
    return { error: null };
  };

  // Poster / flyer for an announcement. Public bucket (patch_38): the
  // image has to load for every pupil and parent without a signed link.
  const uploadAnnouncementImage = async (file: File) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${session.user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('announcement-images').upload(path, file, { upsert: false });
    if (error) return { error: error.message };
    const { data } = supabase.storage.from('announcement-images').getPublicUrl(path);
    return { error: null, url: data.publicUrl };
  };

  // Notices a person should see: addressed to them, or a broadcast.
  // Other people's personal notices ("Welcome to Grade 2", "Report card
  // updated") are filtered out here as well as in the database, so they
  // never show up in an admin's or teacher's list.
  const notifications = useMemo(
    () => rawNotifications.filter((n) => !n.recipientId || n.recipientId === currentUser?.id),
    [rawNotifications, currentUser?.id],
  );

  // Unread private messages: drives the login pop-up, the header badge
  // and the Messages menu badge. Refreshed live when a message arrives.
  const unreadClass = currentUser?.role === 'student' ? currentUser.grade : currentUser?.role === 'teacher' ? currentUser.assignedClass : undefined;
  // Every private chat I am in, newest first, boiled down to one summary per
  // person. The chat list sorts on this, so a new message jumps to the top.
  const refreshDmSummaries = useCallback(async () => {
    const uid = session?.user.id;
    if (!uid) { setDmSummaries({}); return; }
    const { data, error } = await supabase.from('direct_messages')
      .select('sender_id, recipient_id, content, created_at, read_at')
      .or(`sender_id.eq.${uid},recipient_id.eq.${uid}`)
      .order('created_at', { ascending: false })
      .limit(600);
    if (error) { console.error('refreshDmSummaries failed', error); return; }
    const out: Record<string, DmSummary> = {};
    (data ?? []).forEach((m) => {
      const mine = m.sender_id === uid;
      const other = (mine ? m.recipient_id : m.sender_id) as string;
      const row = out[other] ?? { lastAt: m.created_at as string, lastText: m.content as string, lastMine: mine, unread: 0 };
      if (!mine && !m.read_at) row.unread += 1;
      out[other] = row;
    });
    setDmSummaries(out);
  }, [session?.user.id]);

  const refreshUnreadMessages = useCallback(async () => {
    const uid = session?.user.id;
    if (!uid) { setUnreadMessageCount(0); setUnreadTarget(null); setDmUnread(0); setGroupUnread(0); return; }
    void refreshDmSummaries();
    const { count, error } = await supabase.from('direct_messages')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', uid).is('read_at', null);
    let total = error ? null : (count ?? 0);
    let target: UnreadTarget = null;
    const dmOnly = total ?? 0;
    let groupOnly = 0;
    if (total && total > 0) {
      const { data: latest } = await supabase.from('direct_messages').select('sender_id')
        .eq('recipient_id', uid).is('read_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (latest?.sender_id) target = { kind: 'dm', senderId: latest.sender_id as string };
    }
    // Plus new posts in the pupil's / teacher's own class group.
    const myClass = unreadClass;
    if (total !== null && myClass) {
      const { data: read } = await supabase.from('class_chat_reads').select('last_read_at')
        .eq('user_id', uid).eq('class_name', myClass).maybeSingle();
      let q = supabase.from('class_messages').select('id', { count: 'exact', head: true })
        .eq('class_name', myClass).neq('sender_id', uid);
      if (read?.last_read_at) q = q.gt('created_at', read.last_read_at);
      const { count: groupCount, error: groupError } = await q;
      if (!groupError) {
        total += groupCount ?? 0;
        groupOnly = groupCount ?? 0;
        if (!target && (groupCount ?? 0) > 0) target = { kind: 'group' };
      }
    }
    if (total !== null) { setUnreadMessageCount(total); setUnreadTarget(target); setDmUnread(dmOnly); setGroupUnread(groupOnly); }
  }, [session?.user.id, unreadClass, refreshDmSummaries]);

  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    const first = setTimeout(refreshUnreadMessages, 0);
    const channel = supabase
      .channel(`unread-dm-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${uid}` }, () => { refreshUnreadMessages(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `sender_id=eq.${uid}` }, () => { refreshDmSummaries(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_messages' }, () => { refreshUnreadMessages(); })
      .subscribe();
    const poll = setInterval(refreshUnreadMessages, 60_000);
    return () => { clearTimeout(first); clearInterval(poll); supabase.removeChannel(channel); };
  }, [session?.user.id, refreshUnreadMessages]);

  // Who the current user is allowed to see in the "Private Chats"
  // contact list. RLS on profiles already limits what actually comes
  // back over the wire (a student only ever receives their own class
  // teacher and admins, per patch_6.sql) -- this just picks the right
  // slice of that for each role so admins aren't shown to themselves.
  const messageContacts: User[] = (() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') {
      return [...students, ...staff].filter(u => u.id !== currentUser.id);
    }
    // Teachers and pupils can only ever chat privately with an admin
    // (enforced by the database too, patch_40). Everything else goes to
    // the class group.
    return staff.filter(u => u.role === 'admin');
  })();

  // Class group chats this person can see: their own class, or (admin) all.
  const classChatNames: string[] = (() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') return [...CLASSES];
    if (currentUser.role === 'student') return currentUser.grade ? [currentUser.grade] : [];
    if (currentUser.role === 'teacher') return currentUser.assignedClass ? [currentUser.assignedClass] : [];
    return [];
  })();

  const getClassMessages = async (className: string): Promise<ClassMessage[]> => {
    const { data, error } = await supabase.from('class_messages').select('*')
      .eq('class_name', className).order('created_at', { ascending: true }).limit(500);
    if (error) { console.error('getClassMessages failed', error); return []; }
    return (data ?? []).map(mapClassMessageRow);
  };

  const sendClassMessage = async (className: string, content: string) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const text = content.trim();
    if (!text) return { error: 'Message cannot be empty' };
    if (currentUser?.role === 'student') {
      const hit = findBlockedTerm(text, await getBlockedTerms());
      if (hit) return { error: blockedMessage(hit) };
    }
    const { error } = await supabase.from('class_messages').insert({ class_name: className, sender_id: session.user.id, content: text });
    return { error: error ? (blockedFromError(error.message) ?? error.message) : null };
  };

  const getBlockedTerms = async (): Promise<BlockedTerm[]> => {
    if (blockedTermsCache && Date.now() - blockedTermsCache.at < 60_000) return blockedTermsCache.terms;
    const { data, error } = await supabase.from('blocked_terms').select('term, kind').order('term');
    if (error) { console.error('getBlockedTerms failed', error); return blockedTermsCache?.terms ?? []; }
    blockedTermsCache = { at: Date.now(), terms: (data ?? []) as BlockedTerm[] };
    return blockedTermsCache.terms;
  };

  const addBlockedTerm = async (term: string, kind: 'word' | 'emoji') => {
    const clean = term.trim().toLowerCase();
    if (!clean) return { error: 'Type a word or paste an emoji.' };
    const { error } = await supabase.from('blocked_terms').upsert({ term: kind === 'emoji' ? term.trim() : clean, kind });
    blockedTermsCache = null;
    return { error: error?.message ?? null };
  };

  const removeBlockedTerm = async (term: string) => {
    const { error } = await supabase.from('blocked_terms').delete().eq('term', term);
    blockedTermsCache = null;
    return { error: error?.message ?? null };
  };

  const deleteClassMessage = async (id: string) => {
    const { error } = await supabase.from('class_messages').delete().eq('id', id);
    return { error: error?.message ?? null };
  };

  const pinClassMessage = async (id: string, pin: boolean) => {
    const { error } = await supabase.rpc('pin_class_message', { p_id: id, p_pin: pin });
    return { error: error?.message ?? null };
  };

  // New posts, pin changes (UPDATE) and removed messages (DELETE). A delete
  // event only carries the id, so it can't be filtered by class here; the
  // caller just drops that id from its list.
  const subscribeToClassMessages = (className: string, onChange: (message: ClassMessage, change: 'INSERT' | 'UPDATE' | 'DELETE') => void) => {
    const channel = supabase
      .channel(`class-chat-${className}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'class_messages' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          onChange({ id: (payload.old as { id: string }).id } as ClassMessage, 'DELETE');
          return;
        }
        const msg = mapClassMessageRow(payload.new);
        if (msg.className === className) onChange(msg, payload.eventType as 'INSERT' | 'UPDATE');
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  };

  const markClassChatRead = async (className: string) => {
    if (!session?.user.id) return;
    await supabase.from('class_chat_reads').upsert(
      { user_id: session.user.id, class_name: className, last_read_at: new Date().toISOString() },
      { onConflict: 'user_id,class_name' },
    );
    refreshUnreadMessages();
  };

  const getConversation = async (otherUserId: string): Promise<DirectMessage[]> => {
    if (!session?.user.id) return [];
    const userId = session.user.id;
    const { data, error } = await supabase
      .from('direct_messages')
      .select('*')
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${userId})`)
      .order('created_at', { ascending: true });
    if (error) { console.error('getConversation failed', error); return []; }
    return (data ?? []).map(mapMessageRow);
  };

  const sendDirectMessage = async (recipientId: string, content: string, attachment?: { path: string; name: string }) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    // The DB column is not-null -- an attachment-only send falls back
    // to the file name as the message text rather than relaxing that
    // constraint.
    const trimmed = content.trim() || attachment?.name || '';
    if (!trimmed) return { error: 'Message cannot be empty' };
    if (currentUser?.role === 'student') {
      const hit = findBlockedTerm(trimmed, await getBlockedTerms());
      if (hit) return { error: blockedMessage(hit) };
    }
    const { error } = await supabase.from('direct_messages').insert({
      sender_id: session.user.id, recipient_id: recipientId, content: trimmed,
      attachment_path: attachment?.path ?? null, attachment_name: attachment?.name ?? null,
    });
    return { error: error ? (blockedFromError(error.message) ?? error.message) : null };
  };

  const uploadChatAttachment = async (recipientId: string, file: File) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const path = `${session.user.id}/${recipientId}/${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from('chat-files').upload(path, file);
    if (error) return { error: error.message };
    return { error: null, path, name: file.name };
  };

  const getChatAttachmentUrl = async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage.from('chat-files').createSignedUrl(path, 3600);
    if (error || !data) { console.error('getChatAttachmentUrl failed', error); return null; }
    return data.signedUrl;
  };

  const markConversationRead = async (otherUserId: string) => {
    if (!session?.user.id) return;
    await supabase.from('direct_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('sender_id', otherUserId)
      .eq('recipient_id', session.user.id)
      .is('read_at', null);
    refreshUnreadMessages();
  };

  // Realtime subscription for one open conversation. Returns an
  // unsubscribe function for the caller's effect cleanup.
  const subscribeToDirectMessages = (otherUserId: string, onMessage: (message: DirectMessage) => void) => {
    if (!session?.user.id) return () => {};
    const userId = session.user.id;
    const channel = supabase
      .channel(`dm-${[userId, otherUserId].sort().join('-')}`)
      // INSERT = a new message; UPDATE = e.g. the other person has now read
      // it (the "seen" tick), so the callback must replace by id.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, (payload) => {
        if (payload.eventType === 'DELETE') return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const row = payload.new as any;
        const isThisConversation =
          (row.sender_id === userId && row.recipient_id === otherUserId) ||
          (row.sender_id === otherUserId && row.recipient_id === userId);
        if (isThisConversation) onMessage(mapMessageRow(row));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  };

  // ------------------------------------------------------------
  // Tests / Exams -- teacher side
  // ------------------------------------------------------------
  const createTest = async (input: NewTestInput) => {
    if (!currentUser?.assignedClass) return { error: 'No class assigned to your account.' };
    const { data, error } = await supabase.from('tests').insert({
      class_name: currentUser.assignedClass,
      subject: input.subject,
      title: input.title,
      instructions: input.instructions || null,
      duration_minutes: input.durationMinutes,
      kind: input.kind === 'exam' ? 'exam' : 'test',
      created_by: currentUser.id,
    }).select().single();
    if (error || !data) return { error: error?.message ?? 'Failed to create test' };
    await refreshTests();
    return { error: null, testId: data.id as string };
  };

  const updateTest = async (id: string, input: Partial<NewTestInput>) => {
    const patch: Record<string, unknown> = {};
    if (input.subject !== undefined) patch.subject = input.subject;
    if (input.title !== undefined) patch.title = input.title;
    if (input.instructions !== undefined) patch.instructions = input.instructions || null;
    if (input.durationMinutes !== undefined) patch.duration_minutes = input.durationMinutes;
    const { error } = await supabase.from('tests').update(patch).eq('id', id);
    if (error) return { error: error.message };
    await refreshTests();
    return { error: null };
  };

  const publishTest = async (id: string) => {
    const { error } = await supabase.from('tests').update({ status: 'published', published_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: error.message };
    await refreshTests();
    return { error: null };
  };

  const closeTest = async (id: string) => {
    const { error } = await supabase.from('tests').update({ status: 'closed' }).eq('id', id);
    if (error) return { error: error.message };
    await refreshTests();
    return { error: null };
  };

  // Copies every pupil's exam mark (scaled to 60) into the EXAM column of that
  // subject on the report card for the current term and session.
  const syncExamToResults = async (testId: string) => {
    const termValue = academicCalendar?.currentTerm ?? '1st Term';
    const sessionValue = academicCalendar?.currentSession ?? '';
    const { data, error } = await supabase.rpc('sync_exam_to_results', { p_test_id: testId, p_term: termValue, p_session: sessionValue });
    if (error) return { error: error.message };
    await refreshProfiles();
    if (currentUser) await refreshCurrentProfile(currentUser.id);
    return { error: null, count: Number(data ?? 0) };
  };

  const deleteTest = async (id: string) => {
    const { error } = await supabase.from('tests').delete().eq('id', id);
    if (error) { console.error('deleteTest failed', error); return; }
    await refreshTests();
  };

  const getTestQuestions = async (testId: string): Promise<TestQuestion[]> => {
    const { data, error } = await supabase.from('test_questions').select('*').eq('test_id', testId).order('order_index');
    if (error) { console.error('getTestQuestions failed', error); return []; }
    return (data ?? []).map(mapTestQuestionRow);
  };

  const saveQuestion = async (testId: string, input: NewTestQuestionInput) => {
    const row = {
      test_id: testId,
      type: input.type,
      prompt: input.prompt,
      points: input.points,
      options: input.options ?? null,
      correct_option: input.correctOption ?? null,
      model_answer: input.modelAnswer ?? null,
      keywords: input.keywords ?? null,
      answer_mode: input.answerMode ?? 'box',
      line_count: input.lineCount ?? 5,
    };
    if (input.id) {
      const { error } = await supabase.from('test_questions').update(row).eq('id', input.id);
      if (error) return { error: error.message };
      await refreshTests(); // total_points changed via the recalc_test_points trigger
      return { error: null, id: input.id };
    }
    const { data, error } = await supabase.from('test_questions').insert(row).select().single();
    if (error || !data) return { error: error?.message ?? 'Failed to save question' };
    await refreshTests();
    return { error: null, id: data.id as string };
  };

  const deleteQuestion = async (id: string) => {
    const { error } = await supabase.from('test_questions').delete().eq('id', id);
    if (error) { console.error('deleteQuestion failed', error); return; }
    await refreshTests();
  };

  const reorderQuestions = async (orderedIds: string[]) => {
    await Promise.all(orderedIds.map((id, index) =>
      supabase.from('test_questions').update({ order_index: index }).eq('id', id)
    ));
  };

  const getAttemptsForTest = async (testId: string): Promise<TestAttempt[]> => {
    const { data, error } = await supabase
      .from('test_attempts')
      .select('*, profiles(name, display_id)')
      .eq('test_id', testId)
      .order('started_at', { ascending: false });
    if (error) { console.error('getAttemptsForTest failed', error); return []; }
    return (data ?? []).map(mapTestAttemptRow);
  };

  const getAnswersForAttempt = async (attemptId: string): Promise<TestAnswerForGrading[]> => {
    const { data, error } = await supabase
      .from('test_answers')
      .select('*, test_questions(prompt, type, points)')
      .eq('attempt_id', attemptId);
    if (error) { console.error('getAnswersForAttempt failed', error); return []; }
    return (data ?? []).map(mapTestAnswerRow);
  };

  const gradeEssayAnswer = async (answerId: string, pointsAwarded: number, feedback: string) => {
    if (!currentUser) return { error: 'Not signed in' };
    const { error } = await supabase.from('test_answers').update({
      points_awarded: pointsAwarded, feedback, graded_by: currentUser.id, graded_at: new Date().toISOString(),
    }).eq('id', answerId);
    return { error: error?.message ?? null };
  };

  const getViolationsForTest = async (testId: string): Promise<ExamViolation[]> => {
    const { data, error } = await supabase
      .from('exam_violations')
      .select('*, profiles(name)')
      .eq('test_id', testId)
      .order('occurred_at', { ascending: false });
    if (error) { console.error('getViolationsForTest failed', error); return []; }
    return (data ?? []).map(mapViolationRow);
  };

  const subscribeToTestAttempts = (testId: string, onChange: (attempt: TestAttempt) => void) => {
    const channel = supabase
      .channel(`test-attempts-${testId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'test_attempts', filter: `test_id=eq.${testId}` }, (payload) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onChange(mapTestAttemptRow(payload.new as any));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  };

  const subscribeToTestViolations = (testId: string, onViolation: (violation: ExamViolation) => void) => {
    const channel = supabase
      .channel(`test-violations-${testId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'exam_violations', filter: `test_id=eq.${testId}` }, (payload) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onViolation(mapViolationRow(payload.new as any));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  };

  // A teacher reopens a pupil's terminated test: 'resume' keeps their
  // answers and the time they had left; 'restart' wipes it for a fresh go.
  const reopenTestAttempt = async (attemptId: string, mode: 'resume' | 'restart') => {
    const { error } = await supabase.rpc('reopen_test_attempt', { p_attempt_id: attemptId, p_mode: mode });
    return { error: error?.message ?? null };
  };

  const sweepExpiredAttempts = async (testId: string) => {
    const { error } = await supabase.rpc('finalize_expired_attempts_for_test', { p_test_id: testId });
    if (error) console.error('sweepExpiredAttempts failed', error);
  };

  // ------------------------------------------------------------
  // Live test monitor -- progress feed + ephemeral camera snapshots.
  // Snapshots go over a Realtime *broadcast* channel: they are relayed
  // to whoever's listening and never written to the database or
  // storage, so there is nothing to clean up and no storage cost.
  // ------------------------------------------------------------
  const getAttemptProgress = async (testId: string): Promise<AttemptProgress[]> => {
    const { data, error } = await supabase.rpc('get_attempt_progress', { p_test_id: testId });
    // The RPC ships in patch_21 -- if it isn't applied yet the monitor
    // just falls back to status-only rows, so swallow that one error.
    if (error) {
      if (!/get_attempt_progress|does not exist|schema cache/i.test(error.message)) {
        console.error('getAttemptProgress failed', error);
      }
      return [];
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data ?? []).map((r: any) => ({
      attemptId: r.attempt_id,
      answeredCount: Number(r.answered_count ?? 0),
      totalQuestions: Number(r.total_questions ?? 0),
      lastActivityAt: r.last_activity_at ?? null,
    }));
  };

  // One persistent channel per pupil for the length of their attempt --
  // send() pushes an ephemeral frame, close() tears it down on submit /
  // unmount. Returns a no-op sender when the pupil has no camera.
  const createTestSnapshotSender = (testId: string) => {
    const channel = supabase.channel(`test-snapshots-${testId}`, { config: { broadcast: { ack: false, self: false } } });
    let ready = false;
    channel.subscribe((status) => { ready = status === 'SUBSCRIBED'; });
    return {
      send: (payload: TestSnapshot) => {
        if (ready) channel.send({ type: 'broadcast', event: 'snap', payload });
      },
      close: () => { supabase.removeChannel(channel); },
    };
  };

  const subscribeToTestSnapshots = (testId: string, onSnap: (s: TestSnapshot) => void) => {
    const channel = supabase
      .channel(`test-snapshots-${testId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'snap' }, ({ payload }) => onSnap(payload as TestSnapshot))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  };

  // ------------------------------------------------------------
  // Tests / Exams -- student side. Every mutation goes through a
  // SECURITY DEFINER RPC -- see supabase/patch_7.sql -- so timers,
  // one-attempt enforcement, grading, and strike counts can't be
  // forged from the browser console.
  // ------------------------------------------------------------
  const getMyAttemptForTest = async (testId: string): Promise<TestAttempt | null> => {
    if (!session?.user.id) return null;
    const { data, error } = await supabase
      .from('test_attempts')
      .select('*')
      .eq('test_id', testId)
      .eq('student_id', session.user.id)
      .maybeSingle();
    if (error) { console.error('getMyAttemptForTest failed', error); return null; }
    return data ? mapTestAttemptRow(data) : null;
  };

  const getAttemptById = async (attemptId: string): Promise<TestAttempt | null> => {
    const { data, error } = await withTimeout(
      (signal) => supabase.from('test_attempts').select('*').eq('id', attemptId).abortSignal(signal).maybeSingle(),
      10000,
    );
    if (error) { console.error('getAttemptById failed', error); return null; }
    return data ? mapTestAttemptRow(data) : null;
  };

  const startTestAttempt = async (testId: string) => {
    const { data, error } = await supabase.rpc('start_test_attempt', { p_test_id: testId });
    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    return { error: null, attemptId: row.attempt_id as string, expiresAt: row.expires_at as string };
  };

  // Returns the error alongside the questions rather than swallowing it
  // -- a failure here used to leave the pupil staring at a blank test
  // page with nothing on it and no explanation.
  const getAttemptQuestions = async (attemptId: string): Promise<{ questions: AttemptQuestion[]; error: string | null }> => {
    const { data, error } = await supabase.rpc('get_attempt_questions', { p_attempt_id: attemptId });
    if (error) { console.error('getAttemptQuestions failed', error); return { questions: [], error: error.message }; }
    return { questions: (data ?? []).map(mapAttemptQuestionRow), error: null };
  };

  const saveTestAnswer = async (attemptId: string, questionId: string, answer: { selectedOption?: string; essayText?: string }) => {
    const { error } = await withTimeout(
      (signal) => supabase.rpc('save_test_answer', {
        p_attempt_id: attemptId, p_question_id: questionId,
        p_selected_option: answer.selectedOption ?? null, p_essay_text: answer.essayText ?? null,
      }).abortSignal(signal),
      10000,
    );
    return { error: error?.message ?? null };
  };

  const submitTestAttempt = async (attemptId: string) => {
    try {
      const { data, error } = await withTimeout(
        (signal) => supabase.rpc('submit_test_attempt', { p_attempt_id: attemptId }).abortSignal(signal),
        15000,
        'Submitting is taking too long -- check your connection and try again.',
      );
      if (error) return { error: error.message };
      // PostgREST returns the TABLE(...) result as an array. If it ever
      // comes back empty/null, DON'T let `row.score` throw -- the test
      // was still closed server-side, so report a soft success and let
      // the caller refetch the authoritative score.
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) return { error: null, status: 'submitted' as string };
      return {
        error: null,
        score: row.score != null ? Number(row.score) : undefined,
        maxScore: row.max_score != null ? Number(row.max_score) : undefined,
        status: (row.status as string) ?? 'submitted',
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Could not submit the test.' };
    }
  };

  const recordTestViolation = async (attemptId: string) => {
    const { data, error } = await supabase.rpc('record_test_violation', { p_attempt_id: attemptId });
    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    return { error: null, violationCount: row.violation_count as number, status: row.status as string };
  };

  const finalizeMyExpiredAttempts = async () => {
    const { error } = await supabase.rpc('finalize_expired_attempts');
    if (error) console.error('finalizeMyExpiredAttempts failed', error);
  };

  const submitAdmissionApplication = async (
    input: NewAdmissionApplicationInput, photo: File | null, documents: File[] = []
  ) => {
    const id = crypto.randomUUID();
    let photoPath: string | null = null;
    if (photo) {
      photoPath = `${id}/photo-${photo.name}`;
      const { error: uploadError } = await supabase.storage.from('admission-photos').upload(photoPath, photo);
      if (uploadError) return { error: `Failed to upload photo: ${uploadError.message}` };
    }

    // Birth certificate, immunisation record, anything else the family
    // attaches. Uploaded under the application's own id BEFORE the row
    // is inserted, so the paths travel in with the insert the anon
    // applicant is already allowed to make -- no second write, and
    // nothing orphaned in the table if they abandon the form.
    const documentRefs: { path: string; name: string }[] = [];
    for (const [index, file] of documents.entries()) {
      const path = `${id}/document-${index + 1}-${file.name}`;
      const { error: docError } = await supabase.storage.from('admission-photos').upload(path, file);
      if (docError) return { error: `Failed to upload "${file.name}": ${docError.message}` };
      documentRefs.push({ path, name: file.name });
    }

    const { error } = await supabase.from('admission_applications').insert({
      id,
      documents: documentRefs,
      surname: input.surname,
      first_name: input.firstName,
      other_names: input.otherNames || null,
      email: input.email,
      class_applying_for: input.classApplyingFor,
      sex: input.sex,
      date_of_birth: input.dateOfBirth,
      home_address: input.homeAddress,
      nationality: input.nationality,
      state_of_origin: input.stateOfOrigin,
      lga: input.lga,
      religion: input.religion || null,
      blood_group: input.bloodGroup || null,
      genotype: input.genotype || null,
      father_name: input.fatherName || null,
      father_occupation: input.fatherOccupation || null,
      father_office_address: input.fatherOfficeAddress || null,
      father_phone: input.fatherPhone || null,
      mother_name: input.motherName || null,
      mother_occupation: input.motherOccupation || null,
      mother_office_address: input.motherOfficeAddress || null,
      mother_phone: input.motherPhone || null,
      health_challenge: input.healthChallenge || null,
      health_challenge_details: input.healthChallengeDetails || null,
      school_last_attended: input.schoolLastAttended || null,
      pickup_person: input.pickupPerson,
      pickup_phone: input.pickupPhone,
      sibling_names: input.siblingNames || null,
      photo_path: photoPath,
    });
    if (error) return { error: error.message };
    return { error: null, applicationId: id };
  };

  // Cash payments have no receipt to upload -- the family says they
  // paid at the desk and the office confirms it by hand. Transfers
  // still carry a receipt image.
  const submitAdmissionPayment = async (
    applicationId: string, method: 'cash' | 'transfer', paymentAmount: number, receipt: File | null
  ) => {
    let receiptPath: string | null = null;
    if (method === 'transfer') {
      if (!receipt) return { error: 'Please upload your payment receipt.' };
      receiptPath = `${applicationId}/payment-receipt-${receipt.name}`;
      const { error: uploadError } = await supabase.storage.from('admission-photos').upload(receiptPath, receipt);
      if (uploadError) return { error: `Failed to upload receipt: ${uploadError.message}` };
    }
    const { error } = await supabase.rpc('submit_admission_payment', {
      p_application_id: applicationId, p_payment_method: method,
      p_payment_amount: paymentAmount, p_payment_receipt_path: receiptPath,
    });
    return { error: error?.message ?? null };
  };

  const confirmAdmissionPayment = async (applicationId: string) => {
    const { error } = await supabase.rpc('confirm_admission_payment', { p_application_id: applicationId });
    return { error: error?.message ?? null };
  };

  const getAdmissionApplications = async (): Promise<AdmissionApplication[]> => {
    const { data, error } = await supabase.from('admission_applications').select('*').order('created_at', { ascending: false });
    if (error) { console.error('getAdmissionApplications failed', error); return []; }
    return (data ?? []).map(mapAdmissionApplicationRow);
  };

  const reviewAdmissionApplication = async (id: string, status: 'reviewed' | 'admitted' | 'declined', adminNote: string) => {
    if (!currentUser) return { error: 'Not signed in' };
    const { error } = await supabase.from('admission_applications').update({
      status, admin_note: adminNote || null, reviewed_by: currentUser.id, reviewed_at: new Date().toISOString(),
    }).eq('id', id);
    return { error: error?.message ?? null };
  };

  // Declined applications otherwise sit in the database forever with no
  // way to clear them out. This is a real delete, not a status change --
  // the row and its uploaded files (photo, documents, receipt) are all
  // removed. Restricted to declined applications by the RLS policy
  // (patch_26), so this can't be used to erase a pending or admitted
  // application by mistake.
  const deleteAdmissionApplication = async (id: string) => {
    const { data: app } = await supabase.from('admission_applications')
      .select('photo_path, documents, payment_receipt_path').eq('id', id).single();

    if (app) {
      const paths = [
        app.photo_path,
        app.payment_receipt_path,
        ...(Array.isArray(app.documents) ? app.documents.map((d: { path: string }) => d.path) : []),
      ].filter((p): p is string => !!p);
      // Best-effort: an orphaned file in storage is a much smaller
      // problem than refusing to delete the application over it.
      if (paths.length > 0) {
        const { error: storageError } = await supabase.storage.from('admission-photos').remove(paths);
        if (storageError) console.error('deleteAdmissionApplication: file cleanup failed', storageError);
      }
    }

    const { error } = await supabase.from('admission_applications').delete().eq('id', id);
    return { error: error?.message ?? null };
  };

  const getAdmissionPhotoUrl = async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage.from('admission-photos').createSignedUrl(path, 3600);
    if (error || !data) { console.error('getAdmissionPhotoUrl failed', error); return null; }
    return data.signedUrl;
  };

  const submitPaymentReceipt = async (amount: number, note: string, file: File, reference: string, paidOn: string) => {
    if (!session?.user.id) return { error: 'Not signed in' };
    const studentId = session.user.id;
    // A fingerprint of the file lets the admin see if the very same
    // receipt was sent before (patch_43). It never approves anything.
    let fileHash: string | null = null;
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      fileHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { /* hashing unavailable: the reference check still works */ }
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_') || 'receipt';
    const path = `${studentId}/${Date.now()}-${safeName}`;
    const { error: uploadError } = await supabase.storage.from('payment-receipts').upload(path, file);
    if (uploadError) return { error: uploadError.message };
    const { error } = await supabase.from('payment_receipts').insert({
      student_id: studentId, amount, note: note || null, file_path: path, file_name: file.name,
      file_hash: fileHash, reference: reference.trim() || null, paid_on: paidOn || null,
    });
    return { error: error?.message ?? null };
  };

  // ---- Portal lock (patch_43) ----
  const getPortalLocks = async (): Promise<PortalLock[]> => {
    const { data, error } = await supabase.from('portal_locks').select('student_id, locked_at, note, parent_notified_at');
    if (error) { console.error('getPortalLocks failed', error); return []; }
    return (data ?? []).map((r) => ({
      studentId: r.student_id as string, lockedAt: r.locked_at as string,
      note: (r.note as string | null) ?? undefined, parentNotifiedAt: (r.parent_notified_at as string | null) ?? undefined,
    }));
  };

  const setPortalLock = async (studentIds: string[], locked: boolean, note?: string) => {
    if (studentIds.length === 0) return { error: null };
    const { error } = await supabase.rpc('set_portal_lock', { p_student_ids: studentIds, p_locked: locked, p_note: note ?? null });
    return { error: error?.message ?? null };
  };

  const markParentsNotified = async (studentIds: string[]) => {
    if (!currentUser || studentIds.length === 0) return { error: null };
    const { error } = await supabase.from('portal_locks')
      .update({ parent_notified_at: new Date().toISOString(), parent_notified_by: currentUser.id })
      .in('student_id', studentIds);
    return { error: error?.message ?? null };
  };

  // Emails the parent's contact address (needs the email provider set up
  // on the notify-parents function; says so if it is not).
  const emailParentsAboutLock = async (studentIds: string[]) => {
    const { data, error } = await supabase.functions.invoke('notify-parents', { body: { studentIds } });
    if (error) return { error: await describeFunctionError(error) };
    if (data?.notConfigured) return { error: null, notConfigured: true };
    if (data?.error) return { error: data.error as string };
    return { error: null, sent: data?.sent as number, skipped: data?.skipped as number };
  };

  const getMyPaymentReceipts = async (): Promise<PaymentReceipt[]> => {
    if (!session?.user.id) return [];
    const { data, error } = await supabase
      .from('payment_receipts')
      .select('*')
      .eq('student_id', session.user.id)
      .order('created_at', { ascending: false });
    if (error) { console.error('getMyPaymentReceipts failed', error); return []; }
    return (data ?? []).map(mapPaymentReceiptRow);
  };

  const getAllPaymentReceipts = async (): Promise<PaymentReceipt[]> => {
    const { data, error } = await supabase
      .from('payment_receipts')
      .select('*, profiles(name, display_id)')
      .order('created_at', { ascending: false });
    if (error) { console.error('getAllPaymentReceipts failed', error); return []; }
    return (data ?? []).map(mapPaymentReceiptRow);
  };

  const reviewPaymentReceipt = async (id: string, status: 'acknowledged' | 'rejected', adminNote: string) => {
    if (!currentUser) return { error: 'Not signed in' };
    const { error } = await supabase.from('payment_receipts').update({
      status, admin_note: adminNote || null, reviewed_by: currentUser.id, reviewed_at: new Date().toISOString(),
    }).eq('id', id);
    return { error: error?.message ?? null };
  };

  const getPaymentReceiptUrl = async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage.from('payment-receipts').createSignedUrl(path, 3600);
    if (error || !data) { console.error('getPaymentReceiptUrl failed', error); return null; }
    return data.signedUrl;
  };

  const updateAcademicCalendar = async (
    input: { term: string; totalWeeks: number; termStartDate: string | null; currentTerm?: string; currentSession?: string }
  ) => {
    if (!currentUser) return { error: 'Not signed in' };
    const base = {
      term: input.term, total_weeks: input.totalWeeks, term_start_date: input.termStartDate,
      updated_by: currentUser.id, updated_at: new Date().toISOString(),
    };
    const withCurrent = {
      ...base,
      ...(input.currentTerm ? { current_term: input.currentTerm } : {}),
      ...(input.currentSession ? { current_session: input.currentSession } : {}),
    };
    let { error } = await supabase.from('academic_calendar').update(withCurrent).eq('id', 1);
    // Fall back gracefully if patch_21 (current_term / current_session
    // columns) hasn't been applied on this database yet.
    if (error && /current_term|current_session|column/i.test(error.message)) {
      ({ error } = await supabase.from('academic_calendar').update(base).eq('id', 1));
    }
    if (error) return { error: error.message };
    await refreshAcademicCalendar();
    return { error: null };
  };

  const patch50Error = (message: string) =>
    /term_dates|registered_signatures/i.test(message) && /does not exist|schema cache/i.test(message)
      ? 'The database is not ready for this yet -- run patch_50.sql in the Supabase SQL editor.'
      : message;

  const saveTermDates = async (input: TermDates) => {
    if (!currentUser) return { error: 'Not signed in' };
    const { error } = await supabase.from('term_dates').upsert({
      term: input.term, session: input.session,
      term_ends: input.termEnds || null, next_term_begins: input.nextTermBegins || null,
      updated_by: currentUser.id, updated_at: new Date().toISOString(),
    }, { onConflict: 'term,session' });
    if (error) return { error: patch50Error(error.message) };
    await refreshTermDates();
    return { error: null };
  };

  // A teacher registers their own signature; the admin registers the
  // Head Teacher's. Row-level security allows exactly those two slots.
  const signatureSlot = currentUser?.role === 'admin' ? 'headmaster' : currentUser?.id;

  const getMySignature = async () => {
    if (!signatureSlot) return { signature: null, error: 'Not signed in' };
    const { data, error } = await supabase.from('registered_signatures').select('signature').eq('slot', signatureSlot).maybeSingle();
    if (error) return { signature: null, error: patch50Error(error.message) };
    return { signature: (data?.signature as string | undefined) ?? null, error: null };
  };

  const saveMySignature = async (signature: string | null) => {
    if (!signatureSlot) return { error: 'Not signed in' };
    const { error } = signature
      ? await supabase.from('registered_signatures').upsert({ slot: signatureSlot, signature, updated_at: new Date().toISOString() }, { onConflict: 'slot' })
      : await supabase.from('registered_signatures').delete().eq('slot', signatureSlot);
    return { error: error ? patch50Error(error.message) : null };
  };

  const getRegisteredSignatures = async (studentId: string): Promise<RegisteredSignatures> => {
    const { data, error } = await supabase.rpc('report_card_signatures', { p_student_id: studentId }).maybeSingle();
    if (error) { console.error('getRegisteredSignatures failed', error); return {}; }
    const row = data as { headmaster: string | null; class_teacher: string | null } | null;
    return { headmaster: row?.headmaster ?? undefined, classTeacher: row?.class_teacher ?? undefined };
  };

  const uploadAcademicCalendarDocument = async (file: File) => {
    if (!currentUser) return { error: 'Not signed in' };
    const path = `calendar/${Date.now()}-${file.name}`;
    const { error: uploadError } = await supabase.storage.from('school-documents').upload(path, file);
    if (uploadError) return { error: `Failed to upload document: ${uploadError.message}` };
    const { error } = await supabase.from('academic_calendar').update({
      document_path: path, document_name: file.name, updated_by: currentUser.id, updated_at: new Date().toISOString(),
    }).eq('id', 1);
    if (error) return { error: error.message };
    await refreshAcademicCalendar();
    return { error: null };
  };

  const publishAcademicCalendarTables = async (tables: CalendarTable[]) => {
    if (!currentUser) return { error: 'Not signed in' };
    const { error } = await supabase.from('academic_calendar').update({
      document_tables: tables, updated_by: currentUser.id, updated_at: new Date().toISOString(),
    }).eq('id', 1);
    if (error) {
      return { error: /document_tables|column|schema cache/i.test(error.message)
        ? 'The database is missing the document_tables column -- run patch_25.sql in the Supabase SQL editor.'
        : error.message };
    }
    await refreshAcademicCalendar();
    return { error: null };
  };

  // Uploads each page picture and publishes their links. An empty list
  // takes the pictures down again.
  const publishAcademicCalendarImages = async (images: Blob[]) => {
    if (!currentUser) return { error: 'Not signed in' };
    const stamp = Date.now();
    const urls: string[] = [];
    for (let i = 0; i < images.length; i++) {
      const type = images[i].type;
      const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      const path = `calendar/pages/${stamp}-${i + 1}.${ext}`;
      const { error: upErr } = await supabase.storage.from('school-documents').upload(path, images[i], { contentType: type || 'image/jpeg' });
      if (upErr) return { error: `Could not upload page ${i + 1}: ${upErr.message}` };
      urls.push(supabase.storage.from('school-documents').getPublicUrl(path).data.publicUrl);
    }
    const { error } = await supabase.from('academic_calendar').update({
      document_images: urls, updated_by: currentUser.id, updated_at: new Date().toISOString(),
    }).eq('id', 1);
    if (error) {
      return { error: /document_images|column|schema cache/i.test(error.message)
        ? 'The database is missing the document_images column -- run patch_38.sql in the Supabase SQL editor.'
        : error.message };
    }
    await refreshAcademicCalendar();
    return { error: null };
  };

  // The school-documents bucket is public, so the URL is a plain,
  // permanent path -- no signed-URL round trip needed like the
  // private payment-receipts/admission-photos buckets use.
  const getAcademicCalendarDocumentUrl = (): string | null => {
    if (!academicCalendar?.documentPath) return null;
    return supabase.storage.from('school-documents').getPublicUrl(academicCalendar.documentPath).data.publicUrl;
  };

  const getClassAttendanceForRange = async (className: string, startDate: string, endDate: string): Promise<AttendanceRecord[]> => {
    const { data, error } = await supabase.from('attendance_records').select('*')
      .eq('class_name', className).gte('attendance_date', startDate).lte('attendance_date', endDate);
    if (error) { console.error('getClassAttendanceForRange failed', error); return []; }
    return (data ?? []).map(mapAttendanceRow);
  };

  const markClassAttendanceBulk = async (className: string, records: { studentId: string; date: string; status: AttendanceStatus }[]) => {
    if (!currentUser) return { error: 'Not signed in' };
    if (records.length === 0) return { error: null };
    const rows = records.map((r) => ({
      class_name: className, student_id: r.studentId, attendance_date: r.date,
      status: r.status, marked_by: currentUser.id, updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from('attendance_records').upsert(rows, { onConflict: 'student_id,attendance_date' });
    return { error: error?.message ?? null };
  };

  const getMyAttendance = async (): Promise<AttendanceRecord[]> => {
    const { data, error } = await supabase.from('attendance_records').select('*').order('attendance_date', { ascending: true });
    if (error) { console.error('getMyAttendance failed', error); return []; }
    return (data ?? []).map(mapAttendanceRow);
  };

  // For admins (any pupil) and teachers (their own class, per RLS) to
  // pull one pupil's full attendance history -- getMyAttendance() only
  // ever returns the signed-in user's own records.
  const getStudentAttendance = async (studentId: string): Promise<AttendanceRecord[]> => {
    const { data, error } = await supabase.from('attendance_records').select('*')
      .eq('student_id', studentId).order('attendance_date', { ascending: true });
    if (error) { console.error('getStudentAttendance failed', error); return []; }
    return (data ?? []).map(mapAttendanceRow);
  };

  const getClassAttendanceNotes = async (className: string, fromDate: string, toDate: string): Promise<AttendanceNote[]> => {
    const { data, error } = await supabase.from('attendance_notes').select('*')
      .eq('class_name', className).gte('note_date', fromDate).lte('note_date', toDate);
    if (error) { console.error('getClassAttendanceNotes failed', error); return []; }
    return (data ?? []).map(mapAttendanceNoteRow);
  };

  const upsertAttendanceNote = async (className: string, studentId: string, noteDate: string, note: string) => {
    if (!currentUser) return { error: 'Not signed in' };
    if (!note.trim()) {
      const { error } = await supabase.from('attendance_notes').delete()
        .eq('student_id', studentId).eq('note_date', noteDate);
      return { error: error?.message ?? null };
    }
    const { error } = await supabase.from('attendance_notes').upsert({
      class_name: className, student_id: studentId, note_date: noteDate,
      note: note.trim(), updated_by: currentUser.id, updated_at: new Date().toISOString(),
    }, { onConflict: 'student_id,note_date' });
    return { error: error?.message ?? null };
  };

  const exportData = () => {
    const data = { students, staff, subjects: subjectsByClass, timetables, notifications };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `citadel_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AuthContext.Provider value={{
      students, staff, currentUser, loading,
      login, logout, registerStudent, registerStaff, requestPasswordReset, verifyRecoveryOtp, updatePassword, createUser,
      markWelcomeSeen,
      updateUser, uploadAvatar, removeAvatar, adminUploadAvatar, adminRemoveAvatar, deleteUser, approveTeacher, promoteStudent, addResult, saveSubjectResults, publishResults, importAdmissionDetails, linkProfileToApplication, getUnassignedStudents, assignStudentToClass,
      getReportCard, upsertReportCard, getSubjectStats,
      subjectsByClass, updateSubjects, timetables, updateTimetable,
      notifications, addNotification, uploadAnnouncementImage, unreadMessageCount, refreshUnreadMessages, exportData,
      assignments, mySubmissions, createAssignment, deleteAssignment, submitAssignment,
      setAssignmentOpen, getAssignmentQuestions, getMyAnswers, saveMyAnswer, getAnswersForAssignment,
      updateAssignment, getAssignmentKeys, recordAssignmentView, getAssignmentViews, getAssignmentViewCounts, getClassSeen, unreadTarget,
      dmSummaries, dmUnread, groupUnread, refreshDmSummaries,
      getClassMessages, sendClassMessage, subscribeToClassMessages, markClassChatRead, classChatNames,
      teachingClasses, setActiveTeachingClass, getTeacherSetup, saveTeacherSetup,
      deleteClassMessage, pinClassMessage, getBlockedTerms, addBlockedTerm, removeBlockedTerm,
      getSubmissionsForAssignment, gradeSubmission, getAssignmentFileUrl,
      messageContacts, getConversation, sendDirectMessage, markConversationRead, subscribeToDirectMessages,
      uploadChatAttachment, getChatAttachmentUrl,
      submitAdmissionApplication, submitAdmissionPayment, confirmAdmissionPayment, getAdmissionApplications, reviewAdmissionApplication, deleteAdmissionApplication, getAdmissionPhotoUrl,
      submitPaymentReceipt, getMyPaymentReceipts, getAllPaymentReceipts, reviewPaymentReceipt, getPaymentReceiptUrl,
      portalLocked, lockChecked, getPortalLocks, setPortalLock, markParentsNotified, emailParentsAboutLock,
      tests, createTest, updateTest, publishTest, closeTest, syncExamToResults, deleteTest,
      getTestQuestions, saveQuestion, deleteQuestion, reorderQuestions,
      getAttemptsForTest, getAnswersForAttempt, gradeEssayAnswer, getViolationsForTest,
      subscribeToTestAttempts, subscribeToTestViolations, sweepExpiredAttempts, reopenTestAttempt,
      getAttemptProgress, createTestSnapshotSender, subscribeToTestSnapshots,
      getMyAttemptForTest, getAttemptById, startTestAttempt, getAttemptQuestions, saveTestAnswer,
      submitTestAttempt, recordTestViolation, finalizeMyExpiredAttempts,
      adminSetPassword,
      termDates, saveTermDates, getMySignature, saveMySignature, getRegisteredSignatures,
      academicCalendar, updateAcademicCalendar, uploadAcademicCalendarDocument, publishAcademicCalendarTables, publishAcademicCalendarImages, getAcademicCalendarDocumentUrl,
      getClassAttendanceForRange, markClassAttendanceBulk, getMyAttendance, getStudentAttendance,
      getClassAttendanceNotes, upsertAttendanceNote,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
