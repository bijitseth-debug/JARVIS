# JARVIS — phone-first starter

This is the first development milestone, not the complete assistant. It includes a responsive chat interface, browser speech input/output where supported, local conversation history, a FastAPI/OpenAI backend, and a GitHub Actions workflow that generates and builds a debug APK.

## Current capability status

- Text chat UI: implemented.
- Local chat history and clear control: implemented.
- Browser speech recognition: best-effort; browser/WebView support and permissions vary.
- Speech output: uses installed device voices; voice gender/name availability varies by Android TTS engine.
- AI replies: require a deployed backend and a valid API key configured on the server.
- Android app launch, alarms, accessibility actions, wake-word/background listening, web search, and persistent memory: not implemented in this milestone.

## Run the backend

1. Install Python 3.12+ and dependencies from `backend/requirements.txt`.
2. Set `OPENAI_API_KEY` as a server environment variable.
3. Set `OPENAI_MODEL` to a model available to your API account.
4. Run: `uvicorn app:app --host 0.0.0.0 --port 8000` from `backend/`.

Never put the OpenAI API key in the frontend, APK, Git repository, or phone settings.

## Run the web app locally

1. `npm install`
2. `npm run dev`

## Build an Android debug APK in GitHub Actions

1. Push this project to a GitHub repository on branch `main`.
2. Open the repository's Actions tab.
3. Run **Build JARVIS Android APK** (or push a commit).
4. Open the completed workflow run and download the `JARVIS-debug-apk` artifact.
5. Extract the artifact and install the APK on your Android phone after reviewing Android's installation prompt.

The workflow creates the Android platform project in the cloud runner, so Android Studio is not needed on your phone.

## Next development stage

Add native Capacitor plugins and Kotlin bridges for app launching, Android intents, alarms, explicit permission flows, and user-authorized accessibility functionality. Each action must be allowlisted, permission-checked, and verified before JARVIS reports success.
