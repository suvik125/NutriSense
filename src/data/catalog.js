// src/data/catalog.js
// Browser entry point for Meal Catalog: registers & hydrates Vite .jpg assets, then re-exports pure catalogData.

import './foodImagesBrowser.js';
import './hydrateBrowserImages.js';

export {
  FOOD_IMAGES,
  DAYS_OF_WEEK,
  HEALTH_CONDITIONS,
  ALLERGY_OPTIONS,
  ILLNESS_OPTIONS,
  MEAL_CATALOG,
  RECOVERY_MEALS,
  ANALYZER_PRESETS,
  NUTRI_NOTES,
  PRODUCT_INSIGHTS,
  buildPureWeeklyMealPlan,
} from './catalogData.js';
