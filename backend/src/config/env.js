require('dotenv').config();

const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  redisUrl: process.env.REDIS_URL || '',
  instanceId: process.env.INSTANCE_ID || `node-${process.pid}`,
  // Simulator settings
  enableSimulator: process.env.ENABLE_SIMULATOR !== 'false',
  simIntervalMs: Number(process.env.SIM_INTERVAL_MS) || 2500,
  inningsPauseMs: Number(process.env.INNINGS_PAUSE_MS) || 4000,
  matchResetPauseMs: Number(process.env.MATCH_RESET_PAUSE_MS) || 7000,
  oversPerInnings: Number(process.env.OVERS_PER_INNINGS) || 6,
  // Seeded admin credentials (role enforced strictly on server)
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@123',
  adminName: process.env.ADMIN_NAME || 'Match Admin',
  // Optional LLM providers (auto-detected if key is set)
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 3500,
  // Rate limits
  chatRateLimitMax: Number(process.env.CHAT_RATE_LIMIT_MAX) || 5,
  chatRateLimitWindowMs: Number(process.env.CHAT_RATE_LIMIT_WINDOW_MS) || 10000,
};

module.exports = config;

