# 🏏 Krikbuzz Live
### Real-Time Cricket Match Centre with AI

Krikbuzz Live is a real-time cricket match centre that provides live scores, ball-by-ball updates, over predictions, a fan leaderboard, interactive chat, and an AI-powered match assistant.

## 1. Project Features

| Feature | Description | Status |
|---|---|---|
| Live Scoreboard | Displays runs, wickets, overs and run rate | Implemented |
| Ball-by-Ball Updates | Real-time delivery updates | Implemented |
| WebSocket | Live updates and missed-ball replay | Implemented |
| Match Predictions | Predict next-over scoring range | Implemented |
| Leaderboard | Displays fan prediction scores | Implemented |
| Fan Chat | Match-based fan communication | Implemented |
| Chat Moderation | Blocks inappropriate messages | Implemented |
| AI Commentary | Generates delivery-based commentary | Implemented |
| Ask the Match | Answers questions using stored match data | Implemented |
| Innings Summary | Generates key innings highlights | Implemented |
| Wicket Notifications | Browser notifications for wickets | Implemented |
| Offline Scorecard | Accesses previously saved scorecard | Implemented |
| Voice Questions | Speech-based match questions | Implemented |

*Verify each status against the working application before submission.*

## 2. Technology Stack

- Frontend: React 19, Vite 8, CSS
- Backend: Node.js, Express.js
- Database: MongoDB, Mongoose
- Real-time: WebSocket (`ws`)
- Authentication: JWT, bcryptjs
- AI: Gemini, Groq, OpenRouter, OpenAI (configurable providers)
- Optional messaging: Redis Pub/Sub
- Testing: Node.js Test Runner

## 3. Project Setup

### Prerequisites

- Node.js 22+
- npm
- MongoDB
- Git

### Clone the repository

```bash
git clone https://github.com/shalini-0231/krikbuzz-live.git
cd krikbuzz-live
```

### Backend setup

```bash
cd backend
npm install
```

Create a `.env` file inside the backend directory using `.env.example`.

Start the backend:

```bash
npm run dev
```

Backend URL: `http://localhost:5000`

Health check: `http://localhost:5000/api/health`

### Frontend setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the frontend URL shown in the terminal, usually `http://localhost:5173`.

## 4. Environment Configuration

Create `backend/.env` using `backend/.env.example`.

Required and optional settings should be documented in the example file.

- MongoDB connection string
- JWT secret
- Server port
- AI provider and API key
- Optional Redis connection URL

**Security:** Never upload your actual `.env` file, passwords, JWT secrets, or API keys to GitHub.

## 5. Test Login Credentials

Use the following demo accounts if they have been created in your application.

| Account | Email | Password | Role |
|---|---|---|---|
| Admin | `[Admin demo email]` | `[Admin demo password]` | Admin |
| Fan | `[Fan demo email]` | `[Fan demo password]` | Fan |

If demo accounts are not pre-created, register using the signup page.

Do not publish real personal accounts or production credentials.

## 6. API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Server health |
| POST | `/api/auth/signup` | User registration |
| POST | `/api/auth/login` | User login |
| GET | `/api/matches` | List matches |
| GET | `/api/matches/:id/balls?since=:seq` | Retrieve ball history |
| POST | `/api/matches/:id/predictions` | Submit prediction |
| GET | `/api/matches/:id/leaderboard` | Retrieve leaderboard |
| POST | `/api/matches/:id/chat` | Send chat message |
| POST | `/api/matches/:id/ask` | Ask AI match assistant |
| POST | `/api/matches/:id/simulate` | Admin match simulation |

### WebSocket

```text
ws://localhost:5000/ws?matchId=demo&since=0
```

The WebSocket endpoint delivers live ball updates and supports replay from a previously received sequence number.

## 7. Testing

The project includes automated tests for:

- Cricket scoring and delivery logic.
- API contract validation.
- WebSocket communication and replay.
- Redis Pub/Sub integration.
- WebSocket load testing.

Run the tests using the scripts configured in `backend/package.json`.

Example commands (confirm these scripts exist before using):

```bash
npm test
```

Record your actual test results here:

| Test | Result |
|---|---|
| Unit and G1 tests | 9/9 passed (reported) |
| Contract and G2 tests | 7/7 passed (reported) |
| 50-client WebSocket load test | p95: 22 ms (reported) |

## 8. AI Usage Log

| AI Feature | AI Usage | Grounding / Safety |
|---|---|---|
| Ball Commentary | Generates short commentary for each delivery | Uses actual ball information |
| Ask the Match | Answers match-related questions | Uses stored match facts; refuses unsupported questions |
| Chat Moderation | Checks inappropriate messages | Blocks messages that violate moderation rules |
| Innings Summary | Generates innings highlights | Uses recorded innings information |

### AI fallback strategy

The application supports deterministic fallback responses when an external AI provider or API key is unavailable.

AI-generated commentary does not block the delivery update process.

AI answers are restricted to available match information to reduce unsupported claims.

### AI tools and providers

- Gemini
- Groq
- OpenRouter
- OpenAI

The configured provider depends on the environment variables.

## 9. Demo Match

The application includes an always-running demo match:

- Match ID: `demo`
- Teams: India vs Australia
- Format: T6
- Simulation: Continuously looping demo match

## 10. Documentation

- `README.md` – Project overview, installation, features and testing.
- `ARCHITECTURE.md` – Architecture diagram, data model and design trade-offs.

## 11. Author

**Shalini V**

B.Tech Information Technology

GitHub: https://github.com/shalini-0231/krikbuzz-live
