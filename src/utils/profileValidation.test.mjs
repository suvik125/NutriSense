import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHealthProfile, validatePersonalProfile } from './profileValidation.js';

test('validatePersonalProfile accepts valid personal info and trims name', () => {
  const res = validatePersonalProfile({
    name: '  Suvik Sarker  ',
    theme: 'dark',
    selectedPlannerDay: 'Wed',
    illnessMode: 'none',
  });
  assert.equal(res.valid, true);
  assert.equal(res.sanitized.name, 'Suvik Sarker');
  assert.equal(res.sanitized.theme, 'dark');
  assert.equal(res.sanitized.selectedPlannerDay, 'Wed');
  assert.equal(res.sanitized.illnessMode, 'none');
});

test('validatePersonalProfile rejects blank or single-character names', () => {
  const emptyRes = validatePersonalProfile({
    name: '   ',
    theme: 'dark',
    selectedPlannerDay: 'Mon',
    illnessMode: 'none',
  });
  assert.equal(emptyRes.valid, false);
  assert.match(emptyRes.errors.name, /between 2 and 80/i);

  const shortRes = validatePersonalProfile({
    name: 'A',
    theme: 'light',
    selectedPlannerDay: 'Fri',
    illnessMode: 'fever',
  });
  assert.equal(shortRes.valid, false);
  assert.ok(shortRes.errorMessage);
});

test('validateHealthProfile accepts valid metric and imperial inputs', () => {
  const metricRes = validateHealthProfile(
    {
      age: 29,
      gender: 'male',
      heightCm: 178,
      weightKg: 76,
      heightUnit: 'cm',
      weightUnit: 'kg',
      jobType: 'desk',
      activityLevel: 'moderate',
      goal: 'recomp',
      healthConditions: ['Diabetes / Blood Sugar'],
      allergies: ['Peanuts', 'Shellfish'],
    },
    { age: '29', heightCm: '178', weightDisplay: '76' }
  );
  assert.equal(metricRes.valid, true);
  assert.equal(metricRes.sanitized.biometrics.heightCm, 178);
  assert.equal(metricRes.sanitized.biometrics.weightKg, 76);
  assert.deepEqual(metricRes.sanitized.healthConditions, ['Diabetes / Blood Sugar']);
  assert.deepEqual(metricRes.sanitized.allergies, ['Peanuts', 'Shellfish']);

  const impRes = validateHealthProfile(
    {
      age: 34,
      gender: 'female',
      heightUnit: 'ft',
      weightUnit: 'lb',
      jobType: 'standing',
      activityLevel: 'very',
      goal: 'lose',
      healthConditions: [],
      allergies: [],
    },
    { age: '34', feet: '5', inches: '7', weightDisplay: '150' }
  );
  assert.equal(impRes.valid, true);
  assert.equal(impRes.sanitized.biometrics.heightCm, 170.2);
  assert.equal(impRes.sanitized.biometrics.weightKg, 68);
});

test('validateHealthProfile rejects out-of-range age, height, and weight', () => {
  const badAge = validateHealthProfile(
    {
      age: 10,
      gender: 'male',
      heightCm: 175,
      weightKg: 70,
      heightUnit: 'cm',
      weightUnit: 'kg',
      jobType: 'desk',
      activityLevel: 'moderate',
      goal: 'maintain',
    },
    { age: '10', heightCm: '175', weightDisplay: '70' }
  );
  assert.equal(badAge.valid, false);
  assert.match(badAge.errors.age, /13 and 100/);

  const badHeightWeight = validateHealthProfile(
    {
      age: 25,
      gender: 'female',
      heightUnit: 'cm',
      weightUnit: 'kg',
      jobType: 'desk',
      activityLevel: 'light',
      goal: 'gain',
    },
    { age: '25', heightCm: '80', weightDisplay: '20' }
  );
  assert.equal(badHeightWeight.valid, false);
  assert.match(badHeightWeight.errors.height, /100 cm and 240 cm/);
  assert.match(badHeightWeight.errors.weight, /30 kg and 250 kg/);
});
