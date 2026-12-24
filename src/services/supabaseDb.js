import { supabase } from '../supabaseClient.js';
import {
  deriveInitials,
  isHealthProfileCompleted,
  mapChatRowToState,
  mapChatSessionRowToState,
  mapFoodLogRowToState,
  mapFoodLogToRow,
  mapHealthProfileToRow,
  mapHealthRowToState,
  mapMealPlanItemsToRows,
  mapMealPlanRowsToState,
  mapNotifPrefsRowToState,
  mapNotifPrefsToRow,
  mapNotificationRowToState,
  mapTargetsRowToState,
  mapTargetsToRow,
  mapUserProfileToRow,
} from '../utils/dbMappers.js';
import { calculateNutritionPlan } from '../utils/nutrition.js';
import { resolveRealTimePlannerDay } from '../utils/dateTime.js';
import {
  isMissingChatSessionsSchemaError,
  MAX_CLOUD_CHAT_SESSIONS,
} from '../utils/chatSessions.js';

function assertNoError(error, context) {
  if (!error) return;
  const code = error.code ? ` (${error.code})` : '';
  throw new Error(`${context}: ${error.message || 'Database request failed'}${code}`);
}

/**
 * Loads all user-specific workspace records from Supabase after authentication.
 * Automatically seeds missing 1:1 records for newly created users.
 */
export async function fetchUserWorkspace(user, defaults) {
  const userId = user.id;
  const fallbackName = (
    user.user_metadata?.full_name ||
    user.email?.split('@')[0] ||
    defaults.profile.name ||
    'Member'
  ).trim();
  const fallbackEmail = user.email || defaults.profile.email;

  const [
    profileRes,
    healthRes,
    targetsRes,
    planRes,
    foodLogsRes,
    prefsRes,
    notifsRes,
  ] = await Promise.all([
    supabase.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('user_health_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('nutrition_targets').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('meal_plans').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('food_logs')
      .select('*')
      .eq('user_id', userId)
      .order('logged_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase.from('notification_preferences').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  assertNoError(profileRes.error, 'Failed to load user profile');
  assertNoError(healthRes.error, 'Failed to load health profile');
  assertNoError(targetsRes.error, 'Failed to load nutrition targets');
  assertNoError(planRes.error, 'Failed to load meal plan');
  assertNoError(foodLogsRes.error, 'Failed to load food logs');
  assertNoError(prefsRes.error, 'Failed to load notification preferences');
  assertNoError(notifsRes.error, 'Failed to load notifications');

  // 1. User Profile
  let profileRow = profileRes.data;
  if (!profileRow) {
    const initialProfileState = {
      ...defaults,
      profile: {
        ...defaults.profile,
        name: fallbackName,
        email: fallbackEmail,
        avatarInitials: deriveInitials(fallbackName),
      },
    };
    const { data, error } = await supabase
      .from('user_profiles')
      .upsert(mapUserProfileToRow(userId, initialProfileState), { onConflict: 'user_id' })
      .select()
      .single();
    assertNoError(error, 'Failed to initialize user profile');
    profileRow = data;
  }

  // 2. Health Profile (do NOT auto-seed default biometrics before user submits Profile Setup)
  const healthRow = healthRes.data;
  const hasSavedHealthProfile = isHealthProfileCompleted(healthRow);
  const healthState = hasSavedHealthProfile
    ? mapHealthRowToState(healthRow)
    : {
        biometrics: defaults.profile.biometrics,
        healthConditions: defaults.profile.healthConditions,
        allergies: defaults.profile.allergies,
      };

  // 3. Nutrition Targets (only initialize in DB once user has a saved health profile)
  let targetsRow = targetsRes.data;
  if (!targetsRow && hasSavedHealthProfile) {
    const computedTargets = calculateNutritionPlan(
      healthState.biometrics,
      healthState.healthConditions
    );
    const { data, error } = await supabase
      .from('nutrition_targets')
      .upsert(mapTargetsToRow(userId, computedTargets), { onConflict: 'user_id' })
      .select()
      .single();
    assertNoError(error, 'Failed to initialize nutrition targets');
    targetsRow = data;
  }

  // 4. Meal Plan + 28 Meal Plan Items
  let planRow = planRes.data;
  let planItemRows = [];
  if (!planRow) {
    const seededPlan = await upsertMealPlanAndItems(userId, defaults.mealPlan);
    planRow = {
      id: seededPlan.id,
      adapted_for_illness: seededPlan.adaptedForIllness,
      wellness_summary: seededPlan.wellnessSummary,
      generated_at: seededPlan.generatedAt,
    };
    const { data: seededItems, error: itemsErr } = await supabase
      .from('meal_plan_items')
      .select('*')
      .eq('meal_plan_id', planRow.id);
    assertNoError(itemsErr, 'Failed to read initialized meal plan items');
    planItemRows = seededItems || [];
  } else {
    const { data: items, error: itemsErr } = await supabase
      .from('meal_plan_items')
      .select('*')
      .eq('meal_plan_id', planRow.id);
    assertNoError(itemsErr, 'Failed to load meal plan items');
    planItemRows = items || [];

    if (planItemRows.length === 0) {
      await upsertMealPlanItemsOnly(userId, planRow.id, defaults.mealPlan.days);
      const { data: refetchedItems, error: refetchErr } = await supabase
        .from('meal_plan_items')
        .select('*')
        .eq('meal_plan_id', planRow.id);
      assertNoError(refetchErr, 'Failed to reload meal plan items');
      planItemRows = refetchedItems || [];
    }
  }

  // 5. Notification Preferences
  let prefsRow = prefsRes.data;
  if (!prefsRow) {
    const { data, error } = await supabase
      .from('notification_preferences')
      .upsert(mapNotifPrefsToRow(userId, defaults.notificationPrefs), { onConflict: 'user_id' })
      .select()
      .single();
    assertNoError(error, 'Failed to initialize notification preferences');
    prefsRow = data;
  }

  // 6. Welcome Notification (only if user has zero notifications yet)
  let notifRows = notifsRes.data || [];
  if (notifRows.length === 0) {
    const welcomeNotif = await insertNotification(userId, {
      title: `Welcome to NutriSense, ${profileRow.name.split(' ')[0]}`,
      message: 'Your nutrition profile, adaptive weekly plan, and food log workspace are synced.',
      category: 'Account',
      timeLabel: 'Just now',
    });
    notifRows = [welcomeNotif];
  } else {
    notifRows = notifRows.map(mapNotificationRowToState);
  }

  // 7. AI Copilot sessions & messages are lazy-loaded on demand (never seed junk welcome rows into DB)
  const mealPlan = mapMealPlanRowsToState(planRow, planItemRows);

  return {
    hasSavedHealthProfile,
    theme: profileRow.theme === 'light' ? 'light' : 'dark',
    selectedPlannerDay: resolveRealTimePlannerDay(profileRow.selected_planner_day),
    storedPlannerDay: profileRow.selected_planner_day || '',
    chartRangeDays: profileRow.chart_range_days === 30 ? 30 : 7,
    profile: {
      id: userId,
      name: profileRow.name || fallbackName,
      email: profileRow.email || fallbackEmail,
      avatarInitials: profileRow.avatar_initials || deriveInitials(profileRow.name || fallbackName),
      avatarUrl: typeof profileRow.avatar_url === 'string' ? profileRow.avatar_url : '',
      illnessMode: profileRow.illness_mode || 'none',
      biometrics: healthState.biometrics,
      healthConditions: healthState.healthConditions,
      allergies: healthState.allergies,
    },
    nutritionTargets: targetsRow ? mapTargetsRowToState(targetsRow) : defaults.nutritionTargets,
    mealPlan,
    foodLogs: (foodLogsRes.data || []).map(mapFoodLogRowToState),
    notificationPrefs: mapNotifPrefsRowToState(prefsRow),
    notifications: notifRows,
    chatHistory: defaults.chatHistory,
  };
}

function isMissingAvatarColumnError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('avatar_url') && (msg.includes('column') || msg.includes('schema cache')))
  );
}

export async function updateUserProfileFields(userId, fields) {
  const { data, error } = await supabase
    .from('user_profiles')
    .update(fields)
    .eq('user_id', userId)
    .select()
    .single();
  assertNoError(error, 'Failed to update profile settings');
  return data;
}

export async function uploadUserAvatarToStorage(
  userId,
  blob,
  { mimeType = 'image/webp', extension = 'webp' } = {}
) {
  if (!userId || !blob) {
    return { ok: false, publicUrl: '', error: 'Missing user or avatar file.' };
  }
  const safeExt = extension === 'jpg' ? 'jpg' : 'webp';
  const filePath = `${userId}/avatar.${safeExt}`;
  try {
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, blob, {
        upsert: true,
        contentType: mimeType || 'image/webp',
        cacheControl: '3600',
      });
    if (uploadError) {
      return { ok: false, publicUrl: '', error: uploadError.message || 'Storage upload failed' };
    }
    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
    const basePublicUrl = urlData?.publicUrl || '';
    if (!basePublicUrl) {
      return { ok: false, publicUrl: '', error: 'Could not resolve public avatar URL.' };
    }
    return {
      ok: true,
      publicUrl: `${basePublicUrl}?t=${Date.now()}`,
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      publicUrl: '',
      error: err?.message || 'Storage upload unavailable',
    };
  }
}

export async function removeUserAvatarFromStorage(userId) {
  if (!userId) return;
  try {
    await supabase.storage
      .from('avatars')
      .remove([`${userId}/avatar.webp`, `${userId}/avatar.jpg`, `${userId}/avatar.png`]);
  } catch {
    // Non-fatal if bucket is not provisioned yet or objects do not exist
  }
}

export async function updateUserAvatarUrl(userId, avatarUrl) {
  const { data, error } = await supabase
    .from('user_profiles')
    .update({
      avatar_url: typeof avatarUrl === 'string' ? avatarUrl : '',
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .select()
    .single();

  if (error) {
    if (isMissingAvatarColumnError(error)) {
      return { ok: false, columnMissing: true, data: null, error: error.message };
    }
    assertNoError(error, 'Failed to save profile picture');
  }

  return { ok: true, columnMissing: false, data, error: '' };
}

export async function upsertProfileHealthAndTargets(userId, state) {
  const profileRow = mapUserProfileToRow(userId, state);
  let profileRes = await supabase
    .from('user_profiles')
    .upsert(profileRow, { onConflict: 'user_id' });

  // Safe fallback if migration 004_user_profile_avatar.sql has not been executed yet
  if (profileRes.error && isMissingAvatarColumnError(profileRes.error)) {
    const { avatar_url: _omit, ...legacyProfileRow } = profileRow;
    profileRes = await supabase
      .from('user_profiles')
      .upsert(legacyProfileRow, { onConflict: 'user_id' });
  }

  const [healthRes, targetsRes] = await Promise.all([
    supabase
      .from('user_health_profiles')
      .upsert(mapHealthProfileToRow(userId, state.profile), { onConflict: 'user_id' }),
    supabase
      .from('nutrition_targets')
      .upsert(mapTargetsToRow(userId, state.nutritionTargets), { onConflict: 'user_id' }),
  ]);

  assertNoError(profileRes.error, 'Failed to save user profile');
  assertNoError(healthRes.error, 'Failed to save health profile');
  assertNoError(targetsRes.error, 'Failed to save nutrition targets');
}

async function upsertMealPlanItemsOnly(userId, mealPlanId, daysObj) {
  const itemRows = mapMealPlanItemsToRows(userId, mealPlanId, daysObj);
  if (itemRows.length === 0) return;
  const { error } = await supabase
    .from('meal_plan_items')
    .upsert(itemRows, { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
  assertNoError(error, 'Failed to save meal plan items');
}

export async function upsertMealPlanAndItems(userId, mealPlan) {
  const { data: planRow, error: planErr } = await supabase
    .from('meal_plans')
    .upsert(
      {
        user_id: userId,
        adapted_for_illness: mealPlan.adaptedForIllness || 'none',
        wellness_summary: mealPlan.wellnessSummary || '',
        generated_at: mealPlan.generatedAt || new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    .select()
    .single();

  assertNoError(planErr, 'Failed to save meal plan');
  await upsertMealPlanItemsOnly(userId, planRow.id, mealPlan.days);
  return { ...mealPlan, id: planRow.id };
}

export async function upsertMealPlanDayItems(userId, mealPlanId, dayOfWeek, dayMeals, generatedAt) {
  const daysSubset = { [dayOfWeek]: dayMeals };
  const itemRows = mapMealPlanItemsToRows(userId, mealPlanId, daysSubset);
  const [planRes, itemsRes] = await Promise.all([
    supabase
      .from('meal_plans')
      .update({ generated_at: generatedAt || new Date().toISOString() })
      .eq('id', mealPlanId)
      .eq('user_id', userId),
    supabase
      .from('meal_plan_items')
      .upsert(itemRows, { onConflict: 'meal_plan_id,day_of_week,meal_slot' }),
  ]);
  assertNoError(planRes.error, 'Failed to update meal plan timestamp');
  assertNoError(itemsRes.error, 'Failed to save day meal items');
}

export async function upsertSingleMealPlanItem(userId, mealPlanId, dayOfWeek, slot, meal) {
  const rows = mapMealPlanItemsToRows(userId, mealPlanId, {
    [dayOfWeek]: { [slot]: meal },
  });
  if (rows.length === 0) return;
  const { error } = await supabase
    .from('meal_plan_items')
    .upsert(rows[0], { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
  assertNoError(error, 'Failed to swap meal item');
}

export async function insertFoodLog(userId, entry) {
  const payload = mapFoodLogToRow(userId, entry);
  const { data, error } = await supabase
    .from('food_logs')
    .insert(payload)
    .select()
    .single();
  assertNoError(error, 'Failed to log food entry');
  return mapFoodLogRowToState(data);
}

export async function deleteFoodLogRow(userId, logId) {
  const { error } = await supabase
    .from('food_logs')
    .delete()
    .eq('id', logId)
    .eq('user_id', userId);
  assertNoError(error, 'Failed to delete food log entry');
}

export async function upsertNotificationPrefs(userId, prefs) {
  const { error } = await supabase
    .from('notification_preferences')
    .upsert(mapNotifPrefsToRow(userId, prefs), { onConflict: 'user_id' });
  assertNoError(error, 'Failed to save notification preferences');
}

export async function insertNotification(userId, item) {
  const { data, error } = await supabase
    .from('notifications')
    .insert({
      user_id: userId,
      title: item.title,
      message: item.message,
      category: item.category || 'System',
      time_label: item.timeLabel || 'Just now',
      is_read: Boolean(item.read),
    })
    .select()
    .single();
  assertNoError(error, 'Failed to save notification');
  return mapNotificationRowToState(data);
}

export async function markAllNotificationsReadRows(userId) {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  assertNoError(error, 'Failed to mark notifications as read');
}

export async function deleteNotificationRow(userId, id) {
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('user_id', userId)
    .eq('id', id);
  assertNoError(error, 'Failed to delete notification');
}

export async function clearNotificationRows(userId) {
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('user_id', userId);
  assertNoError(error, 'Failed to clear notifications');
}

export async function fetchChatSessions(userId, limit = MAX_CLOUD_CHAT_SESSIONS) {
  if (!userId) return { ok: false, schemaMissing: false, sessions: [] };
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || MAX_CLOUD_CHAT_SESSIONS));
  try {
    const { data, error } = await supabase
      .from('ai_chat_sessions')
      .select('id, title, created_at, updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      if (isMissingChatSessionsSchemaError(error)) {
        return { ok: false, schemaMissing: true, sessions: [], error: error.message };
      }
      return { ok: false, schemaMissing: false, sessions: [], error: error.message };
    }

    return {
      ok: true,
      schemaMissing: false,
      sessions: (data || []).map(mapChatSessionRowToState),
    };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      sessions: [],
      error: err?.message || 'Unable to load chat sessions',
    };
  }
}

export async function createChatSessionRow(userId, title = 'New Chat') {
  if (!userId) return { ok: false, schemaMissing: false, session: null };
  const nowIso = new Date().toISOString();
  try {
    const { data, error } = await supabase
      .from('ai_chat_sessions')
      .insert({
        user_id: userId,
        title: String(title || 'New Chat').trim().slice(0, 80) || 'New Chat',
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('id, title, created_at, updated_at')
      .single();

    if (error) {
      if (isMissingChatSessionsSchemaError(error)) {
        return { ok: false, schemaMissing: true, session: null, error: error.message };
      }
      return { ok: false, schemaMissing: false, session: null, error: error.message };
    }

    return {
      ok: true,
      schemaMissing: false,
      session: mapChatSessionRowToState(data),
    };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      session: null,
      error: err?.message || 'Unable to create chat session',
    };
  }
}

export async function fetchChatSessionMessages(userId, sessionId) {
  if (!userId || !sessionId) return { ok: false, schemaMissing: false, messages: [] };
  try {
    const { data, error } = await supabase
      .from('ai_chat_messages')
      .select('id, session_id, role, message_text, time_label, created_at')
      .eq('user_id', userId)
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true });

    if (error) {
      if (isMissingChatSessionsSchemaError(error)) {
        return { ok: false, schemaMissing: true, messages: [], error: error.message };
      }
      return { ok: false, schemaMissing: false, messages: [], error: error.message };
    }

    return {
      ok: true,
      schemaMissing: false,
      messages: (data || []).map(mapChatRowToState),
    };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      messages: [],
      error: err?.message || 'Unable to load session messages',
    };
  }
}

export async function insertChatMessage(userId, msg, sessionId = null) {
  const payload = {
    user_id: userId,
    role: msg.role === 'user' ? 'user' : 'assistant',
    message_text: msg.text,
    time_label: msg.timeLabel || 'Now',
    ...(sessionId ? { session_id: sessionId } : {}),
  };
  const { data, error } = await supabase
    .from('ai_chat_messages')
    .insert(payload)
    .select()
    .single();
  assertNoError(error, 'Failed to save chat message');
  return mapChatRowToState(data);
}

export async function insertChatMessageInSession(userId, sessionId, msg) {
  if (!userId || !sessionId || !msg?.text) {
    return { ok: false, schemaMissing: false, message: null };
  }
  try {
    const { data, error } = await supabase
      .from('ai_chat_messages')
      .insert({
        user_id: userId,
        session_id: sessionId,
        role: msg.role === 'user' ? 'user' : 'assistant',
        message_text: msg.text,
        time_label: msg.timeLabel || 'Now',
      })
      .select('id, session_id, role, message_text, time_label, created_at')
      .single();

    if (error) {
      if (isMissingChatSessionsSchemaError(error)) {
        return { ok: false, schemaMissing: true, message: null, error: error.message };
      }
      return { ok: false, schemaMissing: false, message: null, error: error.message };
    }

    return {
      ok: true,
      schemaMissing: false,
      message: mapChatRowToState(data),
    };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      message: null,
      error: err?.message || 'Unable to save chat message',
    };
  }
}

export async function touchChatSessionUpdatedAt(userId, sessionId) {
  if (!userId || !sessionId) return { ok: false, schemaMissing: false };
  try {
    const { error } = await supabase
      .from('ai_chat_sessions')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', sessionId)
      .eq('user_id', userId);

    if (error) {
      return {
        ok: false,
        schemaMissing: isMissingChatSessionsSchemaError(error),
        error: error.message,
      };
    }
    return { ok: true, schemaMissing: false };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      error: err?.message || 'Unable to update session timestamp',
    };
  }
}

export async function renameChatSessionRow(userId, sessionId, title) {
  if (!userId || !sessionId) return { ok: false, schemaMissing: false, session: null };
  const cleanTitle = String(title || '').trim().slice(0, 80);
  if (!cleanTitle) return { ok: false, schemaMissing: false, session: null };
  try {
    const { data, error } = await supabase
      .from('ai_chat_sessions')
      .update({ title: cleanTitle })
      .eq('id', sessionId)
      .eq('user_id', userId)
      .select('id, title, created_at, updated_at')
      .single();

    if (error) {
      return {
        ok: false,
        schemaMissing: isMissingChatSessionsSchemaError(error),
        session: null,
        error: error.message,
      };
    }
    return { ok: true, schemaMissing: false, session: mapChatSessionRowToState(data) };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      session: null,
      error: err?.message || 'Unable to rename chat session',
    };
  }
}

export async function deleteChatSessionRow(userId, sessionId) {
  if (!userId || !sessionId) return { ok: false, schemaMissing: false };
  try {
    const { error } = await supabase
      .from('ai_chat_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('user_id', userId);

    if (error) {
      return {
        ok: false,
        schemaMissing: isMissingChatSessionsSchemaError(error),
        error: error.message,
      };
    }
    return { ok: true, schemaMissing: false };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      error: err?.message || 'Unable to delete chat session',
    };
  }
}

export async function clearAllChatSessionRows(userId) {
  if (!userId) return { ok: false, schemaMissing: false };
  try {
    const { error: sessErr } = await supabase
      .from('ai_chat_sessions')
      .delete()
      .eq('user_id', userId);

    if (sessErr && isMissingChatSessionsSchemaError(sessErr)) {
      return { ok: false, schemaMissing: true, error: sessErr.message };
    }

    // Also clear any orphaned legacy messages owned by this user
    await supabase.from('ai_chat_messages').delete().eq('user_id', userId);

    if (sessErr) {
      return { ok: false, schemaMissing: false, error: sessErr.message };
    }
    return { ok: true, schemaMissing: false };
  } catch (err) {
    return {
      ok: false,
      schemaMissing: isMissingChatSessionsSchemaError(err),
      error: err?.message || 'Unable to clear chat sessions',
    };
  }
}

export async function clearChatMessageRows(userId) {
  const { error } = await supabase
    .from('ai_chat_messages')
    .delete()
    .eq('user_id', userId);
  assertNoError(error, 'Failed to clear chat history');
}

// =============================================================================
// Personal MCP Access Keys (Browser Web Crypto SHA-256 -> public.mcp_api_keys)
// =============================================================================

function isMissingMcpTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('mcp_api_keys') &&
      (msg.includes('does not exist') || msg.includes('could not find the table') || msg.includes('schema cache')))
  );
}

async function generateBrowserMcpSecret() {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues || !crypto.subtle) {
    throw new Error('Secure Web Crypto API is required to generate MCP tokens.');
  }
  const bytes = new Uint8Array(24); // 192 bits entropy -> 48 hex chars
  crypto.getRandomValues(bytes);
  const randomHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const rawToken = `ns_mcp_${randomHex}`;
  const keyPrefix = `${rawToken.slice(0, 12)}...${rawToken.slice(-4)}`;

  const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
  const tokenHash = Array.from(new Uint8Array(digestBuf), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');

  return { rawToken, keyPrefix, tokenHash };
}

export async function listUserMcpApiKeys(userId) {
  if (!userId) return { ok: true, tableMissing: false, keys: [] };
  const { data, error } = await supabase
    .from('mcp_api_keys')
    .select(
      'id, label, key_prefix, scopes, is_revoked, expires_at, last_used_at, day_count, total_requests, created_at'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingMcpTableError(error)) {
      return { ok: false, tableMissing: true, keys: [], error: error.message };
    }
    assertNoError(error, 'Failed to load MCP access tokens');
  }

  return {
    ok: true,
    tableMissing: false,
    keys: data || [],
  };
}

export async function createUserMcpApiKey(
  userId,
  { label = 'Personal AI Assistant', expiresInDays = null } = {}
) {
  if (!userId) throw new Error('Sign in with your NutriSense account to generate an MCP token.');
  const cleanLabel = String(label || 'Personal AI Assistant').trim().slice(0, 80) || 'Personal AI Assistant';

  let expiresAt = null;
  const daysNum = Number(expiresInDays);
  if (Number.isFinite(daysNum) && daysNum > 0) {
    expiresAt = new Date(Date.now() + daysNum * 86_400_000).toISOString();
  }

  const { rawToken, keyPrefix, tokenHash } = await generateBrowserMcpSecret();

  const { data, error } = await supabase
    .from('mcp_api_keys')
    .insert({
      user_id: userId,
      label: cleanLabel,
      key_prefix: keyPrefix,
      token_hash: tokenHash,
      scopes: ['read', 'write'],
      expires_at: expiresAt,
    })
    .select(
      'id, label, key_prefix, scopes, is_revoked, expires_at, last_used_at, day_count, total_requests, created_at'
    )
    .single();

  if (error) {
    if (isMissingMcpTableError(error)) {
      return {
        ok: false,
        tableMissing: true,
        error:
          'Table public.mcp_api_keys is not created yet. Run supabase/migrations/005_mcp_auth_and_rate_limit.sql in Supabase SQL Editor.',
      };
    }
    throw new Error(error.message || 'Failed to create MCP token.');
  }

  return {
    ok: true,
    tableMissing: false,
    rawToken,
    record: data,
  };
}

export async function revokeUserMcpApiKey(userId, keyId) {
  const { data, error } = await supabase
    .from('mcp_api_keys')
    .update({ is_revoked: true })
    .eq('id', keyId)
    .eq('user_id', userId)
    .select(
      'id, label, key_prefix, scopes, is_revoked, expires_at, last_used_at, day_count, total_requests, created_at'
    )
    .single();
  assertNoError(error, 'Failed to revoke MCP token');
  return data;
}

export async function deleteUserMcpApiKey(userId, keyId) {
  const { error } = await supabase
    .from('mcp_api_keys')
    .delete()
    .eq('id', keyId)
    .eq('user_id', userId);
  assertNoError(error, 'Failed to delete MCP token');
}
