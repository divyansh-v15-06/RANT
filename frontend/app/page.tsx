"use client";

import React, { useState, useEffect, useRef } from "react";
import { 
  Mic, 
  Send, 
  Settings as SettingsIcon, 
  BookOpen, 
  Network, 
  CheckSquare, 
  Sparkles, 
  MessageSquare, 
  Volume2, 
  VolumeX, 
  X, 
  ChevronRight, 
  Plus, 
  Trash2, 
  HelpCircle,
  FileText,
  Calendar,
  AlertCircle
} from "lucide-react";

// Types matching Backend schemas
interface Rant {
  id: number;
  content: string;
  created_at: string;
  entities?: { name: string; type: string }[];
}

interface GraphNode {
  id: string;
  label: string;
  type: string;
  description: string;
  // Physics positions
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
}

interface GraphLink {
  source: string;
  target: string;
  type: string;
}

interface Task {
  name: string;
  status: string;
  created_at: string;
}

interface ReflectionData {
  insights: string[];
  graph_summary: Record<string, number>;
}

interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  citations?: {
    rants: { id: string; content: string; created_at: string }[];
    entities: string[];
  };
}

export default function Home() {
  // Navigation & UI States
  const [activeTab, setActiveTab] = useState<"rant" | "timeline" | "map" | "tasks" | "reflections" | "settings">("rant");
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [entityDetails, setEntityDetails] = useState<any>(null);
  
  // Settings (Stored in LocalStorage)
  const [geminiKey, setGeminiKey] = useState("");
  const [groqKey, setGroqKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  // Per-task provider routing: each task can independently use its best AI
  const [chatProvider, setChatProvider] = useState("gemini");
  const [extractionProvider, setExtractionProvider] = useState("gemini");
  const [transcriptionProvider, setTranscriptionProvider] = useState("gemini");
  const [backendUrl, setBackendUrl] = useState("http://localhost:8000/api");
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [dbUrl, setDbUrl] = useState("");
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  
  // Onboarding Stage States
  const [onboardingStage, setOnboardingStage] = useState<'auth' | 'profile' | 'none'>('none');
  const [onboardName, setOnboardName] = useState("");
  const [onboardIntro, setOnboardIntro] = useState("");
  const [latestTranscription, setLatestTranscription] = useState<string | null>(null);
  const [showTranscriptionModal, setShowTranscriptionModal] = useState(false);
  const [isOnboardingIntroRecording, setIsOnboardingIntroRecording] = useState(false);
  const onboardingMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const onboardingAudioChunksRef = useRef<Blob[]>([]);
  
  // Ranting (Ingestion) States
  const [rantText, setRantText] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestSuccess, setIngestSuccess] = useState(false);
  const [ingestError, setIngestError] = useState("");
  
  // Data States
  const [timeline, setTimeline] = useState<Rant[]>([]);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphLinks, setGraphLinks] = useState<GraphLink[]>([]);
  const [includeEpisodes, setIncludeEpisodes] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTaskName, setNewTaskName] = useState("");
  const [reflection, setReflection] = useState<ReflectionData>({ insights: [], graph_summary: {} });
  
  // Chat States
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  
  // Graph Search & Physics Ref
  const [searchNodeQuery, setSearchNodeQuery] = useState("");
  const graphContainerRef = useRef<SVGSVGElement>(null);
  const requestRef = useRef<number | null>(null);
  
  // Web Audio MediaRecorder Reference
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const chatFeedRef = useRef<HTMLDivElement>(null);
  
  // Initialize LocalStorage values
  useEffect(() => {
    if (typeof window !== "undefined") {
      const storedKey = localStorage.getItem("gemini_api_key") || "";
      setGeminiKey(storedKey);
      
      const storedGroqKey = localStorage.getItem("groq_api_key") || "";
      setGroqKey(storedGroqKey);
      
      const storedOpenaiKey = localStorage.getItem("openai_api_key") || "";
      setOpenaiKey(storedOpenaiKey);
      
      setChatProvider(localStorage.getItem("rant_chat_provider") || "gemini");
      setExtractionProvider(localStorage.getItem("rant_extraction_provider") || "gemini");
      setTranscriptionProvider(localStorage.getItem("rant_transcription_provider") || "gemini");
      
      setBackendUrl(localStorage.getItem("rant_backend_url") || "http://localhost:8000/api");
      setTtsEnabled(localStorage.getItem("rant_tts_enabled") === "true");
      setDbUrl(localStorage.getItem("rant_database_url") || "");
      
      const storedUser = localStorage.getItem("rant_user");
      if (storedUser) {
        try {
          setUser(JSON.parse(storedUser));
        } catch (e) {}
      }
      
      // Onboarding checks: need at least one key for any provider, or a key for the active provider
      const hasAnyKey = storedKey || storedGroqKey || storedOpenaiKey;
      if (!hasAnyKey) {
        setOnboardingStage('auth');
      } else if (!storedUser) {
        setOnboardingStage('profile');
      } else {
        setOnboardingStage('none');
      }
      
      // Load standard greeting
      setChatHistory([
        {
          id: "welcome",
          sender: "ai",
          text: "Hi! I'm Rant, your Personal Memory OS. Start talking to me or hold the microphone button to log a memory, and I'll remember everything!"
        }
      ]);
    }
  }, []);

  // Construct dynamic request headers based on active settings
  const getHeaders = (): HeadersInit => {
    const headers: Record<string, string> = {
      // Per-task provider headers — each task uses its best AI independently
      "X-Chat-Provider": chatProvider || "gemini",
      "X-Extraction-Provider": extractionProvider || "gemini",
      "X-Transcription-Provider": transcriptionProvider || "gemini",
    };
    if (geminiKey) headers["X-Gemini-Key"] = geminiKey;
    if (groqKey) headers["X-Groq-Key"] = groqKey;
    if (openaiKey) headers["X-OpenAI-Key"] = openaiKey;
    if (dbUrl) headers["X-Database-Url"] = dbUrl;
    return headers;
  };

  // Fetch all core datasets from FastAPI backend
  const refreshAllData = async () => {
    try {
      const headers = getHeaders();

      // Fetch Timeline
      const timelineRes = await fetch(`${backendUrl}/timeline`, { headers });
      if (timelineRes.ok) {
        const timelineData = await timelineRes.json();
        setTimeline(timelineData);
      }

      // Fetch Kuzu Graph Map
      const mapRes = await fetch(`${backendUrl}/memory-map?include_episodes=${includeEpisodes}`, { headers });
      if (mapRes.ok) {
        const mapData = await mapRes.json();
        initializeGraphPhysics(mapData.nodes, mapData.links);
      }

      // Fetch Tasks (Open Loops)
      const tasksRes = await fetch(`${backendUrl}/tasks`, { headers });
      if (tasksRes.ok) {
        const tasksData = await tasksRes.json();
        setTasks(tasksData);
      }

      // Fetch Reflections
      const refRes = await fetch(`${backendUrl}/reflections`, { headers });
      if (refRes.ok) {
        const refData = await refRes.json();
        setReflection(refData);
      }

    } catch (err) {
      console.error("Error refreshing Rant backend data:", err);
    }
  };

  // Trigger data reload on active tab change or graph setting change
  useEffect(() => {
    refreshAllData();
  }, [backendUrl, activeTab, includeEpisodes, geminiKey, groqKey, openaiKey, chatProvider, extractionProvider, transcriptionProvider, dbUrl]);

  // Auto-scroll chat feed to bottom on new messages or when chat opens
  useEffect(() => {
    if (chatFeedRef.current) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [chatHistory, isChatOpen]);

  // Load single entity details (Memory Card)
  const loadEntityDetails = async (name: string) => {
    try {
      setSelectedEntity(name);
      const headers = getHeaders();
      
      const res = await fetch(`${backendUrl}/entities/${encodeURIComponent(name)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setEntityDetails(data);
      }
    } catch (err) {
      console.error("Error fetching entity details:", err);
    }
  };

  // --- Voice MediaRecorder Audio Processing ---
  const handleStartRecording = async () => {
    if (typeof window !== "undefined" && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // Use standard options, let browser resolve container format
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        
        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };
        
        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
          stream.getTracks().forEach(track => track.stop());
          await handleAudioUpload(audioBlob);
        };
        
        setIsRecording(true);
        mediaRecorder.start();
      } catch (err) {
        console.error("Failed to access microphone:", err);
        alert("Failed to access microphone. Please grant permission.");
      }
    } else {
      alert("Microphone recording is not supported in this browser.");
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const handleAudioUpload = async (blob: Blob) => {
    setIsIngesting(true);
    setIngestSuccess(false);
    setIngestError("");
    
    const formData = new FormData();
    formData.append("file", blob, "rant_audio.webm");
    
    try {
      const res = await fetch(`${backendUrl}/rants/audio`, {
        method: "POST",
        headers: getHeaders(),
        body: formData
      });
      
      if (res.ok) {
        const data = await res.json();
        setLatestTranscription(data.content);
        setShowTranscriptionModal(true);
        setIngestSuccess(true);
        refreshAllData();
        setTimeout(() => setIngestSuccess(false), 3000);
      } else {
        const errData = await res.json();
        setIngestError(errData.detail || "Audio memory ingestion failed.");
      }
    } catch (err) {
      setIngestError("Failed to connect to backend server for audio processing.");
    } finally {
      setIsIngesting(false);
    }
  };

  // Ingest Rant into Backend Pipeline
  const handleRantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rantText.trim()) return;
    
    setIsIngesting(true);
    setIngestSuccess(false);
    setIngestError("");
    
    try {
      const res = await fetch(`${backendUrl}/rants`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getHeaders() as any
        },
        body: JSON.stringify({ content: rantText })
      });
      
      if (res.ok) {
        setRantText("");
        setIngestSuccess(true);
        refreshAllData();
        // Hide success message after 3 seconds
        setTimeout(() => setIngestSuccess(false), 3000);
      } else {
        const errData = await res.json();
        setIngestError(errData.detail || "Failed to ingest rant.");
      }
    } catch (err) {
      setIngestError("Could not connect to the backend server. Make sure FastAPI is running.");
    } finally {
      setIsIngesting(false);
    }
  };

  // --- Force Directed Graph Physics implementation (Pure React/SVG) ---
  const initializeGraphPhysics = (nodes: GraphNode[], links: GraphLink[]) => {
    const width = 800;
    const height = 500;
    
    // Map existing nodes to preserve positions if they already exist
    const nodeMap = new Map(graphNodes.map(n => [n.id, n]));
    
    const initializedNodes = nodes.map(n => {
      const existing = nodeMap.get(n.id);
      return {
        ...n,
        x: existing?.x ?? (width / 2 + (Math.random() * 80 - 40)),
        y: existing?.y ?? (height / 2 + (Math.random() * 80 - 40)),
        vx: existing?.vx ?? 0,
        vy: existing?.vy ?? 0
      };
    });
    
    setGraphNodes(initializedNodes);
    setGraphLinks(links);
  };

  useEffect(() => {
    const runPhysics = () => {
      if (graphNodes.length === 0 || activeTab !== "map") return;
      
      const width = 800;
      const height = 500;
      const kRepulsion = 1200; // Repulsion constant
      const kAttraction = 0.06; // Spring constant
      const gravity = 0.05; // Force pulling towards center
      const center = { x: width / 2, y: height / 2 };
      
      const updatedNodes = graphNodes.map(node => ({ ...node }));
      const nodeIndexMap = new Map(updatedNodes.map((n, i) => [n.id, i]));
      
      // 1. Repulsion between all node pairs
      for (let i = 0; i < updatedNodes.length; i++) {
        for (let j = i + 1; j < updatedNodes.length; j++) {
          const u = updatedNodes[i];
          const v = updatedNodes[j];
          const dx = u.x! - v.x!;
          const dy = u.y! - v.y!;
          const distSq = dx * dx + dy * dy + 0.1; // Avoid divide by zero
          const dist = Math.sqrt(distSq);
          
          if (dist < 250) {
            const force = kRepulsion / distSq;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            
            u.vx! += fx;
            u.vy! += fy;
            v.vx! -= fx;
            v.vy! -= fy;
          }
        }
      }
      
      // 2. Attraction along link edges
      graphLinks.forEach(link => {
        const srcIdx = nodeIndexMap.get(link.source);
        const tgtIdx = nodeIndexMap.get(link.target);
        
        if (srcIdx !== undefined && tgtIdx !== undefined) {
          const u = updatedNodes[srcIdx];
          const v = updatedNodes[tgtIdx];
          const dx = v.x! - u.x!;
          const dy = v.y! - u.y!;
          const dist = Math.sqrt(dx * dx + dy * dy) + 0.1;
          
          const force = kAttraction * (dist - 120); // Equilibrium distance = 120
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          
          u.vx! += fx;
          u.vy! += fy;
          v.vx! -= fx;
          v.vy! -= fy;
        }
      });
      
      // 3. Gravity towards center & Position Update
      updatedNodes.forEach(node => {
        const dx = center.x - node.x!;
        const dy = center.y - node.y!;
        
        node.vx! += dx * gravity;
        node.vy! += dy * gravity;
        
        // Dampen velocity (friction)
        node.vx! *= 0.82;
        node.vy! *= 0.82;
        
        // Update coordinates
        node.x! += node.vx!;
        node.y! += node.vy!;
        
        // Confined to viewport
        node.x = Math.max(30, Math.min(width - 30, node.x!));
        node.y = Math.max(30, Math.min(height - 30, node.y!));
      });
      
      // Verify differences to prevent infinite small jiggles
      let totalVelocity = updatedNodes.reduce((acc, curr) => acc + Math.abs(curr.vx!) + Math.abs(curr.vy!), 0);
      if (totalVelocity > 0.05) {
        setGraphNodes(updatedNodes);
      }
    };

    if (activeTab === "map") {
      const interval = setInterval(runPhysics, 16); // ~60 FPS update
      return () => clearInterval(interval);
    }
  }, [graphNodes, graphLinks, activeTab]);

  // --- Task CRUD Mechanics ---
  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;
    try {
      const res = await fetch(`${backendUrl}/tasks`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...getHeaders() as any
        },
        body: JSON.stringify({ name: newTaskName })
      });
      if (res.ok) {
        setNewTaskName("");
        refreshAllData();
      }
    } catch (err) {
      console.error("Error creating task:", err);
    }
  };

  const handleToggleTask = async (name: string, currentStatus: string) => {
    const newStatus = currentStatus === "completed" ? "pending" : "completed";
    try {
      const res = await fetch(`${backendUrl}/tasks/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: { 
          "Content-Type": "application/json",
          ...getHeaders() as any
        },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        refreshAllData();
      }
    } catch (err) {
      console.error("Error updating task status:", err);
    }
  };

  const handleDeleteTask = async (name: string) => {
    try {
      const res = await fetch(`${backendUrl}/tasks/${encodeURIComponent(name)}`, {
        method: "DELETE",
        headers: getHeaders()
      });
      if (res.ok) {
        refreshAllData();
      }
    } catch (err) {
      console.error("Error deleting task:", err);
    }
  };

  // --- Text to Speech (TTS) ---
  const speakResponse = (text: string) => {
    if (!ttsEnabled) return;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      // Cancel ongoing speech
      window.speechSynthesis.cancel();
      
      // Strip markdown syntax for natural reading
      const cleanText = text.replace(/[*#`_\-]/g, "");
      const utterance = new SpeechSynthesisUtterance(cleanText);
      window.speechSynthesis.speak(utterance);
    }
  };

  // --- Context Aware Streaming Chat ---
  const handleChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isGenerating) return;

    const userMessageText = chatInput;
    setChatInput("");
    setIsGenerating(true);

    const userMsgId = Date.now().toString() + "_user";
    const aiMsgId = Date.now().toString() + "_ai";

    // Add user message & empty placeholder AI message
    setChatHistory(prev => [
      ...prev,
      { id: userMsgId, sender: "user", text: userMessageText },
      { id: aiMsgId, sender: "ai", text: "" }
    ]);

    try {
      const res = await fetch(`${backendUrl}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getHeaders() as any
        },
        body: JSON.stringify({ query: userMessageText })
      });

      if (!res.body) throw new Error("Null response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let accumText = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        // Process Server-Sent Events (SSE) data format: "data: {...}\n\n"
        const lines = chunk.split("\n");
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.substring(6));
              if (data.text) {
                accumText += data.text;
                // Live update response text
                setChatHistory(prev =>
                  prev.map(msg => (msg.id === aiMsgId ? { ...msg, text: accumText } : msg))
                );
              } else if (data.citations) {
                // Attach citations
                setChatHistory(prev =>
                  prev.map(msg =>
                    msg.id === aiMsgId ? { ...msg, citations: data.citations } : msg
                  )
                );
              } else if (data.error) {
                accumText += `\n\n*(Error: ${data.error})*`;
                setChatHistory(prev =>
                  prev.map(msg => (msg.id === aiMsgId ? { ...msg, text: accumText } : msg))
                );
              }
            } catch (err) {
              // Non-JSON line or partial chunk, ignore
            }
          }
        }
      }

      // Read final generated message aloud if TTS enabled
      speakResponse(accumText);

    } catch (err) {
      console.error("Chat streaming failed:", err);
      setChatHistory(prev =>
        prev.map(msg =>
          msg.id === aiMsgId
            ? { ...msg, text: "Error communicating with Rant AI. Please confirm backend server is running." }
            : msg
        )
      );
    } finally {
      setIsGenerating(false);
    }
  };

  // Settings modification callbacks
  const saveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem("gemini_api_key", geminiKey);
    localStorage.setItem("groq_api_key", groqKey);
    localStorage.setItem("openai_api_key", openaiKey);
    localStorage.setItem("rant_chat_provider", chatProvider);
    localStorage.setItem("rant_extraction_provider", extractionProvider);
    localStorage.setItem("rant_transcription_provider", transcriptionProvider);
    localStorage.setItem("rant_backend_url", backendUrl);
    localStorage.setItem("rant_tts_enabled", String(ttsEnabled));
    localStorage.setItem("rant_database_url", dbUrl);
    alert(`Settings saved!\nChat: ${chatProvider} | Extraction: ${extractionProvider} | Transcription: ${transcriptionProvider}`);
    refreshAllData();
  };

  // Entity Type Color Classes helper
  const getEntityTypeColor = (type: string) => {
    switch (type) {
      case "Person": return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
      case "Project": return "bg-blue-500/10 text-blue-400 border-blue-500/20";
      case "Goal": return "bg-amber-500/10 text-amber-400 border-amber-500/20";
      case "Organization": return "bg-pink-500/10 text-pink-400 border-pink-500/20";
      case "Idea": return "bg-violet-500/10 text-violet-400 border-violet-500/20";
      case "Place": return "bg-cyan-500/10 text-cyan-400 border-cyan-500/20";
      case "Task": return "bg-yellow-500/10 text-yellow-400 border-yellow-500/20";
      case "Episode": return "bg-slate-500/10 text-slate-400 border-slate-500/20";
      default: return "bg-zinc-500/10 text-zinc-400 border-zinc-500/20";
    }
  };

  // --- Onboarding Handlers ---
  const handleOnboardAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!geminiKey.trim()) {
      alert("Please enter a valid Google Gemini API Key.");
      return;
    }
    localStorage.setItem("gemini_api_key", geminiKey);
    setOnboardingStage('profile');
  };

  const handleStartOnboardIntroRecording = async () => {
    if (typeof window !== "undefined" && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        onboardingMediaRecorderRef.current = mediaRecorder;
        onboardingAudioChunksRef.current = [];
        
        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            onboardingAudioChunksRef.current.push(event.data);
          }
        };
        
        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(onboardingAudioChunksRef.current, { type: "audio/webm" });
          stream.getTracks().forEach(track => track.stop());
          
          setIsIngesting(true);
          const formData = new FormData();
          formData.append("file", audioBlob, "onboard_intro.webm");
          
          try {
            const res = await fetch(`${backendUrl}/rants/audio`, {
              method: "POST",
              headers: getHeaders(),
              body: formData
            });
            if (res.ok) {
              const data = await res.json();
              setOnboardIntro(data.content);
            } else {
              alert("Could not transcribe voice introduction. Please type it instead.");
            }
          } catch (err) {
            console.error("Onboarding audio upload failed:", err);
          } finally {
            setIsIngesting(false);
          }
        };
        
        setIsOnboardingIntroRecording(true);
        mediaRecorder.start();
      } catch (err) {
        console.error("Failed to access mic for onboarding:", err);
        alert("Microphone permission denied.");
      }
    }
  };

  const handleStopOnboardIntroRecording = () => {
    if (onboardingMediaRecorderRef.current && isOnboardingIntroRecording) {
      onboardingMediaRecorderRef.current.stop();
      setIsOnboardingIntroRecording(false);
    }
  };

  const handleOnboardProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onboardName.trim()) {
      alert("Please tell us your name.");
      return;
    }
    
    setIsIngesting(true);
    const mockUser = { name: onboardName, email: `${onboardName.toLowerCase().replace(/\s+/g, '')}@rant.ai` };
    setUser(mockUser);
    localStorage.setItem("rant_user", JSON.stringify(mockUser));
    
    const introText = onboardIntro.trim() || `Hello, my name is ${onboardName}. I am setting up my Rant memory operating system.`;
    try {
      await fetch(`${backendUrl}/rants`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getHeaders() as any
        },
        body: JSON.stringify({ content: introText })
      });
      
      setOnboardingStage('none');
      refreshAllData();
    } catch (err) {
      console.error("Ingesting onboarding memory failed:", err);
      setOnboardingStage('none');
      refreshAllData();
    } finally {
      setIsIngesting(false);
    }
  };

  if (onboardingStage !== 'none') {
    return (
      <div className="flex items-center justify-center min-h-screen w-screen bg-[#090a10] text-white p-6 relative font-sans">
        {/* Glow effect */}
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-violet-600/10 rounded-full blur-[120px] pointer-events-none animate-pulse"></div>
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none animate-pulse"></div>

        <div className="w-full max-w-md glass-panel border border-[#ffffff0a] rounded-3xl p-8 shadow-2xl relative z-10 space-y-6">
          <div className="flex items-center gap-3 justify-center mb-2">
            <div className="w-12 h-12 rounded-2xl bg-violet-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Mic className="w-6 h-6 text-white" />
            </div>
            <div className="text-left">
              <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-white via-violet-200 to-violet-400 bg-clip-text text-transparent">Rant</h1>
              <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Memory Operating System</p>
            </div>
          </div>

          {onboardingStage === 'auth' ? (
            <form onSubmit={handleOnboardAuthSubmit} className="space-y-6">
              <div className="text-center space-y-1.5">
                <h2 className="text-lg font-bold text-white">Initialize Memory System</h2>
                <p className="text-xs text-zinc-500">Provide your Google Gemini API Key to establish semantic vectors and extraction models.</p>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Google Gemini API Key</label>
                  <input
                    type="password"
                    required
                    placeholder="AIzaSy..."
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    className="w-full px-4 py-3 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-violet-500 text-white text-sm"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Get a free API key from{" "}
                    <a href="https://aistudio.google.com/" target="_blank" rel="noreferrer" className="text-violet-400 hover:underline">
                      Google AI Studio
                    </a>.
                  </p>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 bg-violet-600 hover:bg-violet-500 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-violet-600/25"
              >
                Authenticate & Setup
              </button>
            </form>
          ) : (
            <form onSubmit={handleOnboardProfileSubmit} className="space-y-6">
              <div className="text-center space-y-1.5">
                <h2 className="text-lg font-bold text-white">Establish Memory Signature</h2>
                <p className="text-xs text-zinc-500">Introduce yourself. Tell us your name and a brief overview of who you are.</p>
              </div>

              <div className="space-y-4">
                {/* Name */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Your Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Divyansh"
                    value={onboardName}
                    onChange={(e) => setOnboardName(e.target.value)}
                    className="w-full px-4 py-3 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-violet-500 text-white text-sm"
                  />
                </div>

                {/* Introduction */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Describe Yourself (Intro Rant)</label>
                  <div className="relative">
                    <textarea
                      placeholder="e.g. I am a software designer building AI assistants. I'm focusing on local graph storage networks..."
                      value={onboardIntro}
                      onChange={(e) => setOnboardIntro(e.target.value)}
                      rows={3}
                      className="w-full px-4 py-3 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-violet-500 text-white text-sm resize-none pr-12"
                    />
                    <button
                      type="button"
                      onMouseDown={handleStartOnboardIntroRecording}
                      onMouseUp={handleStopOnboardIntroRecording}
                      onTouchStart={handleStartOnboardIntroRecording}
                      onTouchEnd={handleStopOnboardIntroRecording}
                      className={`absolute right-3 bottom-3 p-2 rounded-lg border transition-all ${
                        isOnboardingIntroRecording 
                          ? "bg-red-500/20 text-red-400 border-red-500/30 animate-pulse" 
                          : "bg-white/[0.02] hover:bg-white/[0.05] text-zinc-400 border-white/[0.06]"
                      }`}
                      title="Hold to Record Introduction"
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[10px] text-zinc-500">Hold mic to dictate. This will form the seed memory of your Knowledge Graph.</p>
                </div>
              </div>

              <button
                type="submit"
                disabled={isIngesting}
                className="w-full py-3.5 bg-white text-black font-bold rounded-xl text-sm transition-all hover:bg-zinc-200 shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isIngesting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin"></div>
                    Ingesting Profile...
                  </>
                ) : (
                  "Create Account & Initialize Graph"
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#090a10] text-[#f3f4f6]">
      
      {/* 🚀 LEFT NAVIGATION BAR */}
      <aside className="w-64 glass-panel border-r border-[#ffffff12] flex flex-col justify-between h-full select-none z-10">
        <div>
          {/* Logo Header */}
          <div className="p-6 flex items-center gap-3 border-b border-[#ffffff0a]">
            <div className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Mic className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-white via-violet-200 to-violet-400 bg-clip-text text-transparent">Rant</h1>
              <p className="text-xs text-zinc-500 font-medium">Memory Operating System</p>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="p-4 space-y-1.5">
            <button
              id="nav-rant-btn"
              onClick={() => setActiveTab("rant")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "rant" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <Mic className="w-4 h-4" />
              <span>Hold to Rant</span>
            </button>

            <button
              id="nav-timeline-btn"
              onClick={() => setActiveTab("timeline")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "timeline" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Timeline Feed</span>
            </button>

            <button
              id="nav-map-btn"
              onClick={() => setActiveTab("map")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "map" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <Network className="w-4 h-4" />
              <span>Memory Graph Map</span>
            </button>

            <button
              id="nav-tasks-btn"
              onClick={() => setActiveTab("tasks")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "tasks" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span>Open Loops</span>
              {tasks.filter(t => t.status === "pending").length > 0 && (
                <span className="ml-auto w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 text-xs flex items-center justify-center font-bold">
                  {tasks.filter(t => t.status === "pending").length}
                </span>
              )}
            </button>

            <button
              id="nav-reflections-btn"
              onClick={() => setActiveTab("reflections")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "reflections" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Reflections</span>
            </button>

            <button
              id="nav-settings-btn"
              onClick={() => setActiveTab("settings")}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                activeTab === "settings" 
                  ? "bg-violet-600/15 text-violet-400 border border-violet-500/15 shadow-inner" 
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.03] border border-transparent"
              }`}
            >
              <SettingsIcon className="w-4 h-4" />
              <span>Settings & Key</span>
            </button>
          </nav>
        </div>

        {/* User / API Info Footer */}
        <div className="p-4 border-t border-[#ffffff0a] bg-black/10 flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-violet-600 to-blue-500 flex items-center justify-center text-xs font-bold text-white shadow-md">
              RE
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-300">test@rant.ai</p>
              <p className="text-xs text-zinc-500">Developer Profile</p>
            </div>
          </div>
          
          <button 
            id="open-chat-panel-btn"
            onClick={() => setIsChatOpen(true)}
            className="w-full mt-2 flex items-center justify-center gap-2 px-3 py-2 bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-violet-600/10 transition-all"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat with Memory</span>
          </button>
        </div>
      </aside>

      {/* 💻 MAIN DASHBOARD VIEWPORT */}
      <main className="flex-1 flex flex-col overflow-hidden relative">
        <header className="p-6 border-b border-[#ffffff0a] flex justify-between items-center bg-black/10 backdrop-blur-md">
          <h2 className="text-xl font-bold tracking-tight text-white capitalize">
            {activeTab === "rant" ? "Hold to Rant" : activeTab === "map" ? "Memory Graph Map" : activeTab === "timeline" ? "Memory Timeline Feed" : activeTab}
          </h2>
          
          <div className="flex items-center gap-4">
            {/* TTS Audio toggle */}
            <button
              id="tts-toggle-btn"
              onClick={() => {
                setTtsEnabled(prev => !prev);
                localStorage.setItem("rant_tts_enabled", String(!ttsEnabled));
              }}
              className={`p-2 rounded-xl border border-[#ffffff0e] transition-all ${
                ttsEnabled ? "bg-violet-600/20 text-violet-400 border-violet-500/25" : "text-zinc-500 hover:text-zinc-300"
              }`}
              title={ttsEnabled ? "Voice Responses Enabled" : "Voice Responses Disabled"}
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            
            {/* Quick Status badge */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-[#ffffff08] text-xs font-semibold text-zinc-400">
              <span className={`w-2 h-2 rounded-full ${geminiKey ? "bg-emerald-500" : "bg-amber-500"}`}></span>
              <span>{geminiKey ? "Live Gemini OS" : "Offline Demo Mode"}</span>
            </div>
          </div>
        </header>

        {/* Tab-driven Content Wrapper */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          
          {/* TAB 1: HOLD TO RANT */}
          {activeTab === "rant" && (
            <div className="max-w-3xl mx-auto flex flex-col items-center gap-8 py-4">
              <div className="text-center space-y-2 max-w-lg">
                <h3 className="text-2xl font-bold text-white">Capture Your Thoughts</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Press and hold the microphone button to dictate naturally. Speech is automatically saved, parsed into entities, and indexed in your long-term memory graph.
                </p>
              </div>

              {/* Glowing Recording Button Component */}
              <div className="flex flex-col items-center gap-4 py-6">
                <button
                  id="hold-to-rant-mic"
                  onMouseDown={handleStartRecording}
                  onMouseUp={handleStopRecording}
                  onTouchStart={handleStartRecording}
                  onTouchEnd={handleStopRecording}
                  className={`w-28 h-28 rounded-full flex items-center justify-center transition-all duration-300 shadow-xl border cursor-pointer ${
                    isRecording 
                      ? "bg-red-500 border-red-400 pulsing-record" 
                      : "bg-violet-600 hover:bg-violet-500 border-violet-500 shadow-violet-600/10 hover:shadow-violet-600/30"
                  }`}
                >
                  <Mic className="w-10 h-10 text-white" />
                </button>
                <span className="text-xs font-bold text-zinc-500 uppercase tracking-widest">
                  {isRecording ? "Listening... (Release to stop)" : "HOLD TO TALK"}
                </span>
              </div>

              {/* Text Area & Submit Form */}
              <form onSubmit={handleRantSubmit} className="w-full space-y-4">
                <div className="relative rounded-2xl border border-[#ffffff0c] bg-white/[0.02] p-4 focus-within:border-violet-500/50 focus-within:ring-2 focus-within:ring-violet-500/10 transition-all duration-200">
                  <label className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-2 block">Transcription / Rant Text</label>
                  <textarea
                    id="rant-text-input"
                    value={rantText}
                    onChange={(e) => setRantText(e.target.value)}
                    placeholder="Type naturally or record your voice..."
                    rows={6}
                    className="w-full bg-transparent text-white border-0 outline-none resize-none placeholder-zinc-600 text-base leading-relaxed"
                  />
                  {rantText && (
                    <button
                      type="button"
                      onClick={() => setRantText("")}
                      className="absolute top-4 right-4 text-zinc-500 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex justify-between items-center">
                  <div className="text-xs text-zinc-500">
                    {isRecording ? "Voice detection active..." : "You can edit text before submitting."}
                  </div>
                  
                  <button
                    id="submit-rant-btn"
                    type="submit"
                    disabled={isIngesting || !rantText.trim()}
                    className={`flex items-center gap-2 px-6 py-3 rounded-xl font-bold transition-all ${
                      isIngesting || !rantText.trim()
                        ? "bg-zinc-800 text-zinc-600 cursor-not-allowed border border-[#ffffff04]"
                        : "bg-white text-black hover:bg-zinc-200 shadow-lg cursor-pointer"
                    }`}
                  >
                    {isIngesting ? (
                      <>
                        <span className="w-4 h-4 rounded-full border-2 border-zinc-600 border-t-zinc-300 animate-spin"></span>
                        <span>Extracting Memory...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Commit Rant</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Status Alerts */}
              {ingestSuccess && (
                <div className="w-full p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 text-sm font-medium flex items-center gap-3">
                  <Sparkles className="w-5 h-5" />
                  <span>Memory saved! Entities and relationships successfully merged into your knowledge graph.</span>
                </div>
              )}
              {ingestError && (
                <div className="w-full p-4 rounded-xl border border-red-500/20 bg-red-500/10 text-red-400 text-sm font-medium flex items-center gap-3">
                  <AlertCircle className="w-5 h-5" />
                  <span>{ingestError}</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: TIMELINE FEED */}
          {activeTab === "timeline" && (
            <div className="max-w-4xl mx-auto space-y-6">
              {timeline.length === 0 ? (
                <div className="text-center py-16 border border-dashed border-[#ffffff0e] rounded-2xl p-8 bg-white/[0.01]">
                  <BookOpen className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
                  <h4 className="text-lg font-semibold text-zinc-300">No Rants Logged</h4>
                  <p className="text-sm text-zinc-500 mt-1 max-w-sm mx-auto">
                    Speak or write down some memories in the Rant tab to start compiling your historical timeline!
                  </p>
                </div>
              ) : (
                <div className="relative border-l border-zinc-800 ml-4 pl-8 space-y-8 py-2">
                  {timeline.map((rant) => {
                    const formattedDate = new Date(rant.created_at).toLocaleDateString("en-US", {
                      weekday: "short",
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit"
                    });
                    
                    return (
                      <div key={rant.id} className="relative group">
                        {/* Timeline node bullet */}
                        <span className="absolute -left-12 top-1.5 w-7 h-7 rounded-full bg-[#090a10] border border-zinc-700 flex items-center justify-center group-hover:border-violet-500 transition-colors">
                          <Calendar className="w-3.5 h-3.5 text-zinc-500 group-hover:text-violet-400" />
                        </span>

                        {/* Rant Card */}
                        <div className="glass-card p-6 rounded-2xl space-y-4">
                          <div className="flex justify-between items-start gap-4">
                            <span className="text-xs font-bold text-zinc-500 uppercase tracking-wide">{formattedDate}</span>
                            <span className="text-xs font-bold text-zinc-600">ID: #{rant.id}</span>
                          </div>

                          <p className="text-zinc-300 text-base leading-relaxed">{rant.content}</p>

                          {/* Extracted Entity Tags */}
                          {rant.entities && rant.entities.length > 0 && (
                            <div className="border-t border-[#ffffff06] pt-3 flex flex-wrap items-center gap-2">
                              <span className="text-xs text-zinc-500 font-bold uppercase tracking-wider mr-2">Entities:</span>
                              {rant.entities.map((ent, idx) => (
                                <button
                                  key={idx}
                                  onClick={() => loadEntityDetails(ent.name)}
                                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-all hover:scale-105 ${getEntityTypeColor(ent.type)}`}
                                >
                                  {ent.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MEMORY GRAPH MAP */}
          {activeTab === "map" && (
            <div className="max-w-5xl mx-auto flex flex-col gap-4">
              {/* Toolbar Controls */}
              <div className="flex flex-wrap justify-between items-center gap-4 p-4 glass-panel border border-[#ffffff0a] rounded-2xl">
                <div className="flex items-center gap-4">
                  <input
                    type="text"
                    placeholder="Search node name..."
                    value={searchNodeQuery}
                    onChange={(e) => setSearchNodeQuery(e.target.value)}
                    className="px-4 py-2 bg-white/[0.03] border border-[#ffffff0c] rounded-xl text-sm focus:border-violet-500 outline-none text-white w-48 focus:w-64 transition-all"
                  />
                  <label className="flex items-center gap-2 text-sm text-zinc-400 select-none cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeEpisodes}
                      onChange={(e) => setIncludeEpisodes(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-violet-600 focus:ring-violet-500"
                    />
                    <span>Include Rant Episodes</span>
                  </label>
                </div>

                <div className="text-xs text-zinc-500">
                  Showing {graphNodes.length} nodes & {graphLinks.length} connections. Drag nodes to explore.
                </div>
              </div>

              {/* SVG Interactive Canvas */}
              <div className="w-full h-[500px] border border-[#ffffff08] bg-[#0c0d15] rounded-2xl overflow-hidden relative shadow-inner">
                {graphNodes.length === 0 ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-8 bg-[#0c0d15]">
                    <Network className="w-12 h-12 text-zinc-700 mb-2 animate-pulse" />
                    <h5 className="text-zinc-400 font-semibold">Graph database is empty</h5>
                    <p className="text-sm text-zinc-600 mt-1">Add rants containing people, projects or goals to generate relations.</p>
                  </div>
                ) : (
                  <svg
                    ref={graphContainerRef}
                    className="w-full h-full cursor-grab active:cursor-grabbing select-none"
                    viewBox="0 0 800 500"
                  >
                    <defs>
                      <marker
                        id="arrow"
                        viewBox="0 0 10 10"
                        refX="18"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#3f3f46" />
                      </marker>
                    </defs>

                    {/* Link connection lines */}
                    <g>
                      {graphLinks.map((link, idx) => {
                        const sourceNode = graphNodes.find(n => n.id === link.source);
                        const targetNode = graphNodes.find(n => n.id === link.target);
                        if (!sourceNode || !targetNode || 
                            sourceNode.x === undefined || sourceNode.y === undefined || 
                            targetNode.x === undefined || targetNode.y === undefined) return null;
                        
                        return (
                          <g key={idx}>
                            <line
                              x1={sourceNode.x}
                              y1={sourceNode.y}
                              x2={targetNode.x}
                              y2={targetNode.y}
                              stroke="#ffffff08"
                              strokeWidth={2}
                            />
                            <line
                              x1={sourceNode.x}
                              y1={sourceNode.y}
                              x2={targetNode.x}
                              y2={targetNode.y}
                              stroke="#ffffff0f"
                              strokeWidth={1}
                              markerEnd="url(#arrow)"
                            />
                            {/* Tiny relationship label middle-point */}
                            {sourceNode.x && targetNode.x && (
                              <text
                                x={(sourceNode.x + targetNode.x) / 2}
                                y={(sourceNode.y + targetNode.y) / 2 - 4}
                                fill="#52525b"
                                fontSize="8"
                                fontWeight="bold"
                                textAnchor="middle"
                                className="pointer-events-none"
                              >
                                {link.type}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>

                    {/* Nodes group */}
                    <g>
                      {graphNodes.map((node) => {
                        const isMatch = searchNodeQuery && node.label.toLowerCase().includes(searchNodeQuery.toLowerCase());
                        const isHighlighted = searchNodeQuery ? isMatch : true;
                        
                        // Select node color theme
                        let fillTheme = "#8b5cf6"; // Default Primary Violet
                        if (node.type === "Person") fillTheme = "#10b981"; // emerald
                        else if (node.type === "Project") fillTheme = "#3b82f6"; // blue
                        else if (node.type === "Goal") fillTheme = "#f59e0b"; // amber
                        else if (node.type === "Episode") fillTheme = "#64748b"; // slate
                        
                        return (
                          <g
                            key={node.id}
                            transform={`translate(${node.x},${node.y})`}
                            onClick={() => {
                              if (node.type === "Episode") {
                                const numericId = node.id.replace("episode_", "");
                                setActiveTab("timeline");
                                // Wait a tick, scroll to element
                                setTimeout(() => {
                                  document.getElementById(`timeline-rant-${numericId}`)?.scrollIntoView({ behavior: "smooth" });
                                }, 100);
                              } else {
                                loadEntityDetails(node.id);
                              }
                            }}
                            className="cursor-pointer transition-all"
                            opacity={isHighlighted ? 1 : 0.15}
                          >
                            <circle
                              r={node.type === "Episode" ? 8 : 12}
                              fill={fillTheme}
                              stroke="#090a10"
                              strokeWidth={2}
                              className="hover:scale-125 transition-transform hover:stroke-white duration-200"
                            />
                            
                            {/* Inner circle for core entities */}
                            {node.type !== "Episode" && (
                              <circle
                                r={6}
                                fill="white"
                                opacity={0.25}
                              />
                            )}

                            {/* Node labels */}
                            <text
                              y={22}
                              fill="white"
                              fontSize="10"
                              fontWeight="600"
                              textAnchor="middle"
                              className="pointer-events-none drop-shadow-md select-none"
                            >
                              {node.label}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: OPEN LOOPS */}
          {activeTab === "tasks" && (
            <div className="max-w-3xl mx-auto space-y-6">
              <div className="p-6 glass-panel border border-[#ffffff0a] rounded-2xl">
                <h3 className="text-lg font-bold text-white mb-2">Automated Task Board (Open Loops)</h3>
                <p className="text-sm text-zinc-400 mb-6">
                  Rant automatically flags and extracts promises or tasks you casually mention in your voice dictations. Complete them here to close the loop!
                </p>

                {/* Manual Add Task Form */}
                <form onSubmit={handleAddTask} className="flex gap-3 mb-6">
                  <input
                    type="text"
                    placeholder="E.g., Call Rahul tomorrow, rewrite backend tests..."
                    value={newTaskName}
                    onChange={(e) => setNewTaskName(e.target.value)}
                    className="flex-1 px-4 py-3 bg-white/[0.02] border border-[#ffffff0a] rounded-xl outline-none focus:border-violet-500 text-white text-sm"
                  />
                  <button
                    id="add-task-btn"
                    type="submit"
                    className="px-5 py-3 bg-white text-black font-bold rounded-xl text-sm flex items-center gap-2 hover:bg-zinc-200 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Task</span>
                  </button>
                </form>

                {/* Tasks List */}
                {tasks.length === 0 ? (
                  <div className="text-center py-10 border border-dashed border-[#ffffff08] rounded-xl">
                    <CheckSquare className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
                    <p className="text-sm text-zinc-500">No active tasks found in memory.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {tasks.map((task, idx) => (
                      <div
                        key={idx}
                        className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                          task.status === "completed" 
                            ? "bg-zinc-900/20 border-[#ffffff03] opacity-60" 
                            : "bg-white/[0.01] border-[#ffffff08] hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={task.status === "completed"}
                            onChange={() => handleToggleTask(task.name, task.status)}
                            className="w-4.5 h-4.5 rounded border-zinc-700 bg-zinc-900 text-violet-600 focus:ring-violet-500 cursor-pointer"
                          />
                          <span className={`text-sm font-medium ${task.status === "completed" ? "line-through text-zinc-500" : "text-zinc-200"}`}>
                            {task.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="text-[10px] font-bold text-zinc-600 uppercase">Created {task.created_at.split(" ")[0]}</span>
                          <button
                            onClick={() => handleDeleteTask(task.name)}
                            className="p-1.5 rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: REFLECTION ENGINE */}
          {activeTab === "reflections" && (
            <div className="max-w-4xl mx-auto space-y-6">
              {/* Insight Cards */}
              <div className="space-y-4">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-violet-400" />
                  <span>Cognitive Insights & Life Patterns</span>
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {reflection.insights.map((insight, idx) => (
                    <div 
                      key={idx}
                      className="p-6 rounded-2xl glass-card border border-[#ffffff0a] flex flex-col justify-between"
                    >
                      <p className="text-zinc-300 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: insight }} />
                      <span className="text-[10px] font-bold text-violet-400 uppercase tracking-widest mt-4">Reflection #{idx+1}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Stats & Knowledge Summary */}
              <div className="p-6 glass-panel border border-[#ffffff0a] rounded-2xl space-y-4">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider">Memory Graph Composition</h4>
                
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  {Object.entries(reflection.graph_summary).map(([key, count]) => (
                    <div key={key} className="p-4 rounded-xl bg-white/[0.02] border border-[#ffffff05] text-center">
                      <span className="text-2xl font-bold text-white block">{count}</span>
                      <span className="text-xs text-zinc-500 font-semibold">{key}s</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: SETTINGS */}
          {activeTab === "settings" && (
            <div className="max-w-2xl mx-auto">
              <form onSubmit={saveSettings} className="p-6 glass-panel border border-[#ffffff0a] rounded-2xl space-y-6">
                <div>
                  <h3 className="text-lg font-bold text-white mb-1">System Settings</h3>
                  <p className="text-sm text-zinc-500">Configure your storage endpoints, AI models, and speech engine parameters.</p>
                </div>

                <div className="space-y-4">
                  {/* Smart Mode Preset */}
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-violet-500/10 to-orange-500/5 border border-violet-500/20 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-white">⚡ Smart Mode — Best of All</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Uses Groq for chat + voice (fastest), OpenAI for memory extraction (most accurate).
                          Needs both Groq and OpenAI keys.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setChatProvider("groq");
                          setExtractionProvider("openai");
                          setTranscriptionProvider("groq");
                        }}
                        className="shrink-0 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold rounded-lg transition-all shadow-lg shadow-violet-600/20"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                      <div className="p-2 rounded-lg bg-orange-500/10 border border-orange-500/20">
                        <div className="text-orange-400 font-bold">Chat</div>
                        <div className="text-zinc-500">Groq Llama</div>
                      </div>
                      <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                        <div className="text-emerald-400 font-bold">Extraction</div>
                        <div className="text-zinc-500">OpenAI GPT-4o</div>
                      </div>
                      <div className="p-2 rounded-lg bg-orange-500/10 border border-orange-500/20">
                        <div className="text-orange-400 font-bold">Voice</div>
                        <div className="text-zinc-500">Groq Whisper</div>
                      </div>
                    </div>
                  </div>

                  {/* Per-Task Provider Routing */}
                  {(() => {
                    const providers = [
                      { id: "gemini", label: "Gemini", color: "blue" },
                      { id: "groq", label: "Groq ⚡", color: "orange" },
                      { id: "openai", label: "OpenAI", color: "emerald" },
                    ];
                    const tasks = [
                      { label: "Chat", hint: "Who answers your questions", value: chatProvider, setter: setChatProvider },
                      { label: "Extraction", hint: "Who extracts memories from rants", value: extractionProvider, setter: setExtractionProvider },
                      { label: "Transcription", hint: "Who converts your voice to text", value: transcriptionProvider, setter: setTranscriptionProvider },
                    ];
                    return (
                      <div className="space-y-3">
                        <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Per-Task Provider Routing</label>
                        {tasks.map((task) => (
                          <div key={task.label} className="p-3 rounded-xl bg-white/[0.02] border border-[#ffffff08] space-y-2">
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-xs font-bold text-zinc-200">{task.label}</span>
                                <span className="text-[10px] text-zinc-600 ml-2">{task.hint}</span>
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {providers.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => task.setter(p.id)}
                                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all border ${
                                    task.value === p.id
                                      ? p.color === "blue" ? "bg-blue-500/15 border-blue-500/40 text-blue-300"
                                        : p.color === "orange" ? "bg-orange-500/15 border-orange-500/40 text-orange-300"
                                        : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                                      : "bg-transparent border-[#ffffff08] text-zinc-600 hover:text-zinc-400 hover:border-[#ffffff15]"
                                  }`}
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* API Keys — always visible, enter whichever you have */}
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">API Keys</label>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-500 inline-block"></span>
                        Google Gemini
                        <a href="https://aistudio.google.com/" target="_blank" rel="noreferrer" className="text-violet-400 hover:underline ml-auto text-[10px]">Get key →</a>
                      </label>
                      <input id="gemini-key-input" type="password" placeholder="AIzaSy..." value={geminiKey} onChange={(e) => setGeminiKey(e.target.value)}
                        className="w-full px-4 py-2.5 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-blue-500 text-white text-sm font-mono" />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-orange-500 inline-block"></span>
                        Groq (Llama 3.3 70B + Whisper) — Free &amp; Fastest
                        <a href="https://console.groq.com/" target="_blank" rel="noreferrer" className="text-orange-400 hover:underline ml-auto text-[10px]">Get key →</a>
                      </label>
                      <input id="groq-key-input" type="password" placeholder="gsk_..." value={groqKey} onChange={(e) => setGroqKey(e.target.value)}
                        className="w-full px-4 py-2.5 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-orange-500 text-white text-sm font-mono" />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                        OpenAI (GPT-4o-mini + Whisper) — Best Extraction
                        <a href="https://platform.openai.com/" target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline ml-auto text-[10px]">Get key →</a>
                      </label>
                      <input id="openai-key-input" type="password" placeholder="sk-..." value={openaiKey} onChange={(e) => setOpenaiKey(e.target.value)}
                        className="w-full px-4 py-2.5 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-emerald-500 text-white text-sm font-mono" />
                    </div>
                  </div>

                  {/* Backend Server Url */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Backend Endpoint Target URL</label>
                    <input
                      type="text"
                      placeholder="http://localhost:8000/api"
                      value={backendUrl}
                      onChange={(e) => setBackendUrl(e.target.value)}
                      className="w-full px-4 py-3 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-violet-500 text-white text-sm"
                    />
                  </div>

                  {/* Database Target URL */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">Bring Your Own Database (X-Database-Url)</label>
                    <input
                      type="text"
                      placeholder="postgresql://user:password@host:port/dbname"
                      value={dbUrl}
                      onChange={(e) => setDbUrl(e.target.value)}
                      className="w-full px-4 py-3 bg-white/[0.02] border border-[#ffffff0c] rounded-xl outline-none focus:border-violet-500 text-white text-sm"
                    />
                    <p className="text-[11px] text-zinc-500">Overrides the default relational database. Supports hosted Neon, Supabase, or any PostgreSQL connection.</p>
                  </div>

                  {/* Google Account Mock OAuth Integration */}
                  <div className="p-4 rounded-xl bg-white/[0.01] border border-[#ffffff04] space-y-3">
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-zinc-200">Google Account Sync</span>
                      <span className="text-xs text-zinc-500">Secure your memories and enable cloud sync.</span>
                    </div>
                    {user ? (
                      <div className="flex items-center justify-between p-3 bg-white/[0.02] border border-[#ffffff06] rounded-xl">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-violet-600/30 border border-violet-500/30 flex items-center justify-center font-bold text-violet-400 text-xs">
                            {user.name.charAt(0)}
                          </div>
                          <div className="flex flex-col">
                            <span className="text-xs font-bold text-white leading-tight">{user.name}</span>
                            <span className="text-[10px] text-zinc-500 leading-none">{user.email}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUser(null);
                            localStorage.removeItem("rant_user");
                          }}
                          className="text-xs text-red-400 hover:text-red-300 font-semibold cursor-pointer"
                        >
                          Disconnect
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isAuthenticating}
                        onClick={() => {
                          setIsAuthenticating(true);
                          setTimeout(() => {
                            const mockUser = { name: "Divyansh", email: "divyansh@rant.ai" };
                            setUser(mockUser);
                            localStorage.setItem("rant_user", JSON.stringify(mockUser));
                            setIsAuthenticating(false);
                          }, 1000);
                        }}
                        className="w-full py-2.5 bg-white/[0.02] hover:bg-white/[0.04] text-white border border-[#ffffff0a] font-semibold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                      >
                        {isAuthenticating ? (
                          <>
                            <div className="w-3.5 h-3.5 border-2 border-violet-500 border-t-transparent rounded-full animate-spin"></div>
                            Connecting to Google...
                          </>
                        ) : (
                          <>
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                              <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                              <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                              <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                              <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                            </svg>
                            Sign in with Google
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* TTS Toggle */}
                  <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.01] border border-[#ffffff04]">
                    <div>
                      <span className="text-sm font-semibold text-zinc-200 block">Voice Synthesizer (TTS)</span>
                      <span className="text-xs text-zinc-500">Read AI answers aloud using browser speech synthesis.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTtsEnabled(!ttsEnabled)}
                      className={`w-12 h-6.5 rounded-full p-1 transition-all ${ttsEnabled ? "bg-violet-600 flex justify-end" : "bg-zinc-800 flex justify-start"}`}
                    >
                      <span className="w-4.5 h-4.5 rounded-full bg-white shadow-md block"></span>
                    </button>
                  </div>
                </div>

                <button
                  id="save-settings-btn"
                  type="submit"
                  className="w-full py-3 bg-white text-black font-bold rounded-xl text-sm hover:bg-zinc-200 cursor-pointer shadow-md transition-all"
                >
                  Save Settings
                </button>
              </form>
            </div>
          )}

        </div>
      </main>

      {/* 👤 RIGHT MEMORY CARD SIDE DRAWER */}
      {selectedEntity && entityDetails && (
        <aside className="w-96 glass-panel border-l border-[#ffffff12] flex flex-col h-full z-20 shadow-2xl relative animate-slide-in">
          {/* Header */}
          <div className="p-6 border-b border-[#ffffff0a] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${getEntityTypeColor(entityDetails.type)}`}>
                {entityDetails.type}
              </span>
              <h4 className="text-lg font-bold text-white">{entityDetails.name}</h4>
            </div>
            <button
              onClick={() => {
                setSelectedEntity(null);
                setEntityDetails(null);
              }}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.05]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Description */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Description</span>
              <p className="text-sm text-zinc-300 leading-relaxed bg-white/[0.01] p-3 rounded-xl border border-[#ffffff04]">
                {entityDetails.properties?.description || "No description provided."}
              </p>
            </div>

            {/* Entity specific fields */}
            {entityDetails.type === "Person" && entityDetails.properties?.met_date && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Met Date</span>
                <p className="text-sm text-zinc-200">{entityDetails.properties.met_date}</p>
              </div>
            )}
            {["Project", "Goal", "Task"].includes(entityDetails.type) && entityDetails.properties?.status && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Status</span>
                <span className="px-2 py-0.5 rounded bg-zinc-800 border border-[#ffffff05] text-xs font-semibold capitalize text-zinc-300">
                  {entityDetails.properties.status}
                </span>
              </div>
            )}

            {/* Direct Connections */}
            <div className="space-y-3">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Direct Graph Connections</span>
              {entityDetails.connections.length === 0 ? (
                <p className="text-xs text-zinc-600">No active structural connections.</p>
              ) : (
                <div className="space-y-1.5">
                  {entityDetails.connections.map((conn: any, idx: number) => (
                    <div
                      key={idx}
                      onClick={() => loadEntityDetails(conn.name)}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-white/[0.01] border border-[#ffffff03] hover:bg-white/[0.03] text-xs transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500 text-[10px] font-bold">{conn.relation}</span>
                        <span className="font-semibold text-zinc-200">{conn.name}</span>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${getEntityTypeColor(conn.type)}`}>
                        {conn.type}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Mention Timeline */}
            <div className="space-y-4">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Mention Timeline</span>
              {entityDetails.mentions.length === 0 ? (
                <p className="text-xs text-zinc-600">Never mentioned in raw conversation logs.</p>
              ) : (
                <div className="space-y-3 relative border-l border-zinc-800 ml-2 pl-4">
                  {entityDetails.mentions.map((men: any, idx: number) => (
                    <div key={idx} className="relative space-y-1">
                      <span className="absolute -left-6 top-1.5 w-3.5 h-3.5 rounded-full bg-[#090a10] border border-zinc-700 flex items-center justify-center">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500"></span>
                      </span>
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] text-zinc-500 font-bold">{men.date.split(" ")[0]}</span>
                        <span className="text-[10px] text-zinc-600">Rant #{men.rant_id}</span>
                      </div>
                      <p className="text-xs text-zinc-400 italic line-clamp-3">"{men.content}"</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* 💬 FLOATING AI MEMORY CHAT DRAWER */}
      {isChatOpen && (
        <div className="fixed inset-y-0 right-0 w-96 bg-[#11131e] border-l border-[#ffffff10] shadow-2xl flex flex-col justify-between z-30 animate-slide-in">
          {/* Header */}
          <div className="p-6 border-b border-[#ffffff0a] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-violet-400" />
              <h4 className="font-bold text-white">Chat with Memory</h4>
            </div>
            <button
              onClick={() => setIsChatOpen(false)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.05]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Conversation Feed */}
          <div ref={chatFeedRef} className="flex-1 overflow-y-auto p-6 space-y-4">
            {chatHistory.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col max-w-[85%] ${
                  msg.sender === "user" ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div
                  className={`p-3.5 rounded-2xl text-sm leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-violet-600 text-white rounded-br-none shadow-md shadow-violet-600/10"
                      : "bg-white/[0.03] border border-[#ffffff08] text-zinc-200 rounded-bl-none"
                  }`}
                >
                  {msg.text === "" && msg.sender === "ai" ? (
                    <div className="flex items-center gap-1.5 py-1 px-0.5">
                      <span className="w-1.5 h-1.5 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      <span className="text-[11px] text-zinc-400 ml-1.5 font-medium animate-pulse">Recalling memories...</span>
                    </div>
                  ) : (
                    msg.text.split("\n").map((para, i) => (
                      <p key={i} className={i > 0 ? "mt-2" : ""}>{para}</p>
                    ))
                  )}
                </div>

                {/* Renders Memory Citations */}
                {msg.citations && (msg.citations.rants.length > 0 || msg.citations.entities.length > 0) && (
                  <div className="mt-2 space-y-1.5 w-full">
                    <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Memory Context Cited:</span>
                    
                    <div className="flex flex-wrap gap-1.5">
                      {msg.citations.entities.map((ent, idx) => (
                        <button
                          key={idx}
                          onClick={() => loadEntityDetails(ent)}
                          className="px-2 py-0.5 bg-violet-600/10 border border-violet-500/20 text-violet-400 text-[10px] rounded hover:scale-105 transition-all cursor-pointer font-medium"
                        >
                          {ent}
                        </button>
                      ))}
                      
                      {msg.citations.rants.map((rant) => (
                        <button
                          key={rant.id}
                          onClick={() => {
                            setActiveTab("timeline");
                            setIsChatOpen(false);
                            // Scroll to timeline element
                            setTimeout(() => {
                              document.getElementById(`timeline-rant-${rant.id}`)?.scrollIntoView({ behavior: "smooth" });
                            }, 100);
                          }}
                          className="px-2 py-0.5 bg-zinc-800/60 border border-zinc-700/50 text-zinc-400 text-[10px] rounded hover:scale-105 transition-all cursor-pointer flex items-center gap-1 font-medium"
                          title={rant.content}
                        >
                          <FileText className="w-2.5 h-2.5" />
                          <span>Rant #{rant.id}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Form Input Footer */}
          <form onSubmit={handleChatSend} className="p-4 border-t border-[#ffffff0a] bg-black/10 flex gap-2">
            <input
              type="text"
              placeholder="Ask anything about your life..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              className="flex-1 px-4 py-3 bg-white/[0.02] border border-[#ffffff0a] rounded-xl outline-none focus:border-violet-500 text-white text-xs"
              disabled={isGenerating}
            />
            <button
              id="send-chat-msg-btn"
              type="submit"
              disabled={!chatInput.trim() || isGenerating}
              className={`p-3 rounded-xl flex items-center justify-center transition-all ${
                !chatInput.trim() || isGenerating
                  ? "bg-zinc-800 text-zinc-600"
                  : "bg-white text-black hover:bg-zinc-200 cursor-pointer"
              }`}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* 🎙️ VOICE TRANSCRIPTION CONFIRMATION MODAL */}
      {showTranscriptionModal && latestTranscription && (
        <div className="fixed inset-0 bg-[#00000080] backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-lg bg-[#0e0f17] border border-[#ffffff0e] rounded-3xl p-6 shadow-2xl space-y-6 relative">
            <div className="flex items-center gap-3 border-b border-[#ffffff0a] pb-4">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <Mic className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Voice Transcribed Successfully</h3>
                <p className="text-xs text-zinc-500">Your spoken memory is now converted and fully integrated.</p>
              </div>
            </div>

            <div className="p-4 bg-white/[0.02] border border-[#ffffff06] rounded-2xl">
              <p className="text-sm text-zinc-300 italic leading-relaxed">
                "{latestTranscription}"
              </p>
            </div>

            <div className="text-xs text-zinc-500 flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></div>
              <span>Ingested into Neon SQL db, extracted Kùzu entities, and indexed Chroma embeddings.</span>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowTranscriptionModal(false);
                  setLatestTranscription(null);
                }}
                className="px-5 py-2.5 bg-white text-black font-bold rounded-xl text-xs hover:bg-zinc-200 transition-all cursor-pointer"
              >
                Dismiss Review
              </button>
            </div>
          </div>
        </div>
      )}
      
    </div>
  );
}
