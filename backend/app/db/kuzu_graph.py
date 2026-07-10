import os
import kuzu
from backend.app.core.config import settings

# Global Kuzu DB and connection references
_db = None
_conn = None

def get_kuzu_db():
    global _db, _conn
    if _db is None:
        db_path = settings.KUZU_DB_PATH
        # Ensure parent directory exists
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        _db = kuzu.Database(db_path)
        _conn = kuzu.Connection(_db)
        init_kuzu_schema(_conn)
    return _conn

def init_kuzu_schema(conn: kuzu.Connection):
    """
    Initializes Rant Knowledge Graph schemas in Kuzu.
    Wraps queries in try-except to handle cases where schemas are already created.
    """
    node_tables = [
        "CREATE NODE TABLE Person(name STRING, met_date STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Project(name STRING, status STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Goal(name STRING, status STRING, target_date STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Organization(name STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Idea(name STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Place(name STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Task(name STRING, status STRING, created_at STRING, description STRING, PRIMARY KEY (name))",
        "CREATE NODE TABLE Episode(id STRING, content STRING, date STRING, PRIMARY KEY (id))"
    ]
    
    rel_tables = [
        "CREATE REL TABLE KNOWS(FROM Person TO Person)",
        "CREATE REL TABLE WORKS_ON(FROM Person TO Project)",
        "CREATE REL TABLE MEMBER_OF(FROM Person TO Organization)",
        "CREATE REL TABLE HAS_GOAL(FROM Person TO Goal)",
        "CREATE REL TABLE HAS_PROJECT_GOAL(FROM Project TO Goal)",
        "CREATE REL TABLE MENTIONED_IN(FROM Person TO Episode, FROM Project TO Episode, FROM Goal TO Episode, FROM Organization TO Episode, FROM Idea TO Episode, FROM Place TO Episode, FROM Task TO Episode)"
    ]

    for create_query in node_tables:
        try:
            conn.execute(create_query)
        except Exception as e:
            # Table likely already exists
            pass

    for create_query in rel_tables:
        try:
            conn.execute(create_query)
        except Exception as e:
            # Rel table likely already exists
            pass
