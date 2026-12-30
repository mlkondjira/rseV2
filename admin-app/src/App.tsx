import { useState } from 'react';
import { LoginScreen } from './components/LoginScreen';
import { Sidebar } from './components/Sidebar';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { ToastProvider } from './context/ToastContext';
import { AbsencesPage } from './pages/AbsencesPage';
import { AuditPage } from './pages/AuditPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { PostsPage } from './pages/PostsPage';
import { SchedulesPage } from './pages/SchedulesPage';
import type { PageId } from './types';

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Tableau de bord',
  employees: 'Employés',
  posts: 'Publications',
  schedules: 'Plannings',
  absences: 'Imprévus & Absences',
  emergency: 'Urgences & SST',
  audit: "Journal d'audit",
};

function AppShell() {
  const { user, isHrAdmin } = useAuth();
  const [page, setPage] = useState<PageId>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!user) return <LoginScreen />;

  const activePage: PageId = page === 'audit' && !isHrAdmin ? 'dashboard' : page;

  return (
    <div className="app">
      <Sidebar
        currentPage={activePage}
        open={sidebarOpen}
        onNavigate={setPage}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="main-layout">
        <header className="topbar">
          <button type="button" className="topbar-menu-btn" title="Menu" onClick={() => setSidebarOpen(true)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <h1 className="topbar-title">{PAGE_TITLES[activePage]}</h1>
          <div className="topbar-actions" />
        </header>
        <main className="page-container">
          {activePage === 'dashboard' && <DashboardPage onNavigate={setPage} />}
          {activePage === 'employees' && <EmployeesPage />}
          {activePage === 'posts' && <PostsPage />}
          {activePage === 'schedules' && <SchedulesPage />}
          {activePage === 'absences' && <AbsencesPage />}
          {activePage === 'emergency' && <EmergencyPage />}
          {activePage === 'audit' && isHrAdmin && <AuditPage />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ToastProvider>
  );
}
