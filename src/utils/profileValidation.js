// Pure validation and normalization helpers for User Personal & Health Profiles

import { ftInToCm, lbToKg } from './nutrition.js';

const VALID_GENDERS = new Set(['male', 'female', 'other']);
const VALID_HEIGHT_UNITS = new Set(['cm', 'ft']);
const VALID_WEIGHT_UNITS = new Set(['kg', 'lb']);
const VALID_JOB_TYPES = new Set(['desk', 'light_active', 'standing', 'physical']);
const VALID_ACTIVITY_LEVELS = new Set(['sedentary', 'light', 'moderate', 'very', 'athlete']);
const VALID_GOALS = new Set(['lose', 'maintain', 'recomp', 'gain']);
const VALID_THEMES = new Set(['dark', 'light']);
const VALID_ILLNESS_MODES = new Set(['none', 'fever', 'cold', 'stomach', 'sore_throat', 'fatigue']);
const VALID_CONDITIONS = new Set([
  'Diabetes / Blood Sugar',
  'Hypertension',
  'Asthma',
  'GYM / Muscle Focus',
  'High Cholesterol',
  'PCOS',
  'Anemia',
]);
const VALID_ALLERGIES = new Set([
  'Dairy',
  'Gluten',
  'Peanuts',
  'Tree Nuts',
  'Shellfish',
  'Soy',
  'Eggs',
  'Fish',
]);
const VALID_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

export function validatePersonalProfile(input = {}) {
  const errors = {};
  const name = String(input.name ?? '').trim();

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Full name must be between 2 and 80 characters.';
  }

  const theme = VALID_THEMES.has(input.theme) ? input.theme : null;
  if (!theme) {
    errors.theme = 'Please select a valid theme preference (dark or light).';
  }

  const selectedPlannerDay = VALID_DAYS.has(input.selectedPlannerDay)
    ? input.selectedPlannerDay
    : null;
  if (!selectedPlannerDay) {
    errors.selectedPlannerDay = 'Please choose a valid default planner day.';
  }

  const illnessMode = VALID_ILLNESS_MODES.has(input.illnessMode) ? input.illnessMode : null;
  if (!illnessMode) {
    errors.illnessMode = 'Please select a valid wellness adaptation mode.';
  }

  const errorList = Object.values(errors);
  return {
    valid: errorList.length === 0,
    errors,
    errorMessage: errorList[0] || '',
    sanitized: {
      name,
      theme: theme || 'dark',
      selectedPlannerDay: selectedPlannerDay || 'Mon',
      illnessMode: illnessMode || 'none',
    },
  };
}

export function validateHealthProfile(input = {}, rawInputs = {}) {
  const errors = {};

  // Age validation (strict integer 13..100)
  const ageRaw = rawInputs.age !== undefined ? rawInputs.age : input.age;
  const ageNum = Number(ageRaw);
  if (
    ageRaw === '' ||
    ageRaw === null ||
    ageRaw === undefined ||
    !Number.isFinite(ageNum) ||
    !Number.isInteger(ageNum) ||
    ageNum < 13 ||
    ageNum > 100
  ) {
    errors.age = 'Age must be a whole number between 13 and 100 years.';
  }

  // Gender validation
  if (!VALID_GENDERS.has(input.gender)) {
    errors.gender = 'Please select a valid sex / physiology option.';
  }

  // Height validation
  const heightUnit = VALID_HEIGHT_UNITS.has(input.heightUnit) ? input.heightUnit : 'cm';
  let heightCm = Number(input.heightCm);
  if (heightUnit === 'ft') {
    const ftRaw = rawInputs.feet !== undefined ? rawInputs.feet : null;
    const inRaw = rawInputs.inches !== undefined ? rawInputs.inches : null;
    if (ftRaw !== null || inRaw !== null) {
      const ft = Number(ftRaw);
      const inch = Number(inRaw === '' ? 0 : inRaw);
      if (
        ftRaw === '' ||
        !Number.isFinite(ft) ||
        !Number.isInteger(ft) ||
        ft < 3 ||
        ft > 7 ||
        !Number.isFinite(inch) ||
        !Number.isInteger(inch) ||
        inch < 0 ||
        inch > 11
      ) {
        errors.height = 'Height in feet/inches must be between 3 ft 4 in and 7 ft 10 in (inches 0–11).';
      } else {
        heightCm = ftInToCm(ft, inch);
      }
    }
  } else if (rawInputs.heightCm !== undefined) {
    if (rawInputs.heightCm === '') {
      heightCm = NaN;
    } else {
      heightCm = Number(rawInputs.heightCm);
    }
  }

  if (!errors.height && (!Number.isFinite(heightCm) || heightCm < 100 || heightCm > 240)) {
    errors.height = 'Height must be between 100 cm and 240 cm (3 ft 4 in – 7 ft 10 in).';
  }

  // Weight validation
  const weightUnit = VALID_WEIGHT_UNITS.has(input.weightUnit) ? input.weightUnit : 'kg';
  let weightKg = Number(input.weightKg);
  if (rawInputs.weightDisplay !== undefined) {
    if (rawInputs.weightDisplay === '') {
      weightKg = NaN;
    } else {
      const rawW = Number(rawInputs.weightDisplay);
      weightKg = weightUnit === 'lb' ? lbToKg(rawW) : rawW;
    }
  }

  if (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 250) {
    errors.weight = 'Weight must be between 30 kg and 250 kg (66–551 lb).';
  }

  if (!VALID_JOB_TYPES.has(input.jobType)) {
    errors.jobType = 'Please select a valid daily job type.';
  }

  if (!VALID_ACTIVITY_LEVELS.has(input.activityLevel)) {
    errors.activityLevel = 'Please select a valid exercise level.';
  }

  if (!VALID_GOALS.has(input.goal)) {
    errors.goal = 'Please select a valid fitness goal.';
  }

  const healthConditions = Array.isArray(input.healthConditions)
    ? input.healthConditions.filter((c) => VALID_CONDITIONS.has(c))
    : [];
  const allergies = Array.isArray(input.allergies)
    ? input.allergies.filter((a) => VALID_ALLERGIES.has(a))
    : [];

  const errorList = Object.values(errors);
  return {
    valid: errorList.length === 0,
    errors,
    errorMessage: errorList[0] || '',
    sanitized: {
      biometrics: {
        age: Math.round(ageNum),
        gender: input.gender || 'male',
        heightCm: Math.round(heightCm * 10) / 10,
        weightKg: Math.round(weightKg * 10) / 10,
        heightUnit,
        weightUnit,
        jobType: input.jobType || 'desk',
        activityLevel: input.activityLevel || 'moderate',
        goal: input.goal || 'recomp',
      },
      healthConditions,
      allergies,
    },
  };
}
