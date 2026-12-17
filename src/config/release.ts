/**
 * Release & public launch configuration for WanderDesk (Chapter I — itch.io launch).
 */
export const RELEASE_CONFIG = {
  /**
   * When true, finishing Chapter I shows the Sanxingdui Completion Postcard & locked roadmap
   * preview instead of transitioning into unfinished Act 2 placeholder stages.
   */
  act1PublicRelease: true,
  /**
   * Update this to your actual itch.io project URL before publishing the final build.
   */
  itchPageUrl: 'https://itch.io/',
  /** Display version shown in the panel and postcard footer. */
  versionLabel: 'v0.1.0 · Chapter I',
} as const;

export const ONBOARDING_SEEN_KEY = 'pj_onboarding_done_v1';
export const ACT1_COMPLETED_KEY = 'pj_act1_completed_v1';
