<div align="center">

<a href="https://nutri-sense-gamma.vercel.app">
  <img src="public/assets/readme-logo-transparent.png" alt="NutriSense Logo" width="148" height="148" />
</a>

# NutriSense

### AI-Powered Adaptive Nutrition, FitJourney & Agentic RAG Platform for South Asian & Global Diets

<p>
  <a href="https://nutri-sense-gamma.vercel.app"><strong>🌐 Live Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://youtu.be/yIW8rPZ1lMw?si=qjzVvjurvVZZyC7i"><strong>🎬 YouTube Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://www.facebook.com/share/v/1QXA89iESa/"><strong>📺 Facebook Video Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/suvik125/NutriSense"><strong>💻 GitHub Repo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://www.facebook.com/share/g/1He292AVie/"><strong>👥 Community</strong></a>
</p>

<p>
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#scanner-business-model">Scanner &amp; Business Model</a>
  &nbsp;·&nbsp;
  <a href="#data-lifecycle">Data Lifecycle</a>
  &nbsp;·&nbsp;
  <a href="#ai-verification">AI Architecture</a>
  &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#mcp-server">MCP Server</a>
  &nbsp;·&nbsp;
  <a href="#build-provenance">Build Provenance</a>
  &nbsp;·&nbsp;
  <a href="#local-setup">Local Setup</a>
  &nbsp;·&nbsp;
  <a href="#deployment">Deployment</a>
  &nbsp;·&nbsp;
  <a href="#team">Team</a>
</p>

<p>
  <img src="https://img.shields.io/badge/Vite_8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Groq_Cloud-F55036?style=flat-square" alt="Groq Cloud" />
  <img src="https://img.shields.io/badge/Gemini_Vision_%26_RAG-4285F4?style=flat-square&logo=google&logoColor=white" alt="Gemini API" />
  <img src="https://img.shields.io/badge/WebGL_GLSL-990000?style=flat-square&logo=webgl&logoColor=white" alt="WebGL GLSL" />
  <img src="https://img.shields.io/badge/Supabase_Postgres-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/MCP_JSON--RPC_2.0-111827?style=flat-square" alt="MCP Server" />
  <img src="https://img.shields.io/badge/Vercel_Serverless-000000?style=flat-square&logo=vercel&logoColor=white" alt="Vercel" />
  <img src="https://img.shields.io/badge/License-MIT-B8F527?style=flat-square" alt="MIT License" />
</p>

</div>

---

## 📑 Table of Contents

- [Why NutriSense?](#why-nutrisense)
- [Core Features & Engineering Highlights](#features)
- [Bilingual Voice System (Dictation & Hands-Free Agent)](#voice-system)
- [Flagship Engine & Core Business Model: Scan-to-Recipe-to-Shop](#scanner-business-model)
- [Visual Showcase & Video Demos](#visual-showcase)
- [Data Engineering & Full Data Lifecycle](#data-lifecycle)
- [AI Architecture Deep Dive & Anti-Hallucination Verification](#ai-verification)
- [System Architecture & API Security](#architecture)
- [Tech Stack & Project Structure](#tech-stack)
- [Dynamic MCP Server (`/api/mcp`)](#mcp-server)
- [Build Provenance & AI Development Lifecycle](#build-provenance)
- [Local Development & Database Migrations](#local-setup)
- [Production Deployment (Vercel)](#deployment)
- [AI Copilot Demo Prompts](#demo-prompts)
- [Team](#team)
- [Roadmap, Community, Disclaimer & License](#roadmap)

---

<a id="why-nutrisense"></a>
## 🎯 Why NutriSense?

Most calorie trackers are built exclusively around packaged Western foods, rely on unverified LLM guesses for health math, and lock user data inside isolated apps. **NutriSense** is engineered from the ground up for **Bangladeshi, South Asian, and global everyday meals** with deterministic clinical math, real-time illness adaptation, and open AI-client interoperability.

| Everyday Nutrition Challenge | How NutriSense Solves It |
| :--- | :--- |
| **Western-centric food databases** miss *Bhuna Khichuri*, *Rui Fish Curry*, *Shorshe Ilish*, *Aloo Bhorta*, and *Lal Shak*. | Ships a structured **140+ South Asian & global catalog** (`ragFoodRecipeKb.js` + `yoloFoodCatalog.js` + `catalogData.js`) searchable in **English, Bangla script (`বাংলা`), and phonetic Banglish**. |
| **LLM hallucination risk** when chatbots invent BMR, macro splits, or hydration goals. | Runs **100% deterministic math in code** (`nutrition.js`, `hydrationEngine.js`, `portionAdvisor.js`) and injects verified live profile + retrieved `[S1]..[Sn]` RAG chunks before generation. |
| **Rigid meal plans break down** when users catch a fever, cold, or stomach upset. | **Illness Recovery Mode** (`Fever`, `Cold & Congestion`, `Stomach Upset`, `Sore Throat`, `Fatigue`) dynamically recalibrates 7-day meals and adds automatic `+250ml` / `+500ml` hydration boosts. |
| **Nutrition & workout logs stay siloed** away from users' favorite AI assistants. | Exposes a stateless **Dynamic MCP Server (`/api/mcp`)** with **15 user-scoped tools**, SHA-256 Personal Access Tokens, and 1-paste setup for ChatGPT, Claude, Cursor, Windsurf, and Gemini CLI. |
| **Client-side API key leaks** in static frontend apps. | Routes all production AI, Vision, Voice (STT/TTS), MCP, and automation traffic through **server-only proxy endpoints** (`/api/chat`, `/api/scan`, `/api/stt`, `/api/tts`, `/api/mcp`, `/api/fitjourney-automation`) with zero secrets in browser bundles. |

---

<a id="features"></a>
## ✨ Core Features & Engineering Highlights

### 🤖 1. Agentic RAG AI Copilot (`RAG + Live System Control`)
- **Dual-Engine Server Routing (`/api/chat`):** Prioritizes **Groq Cloud** with live `/models` auto-discovery and 10-minute warm-cache ranking (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`, automatically filtering retired/non-chat models) and falls back seamlessly to **Google Gemini** via `@google/genai` Interactions API (`gemini-helium` / `gemini-3.5-flash-lite`).
- **Hybrid BM25 + Phonetic Banglish RAG (`ragKnowledgeBase.js`):** Pre-indexes the live user profile, daily logs, hydration stats, 7-day meal plan, `RAG_FOOD_ITEMS`, `YOLO_NUTRITION_DB`, `MEAL_CATALOG`, and `RECOVERY_MEALS` with Bangla/Banglish synonym expansion and suffix stripping into cited context chunks.
- **Natural Multilingual Responses:** Detects English, Bangla (`বাংলা`), and Banglish queries automatically—responding cleanly in Bengali script for Bangla/Banglish inputs and English for English inputs.
- **Live App-Control Actions (`ragChatbotService.js`):** Executes real-time UI & data commands directly from chat (`navigate`, `set_theme`, `set_illness_mode`, `regenerate_meal_plan`, `regenerate_day_plan`, `swap_meal`, `log_water`, `log_food`, `open_notifications`, `mark_notifications_read`, `open_weekly_nutricard`, `export_pdf`).
- **Multi-Session Supabase Chat History & Workspace UI (`ragChatbot.js`):** Features a resizable floating window, double-click Full-Page mode with a ChatGPT-style auto-open session history sidebar & collapsible mini icon rail (Pinned & date-grouped conversations with search, pin, rename, delete), plus a **zero-crash deterministic local fallback** when offline.

### 📸 2. AI Food Photo Scanner & Clinical Portion Advisor (`/api/scan`)
- **Multi-Item Plate Vision (`geminiVisionScanner.js` + `api/scan.js`):** Compresses uploaded or live-camera photos (`max 1280px`, `88%` JPEG) and runs **Google Gemini Vision** (`gemini-3.5-flash-lite` primary, `gemini-helium` fallback) to detect every distinct dish on a plate with normalized `0–1000` `box_2d` bounding boxes, bilingual English + Bengali dish names, estimated cooked weights, calories, protein, carbs, fat, fiber, sodium, iron, and allergens.
- **Grounded Food Catalog & Instant Presets:** Cross-references detected dishes against `yoloFoodCatalog.js` (40 South Asian & global profiles) and `ragFoodRecipeKb.js` (101 items across 10 categories), and includes 4 built-in sample dish presets for instant zero-upload testing.
- **Clinical Portion Advisor (`portionAdvisor.js`) & Rings (`scannerRings.js`):** Computes the remaining calorie budget for the selected meal slot (`Breakfast 25%`, `Lunch 35%`, `Snack 10%`, `Dinner 30%`), recommends exact personalized gram adjustments, flags allergy conflicts, and supports 1-tap logging with date picker selection.

### 🗓️ 3. Adaptive 7-Day Meal Planner, Illness Recovery & Smart Recipe Finder
- **Personalized Mon–Sun Meal Plans (`plannerView.js`):** Generates balanced 4-slot daily plans (`Breakfast`, `Lunch`, `Snack`, `Dinner`) tailored to calorie/macro targets, health conditions, and 8 standard allergens (`Dairy`, `Gluten`, `Peanuts`, `Tree Nuts`, `Shellfish`, `Soy`, `Eggs`, `Fish`). Supports single-slot swaps, single-day or full-week regeneration, and customizable **Meal Reminders**.
- **`I'm Feeling Unwell` Recovery Modes:** One-click adaptation across **5 recovery protocols** (`Fever`, `Cold & Congestion`, `Stomach Upset`, `Sore Throat`, `Fatigue`) with dedicated gentle recovery meals (`RECOVERY_MEALS`) and automatic hydration adjustments.
- **Smart Recipe Finder (`smartFoodMenuWidget.js`, `fuzzyFoodSearch.js`, `foodPriorityEngine.js`):** Features fuzzy English/Bangla/Banglish ingredient autocomplete and a live **5-Pillar Health Priority Filter Bar** (`Allergy Trigger`, `GYM Priority`, `Diabetic (Low GI)`, `Pressure (Low Salt)`, `Asthma Safe`) that ranks 5+ recipe variations with match percentages, step-by-step instructions, and Shwapno online grocery links.

### 💧 4. Photorealistic WebGL Liquid Hydration Tracker
- **Zero-Dependency Native GLSL Fragment Shader (`webglWaterEngine.js`):** Renders photorealistic dark-glass liquid water inside the Meal Plan hydration card using 5-octave asymmetric Gerstner waves, backlit subsurface scattering, underwater Voronoi caustics, lacy foam bursts, and a 2D transient mist-spray + aerated micro-bubble overlay—with automatic graceful 2D fallback if WebGL is unavailable.
- **GPU-Conscious Controls:** Automatically pauses via `IntersectionObserver` and `document.hidden`, and converts the top-left circular water droplet into an interactive, persistent **Neon Water Animation ON/OFF Toggle** (`localStorage`-backed).
- **Deterministic Profile-Driven Hydration Math (`hydrationEngine.js`):** Calculates daily targets from body weight & physiology (`35 ml/kg` male, `31 ml/kg` female, `33 ml/kg` standard), daily job activity (`+0` to `+600ml`), weekly exercise load (`+0` to `+700ml`), fitness goal (`+250ml` / `+300ml`), and active illness symptoms (`+500ml` Fever/Stomach Upset, `+250ml` Cold/Sore Throat/Fatigue), complete with a **fluid-restriction medical guardrail** (pausing boosts for kidney/heart-failure/edema conditions), allergy-safe drink tips, and an expandable **`Why XL?`** breakdown drawer.

### 🎴 5. Weekly NutriCard Studio (Spotify Wrapped–Style Shareable Posters)
- **Pure HTML5 2D Canvas HD Renderer (`weeklyCardRenderer.js`):** Generates ultra-crisp **`1080×1920` (9:16 Story)** and **`1080×1350` (4:5 Post)** lossless PNG graphics directly on canvas—**zero `html2canvas` dependency**, zero font-blur or CSS drift.
- **Designer Themes & Real Scannable QR Code (`weeklyStatsEngine.js`):** Includes 3 signature themes (**Obsidian Neon**, **Aqua Depth**, **Winter Frost**), NutriSense's auto-cropped circular team-leaf-star emblem, a deterministic Weekly NutriScore ring & persona badge, top logged dishes, and a **real ISO-compliant scannable QR code** (`qrcode`, Error Correction `M`) pointing to `https://nutri-sense-gamma.vercel.app/`.
- **Privacy, Sample & Zero-Freeze Cross-Platform Sharing (`weeklyCardShare.js`):** Includes **Hide Exact Numbers** privacy mode, **Preview Sample Full Week** demo toggle, HD PNG download, caption copy, **Web Share API Level 2** native file sharing on touch mobile browsers, and a zero-freeze **Smart Desktop App Share Sheet** (protecting Windows/iframe browsers from hanging native share dialogs).

### 🏋️ 6. FitJourney Workout & Body Tracking Suite
- **Isolated 8-Tab Fitness Workspace (`fitjourneyView.js`):** `Overview`, `My Plan`, `Workouts`, `Progress`, `Body Stats`, `Recovery`, `History`, and `Profile`, backed by a dedicated onboarding wizard (`onboardingWizard.js`).
- **32-Exercise Structured Library (`fitjourneyExercises.js`):** Categorized across `Strength`, `Cardio`, `Mobility`, `Warm-up`, `Cool-down`, and `Recovery`, with 5 equipment tiers (`no_equipment` to `full_gym`), MET burn values, start/end visual form demos, common-mistake cues, and **automatic injury/limitation contraindication flags** (`knee`, `lower_back`, `shoulder`, `wrist`, `high_impact`).
- **Interactive Anatomy Map, Live Workout Timer & Net Calorie Balance:** Includes a clickable SVG muscle heatmap (`anatomyMap.js`), guided set/rest live workout player (`liveWorkoutModal.js`), reviewable adaptive plan proposals (`increase_progression`, `maintain_steady`, `deload_recovery`, `rebalance_schedule`), body circumference & weight logs, muscle soreness/fatigue recovery logs, and optional **n8n + Gmail email automation** (`/api/fitjourney-automation`).

### 🧮 7. Biometric Calculator, My Foods Dashboard & Zero-Dependency A4 PDF Export
- **Clinical Biometrics (`calculatorView.js`, `nutrition.js`):** Computes **Mifflin-St Jeor BMR, TDEE, BMI** (with visual gauge), goal-adjusted macro splits (`lose`, `maintain`, `recomp`, `gain`), and micronutrient targets (fiber, iron, calcium, vitamin D, sodium) synced to `My Foods` 7-day/30-day adherence charts (`myFoodsView.js`, `charts.js`).
- **Hidden-Iframe A4 PDF Engine (`pdfExportService.js`):** Generates clean, print-ready A4 PDF reports directly in the browser with full **Bangla + English Unicode support** across 4 report types (`7-Day Adaptive Meal Plan`, `Food Log & Intake History`, `Personal Nutrition Profile & Targets`, `Complete NutriSense Health & Diet Report`)—no heavy PDF dependencies required.

### ❄️ 8. Interactive Micro-Delights, Docs Studio & Community
- **Winter Snowfall & Interactive Snowman Mini-Game (`winterSnowfall.js`, `snowmanGame.js`):** Layered 60fps 3-depth snowfall + interactive **"Roll · Stack · Throw" Snowman Mini-Game** perched above both the AI Copilot composer and the Meal Plan Smart Recipe Finder, controlled by a single `❄️` toggle with strict **0% background CPU/GPU pause** when off or tab-hidden.
- **Obsidian + Neon Lime Design System:** Full Dark & Light mode support, responsive mobile/desktop navigation, in-app **Docs & Architecture Studio** (`docsView.js`), and the **NutriSense Community** hub (`communityView.js`, `communityButton.js`).

---

<a id="voice-system"></a>
## 🎙️ Bilingual Voice System (Dictation & Hands-Free Agent)

NutriSense ships a **$0 zero-cost bilingual voice system (`বাংলা · Banglish · English`)** spanning both quick composer dictation and a full-screen conversational voice agent—reusing the existing server-side `GROQ_API_KEY` and `GEMINI_API_KEY` with zero paid voice subscriptions or client-side API keys.

- **ChatGPT-Style Inline Voice Dictation (`🎤`, `ragChatbot.js`):** Renders a live multi-bar audio waveform and recording timer directly inside the AI Copilot composer (`#assistant-form`), with **`✕ Cancel`**, **`■ Stop & Insert`** (editable Bangla/Banglish/English draft), and **`↑ Stop & Auto-Send`**. Responsive **`[Voice Orb] ↔ [Send ↑]`** morphing keeps the composer crisp down to `360px` mobile viewports without disrupting the Winter Snowman canvas.
- **Flagship Full-Screen Hands-Free Voice Agent (`🔵`, `voiceAgentOverlay.js`):** Mounted directly on `document.body` (`z-[10050]`, immune to `#app` re-renders) with:
  - Reactive **Bottom Aurora Light Effect** and **Volumetric Fluid Voice Orb** driven at 60fps across `IDLE`, `LISTENING`, `THINKING`, and `SPEAKING` states.
  - **Unified Frosted-Glass Bottom Dock** (`Mute/Unmute`, `Ask NutriSense...` fallback text input, conditional `↑ Send`, `✕ Close`), minimal top voice pill, and a **Settings Popover** supporting 5 voices (`Kore`, `Puck`, `Zephyr`, `Charon`, `Fenrir`), `Neural (Gemini)` vs `Fast Browser` TTS, `Auto` / `বাংলা` / `English` language preference, Captions toggle, Auto-Listen VAD, and Hands-Free Barge-In.
  - **Borderless Cinema Captions & Dynamic Top Action Pill:** Strips Markdown and `[S1]` tags, expands Bangla nutrition units naturally for speech (`৪৫g → ৪৫ গ্রাম`, `২৫০ml → ২৫০ মিলিলিটার`, `৩২০kcal → ৩২০ ক্যালোরি`), and surfaces executed live actions cleanly.
  - **Full NutriSense Brain & Smart Visual Action Routing:** Every spoken turn runs through the existing BM25 hybrid RAG pipeline, all **12 Live App-Control Actions**, and Supabase/localStorage chat history persistence. Automatically closes the overlay after spoken confirmation for visual modals/exports (`open_weekly_nutricard`, `export_pdf`) and displays a `View now ↗` action chip for `navigate` / `open_notifications`.
- **Zero-Cost Voice Reliability Engineering (`voiceAudioEngine.js`, `voiceSpeech.js`, `api/stt.js`, `api/tts.js`):**
  - **STT Pipeline (`/api/stt`):** Client-side `MediaRecorder` (`48 kbps`, auto-selecting `audio/webm;codecs=opus` on Chrome/Android/Desktop and `audio/mp4` on iOS Safari) → **Groq `whisper-large-v3-turbo`** (Bangla-first South Asian nutrition domain prompt + Bengali UTF-8 segment thresholds) → automatic server-side fallback to **Gemini `gemini-3.5-transcribe`** (`v1beta`) on rate limits, upstream errors, or filtered desktop audio.
  - **TTS Pipeline (`/api/tts`):** **Gemini `gemini-3.8-flash-lite-tts`** (`v1beta/interactions` direct REST with `10s` `AbortController`, client-disconnect upstream abort via `res.on('close')`, and secondary `generateContent` raw `audio/L16` PCM → 44-byte RIFF/WAVE wrapping). Enforces serialized concurrency (`max = 1`), `2.5s` post-abort cooldown, `<= 220` char spoken summary cap while keeping full captions on screen, and fail-safe HTTP 200 `{ ok: false, fallback: 'browser' }` diagnostics.
  - **Cross-Device Audio & Stability Safeguards:** Monotonic `turnId` + `AbortController` instant barge-in (zero ghost audio), Web Audio `decodeAudioData` playback fallback when desktop `<audio>.play()` hits autoplay restrictions, strict Bangla-only `findBestBrowserVoice` matching (`1200ms` voice-load wait for Windows Edge online Bangla voices; skips English OS voices on macOS/Windows so Bangla Unicode is never spelled aloud), desktop VAD calibration (`650ms`, `0.055` cap, `0.0025` quiet-mic RMS floor), Web Audio micro-earcons + mobile haptics, and `isVoiceCaptureActive()` guards on background timers, `focus`, and `visibilitychange`.
- **Free-Tier & Cross-Platform Behavior Note:** `gemini-3.8-flash-lite-tts` free tier is subject to project-level quotas (`http_429`). When Neural TTS hits quota and falls back for a turn, **Android Chrome** (`bn-BD` Google Speech Services) and **Windows 11 Microsoft Edge** (online Bangla neural voices) continue speaking Bangla via browser TTS; **macOS 12 / default desktop Chrome** without installed Bangla OS voices safely skip English speech, display clean Bangla captions with a clear status hint, and automatically retry Neural TTS on the next turn.

---

<a id="scanner-business-model"></a>
## 📸 Flagship Engine & Core Business Model: Scan-to-Recipe-to-Shop

Most nutrition apps stop at a passive calorie number — leaving users asking *"Okay, now how much should I actually eat, what should I cook tomorrow, and where do I buy the ingredients?"* NutriSense turns the **AI Food Photo Scanner** into an end-to-end **clinical guidance and health-commerce conversion engine** backed directly by production code.

### How the NutriSense AI Food Scanner Works (Verified 5-Step Pipeline)

1. **Capture or Upload (`src/views/scannerView.js`, `src/services/geminiVisionScanner.js`):**
   Users either **snap a live dish photo with their camera** (`openCameraCaptureModal` with rear/front camera toggle and mobile `capture="environment"` fallback), **upload/drop any meal image**, or test instantaneously with **4 built-in Bangladeshi sample dish presets** (`ANALYZER_PRESETS`). Every photo is downscaled and compressed client-side (`compressImageForVision`: **`max 1280px`**, **`88%` JPEG**) before calling the zero-secret proxy **`POST /api/scan`**.
2. **Multi-Dish Vision Detection & Bilingual Grounding (`api/scan.js`, `yoloFoodCatalog.js`, `ragFoodRecipeKb.js`):**
   Powered by **Google Gemini Vision** via `@google/genai` Interactions API (`gemini-3.5-flash-lite` primary, `gemini-helium` fallback), `/api/scan` inventories **every distinct dish on a plate** (up to 14 items per photo) with tight `0–1000` `box_2d` bounding boxes, bilingual English + Bengali names (e.g., *Steamed White Rice (সাদা ভাত)*, *Rui Fish Curry (রুই মাছের ঝোল)*, *Bhuna Khichuri (ভুনা খিচুড়ি)*, *Aloo Bhorta (আলু ভর্তা)*), estimated cooked weight (`estimatedWeightG`), calories, protein, carbs, fat, fiber, sodium, iron, confidence scores, and 8 standard allergens — grounded against our local food catalog (`yoloFoodCatalog.js` + `ragFoodRecipeKb.js`) with Step-1 item confirmation and live daily-target SVG macro rings (`scannerRings.js`).
3. **Portion-Aware Personalized Calorie Guidance (`src/utils/portionAdvisor.js`):**
   Instead of dumping raw calories, `computeMealSlotBudget()` and `recommendMealPortions()` calculate the user's remaining calorie budget for the selected meal slot (**`Breakfast 25%`**, **`Lunch 35%`**, **`Snack 10%`**, **`Dinner 30%`**, capped by today's remaining daily intake), evaluate biometrics (age, weight, BMI, fitness goal), clinical health conditions (`Diabetes / Blood Sugar`, `PCOS`, `Hypertension`, `High Cholesterol`, `GYM / Muscle Focus`, `Anemia`, `Asthma`), active illness recovery mode, and allergies (`findAllergyConflicts` → automatic **`0g Avoid`** block). The advisor tells the user **exact personalized gram portions to eat, reduce, or increase** — and offers 1-click healthier local swaps (`pickHealthySwap`).
4. **Instant 5-Pillar Healthy Recipes (`smartFoodMenuWidget.js`, `foodPriorityEngine.js`, `recipeItemsModal.js`):**
   Any detected or swapped dish links directly into the **Personalized Menus** studio (`matchDetectedFoodToRagKb`), dynamically ranking **5+ tailored recipe variations** across 5 synced health pillars (**`Allergy Trigger`**, **`GYM Priority`**, **`Diabetic (Low GI)`**, **`Pressure (Low Salt)`**, **`Asthma Safe`**) with match percentages, macro strips, step-by-step cooking instructions (`openRecipeModal`), and 1-tap date-aware food logging.
5. **Direct Grocery Purchase Links — Live Commerce Conversion (`recipeItemsModal.js`, `ragFoodRecipeKb.js`, `api/_lib/mcpTools.js`):**
   Every recipe card opens a dedicated **Purchase Ingredients** popup (`openPurchaseModal`) listing exact required ingredients and quantities paired with **1-click online grocery purchase deep links** (`buildShwapnoPurchaseUrl()` → live **Shwapno** online grocery integration). The exact same Scan → Portion → 5-Pillar Recipe → Shwapno Grocery pipeline is also exposed to **ChatGPT, Claude, Cursor, Windsurf, and Gemini CLI** via MCP tools `analyze_detected_food_plate` and `get_personalized_recipes_and_grocery`.

### The Core Business Model: Closed-Loop Growth & Monetization Flywheel

```text
📸 Photo Scan (High Daily Intent)
       │
       ▼
⚖️ Exact Gram Portion & Healthy Swaps (Clinical Trust via portionAdvisor.js)
       │
       ▼
🍲 5-Pillar Health-Matched Recipes (Allergy · GYM · Diabetic · BP · Asthma)
       │
       ▼
🛒 1-Click Grocery Purchase Links (Live Shwapno Deep Links → Affiliate / Commerce Revenue)
       │
       ▼
🎴 Weekly NutriCard Studio (Branded 9:16 QR Story Share → Near-Zero-CAC Viral Acquisition)
```

NutriSense converts everyday meal curiosity into four compounding, asset-light revenue and acquisition streams grounded in this live product architecture:

- **Stream 1 — High-Intent Grocery Affiliate & Health-Commerce (Primary Engine):** Every photo scan and 5-pillar recipe naturally produces a medically or fitness-matched ingredient basket routed through direct **Purchase** links (live today with **Shwapno**, engineered to expand across **Chaldal, Pandamart, Daraz Mart**, and D2C organic/health-food brands) — capturing affiliate commission / CPA revenue with **zero inventory or warehousing overhead**.
- **Stream 2 — Freemium-to-Pro Subscription (SaaS):** The free tier builds daily habit with core food scanning, tracking, and adaptive meal planning; the **Pro tier** unlocks unlimited HD multi-dish plate scans, deep clinical portion & micronutrient analytics, FitJourney automated email digests, and priority external MCP API quotas.
- **Stream 3 — B2B Partner & Ethical Health-Brand Placements:** Verified low-GI grains, high-protein staples, cold-pressed oils, and allergy-safe local food brands can sponsor health-matched swap suggestions inside the recommendation engine — strictly gated behind NutriSense's programmatic allergy and clinical guardrails so user safety is never compromised.
- **Stream 4 — Organic Viral Loop (`Weekly NutriCard Studio`):** Built-in Spotify Wrapped–style `1080×1920` story posters with a real scannable QR code turn weekly nutrition streaks into shareable social proof, driving near-zero-CAC user acquisition straight back into the AI Food Scanner funnel.

### Competitive Edge: Why NutriSense Beats Legacy Calorie Trackers

| Capability | Traditional Calorie Trackers (Generic Western Apps) | NutriSense |
| :--- | :--- | :--- |
| **Food Recognition** | Packaged Western barcodes & single-item generic labels; fails on home-cooked South Asian plates. | **Multi-dish plate Vision (`/api/scan`)** recognizing Bangladeshi, South Asian & global cooked dishes with `box_2d` boxes & bilingual names. |
| **Post-Scan Action** | Passive calorie dump (*"640 kcal"*) with zero portion guidance. | **Deterministic Meal-Slot Portion Advisor (`portionAdvisor.js`)** giving exact gram targets (`25%/35%/10%/30%` budget), allergy `0g` blocks & local swaps. |
| **Cooking & Shopping Loop** | Dead end immediately after logging a meal. | **5-Pillar Clinical Recipes (`foodPriorityEngine.js`)** + **1-click Shwapno grocery purchase links** closing the loop from plate to kitchen. |
| **Revenue Model** | High-churn paywall-only subscriptions that block casual users. | **Closed-Loop Scan-to-Shop Health Commerce** + Freemium SaaS + Ethical Health-Brand Placements + Viral NutriCard QR loop. |
| **Ecosystem Lock-in** | Closed, siloed mobile/web database inaccessible to users' AI tools. | **Open 15-Tool Dynamic MCP Server (`/api/mcp`)** connecting live nutrition, Vision plate advisor & FitJourney to ChatGPT, Claude & Cursor. |

---

<a id="visual-showcase"></a>
## 🖼️ Visual Showcase & Video Demos

> **Watch NutriSense in Action:**
> - **🌐 Live Interactive App:** [https://nutri-sense-gamma.vercel.app](https://nutri-sense-gamma.vercel.app)
> - **🎬 Full YouTube Walkthrough Demo:** [Watch on YouTube](https://youtu.be/yIW8rPZ1lMw?si=qjzVvjurvVZZyC7i)
> - **📺 Facebook Video Demo:** [Watch on Facebook](https://www.facebook.com/share/v/1QXA89iESa/)

| Home & Daily Focus | Meal Plan & WebGL Liquid Hydration | Weekly NutriCard Studio |
| :---: | :---: | :---: |
| *Home Dashboard, Live Macro Rings, Recovery Banner & Quick Actions* | *7-Day Adaptive Plan, Illness Mode, Smart Recipe Finder & GLSL Water* | *HD 9:16 / 4:5 Canvas Poster, 3 Designer Themes & Real Scannable QR* |

| AI Food Photo Scanner | Agentic RAG AI Copilot | FitJourney Workout Suite |
| :---: | :---: | :---: |
| *Multi-Item `box_2d` Bounding Boxes & Clinical Portion Advisor* | *Banglish/Bangla RAG, 12 Live App Actions & Multi-Session History* | *32 Exercises, SVG Muscle Heatmap, Live Timer & Net Calorie Balance* |

---

<a id="data-lifecycle"></a>
## 🔄 Data Engineering & Full Data Lifecycle

NutriSense implements an end-to-end, privacy-first nutrition and fitness data pipeline built entirely on verifiable browser engines, serverless API boundaries, and Row-Level Secured PostgreSQL—without unnecessary infrastructure bloat.

| Lifecycle Stage | Codebase-Verified Implementation & Files |
| :--- | :--- |
| **1. Data Sources & Acquisition** | **Curated Local & Global Datasets:** `src/data/ragFoodRecipeKb.js` (101 South Asian & global items across 10 categories with 5-pillar recipe variations), `src/data/yoloFoodCatalog.js` (40 dish macro/micronutrient profiles), `src/data/catalogData.js` (4-slot meal catalog & `RECOVERY_MEALS`), and `src/data/fitjourneyExercises.js` (32 exercises with MET values & joint contraindications).<br/>**Live User Telemetry & Media:** Biometrics, allergies, health conditions, meal/water logs, body measurements, workout/recovery logs, camera/uploaded dish photos (`/api/scan`), and external AI client calls (`/api/mcp`). |
| **2. Parsing, Formatters, Cleaning & Validation** | **Strict Input Sanitization:** `src/utils/profileValidation.js` enforces numeric bounds (age `13–100`, height `100–240 cm`, weight `30–250 kg`), allowlisted health conditions, standard allergens, and illness states before storage or prompting.<br/>**Multilingual Normalization:** `src/utils/fuzzyFoodSearch.js` and `src/services/ragKnowledgeBase.js` apply Unicode tokenization, suffix stripping, and Bangla/Banglish phonetic synonym expansion.<br/>**API & Media Boundaries:** `geminiVisionScanner.js` downscales images (`max 1280px`, `88%` JPEG); `/api/chat` and `/api/scan` parse strict JSON responses and strip `<think>` tags; `/api/mcp` enforces JSON-RPC 2.0 + `64 KB` body caps; `/api/fitjourney-automation` enforces SSRF-safe HTTPS allowlists. |
| **3. Formats Handled & Storage Targets** | **Structured Data:** ES Module / JSON catalogs, normalized `0–1000` `box_2d` vision payloads, JPEG/PNG dish & avatar imagery, and lossless `1080×1920` / `1080×1350` Canvas PNG exports.<br/>**Primary Cloud Persistence:** **Supabase PostgreSQL** (25+ tables across 6 idempotent migrations in `supabase/migrations/` with strict `auth.uid()` RLS) + **Supabase Storage** (`avatars` bucket with user-folder RLS).<br/>**Browser Local State:** `src/state/store.js` + `localStorage` for instant UI preferences (theme, hydration animation toggle, winter snowfall toggle, guest fallback). |
| **4. Analytics (Deterministic + AI/ML) & Insights Delivery** | **Non-AI Deterministic Clinical Math:** `nutrition.js` (Mifflin-St Jeor BMR/TDEE/BMI & macro/micro targets), `hydrationEngine.js` (weight/activity/illness ml targets + fluid-restriction guardrail), `portionAdvisor.js` (meal-slot calorie budgets & gram adjustments), `foodPriorityEngine.js` (5-pillar recipe scoring), `fitjourneyEngine.js` (MET burn, net calorie balance & progression/deload proposals), and `weeklyStatsEngine.js` (NutriScore & persona classification).<br/>**AI/ML & Visual Delivery:** Multi-item Vision detection (`/api/scan`), Hybrid BM25 + LLM Copilot synthesis (`/api/chat`), 7-day/30-day adherence charts (`charts.js`), SVG muscle heatmap (`anatomyMap.js`), and shareable Weekly NutriCards (`weeklyCardRenderer.js`). |
| **5. Orchestration, Real-Time Sync, Outbound APIs & Exports** | **State & Sync:** Reactive browser store (`store.js`) synchronized with Supabase (`supabaseDb.js`, `fitjourneyDb.js`), plus client-side Meal & Hydration reminder scheduling.<br/>**Serverless & Outbound Integrations:** Express + Vercel Serverless proxies (`server.ts`, `api/*.js`), stateless Streamable HTTP MCP Server (`/api/mcp`, 15 tools), and optional idempotent n8n + Gmail webhook dispatcher (`/api/fitjourney-automation`).<br/>**Portable Exports:** Lossless HTML5 Canvas PNG download/Web Share (`weeklyCardShare.js`) and zero-dependency hidden-iframe A4 Unicode PDF reports (`pdfExportService.js`). |
| **6. Quality, Privacy, Observability & Cost/Performance** | **Automated Quality:** **21 deterministic `node:test` suites** (`src/utils/*.test.mjs`, **144/144 passing tests**) + TypeScript static validation (`npm run lint`).<br/>**Privacy & Security:** Zero server secrets in browser bundles, `25 req/min` per-IP voice limiters with `Cache-Control: no-store` & `redactSecrets()`, SHA-256 hashed MCP keys (`mcp_api_keys`), account-wide atomic PostgreSQL quotas (`mcp_user_quotas`), and `Hide Exact Numbers` privacy mode on Weekly NutriCards.<br/>**Cost & GPU Efficiency:** `IntersectionObserver` + `document.hidden` 0% idle pause on WebGL/Snowfall animations, 10-minute cached Groq `/models` discovery, client image downscaling, serialized TTS concurrency (`max = 1`), and compact top-K RAG prompts. |

---

<a id="ai-verification"></a>
## 🛡️ AI Architecture Deep Dive & Anti-Hallucination Verification

NutriSense treats nutrition guidance as a **verification-first engineering problem**, separating deterministic clinical math from generative language models across four strict trust layers and five architectural pillars:

### 4-Layer Anti-Hallucination Trust Model
1. **Profile Data Verification Layer (`src/utils/profileValidation.js` + Supabase RLS)**
   Every biometric input (age `13–100`, height `100–240 cm`, weight `30–250 kg`), health condition (7 allowlisted clinical states), allergy (8 standard allergens), and illness recovery mode (`none` | `fever` | `cold` | `stomach` | `sore_throat` | `fatigue`) is validated and sanitized before persistence and before any context reaches an LLM.
2. **Deterministic Math First — Never Guessed by the LLM (`nutrition.js`, `hydrationEngine.js`, `portionAdvisor.js`, `weeklyStatsEngine.js`)**
   All Mifflin-St Jeor BMR/TDEE/BMI equations, macro/micronutrient targets, personalized hydration ml targets + illness fluid boosts, meal-slot calorie budgets, and Weekly NutriScore ratings are computed deterministically in pure, unit-tested JavaScript modules (**21 automated `node:test` suites / 144 passing unit tests** under `src/utils/*.test.mjs`).
3. **Grounded Hybrid RAG Pipeline (`ragKnowledgeBase.js` + `/api/chat`)**
   User questions are tokenized with Bangla/Banglish synonym & phonetic expansion, ranked via BM25 over NutriSense's structured local/global food databases and live Supabase user state, and injected as cited `[S1]..[Sn]` context chunks into Groq / Gemini with strict JSON action schemas. If upstream LLM providers fail, a deterministic local RAG responder ensures zero crashes.
4. **Programmatic Safety Guardrails & Clinical Roadmap**
   - Hard **allergy conflict checks** (`findAllergyConflicts`) run programmatically across Meal Planner swaps, AI Scanner results, AI Copilot logging, and MCP write tools (`allowAllergyOverride` required before overriding).
   - **Fluid-restriction medical guardrails** in `hydrationEngine.js` automatically suppress high-volume hydration boosts for kidney disease, heart failure, or edema profiles.
   - **Data Verification Roadmap:** Cross-verifying local South Asian nutrient profiles against **INFS-DU (Institute of Nutrition and Food Science, University of Dhaka)** Food Composition Tables and **USDA FoodData Central**, followed by registered dietitian review.

### 5 Pillars of NutriSense's AI Architecture
- **1. Multi-Provider LLM, Vision & Voice Routing (`/api/chat`, `/api/scan`, `/api/stt`, `/api/tts`):**
  - **Groq Cloud (Primary Copilot Chat & Sub-Second STT):** Dynamically queries Groq's `/models` catalog (10-minute warm cache, filtering retired/non-chat models) and ranks high-reasoning/multilingual models — preferring **`openai/gpt-oss-120b`**, **`qwen/qwen3.8-27b`**, and **`openai/gpt-oss-20b`** — and runs **`whisper-large-v3-turbo`** on `/api/stt` with Bangla-first nutrition prompting and Bengali UTF-8 segment thresholds.
  - **Google Gemini via `@google/genai` Interactions API (Primary Vision, Neural TTS & STT/Chat Backup):** Runs **`gemini-3.5-flash-lite`** for multi-item plate Vision (`/api/scan`, returning `box_2d` coordinates + bilingual dish nutrition) with **`gemini-helium`** fallback, **`gemini-3.5-transcribe`** as automatic server-side STT rescue (`/api/stt`), and **`gemini-3.8-flash-lite-tts`** (`v1beta/interactions` direct REST + `generateContent` PCM→RIFF WAV secondary fallback) for bilingual Neural TTS (`/api/tts`).
- **2. Contextual RAG & Domain Chunking (`src/services/ragKnowledgeBase.js`):**
  Instead of hosting an external vector database, NutriSense pre-indexes structured domain chunks — live user profile, daily intake, hydration stats, 7-day meal schedule, `RAG_FOOD_ITEMS`, `YOLO_NUTRITION_DB`, `MEAL_CATALOG`, and `RECOVERY_MEALS` — using a lightweight **Hybrid BM25 (`k1=1.4`, `b=0.7`)** retriever enhanced with Bangla/Banglish phonetic synonyms and suffix stripping. Retrieval runs in single-digit milliseconds directly against live state with `[S1]..[Sn]` citations.
- **3. Prompt Engineering & Token Optimization:**
  Enforces a strict JSON response contract (`{ reply, actions, mode }`), strips model `<think>` traces server-side, switches to concise plain-speech rules in `voiceMode` (without altering typed Markdown chat), offloads all biometric/calorie math to deterministic code before prompting, compresses plate photos (`max 1280px`, `88%` JPEG) prior to Vision inference, bounds retrieved context windows for free-tier token efficiency, and degrades gracefully to a local deterministic responder when offline or rate-limited.
- **4. Agentic Orchestration & South Asian Domain Adaptation (`src/services/ragChatbotService.js`):**
  Maps typed and spoken natural-language intents across **English, Bangla (`বাংলা`), and Banglish** (mirroring the user's language cleanly and respecting Voice Settings language overrides) into **12 verified live app actions** (`navigate`, `set_theme`, `set_illness_mode`, `regenerate_meal_plan`, `regenerate_day_plan`, `swap_meal`, `log_water`, `log_food`, `open_notifications`, `mark_notifications_read`, `open_weekly_nutricard`, `export_pdf`), grounded in Bangladeshi/South Asian cooking styles, household servings, and Shwapno grocery items.
- **5. Evaluation, Guardrails & Workflow Automation:**
  Core clinical engines, RAG retrieval, hydration math, portion budgeting, voice speech/PCM/Whisper utilities, and FitJourney progression are verified by **21 `node:test` suites (144/144 passing tests)** (`src/utils/*.test.mjs`) and `tsc --noEmit`. Optional scheduled workout and progress email workflows run through an SSRF-safe, idempotent **n8n + Gmail** webhook proxy (`/api/fitjourney-automation`), and visual/GLSL shader assets were iterated with AI-assisted creative tooling under human engineering review.

---

<a id="architecture"></a>
## 🏗️ System Architecture & API Security

```mermaid
flowchart TB
  subgraph Client["Browser SPA (Vanilla ES Modules · Vite 8 · Tailwind CSS v4)"]
    UI["Views & Studios<br/>Home · Calculator · Meal Plan · Scanner<br/>My Foods · FitJourney · Weekly NutriCard · AI Copilot"]
    VOICE["$0 Voice Client Engine (voiceAudioEngine.js + voiceAgentOverlay.js)<br/>48kbps MediaRecorder · Adaptive VAD · Web Audio Fallback · Fluid Orb"]
    GFX["Client GPU & Canvas Engines<br/>WebGL GLSL Water · HD Poster Canvas<br/>Winter Snowfall & Snowman Physics · A4 PDF Iframe"]
    STORE["Reactive State Store (store.js)<br/>+ Deterministic Engines (Nutrition · Hydration · Portion · FitJourney)"]
    RAG["Hybrid BM25 + Phonetic Banglish RAG<br/>140+ South Asian & Global Foods + Live User State"]
    UI --> STORE
    UI --> GFX
    UI --> RAG
    UI --> VOICE
    VOICE --> RAG
    RAG --> STORE
  end

  subgraph Serverless["Serverless / Express API Layer (Zero Secrets in Browser)"]
    CHAT["/api/chat<br/>Groq Auto-Discovery + Gemini Fallback"]
    SCAN["/api/scan<br/>Gemini Vision Multi-Item Plate Analyzer"]
    STT["/api/stt<br/>Groq Whisper v3 Turbo + Gemini Transcribe Fallback"]
    TTS["/api/tts<br/>Gemini 3.8 Flash Lite TTS + PCM-to-WAV + Browser Fallback"]
    MCP["/api/mcp<br/>Stateless MCP JSON-RPC 2.0<br/>SHA-256 Token Auth + 2-Tier Rate Limiter"]
    AUTO["/api/fitjourney-automation<br/>SSRF-Safe n8n + Gmail Webhook Proxy"]
  end

  subgraph External["AI Providers, Database & External MCP Clients"]
    GROQ["Groq Cloud API<br/>(gpt-oss-120b · qwen3.8-27b · whisper-large-v3-turbo)"]
    GEMINI["Google Gemini API<br/>(@google/genai Interactions · Vision · Transcribe · TTS)"]
    SUPA["Supabase Platform<br/>PostgreSQL + Row-Level Security<br/>Auth · Avatars Storage · MCP Quotas"]
    CLIENTS["External AI Clients<br/>ChatGPT · Claude · Cursor<br/>Windsurf · Gemini CLI"]
    N8N["Optional n8n + Gmail<br/>Scheduled Workout & Progress Emails"]
  end

  RAG -->|"POST prompt + context"| CHAT
  UI -->|"POST compressed plate JPEG"| SCAN
  VOICE -->|"POST base64 audio (<3 MB)"| STT
  VOICE -->|"POST spoken summary (<=220 chars)"| TTS
  UI -->|"Auth + RLS Sync"| SUPA
  UI -->|"Optional workflow trigger"| AUTO

  CHAT -->|"Primary"| GROQ
  CHAT -->|"Fallback"| GEMINI
  STT -->|"Primary"| GROQ
  STT -->|"Rescue Fallback"| GEMINI
  TTS --> GEMINI
  SCAN --> GEMINI
  AUTO --> N8N

  CLIENTS -->|"Bearer ns_mcp_... / Magic URL"| MCP
  MCP -->|"Service Role RPC + Scoped Queries"| SUPA
```

### Serverless API Endpoints & Security Hardening (`server.ts` & `vercel.json`)

| Endpoint | Source File | Timeout (`vercel.json`) | Primary / Fallback Providers | Security & Reliability Controls |
| :--- | :--- | :---: | :--- | :--- |
| `POST /api/chat` | `api/chat.js` | `30s` | Groq Cloud auto-discovery → Gemini Interactions | Server-only keys, `<think>` stripping, strict JSON parsing, secret redaction |
| `POST /api/scan` | `api/scan.js` | `60s` | Gemini `gemini-3.5-flash-lite` → `gemini-helium` | Client JPEG compression (`1280px` / `88%`), structured `box_2d` schema, zero client secrets |
| `POST /api/stt` | `api/stt.js` | `30s` | Groq `whisper-large-v3-turbo` → Gemini `gemini-3.5-transcribe` | `POST`-only, `Cache-Control: no-store`, `< 3.0 MB` raw audio cap, `25 req/min` per-IP rate limit, Bengali UTF-8 segment thresholds, `redactSecrets()` |
| `POST /api/tts` | `api/tts.js` | `30s` | Gemini `gemini-3.8-flash-lite-tts` (`v1beta/interactions` → `generateContent` PCM→RIFF WAV) | `POST`-only, `Cache-Control: no-store`, `<= 500` char hard cap, strict 5-voice allowlist, `10s` `AbortController`, `res.on('close')` abort, `25 req/min` per-IP limiter, fail-safe HTTP 200 browser fallback diagnostics, `redactSecrets()` |
| `POST /api/mcp` | `api/mcp.js` | `30s` | Stateless JSON-RPC 2.0 (`2025-03-26` & `2024-11-05`) | SHA-256 `ns_mcp_` token hashing, 2-tier IP + PostgreSQL quotas, `64 KB` body cap, `X-Frame-Options: DENY` |
| `POST /api/fitjourney-automation` | `api/fitjourney-automation.js` | Default | Optional n8n + Gmail webhook dispatcher | SSRF-safe HTTPS allowlist, shared secret header, idempotent dispatch keys |

---

<a id="tech-stack"></a>
## 🛠️ Tech Stack & Project Structure

| Layer | Technologies & Libraries (Verified from `package.json` & Source) |
| :--- | :--- |
| **Frontend Runtime** | Vanilla JavaScript (ES Modules), HTML5, **Vite `8.3`**, **Tailwind CSS `v4.3`** (`@tailwindcss/vite`), `lucide-react` |
| **Graphics, Shaders & Export** | Native **WebGL1/WebGL2 GLSL** fragment shader (`webglWaterEngine.js`), Pure **HTML5 2D Canvas** HD poster renderer (`weeklyCardRenderer.js`), **`qrcode` `1.5`** (ISO QR matrix), Hidden-Iframe A4 Print Engine (`pdfExportService.js`) |
| **AI, RAG, Vision & Voice** | **Groq Cloud API** (live `/models` discovery + `whisper-large-v3-turbo` STT), **Google Gemini API** via **`@google/genai` `2.4`** Interactions API (Vision + backup chat + `gemini-3.5-transcribe` STT + `gemini-3.8-flash-lite-tts` TTS), Client `MediaRecorder` (`48 kbps`) + Web Audio API + `speechSynthesis`, Custom Pre-Indexed BM25 + Phonetic Banglish RAG Retriever |
| **Backend & Dev Server** | **Vercel Serverless Functions** (`api/*.js`), **Express `4.21`** + **`tsx`** local full-stack dev server (`server.ts`) |
| **Database, Auth & Storage** | **Supabase** (`@supabase/supabase-js` `2.119`) — PostgreSQL with strict `auth.uid()` RLS across 25+ tables, Supabase Auth, `avatars` Storage bucket, atomic PL/pgSQL MCP quota RPCs |
| **MCP & Automation** | Stateless Streamable HTTP **MCP Server** (JSON-RPC 2.0, protocols `2025-03-26` & `2024-11-05`), Optional **n8n + Gmail** webhook automation (`/api/fitjourney-automation`) |
| **Testing & Typecheck** | **21 deterministic Node unit test suites** (**144/144 passing tests** across `src/utils/*.test.mjs` via `node:test`), TypeScript `tsc --noEmit` (`npm run lint`) |

<details>
<summary>📂 <strong>View Complete Project Structure</strong></summary>

```text
NutriSense/
├── api/
│   ├── _lib/
│   │   ├── mcpAuth.js                    # Dual MCP auth (SHA-256 ns_mcp_ tokens + Supabase JWT) & IP memory shield
│   │   ├── mcpRepo.js                    # User-scoped Supabase queries & nutrition/FitJourney mutations for MCP
│   │   └── mcpTools.js                   # 15 MCP tools, 2 resources & 2 prompts definitions + handlers
│   ├── chat.js                           # Serverless AI Copilot proxy (Groq auto-discovery + Gemini Interactions fallback)
│   ├── fitjourney-automation.js          # SSRF-safe, idempotent n8n + Gmail webhook dispatcher (5 workflows)
│   ├── mcp.js                            # Stateless Streamable HTTP JSON-RPC 2.0 MCP server endpoint
│   ├── scan.js                           # Accuracy-first Gemini Vision multi-item food analyzer proxy
│   ├── stt.js                            # Hardened $0 STT proxy (Groq whisper-large-v3-turbo + Gemini transcribe rescue)
│   └── tts.js                            # Hardened $0 Neural TTS proxy (Gemini 3.8 Flash Lite TTS + PCM-to-WAV + fallback)
├── public/
│   ├── assets/aistudio/                  # Brand logos (circular team-leaf-star logo, copilot badge) & visual assets
│   ├── nutricard-badge-logo.png          # Edge-to-edge cropped card emblem for Weekly NutriCard Studio header
│   └── favicon.* / icon-192.png          # App icons & touch icons
├── supabase/
│   └── migrations/
│       ├── 001_nutrisense_schema.sql     # Core 9 tables (profiles, biometrics, targets, meal plans, logs, chat) + RLS
│       ├── 002_fitjourney_schema.sql     # 13 FitJourney tables (programs, logs, measurements, recovery, email prefs) + RLS
│       ├── 003_fitjourney_exercise_media.sql # Exercise media columns + idempotent seed of all 32 FitJourney exercises
│       ├── 004_user_profile_avatar.sql   # avatar_url column + public 'avatars' Storage bucket with folder-scoped RLS
│       ├── 005_mcp_auth_and_rate_limit.sql   # SHA-256 mcp_api_keys, account-wide mcp_user_quotas & SECURITY DEFINER RPCs
│       └── add_ai_chat_sessions.sql      # Multi-session ai_chat_sessions table & zero-loss legacy message migration
├── src/
│   ├── assets/images/                    # Bundled dish & UI imagery
│   ├── components/
│   │   ├── fitjourney/                   # anatomyMap, exerciseDetailModal, liveWorkoutModal, onboardingWizard, sections
│   │   ├── communityButton.js            # Floating "Join Our Community" quick trigger
│   │   ├── headerNav.js                  # Responsive navigation bar, theme toggle, notifications & auth controls
│   │   ├── hydrationTrackerWidget.js     # WebGL liquid hydration card UI, Why XL? drawer & neon droplet toggle
│   │   ├── icons.js                      # Crisp SVG icon registry & food image renderer
│   │   ├── mealActionStrip.js            # Meal date selector & logging action bar
│   │   ├── modals.js                     # Auth, notification center, reminder & confirmation modals
│   │   ├── profileForm.js                # Biometrics, health conditions & allergy editor
│   │   ├── ragChatbot.js                 # Floating/Full-Page AI Copilot, inline dictation bar, history sidebar & Snowman
│   │   ├── recipeItemsModal.js           # Detailed recipe instructions & Shwapno grocery link modal
│   │   ├── smartFoodMenuWidget.js        # 5-pillar Smart Priority Filter bar & ranked recipe cards
│   │   ├── toast.js                      # Non-blocking toast notifications
│   │   ├── voiceAgentOverlay.js          # Full-screen Hands-Free Voice Agent (Fluid Orb, Aurora, Captions, Settings)
│   │   └── weeklyNutriCardModal.js       # Weekly NutriCard Studio modal & Cross-Platform Smart Share Sheet
│   ├── data/
│   │   ├── catalog.js / catalogData.js   # Core 4-slot meal catalog, 5 illness recovery protocols & dietary constants
│   │   ├── docsDefaults.js               # Default content for in-app Docs & Pitch Studio
│   │   ├── fitjourneyExercises.js        # 32 structured exercises with METs, cues & joint contraindications
│   │   ├── foodImages*.js / hydrate*.js  # Dish image registries & browser hydration helpers
│   │   ├── ragFoodRecipeKb.js            # 101 Bangladeshi/South Asian/global foods across 10 categories + 5-pillar recipes
│   │   └── yoloFoodCatalog.js            # 40 South Asian & global dish nutrition profiles for scanner/RAG grounding
│   ├── services/
│   │   ├── docsStore.js                  # Local docs content & access configuration store
│   │   ├── fitjourneyDb.js / fitjourneyMedia.js # FitJourney Supabase sync & exercise media loader
│   │   ├── foodPriorityEngine.js         # 5-pillar health priority scoring & menu ranker
│   │   ├── geminiVisionScanner.js        # Client image compression, live camera modal & /api/scan caller
│   │   ├── pdfExportService.js           # Zero-dependency hidden-iframe A4 PDF report generator
│   │   ├── ragChatbotService.js          # Agentic prompt builder, /api/chat caller, action executor & local fallback
│   │   ├── ragKnowledgeBase.js           # Hybrid BM25 + Phonetic Banglish chunk indexer & retriever
│   │   ├── supabaseDb.js                 # Full Supabase PostgreSQL + Auth + Storage persistence layer
│   │   └── voiceAudioEngine.js           # Client MediaRecorder, VAD, Web Audio fallback, serialized /api/tts & barge-in
│   ├── state/
│   │   └── store.js                      # Centralized reactive client store & Supabase hydration sync
│   ├── utils/                            # Pure deterministic engines & 21 *.test.mjs unit test suites (144 tests)
│   │   ├── hydrationEngine.js            # Personalized hydration target + symptom boost + fluid-restriction guardrail
│   │   ├── nutrition.js                  # Mifflin-St Jeor BMR/TDEE/BMI, macro splits & findAllergyConflicts
│   │   ├── portionAdvisor.js             # Meal-slot budget calculator & clinical gram portion recommendations
│   │   ├── profileValidation.js          # Strict personal & biometric profile validator/sanitizer
│   │   ├── snowmanGame.js / winterSnowfall.js # 60fps winter snowfall & interactive Roll·Stack·Throw Snowman engine
│   │   ├── voiceSpeech.js / voiceSpeech.test.mjs # Caption/TTS sanitizer, Bangla unit expansion, voice picker & tests
│   │   ├── webglWaterEngine.js           # Native WebGL GLSL liquid water simulation & 2D splash/mist overlay
│   │   ├── weeklyCardRenderer.js         # Pure HTML5 2D Canvas 1080×1920 & 1080×1350 poster renderer
│   │   ├── weeklyCardShare.js            # Cross-platform mobile/desktop share router (zero Windows-freeze)
│   │   └── weeklyStatsEngine.js          # Weekly NutriScore aggregator, persona classifier & ISO QR matrix generator
│   ├── views/                            # 9 views: home, calculator, planner, scanner, myFoods, fitjourney, profile, community, docs
│   ├── index.css                         # Tailwind CSS v4 entry + custom animations, Voice System & Studio styles
│   ├── main.js                           # Application bootstrapper, view router & voice-safe lifecycle guards
│   └── supabaseClient.js                 # Supabase browser client initializer
├── .env.example                          # Documented environment variable template
├── index.html                            # SPA HTML entry point
├── package.json                          # Scripts & dependencies
├── server.ts                             # Express + Vite middleware dev/start server mounting /api/* (incl. stt & tts)
├── vercel.json                           # Serverless maxDuration (scan 60s; mcp/chat/stt/tts 30s) & SPA rewrites
└── vite.config.ts                        # Vite 8 + Tailwind CSS v4 configuration
```

</details>

---

<a id="mcp-server"></a>
## 🔌 Dynamic MCP Server (`/api/mcp`)

NutriSense exposes a stateless **Streamable HTTP (JSON-RPC 2.0) Model Context Protocol Server** at `/api/mcp` (supporting protocol versions `2025-03-26` and `2024-11-05`) so users can connect their live NutriSense profile, meal logs, weekly planner, vision plate advisor, and FitJourney workouts directly into **ChatGPT, Claude, Cursor, Windsurf, or Gemini CLI**.

### Security & Anti-Spam Design
- **Zero-Plaintext Storage:** Raw `ns_mcp_...` tokens are hashed with **SHA-256** (`public.mcp_api_keys`), capped at **5 active keys per user**, and locked by a PostgreSQL integrity trigger against counter/hash tampering or un-revocation.
- **2-Tier Anti-Spam Shield:** Tier-1 warm-memory edge IP limiter (`60` discovery req/min, automatic `60s` ban after `15` auth failures/min) + Tier-2 atomic account-wide PostgreSQL quotas (`public.mcp_user_quotas`: **30 req/min**, **500 req/day**, **120 writes/day**) immune to key rotation.
- **Hardened HTTP Boundaries:** `64 KB` max JSON-RPC body cap, secret redaction on all errors, `Cache-Control: no-store`, `X-Frame-Options: DENY`, and `Content-Security-Policy: default-src 'none'`.

### 3-Step Client Setup
1. **Run Migration:** Execute `supabase/migrations/005_mcp_auth_and_rate_limit.sql` once in **Supabase Dashboard → SQL Editor** (and configure `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` on Vercel).
2. **Generate Personal Token:** Sign in to NutriSense → open **Profile → MCP & AI Connect** → click **Generate MCP Token**.
3. **Connect in One Paste:**
   - **ChatGPT / Claude Web Connectors:** Select *No Auth* and paste your **1-Paste Magic URL**:
     ```text
     https://nutri-sense-gamma.vercel.app/api/mcp?token=ns_mcp_YOUR_TOKEN
     ```
   - **Cursor / Windsurf / Gemini CLI / Claude Desktop (HTTP):**
     ```json
     {
       "mcpServers": {
         "nutrisense": {
           "url": "https://nutri-sense-gamma.vercel.app/api/mcp",
           "headers": {
             "Authorization": "Bearer ns_mcp_YOUR_TOKEN"
           }
         }
       }
     }
     ```

<details>
<summary>🧰 <strong>View All 15 Verified MCP Tools, 2 Resources & 2 Prompts</strong></summary>

#### User-Scoped Tools (15)

| # | Tool Name | Access | Capability |
| :-: | :--- | :---: | :--- |
| 1 | `get_user_nutrition_context` | Read | Live biometrics, BMR/TDEE/BMI, macro targets, allergies, conditions, illness mode & today's calorie balance |
| 2 | `update_health_state` | Write | Update biometrics, allergies, health conditions, or illness mode (auto-recalculates targets & adapts meal plan) |
| 3 | `search_food_nutrition` | Read | Search 140+ Bangladeshi/South Asian & global dishes (English/Bangla/Banglish) with personal safety warnings |
| 4 | `get_calorie_and_meal_history` | Read | Logged food history, macro adherence %, top dishes & day-by-day logs (`today`, `last_7_days`, `last_30_days`, or custom range) |
| 5 | `log_food_intake` | Write | Log one or multiple eaten foods by weight or servings with automatic catalog resolution & allergy guardrails |
| 6 | `delete_food_log` | Write | Delete a specific food log entry by UUID |
| 7 | `get_weekly_meal_plan` | Read | Inspect Mon–Sun 4-slot meal plan (or a single day) with daily totals & active recovery mode |
| 8 | `manage_meal_plan` | Write | Assign slots (`set_slots`), cycle safe alternatives (`swap_slot`), or regenerate a day/full week |
| 9 | `analyze_detected_food_plate` | Read / Opt. Write | External-LLM Vision Scanner bridge: grounds detected dishes, calculates slot budget, exact gram portions, swaps, recipes & Shwapno links |
| 10 | `get_smart_food_recommendations` | Read | Recommend optimal dishes + gram portions for a target meal slot based on remaining calories, conditions & allergies |
| 11 | `get_personalized_recipes_and_grocery` | Read | 5 clinical/fitness priority-ranked recipe variations + step-by-step instructions + Shwapno grocery links |
| 12 | `get_fitjourney_overview_and_history` | Read | Active 7-day workout schedule, completed sessions, exercise burn, net calorie balance, body stats & recovery logs |
| 13 | `search_exercise_library` | Read | Filter 32 exercises by muscle, equipment, or category with automatic injury contraindication warnings & safe swaps |
| 14 | `manage_fitjourney_workout_plan` | Write | Update FitJourney preferences & generate/save a personalized 7-day workout or deload program |
| 15 | `log_workout_measurement_or_recovery` | Write | Log workouts (auto-MET burn), standalone cardio burn, body measurements (syncing targets), or recovery check-ins |

#### MCP Resources (2) & Prompts (2)
- **Resources:** `nutrisense://catalog/bangladeshi-foods` · `nutrisense://rules/clinical-and-recovery`
- **Prompts:** `scan-food-photo` · `weekly-nutrition-and-fitness-audit`

</details>

---

<a id="build-provenance"></a>
## 🧭 Build Provenance & AI Development Lifecycle (AI-DLC)

In the spirit of engineering transparency and reproducible hackathon auditing, below is how NutriSense was designed, built, tested, and shipped:

- **AI-DLC Engineering Process:** Followed a disciplined **spec-driven iterative loop** — architectural scoping → modular implementation under strict zero-regression boundaries → decoupling pure clinical/health math into testable ES modules → automated verification (`node --test src/utils/*.test.mjs`, `npm run lint`, and `npm run build`) after every feature milestone.
- **IDEs, AI Assistants & Core Platform Stack:** Developed using **VS Code**, **Cursor IDE**, and **Google AI Studio** on top of **Vite 8**, **Tailwind CSS v4**, **Express 4**, **Supabase (PostgreSQL + Auth + Storage)**, and **Vercel Serverless CI/CD**.
- **Context & Prompt Workflows:** Used repository-grounded specifications, explicit zero-hallucination code audits, strict JSON action schemas, and deterministic unit-test generation so human engineers reviewed and verified every database migration, RLS policy, security boundary, and clinical formula before shipping.
- **MCP Usage Disclosure:** Engineered a custom, production-ready stateless **Streamable HTTP JSON-RPC 2.0 MCP Server** at `/api/mcp` (`api/mcp.js`, `api/_lib/mcpAuth.js`, `api/_lib/mcpRepo.js`, `api/_lib/mcpTools.js`) exposing **15 user-scoped tools**, **2 resources**, and **2 prompts**, hardened with SHA-256 Personal Access Tokens and 2-tier IP/PostgreSQL quota enforcement for seamless external use inside **ChatGPT, Claude, Cursor, Windsurf, and Gemini CLI**.

---

<a id="local-setup"></a>
## 🚀 Local Development & Database Migrations

### Prerequisites
- **Node.js `20+`** (tested with Node `22`) and **npm**
- A **Supabase** project (free tier supported)
- A **Groq API key** (primary sub-second AI Copilot) and/or **Google Gemini API key** (Vision Food Scanner & Copilot backup)

### 1. Clone & Install
```bash
git clone https://github.com/suvik125/NutriSense.git
cd NutriSense
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (**never commit `.env`**):
```bash
cp .env.example .env
```

```env
# Primary AI Copilot engine (/api/chat) & primary Whisper STT (/api/stt)
GROQ_API_KEY="gsk_your_groq_api_key"

# Required for Gemini Vision Scanner (/api/scan), Neural TTS (/api/tts), STT rescue (/api/stt) & backup chat
GEMINI_API_KEY="AIza_your_gemini_api_key"

# Required for Dynamic Authenticated MCP Server (/api/mcp) — NEVER prefix with VITE_
SUPABASE_URL="https://your-project-ref.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="your_supabase_service_role_key"

# Optional: FitJourney n8n + Gmail Automation (server-side only)
N8N_WEBHOOK_BASE_URL=""
N8N_WEBHOOK_SECRET=""
FITJOURNEY_AUTOMATION_TIMEZONE="Asia/Dhaka"
```

> **No New API Keys Required for Voice:** `/api/stt` and `/api/tts` automatically reuse your existing server-side `GROQ_API_KEY` and `GEMINI_API_KEY` — zero extra paid keys or client-side secrets needed.

### 3. Apply Supabase SQL Migrations (In Order)
Run each idempotent script inside **Supabase Dashboard → SQL Editor**:
1. `supabase/migrations/001_nutrisense_schema.sql` — Core user profiles, biometrics, targets, meal plans, food logs, notifications & AI chat messages + RLS
2. `supabase/migrations/002_fitjourney_schema.sql` — FitJourney workout programs, logs, body measurements, recovery & email preferences + RLS
3. `supabase/migrations/003_fitjourney_exercise_media.sql` — Exercise media columns & 32-exercise catalog seed
4. `supabase/migrations/004_user_profile_avatar.sql` — User avatar URL & `avatars` Storage bucket with per-user folder RLS
5. `supabase/migrations/005_mcp_auth_and_rate_limit.sql` — SHA-256 `mcp_api_keys`, `mcp_user_quotas` & atomic verification RPCs
6. `supabase/migrations/add_ai_chat_sessions.sql` — Multi-session AI Copilot chat history & legacy message migration

### 4. Run Dev Server, Tests & Build
```bash
# Start Express + Vite full-stack dev server on http://localhost:3000 (mounts /api/* including /api/stt & /api/tts)
npm run dev

# Run TypeScript check
npm run lint

# Run all 21 pure-logic unit test suites (144/144 passing tests, including voiceSpeech.test.mjs)
node --test src/utils/*.test.mjs

# Create production bundle in dist/
npm run build
```

---

<a id="deployment"></a>
## ☁️ Production Deployment (Vercel)

NutriSense is pre-configured for **Vercel** via `vercel.json` (SPA rewrites + `60s` `maxDuration` for `/api/scan` and `30s` `maxDuration` for `/api/mcp`, `/api/chat`, `/api/stt`, and `/api/tts`). Configure the following **server-only** variables in **Vercel → Project Settings → Environment Variables** *(no additional keys are required for the $0 Voice System)*:

| Variable | Required? | Purpose | Scope |
| :--- | :---: | :--- | :--- |
| `GROQ_API_KEY` | Recommended | Primary sub-second LLM engine (`/api/chat`) & Whisper STT (`/api/stt`) | Production, Preview, Dev (Secret) |
| `GROQ_MODEL` | Optional | Preferred Groq model override (auto-discovered if omitted) | Production, Preview, Dev |
| `GEMINI_API_KEY` | **Required** | Powers Vision Scanner (`/api/scan`), Neural TTS (`/api/tts`), STT fallback (`/api/stt`) & `/api/chat` backup | Production, Preview, Dev (Secret) |
| `GEMINI_MODEL` | Optional | Preferred Gemini chat model override for `/api/chat` | Production, Preview, Dev |
| `GEMINI_VISION_MODEL` | Optional | Preferred Gemini Vision model override for `/api/scan` | Production, Preview, Dev |
| `SUPABASE_URL` | **Required for MCP** | Supabase Project URL (`https://...supabase.co`) | Production, Preview, Dev |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required for MCP** | Verifies SHA-256 MCP tokens & enforces account quotas in `/api/mcp` | Production, Preview, Dev (Secret) |
| `N8N_WEBHOOK_BASE_URL` | Optional | Public HTTPS base URL for FitJourney n8n + Gmail email automation | Production, Preview, Dev (Secret) |
| `N8N_WEBHOOK_SECRET` | Optional | Shared secret header (`X-FitJourney-Webhook-Secret`) for n8n | Production, Preview, Dev (Secret) |
| `FITJOURNEY_AUTOMATION_TIMEZONE` | Optional | Default IANA timezone for email digests (default: `Asia/Dhaka`) | Production, Preview, Dev |

> **Zero-Leak Security Rule:** Never prefix `GROQ_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `N8N_WEBHOOK_SECRET` with `VITE_` in Vercel. Always redeploy with Build Cache disabled after changing environment variables.

> **Free-Tier Voice Quota & Cross-Platform Behavior:** `gemini-3.8-flash-lite-tts` free tier enforces project-level rate/daily quotas (`http_429`). If Neural TTS falls back on a given turn, **Android Chrome** (native Google `bn-BD` Speech Services) and **Windows 11 Microsoft Edge** (online Bangla neural voices, `1200ms` voice-load wait) continue speaking Bangla via browser TTS, while **macOS 12 and default desktop Chrome** without installed Bangla OS voices safely skip English speech, display clean Bangla captions, and automatically retry Neural TTS on the next turn.

---

<a id="demo-prompts"></a>
## 💬 Try These AI Copilot Demo Prompts

| Scenario | Example Prompt |
| :--- | :--- |
| **Banglish Clinical Portion Advice** | `"Amar diabetes ase, dupure bhat ar rui mach koto gram khabo?"` |
| **Banglish Dish Comparison** | `"Kacchi biriyani naki khichuri — weight loss er jonno konta valo?"` |
| **Illness Recovery + Navigation** | `"Amar jor asche, recovery mode on kore meal plan dekhao"` |
| **Live Water & Meal Logging** | `"Log 2 glasses of water & log 1 plate Rui Fish Curry for lunch"` |
| **Weekly NutriCard Studio** | `"Open my Weekly NutriCard so I can share this week's recap"` |
| **Theme + Meal Plan Control** | `"Switch to light mode & regenerate today meal plan"` |
| **Instant A4 PDF Export** | `"Download my weekly meal plan as PDF"` |

---

<a id="team"></a>
## 👥 Team

| # | Name | Role | Location & Mode | GitHub |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Tahsin Rahman Tanisha** | Team Leader & Project Manager | 🇧🇩 Bangladesh (In-person) | [@o7-Tanisha](https://github.com/o7-Tanisha) |
| 2 | **Suvik Sarker Ronggon** | UI Designer, Backend & Database Engineer | 🇧🇩 Bangladesh (In-person) | [@suvik125](https://github.com/suvik125) |
| 3 | **Saifur Shihab** | AI Integration & Computer Vision | 🇧🇩 Bangladesh (In-person) | [@srs480](https://github.com/srs480) |
| 4 | **Kawsar Bhuiyan** | Product Research & Testing Lead | 🇧🇩 Bangladesh (In-person) | [@kawsar3354802](https://github.com/kawsar3354802) |
| 5 | **Md. Musfiq Faisal** | Documentation & Quality Assurance Lead | 🇧🇩 Bangladesh (In-person) | [@mousefixbugs](https://github.com/mousefixbugs) |
| 6 | **Rittik Basak** | Advisor | 🇮🇳 India (Virtual / Online) | — |

---

<a id="roadmap"></a>
## 🗺️ Roadmap, Community, Disclaimer & License

### Upcoming Milestones
- **INFS-DU & USDA Cross-Verification:** Audit and annotate Bangladeshi & South Asian food entries against official Institute of Nutrition and Food Science (University of Dhaka) Food Composition Tables and USDA FoodData Central.
- **Registered Dietitian Review:** Clinical review pass over illness recovery protocols and condition-specific portion rules.
- **PWA & Home Screen Widgets:** Offline-ready Progressive Web App support and quick-log hydration/calorie widgets.

### Community
Join fellow NutriSense users to share healthy South Asian & global recipes, meal ideas, and fitness progress in the **[NutriSense Facebook Community](https://www.facebook.com/share/g/1He292AVie/)** (also accessible via the in-app **Join Our Community** button).

### ⚠️ Medical Disclaimer
NutriSense provides informational nutrition estimates, workout planning, and wellness meal adaptations only. It is **not** a substitute for professional medical diagnosis, advice, or treatment. Always consult a qualified physician or registered dietitian regarding medical conditions, allergies, or fluid restrictions.

### 📄 License
NutriSense is open-source software licensed under the [MIT License](./LICENSE). Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Security Policy](./SECURITY.md).
