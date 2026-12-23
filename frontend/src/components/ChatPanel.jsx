import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';

const QUICK_CHEERS = ['SIX! 🔥', 'What a ball! 👏', 'Come on India!', 'WICKET!!'];

export default function ChatPanel({ matchId, messages, user, token, onRequireAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [errorType, setErrorType] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const sendMessage = async (msgText) => {
    const clean = (msgText ?? text).trim();
    if (!clean) return;
    setError(null);
    setErrorType(null);

    if (!token) {
      onRequireAuth();
      return;
    }

    setSending(true);
    try {
      await apiFetch(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        token,
        body: { text: clean },
      });
      setText('');
    } catch (err) {
      setError(err.message);
      setErrorType(err.status === 422 ? 'mod' : err.status === 429 ? 'rate' : 'err');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage();
  };

  return (
    <section className="card" aria-label="Live fan chat">
      <div className="card-header">
        <h2 className="card-title">
          <MessageSquare size={16} color="var(--emerald-bright)" />
          Fan Chat
        </h2>
        <span className="badge">AI moderated · 5/10s</span>
      </div>

      <div className="card-body">
        <div
          ref={listRef}
          className="scroll-pane"
          role="log"
          aria-live="polite"
          aria-label="Chat messages"
        >
          {messages.length === 0 ? (
            <div className="empty-state" style={{ padding: '18px 8px' }}>
              Stadium is quiet — drop the first cheer!
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="chat-bubble">
                <div className="chat-bubble-head">
                  <strong>
                    {m.userName}
                    {m.userRole === 'admin' && (
                      <span className="role-badge" style={{ marginLeft: 6 }}>Admin</span>
                    )}
                  </strong>
                  <span className="tabular">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div>{m.text}</div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit} className="input-row">
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-input"
            type="text"
            className="text-input"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? 'Cheer with fellow fans…' : 'Sign in to join fan chat…'}
            disabled={sending}
          />
          <button
            type="submit"
            className="btn btn-primary btn-icon"
            disabled={sending || !text.trim()}
            aria-label="Send chat message"
          >
            <Send size={15} />
          </button>
        </form>

        <div className="chip-row">
          {QUICK_CHEERS.map((cheer) => (
            <button
              key={cheer}
              type="button"
              className="chip-btn"
              onClick={() => sendMessage(cheer)}
              disabled={sending}
            >
              {cheer}
            </button>
          ))}
        </div>

        {error && (
          <div className="inline-error" role="alert">
            {errorType === 'mod' ? <ShieldAlert size={15} /> : <AlertTriangle size={15} />}
            <span>
              {errorType === 'mod' ? 'Blocked by moderation: ' : ''}
              {error}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

