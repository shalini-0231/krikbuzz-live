# 🏏 Krikbuzz Live – System Architecture

## 1. System Overview

Krikbuzz Live is a real-time cricket match centre designed to provide live match updates, ball-by-ball commentary, fan predictions, leaderboard rankings, interactive chat, and AI-powered match assistance.

The application follows a layered client-server architecture consisting of five major layers:

1. Presentation Layer
2. Application Layer
3. Real-Time Communication Layer
4. AI Services Layer
5. Data Layer

The frontend communicates with the backend through REST APIs and WebSocket connections. MongoDB provides persistent data storage, while the AI service handles intelligent match-related operations.

---

## 2. System Architecture Diagram

```mermaid
flowchart TB

    subgraph CLIENT["1. PRESENTATION LAYER"]
        FAN["Fan"]
        ADMIN["Admin"]
        UI["React 19 + Vite Frontend"]
        FAN --> UI
        ADMIN --> UI
    end

    subgraph SERVER["2. APPLICATION LAYER"]
        API["Express REST API"]
        AUTH["Authentication & RBAC"]
        MATCH["Match & Scoring Service"]
        PRED["Prediction & Leaderboard"]
        CHAT["Fan Chat & Moderation"]
        SIM["Ball Simulator"]
    end

    subgraph REALTIME["3. REAL-TIME COMMUNICATION LAYER"]
        WS["WebSocket Hub"]
        REPLAY["Sequence-Based Replay"]
        REDIS["Redis Pub/Sub (Optional)"]
    end

    subgraph AI["4. AI SERVICES LAYER"]
        AIS["AI Service"]
        COMMENT["AI Commentary"]
        ASK["Ask the Match"]
        SUMMARY["Innings Summary"]
        MOD["AI Moderation"]
    end

    subgraph DATA["5. DATA LAYER"]
        DB[("MongoDB Database")]
        USER["User"]
        MATCHDB["Match"]
        BALL["Ball"]
        PREDDB["Prediction"]
        CHATDB["ChatMessage"]
    end

    UI -->|"HTTP Requests"| API
    UI <-->|"WebSocket Events"| WS

    API --> AUTH
    API --> MATCH
    API --> PRED
    API --> CHAT

    SIM --> MATCH

    AUTH --> DB
    MATCH --> DB
    PRED --> DB
    CHAT --> DB

    MATCH -->|"New Delivery"| WS
    WS --> REPLAY
    WS <-->|"Cross-Instance Events"| REDIS

    MATCH --> AIS
    CHAT --> AIS

    AIS --> COMMENT
    AIS --> ASK
    AIS --> SUMMARY
    AIS --> MOD

    DB --- USER
    DB --- MATCHDB
    DB --- BALL
    DB --- PREDDB
    DB --- CHATDB
```

---

## 3. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React 19 | User interface |
| Build Tool | Vite 8 | Frontend development and build |
| Styling | CSS | Responsive interface |
| Backend | Node.js | Server-side runtime |
| API Framework | Express.js | REST API development |
| Database | MongoDB | Persistent data storage |
| ODM | Mongoose | Database modelling |
| Real-Time Communication | WebSocket (`ws`) | Live match updates |
| Authentication | JWT | User authentication |
| Password Security | bcryptjs | Password hashing |
| AI Integration | Gemini, Groq, OpenRouter, OpenAI | AI-powered features |
| Messaging | Redis Pub/Sub (optional) | Cross-instance event distribution |
| Testing | Node.js Test Runner | Automated testing |

---

## 4. Architecture Components

### 4.1 Presentation Layer

The presentation layer is developed using React 19 and Vite.

It provides the interface through which fans and administrators interact with the application.

**Responsibilities:**
- Display live cricket scores and match information.
- Show ball-by-ball updates.
- Allow fans to submit over predictions.
- Display leaderboard rankings.
- Provide match-based fan chat.
- Allow users to ask questions through the AI match assistant.
- Display AI-generated commentary.
- Support mobile and desktop layouts.
- Provide offline scorecard access and wicket notifications.

### 4.2 Application Layer

The application layer is developed using Node.js and Express.js.

It manages the application's business logic and processes requests from the frontend.

**Main modules:**

**Authentication and Role Management**
- Handles user registration and login.
- Uses JWT for authentication.
- Supports fan and admin roles.
- Enforces role-based permissions on the backend.

**Match and Scoring Service**
- Manages match information.
- Processes cricket deliveries.
- Calculates runs, wickets, overs, and run rate.
- Maintains delivery sequence numbers.
- Stores ball-by-ball records.

**Prediction and Leaderboard Service**
- Accepts predictions for the next over.
- Supports three prediction buckets: 0–5, 6–10, and 11+.
- Locks predictions when the target over starts.
- Calculates points based on prediction accuracy.
- Updates leaderboard rankings.

**Fan Chat Service**
- Handles match-based chat messages.
- Applies message rate limits.
- Validates and moderates messages before accepting them.

**Ball Simulator**
- Generates deliveries for the demo match.
- Updates the match score.
- Stores delivery information.
- Triggers real-time events.

### 4.3 Real-Time Communication Layer

The real-time layer uses the native Node.js WebSocket library (`ws`).

It allows connected users to receive match updates without repeatedly refreshing the page.

**Responsibilities:**
- Establish WebSocket connections.
- Maintain match-specific connections.
- Broadcast new ball events to connected users.
- Deliver events using increasing sequence numbers.
- Support reconnection and missed-delivery replay.
- Prevent duplicate delivery processing.
- Support optional Redis Pub/Sub for communication between multiple backend instances.

**Reconnection Workflow:**

1. The frontend tracks the last received delivery sequence number.
2. When disconnected, the client reconnects using the `since` parameter.
3. The backend retrieves deliveries after that sequence number.
4. Missed deliveries are sent in the correct order.
5. The client resumes receiving live updates.

This approach helps maintain continuity even when a fan temporarily loses the connection.

### 4.4 AI Services Layer

The AI service integrates configurable LLM providers to support intelligent cricket-related features.

**AI Commentary**
- Generates short commentary for each delivery.
- Uses actual delivery information as input.
- Provides a deterministic fallback when an external AI provider is unavailable.
- Keeps AI processing separate from the critical live-update path.

**Ask the Match**
- Accepts natural-language questions from users.
- Retrieves relevant stored match information.
- Generates answers grounded in available match facts.
- Refuses questions that cannot be answered from the available data.

**AI Chat Moderation**
- Checks messages for inappropriate content.
- Identifies abusive language, harassment, threats, and spam.
- Rejects messages that violate moderation rules.

**Innings Summary**
- Generates a summary of completed innings.
- Identifies important match highlights.
- Uses recorded innings information.

**Supported AI Providers:**
- Google Gemini
- Groq
- OpenRouter
- OpenAI

The application can use deterministic fallback responses when an external AI provider or API key is unavailable.

### 4.5 Data Layer

MongoDB is used for persistent data storage, with Mongoose for schema modelling.

The main collections are:

- User
- Match
- Ball
- Prediction
- ChatMessage

These collections store application information and support match history, user activity, and prediction scoring.

---

## 5. Database Design

### 5.1 User Collection

Stores registered user information.

| Field | Description |
|---|---|
| `_id` | Unique user ID |
| `name` | User name |
| `email` | User email |
| `password` | Hashed password |
| `role` | Fan or admin |

### 5.2 Match Collection

Stores match details and current score information.

| Field | Description |
|---|---|
| `_id` | Match ID |
| `teams` | Participating teams |
| `format` | Match format |
| `status` | Current match status |
| `scorecard` | Current score information |
| `lastSeq` | Latest delivery sequence number |

### 5.3 Ball Collection

Stores individual delivery records.

| Field | Description |
|---|---|
| `_id` | Unique delivery ID |
| `matchId` | Associated match |
| `seq` | Delivery sequence number |
| `innings` | Innings number |
| `over` | Over number |
| `runs` | Runs scored |
| `wicket` | Wicket information |
| `extras` | Extra runs and type |
| `timestamp` | Delivery timestamp |

### 5.4 Prediction Collection

Stores fan predictions and their scores.

| Field | Description |
|---|---|
| `_id` | Prediction ID |
| `userId` | Associated user |
| `matchId` | Associated match |
| `innings` | Innings number |
| `over` | Target over |
| `bucket` | Predicted run range |
| `points` | Earned prediction points |

### 5.5 ChatMessage Collection

Stores fan chat messages.

| Field | Description |
|---|---|
| `_id` | Message ID |
| `userId` | Sender ID |
| `matchId` | Associated match |
| `text` | Message content |
| `timestamp` | Message creation time |

*Note: These tables represent the logical data model. Refer to the actual Mongoose schemas for exact field names and data types.*

---

## 6. Important System Workflows

### 6.1 Live Match Update Workflow

1. The ball simulator generates a cricket delivery.
2. The backend processes the delivery.
3. The delivery is stored in MongoDB.
4. The match score and sequence number are updated.
5. The WebSocket hub broadcasts the delivery.
6. Connected frontend clients receive the update.
7. The scoreboard and ball-by-ball feed are refreshed.

### 6.2 Prediction Workflow

1. A fan selects a predicted run bucket for the next over.
2. The backend validates the prediction.
3. The prediction is saved in MongoDB.
4. Predictions are locked when the target over begins.
5. After the over completes, the prediction is evaluated.
6. Points are awarded based on the result.
7. The leaderboard is updated.

**Prediction scoring:**

| Result | Points |
|---|---:|
| Exact prediction | 10 |
| Adjacent prediction | 3 |
| Incorrect prediction | 0 |

### 6.3 Fan Chat Workflow

1. A fan submits a chat message.
2. The backend checks message validity.
3. Rate limiting is applied.
4. AI moderation checks for inappropriate content.
5. Valid messages are stored in MongoDB.
6. Accepted messages are made available to the match chat.

### 6.4 Ask the Match Workflow

1. The user submits a question.
2. The backend receives the question.
3. Relevant match facts are retrieved from stored data.
4. The AI service generates a response using the available facts.
5. The answer is checked against the available information.
6. The response is returned to the frontend.

---

## 7. Design Decisions and Trade-offs

| Design Decision | Reason | Trade-off |
|---|---|---|
| React frontend | Component-based and reusable UI | Requires frontend state management |
| Express REST API | Simple and structured API development | Requires separate real-time communication |
| WebSocket communication | Supports low-latency live updates | Requires connection and reconnection handling |
| MongoDB | Flexible document-based data model | Requires careful indexing and data consistency |
| Sequence-based replay | Recovers missed ball updates | Requires reliable sequence management |
| Native `ws` library | Provides standard WebSocket support | Requires custom connection management |
| Redis Pub/Sub (optional) | Enables cross-instance event distribution | Adds infrastructure complexity |
| JWT authentication | Stateless authentication mechanism | Requires secure token handling |
| AI fallback responses | Maintains core functionality without an external AI provider | Less flexible than LLM-generated responses |
| Server-side RBAC | Protects administrative operations | Requires authorization checks on protected routes |

---

## 8. Security and Reliability

The application includes several mechanisms to improve security and reliability.

- Passwords are hashed using bcryptjs.
- JWT-based authentication protects user-specific operations.
- Role-based access control restricts administrative actions.
- Environment variables are used for sensitive configuration.
- Chat messages are validated and moderated.
- Rate limiting helps prevent chat spam.
- Delivery sequence numbers support missed-event recovery.
- AI fallback responses help maintain functionality when external providers are unavailable.

---

## 9. Scalability Considerations

The system is designed with the following scalability considerations:

- WebSocket-based communication reduces the need for repeated polling.
- Sequence-based replay helps clients recover after temporary disconnections.
- MongoDB provides persistent storage for match and user data.
- Optional Redis Pub/Sub supports event distribution across multiple backend instances.
- AI operations are separated from the core live scoring path to reduce their impact on live updates.

---

## 10. Conclusion

Krikbuzz Live combines real-time cricket updates, interactive fan engagement, persistent data storage, and AI-powered assistance in one platform.

Its layered architecture separates frontend presentation, backend business logic, real-time communication, AI processing, and data storage.

This design helps provide a responsive cricket experience while supporting reliable delivery updates, prediction scoring, fan interaction, and intelligent match assistance.
