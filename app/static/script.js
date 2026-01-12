// ========== STATE ==========
const state = {
  sessionId: null,
  history: [],
  profile: null,
  topicId: null,
  apiKey: null,
  language: null,
  isActive: false,
  startTime: null,
  timerInterval: null,
  trendsChart: null,
};

// ========== INIT ==========
document.addEventListener("DOMContentLoaded", () => {
  loadSavedApiKey();
  loadTopics();
  loadStats();
  loadHistory();
  setupKeyboardShortcuts();

  document.getElementById("msgInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document
    .getElementById("historySearch")
    .addEventListener("input", debounce(loadHistory, 300));
  document
    .getElementById("historyScoreFilter")
    .addEventListener("change", loadHistory);
});

// ========== UTILITIES ==========
function debounce(func, wait) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function loadSavedApiKey() {
  const saved = localStorage.getItem("mistral_api_key");
  if (saved) document.getElementById("apiKey").value = saved;
}

function saveApiKey(key) {
  localStorage.setItem("mistral_api_key", key);
}

function setupKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key === "Enter" && state.isActive) finishAndEvaluate();
    if (e.key === "Escape") closeModal();
  });
}

// ========== TABS ==========
function showTab(tab) {
  const tabs = ["settings", "history", "stats"];
  tabs.forEach((t) => {
    const panel = document.getElementById(
      `panel${t.charAt(0).toUpperCase() + t.slice(1)}`
    );
    const btn = document.getElementById(
      `tab${t.charAt(0).toUpperCase() + t.slice(1)}`
    );

    if (t === tab) {
      panel.classList.remove("hidden");
      btn.classList.add("tab-active");
      btn.classList.remove("text-am-subtext");
    } else {
      panel.classList.add("hidden");
      btn.classList.remove("tab-active");
      btn.classList.add("text-am-subtext");
    }
  });
  if (tab === "history") loadHistory();
  if (tab === "stats") loadDetailedStats();
}

// ========== TIMER ==========
function startTimer() {
  state.startTime = Date.now();
  document.getElementById("timerBlock").classList.remove("hidden");
  document.getElementById("timerBlock").classList.add("flex");
  state.timerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
    document.getElementById("timerDisplay").textContent =
      formatDuration(elapsed);
  }, 1000);
}

function stopTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  return state.startTime
    ? Math.floor((Date.now() - state.startTime) / 1000)
    : 0;
}

// ========== DATA LOADING ==========
async function loadTopics() {
  try {
    const res = await fetch("/api/topics");
    const topics = await res.json();
    const select = document.getElementById("topic");
    select.innerHTML = "";
    for (const [id, title] of Object.entries(topics)) {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = title;
      select.appendChild(opt);
    }
  } catch (e) {
    showNotification("Ошибка загрузки тем", "error");
  }
}

async function loadStats() {
  try {
    const res = await fetch("/api/stats");
    const stats = await res.json();
    document.getElementById("statTotal").textContent = stats.completed || 0;
    document.getElementById("statAvg").textContent = stats.average_score || 0;
  } catch (e) {
    console.error(e);
  }
}

async function loadDetailedStats() {
  try {
    const res = await fetch("/api/stats/detailed");
    const stats = await res.json();
    renderTrendsChart(stats.scores_by_date);

    const diffDiv = document.getElementById("difficultyStats");
    const diffLabels = {
      easy: "🟢 Лёгкий",
      normal: "🟡 Средний",
      hard: "🔴 Сложный",
      bad_day: "💀 Плохой день",
    };
    diffDiv.innerHTML = Object.entries(stats.difficulty_stats || {})
      .map(
        ([key, val]) => `
            <div class="bg-am-black border border-am-border rounded-lg p-3 flex justify-between items-center">
                <span class="text-xs font-medium text-am-text">${
                  diffLabels[key] || key
                }</span>
                <div class="text-right">
                    <span class="text-am-green font-bold text-sm">${
                      val.average_score || 0
                    }</span>
                    <span class="text-[10px] text-am-subtext ml-1">(${
                      val.completed || 0
                    })</span>
                </div>
            </div>
        `
      )
      .join("");

    const topicsDiv = document.getElementById("topicsStats");
    topicsDiv.innerHTML =
      (stats.topics_stats || [])
        .map(
          (t) => `
            <div class="bg-am-black border border-am-border rounded-lg p-3">
                <div class="text-xs font-medium truncate text-am-text">${t.topic_name}</div>
                <div class="flex justify-between text-[10px] mt-1">
                    <span class="text-am-subtext">${t.sessions_count} сессий</span>
                    <span class="text-am-green font-bold">${t.average_score} avg</span>
                </div>
            </div>
        `
        )
        .join("") || '<p class="text-am-subtext text-xs">Нет данных</p>';
  } catch (e) {
    console.error(e);
  }
}

function renderTrendsChart(data) {
  const ctx = document.getElementById("trendsChart");
  if (!ctx) return;
  const labels = Object.keys(data || {}).slice(-14);
  const values = labels.map((l) => data[l]);
  if (state.trendsChart) state.trendsChart.destroy();

  Chart.defaults.color = "#8b95a5";
  Chart.defaults.borderColor = "#2a303b";
  Chart.defaults.font.family = "Inter";

  state.trendsChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels.map((l) => l.slice(5)),
      datasets: [
        {
          data: values,
          borderColor: "#6abf69",
          backgroundColor: "rgba(106, 191, 105, 0.1)",
          borderWidth: 2,
          pointBackgroundColor: "#0b0e11",
          pointBorderColor: "#6abf69",
          pointRadius: 3,
          fill: true,
          tension: 0.4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#1e232b",
          titleColor: "#fff",
          bodyColor: "#e1e1e1",
          borderColor: "#2a303b",
          borderWidth: 1,
          padding: 10,
        },
      },
      scales: {
        y: {
          min: 0,
          max: 100,
          grid: { color: "#2a303b" },
          ticks: { font: { size: 10 } },
        },
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
      },
    },
  });
}

async function loadHistory() {
  try {
    const search = document.getElementById("historySearch").value;
    const scoreFilter = document.getElementById("historyScoreFilter").value;
    let url = "/api/sessions?limit=50";
    if (search) url += `&topic=${encodeURIComponent(search)}`;
    if (scoreFilter) {
      const [min, max] = scoreFilter.split("-");
      url += `&min_score=${min}&max_score=${max}`;
    }
    const res = await fetch(url);
    const sessions = await res.json();
    const list = document.getElementById("historyList");
    if (sessions.length === 0) {
      list.innerHTML =
        '<p class="text-am-subtext text-xs text-center py-4">Нет сохранённых сессий</p>';
      return;
    }
    list.innerHTML = sessions
      .map(
        (s) => `
            <div class="bg-am-black border border-am-border rounded-lg p-4 cursor-pointer hover:border-am-green/50 transition-all group" onclick="viewSession('${
              s.session_id
            }')">
                <div class="flex justify-between items-start mb-2">
                    <div class="text-xs font-bold text-white truncate flex-1 pr-2">${
                      s.topic || "Неизвестная тема"
                    }</div>
                    ${
                      s.score !== null
                        ? `<div class="px-2 py-0.5 rounded text-[10px] font-bold text-black ${getScoreColor(
                            s.score
                          )}">${s.score}</div>`
                        : ""
                    }
                </div>
                <div class="flex justify-between items-center text-[10px] text-am-subtext">
                    <span>${new Date(s.timestamp).toLocaleDateString()}</span>
                    <div class="flex items-center gap-2">
                        <span>${getDifficultyEmoji(s.difficulty)}</span>
                        <button onclick="event.stopPropagation(); deleteSession('${
                          s.session_id
                        }')" class="opacity-0 group-hover:opacity-100 text-am-subtext hover:text-red-400 transition"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>
            </div>
        `
      )
      .join("");
  } catch (e) {
    console.error(e);
  }
}

function getScoreColor(score) {
  if (score >= 70) return "bg-am-green";
  if (score >= 50) return "bg-am-gold";
  return "bg-red-500";
}

function getDifficultyEmoji(diff) {
  const emojis = { easy: "🟢", normal: "🟡", hard: "🔴", bad_day: "💀" };
  return emojis[diff] || "🟡";
}

async function viewSession(sessionId) {
  try {
    const res = await fetch(`/api/sessions/${sessionId}`);
    const session = await res.json();
    state.history = session.history;
    state.profile = session.profile;
    state.sessionId = sessionId;
    state.isActive = false;
    showProfile(session.profile);
    renderChat();
    enableChat(false);
    document.getElementById("chatTitle").textContent = session.profile.topic;
    document.getElementById("chatSubtitle").textContent = "Архив сессии";
    document.getElementById("statusDot").className =
      "w-1.5 h-1.5 rounded-full bg-am-subtext";
    document.getElementById("finishBtn").classList.add("hidden");
    document.getElementById("copyBtn").classList.remove("hidden");
    if (session.evaluation) showEvaluation(session.evaluation);
  } catch (e) {
    showNotification("Не удалось загрузить сессию", "error");
  }
}

async function deleteSession(sessionId) {
  if (!confirm("Удалить эту сессию?")) return;
  try {
    await fetch(`/api/sessions/${sessionId}`, { method: "DELETE" });
    loadHistory();
    loadStats();
    showNotification("Сессия удалена", "success");
  } catch (e) {
    showNotification("Ошибка удаления", "error");
  }
}

async function exportSessions() {
  try {
    const res = await fetch("/api/export/sessions?format=csv");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sessions_export.csv";
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    showNotification("Ошибка экспорта", "error");
  }
}

// ========== TRAINING ==========
async function startTraining() {
  const apiKey = document.getElementById("apiKey").value.trim();
  if (!apiKey) {
    showNotification("Введите API ключ Mistral", "error");
    return;
  }
  saveApiKey(apiKey);
  state.apiKey = apiKey;
  state.language = document.getElementById("language").value;
  const difficulty = document.querySelector(
    'input[name="difficulty"]:checked'
  ).value;

  const randomTopic = document.getElementById("randomTopic").checked;
  const topicSelect = document.getElementById("topic");
  if (randomTopic)
    topicSelect.selectedIndex = Math.floor(
      Math.random() * topicSelect.options.length
    );
  state.topicId = topicSelect.value;

  setLoading(true);
  document.getElementById("chatBox").innerHTML =
    '<div class="flex items-center justify-center h-full"><div class="animate-spin rounded-full h-12 w-12 border-4 border-am-green border-t-transparent"></div></div>';

  try {
    const res = await fetch("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic_id: state.topicId,
        language: state.language,
        difficulty: difficulty,
        api_key: state.apiKey,
      }),
    });
    if (!res.ok) throw new Error((await res.json()).detail);
    const data = await res.json();
    state.sessionId = data.session_id;
    state.history = data.history;
    state.profile = data.profile;
    state.isActive = true;
    showProfile(data.profile);
    renderChat();
    enableChat(true);
    startTimer();
    document.getElementById("chatTitle").textContent = data.profile.topic;
    document.getElementById(
      "chatSubtitle"
    ).textContent = `Клиент: ${data.profile.emotion.toLowerCase()}`;
    document.getElementById("statusDot").className =
      "w-1.5 h-1.5 rounded-full bg-am-green animate-pulse";
    document.getElementById("finishBtn").classList.remove("hidden");
    document.getElementById("copyBtn").classList.remove("hidden");
    document.getElementById("startBtn").innerHTML =
      '<i class="fa-solid fa-rotate-right"></i> Перезапустить';
  } catch (e) {
    showNotification("Ошибка: " + e.message, "error");
    document.getElementById("chatBox").innerHTML =
      '<div class="flex flex-col items-center justify-center h-full text-am-subtext"><i class="fa-solid fa-triangle-exclamation text-4xl mb-4"></i><p>Ошибка запуска</p></div>';
  } finally {
    setLoading(false);
  }
}

async function replaySession() {
  if (!state.sessionId) return;
  const btn = document.getElementById("replayBtn");
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>Загрузка...';
  closeModal();
  setLoading(true);
  document.getElementById("chatBox").innerHTML =
    '<div class="flex items-center justify-center h-full"><div class="animate-spin rounded-full h-12 w-12 border-4 border-am-green border-t-transparent"></div></div>';

  try {
    const res = await fetch("/api/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: state.sessionId,
        api_key: state.apiKey,
      }),
    });
    if (!res.ok) throw new Error((await res.json()).detail);
    const data = await res.json();
    state.sessionId = data.session_id;
    state.history = data.history;
    state.profile = data.profile;
    state.isActive = true;
    showProfile(data.profile);
    renderChat();
    enableChat(true);
    startTimer();
    document.getElementById("chatTitle").textContent = data.profile.topic;
    document.getElementById(
      "chatSubtitle"
    ).textContent = `Клиент: ${data.profile.emotion.toLowerCase()} (Replay)`;
    document.getElementById("statusDot").className =
      "w-1.5 h-1.5 rounded-full bg-am-green animate-pulse";
    document.getElementById("finishBtn").classList.remove("hidden");
    document.getElementById("copyBtn").classList.remove("hidden");
  } catch (e) {
    showNotification("Ошибка переигровки: " + e.message, "error");
    resetState();
  } finally {
    setLoading(false);
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-rotate-left mr-2"></i>Переиграть';
  }
}

async function sendMessage() {
  const input = document.getElementById("msgInput");
  const text = input.value.trim();
  if (!text) {
    showNotification("Введите сообщение", "error");
    return;
  }
  if (!state.isActive) {
    showNotification("Сначала начните тренировку", "error");
    return;
  }

  input.value = "";
  enableChat(false);
  addMessageElement("user", text, true);
  showTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: state.sessionId,
        history: state.history,
        user_message: text,
        api_key: state.apiKey,
      }),
    });
    if (!res.ok) throw new Error((await res.json()).detail);
    const data = await res.json();
    state.history = data.history;
    hideTyping();
    addMessageElement("assistant", data.reply, true);
    if (data.emotion_escalated) {
      document.getElementById("escalationWarning").classList.remove("hidden");
      setTimeout(
        () =>
          document.getElementById("escalationWarning").classList.add("hidden"),
        5000
      );
    }
    if (data.is_ended) {
      state.isActive = false;
      enableChat(false);
      showNotification("Клиент завершил диалог", "info");
      setTimeout(() => finishAndEvaluate(), 1500);
    }
  } catch (e) {
    hideTyping();
    showNotification("Ошибка: " + e.message, "error");
    input.value = text;
  } finally {
    if (state.isActive) enableChat(true);
  }
}

async function finishAndEvaluate() {
  const supportMessages = state.history.filter((m) => m.role === "user");
  if (supportMessages.length === 0) {
    showNotification("Вы не отправили ни одного сообщения!", "error");
    return;
  }

  const btn = document.getElementById("finishBtn");
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> Оценка...';
  const duration = stopTimer();

  try {
    const res = await fetch("/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: state.sessionId,
        history: state.history,
        topic_id: state.topicId,
        profile: state.profile,
        language: state.language,
        api_key: state.apiKey,
        dialog_duration_seconds: duration,
      }),
    });
    if (!res.ok) throw new Error((await res.json()).detail);
    const data = await res.json();
    data.dialog_duration_seconds = duration;
    showEvaluation(data);
    loadStats();
    loadHistory();
  } catch (e) {
    showNotification("Ошибка оценки: " + e.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-flag-checkered mr-2"></i>Завершить';
    state.isActive = false;
    document.getElementById("statusDot").className =
      "w-1.5 h-1.5 rounded-full bg-am-subtext";
  }
}

// ========== UI HELPERS ==========
function showNotification(message, type = "info") {
  const colors = {
    error: "bg-red-500",
    success: "bg-am-green",
    info: "bg-blue-500",
  };
  const notif = document.createElement("div");
  notif.className = `fixed top-6 right-6 ${colors[type]} text-white px-6 py-3 rounded-lg shadow-2xl z-50 animate-in font-medium flex items-center gap-3 text-sm`;
  notif.innerHTML = `<i class="fa-solid fa-circle-info"></i> ${message}`;
  document.body.appendChild(notif);
  setTimeout(() => notif.remove(), 3000);
}

function renderChat() {
  const box = document.getElementById("chatBox");
  box.innerHTML = "";
  state.history.forEach((msg) => {
    if (msg.role === "system") return;
    addMessageElement(msg.role, msg.content, false);
  });
  scrollToBottom();
}

function addMessageElement(role, content, animate) {
  const box = document.getElementById("chatBox");
  const isUser = role === "user";
  const wrapper = document.createElement("div");
  wrapper.className = `flex ${isUser ? "justify-end" : "justify-start"} ${
    animate ? "animate-in" : ""
  }`;

  const bubble = document.createElement("div");
  // AMarkets Style: User = Green, Client = Dark Grey
  bubble.className = `max-w-[75%] rounded-2xl px-5 py-3 text-sm leading-relaxed shadow-md ${
    isUser
      ? "bg-am-green text-white rounded-br-none"
      : "bg-am-card border border-am-border text-am-text rounded-bl-none"
  }`;

  bubble.innerHTML =
    content.replace("[END]", "").trim() +
    (content.includes("[END]")
      ? ' <span class="inline-block ml-2 text-xs opacity-70 font-bold">[КОНЕЦ]</span>'
      : "");

  const label = document.createElement("div");
  label.className = `text-[10px] text-am-subtext mt-1.5 uppercase tracking-wide font-bold ${
    isUser ? "text-right" : "text-left"
  }`;
  label.textContent = isUser ? "Вы (Support)" : "Клиент";

  wrapper.appendChild(bubble);
  const container = document.createElement("div");
  container.appendChild(wrapper);
  container.appendChild(label);
  box.appendChild(container);
  scrollToBottom();
}

function showTyping() {
  const box = document.getElementById("chatBox");
  const typing = document.createElement("div");
  typing.id = "typing";
  typing.className = "flex justify-start animate-in";
  typing.innerHTML =
    '<div class="bg-am-card border border-am-border rounded-2xl rounded-bl-none px-5 py-4 flex gap-1.5 shadow-md"><div class="w-2 h-2 bg-am-subtext rounded-full typing-dot"></div><div class="w-2 h-2 bg-am-subtext rounded-full typing-dot"></div><div class="w-2 h-2 bg-am-subtext rounded-full typing-dot"></div></div>';
  box.appendChild(typing);
  scrollToBottom();
}

function hideTyping() {
  const typing = document.getElementById("typing");
  if (typing) typing.remove();
}

function showProfile(profile) {
  document.getElementById("profileCard").classList.remove("hidden");
  document.getElementById("pLevel").textContent = profile.level;
  document.getElementById("pGoal").textContent = profile.goal;
  const indicator = document.getElementById("emotionIndicator");
  const diffColors = {
    easy: "text-green-400 border-green-400/30 bg-green-400/10",
    normal: "text-yellow-400 border-yellow-400/30 bg-yellow-400/10",
    hard: "text-red-400 border-red-400/30 bg-red-400/10",
    bad_day: "text-purple-400 border-purple-400/30 bg-purple-400/10",
  };
  indicator.className = `text-[10px] px-2 py-0.5 rounded border font-bold uppercase ${
    diffColors[profile.difficulty] || "text-white"
  }`;
  indicator.textContent = getDifficultyEmoji(profile.difficulty);
  document
    .getElementById("pFalseBelief")
    .classList.toggle("hidden", !profile.has_false_belief);
}

function showEvaluation(data) {
  const modal = document.getElementById("evalModal");
  modal.classList.remove("hidden");

  // Animate Score Circle
  const circle = document.getElementById("scoreCirclePath");
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (data.score / 100) * circumference;

  document.getElementById("scoreValue").textContent = data.score;

  // Reset animation
  circle.style.strokeDashoffset = circumference;
  setTimeout(() => {
    circle.style.strokeDashoffset = offset;
    // Color based on score
    if (data.score >= 70) circle.setAttribute("stroke", "#6abf69");
    else if (data.score >= 50) circle.setAttribute("stroke", "#ff9f00");
    else circle.setAttribute("stroke", "#ef4444");
  }, 100);

  const verdict = document.getElementById("scoreVerdict");
  if (data.score >= 70) {
    verdict.textContent = "Отлично";
    verdict.className =
      "mt-6 px-4 py-1.5 rounded-full text-xs font-bold uppercase bg-am-green/20 text-am-green border border-am-green/50 tracking-wide";
  } else if (data.score >= 50) {
    verdict.textContent = "Нормально";
    verdict.className =
      "mt-6 px-4 py-1.5 rounded-full text-xs font-bold uppercase bg-am-gold/20 text-am-gold border border-am-gold/50 tracking-wide";
  } else {
    verdict.textContent = "Плохо";
    verdict.className =
      "mt-6 px-4 py-1.5 rounded-full text-xs font-bold uppercase bg-red-500/20 text-red-500 border border-red-500/50 tracking-wide";
  }

  document.getElementById("evalMsgCount").textContent =
    data.messages_count || 0;
  document.getElementById("evalDuration").textContent = formatDuration(
    data.dialog_duration_seconds || 0
  );
  document.getElementById("evalRetainedIcon").innerHTML = data.client_retained
    ? '<i class="fa-solid fa-check text-am-green"></i>'
    : '<i class="fa-solid fa-xmark text-red-500"></i>';

  const scoresGrid = document.getElementById("detailedScoresGrid");
  if (data.detailed_scores) {
    const labels = {
      correctness: "Корректность",
      completeness: "Полнота",
      clarity: "Ясность",
      tone: "Тон",
      emotion_handling: "Эмоции",
      initiative: "Инициатива",
    };
    scoresGrid.innerHTML = Object.entries(data.detailed_scores)
      .map(
        ([key, val]) => `
            <div class="bg-am-black border border-am-border rounded-xl p-3 text-center flex flex-col justify-center h-full">
                <div class="text-[10px] text-am-subtext uppercase mb-1 font-bold tracking-wide">${
                  labels[key] || key
                }</div>
                <div class="text-xl font-bold ${
                  val >= 70
                    ? "text-am-green"
                    : val >= 50
                    ? "text-am-gold"
                    : "text-red-500"
                }">${val}</div>
            </div>
        `
      )
      .join("");
  }

  document.getElementById("evalSummary").textContent = data.summary;
  document.getElementById("evalOutcome").textContent = data.outcome;
  document.getElementById("evalStrengths").innerHTML =
    (data.strengths || []).map((s) => `<li>${s}</li>`).join("") ||
    '<li class="text-am-subtext">—</li>';
  document.getElementById("evalWeaknesses").innerHTML =
    (data.weaknesses || []).map((w) => `<li>${w}</li>`).join("") ||
    '<li class="text-am-subtext">—</li>';
  document.getElementById("evalGoodPhrases").innerHTML =
    (data.good_phrases || [])
      .map(
        (p) =>
          `<li class="italic bg-am-green/5 border border-am-green/20 rounded-lg p-3 text-sm text-am-text">"${p}"</li>`
      )
      .join("") || '<li class="text-am-subtext text-sm">—</li>';
  document.getElementById("evalBadPhrases").innerHTML =
    (data.bad_phrases || [])
      .map(
        (p) =>
          `<li class="italic bg-red-500/5 border border-red-500/20 rounded-lg p-3 text-sm text-am-text">"${p}"</li>`
      )
      .join("") || '<li class="text-am-subtext text-sm">—</li>';
  document.getElementById("evalRecs").innerHTML =
    (data.recommendations || []).map((r) => `<li>${r}</li>`).join("") ||
    '<li class="text-am-subtext">—</li>';

  // Improvements
  const impBlock = document.getElementById("evalImprovementsBlock");
  const impList = document.getElementById("evalImprovementsList");
  if (data.improvements && data.improvements.length > 0) {
    impList.innerHTML = data.improvements
      .map(
        (imp) => `
            <div class="bg-am-black border border-am-border rounded-xl p-5">
                <div class="text-red-400 text-sm mb-3 font-medium flex items-start gap-2">
                    <i class="fa-solid fa-xmark mt-1 shrink-0"></i> 
                    <span>"${imp.phrase}"</span>
                </div>
                <div class="text-am-subtext text-xs mb-4 pl-6 border-l-2 border-am-border italic">${imp.critique}</div>
                <div class="text-am-green text-sm font-medium bg-am-green/5 p-4 rounded-lg border border-am-green/20 flex items-start gap-2">
                    <i class="fa-solid fa-check mt-1 shrink-0"></i> 
                    <span>${imp.better_response}</span>
                </div>
            </div>
        `
      )
      .join("");
    impBlock.classList.remove("hidden");
  } else {
    impBlock.classList.add("hidden");
  }
}

function closeModal() {
  document.getElementById("evalModal").classList.add("hidden");
}
function restartTraining() {
  closeModal();
  resetState();
}
function resetState() {
  state.sessionId = null;
  state.history = [];
  state.profile = null;
  state.isActive = false;
  stopTimer();
  document.getElementById("chatBox").innerHTML =
    '<div class="flex flex-col items-center justify-center h-full text-am-subtext opacity-40 select-none"><div class="w-24 h-24 rounded-full bg-am-card border border-am-border flex items-center justify-center mb-6 shadow-lg"><i class="fa-solid fa-headset text-4xl"></i></div><p class="text-lg font-medium">Выберите тему и начните тренировку</p><p class="text-sm mt-2">Используйте настройки слева для старта</p></div>';
  document.getElementById("profileCard").classList.add("hidden");
  document.getElementById("finishBtn").classList.add("hidden");
  document.getElementById("copyBtn").classList.add("hidden");
  document.getElementById("timerBlock").classList.remove("flex");
  document.getElementById("timerBlock").classList.add("hidden");
  document.getElementById("escalationWarning").classList.add("hidden");
  document.getElementById("startBtn").innerHTML =
    '<i class="fa-solid fa-play"></i> Начать тренировку';
  document.getElementById("chatTitle").textContent = "Добро пожаловать";
  document.getElementById("chatSubtitle").textContent =
    "Система готова к работе";
  document.getElementById("statusDot").className =
    "w-1.5 h-1.5 rounded-full bg-am-subtext";
  enableChat(false);
}

function copyDialog() {
  const messages = state.history
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role === "user" ? "САППОРТ" : "КЛИЕНТ"}: ${m.content}`)
    .join("\n\n");
  navigator.clipboard
    .writeText(messages)
    .then(() => showNotification("Диалог скопирован", "success"));
}

function enableChat(enabled) {
  document.getElementById("msgInput").disabled = !enabled;
  document.getElementById("sendBtn").disabled = !enabled;
  if (enabled) document.getElementById("msgInput").focus();
}

function setLoading(loading) {
  const btn = document.getElementById("startBtn");
  btn.disabled = loading;
  if (loading)
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Загрузка...';
}

function scrollToBottom() {
  const box = document.getElementById("chatBox");
  box.scrollTop = box.scrollHeight;
}
