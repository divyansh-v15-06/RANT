# 🎤 Rant

> **Just rant. I'll remember.**

Rant is a personal AI memory operating system that continuously learns about **you**.

Instead of forgetting every conversation, Rant builds a persistent understanding of your life by remembering your projects, goals, ideas, people you meet, and experiences.

Simply talk.

Rant remembers everything important.

---

# Why?

Every AI assistant has the same problem.

```
New Chat

↓

"Hi, I'm working on..."

↓

Explain everything again.
```

Rant changes that.

Every conversation makes your assistant smarter because it continuously builds your personal memory.

Whether you're:

* venting after a bad day,
* brainstorming startup ideas,
* tracking projects,
* preparing for interviews,
* documenting your learning,

Rant already knows the context.

---

# ✨ Features

## 🎙 Hold to Rant

The fastest way to capture your thoughts.

No titles.

No folders.

No templates.

No note organization.

Just press and hold the microphone.

Talk naturally.

Examples:

> "Today I met Rahul at GDG."

> "I'm thinking about rewriting the backend in Rust."

> "Spent four hours debugging Docker networking."

Speech is automatically converted into text and stored.

---

## ✍️ Type Naturally

Not every thought needs your voice.

Simply type like you're chatting with a friend.

Everything is treated exactly like a voice rant.

---

## 🧠 Persistent Memory

Every rant becomes part of your long-term memory.

Rant remembers:

* 👤 People
* 🚀 Projects
* 💡 Ideas
* 🎯 Goals
* 📅 Events
* 📍 Places
* 🏢 Organizations
* ✅ Open Tasks
* 📖 Episodes
* 🧠 Beliefs & Preferences

Instead of storing isolated notes, Rant connects them together.

---

## 💬 Context-Aware AI Chat

Chat normally.

Behind the scenes, Rant:

1. Searches your memories.
2. Finds relevant context.
3. Builds a personalized prompt.
4. Sends it to Gemini.
5. Returns an answer that already knows your situation.

No more repeating yourself.

---

## 🗺 Memory Map

See everything Rant knows.

Browse your entire memory graph.

Examples:

```
Projects

• Echo
• GhostFence
• AgroChain

People

• Rahul
• Ayush

Goals

• Internship
• Learn Rust

Organizations

• GDG
• OpenAI
```

Clicking any item shows:

* First mention
* Last mention
* Related memories
* Connected people
* Connected projects
* Timeline

The Memory Map makes the AI's knowledge transparent and editable.

---

## 📌 Open Loops

Whenever you casually mention something unfinished,

> "Need to finish the README tomorrow."

or

> "I should apply for GSoC."

Rant automatically extracts it.

A dedicated page shows every unfinished promise.

```
Pending

• Finish Echo README

• Apply for internship

• Fix Docker issue

• Call Rahul
```

No manual todo lists.

---

## 📖 Memory Timeline

Travel through your memories.

```
Today

↓

Yesterday

↓

Last Week

↓

Last Month

↓

2026

↓

2025
```

Click any day to revisit everything you talked about.

---

## ⭐ Memory Cards

Every important entity gets its own profile.

Example

```
Project

Echo

Started
July 2026

Mentions
83

Connected People
Rahul
Ayush

Related Goals
Launch MVP
```

or

```
Person

Rahul

Met
June 2026

Organization
GDG

Projects
Echo

Last Mention
Yesterday
```

Instead of remembering text, Rant remembers context.

---

## 🪞 Reflection Engine

One of Rant's most powerful features.

Instead of simply retrieving memories, it identifies patterns across your life.

Examples:

> You've mentioned internships 14 times this month.

> You've been consistently learning Rust for 5 weeks.

> You usually abandon projects after working alone for 3 weeks.

> This is the fourth time you've talked about starting a startup.

The goal isn't just remembering.

It's helping you understand yourself.

---

## 🔍 Semantic Memory Search

Ask naturally.

Examples:

> Who did I meet during DevFest?

> When did I first start learning Rust?

> What projects have I abandoned?

> Show every conversation related to internships.

> Have I ever discussed this idea before?

---

## 🗑 Forget Anything

Your memories belong to you.

Every memory can be deleted.

Every extracted entity can be removed.

Every relationship can be edited.

If Rant gets something wrong—

Forget it.

Instantly.

---

## 🔊 Voice Responses

Prefer listening?

Rant can read responses aloud using browser text-to-speech.

---

# 🔐 Privacy First

This is designed as a personal project.

You own your AI.

You own your memories.

## Authentication

* Google OAuth

## AI Provider

Bring your own Gemini API Key.

Your API key is never shared with other users.

---

## Storage Modes

Choose where your memories live.

### ☁️ Rant Cloud

The easiest option.

Use the hosted database.

---

### 🏠 Bring Your Own Database

Want complete ownership?

Connect your own PostgreSQL database.

Examples:

* Self-hosted PostgreSQL
* Supabase
* Neon
* Railway PostgreSQL

Rant automatically creates the required schema and stores everything in your database.

The same application works with either storage backend.

---

# ⚙️ Architecture

```
                    User

             Voice / Text Input
                     │
                     ▼
          Speech-to-Text (Optional)
                     │
                     ▼
            Store Raw Memory
           (PostgreSQL)
                     │
                     ▼
       Memory Extraction Pipeline
                     │
     ┌───────────────┼────────────────┐
     │               │                │
     ▼               ▼                ▼
  People         Projects          Events
  Goals          Ideas             Places
  Tasks          Episodes          Beliefs
     │               │                │
     └───────────────┼────────────────┘
                     ▼
         Knowledge Graph (Kùzu)
                     │
                     ▼
       Embedding Generation
          (ChromaDB)
                     │
                     ▼
        Memory Retrieval Router
                     │
      ┌──────────────┴──────────────┐
      │                             │
 Graph Traversal             Semantic Search
      │                             │
      └──────────────┬──────────────┘
                     ▼
            Context Builder
                     │
                     ▼
          Gemini API (BYO Key)
                     │
                     ▼
             Personalized Reply
                     │
                     ▼
          Learn & Store Again
```

---

# 🛠 Tech Stack

### Frontend

* Next.js
* React
* TypeScript
* Tailwind CSS

### Backend

* FastAPI
* Python

### AI

* Gemini API

### Memory

* PostgreSQL
* Kùzu Graph Database
* ChromaDB

### Authentication

* Google OAuth

### Voice

* Browser Speech Recognition API
* Browser Text-to-Speech API

---

# 🚀 MVP Flow

1. Sign in with Google.
2. Enter your Gemini API key.
3. Start ranting.
4. Chat naturally.
5. Rant remembers everything.

## Google OAuth setup

Create a **Web application** OAuth client in Google Cloud Console and add your
local and production URLs to its authorized JavaScript origins. Configure the
same client ID in both applications:

```env
# backend/.env or repository .env
GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
JWT_SECRET=replace-with-a-long-random-secret

# frontend/.env.local
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
```

`NEXT_PUBLIC_GOOGLE_CLIENT_ID` is intentionally public: Google requires the
browser client ID to render its sign-in button. Do not expose the JWT secret or
any model-provider API key. Every authenticated account receives isolated
Postgres rants, Kùzu graph storage, and Chroma vector storage.

---

# 🌱 Future Vision

Today's AI assistants answer questions.

Rant builds understanding.

Over months and years it becomes a living memory of your projects, relationships, goals, experiences, and growth—not by storing conversations alone, but by connecting them into a continuously evolving model of your life.

The goal isn't to replace your memory.

The goal is to ensure that nothing meaningful is ever forgotten.
