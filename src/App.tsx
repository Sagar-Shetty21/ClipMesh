import { useAppStore } from './store/useAppStore';
import Sidebar from './components/Layout/Sidebar';
import TopBar from './components/Layout/TopBar';
import ConnectionPage from './pages/ConnectionPage';
import HistoryPage from './pages/HistoryPage';
import SettingsPage from './pages/SettingsPage';
import ErrorPage from './pages/ErrorPage';

export default function App() {
  const { currentPage } = useAppStore();

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar />
        <main className="flex-1 flex flex-col overflow-hidden bg-surface">
          {currentPage === 'connection' && <ConnectionPage />}
          {currentPage === 'history'    && <HistoryPage />}
          {currentPage === 'settings'   && <SettingsPage />}
          {currentPage === 'error'      && <ErrorPage />}
        </main>
      </div>
    </div>
  );
}
