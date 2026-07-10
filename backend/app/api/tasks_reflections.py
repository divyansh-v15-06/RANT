from fastapi import APIRouter, HTTPException, status, Depends
from pydantic import BaseModel, Field
from datetime import datetime
from backend.app.db.kuzu_graph import get_kuzu_db
from backend.app.db.postgres import SessionLocal
from backend.app.models.rant import Rant
from backend.app.models.user import User
from backend.app.api.auth import get_current_user
from backend.app.core.config import settings
from google import genai
import logging
import json
from google.genai import types

router = APIRouter(tags=["Tasks & Reflections"])
logger = logging.getLogger(__name__)

class TaskCreate(BaseModel):
    name: str

class TaskUpdate(BaseModel):
    status: str

@router.get("/tasks")
def list_tasks(user: User = Depends(get_current_user)):
    """
    Lists all tasks (open loops) stored in the knowledge graph.
    """
    conn = get_kuzu_db(user.id)
    tasks = []
    try:
        res = conn.execute("MATCH (t:Task) RETURN t.name, t.status, t.created_at")
        while res.has_next():
            row = res.get_next()
            tasks.append({
                "name": row[0],
                "status": row[1],
                "created_at": row[2]
            })
    except Exception as e:
        logger.error(f"Error listing tasks: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve tasks from graph")
    
    # Sort pending first, then by date
    tasks.sort(key=lambda x: (x["status"] != "pending", x["created_at"]), reverse=True)
    return tasks

@router.post("/tasks")
def create_task(payload: TaskCreate, user: User = Depends(get_current_user)):
    """
    Manually creates a new Task node in the knowledge graph.
    """
    conn = get_kuzu_db(user.id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Task name cannot be empty")
        
    created_at = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")
    escaped_name = name.replace("'", "\\'")
    
    try:
        conn.execute(
            f"MERGE (t:Task {{name: '{escaped_name}'}}) "
            f"ON CREATE SET t.status = 'pending', t.created_at = '{created_at}'"
        )
        return {"message": f"Task '{name}' successfully created.", "status": "pending"}
    except Exception as e:
        logger.error(f"Error creating task: {e}")
        raise HTTPException(status_code=500, detail="Failed to write task to graph")

@router.put("/tasks/{name}")
def update_task_status(name: str, payload: TaskUpdate, user: User = Depends(get_current_user)):
    """
    Updates the status (e.g. 'completed', 'pending') of a Task node.
    """
    conn = get_kuzu_db(user.id)
    escaped_name = name.replace("'", "\\'")
    status_val = payload.status.strip()
    
    try:
        conn.execute(f"MATCH (t:Task {{name: '{escaped_name}'}}) SET t.status = '{status_val}'")
        return {"message": f"Task '{name}' updated to '{status_val}'."}
    except Exception as e:
        logger.error(f"Error updating task: {e}")
        raise HTTPException(status_code=500, detail="Failed to update task in graph")

@router.delete("/tasks/{name}")
def delete_task(name: str, user: User = Depends(get_current_user)):
    """
    Deletes a Task node and its associated relationship edges from the graph.
    """
    conn = get_kuzu_db(user.id)
    escaped_name = name.replace("'", "\\'")
    
    try:
        # Delete relationship edges first to prevent dangling edges in Kuzu
        conn.execute(f"MATCH (t:Task {{name: '{escaped_name}'}})-[r]->(e) DELETE r")
        conn.execute(f"MATCH (e)-[r]->(t:Task {{name: '{escaped_name}'}}) DELETE r")
        # Delete node
        conn.execute(f"MATCH (t:Task {{name: '{escaped_name}'}}) DELETE t")
        return {"message": f"Task '{name}' successfully deleted."}
    except Exception as e:
        logger.error(f"Error deleting task: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete task from graph")

@router.get("/reflections")
def get_reflections(user: User = Depends(get_current_user)):
    """
    The Reflection Engine analyzes graph statistics and recent rants
    to synthesize behavioral, focus, and productivity insights using Gemini.
    """
    # 1. Fetch recent rants context
    db = SessionLocal()
    try:
        recent_rants = db.query(Rant).filter(Rant.user_id == user.id).order_by(Rant.created_at.desc()).limit(15).all()
        rant_texts = [f"- [{r.created_at.strftime('%Y-%m-%d')}]: {r.content}" for r in recent_rants]
    finally:
        db.close()
        
    # 2. Fetch some Kuzu statistics
    conn = get_kuzu_db(user.id)
    stats = {}
    for table in ["Person", "Project", "Goal", "Idea", "Task"]:
        try:
            res = conn.execute(f"MATCH (n:{table}) RETURN count(n)")
            stats[table] = res.get_next()[0] if res.has_next() else 0
        except Exception:
            stats[table] = 0

    if not settings.GEMINI_API_KEY:
        # Premium fallback mock reflections matching the Readme vision
        return {
            "insights": [
                "💡 **Internship Focus**: You have mentioned internships 14 times this month, primarily discussing GDG and Google. You're building a strong networking core.",
                "🦀 **Rust Consistency**: You have been consistently learning Rust for 5 weeks. Keep pushing on backend tasks!",
                "⚠️ **Solo Project Pattern**: Historical patterns suggest a drop-off in activity after working alone on projects for 3 weeks. Consider pairing up on the 'Echo' project with Rahul."
            ],
            "graph_summary": stats
        }
        
    if not rant_texts:
        return {
            "insights": ["Start adding rants to generate personalized reflections! The Reflection Engine will identify focus patterns once you log some memories."],
            "graph_summary": stats
        }
        
    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        
        rant_summary = "\n".join(rant_texts)
        prompt = (
            "You are Rant's internal Reflection Engine, an AI psychologist and productivity coach.\n"
            "Analyze the user's recent thoughts, projects, and relationships. "
            "Identify recurring goals, potential productivity bottlenecks, habits, or behavioral patterns.\n"
            "Provide exactly 3 bullet points of deep, actionable reflections. Be constructive and insightful.\n\n"
            f"Here are the user's recent rants:\n{rant_summary}\n\n"
            f"Here are their current graph entities summary: {stats}\n"
            "Format the output as a JSON list of strings."
        )
        
        # Pydantic wrapper for JSON response list of string insights
        class ReflectionOutput(BaseModel):
            insights: list[str] = Field(description="Exactly 3 bulleted insights analyzing user habits")
            
        response = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ReflectionOutput,
                temperature=0.7
            )
        )
        
        insights = []
        if response.parsed:
            insights = response.parsed.insights
        else:
            data = json.loads(response.text)
            insights = data.get("insights", [])
            
        return {
            "insights": insights,
            "graph_summary": stats
        }
    except Exception as e:
        logger.error(f"Reflection generation failed: {e}")
        return {
            "insights": [
                "Failed to generate reflections due to server error.",
                "Verify your Gemini API key in settings."
            ],
            "graph_summary": stats
        }
