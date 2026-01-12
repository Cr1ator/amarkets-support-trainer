from pydantic import BaseModel, Field
from typing import List, Dict, Optional
from enum import Enum


class DifficultyLevel(str, Enum):
    EASY = "easy"
    NORMAL = "normal"
    HARD = "hard"
    BAD_DAY = "bad_day"


class ChatMessage(BaseModel):
    role: str
    content: str
    timestamp: Optional[str] = None


class ClientProfile(BaseModel):
    level: str
    emotion: str
    style: str
    goal: str
    topic: str
    context: str
    extra: str
    language: str
    has_read_faq: bool = False
    asks_multiple_questions: bool = False
    has_false_belief: str = ""
    difficulty: str = "normal"


class DetailedScore(BaseModel):
    correctness: int = Field(ge=0, le=100)
    completeness: int = Field(ge=0, le=100)
    clarity: int = Field(ge=0, le=100)
    tone: int = Field(ge=0, le=100)
    emotion_handling: int = Field(ge=0, le=100)
    initiative: int = Field(ge=0, le=100)

# НОВАЯ МОДЕЛЬ: Рекомендация по исправлению конкретной фразы


class Improvement(BaseModel):
    phrase: str
    critique: str
    better_response: str


class StartRequest(BaseModel):
    topic_id: str
    language: str = "Russian"
    difficulty: str = "normal"
    api_key: str


class ReplayRequest(BaseModel):
    session_id: str
    api_key: str


class ChatRequest(BaseModel):
    session_id: str
    history: List[ChatMessage]
    user_message: str
    api_key: str


class EvaluateRequest(BaseModel):
    session_id: str
    history: List[ChatMessage]
    topic_id: str
    profile: ClientProfile
    language: str
    api_key: str
    dialog_duration_seconds: Optional[int] = None


class StartResponse(BaseModel):
    session_id: str
    profile: ClientProfile
    initial_message: str
    history: List[ChatMessage]
    start_time: str


class ChatResponse(BaseModel):
    reply: str
    history: List[ChatMessage]
    is_ended: bool = False
    emotion_escalated: bool = False


class EvaluateResponse(BaseModel):
    score: int
    detailed_scores: Optional[DetailedScore] = None
    summary: str
    client_type: str
    main_issue: str
    strengths: List[str]
    weaknesses: List[str]
    # good_phrases и bad_phrases оставляем для совместимости, но добавляем improvements
    good_phrases: List[str]
    bad_phrases: List[str]
    improvements: List[Improvement] = []  # НОВОЕ ПОЛЕ
    recommendations: List[str]
    outcome: str
    client_retained: bool
    dialog_duration_seconds: Optional[int] = None
    messages_count: int = 0


class SessionLog(BaseModel):
    session_id: str
    timestamp: str
    profile: ClientProfile
    history: List[ChatMessage]
    evaluation: Optional[EvaluateResponse] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None


class TopicStats(BaseModel):
    topic_id: str
    topic_name: str
    sessions_count: int
    average_score: float
    best_score: int
    worst_score: int


class OverallStats(BaseModel):
    total_sessions: int
    completed_sessions: int
    average_score: float
    best_score: int
    worst_score: int
    total_messages: int
    average_dialog_duration: float
    topics_stats: List[TopicStats]
    scores_by_date: Dict[str, float]
    difficulty_stats: Dict[str, Dict[str, float]]


class ExportFormat(str, Enum):
    JSON = "json"
    CSV = "csv"
