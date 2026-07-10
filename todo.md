# 📋 Rant Project Roadmap & TODO List

This document tracks the tasks required to build **Rant - Personal AI Memory Operating System**. The project is split into logical implementation phases.

---

## 🏗️ Phase 1: Project Setup & Initialization
- [x] **1.1 Backend Project Setup**
  - [x] Initialize Python environment (FastAPI, Uvicorn, Pydantic, SQLAlchemy).
  - [x] Configure `.env` file structure (Gemini API key, database credentials, CORS settings).
  - [x] Setup folder structure (`backend/app/`, `backend/app/api/`, `backend/app/core/`, `backend/app/services/`, `backend/app/models/`).
- [x] **1.2 Frontend Project Setup**
  - [x] Create Next.js project with TypeScript, Tailwind CSS, and Lucide icons.
  - [x] Establish styling foundations (premium dark-theme colors, Outfit/Inter typography, custom scrollbars).
  - [x] Configure API client/Axios helper to connect to backend.

---

## 🗄️ Phase 2: Database & Storage Engine Configuration
- [x] **2.1 Relational Storage (PostgreSQL)**
  - [x] Set up database adapter supporting both hosted cloud PG (Supabase/Neon) and self-hosted instances.
  - [x] Define schemas for `users`, `rants` (raw transcriptions), and `settings`.
- [x] **2.2 Graph Database (Kùzu)**
  - [x] Initialize Kùzu graph database instance.
  - [x] Define node schemas: `Person`, `Project`, `Goal`, `Event`, `Idea`, `Task`, `Belief`, `Place`, `Organization`, `Episode`.
  - [x] Define relationship edges schemas: `KNOWS` (Person-Person), `WORKS_ON` (Person-Project), `ASSOCIATED_WITH` (Entity-Event), `HAS_GOAL` (Person/Project-Goal), etc.
- [x] **2.3 Vector Database (ChromaDB)**
  - [x] Configure ChromaDB client.
  - [x] Create collection for indexing raw rants and extracted entities.
  - [x] Set up Gemini Embedding model helper to generate vector representations.

---

## 🧠 Phase 3: Ingestion Pipeline ("Hold to Rant" Engine)
- [x] **3.1 Speech-to-Text & Ingestion Endpoints**
  - [x] Create POST `/api/rants` endpoint to accept raw voice/text inputs.
  - [x] Store raw text in PostgreSQL.
- [x] **3.2 Gemini Extraction Engine**
  - [x] Write prompts utilizing Gemini's structured output capability (JSON Schema) to extract entities (nodes) and relations (edges) from rants.
  - [x] Store extracted entities and links in Kùzu Graph Database.
  - [x] Generate vector embeddings for the raw rant text and store in ChromaDB with metadata.

---

## 🗺️ Phase 4: Memory Map & Entities API
- [x] **4.1 Kùzu Graph API Queries**
  - [x] Implement endpoints to traverse nodes and fetch related entities.
  - [x] Create GET `/api/memory-map` to return nodes and links formatted for visualization tools.
- [x] **4.2 Memory Cards & Timeline API**
  - [x] Create GET `/api/entities/{entity_id}` to fetch full entity profile (start date, connection counts, related entities, mentioning rants).
  - [x] Create GET `/api/timeline` to fetch chronological timeline of rants, grouped by date.
  - [x] Create DELETE `/api/entities/{entity_id}` and `/api/rants/{rant_id}` for user deletion/editing capabilities.

---

## 💬 Phase 5: Context-Aware Chat & Retrieval Router
- [x] **5.1 Retrieval Router**
  - [x] Implement query analysis (extract keywords and intent from user message).
  - [x] Query ChromaDB for semantically similar raw rants.
  - [x] Query Kùzu graph to traverse connected nodes related to the identified keywords.
- [x] **5.2 Prompt Context Builder**
  - [x] Build a consolidated context prompt: Inject raw rants + entity cards + graph relations.
  - [x] Send payload to Gemini.
  - [x] Implement streaming response API (Server-Sent Events) to return the response to the user.

---

## 🪞 Phase 6: Open Loops & Reflection Engine
- [x] **6.1 Open Loops Extractor**
  - [x] Extract and flag unresolved tasks/promises (e.g. "I should call Rahul tomorrow") during the Phase 3 ingestion pipeline.
  - [x] Create GET/PUT `/api/tasks` endpoints to list and mark extracted tasks as completed.
- [x] **6.2 Reflection Engine (Background Worker)**
  - [x] Set up cron/scheduled tasks (or a manual trigger endpoint) to run analytics over the graph.
  - [x] Let Gemini analyze historical memories for pattern extraction (e.g., project frequency, learning streaks, productivity drop-offs).
  - [x] Create GET `/api/reflections` endpoint.

---

## 🎨 Phase 7: Frontend UI Implementation (Next.js)
- [x] **7.1 Ingestion Dashboard**
  - [x] Premium, dark-themed dashboard layout.
  - [x] Interactive "Hold to Rant" button using Browser Speech Recognition API (with visual audio waves/animations).
  - [x] Natural language text-input option.
- [x] **7.2 Timeline & Memory Cards**
  - [x] Vertical timeline layout with expandable rants and entity chips.
  - [x] Pop-over/Modal detail views for "Memory Cards" showing graphs and timelines.
- [x] **7.3 Memory Map Visualization**
  - [x] Dynamic nodes-and-links graph visualizer (using D3, React Flow, or Canvas API).
  - [x] Node search, hover info cards, and click-to-traverse mechanics.
- [x] **7.4 Context-Aware Chat Interface**
  - [x] Chat UI with citations showing what context memories/entities Gemini pulled to answer the prompt.
  - [x] Browser Text-to-Speech voice response toggle.
- [x] **7.5 Open Loops & Settings**
  - [x] Interface to list, toggle, and filter active open loops/todos.
  - [x] Settings page to configure Gemini Key, Google Auth, and database selector (hosted cloud vs local Postgres connection).

---

## 🧪 Phase 8: Integration, Optimization & Deployment
- [x] **8.1 End-to-End Testing & Refinement**
  - [x] Validate flow from voice input -> transcription -> Gemini extraction -> Graph/Vector store -> Retrieval Chat.
  - [x] Optimize database indexing and graph traversal latency.
- [x] **8.2 Verification & Launch**
  - [x] Create basic build setup (`Dockerfile` or deploy scripts).
  - [x] Verify production bundles compile without TS errors.
