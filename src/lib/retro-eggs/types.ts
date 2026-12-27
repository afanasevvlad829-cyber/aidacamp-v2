export type EggName = 'pacText' | 'pacSeats' | 'mario' | 'tank' | 'snake' | 'invaders';

export interface TargetMatch {
  el: HTMLElement | null;
  dark?: boolean;
  label?: string;
}

export interface EngineTargets {
  pacText?: () => TargetMatch;
  pacSeats?: () => TargetMatch;
  mario?: () => TargetMatch;
  tank?: () => TargetMatch;
  snake?: () => TargetMatch;
  invaders?: () => TargetMatch;
}

export interface SceneRule {
  /** Unique identifier used for per-scene frequency capping (e.g. "home:mario"). */
  id: string;
  egg: EggName;
  /** CSS selector observed by IntersectionObserver for auto-triggering. */
  observe: string;
  /** Dwell time in ms while >= ratio is visible (default 1800). */
  delayMs?: number;
  /** Minimum visible intersection ratio (default 0.35). */
  ratio?: number;
  /** Skip on viewports narrower than desktopMinWidth (default false). */
  desktopOnly?: boolean;
}

export interface FrequencyConfig {
  /** Site-scoped storage key (localStorage with fallback). */
  storageKey: string;
  /** Max auto-triggered easter eggs per single visit/session. */
  maxPerSession: number;
  /** Max auto-triggered easter eggs per rolling 24 hours. */
  maxPerDay: number;
  /** Max auto-triggered easter eggs per rolling windowDays. */
  maxPerWindow: number;
  /** Rolling window size in days for maxPerWindow. */
  windowDays: number;
  /** Minimum pause between any two auto-triggered easter eggs (ms). */
  minCooldownMs: number;
  /** Minimum pause before repeating the exact same sceneId (days). */
  sceneCooldownDays: number;
  /** Inactivity gap that starts a new visit/session (ms). */
  sessionIdleResetMs: number;
  /** Number of unique scenes seen before the closing finale may show. */
  finaleAfterUnique: number;
  /** Minimum pause before showing the closing finale again (days). */
  finaleCooldownDays: number;
}

export interface CounterEvent {
  id: string;
  egg: EggName;
  ts: number;
}

export interface CounterState {
  v: 1;
  total: number;
  events: CounterEvent[];
  scenes: Record<string, number>;
  sessionId: string;
  sessionCount: number;
  sessionLastTs: number;
  lastRunTs: number;
  finaleLastTs: number;
  finaleCount: number;
}

export type BlockReason =
  | 'ok'
  | 'scene_cooldown'
  | 'session_cap'
  | 'min_cooldown'
  | 'day_cap'
  | 'window_cap';

export interface CounterDecision {
  allowed: boolean;
  reason: BlockReason;
  retryAfterMs: number;
}

export interface CounterSnapshot {
  total: number;
  uniqueScenes: number;
  sessionCount: number;
  maxPerSession: number;
  dayCount: number;
  maxPerDay: number;
  windowCount: number;
  maxPerWindow: number;
  windowDays: number;
  lastRunTs: number;
  nextAllowedAt: number;
  finaleCount: number;
  finaleLastTs: number;
  scenes: Record<string, number>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface EngineUI {
  fx: HTMLElement;
  statusEl: HTMLElement | null;
  soundCb: HTMLInputElement | null;
  finaleEl: HTMLElement | null;
  targets: EngineTargets;
  desktopMinWidth?: number;
}

export interface EngineModule {
  initEngine(ui: EngineUI): void;
  runEgg(name: EggName, opts?: { auto?: boolean }): Promise<void>;
  runTour(order: EggName[]): Promise<void>;
  resetAll(): void;
  showFinale(): void;
  hideFinale(): void;
}

export interface RetroEggsConfig {
  /** Short site identifier (e.g. "site-a", "site-b"). */
  siteId: string;
  /** Optional partial overrides for frequency caps. */
  frequency?: Partial<FrequencyConfig>;
  /** Auto-trigger rules for the current page. */
  scenes: SceneRule[];
  /** Site-specific element resolvers (keeps engine 100% site-agnostic). */
  targets: EngineTargets;
  /** Scene order for the manual "show all" tour in test mode. */
  tourOrder: EggName[];
  /** Desktop breakpoint in px (default 640). */
  desktopMinWidth?: number;
  /** sessionStorage flag set when user interacts with a form input. */
  formInteractedKey?: string;
  /** DOM nodes owned by the host adapter. */
  elements: {
    fx: HTMLElement;
    statusEl: HTMLElement | null;
    soundCb: HTMLInputElement | null;
    finaleEl: HTMLElement | null;
  };
  /** Lazy dynamic loader for engine + sprites (0 KB on initial paint). */
  loadEngine: () => Promise<EngineModule>;
  /** Optional analytics callback (Yandex.Metrika, GA, etc.). */
  onEvent?: (name: string, payload?: Record<string, unknown>) => void;
  /** Optional custom finale handler (called after engine.showFinale()). */
  onFinale?: () => void;
}

export interface RetroEggsHandle {
  isTestMode: boolean;
  isDisabled: boolean;
  run(name: EggName, opts?: { auto?: boolean }): Promise<void>;
  runTour(): Promise<void>;
  stop(): void;
  getStats(): CounterSnapshot;
  formatStats(): string;
  resetCounter(): void;
  destroy(): void;
}
