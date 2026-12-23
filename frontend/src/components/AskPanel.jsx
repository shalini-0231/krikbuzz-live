import { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current run rate?',
  'Will it rain tomorrow?',
];

export default function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  const supportsVoice =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const ask = async (qText) => {
    const clean = (qText ?? question).trim();
    if (!clean) return;
    setError(null);
    setLoading(true);
    setQuestion('');

    try {
      const res = await apiFetch(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: clean },
      });
      setHistory((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: clean,
          answer: res.answer,
          refused: Boolean(res.refused),
          grounded: Boolean(res.grounded),
          source: res.source,
        },
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!supportsVoice) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice input. Try typing your question.');
    };
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        ask(transcript);
      }
    };

    recognitionRef.current = rec;
    rec.start();
  };

  return (
    <section className="card" aria-label="Ask the match AI analyst">
      <div className="card-header">
        <h2 className="card-title">
          <Sparkles size={16} color="#7dd3fc" />
          Ask the Match
        </h2>
        <span className="badge sky">
          <ShieldCheck size={11} /> Grounded data
        </span>
      </div>

      <div className="card-body">
        <div className="scroll-pane" style={{ maxHeight: 240 }} aria-live="polite">
          {history.length === 0 ? (
            <div className="empty-state" style={{ padding: '14px 8px' }}>
              Ask anything backed by live ball-by-ball stats. Questions outside match data are honestly refused.
            </div>
          ) : (
            history.map((item) => (
              <div key={item.id} className="qa-item">
                <div className="qa-q">{item.question}</div>
                <div className={`qa-a ${item.refused ? 'refused' : ''}`}>
                  <div>{item.answer}</div>
                  <div className="qa-meta">
                    <span className={`badge ${item.refused ? 'gold' : 'emerald'}`}>
                      {item.refused ? 'Out of scope · Refused' : 'Grounded in DB'}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
          {loading && (
            <div className="skeleton" style={{ height: 46, width: '78%' }} />
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
          className="input-row"
        >
          <label htmlFor="ask-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-input"
            type="text"
            className="text-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={listening ? 'Listening…' : 'Ask e.g. "Who is the top scorer?"'}
            disabled={loading}
          />
          {supportsVoice && (
            <button
              type="button"
              className={`btn btn-icon mic-btn ${listening ? 'listening' : ''}`}
              onClick={toggleVoice}
              aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
              title="Voice Ask the Match"
            >
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-icon"
            disabled={loading || !question.trim()}
            aria-label="Submit question"
          >
            <Send size={15} />
          </button>
        </form>

        <div className="chip-row">
          {SUGGESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip-btn"
              onClick={() => ask(q)}
              disabled={loading}
            >
              {q}
            </button>
          ))}
        </div>

        {error && <div className="inline-error" role="alert">{error}</div>}
      </div>
    </section>
  );
}

