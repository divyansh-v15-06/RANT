import chromadb
from backend.app.core.config import settings
from google import genai
import logging

logger = logging.getLogger(__name__)

# Global client and collection references
_chroma_client = None
_collections = {}

def get_chroma_client(user_id: int | None = None):
    global _chroma_client
    if _chroma_client is None:
        _chroma_client = chromadb.PersistentClient(path=settings.CHROMA_DB_PATH)
    collection_name = "rants_legacy" if user_id is None else f"rants_user_{user_id}"
    if collection_name not in _collections:
        _collections[collection_name] = _chroma_client.get_or_create_collection(collection_name)
    return _chroma_client, _collections[collection_name]

def get_embedding(text: str, api_key: str = None) -> list[float]:
    """
    Generates a 768-dimensional text embedding using the configured Gemini embedding model.
    If the GEMINI_API_KEY is not set, returns a mock embedding.
    """
    active_key = api_key or settings.GEMINI_API_KEY
    if not active_key:
        logger.warning("GEMINI_API_KEY is not set. Returning mock embedding.")
        # Return a deterministic mock vector of size 768
        return [0.1] * 768
        
    try:
        from google.genai import types
        client = genai.Client(api_key=active_key)
        response = client.models.embed_content(
            model=settings.GEMINI_EMBEDDING_MODEL,
            contents=text,
            config=types.EmbedContentConfig(output_dimensionality=768)
        )
        # Extract the vector values
        if response.embeddings and len(response.embeddings) > 0:
            return response.embeddings[0].values
        else:
            raise ValueError("No embeddings returned by Gemini API")
    except Exception as e:
        logger.error(f"Error generating embedding via Gemini: {e}")
        # Fallback to mock embedding
        return [0.1] * 768

def add_to_vector_store(doc_id: str, text: str, user_id: int, metadata: dict = None, api_key: str = None):
    """
    Add a text document and its embedding to ChromaDB.
    """
    _, collection = get_chroma_client(user_id)
    embedding = get_embedding(text, api_key=api_key)
    
    collection.add(
        ids=[doc_id],
        documents=[text],
        embeddings=[embedding],
        metadatas=[metadata or {}]
    )

def query_vector_store(query_text: str, user_id: int, n_results: int = 5, api_key: str = None) -> list[dict]:
    """
    Queries ChromaDB vector database using the embedded query.
    Returns list of matches.
    """
    _, collection = get_chroma_client(user_id)
    query_vector = get_embedding(query_text, api_key=api_key)
    
    results = collection.query(
        query_embeddings=[query_vector],
        n_results=n_results
    )
    
    formatted_results = []
    if results and "documents" in results and results["documents"]:
        documents = results["documents"][0]
        ids = results["ids"][0]
        metadatas = results["metadatas"][0] if "metadatas" in results and results["metadatas"] else [{}] * len(documents)
        distances = results["distances"][0] if "distances" in results and results["distances"] else [0.0] * len(documents)
        
        for idx in range(len(documents)):
            formatted_results.append({
                "id": ids[idx],
                "document": documents[idx],
                "metadata": metadatas[idx],
                "distance": distances[idx]
            })
            
    return formatted_results

async def get_embedding_async(text: str, api_key: str = None) -> list[float]:
    """
    Asynchronously generates a 768-dimensional text embedding.
    """
    active_key = api_key or settings.GEMINI_API_KEY
    if not active_key:
        logger.warning("GEMINI_API_KEY is not set. Returning mock embedding.")
        return [0.1] * 768
        
    try:
        from google.genai import types
        client = genai.Client(api_key=active_key)
        response = await client.aio.models.embed_content(
            model=settings.GEMINI_EMBEDDING_MODEL,
            contents=text,
            config=types.EmbedContentConfig(output_dimensionality=768)
        )
        if response.embeddings and len(response.embeddings) > 0:
            return response.embeddings[0].values
        else:
            raise ValueError("No embeddings returned by Gemini API")
    except Exception as e:
        logger.error(f"Error generating embedding asynchronously via Gemini: {e}")
        return [0.1] * 768

async def query_vector_store_async(query_text: str, user_id: int, n_results: int = 5, api_key: str = None) -> list[dict]:
    """
    Asynchronously queries ChromaDB using the async embedding call.
    """
    _, collection = get_chroma_client(user_id)
    query_vector = await get_embedding_async(query_text, api_key=api_key)
    
    import asyncio
    results = await asyncio.to_thread(
        collection.query,
        query_embeddings=[query_vector],
        n_results=n_results
    )
    
    formatted_results = []
    if results and "documents" in results and results["documents"]:
        documents = results["documents"][0]
        ids = results["ids"][0]
        metadatas = results["metadatas"][0] if "metadatas" in results and results["metadatas"] else [{}] * len(documents)
        distances = results["distances"][0] if "distances" in results and results["distances"] else [0.0] * len(documents)
        
        for idx in range(len(documents)):
            formatted_results.append({
                "id": ids[idx],
                "document": documents[idx],
                "metadata": metadatas[idx],
                "distance": distances[idx]
            })
            
    return formatted_results
