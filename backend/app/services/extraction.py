from pydantic import BaseModel, Field
from google import genai
from google.genai import types
from backend.app.core.config import settings
import logging
import json
import re
import time

logger = logging.getLogger(__name__)

class Entity(BaseModel):
    name: str = Field(description="The canonical name of the entity (e.g., 'Rahul', 'Echo Project')")
    type: str = Field(description="Type of entity. Must be one of: Person, Project, Goal, Event, Idea, Place, Organization, Task")
    description: str = Field(default="", description="A short description summarizing what is mentioned about them in the text")
    met_date: str = Field(default="", description="For Person: when the user met them (if mentioned). Else empty.")
    status: str = Field(default="", description="For Project/Goal/Task: status (active, completed, pending, etc.)")
    target_date: str = Field(default="", description="For Goal/Task/Event: targeted completion or event date.")

class Relation(BaseModel):
    source: str = Field(description="The name of the source entity (matching name in entities list)")
    target: str = Field(description="The name of the target entity (matching name in entities list)")
    type: str = Field(description="Type of connection. Must be one of: KNOWS, WORKS_ON, HAS_GOAL, HAS_PROJECT_GOAL, MEMBER_OF, INTERESTED_IN, CREATED")

class ExtractionResult(BaseModel):
    entities: list[Entity] = Field(default_factory=list)
    relations: list[Relation] = Field(default_factory=list)

def extract_entities_and_relations(text: str, provider: str = "gemini", api_key: str = None) -> ExtractionResult:
    """
    Extracts semantic entities and relations from a user's rant.
    Uses Structured Outputs for Gemini, Groq, or OpenAI if API key is present; otherwise falls back to a mock rule-based parser.
    """
    active_key = api_key
    if not active_key:
        if provider == "gemini":
            active_key = settings.GEMINI_API_KEY
        elif provider == "groq":
            active_key = settings.GROQ_API_KEY
        elif provider == "openai":
            active_key = settings.OPENAI_API_KEY
            
    if not active_key:
        logger.warning(f"{provider.upper()} API key not set. Falling back to Mock Rule-based Ingestion.")
        return mock_extraction(text)
        
    max_retries = 3
    retry_delay = 1.0
    
    for attempt in range(max_retries):
        try:
            if provider == "gemini":
                client = genai.Client(api_key=active_key)
                
                prompt = f"""
                Analyze the following personal diary/conversational text (a user's "rant") and extract entities and relationships.
                
                Guidelines:
                1. Entities can be:
                   - Person (e.g., Alice, Bob)
                   - Project (e.g., Echo, GhostFence)
                   - Goal (e.g., Learn Rust, Get Internship)
                   - Event (e.g., GDG Meetup, DevFest)
                   - Idea (e.g., rewriting backend in Go)
                   - Place (e.g., SF office, Coffee shop)
                   - Organization (e.g., Google, OpenAI)
                   - Task (e.g., finish README, write tests)
                2. Identify relations:
                   - KNOWS (Person -> Person)
                   - WORKS_ON (Person -> Project)
                   - HAS_GOAL (Person -> Goal)
                   - HAS_PROJECT_GOAL (Project -> Goal)
                   - MEMBER_OF (Person -> Organization)
                   - INTERESTED_IN (Person -> Idea)
                   - CREATED (Person -> Project/Idea)
                
                Text to analyze:
                "{text}"
                """
                
                response = client.models.generate_content(
                    model=settings.GEMINI_MODEL,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=ExtractionResult,
                        temperature=0.1
                    )
                )
                
                if response.parsed:
                    return response.parsed
                else:
                    data = json.loads(response.text)
                    return ExtractionResult(**data)
                    
            elif provider == "groq":
                from groq import Groq
                client = Groq(api_key=active_key)
                
                system_msg = """
                You are a precise data extraction engine. Extract entities and relationships from the text.
                Your response MUST be a JSON object containing exactly:
                {
                  "entities": [
                    {"name": "...", "type": "...", "description": "...", "met_date": "...", "status": "...", "target_date": "..."}
                  ],
                  "relations": [
                    {"source": "...", "target": "...", "type": "..."}
                  ]
                }
                
                Entity types allowed: Person, Project, Goal, Event, Idea, Place, Organization, Task
                Relation types allowed: KNOWS, WORKS_ON, HAS_GOAL, HAS_PROJECT_GOAL, MEMBER_OF, INTERESTED_IN, CREATED
                
                Guidelines:
                1. Keep entity names normalized.
                2. Set met_date only for Person. Set status only for Project/Goal/Task. Set target_date only for Goal/Task/Event.
                3. Do not output anything except valid JSON.
                """
                
                response = client.chat.completions.create(
                    model=settings.GROQ_MODEL,
                    messages=[
                        {"role": "system", "content": system_msg},
                        {"role": "user", "content": text}
                    ],
                    response_format={"type": "json_object"},
                    temperature=0.1
                )
                data = json.loads(response.choices[0].message.content)
                return ExtractionResult(**data)
                
            elif provider == "openai":
                from openai import OpenAI
                client = OpenAI(api_key=active_key)
                
                system_msg = """
                Extract entities and relationships from the text according to the provided schema.
                Entity types allowed: Person, Project, Goal, Event, Idea, Place, Organization, Task
                Relation types allowed: KNOWS, WORKS_ON, HAS_GOAL, HAS_PROJECT_GOAL, MEMBER_OF, INTERESTED_IN, CREATED
                """
                
                response = client.beta.chat.completions.parse(
                    model=settings.OPENAI_MODEL,
                    messages=[
                        {"role": "system", "content": system_msg},
                        {"role": "user", "content": text}
                    ],
                    response_format=ExtractionResult,
                    temperature=0.1
                )
                return response.choices[0].message.parsed
                
        except Exception as e:
            if "503" in str(e) or "temp" in str(e).lower() or "overloaded" in str(e).lower() or "demand" in str(e).lower():
                if attempt < max_retries - 1:
                    logger.warning(f"{provider.upper()} API returned temporary error. Retrying in {retry_delay}s... (Attempt {attempt+1}/{max_retries})")
                    time.sleep(retry_delay)
                    retry_delay *= 2
                    continue
            logger.error(f"{provider.upper()} entity extraction failed: {e}. Falling back to mock parsing.")
            return mock_extraction(text)

def mock_extraction(text: str) -> ExtractionResult:
    """
    Fallback mock parser that extracts simple predefined names/keywords
    to demonstrate Rant functionality without an active Gemini API key.
    """
    entities = []
    relations = []
    
    # Check for people
    people_matches = re.findall(r'\b(Rahul|Ayush|Alice|Bob|Sara|Vikram)\b', text, re.IGNORECASE)
    # Check for projects
    project_matches = re.findall(r'\b(Echo|GhostFence|AgroChain|Rant)\b', text, re.IGNORECASE)
    # Check for organizations
    org_matches = re.findall(r'\b(GDG|Google|OpenAI|DeepMind)\b', text, re.IGNORECASE)
    
    # Normalize names
    found_people = list(set([p.capitalize() for p in people_matches]))
    found_projects = list(set([pr.capitalize() for pr in project_matches]))
    found_orgs = list(set([o.upper() if o.lower() == 'gdg' else o.capitalize() for o in org_matches]))
    
    for p in found_people:
        entities.append(Entity(
            name=p,
            type="Person",
            description=f"A person named {p} mentioned in the rant.",
            status="active"
        ))
        
    for pr in found_projects:
        entities.append(Entity(
            name=pr,
            type="Project",
            description=f"A project called {pr} mentioned in the rant.",
            status="active"
        ))
        
    for o in found_orgs:
        entities.append(Entity(
            name=o,
            type="Organization",
            description=f"An organization called {o} mentioned in the rant."
        ))

    # Add dummy goals / ideas if mentioned
    if "rust" in text.lower():
        entities.append(Entity(name="Learn Rust", type="Goal", description="Goal to learn Rust programming language.", status="active"))
        for p in found_people:
            relations.append(Relation(source=p, target="Learn Rust", type="HAS_GOAL"))
            
    if "internship" in text.lower() or "intern" in text.lower():
        entities.append(Entity(name="Get Internship", type="Goal", description="Apply for internships.", status="pending"))
        for p in found_people:
            relations.append(Relation(source=p, target="Get Internship", type="HAS_GOAL"))
            
    # Establish relations based on presence
    for p in found_people:
        for pr in found_projects:
            relations.append(Relation(source=p, target=pr, type="WORKS_ON"))
        for o in found_orgs:
            relations.append(Relation(source=p, target=o, type="MEMBER_OF"))
            
    if len(found_people) > 1:
        # Link first two people
        relations.append(Relation(source=found_people[0], target=found_people[1], type="KNOWS"))

    return ExtractionResult(entities=entities, relations=relations)
