import streamlit as st
import json
import random
from mistralai import Mistral

# --- КОНФИГУРАЦИЯ ---
MODEL_NAME = "mistral-small-latest"

# --- ЗАГРУЗКА ДАННЫХ ---


@st.cache_data
def load_faq():
    """
    Загружает JSON. Поддерживает и формат списка (спаршенный), 
    и формат словаря (обработанный).
    """
    try:
        with open("faq.json", "r", encoding="utf-8") as f:
            data = json.load(f)

        # Если это список (результат парсера), превращаем в словарь с индексами
        if isinstance(data, list):
            return {str(i): item for i, item in enumerate(data)}
        return data
    except FileNotFoundError:
        st.error("Файл faq.json не найден!")
        return {}


faq_data = load_faq()

# --- ЛОГИКА АГЕНТОВ ---


def generate_client_persona(topic_key, language):
    """Создает профиль клиента"""
    # Данные берем из JSON. Учитываем, что ключи могут быть title/content или question/answer
    item = faq_data[topic_key]
    topic = item.get("title", item.get("question", "Unknown Topic"))
    context = item.get("content", item.get("answer", "No context"))

    levels = ["Новичок (не знает терминов)", "Средний",
              "Профи (придирается к деталям)"]
    emotions = ["Спокойный", "Сомневающийся", "Раздраженный", "В панике"]
    styles = ["Кратко", "Многословно и путано", "Официально"]

    extra_context = ""
    if random.random() < 0.3:
        extra_context = "У тебя есть ложное убеждение или ты слышал слухи, противоречащие фактам."

    profile = {
        "level": random.choice(levels),
        "emotion": random.choice(emotions),
        "style": random.choice(styles),
        "topic": topic,
        "context": context,
        "extra": extra_context,
        "language": language
    }
    return profile


def get_client_system_prompt(profile):
    """
    Промпт заставляет модель читать английский контекст, 
    но играть роль на выбранном языке.
    """
    return f"""
    You are a roleplay actor simulating a client of AMarkets broker.
    This is a training session for a support manager.
    
    IMPORTANT: You must communicate in **{profile['language']}** language only!
    
    YOUR PROFILE:
    - Knowledge Level: {profile['level']}
    - Current Emotion: {profile['emotion']}
    - Communication Style: {profile['style']}
    
    YOUR ISSUE:
    You want to know about: "{profile['topic']}".
    
    FACTUAL CONTEXT (Internal Knowledge Base):
    "{profile['context']}"
    
    INSTRUCTIONS:
    1. Start the conversation with a question about your topic in {profile['language']}.
    2. Use the FACTUAL CONTEXT to form your questions, but pretend you don't know the answers yet.
    3. If the support agent answers too technically, ask for a simpler explanation.
    4. If your emotion is 'Irritated', be impatient. If 'Doubting', ask "Are you sure?".
    5. {profile['extra']}
    6. Never say you are an AI. Act like a human.
    7. If the problem is resolved, type [END].
    """


def evaluate_dialogue(client_api, history, topic_key, language):
    """Агент-Оценщик"""
    item = faq_data[topic_key]
    true_info = item.get("content", item.get("answer", ""))

    # Преобразуем историю чата в текст
    chat_log = "\n".join(
        [f"{msg['role']}: {msg['content']}" for msg in history if msg['role'] != 'system'])

    prompt = f"""
    You are a Support Team Supervisor. Evaluate the dialogue between a Manager (user) and a Client (assistant).
    
    REFERENCE INFO (Ground Truth): 
    {true_info}
    
    DIALOGUE LOG:
    {chat_log}
    
    TASK:
    Analyze the Manager's performance.
    1. Did they provide correct info based on Reference Info?
    2. Was the tone appropriate?
    
    OUTPUT FORMAT (JSON only):
    {{
        "score": (integer 0-100),
        "summary": "Brief summary of the dialogue in {language}",
        "feedback": {{
            "pros": ["strength 1 in {language}", "strength 2 in {language}"],
            "cons": ["mistake 1 in {language}", "mistake 2 in {language}"],
            "recommendation": "What to improve (in {language})"
        }},
        "outcome": "Was the problem solved? (in {language})"
    }}
    """

    response = client_api.chat.complete(
        model=MODEL_NAME,
        messages=[{"role": "user", "content": prompt}],
        response_format={"type": "json_object"}
    )
    return json.loads(response.choices[0].message.content)

# --- ИНТЕРФЕЙС STREAMLIT ---


st.set_page_config(page_title="AI Support Trainer",
                   layout="wide", page_icon="🛡️")

st.title("🛡️ AMarkets Support Trainer")
st.markdown("Тренажер для отработки навыков поддержки на базе реального FAQ.")

# Сайдбар
with st.sidebar:
    st.header("⚙️ Настройки")

    # Ввод ключа (лучше использовать st.secrets в продакшене)
    api_key = st.text_input("Mistral API Key", type="password")

    # Выбор языка симуляции
    language = st.selectbox(
        "Язык клиента / Client Language",
        ["Russian", "English", "Spanish", "Indonesian", "Turkish"]
    )

    # Выбор темы (адаптировано под список)
    # Мы показываем название темы, но сохраняем ID (индекс)
    topic_options = list(faq_data.keys())

    def format_func(key):
        item = faq_data[key]
        # Берем title или question, обрезаем если слишком длинный
        title = item.get("title", item.get("question", "Unknown"))
        return title[:60] + "..." if len(title) > 60 else title

    selected_topic_key = st.selectbox(
        "Выберите тему (из базы знаний)",
        options=topic_options,
        format_func=format_func
    )

    if st.button("🚀 Начать тренировку", type="primary"):
        if not api_key:
            st.error("Сначала введите API Key!")
        else:
            st.session_state.history = []
            st.session_state.profile = generate_client_persona(
                selected_topic_key, language)
            st.session_state.topic_key = selected_topic_key
            st.session_state.language = language
            st.session_state.finished = False
            st.session_state.evaluation = None

            # Инициализация клиента
            client = Mistral(api_key=api_key)
            sys_prompt = get_client_system_prompt(st.session_state.profile)

            st.session_state.history = [
                {"role": "system", "content": sys_prompt}]

            with st.spinner(f"Клиент ({language}) пишет первое сообщение..."):
                try:
                    response = client.chat.complete(
                        model=MODEL_NAME,
                        messages=st.session_state.history
                    )
                    first_msg = response.choices[0].message.content
                    st.session_state.history.append(
                        {"role": "assistant", "content": first_msg})
                except Exception as e:
                    st.error(f"Ошибка API: {e}")

# Основное окно чата
if "history" not in st.session_state:
    st.info("👈 Выберите тему, язык и нажмите кнопку старта в меню слева.")

    # Предпросмотр контента выбранной темы (для отладки)
    if faq_data:
        preview_item = faq_data[list(faq_data.keys())[0]]
        st.caption("Пример данных из базы:")
        st.json(preview_item, expanded=False)
else:
    # Инфо-панель
    prof = st.session_state.profile

    # Красивое отображение профиля
    cols = st.columns(4)
    cols[0].info(f"🌍 **Язык:** {prof['language']}")
    cols[1].info(f"🎓 **Уровень:** {prof['level']}")
    cols[2].info(f"mood **Эмоция:** {prof['emotion']}")
    cols[3].info(f"🗣️ **Стиль:** {prof['style']}")

    # Чат
    chat_container = st.container()
    with chat_container:
        for msg in st.session_state.history:
            if msg["role"] == "assistant":
                with st.chat_message("user", avatar="👤"):
                    st.write(msg["content"])
            elif msg["role"] == "user":
                with st.chat_message("assistant", avatar="🎧"):
                    st.write(msg["content"])

    # Ввод сообщения
    if not st.session_state.get("finished", False):
        user_input = st.chat_input("Ваш ответ...")

        if user_input:
            # 1. Добавляем ответ пользователя
            st.session_state.history.append(
                {"role": "user", "content": user_input})

            # 2. Ответ AI
            client = Mistral(api_key=api_key)
            with st.spinner("Клиент печатает..."):
                try:
                    response = client.chat.complete(
                        model=MODEL_NAME,
                        messages=st.session_state.history
                    )
                    ai_reply = response.choices[0].message.content
                    st.session_state.history.append(
                        {"role": "assistant", "content": ai_reply})
                    st.rerun()
                except Exception as e:
                    st.error(f"Ошибка: {e}")

    # Завершение и оценка
    if not st.session_state.get("finished", False):
        if st.button("🏁 Завершить диалог"):
            st.session_state.finished = True
            st.rerun()

    # Результаты
    if st.session_state.get("finished", False) and not st.session_state.get("evaluation"):
        client = Mistral(api_key=api_key)
        with st.spinner("Анализ диалога..."):
            eval_result = evaluate_dialogue(
                client,
                st.session_state.history,
                st.session_state.topic_key,
                st.session_state.language
            )
            st.session_state.evaluation = eval_result
        st.rerun()

    if st.session_state.get("evaluation"):
        res = st.session_state.evaluation
        st.divider()
        st.header("📊 Оценка качества (Feedback)")

        c1, c2 = st.columns([1, 3])
        with c1:
            score = res.get('score', 0)
            st.metric("Баллы", f"{score}/100")
            if score < 70:
                st.warning("Нужна практика")
            else:
                st.success("Отлично!")

        with c2:
            st.subheader("Итог")
            st.write(res.get('summary', ''))
            st.caption(f"Статус: {res.get('outcome', '')}")

        c3, c4 = st.columns(2)
        with c3:
            st.success("✅ Плюсы")
            for item in res['feedback'].get('pros', []):
                st.write(f"- {item}")

        with c4:
            st.error("❌ Зоны роста")
            for item in res['feedback'].get('cons', []):
                st.write(f"- {item}")

        st.info(
            f"💡 **Рекомендация:** {res['feedback'].get('recommendation', '')}")
