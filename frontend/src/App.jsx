import { useEffect, useState } from 'react';
import {
  Activity,
  ClipboardList,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Target,
  WifiOff,
} from 'lucide-react';
import { apiFetch } from './lib/api';
import { useMatchLive } from './hooks/useMatchLive';
import Header from './components/Header';
import Scoreboard from './components/Scoreboard';
import AdminBar from './components/AdminBar';
import BallFeed from './components/BallFeed';
import ScorecardPanel from './components/ScorecardPanel';
import PredictionsPanel from './components/PredictionsPanel';
import ChatPanel from './components/ChatPanel';
import AskPanel from './components/AskPanel';
import AuthModal from './components/AuthModal';

const TABS = [
  { id: 'feed', label: 'Feed', icon: Activity },
  { id: 'scorecard', label: 'Score', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

const AUTH_STORAGE_KEY = 'krikbuzz_auth';

function loadSavedAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

export default function App() {
  const matchId = 'demo';
  const [auth, setAuth] = useState(loadSavedAuth);
  const [showAuth, setShowAuth] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    try {
      return localStorage.getItem('krikbuzz_notify') === 'true';
    } catch {
      return false;
    }
  });

  // Verify saved token on mount
  useEffect(() => {
    if (!auth.token) return;
    apiFetch('/api/auth/me', { token: auth.token })
      .then((res) => {
        setAuth((prev) => ({ ...prev, user: res.user }));
      })
      .catch(() => {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        setAuth({ token: null, user: null });
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const live = useMatchLive(matchId, auth.token, notificationsEnabled);

  const handleAuthSuccess = (token, user) => {
    const next = { token, user };
    setAuth(next);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
  };

  const handleLogout = () => {
    setAuth({ token: null, user: null });
    localStorage.removeItem(AUTH_STORAGE_KEY);
    live.setMyPredictions([]);
  };

  const handleToggleNotifications = async () => {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      localStorage.setItem('krikbuzz_notify', 'false');
      return;
    }
    if (typeof Notification === 'undefined') return;
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    const granted = permission === 'granted';
    setNotificationsEnabled(granted);
    localStorage.setItem('krikbuzz_notify', String(granted));
  };

  const handleTabKeyDown = (e, idx) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="sr-only">
        Skip to live match centre
      </a>

      <Header
        user={auth.user}
        connectionStatus={live.connectionStatus}
        notificationsEnabled={notificationsEnabled}
        onToggleNotifications={handleToggleNotifications}
        onOpenAuth={() => setShowAuth(true)}
        onLogout={handleLogout}
      />

      <main id="main-content" className="main-container">
        {live.error && (
          <div className="inline-error" role="alert" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <WifiOff size={15} />
              {live.error}
            </span>
            <button type="button" className="btn btn-sm" onClick={live.reload}>
              <RefreshCw size={13} />
              Retry
            </button>
          </div>
        )}

        <Scoreboard
          match={live.match}
          scorecard={live.scorecard}
          alertBanner={live.alertBanner}
          lastUpdatedAt={live.lastUpdatedAt}
        />

        {auth.user?.role === 'admin' && (
          <AdminBar
            matchId={matchId}
            match={live.match}
            token={auth.token}
            onMatchUpdated={live.setMatch}
          />
        )}

        <nav className="tab-bar mobile-only" role="tablist" aria-label="Match centre sections">
          {TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                className={`tab-btn ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <Icon size={17} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="content-grid">
          <div className="desktop-stack">
            <div className={activeTab !== 'feed' ? 'panel-mobile-hidden' : ''}>
              <BallFeed
                balls={live.balls}
                inningsSummaries={live.inningsSummaries}
                loading={live.loading}
              />
            </div>

            <div className={activeTab !== 'scorecard' ? 'panel-mobile-hidden' : ''}>
              <ScorecardPanel scorecard={live.scorecard} />
            </div>
          </div>

          <div className="desktop-stack">
            <div className={activeTab !== 'predict' ? 'panel-mobile-hidden' : ''}>
              <PredictionsPanel
                matchId={matchId}
                scorecard={live.scorecard}
                user={auth.user}
                token={auth.token}
                leaderboard={live.leaderboard}
                myPredictions={live.myPredictions}
                onPredictionSaved={live.refreshMyPredictions}
                onRequireAuth={() => setShowAuth(true)}
              />
            </div>

            <div className={activeTab !== 'chat' ? 'panel-mobile-hidden' : ''}>
              <ChatPanel
                matchId={matchId}
                messages={live.chatMessages}
                user={auth.user}
                token={auth.token}
                onRequireAuth={() => setShowAuth(true)}
              />
            </div>

            <div className={activeTab !== 'ask' ? 'panel-mobile-hidden' : ''}>
              <AskPanel matchId={matchId} />
            </div>
          </div>
        </div>
      </main>

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}
