import { useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import { refreshAppState } from './lib/syncState';
import Sidebar from './components/Layout/Sidebar';
import TopBar from './components/Layout/TopBar';
import ConnectionPage from './pages/ConnectionPage';
import HistoryPage from './pages/HistoryPage';
import SettingsPage from './pages/SettingsPage';
import ProfilePage from './pages/ProfilePage';
import ErrorPage from './pages/ErrorPage';
import PairRequestModal from './components/ui/PairRequestModal';
import OpenLinkModal from './components/ui/OpenLinkModal';

export default function App() {
  const { currentPage } = useAppStore();

  // Reload authoritative backend state on every page/tab switch
  useEffect(() => {
    refreshAppState();
  }, [currentPage]);

  // Also refresh when the user brings the window back into focus
  useEffect(() => {
    const onFocus = () => { refreshAppState(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar />
        <main className="flex-1 flex flex-col overflow-hidden bg-surface">
          {currentPage === 'connection' && <ConnectionPage />}
          {currentPage === 'history'    && <HistoryPage />}
          {currentPage === 'settings'   && <SettingsPage />}
          {currentPage === 'profile'    && <ProfilePage />}
          {currentPage === 'error'      && <ErrorPage />}
        </main>
      </div>
      <PairRequestModal />
      <OpenLinkModal />
    </div>
  );
}
