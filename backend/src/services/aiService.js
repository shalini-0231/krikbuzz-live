const config = require('../config/env');
const {
  generateBallCommentaryFallback,
  buildInningsHighlightsFallback,
} = require('../utils/cricket');

function getConfiguredProvider() {
  if (config.geminiApiKey) return 'gemini';
  if (config.groqApiKey) return 'groq';
  if (config.openrouterApiKey) return 'openrouter';
  if (config.openaiApiKey) return 'openai';
  return null;
}

async function callLLM(systemPrompt, userPrompt, { temperature = 0.2, maxTokens = 220 } = {}) {
  const provider = getConfiguredProvider();
  if (!provider) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.aiTimeoutMs);

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? text.trim() : null;
    }

    let endpoint;
    let apiKey;
    let model;
    if (provider === 'groq') {
      endpoint = 'https://api.groq.com/openai/v1/chat/completions';
      apiKey = config.groqApiKey;
      model = config.groqModel;
    } else if (provider === 'openrouter') {
      endpoint = 'https://openrouter.ai/api/v1/chat/completions';
      apiKey = config.openrouterApiKey;
      model = config.openrouterModel;
    } else {
      endpoint = 'https://api.openai.com/v1/chat/completions';
      apiKey = config.openaiApiKey;
      model = config.openaiModel;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    return text ? text.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Extracts all numeric tokens (integers and decimals) from a string.
 */
function extractNumbers(text) {
  if (!text) return [];
  const matches = String(text).match(/\b\d+(?:\.\d+)?\b/g);
  return matches ? matches.map((n) => String(Number(n))) : [];
}

/**
 * Anti-hallucination guardrail: checks whether every number in `candidateText`
 * exists in the verified `facts` JSON (plus trivial structural numerals like 1, 2).
 */
function areNumbersGrounded(candidateText, facts) {
  const allowed = new Set(extractNumbers(JSON.stringify(facts)));
  // Common structural words/numbers in cricket commentary answers
  allowed.add('0');
  allowed.add('1');
  allowed.add('2');
  allowed.add('3');
  allowed.add('4');
  allowed.add('6');

  const used = extractNumbers(candidateText);
  return used.every((num) => allowed.has(num));
}

// ---------- M5: Chat Moderation ----------

const ABUSE_PATTERNS = [
  /\b(fuck|fuk|f\*ck|motherf|mf|bitch|b\*tch|bastard|asshole|dickhead|dick|cunt|whore|slut|prick|bullshit|shithead)\b/i,
  /\b(nigger|nigga|faggot|fag|retard|chink|paki|kike|spic)\b/i,
  /\b(kill yourself|kys|go die|i will kill|i'll kill|murder you|rape|hang yourself|shoot you)\b/i,
  /\b(chutiya|madarchod|behenchod|bhenchod|mc|bc|bhosdike|bsdk|harami|randi|gandu|laude|lode|kutta|kamina)\b/i,
  /\b(you are (stupid|dumb|trash|garbage|worthless|idiot|loser|scum))\b/i,
  /\b(idiot|moron|loser|scumbag|trash fan|shut up idiot)\b/i,
];

function normalizeForModeration(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[@]/g, 'a')
    .replace(/[0]/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[4]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/[7]/g, 't')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/[._\-*]+/g, '');
}

async function moderateChatMessage(text) {
  const raw = String(text || '').trim();
  const normalized = normalizeForModeration(raw);

  // Check raw text first (preserves word boundaries) and normalized text for obfuscated words
  for (const pattern of ABUSE_PATTERNS) {
    if (pattern.test(raw) || pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Abusive, hateful, or threatening language is not permitted in fan chat.',
        source: 'policy-filter',
      };
    }
  }

  // Block excessive shouting spam or scam link spam
  if (/https?:\/\/\S+|www\.\S+/i.test(raw) && /\b(free|crypto|bet|casino|win money|telegram|whatsapp)\b/i.test(raw)) {
    return {
      allowed: false,
      reason: 'Promotional or spam links are not allowed.',
      source: 'spam-filter',
    };
  }

  // Optional LLM moderation pass when configured
  const provider = getConfiguredProvider();
  if (provider) {
    const verdict = await callLLM(
      'You are a strict live-sports chat moderator. Reply ONLY "ALLOW" if the message is safe banter/cheering, or "BLOCK: <short reason>" if it contains abuse, slurs, harassment, hate speech, threats, sexual content, or spam. Do not explain further.',
      `Message: """${raw}"""`,
      { temperature: 0, maxTokens: 32 }
    );
    if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
      const reason = verdict.slice(verdict.indexOf(':') + 1).trim() || 'Blocked by AI moderation.';
      return { allowed: false, reason, source: provider };
    }
  }

  return { allowed: true, reason: null, source: provider || 'policy-filter' };
}

// ---------- M6a: Ball-by-Ball AI Commentary ----------

async function generateBallCommentary(ball, scorecard) {
  const fallback = generateBallCommentaryFallback(ball);
  const provider = getConfiguredProvider();
  if (!provider) {
    return { commentary: fallback, source: 'grounded-template' };
  }

  const ballFacts = {
    over: ball.overLabel,
    batter: ball.batter,
    bowler: ball.bowler,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
  };

  const result = await callLLM(
    'You are an energetic cricket commentator. Write EXACTLY ONE short punchy sentence (max 22 words) describing ONLY the ball provided in JSON. Never invent player history, speeds, distances, stadium details, or numbers not in the JSON.',
    `Ball JSON: ${JSON.stringify(ballFacts)}`,
    { temperature: 0.4, maxTokens: 60 }
  );

  if (result && result.length > 8 && result.length <= 220 && areNumbersGrounded(result, ballFacts)) {
    return { commentary: result.replace(/^["']|["']$/g, ''), source: provider };
  }

  return { commentary: fallback, source: 'grounded-template' };
}

// ---------- M6b: Grounded "Ask the Match" ----------

const UNANSWERABLE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|forecast|wind)\b/i,
  /\b(ticket|price|seat|broadcast|channel|tv|stream|hotstar|jio|star sports)\b/i,
  /\b(salary|net worth|wife|girlfriend|married|age|birthday|born|height|weight|religion|politics)\b/i,
  /\b(umpire|referee|commentator|coach|selector|captaincy history|world cup|ipl|career|odi|test match)\b/i,
  /\b(who will win|predict|guarantee|betting|odds|tomorrow|next match|last year|previous series|in 20\d{2})\b/i,
  /\b(pitch report|crowd|attendance|capacity|grass|dew|toss decision reason)\b/i,
  /\b(speed|km\/h|mph|swing|spin angle|distance|meters|drs|ultraedge|hawkeye|ball tracking)\b/i,
];

function isClearlyUnanswerable(question) {
  return UNANSWERABLE_PATTERNS.some((re) => re.test(question));
}

function answerDeterministically(question, facts) {
  const q = String(question || '').toLowerCase().trim();

  if (!q || q.length < 2) {
    return {
      answer: 'Please ask a question about the current match — for example: "Who is the top scorer?", "Current run rate?", or "Who has the most wickets?"',
      refused: false,
      grounded: true,
    };
  }

  if (isClearlyUnanswerable(q)) {
    return {
      answer:
        "I can only answer questions using this match's stored ball-by-ball data. I don't have information on that topic (such as weather, player biographies, ball speed, umpires, broadcasts, or future predictions).",
      refused: true,
      grounded: true,
    };
  }

  const noBallsYet =
    facts.innings1.batting.length === 0 && facts.innings2.batting.length === 0;

  if (/\b(score|status|situation|happening|summary|winning)\b/.test(q)) {
    if (noBallsYet) {
      return {
        answer: `${facts.title} is live, and the first ball has not been bowled yet.`,
        refused: false,
        grounded: true,
      };
    }
    const chasePart =
      facts.target !== null
        ? ` Chasing ${facts.target}, they need ${facts.runsNeeded} more run${facts.runsNeeded === 1 ? '' : 's'} from ${facts.ballsRemaining} ball${facts.ballsRemaining === 1 ? '' : 's'} (RRR ${facts.requiredRunRate}).`
        : '';
    return {
      answer: `${facts.score} at a run rate of ${facts.runRate}.${chasePart}`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(top scorer|most runs|highest scorer|leading run|best batter|orange cap|who scored most)\b/.test(q)) {
    if (!facts.topScorers || facts.topScorers.length === 0) {
      return {
        answer: 'No runs have been recorded yet in the stored match data.',
        refused: false,
        grounded: true,
      };
    }
    const top = facts.topScorers;
    if (top.length === 1) {
      const b = top[0];
      return {
        answer: `${b.name} (${b.team}) is the top scorer with ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}).`,
        refused: false,
        grounded: true,
      };
    }
    const names = top.map((b) => `${b.name} (${b.team}, ${b.runs} off ${b.balls})`).join(' and ');
    return {
      answer: `Tied at the top: ${names}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(most wicket|top wicket|leading wicket|best bowler|purple cap|wicket taker|wickets taken)\b/.test(q)) {
    if (!facts.topWicketTakers || facts.topWicketTakers.length === 0) {
      return {
        answer: 'No wickets have been taken yet in this match cycle.',
        refused: false,
        grounded: true,
      };
    }
    const list = facts.topWicketTakers
      .map((bw) => `${bw.name} (${bw.team}: ${bw.wickets}/${bw.runs} in ${bw.overs} ov, econ ${bw.economy})`)
      .join(', ');
    return {
      answer: `Leading wicket-taker${facts.topWicketTakers.length > 1 ? 's' : ''}: ${list}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(economy|economical|cheapest bowler|tightest bowler)\b/.test(q)) {
    if (!facts.bestEconomyBowler) {
      return {
        answer: 'No legal overs have been bowled yet to compute bowling economy.',
        refused: false,
        grounded: true,
      };
    }
    const bw = facts.bestEconomyBowler;
    return {
      answer: `${bw.name} (${bw.team}) has the best economy rate at ${bw.economy} (${bw.wickets}/${bw.runs} in ${bw.overs} overs).`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(run rate|crr|rrr|required rate|need|target|chase)\b/.test(q)) {
    if (facts.target !== null) {
      return {
        answer: `Current run rate is ${facts.runRate}. Target is ${facts.target}: ${facts.runsNeeded} needed from ${facts.ballsRemaining} balls (required run rate ${facts.requiredRunRate}).`,
        refused: false,
        grounded: true,
      };
    }
    return {
      answer: `Current run rate is ${facts.runRate} (${facts.score}). This is the first innings, so no chase target is set yet.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(six|sixes|6s|four|fours|4s|boundar)\b/.test(q)) {
    return {
      answer: `So far in this match: ${facts.totalFours} four${facts.totalFours === 1 ? '' : 's'} and ${facts.totalSixes} six${facts.totalSixes === 1 ? '' : 'es'} have been hit.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(extra|wide|no-ball|noball)\b/.test(q)) {
    return {
      answer: `Total extras recorded: ${facts.totalExtras} (Innings 1: ${facts.innings1.extras}, Innings 2: ${facts.innings2.extras}).`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(last|recent|previous)\b.*\b(ball|over|deliver)/.test(q)) {
    if (!facts.lastSixBalls || facts.lastSixBalls.length === 0) {
      return { answer: 'No deliveries have been bowled yet.', refused: false, grounded: true };
    }
    return {
      answer: `Recent deliveries: ${facts.lastSixBalls.join(', ')}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(batting|crease|striker|bowler|bowling now|on strike|who is playing)\b/.test(q)) {
    return {
      answer: `At the crease: ${facts.striker} (striker) and ${facts.nonStriker}. Current bowler: ${facts.currentBowler}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(wicket|fall of wicket|fow|out)\b/.test(q)) {
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    if (!activeInn.fallOfWickets || activeInn.fallOfWickets.length === 0) {
      return {
        answer: `No wickets have fallen in innings ${facts.currentInnings} yet (${facts.score}).`,
        refused: false,
        grounded: true,
      };
    }
    const list = activeInn.fallOfWickets
      .map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs} ov)`)
      .join(', ');
    return {
      answer: `Fall of wickets in innings ${facts.currentInnings}: ${list}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(over|overs)\b/.test(q)) {
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    if (!activeInn.oversBreakdown || activeInn.oversBreakdown.length === 0) {
      return { answer: 'No overs have started yet.', refused: false, grounded: true };
    }
    const list = activeInn.oversBreakdown
      .map((o) => `Ov ${o.over}: ${o.runs}r/${o.wickets}w (${o.balls.join(' ')})`)
      .join('; ');
    return {
      answer: `Innings ${facts.currentInnings} over breakdown — ${list}.`,
      refused: false,
      grounded: true,
    };
  }

  if (/\b(innings 1|first innings|1st innings)\b/.test(q)) {
    const inn = facts.innings1;
    return {
      answer: `Innings 1 (${inn.team}): ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}).`,
      refused: false,
      grounded: true,
    };
  }

  // Player-specific lookup by name match
  const allBatters = [...facts.innings1.batting, ...facts.innings2.batting];
  const allBowlers = [...facts.innings1.bowling, ...facts.innings2.bowling];
  const matchedBatter = allBatters.find(
    (b) => q.includes(b.name.toLowerCase()) || b.name.toLowerCase().split(' ').some((part) => part.length >= 4 && q.includes(part))
  );
  const matchedBowler = allBowlers.find(
    (b) => q.includes(b.name.toLowerCase()) || b.name.toLowerCase().split(' ').some((part) => part.length >= 4 && q.includes(part))
  );

  if (matchedBatter || matchedBowler) {
    const parts = [];
    if (matchedBatter) {
      parts.push(
        `${matchedBatter.name} batting: ${matchedBatter.runs} (${matchedBatter.balls}b, ${matchedBatter.fours}×4, ${matchedBatter.sixes}×6, SR ${matchedBatter.strikeRate}, ${matchedBatter.dismissal})`
      );
    }
    if (matchedBowler) {
      parts.push(
        `${matchedBowler.name} bowling: ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} ov (econ ${matchedBowler.economy})`
      );
    }
    return { answer: parts.join('. ') + '.', refused: false, grounded: true };
  }

  // Unknown / unsupported question — refuse honestly rather than guessing
  return {
    answer:
      `I can't answer that from the stored match data alone. Try asking about the score, top scorer, leading wicket-taker, run rate, target, boundaries, extras, fall of wickets, recent balls, or a specific player's stats.`,
    refused: true,
    grounded: true,
  };
}

async function answerMatchQuestion(question, facts) {
  const q = String(question || '').trim();
  if (!q) {
    return {
      answer: 'Please enter a question about the match.',
      grounded: true,
      refused: false,
      source: 'validator',
    };
  }

  // Layer 1: Hard refusal for clearly out-of-scope questions before calling any LLM
  if (isClearlyUnanswerable(q)) {
    const det = answerDeterministically(q, facts);
    return { ...det, source: 'guardrail-refusal' };
  }

  // Layer 2: Grounded LLM call with strict numeric verification
  const provider = getConfiguredProvider();
  if (provider) {
    const systemPrompt = [
      'You are Krikbuzz Live Match Analyst.',
      'Answer the fan question in 1-2 concise sentences using ONLY the Match Facts JSON below.',
      'STRICT RULES:',
      '1. Never invent, estimate, or round any statistic not directly present in the JSON.',
      '2. Never use external cricket knowledge or career stats.',
      '3. If the Match Facts JSON cannot answer the question, start your reply with "REFUSE:" followed by a brief polite explanation.',
    ].join('\n');

    const llmReply = await callLLM(
      systemPrompt,
      `Match Facts JSON:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`,
      { temperature: 0, maxTokens: 160 }
    );

    if (llmReply) {
      if (/^REFUSE:/i.test(llmReply)) {
        return {
          answer: llmReply.replace(/^REFUSE:\s*/i, '').trim(),
          grounded: true,
          refused: true,
          source: provider,
        };
      }
      // Layer 3: Reject if LLM hallucinated any number absent from facts
      if (areNumbersGrounded(llmReply, facts)) {
        return {
          answer: llmReply,
          grounded: true,
          refused: false,
          source: provider,
        };
      }
    }
  }

  // Reliable deterministic grounded engine fallback
  const det = answerDeterministically(q, facts);
  return { ...det, source: 'grounded-engine' };
}

// ---------- G2: Innings Summary (3 Highlights) ----------

async function generateInningsSummary(inningsStats) {
  const fallbackHighlights = buildInningsHighlightsFallback(inningsStats);
  const provider = getConfiguredProvider();
  if (!provider) {
    return { highlights: fallbackHighlights, source: 'grounded-template' };
  }

  const compactFacts = {
    team: inningsStats.battingTeam,
    runs: inningsStats.runs,
    wickets: inningsStats.wickets,
    overs: inningsStats.overs,
    runRate: inningsStats.runRate,
    extras: inningsStats.extras.total,
    batting: inningsStats.batting,
    bowling: inningsStats.bowling,
    fallOfWickets: inningsStats.fallOfWickets,
  };

  const reply = await callLLM(
    'Write EXACTLY 3 crisp single-line cricket innings highlights based ONLY on the provided JSON. Format as 3 lines without bullets or numbering. Never invent stats or numbers not in the JSON.',
    `Innings JSON: ${JSON.stringify(compactFacts)}`,
    { temperature: 0.2, maxTokens: 180 }
  );

  if (reply && areNumbersGrounded(reply, compactFacts)) {
    const lines = reply
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 3);
    if (lines.length === 3) {
      return { highlights: lines, source: provider };
    }
  }

  return { highlights: fallbackHighlights, source: 'grounded-template' };
}

module.exports = {
  getConfiguredProvider,
  extractNumbers,
  areNumbersGrounded,
  moderateChatMessage,
  generateBallCommentary,
  answerMatchQuestion,
  generateInningsSummary,
  isClearlyUnanswerable,
};

