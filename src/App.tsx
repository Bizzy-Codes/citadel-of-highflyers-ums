import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Home from './pages/marketing/Home'
import Founders from './pages/marketing/Founders'
import Admissions from './pages/marketing/Admissions'
import FinancialInvolvement from './pages/marketing/FinancialInvolvement'
import BankDetails from './pages/marketing/BankDetails'
import Gallery from './pages/marketing/Gallery'
import Login from './pages/portal/Login'
import ForgotPassword from './pages/portal/ForgotPassword'
import PendingApproval from './pages/portal/PendingApproval'
import Dashboard from './pages/portal/Dashboard'
import Profile from './pages/portal/Profile'
import Results from './pages/portal/Results'
import TeacherResults from './pages/portal/TeacherResults'
import Messages from './pages/portal/Messages'
import Spotlight from './pages/portal/Spotlight'
import Lessons from './pages/portal/Lessons'
import LessonPlay from './pages/portal/LessonPlay'
import TeacherLessons from './pages/portal/TeacherLessons'
import TeacherDashboard from './pages/portal/TeacherDashboard'
import AdminDashboard from './pages/portal/AdminDashboard'
import UserManagement from './pages/portal/UserManagement'
import AdminUserDetail from './pages/portal/AdminUserDetail'
import AdminGraduates from './pages/portal/AdminGraduates'
import ClassManagement from './pages/portal/ClassManagement'
import Timetable from './pages/portal/Timetable'
import Financial from './pages/portal/Financial'
import Support from './pages/portal/Support'
import TeacherTests from './pages/portal/TeacherTests'
import TestEditor from './pages/portal/TestEditor'
import TestMonitor from './pages/portal/TestMonitor'
import StudentTests from './pages/portal/StudentTests'
import TestTaking from './pages/portal/TestTaking'
import TeacherAssignments from './pages/portal/TeacherAssignments'
import StudentAssignments from './pages/portal/StudentAssignments'
import AdminPayments from './pages/portal/AdminPayments'
import AdminAdmissions from './pages/portal/AdminAdmissions'
import TeacherRegister from './pages/portal/TeacherRegister'
import StudentAttendance from './pages/portal/StudentAttendance'
import AdminCalendar from './pages/portal/AdminCalendar'
import SchoolCalendar from './pages/portal/SchoolCalendar'
import AdminAttendance from './pages/portal/AdminAttendance'
import AdminCitadelAI from './pages/portal/AdminCitadelAI'
import MouseGlow from './components/common/MouseGlow'
import ProtectedRoute from './components/common/ProtectedRoute'
import ScrollToTop from './components/common/ScrollToTop'
import PageMeta from './components/common/PageMeta'
import CitadelAI from './components/ai/CitadelAI'
import './index.css'
import './mobile.css'

// The "My Students" sidebar link has no class name to point at directly --
// it means "whichever class I'm assigned to". Resolve that here rather
// than hard-coding a class into the route.
const MyStudentsRedirect = () => {
  const { currentUser } = useAuth();
  if (!currentUser) return null;
  return currentUser.assignedClass
    ? <Navigate to={`/portal/teacher/class/${encodeURIComponent(currentUser.assignedClass)}`} replace />
    : <Navigate to="/portal/teacher" replace />;
};

// The assistant is hidden while a pupil's portal is locked.
function AiWidget() {
  const { currentUser, portalLocked } = useAuth()
  return currentUser?.role === 'student' && portalLocked ? null : <CitadelAI />
}

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <PageMeta />
      <MouseGlow />
      <Routes>
        {/* Public Marketing Routes */}
        <Route path="/" element={<Home />} />
        <Route path="/founders" element={<Founders />} />
        <Route path="/admissions" element={<Admissions />} />
        <Route path="/fees" element={<FinancialInvolvement />} />
        <Route path="/fees/:section" element={<FinancialInvolvement />} />
        <Route path="/bank-details" element={<BankDetails />} />
        <Route path="/gallery" element={<Gallery />} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        {/* Passwords are changed by the admin only -- old links land on the explanation page. */}
        <Route path="/reset-password" element={<Navigate to="/forgot-password" replace />} />
        <Route path="/portal/set-password" element={<Navigate to="/portal" replace />} />

        <Route path="/portal/pending" element={
          <ProtectedRoute allowedRoles={['teacher_pending']}><PendingApproval /></ProtectedRoute>
        } />

        {/* Student Routes */}
        <Route path="/portal" element={
          <ProtectedRoute allowedRoles={['student']}><Dashboard /></ProtectedRoute>
        } />
        <Route path="/portal/fees" element={
          <ProtectedRoute allowedRoles={['student']}><Financial /></ProtectedRoute>
        } />
        <Route path="/portal/tests" element={
          <ProtectedRoute allowedRoles={['student']}><StudentTests /></ProtectedRoute>
        } />
        <Route path="/portal/exams" element={
          <ProtectedRoute allowedRoles={['student']}><StudentTests kind="exam" /></ProtectedRoute>
        } />
        <Route path="/portal/tests/:attemptId" element={
          <ProtectedRoute allowedRoles={['student']}><TestTaking /></ProtectedRoute>
        } />
        <Route path="/portal/assignments" element={
          <ProtectedRoute allowedRoles={['student']}><StudentAssignments /></ProtectedRoute>
        } />
        <Route path="/portal/attendance" element={
          <ProtectedRoute allowedRoles={['student']}><StudentAttendance /></ProtectedRoute>
        } />

        {/* Shared authenticated routes */}
        <Route path="/portal/calendar" element={
          <ProtectedRoute allowedRoles={['student', 'teacher', 'admin']}><SchoolCalendar /></ProtectedRoute>
        } />
        <Route path="/portal/results" element={
          <ProtectedRoute allowedRoles={['student']}><Results /></ProtectedRoute>
        } />
        <Route path="/portal/profile" element={
          <ProtectedRoute><Profile /></ProtectedRoute>
        } />
        <Route path="/portal/messages" element={
          <ProtectedRoute><Messages /></ProtectedRoute>
        } />
        <Route path="/portal/spotlight" element={
          <ProtectedRoute><Spotlight /></ProtectedRoute>
        } />
        <Route path="/portal/lessons" element={
          <ProtectedRoute><Lessons /></ProtectedRoute>
        } />
        <Route path="/portal/lessons/:levelId" element={
          <ProtectedRoute><LessonPlay /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/lessons" element={
          <ProtectedRoute allowedRoles={['teacher', 'admin']}><TeacherLessons /></ProtectedRoute>
        } />
        <Route path="/portal/support" element={
          <ProtectedRoute><Support /></ProtectedRoute>
        } />
        <Route path="/portal/timetable" element={
          <ProtectedRoute><Timetable /></ProtectedRoute>
        } />

        {/* Teacher Routes */}
        <Route path="/portal/teacher" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherDashboard /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/class/:className" element={
          <ProtectedRoute allowedRoles={['teacher']}><ClassManagement /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/results" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherResults /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/tests" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherTests /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/exams" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherTests kind="exam" /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/tests/:testId" element={
          <ProtectedRoute allowedRoles={['teacher']}><TestEditor /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/tests/:testId/monitor" element={
          <ProtectedRoute allowedRoles={['teacher']}><TestMonitor /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/assignments" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherAssignments /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/students" element={
          <ProtectedRoute allowedRoles={['teacher']}><MyStudentsRedirect /></ProtectedRoute>
        } />
        <Route path="/portal/teacher/register" element={
          <ProtectedRoute allowedRoles={['teacher']}><TeacherRegister /></ProtectedRoute>
        } />

        {/* Admin Routes */}
        <Route path="/portal/admin" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>
        } />
        <Route path="/portal/admin/users" element={
          <ProtectedRoute allowedRoles={['admin']}><UserManagement /></ProtectedRoute>
        } />
        <Route path="/portal/admin/users/:userId" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminUserDetail /></ProtectedRoute>
        } />
        <Route path="/portal/admin/citadel-ai" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminCitadelAI /></ProtectedRoute>
        } />
        <Route path="/portal/admin/graduates" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminGraduates /></ProtectedRoute>
        } />
        <Route path="/portal/admin/payments" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminPayments /></ProtectedRoute>
        } />
        <Route path="/portal/admin/admissions" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminAdmissions /></ProtectedRoute>
        } />
        <Route path="/portal/admin/calendar" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminCalendar /></ProtectedRoute>
        } />
        <Route path="/portal/admin/attendance" element={
          <ProtectedRoute allowedRoles={['admin']}><AdminAttendance /></ProtectedRoute>
        } />
        <Route path="/portal/admin/attendance/:className" element={
          <ProtectedRoute allowedRoles={['admin']}><TeacherRegister /></ProtectedRoute>
        } />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AiWidget />
    </BrowserRouter>
  )
}

export default App
