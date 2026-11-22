const $ = (id) => document.getElementById(id);

const shell = document.querySelector(".app-shell");
const messagesEl = $("messages");

const DEFAULT_API_BASE = "https://jarvis-api-1zra.onrender.com";

const state = {
  messages: [],
  busy: false,
  recognition: null
};

const KEY = "jarvis.mobile.v1";
const SETTINGS = "jarvis.settings.v1";

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS) || "{}");

    return {
      apiBase: saved.apiBase || DEFAULT_API_BASE,
      accessCode: saved.accessCode || "",
      voiceReply: saved.voiceReply ?? true,
      voiceRate: saved.voiceRate ?? 1
    };
  } catch {
    return {
      apiBase: DEFAULT_API_BASE,
      accessCode: "",
      voiceReply: true,
      voiceRate: 1
    };
  }
}

let settings = loadSettings();

$("apiBase").value = settings.apiBase;
$("accessCode").value = settings.accessCode;
$("voiceReply").checked = settings.voiceReply;
$("voiceRate").value = settings.voiceRate;

$("rateValue").textContent =
  `${Number(settings.voiceRate).toFixed(2)}×`;

function updateConnectionState() {
  if (settings.apiBase && settings.accessCode) {
    $("connectionState").textContent = "BACKEND CONFIGURED";
  } else {
    $("connectionState").textContent = "SETUP REQUIRED";
  }
}

function setState(name, status) {
  shell.dataset.state = name;
  $("status").textContent = status;
}

function render() {
  messagesEl.innerHTML = "";

  for (const m of state.messages) {
    const article = document.createElement("article");
    article.className = `message ${m.role}`;

    const label = document.createElement("span");
    label.className = "speaker";
    label.textContent = m.role === "user" ? "YOU" : "JARVIS";

    const p = document.createElement("p");
    p.textContent = m.content;

    article.append(label, p);
    messagesEl.append(article);
  }

  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function persist() {
  localStorage.setItem(
    KEY,
    JSON.stringify(state.messages.slice(-80))
  );
}

function speak(text) {
  if (!settings.voiceReply || !("speechSynthesis" in window)) {
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = Number(settings.voiceRate);

  const voices = speechSynthesis.getVoices();

  const preferred = voices.find(v =>
    /female|samantha|zira|google.*english.*female/i.test(v.name)
  );

  if (preferred) {
    utterance.voice = preferred;
  }

  utterance.onstart = () => {
    setState("speaking", "JARVIS is speaking");
  };

  utterance.onend = () => {
    setState("idle", "Ready when you are");
  };

  speechSynthesis.speak(utterance);
}

function addMessage(role, content) {
  state.messages.push({
    role,
    content,
    at: Date.now()
  });

  persist();
  render();
}

async function send(text) {
  const prompt = text.trim();

  if (!prompt || state.busy) return;

  addMessage("user", prompt);
  $("prompt").value = "";

  if (!settings.apiBase || !settings.accessCode) {
    addMessage(
      "assistant",
      "My backend is not fully configured. Open Settings and enter your backend URL and private access code."
    );

    setState("idle", "Configuration required");
    return;
  }

  state.busy = true;
  setState("thinking", "Thinking…");

  try {
    const response = await fetch(
      `${settings.apiBase.replace(/\/+$/, "")}/api/chat`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "X-Jarvis-Access-Code": settings.accessCode
        },

        body: JSON.stringify({
          messages: state.messages
            .filter(m => m.role === "user" || m.role === "assistant")
            .slice(-20)
            .map(({ role, content }) => ({
              role,
              content
            }))
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.detail || `Server returned ${response.status}`
      );
    }

    if (!data.reply) {
      throw new Error("The backend returned an empty response.");
    }

    addMessage("assistant", data.reply);

    setState("idle", "Response received");

    speak(data.reply);

  } catch (error) {
    addMessage(
      "assistant",
      `I couldn't reach the AI service: ${error.message}`
    );

    setState("error", "Connection error");

  } finally {
    state.busy = false;
  }
}

$("chatForm").addEventListener("submit", e => {
  e.preventDefault();
  send($("prompt").value);
});

document.querySelectorAll("[data-prompt]").forEach(btn => {
  btn.addEventListener("click", () => {
    send(btn.dataset.prompt);
  });
});

$("settingsBtn").addEventListener("click", () => {
  $("settingsDialog").showModal();
});

$("saveSettings").addEventListener("click", () => {
  const apiBase = $("apiBase").value.trim().replace(/\/+$/, "");
  const accessCode = $("accessCode").value.trim();

  if (!apiBase) {
    alert("Please enter your backend URL.");
    return;
  }

  if (!accessCode) {
    alert("Please enter your private access code.");
    return;
  }

  try {
    const parsedUrl = new URL(apiBase);

    if (parsedUrl.protocol !== "https:") {
      alert("Please use an HTTPS backend URL.");
      return;
    }
  } catch {
    alert("Please enter a valid backend URL.");
    return;
  }

  settings = {
    apiBase,
    accessCode,
    voiceReply: $("voiceReply").checked,
    voiceRate: Number($("voiceRate").value)
  };

  localStorage.setItem(SETTINGS, JSON.stringify(settings));

  updateConnectionState();

  $("settingsDialog").close();

  setState("idle", "Settings saved");
});

$("voiceRate").addEventListener("input", e => {
  $("rateValue").textContent =
    `${Number(e.target.value).toFixed(2)}×`;
});

$("stopSpeakBtn").addEventListener("click", () => {
  window.speechSynthesis?.cancel();
  setState("idle", "Speech stopped");
});

$("clearBtn").addEventListener("click", () => {
  state.messages = [];
  persist();
  render();
});

$("forgetChat").addEventListener("click", () => {
  state.messages = [];
  persist();
  render();
  $("settingsDialog").close();
});

function startListening() {
  const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    $("voiceHint").textContent =
      "Speech recognition is unavailable in this browser.";
    return;
  }

  if (state.recognition) {
    state.recognition.stop();
    return;
  }

  const recognition = new SpeechRecognition();

  state.recognition = recognition;

  recognition.lang = navigator.language || "en-IN";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    setState("listening", "Listening…");
    $("voiceHint").textContent = "Listening — speak now";
  };

  recognition.onresult = e => {
    const transcript = e.results[0][0].transcript;

    $("voiceHint").textContent = transcript;

    send(transcript);
  };

  recognition.onerror = e => {
    $("voiceHint").textContent = `Voice error: ${e.error}`;
    setState("error", "Microphone or speech error");
  };

  recognition.onend = () => {
    state.recognition = null;

    if (shell.dataset.state === "listening") {
      setState("idle", "Ready when you are");
    }
  };

  recognition.start();
}

$("micBtn").addEventListener("click", startListening);

try {
  state.messages = JSON.parse(
    localStorage.getItem(KEY) || "[]"
  );

  render();

} catch {
  state.messages = [];
}

updateConnectionState();

if ("speechSynthesis" in window) {
  speechSynthesis.getVoices();
}
