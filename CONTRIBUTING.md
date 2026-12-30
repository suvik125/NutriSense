# Contributing to NutriSense

Thank you for your interest in contributing to **NutriSense**! We welcome open-source contributions from engineers, nutrition researchers, designers, and community members helping build accessible, clinically grounded nutrition and fitness tools for South Asian and global diets.

---

## 🚀 Local Setup

1. **Fork & Clone the Repository**
   ```bash
   git clone https://github.com/suvik125/NutriSense.git
   cd NutriSense
   ```

2. **Install Dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment Variables**
   ```bash
   cp .env.example .env
   ```
   > **Security Warning:** Never commit `.env` or any real API keys to Git. Never prefix server-only secrets (`GROQ_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `N8N_WEBHOOK_SECRET`) with `VITE_`, as Vite exposes `VITE_*` variables directly to browser bundles.

4. **Start the Full-Stack Development Server**
   ```bash
   npm run dev
   ```
   This starts the Express + Vite development server on `http://localhost:3000` with `/api/*` routes mounted automatically.

---

## ✅ Mandatory Pre-PR Verification Checklist

Before opening a pull request, make sure all three checks pass locally with zero errors:

```bash
# 1. TypeScript static check
npm run lint

# 2. Run all 20 deterministic pure-logic unit test suites
node --test src/utils/*.test.mjs

# 3. Verify a clean Vite production build
npm run build
```

---

## 🌱 High-Impact Contribution Areas

- **Food Nutrition Verification & Expansion:** Cross-verify and expand Bangladeshi, South Asian, and global dish nutrition profiles (`src/data/ragFoodRecipeKb.js`, `src/data/yoloFoodCatalog.js`, `src/data/catalogData.js`) against official **INFS-DU (University of Dhaka)** Food Composition Tables and **USDA FoodData Central**.
- **Bangla & Banglish Search / RAG Quality:** Improve phonetic Banglish synonyms, Bangla Unicode matching, and retrieval accuracy in `src/utils/fuzzyFoodSearch.js` and `src/services/ragKnowledgeBase.js`.
- **FitJourney & Accessibility:** Add structured exercises with MET values and joint contraindications (`src/data/fitjourneyExercises.js`), keyboard navigation improvements, and ARIA/contrast accessibility enhancements.
- **MCP Server, Docs & Automated Tests:** Expand user-scoped MCP tools (`api/_lib/mcpTools.js`), improve documentation, and add unit test coverage under `src/utils/*.test.mjs`.

---

## 📝 Pull Request Conventions

- Keep pull requests **small, focused, and scoped** to a single feature, dataset update, or bug fix.
- Write a clear PR description explaining **what changed, why it matters, and how it was tested**.
- Include **before/after screenshots or short screen recordings** for any UI, responsive layout, or visual canvas/WebGL changes.
- Keep deterministic clinical/health calculations (`nutrition.js`, `hydrationEngine.js`, `portionAdvisor.js`, `weeklyStatsEngine.js`) strictly decoupled from generative AI prompts and covered by unit tests.

---

## 🤝 Code of Conduct

We are committed to a welcoming, respectful, and inclusive open-source community. Treat all contributors and maintainers with courtesy, give constructive technical feedback, respect differing backgrounds and dietary cultures, and never share private user data or credentials in issues or pull requests.
