from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from backend.app.db.postgres import get_db
from backend.app.db.kuzu_graph import get_kuzu_db
from backend.app.models.rant import Rant
from backend.app.models.user import User
from backend.app.api.auth import get_current_user
import logging

router = APIRouter(tags=["Memory Map & Entities"])
logger = logging.getLogger(__name__)

# List of Kuzu Node tables representing entities
ENTITY_TABLES = ["Person", "Project", "Goal", "Organization", "Idea", "Place", "Task"]

# List of Kuzu Rel tables representing connections
REL_TABLES = ["KNOWS", "WORKS_ON", "MEMBER_OF", "HAS_GOAL", "HAS_PROJECT_GOAL"]

@router.get("/memory-map")
def get_memory_map(
    include_episodes: bool = Query(False, description="Whether to include raw rant Episodes in the graph representation"),
    user: User = Depends(get_current_user),
):
    """
    Returns the complete knowledge graph structure (nodes & links) for graph visualization.
    """
    conn = get_kuzu_db(user.id)
    nodes = []
    links = []
    
    # 1. Fetch core entities
    for table in ENTITY_TABLES:
        try:
            res = conn.execute(f"MATCH (n:{table}) RETURN n.name, n.description")
            while res.has_next():
                row = res.get_next()
                nodes.append({
                    "id": row[0],
                    "label": row[0],
                    "type": table,
                    "description": row[1]
                })
        except Exception as e:
            logger.error(f"Error fetching Kuzu nodes for table {table}: {e}")

    # 2. Fetch episodes if requested
    if include_episodes:
        try:
            res = conn.execute("MATCH (e:Episode) RETURN e.id, e.content, e.date")
            while res.has_next():
                row = res.get_next()
                nodes.append({
                    "id": f"episode_{row[0]}",
                    "label": f"Rant {row[2]}",
                    "type": "Episode",
                    "description": row[1]
                })
        except Exception as e:
            logger.error(f"Error fetching Episode nodes: {e}")

    # 3. Fetch relationships between core entities
    for rel in REL_TABLES:
        try:
            res = conn.execute(f"MATCH (a)-[r:{rel}]->(b) RETURN a.name, b.name")
            while res.has_next():
                row = res.get_next()
                links.append({
                    "source": row[0],
                    "target": row[1],
                    "type": rel
                })
        except Exception as e:
            logger.error(f"Error fetching Kuzu relationships for {rel}: {e}")

    # 4. Fetch MENTIONED_IN links if episodes are included
    if include_episodes:
        try:
            res = conn.execute("MATCH (n)-[r:MENTIONED_IN]->(e:Episode) RETURN n.name, e.id, label(n)")
            while res.has_next():
                row = res.get_next()
                links.append({
                    "source": row[0],
                    "target": f"episode_{row[1]}",
                    "type": "MENTIONED_IN"
                })
        except Exception as e:
            logger.error(f"Error fetching MENTIONED_IN relationships: {e}")

    return {"nodes": nodes, "links": links}

@router.get("/entities/{name}")
def get_entity_details(name: str, user: User = Depends(get_current_user)):
    """
    Returns detailed properties, connections, and raw rants associated with an entity.
    """
    conn = get_kuzu_db(user.id)
    
    # 1. Determine entity type and get description
    entity_type = None
    properties = {}
    escaped_name = name.replace("'", "\\'")
    
    for table in ENTITY_TABLES:
        try:
            res = conn.execute(f"MATCH (n:{table} {{name: '{escaped_name}'}}) RETURN n")
            # Kuzu return node as a dict
            if res.has_next():
                node_dict = res.get_next()[0]
                entity_type = table
                properties = node_dict
                break
        except Exception as e:
            logger.error(f"Error fetching entity metadata for {name} from {table}: {e}")
            
    if not entity_type:
        raise HTTPException(status_code=404, detail=f"Entity '{name}' not found in knowledge graph.")
        
    # 2. Fetch connections (relationships)
    connections = []
    # Outgoing relationships
    for rel in REL_TABLES:
        try:
            res = conn.execute(f"MATCH (n:{entity_type} {{name: '{escaped_name}'}})-[r:{rel}]->(b) RETURN b.name, label(b)")
            while res.has_next():
                row = res.get_next()
                connections.append({
                    "name": row[0],
                    "type": row[1],
                    "direction": "outgoing",
                    "relation": rel
                })
        except Exception:
            pass
            
    # Incoming relationships
    for rel in REL_TABLES:
        try:
            res = conn.execute(f"MATCH (a)-[r:{rel}]->(n:{entity_type} {{name: '{escaped_name}'}}) RETURN a.name, label(a)")
            while res.has_next():
                row = res.get_next()
                connections.append({
                    "name": row[0],
                    "type": row[1],
                    "direction": "incoming",
                    "relation": rel
                })
        except Exception:
            pass

    # 3. Fetch raw mentions (Episodes/Rants)
    mentions = []
    try:
        res = conn.execute(
            f"MATCH (n:{entity_type} {{name: '{escaped_name}'}})-[r:MENTIONED_IN]->(e:Episode) "
            f"RETURN e.id, e.content, e.date"
        )
        while res.has_next():
            row = res.get_next()
            mentions.append({
                "rant_id": int(row[0]),
                "content": row[1],
                "date": row[2]
            })
    except Exception as e:
        logger.error(f"Error fetching mentions for entity {name}: {e}")

    # Sort mentions chronologically (newest first)
    mentions.sort(key=lambda x: x["date"], reverse=True)

    return {
        "name": name,
        "type": entity_type,
        "properties": properties,
        "connections": connections,
        "mentions": mentions
    }

@router.get("/timeline")
def get_timeline(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """
    Returns a sorted historical feed of raw user rants.
    """
    rants = db.query(Rant).filter(Rant.user_id == user.id).order_by(Rant.created_at.desc()).all()
    
    # Enrich timeline with the extracted entities for each rant
    conn = get_kuzu_db(user.id)
    timeline = []
    
    for r in rants:
        entities = []
        try:
            res = conn.execute(
                f"MATCH (n)-[rel:MENTIONED_IN]->(e:Episode {{id: '{r.id}'}}) "
                f"RETURN n.name, label(n)"
            )
            while res.has_next():
                row = res.get_next()
                entities.append({
                    "name": row[0],
                    "type": row[1]
                })
        except Exception:
            pass
            
        timeline.append({
            "id": r.id,
            "content": r.content,
            "created_at": r.created_at.isoformat(),
            "entities": entities
        })
        
    return timeline
