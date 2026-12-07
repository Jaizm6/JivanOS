/**
 * One-time startup localStorage migration from legacy `omniplan_*`, `omnilife_*`,
 * `omnilifeos_*`, and `omni_*` keys to `jivanos_*` keys.
 *
 * Executed synchronously on module load before App/singletons initialize so
 * existing users retain all saved tasks, habits, medications, quotes, themes,
 * audio preferences, and sync settings without data loss.
 */

const MIGRATION_DONE_KEY = 'jivanos_storage_migrated_v1';

const EXACT_KEY_MAP: Record<string, string> = {
  omniplan_state_v1: 'jivanos_state_v1',
  omniplan_theme: 'jivanos_theme',
  omniplan_theme_style: 'jivanos_theme_style',
  omniplan_accent_tone: 'jivanos_accent_tone',
  omniplan_welcome_shown: 'jivanos_welcome_shown',
  omniplan_user_explicit_login: 'jivanos_user_explicit_login',
  omniplan_haptics_enabled: 'jivanos_haptics_enabled',
  omniplan_audio_volume: 'jivanos_audio_volume',
  omniplan_alarm_tone: 'jivanos_alarm_tone',
  omniplan_completion_sound: 'jivanos_completion_sound',
  omniplan_event_sounds: 'jivanos_event_sounds',
  omniplan_alarm_popup_style_v2: 'jivanos_alarm_popup_style_v2',
  omniplan_alarm_snooze_options: 'jivanos_alarm_snooze_options',
  omniplan_alarm_stack_expand: 'jivanos_alarm_stack_expand',
  omniplan_notif_popup_style: 'jivanos_notif_popup_style',
  omnilife_user_custom_quotes_v5: 'jivanos_user_custom_quotes_v5',
  omnilife_edited_quotes_v5: 'jivanos_edited_quotes_v5',
  omnilife_deleted_quote_ids_v5: 'jivanos_deleted_quote_ids_v5',
  omnilife_favorite_quotes: 'jivanos_favorite_quotes',
  omnilife_task_workflow_stages: 'jivanos_task_workflow_stages',
  omnilifeos_task_smart_sort: 'jivanos_task_smart_sort',
  omni_active_sessions: 'jivanos_active_sessions',
  omni_active_session: 'jivanos_active_session',
  omni_ai_provider: 'jivanos_ai_provider',
  omni_ai_model: 'jivanos_ai_model',
  omni_ai_base_url: 'jivanos_ai_base_url',
  omni_timezone: 'jivanos_timezone',
  omni_timeline_use_ampm: 'jivanos_timeline_use_ampm',
  omni_timeline_color_mode: 'jivanos_timeline_color_mode',
  omni_quote_reminder_enabled: 'jivanos_quote_reminder_enabled',
  omni_quote_reminder_morning: 'jivanos_quote_reminder_morning',
  omni_quote_reminder_evening: 'jivanos_quote_reminder_evening',
  omni_quote_reminder_last_fired: 'jivanos_quote_reminder_last_fired',
  omni_quote_pair_offset: 'jivanos_quote_pair_offset',
  omni_focused_quote_id: 'jivanos_focused_quote_id',
  omni_pip_theme: 'jivanos_pip_theme',
  omni_pip_mode: 'jivanos_pip_mode',
  omni_quick_water: 'jivanos_quick_water',
  omni_quick_sleep: 'jivanos_quick_sleep',
  omni_quick_exercise: 'jivanos_quick_exercise',
  omni_visual_palette_mode: 'jivanos_visual_palette_mode',
  omni_date_strip_shape: 'jivanos_date_strip_shape',
  omni_date_strip_geo_shape: 'jivanos_date_strip_geo_shape',
  omni_date_strip_theme: 'jivanos_date_strip_theme',
};

const PREFIX_MAP: Array<[string, string]> = [
  ['omniplan_state_v1_', 'jivanos_state_v1_'],
  ['omniplan_sound_toggle_', 'jivanos_sound_toggle_'],
  ['omni_custom_', 'jivanos_custom_'],
  ['omni_date_strip_', 'jivanos_date_strip_'],
];

const OBSOLETE_KEYS = ['omnilife_quotes_v3', 'omnilife_quotes_v2', 'omnilife_quotes'];

export function migrateLegacyStorageKeys(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }

  try {
    if (localStorage.getItem(MIGRATION_DONE_KEY) === '1') {
      return;
    }

    const existingKeys = Object.keys(localStorage);

    for (const oldKey of existingKeys) {
      let newKey: string | undefined = EXACT_KEY_MAP[oldKey];

      if (!newKey) {
        for (const [oldPrefix, newPrefix] of PREFIX_MAP) {
          if (oldKey.startsWith(oldPrefix)) {
            newKey = `${newPrefix}${oldKey.slice(oldPrefix.length)}`;
            break;
          }
        }
      }

      if (newKey) {
        const legacyVal = localStorage.getItem(oldKey);
        if (legacyVal !== null && localStorage.getItem(newKey) === null) {
          localStorage.setItem(newKey, legacyVal);
        }
        localStorage.removeItem(oldKey);
      }
    }

    for (const obsoleteKey of OBSOLETE_KEYS) {
      if (localStorage.getItem(obsoleteKey) !== null) {
        localStorage.removeItem(obsoleteKey);
      }
    }

    localStorage.setItem(MIGRATION_DONE_KEY, '1');
  } catch {
    // Never block app boot if storage access is restricted
  }
}

migrateLegacyStorageKeys();
