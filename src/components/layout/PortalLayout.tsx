import React, { useState } from 'react';
import { 
  LayoutDashboard, 
  User, 
  GraduationCap, 
  CreditCard, 
  MessageSquare, 
  LogOut, 
  Menu, 
  Search, 
  Bell, 
  Settings,
  HelpCircle,
  Users,
  Calendar,
  ClipboardCheck,
  FileText,
  Receipt,
  UserPlus,
  CalendarCheck,
  CalendarRange,
  Sparkles,
  Star,
  Rocket,
  Clapperboard,
  Moon,
  Sun
} from 'lucide-react';
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import LoginPopups from '../portal/LoginPopups';
import { useTableLabels } from '../../hooks/useTableLabels';
import { messageNav } from '../../lib/messageNav';
import './PortalLayout.css';

interface PortalLayoutProps {
  children: React.ReactNode;
  title: string;
}

const PortalLayout = ({ children, title }: PortalLayoutProps) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const { theme, toggleTheme } = useTheme();
  const themeLabel = theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const location = useLocation();
  useTableLabels();
  const navigate = useNavigate();
  const { currentUser, logout, notifications, unreadMessageCount, unreadTarget, portalLocked, teachingClasses, setActiveTeachingClass } = useAuth();

  // Simple role detection from path for demo purposes
  const isTeacher = currentUser?.role === 'teacher';
  const isAdmin = currentUser?.role === 'admin';
  // A subject teacher teaches some subjects (not the whole class), so the class register and report-card comments are left to the class teacher.
  const isSubTeacher = isTeacher && currentUser?.teacherKind === 'sub';
  const [switchingClass, setSwitchingClass] = useState(false);

  const navItems = [
    { label: 'Dashboard', icon: <LayoutDashboard size={20} />, path: isTeacher ? '/portal/teacher' : isAdmin ? '/portal/admin' : '/portal', show: true },
    { label: 'My Pupils', icon: <Users size={20} />, path: '/portal/teacher/students', show: isTeacher },
    { label: 'Register', icon: <CalendarCheck size={20} />, path: '/portal/teacher/register', show: isTeacher && !isSubTeacher },
    { label: 'My Attendance', icon: <CalendarCheck size={20} />, path: '/portal/attendance', show: !isTeacher && !isAdmin },
    { label: 'My Lessons', icon: <Rocket size={20} />, path: '/portal/lessons', show: !isTeacher && !isAdmin },
    { label: 'Lesson Builder', icon: <Clapperboard size={20} />, path: '/portal/teacher/lessons', show: isTeacher || isAdmin },
    { label: 'Tests', icon: <ClipboardCheck size={20} />, path: isTeacher ? '/portal/teacher/tests' : '/portal/tests', show: !isAdmin },
    { label: 'Exams', icon: <GraduationCap size={20} />, path: isTeacher ? '/portal/teacher/exams' : '/portal/exams', show: !isAdmin },
    { label: 'Assignments', icon: <FileText size={20} />, path: isTeacher ? '/portal/teacher/assignments' : '/portal/assignments', show: !isAdmin },
    { label: isSubTeacher ? 'Enter Marks' : isTeacher ? 'Report Cards' : 'Academic Results', icon: <GraduationCap size={20} />, path: isTeacher ? '/portal/teacher/results' : '/portal/results', show: !isAdmin },
    { label: 'Financial / Fees', icon: <CreditCard size={20} />, path: '/portal/fees', show: !isTeacher && !isAdmin },
    { label: 'User Management', icon: <Settings size={20} />, path: '/portal/admin/users', show: isAdmin },
    { label: 'Graduated Pupils', icon: <GraduationCap size={20} />, path: '/portal/admin/graduates', show: isAdmin },
    { label: 'Payment Receipts', icon: <Receipt size={20} />, path: '/portal/admin/payments', show: isAdmin },
    { label: 'Admissions', icon: <UserPlus size={20} />, path: '/portal/admin/admissions', show: isAdmin },
    { label: 'Academic Calendar', icon: <CalendarRange size={20} />, path: '/portal/admin/calendar', show: isAdmin },
    { label: 'Attendance (all classes)', icon: <CalendarCheck size={20} />, path: '/portal/admin/attendance', show: isAdmin },
    { label: 'Citadel AI', icon: <Sparkles size={20} />, path: '/portal/admin/citadel-ai', show: isAdmin },
    { label: 'School Calendar', icon: <CalendarRange size={20} />, path: '/portal/calendar', show: !isAdmin },
    { label: 'Messages', icon: <MessageSquare size={20} />, path: '/portal/messages', show: true },
    { label: 'Weekend Spotlight', icon: <Star size={20} />, path: '/portal/spotlight', show: true },
    { label: 'Timetable', icon: <Calendar size={20} />, path: '/portal/timetable', show: true },
    { label: 'Profile', icon: <User size={20} />, path: '/portal/profile', show: true },
    { label: 'Help & Support', icon: <HelpCircle size={20} />, path: '/portal/support', show: true },
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const getInitials = (name: string) => name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  return (
    <div className={`portal-root ${!isSidebarOpen ? 'sidebar-closed' : ''} ${isMobileOpen ? 'sidebar-open' : ''}`}>
      {/* Sidebar Overlay for Mobile */}
      {isMobileOpen && <div className="sidebar-overlay" onClick={() => setIsMobileOpen(false)}></div>}

      <aside className="portal-sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <img src="/logo.jpg" alt="Logo" style={{ width: '40px', height: '40px', borderRadius: '50%', marginRight: '10px' }} />
            <span className="logo-text nav-label glowing-text">Citadel of Highflyers</span>
          </div>
          <button className="sidebar-toggle-desktop" onClick={() => setIsSidebarOpen(!isSidebarOpen)}>
             <Menu size={20} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {isSubTeacher && teachingClasses.length > 1 && (
            <label className="class-switch">
              <span>Working in</span>
              <select
                value={currentUser?.assignedClass ?? ''}
                disabled={switchingClass}
                onChange={async (e) => {
                  setSwitchingClass(true);
                  const { error } = await setActiveTeachingClass(e.target.value);
                  setSwitchingClass(false);
                  if (error) alert(error);
                }}
              >
                {teachingClasses.map((c) => <option key={c.className} value={c.className}>{c.className}</option>)}
              </select>
            </label>
          )}
          {navItems.filter(item => item.show).map((item, idx) => (
            <Link 
              key={`${item.path}-${idx}`} 
              to={item.path} 
              state={item.label === 'Messages' && unreadMessageCount > 0 ? messageNav(unreadTarget) : undefined}
              className={`nav-item ${location.pathname === item.path ? 'active' : ''}`}
              onClick={() => setIsMobileOpen(false)}
            >
              <span className="nav-icon">{item.icon}</span>
              <span className="nav-label">{item.label}</span>
              {item.label === 'Messages' && unreadMessageCount > 0 && (
                <span style={{ marginLeft: 'auto', minWidth: '20px', height: '20px', padding: '0 6px', borderRadius: '10px', background: 'var(--error-solid)', color: '#fff', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{unreadMessageCount}</span>
              )}
            </Link>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="logout-btn" onClick={handleLogout}>
            <LogOut size={20} />
            <span className="nav-label">Logout</span>
          </button>
        </div>
      </aside>

      {!portalLocked && <LoginPopups />}
      <main className="portal-main">
        <header className="portal-header glass">
          <div className="header-left">
            <button className="mobile-toggle" onClick={() => setIsMobileOpen(true)}>
              <Menu size={24} />
            </button>
            <h2>{title}</h2>
          </div>

          <div className="header-right">
            <div className="search-bar">
              <Search className="search-icon" size={18} />
              <input type="text" placeholder="Search for results, pupils..." />
            </div>
            
            <div className="header-actions">
              <button className="icon-btn" onClick={toggleTheme} title={themeLabel} aria-label={themeLabel}>
                {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
              </button>
              <button className="icon-btn" onClick={() => navigate('/portal/messages', { state: messageNav(unreadTarget) })} title={unreadMessageCount > 0 ? `${unreadMessageCount} new message${unreadMessageCount === 1 ? '' : 's'}` : 'Messages'} style={{ position: 'relative' }}>
                <MessageSquare size={20} />
                {unreadMessageCount > 0 && (
                  <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '18px', height: '18px', padding: '0 4px', borderRadius: '9px', background: 'var(--error-solid)', color: '#fff', fontSize: '10px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{unreadMessageCount}</span>
                )}
              </button>
              <button className="icon-btn" onClick={() => navigate('/portal/messages', { state: { view: 'notifications' } })} title="Notifications">
                <Bell size={20} />
                {notifications.length > 0 && <span className="notification-dot"></span>}
              </button>
              <div className="user-profile" onClick={() => navigate('/portal/profile')} style={{ cursor: 'pointer' }}>
                <div className="user-info">
                  <span className="user-name">{currentUser?.name || 'User'}</span>
                  <span className="user-role">{isTeacher ? 'Teacher' : isAdmin ? 'Administrator' : 'Pupil'}</span>
                </div>
                <div className="user-avatar">
                  {currentUser?.avatarUrl
                    ? <img src={currentUser.avatarUrl} alt={currentUser.name} style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                    : (currentUser ? getInitials(currentUser.name) : 'U')}
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="portal-content">
          {children}
        </div>
      </main>
    </div>
  );
};

export default PortalLayout;
