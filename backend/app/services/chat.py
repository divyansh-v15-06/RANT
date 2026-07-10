import json
import re
from google import genai
from backend.app.core.config import settings
from backend.app.db.chroma_vector import query_vector_store_async
from backend.app.db.kuzu_graph import get_kuzu_db
import logging
import asyncio

logger = logging.getLogger(__name__)

# List of Kuzu Node tables representing entities
ENTITY_TABLES = ["Person", "Project", "Goal", "Organization", "Idea", "Place", "Task"]

async def retrieve_graph_context(query: str, user_id: int) -> tuple[list[str], list[str]]:
    """
    Scans the Kuzu Graph DB for entities and relationships mentioned in the query text.
    """
    conn = get_kuzu_db(user_id)
    detected_entities = []
    entities_cited = []
    
    query_lower = query.lower()
    query_words = set(re.findall(r'\b\w+\b', query_lower))
    
    for table in ENTITY_TABLES:
        try:
            res = await asyncio.to_thread(conn.execute, f"MATCH (n:{table}) RETURN n.name")
            while res.has_next():
                entity_name = res.get_next()[0]
                entity_name_lower = entity_name.lower()
                
                # Heuristic: split entity name and check overlap with query words
                entity_words = re.findall(r'\b\w+\b', entity_name_lower)
                if not entity_words:
                    continue
                if any(w in query_words for w in entity_words):
                    # Exact word boundary match
                    if re.search(rf'\b{re.escape(entity_name_lower)}\b', query_lower):
                        detected_entities.append((entity_name, table))
                        entities_cited.append(entity_name)
        except Exception:
            pass

    graph_relations = []
    for ent_name, ent_type in detected_entities:
        escaped_name = ent_name.replace("'", "\\'")
        # Outgoing edges
        try:
            res = await asyncio.to_thread(
                conn.execute,
                f"MATCH (a:{ent_type} {{name: '{escaped_name}'}})-[r]->(b) "
                f"RETURN label(a), a.name, label(r), label(b), b.name"
            )
            while res.has_next():
                row = res.get_next()
                if row[2] != "MENTIONED_IN":
                    graph_relations.append(f"{row[0]} '{row[1]}' {row[2]} {row[3]} '{row[4]}'")
                    entities_cited.append(row[4])
        except Exception:
            pass
            
        # Incoming edges
        try:
            res = await asyncio.to_thread(
                conn.execute,
                f"MATCH (a)-[r]->(b:{ent_type} {{name: '{escaped_name}'}}) "
                f"RETURN label(a), a.name, label(r), label(b), b.name"
            )
            while res.has_next():
                row = res.get_next()
                if row[2] != "MENTIONED_IN":
                    graph_relations.append(f"{row[0]} '{row[1]}' {row[2]} {row[3]} '{row[4]}'")
                    entities_cited.append(row[1])
        except Exception:
            pass

    return graph_relations, entities_cited

async def retrieve_memory_context(query: str, user_id: int, api_key: str = None) -> tuple[str, list[dict], list[str]]:
    """
    Retrieves context for the user query using concurrent execution:
    1. Semantic Search (ChromaDB): Top 3 semantically relevant rants.
    2. Graph Traversal (Kuzu): Connected nodes/edges for entities detected in query.
    Returns:
      - formatted_context: Consolidated context string.
      - rants_cited: List of raw rants used as context (dict containing id, content).
      - entities_cited: List of entities used as context.
    """
    # Trigger vector search and graph search in parallel
    sem_task = query_vector_store_async(query, user_id=user_id, n_results=3, api_key=api_key)
    graph_task = retrieve_graph_context(query, user_id)
    
    try:
        sem_results, (graph_relations, graph_entities) = await asyncio.gather(sem_task, graph_task)
    except Exception as e:
        logger.error(f"Concurrent retrieval failed: {e}")
        sem_results = []
        graph_relations = []
        graph_entities = []
        
    rants_cited = []
    semantic_texts = []
    for idx, res in enumerate(sem_results):
        rant_id = res["id"]
        doc = res["document"]
        created_at = res["metadata"].get("created_at", "Unknown Date")
        rants_cited.append({
            "id": rant_id,
            "content": doc[:200] + "..." if len(doc) > 200 else doc,
            "created_at": created_at
        })
        semantic_texts.append(f"Memory [{created_at}] (Rant ID: {rant_id}): \"{doc}\"")
        
    entities_cited = list(set(graph_entities))

    # --- 3. Format Context String ---
    context_parts = []
    
    if semantic_texts:
        context_parts.append("### Relevant Conversations (Semantically Matched):")
        context_parts.extend(semantic_texts)
        
    if graph_relations:
        context_parts.append("\n### Knowledge Graph Connections:")
        context_parts.extend(list(set(graph_relations))) # Deduplicate relations
        
    formatted_context = "\n".join(context_parts)
    return formatted_context, rants_cited, entities_cited

async def stream_chat_response(query: str, user_id: int, provider: str = "gemini", api_key: str = None):
    """
    Asynchronous generator yielding SSE events for streaming model responses (Gemini, Groq, or OpenAI).
    Includes memory citations in the final payload.
    """
    # Vector database currently always uses the Gemini embedding model
    formatted_context, rants_cited, entities_cited = await retrieve_memory_context(query, user_id, api_key=None)
    
    # Default instruction prompt
    system_prompt = (
        "You are Rant, a helpful and highly personalized AI Memory OS companion.\n"
        "Your task is to answer the user's query using the retrieved context from their past rants and long-term knowledge graph.\n"
        "Be natural, warm, and conversational. Refer to people, projects, and events as things you already know, "
        "because you represent their personal memory.\n"
        "If the context does not contain the answer, politely say you don't recall it yet.\n\n"
        f"--- CONTEXT ---\n{formatted_context}\n----------------\n\n"
        f"User Query: {query}"
    )
    
    # Select key based on active provider
    active_key = api_key
    if not active_key:
        if provider == "gemini":
            active_key = settings.GEMINI_API_KEY
        elif provider == "groq":
            active_key = settings.GROQ_API_KEY
        elif provider == "openai":
            active_key = settings.OPENAI_API_KEY
            
    if not active_key:
        # Yield mock response if no key is configured
        mock_response = (
            f"🚀 **Welcome to Rant offline demo mode ({provider.upper()})!**\n\n"
            f"You asked: *\"{query}\"*\n\n"
            "Here is how Rant retrieval context would look behind the scenes:\n"
        )
        
        if formatted_context:
            mock_response += f"```markdown\n{formatted_context}\n```\n"
        else:
            mock_response += "*No memories retrieved for this query. Start ranting to build context!*\n"
            
        mock_response += (
            f"\nSince you haven't added a {provider.upper()} API key yet, I am generating this mock response to show you how the UI works. "
            f"Add your {provider.upper()} API key in Settings to experience active memory-aware chatting!"
        )
        
        # Stream mock response character by character/word by word to simulate SSE
        words = mock_response.split(" ")
        for i in range(0, len(words), 3):
            chunk = " ".join(words[i:i+3]) + " "
            yield f"data: {json.dumps({'text': chunk})}\n\n"
            await asyncio.sleep(0.05)
            
        # Yield final citations
        yield f"data: {json.dumps({'citations': {'rants': rants_cited, 'entities': entities_cited}})}\n\n"
        return
        
    max_retries = 3
    retry_delay = 1.0
    
    for attempt in range(max_retries):
        try:
            if provider == "gemini":
                client = genai.Client(api_key=active_key)
                response_stream = client.models.generate_content_stream(
                    model=settings.GEMINI_MODEL,
                    contents=system_prompt
                )
                for chunk in response_stream:
                    if chunk.text:
                        yield f"data: {json.dumps({'text': chunk.text})}\n\n"
                        
            elif provider == "groq":
                from groq import Groq
                client = Groq(api_key=active_key)
                completion = client.chat.completions.create(
                    model=settings.GROQ_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt}
                    ],
                    stream=True
                )
                for chunk in completion:
                    if chunk.choices and chunk.choices[0].delta.content:
                        yield f"data: {json.dumps({'text': chunk.choices[0].delta.content})}\n\n"
                        
            elif provider == "openai":
                from openai import OpenAI
                client = OpenAI(api_key=active_key)
                completion = client.chat.completions.create(
                    model=settings.OPENAI_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt}
                    ],
                    stream=True
                )
                for chunk in completion:
                    if chunk.choices and chunk.choices[0].delta.content:
                        yield f"data: {json.dumps({'text': chunk.choices[0].delta.content})}\n\n"
                        
            # Send final citations packet
            yield f"data: {json.dumps({'citations': {'rants': rants_cited, 'entities': entities_cited}})}\n\n"
            return
            
        except Exception as e:
            if "503" in str(e) or "temp" in str(e).lower() or "overloaded" in str(e).lower() or "demand" in str(e).lower():
                if attempt < max_retries - 1:
                    logger.warning(f"{provider.upper()} API returned temporary error. Retrying in {retry_delay}s... (Attempt {attempt+1}/{max_retries})")
                    await asyncio.sleep(retry_delay)
                    retry_delay *= 2
                    continue
            logger.error(f"{provider.upper()} Streaming generation failed: {e}")
            error_msg = f"Error generating streaming response: {str(e)}"
            yield f"data: {json.dumps({'error': error_msg})}\n\n"
            return
