from fastapi import FastAPI, HTTPException, Request, Query, BackgroundTasks
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import HTMLResponse, FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime
from typing import Dict, Optional
import uuid
import os
import json
import tempfile  # <--- Добавлен импорт

from .models import (
    StartRequest, StartResponse, ReplayRequest,
    ChatRequest, ChatResponse,
    EvaluateRequest, EvaluateResponse,
    ChatMessage, SessionLog, DetailedScore,
    OverallStats, DifficultyLevel, ExportFormat, Improvement
)
from .services import FAQService, LLMService, StorageService, DialogValidator

app = FastAPI(
    title="AMarkets Support Trainer",
    description="Сервис тренировки саппорт-менеджеров с виртуальными клиентами",
    version="2.2.1"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory="app/static"), name="static")
templates = Jinja2Templates(directory="app/templates")

faq_service = FAQService("faq.json")
llm_service = LLMService()
storage_service = StorageService("sessions.db")
active_sessions: Dict[str, SessionLog] = {}


def generate_session_id() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]

# Функция для удаления временного файла после отправки


def remove_file(path: str):
    try:
        os.remove(path)
    except Exception:
        pass

# ... (HTML ROUTES и API ROUTES: TOPICS, SESSIONS, STATS остаются без изменений) ...


@app.get("/", response_class=HTMLResponse)
async def read_root(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})


@app.get("/api/topics")
async def get_topics():
    return faq_service.get_all_topics()


@app.get("/api/topics/{topic_id}")
async def get_topic_detail(topic_id: str):
    topic = faq_service.get_topic(topic_id)
    if not topic:
        raise HTTPException(404, "Topic not found")
    return topic


@app.get("/api/sessions")
async def get_sessions(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    min_score: Optional[int] = Query(None, ge=0, le=100),
    max_score: Optional[int] = Query(None, ge=0, le=100),
    topic: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None
):
    return storage_service.list_sessions(limit, offset, min_score, max_score, topic, date_from, date_to)


@app.get("/api/sessions/{session_id}")
async def get_session(session_id: str):
    session = storage_service.load_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    return session


@app.delete("/api/sessions/{session_id}")
async def delete_session(session_id: str):
    return {"status": "not implemented in sqlite version yet"}


@app.get("/api/stats")
async def get_stats():
    stats = storage_service.get_detailed_stats()
    return {
        "total": stats.total_sessions,
        "completed": stats.completed_sessions,
        "average_score": stats.average_score,
        "best_score": stats.best_score,
        "worst_score": stats.worst_score
    }


@app.get("/api/stats/detailed", response_model=OverallStats)
async def get_detailed_stats():
    return storage_service.get_detailed_stats()

# === ИСПРАВЛЕННЫЙ ЭНДПОИНТ ЭКСПОРТА ===


@app.get("/api/export/sessions")
async def export_sessions(background_tasks: BackgroundTasks, format: ExportFormat = ExportFormat.JSON):
    sessions = storage_service.list_sessions(limit=10000)

    if format == ExportFormat.JSON:
        return JSONResponse(content=sessions)

    elif format == ExportFormat.CSV:
        # Исправление: используем кроссплатформенный путь к временной папке
        filename = "sessions_export.csv"
        filepath = os.path.join(tempfile.gettempdir(), filename)

        storage_service.export_sessions_csv(filepath)

        # Добавляем задачу на удаление файла после отправки
        background_tasks.add_task(remove_file, filepath)

        return FileResponse(
            filepath,
            filename=filename,
            media_type="text/csv"
        )

    raise HTTPException(400, "Unsupported format")

# ... (Остальные роуты: START, REPLAY, CHAT, EVALUATE остаются без изменений) ...


@app.post("/api/start", response_model=StartResponse)
async def start_simulation(request: StartRequest):
    topic_data = faq_service.get_topic(request.topic_id)
    if not topic_data:
        raise HTTPException(status_code=404, detail="Topic not found")

    profile = llm_service.generate_profile(
        topic_data, request.language, request.difficulty)
    edge_cases = topic_data.get("edge_cases", [])
    system_prompt = llm_service.get_system_prompt(profile, edge_cases)

    start_time = datetime.now().isoformat()
    history = [ChatMessage(
        role="system", content=system_prompt, timestamp=start_time)]

    try:
        first_message = await llm_service.chat_completion(request.api_key, [msg.model_dump() for msg in history])
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"LLM Error: {e}")

    history.append(ChatMessage(
        role="assistant", content=first_message, timestamp=datetime.now().isoformat()))

    session_id = generate_session_id()
    session = SessionLog(
        session_id=session_id, timestamp=datetime.now().isoformat(),
        profile=profile, history=history, start_time=start_time
    )
    active_sessions[session_id] = session

    return StartResponse(
        session_id=session_id, profile=profile, initial_message=first_message,
        history=history, start_time=start_time
    )


@app.post("/api/replay", response_model=StartResponse)
async def replay_simulation(request: ReplayRequest):
    old_session = storage_service.load_session(request.session_id)
    if not old_session:
        old_session = active_sessions.get(request.session_id)

    if not old_session:
        raise HTTPException(status_code=404, detail="Session not found")

    profile = old_session.profile

    # Пытаемся найти тему по названию, или берем дефолт
    # (В реальном проекте лучше хранить topic_id в профиле)
    edge_cases = []
    system_prompt = llm_service.get_system_prompt(profile, edge_cases)

    start_time = datetime.now().isoformat()
    history = [ChatMessage(
        role="system", content=system_prompt, timestamp=start_time)]

    try:
        first_message = await llm_service.chat_completion(request.api_key, [msg.model_dump() for msg in history])
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"LLM Error: {e}")

    history.append(ChatMessage(
        role="assistant", content=first_message, timestamp=datetime.now().isoformat()))

    new_session_id = generate_session_id()
    session = SessionLog(
        session_id=new_session_id, timestamp=datetime.now().isoformat(),
        profile=profile, history=history, start_time=start_time
    )
    active_sessions[new_session_id] = session

    return StartResponse(
        session_id=new_session_id, profile=profile, initial_message=first_message,
        history=history, start_time=start_time
    )


@app.post("/api/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    if not request.user_message or not request.user_message.strip():
        raise HTTPException(
            status_code=400, detail="Сообщение не может быть пустым")

    current_history = request.history.copy()
    current_history.append(ChatMessage(
        role="user", content=request.user_message.strip(), timestamp=datetime.now().isoformat()
    ))

    try:
        ai_reply = await llm_service.chat_completion(request.api_key, [msg.model_dump() for msg in current_history])
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"LLM Error: {e}")

    current_history.append(ChatMessage(
        role="assistant", content=ai_reply, timestamp=datetime.now().isoformat()
    ))

    if request.session_id in active_sessions:
        active_sessions[request.session_id].history = current_history

    return ChatResponse(
        reply=ai_reply, history=current_history,
        is_ended="[END]" in ai_reply,
        emotion_escalated=DialogValidator.detect_emotion_escalation(
            current_history)
    )


@app.post("/api/evaluate", response_model=EvaluateResponse)
async def evaluate(request: EvaluateRequest):
    is_valid, reason = DialogValidator.validate(request.history)

    if not is_valid:
        evaluation = EvaluateResponse(
            score=0,
            detailed_scores=DetailedScore(
                correctness=0, completeness=0, clarity=0, tone=0, emotion_handling=0, initiative=0),
            summary=f"Диалог не оценен: {reason}",
            client_type="—", main_issue="—", strengths=[], weaknesses=[reason],
            good_phrases=[], bad_phrases=[], improvements=[
            ], recommendations=["Ведите полноценный диалог"],
            outcome="Диалог не состоялся", client_retained=False, messages_count=0
        )
        if request.session_id in active_sessions:
            session = active_sessions[request.session_id]
            session.history = request.history
            session.evaluation = evaluation
            session.end_time = datetime.now().isoformat()
            storage_service.save_session(session)
            del active_sessions[request.session_id]
        return evaluation

    quality_penalty = DialogValidator.calculate_quality_penalty(
        request.history)
    unresolved = DialogValidator.check_unresolved_questions(request.history)
    messages_count = len([m for m in request.history if m.role != "system"])

    topic_data = faq_service.get_topic(request.topic_id)
    context = topic_data.get("content", "") if topic_data else ""
    chat_log = "\n".join(
        [f"{'САППОРТ' if m.role == 'user' else 'КЛИЕНТ'}: {m.content}" for m in request.history if m.role != "system"])

    prompt = llm_service.get_evaluation_prompt(
        request.profile, context, chat_log, request.language)

    try:
        result = await llm_service.evaluate(request.api_key, prompt)

        raw_score = result.get("score", 0)
        final_score = max(0, raw_score - quality_penalty)

        weaknesses = result.get("weaknesses", [])
        recommendations = result.get("recommendations", [])

        if unresolved:
            weaknesses.append(f"Неотвеченные вопросы: {len(unresolved)}")
            recommendations.append("Отвечайте на все вопросы клиента")

        if quality_penalty > 10:
            weaknesses.append(f"Штраф за качество ответов: -{quality_penalty}")

        detailed_scores = None
        if "detailed_scores" in result:
            ds = result["detailed_scores"]
            factor = 1 - (quality_penalty / 100)
            detailed_scores = DetailedScore(
                correctness=int(ds.get("correctness", 0) * factor),
                completeness=int(ds.get("completeness", 0) * factor),
                clarity=int(ds.get("clarity", 0) * factor),
                tone=int(ds.get("tone", 0) * factor),
                emotion_handling=int(ds.get("emotion_handling", 0) * factor),
                initiative=int(ds.get("initiative", 0) * factor)
            )

        improvements = []
        if "improvements" in result:
            for imp in result["improvements"]:
                improvements.append(Improvement(
                    phrase=imp.get("phrase", ""),
                    critique=imp.get("critique", ""),
                    better_response=imp.get("better_response", "")
                ))

        evaluation = EvaluateResponse(
            score=final_score,
            detailed_scores=detailed_scores,
            summary=result.get("summary", ""),
            client_type=result.get("client_type", ""),
            main_issue=result.get("main_issue", ""),
            strengths=result.get("strengths", []),
            weaknesses=weaknesses,
            good_phrases=result.get("good_phrases", []),
            bad_phrases=result.get("bad_phrases", []),
            improvements=improvements,
            recommendations=recommendations,
            outcome=result.get("outcome", ""),
            client_retained=result.get(
                "client_retained", False) and final_score > 40,
            dialog_duration_seconds=request.dialog_duration_seconds,
            messages_count=messages_count
        )

        if request.session_id in active_sessions:
            session = active_sessions[request.session_id]
            session.history = request.history
            session.evaluation = evaluation
            session.end_time = datetime.now().isoformat()
            storage_service.save_session(session)
            del active_sessions[request.session_id]

        return evaluation
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Evaluation Error: {e}")
