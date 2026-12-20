// src/data/hydrateBrowserImages.js
// Order-independent browser image binder: guarantees every static catalog item in
// MEAL_CATALOG, RECOVERY_MEALS, ANALYZER_PRESETS, RAG_FOOD_ITEMS, and YOLO_NUTRITION_DB
// has a valid Vite-hashed .jpg URL regardless of Rollup production chunk hoisting.

import './foodImagesBrowser.js';
import { resolveFoodImageFromRegistry } from './foodImagesRegistry.js';
import { ANALYZER_PRESETS, MEAL_CATALOG, RECOVERY_MEALS } from './catalogData.js';
import { RAG_FOOD_ITEMS } from './ragFoodRecipeKb.js';
import { YOLO_NUTRITION_DB } from './yoloFoodCatalog.js';

let hydrated = false;

export function ensureBrowserCatalogImagesHydrated() {
  if (hydrated) return;
  hydrated = true;

  Object.values(MEAL_CATALOG).forEach((slotList) => {
    (slotList || []).forEach((meal) => {
      if (!meal.image) {
        meal.image = resolveFoodImageFromRegistry(meal.id, meal.name, '');
      }
    });
  });

  Object.values(RECOVERY_MEALS).forEach((slotsObj) => {
    Object.values(slotsObj || {}).forEach((meal) => {
      if (meal && !meal.image) {
        meal.image = resolveFoodImageFromRegistry(meal.id, meal.name, '');
      }
    });
  });

  (ANALYZER_PRESETS || []).forEach((preset) => {
    if (!preset.image) {
      preset.image = resolveFoodImageFromRegistry(preset.id, preset.name, '');
    }
  });

  (RAG_FOOD_ITEMS || []).forEach((food) => {
    if (!food.image) {
      food.image = resolveFoodImageFromRegistry(food.id, food.name, '', food.category);
    }
  });

  Object.values(YOLO_NUTRITION_DB || {}).forEach((dish) => {
    if (dish && !dish.image) {
      dish.image = resolveFoodImageFromRegistry(dish.key, dish.name, '');
    }
  });
}

ensureBrowserCatalogImagesHydrated();
