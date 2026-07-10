from datetime import datetime
from sqlalchemy.orm import Session
from backend.app.models.rant import Rant
from backend.app.db.postgres import SessionLocal
from backend.app.db.kuzu_graph import get_kuzu_db
from backend.app.db.chroma_vector import add_to_vector_store
from backend.app.services.extraction import extract_entities_and_relations, ExtractionResult
import logging

logger = logging.getLogger(__name__)

def ingest_user_rant(db: Session, user_id: int, content: str, provider: str = "gemini", api_key: str = None) -> Rant:
    """
    Core Ingestion Pipeline:
    1. Stores raw text in PostgreSQL.
    2. Runs model extraction pipeline (entities & relationships).
    3. Populates Kuzu Graph Database (Nodes, relationships, and mentioned-in Episode edges).
    4. Stores embedding vectors in ChromaDB.
    """
    # 1. Save raw rant to PostgreSQL
    db_rant = Rant(user_id=user_id, content=content, created_at=datetime.utcnow())
    db.add(db_rant)
    db.commit()
    db.refresh(db_rant)
    
    rant_id_str = str(db_rant.id)
    rant_date_str = db_rant.created_at.strftime("%Y-%m-%d %H:%M:%S")
    
    # 2. Extract entities and relationships
    logger.info(f"Extracting entities for Rant ID: {rant_id_str} via {provider}")
    extraction: ExtractionResult = extract_entities_and_relations(content, provider=provider, api_key=api_key)
    
    # 3. Write to Kuzu Graph Database
    try:
        conn = get_kuzu_db(user_id)
        
        # Merge Episode node for this rant
        # Escaping quotes in Cypher
        escaped_content = content.replace("'", "\\'")
        conn.execute(
            f"MERGE (e:Episode {{id: '{rant_id_str}'}}) "
            f"ON CREATE SET e.content = '{escaped_content}', e.date = '{rant_date_str}'"
        )
        
        # Merge Extracted Entities and link them to the Episode
        for entity in extraction.entities:
            escaped_name = entity.name.replace("'", "\\'")
            escaped_desc = entity.description.replace("'", "\\'")
            
            # Formulate type-specific properties
            props = [f"name: '{escaped_name}'"]
            set_clauses = [f"n.description = '{escaped_desc}'"]
            
            if entity.type == "Person" and entity.met_date:
                val = entity.met_date.replace("'", "\\'")
                set_clauses.append(f"n.met_date = '{val}'")
            elif entity.type in ["Project", "Goal", "Task"] and entity.status:
                val = entity.status.replace("'", "\\'")
                set_clauses.append(f"n.status = '{val}'")
            if entity.type in ["Goal", "Task", "Event"] and entity.target_date:
                val = entity.target_date.replace("'", "\\'")
                set_clauses.append(f"n.target_date = '{val}'")
                
            props_str = ", ".join(props)
            set_str = ", ".join(set_clauses)
            
            # Execute entity merge
            conn.execute(
                f"MERGE (n:{entity.type} {{{props_str}}}) "
                f"ON CREATE SET {set_str} "
                f"ON MATCH SET {set_str}"
            )
            
            # Link entity MENTIONED_IN Episode
            conn.execute(
                f"MATCH (n:{entity.type} {{name: '{escaped_name}'}}), (e:Episode {{id: '{rant_id_str}'}}) "
                f"MERGE (n)-[r:MENTIONED_IN]->(e)"
            )
            
        # Merge Extracted Relationships
        # Ensure that source and target nodes exist before linking them,
        # otherwise Kuzu MATCH will fail to find them.
        # Find matching entities types in the extracted list
        entity_types = {e.name.lower(): e.type for e in extraction.entities}
        
        # Default types for fallback if not in extraction list (e.g. references to previous entities)
        # We can search existing tables or assume "Person" as a safe fallback or fetch from schema.
        # Let's write a lookup function, but for now we fallback to Person/Project based on common names
        def get_entity_type(name: str) -> str:
            name_lower = name.lower()
            if name_lower in entity_types:
                return entity_types[name_lower]
            # Simple heuristic database scan or default
            # In a robust system, we check Kuzu tables or query Kuzu. Let's do a fast query:
            escaped_name = name.replace("'", "\\'")
            for t in ["Person", "Project", "Goal", "Organization", "Idea", "Place", "Task"]:
                res = conn.execute(f"MATCH (n:{t} {{name: '{escaped_name}'}}) RETURN count(n) as cnt")
                if res.has_next():
                    row = res.get_next()
                    if row[0] > 0:
                        return t
            return "Person" # Safe default fallback
            
        for relation in extraction.relations:
            src_type = get_entity_type(relation.source)
            tgt_type = get_entity_type(relation.target)
            
            escaped_src = relation.source.replace("'", "\\'")
            escaped_tgt = relation.target.replace("'", "\\'")
            
            # Insert relationship
            # Merge is supported on relationship edges
            conn.execute(
                f"MATCH (src:{src_type} {{name: '{escaped_src}'}}), (tgt:{tgt_type} {{name: '{escaped_tgt}'}}) "
                f"MERGE (src)-[r:{relation.type}]->(tgt)"
            )
            
    except Exception as e:
        logger.error(f"Failed to ingest entities/relations into Kuzu Graph: {e}")
        # Continue so the overall ingestion doesn't fail
        
    # 4. Index in ChromaDB Vector Database
    try:
        add_to_vector_store(
            doc_id=rant_id_str,
            text=content,
            user_id=user_id,
            metadata={
                "user_id": user_id,
                "created_at": rant_date_str
            },
            api_key=api_key
        )
    except Exception as e:
        logger.error(f"Failed to add document to ChromaDB vector store: {e}")
        
    return db_rant

def save_raw_rant(db: Session, user_id: int, content: str) -> Rant:
    """
    Saves a raw text rant to PostgreSQL immediately so we can return quickly.
    """
    db_rant = Rant(user_id=user_id, content=content, created_at=datetime.utcnow())
    db.add(db_rant)
    db.commit()
    db.refresh(db_rant)
    return db_rant

def ingest_rant_background_task(rant_id: int, content: str, user_id: int, created_at: datetime, provider: str = "gemini", api_key: str = None):
    """
    Runs the heavy extraction and indexing pipeline in the background.
    """
    rant_id_str = str(rant_id)
    rant_date_str = created_at.strftime("%Y-%m-%d %H:%M:%S")
    
    # 2. Extract entities and relationships using active provider
    logger.info(f"[Background] Extracting entities for Rant ID: {rant_id_str} via {provider}")
    try:
        extraction: ExtractionResult = extract_entities_and_relations(content, provider=provider, api_key=api_key)
    except Exception as e:
        logger.error(f"[Background] {provider.upper()} entity extraction failed: {e}")
        return
        
    # 3. Write to Kuzu Graph Database
    try:
        conn = get_kuzu_db(user_id)
        
        # Merge Episode node for this rant
        escaped_content = content.replace("'", "\\'")
        conn.execute(
            f"MERGE (e:Episode {{id: '{rant_id_str}'}}) "
            f"ON CREATE SET e.content = '{escaped_content}', e.date = '{rant_date_str}'"
        )
        
        # Merge Extracted Entities and link them to the Episode
        for entity in extraction.entities:
            escaped_name = entity.name.replace("'", "\\'")
            escaped_desc = entity.description.replace("'", "\\'")
            
            # Formulate type-specific properties
            props = [f"name: '{escaped_name}'"]
            set_clauses = [f"n.description = '{escaped_desc}'"]
            
            if entity.type == "Person" and entity.met_date:
                val = entity.met_date.replace("'", "\\'")
                set_clauses.append(f"n.met_date = '{val}'")
            elif entity.type in ["Project", "Goal", "Task"] and entity.status:
                val = entity.status.replace("'", "\\'")
                set_clauses.append(f"n.status = '{val}'")
            if entity.type in ["Goal", "Task", "Event"] and entity.target_date:
                val = entity.target_date.replace("'", "\\'")
                set_clauses.append(f"n.target_date = '{val}'")
                
            props_str = ", ".join(props)
            set_str = ", ".join(set_clauses)
            
            # Execute entity merge
            conn.execute(
                f"MERGE (n:{entity.type} {{{props_str}}}) "
                f"ON CREATE SET {set_str} "
                f"ON MATCH SET {set_str}"
            )
            
            # Link entity MENTIONED_IN Episode
            conn.execute(
                f"MATCH (n:{entity.type} {{name: '{escaped_name}'}}), (e:Episode {{id: '{rant_id_str}'}}) "
                f"MERGE (n)-[r:MENTIONED_IN]->(e)"
            )
            
        # Merge Extracted Relationships
        entity_types = {e.name.lower(): e.type for e in extraction.entities}
        
        def get_entity_type(name: str) -> str:
            name_lower = name.lower()
            if name_lower in entity_types:
                return entity_types[name_lower]
            escaped_name = name.replace("'", "\\'")
            for t in ["Person", "Project", "Goal", "Organization", "Idea", "Place", "Task"]:
                res = conn.execute(f"MATCH (n:{t} {{name: '{escaped_name}'}}) RETURN count(n) as cnt")
                if res.has_next():
                    row = res.get_next()
                    if row[0] > 0:
                        return t
            return "Person"
            
        for relation in extraction.relations:
            src_type = get_entity_type(relation.source)
            tgt_type = get_entity_type(relation.target)
            
            escaped_src = relation.source.replace("'", "\\'")
            escaped_tgt = relation.target.replace("'", "\\'")
            
            conn.execute(
                f"MATCH (src:{src_type} {{name: '{escaped_src}'}}), (tgt:{tgt_type} {{name: '{escaped_tgt}'}}) "
                f"MERGE (src)-[r:{relation.type}]->(tgt)"
            )
            
    except Exception as e:
        logger.error(f"[Background] Failed to ingest entities into Kuzu Graph: {e}")
        
    # 4. Index in ChromaDB Vector Database
    try:
        add_to_vector_store(
            doc_id=rant_id_str,
            text=content,
            user_id=user_id,
            metadata={
                "user_id": user_id,
                "created_at": rant_date_str
            },
            api_key=api_key
        )
    except Exception as e:
        logger.error(f"[Background] Failed to add document to ChromaDB: {e}")
