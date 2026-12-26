const token = document.documentElement.dataset.posthogToken ?? import.meta.env.PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = document.documentElement.dataset.posthogHost ?? import.meta.env.PUBLIC_POSTHOG_HOST;

if (!token || !host) {
  if (import.meta.env.DEV) console.warn('PostHog is off. Set PUBLIC_POSTHOG_PROJECT_TOKEN and PUBLIC_POSTHOG_HOST to configure it.');
} else if (location.hostname === 'janakan.xyz' && navigator.doNotTrack !== '1') {
  // Keep the analytics bundle out of the galaxy's initial render and off preview hosts.
  void import('posthog-js').then(({ default: posthog }) => {
    posthog.init(token, {
      api_host: host,
      defaults: '2026-08-30',
      cookieless_mode: 'always',
      person_profiles: 'never',
      capture_pageview: true,
      capture_pageleave: true,
      capture_performance: { web_vitals: true },
      autocapture: { dom_event_allowlist: ['click'], element_allowlist: ['button', 'a'] },
      mask_all_text: true,
      mask_all_element_attributes: true,
      mask_personal_data_properties: true,
      disable_session_recording: true,
      disable_surveys: true,
      enable_heatmaps: false,
      advanced_disable_flags: true,
    });
  }).catch(() => console.warn('PostHog could not load.'));
}
