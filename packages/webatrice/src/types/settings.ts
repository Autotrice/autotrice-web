import { DEFAULT_PLAYMAT_SETTINGS, type PlaymatSettings } from './playmats';

export class Setting {
  user: string;
  version?: number;
  // Override map for keyboard shortcuts. Keys are ActionId strings (kept loose here to
  // avoid coupling this types module to the shortcuts module). Absent = use defaults.
  shortcuts?: Record<string, string[]>;
  replayFastForwardSpeed?: number;
  replaySkipEmptySections?: boolean;

  autoConnect: boolean;
  startupTab: StartupTab;
  startupServer: string;
  startupRoom: string;
  showStartupTips: boolean;

  notifyAboutMissingFeatures: boolean;

  language: string;

  clearDebugLogOnClose: boolean;

  themeMode: ThemeMode;
  themeName: ThemeName;
  /** How strongly the neon themes glow; the other themes ignore it. */
  neonGlow: NeonGlow;
  playmatSettings: PlaymatSettings;

  showShortcutsInMenus: boolean;

  zoneBackgrounds: ZoneBackgrounds;

  bumpSetsWithCardsInDeckToTop: boolean;

  displayCardNames: boolean;
  autoRotateSidewaysLayoutCards: boolean;
  scaleCards: boolean;
  roundCardCorners: boolean;
  disableSeasonalEffects: boolean;
  maxFontSizeForCards: number;

  verticalCardOverlapPercent: number;
  cardViewInitialRowsMax: number;
  cardViewExpandedRowsMax: number;

  cardCounterColorA: string;
  cardCounterColorB: string;
  cardCounterColorC: string;
  cardCounterColorD: string;
  cardCounterColorE: string;
  cardCounterColorF: string;

  horizontalHand: boolean;
  leftJustifiedHand: boolean;
  /** The mulligan size chosen last time; the next mulligan prompt starts from it (desktop parity). */
  startingHandSize: number;
  /** The hand sort last chosen; it is applied again when a game is joined or the page is reloaded. */
  handSortKey?: 'name' | 'maintype' | 'manacost' | null;
  /** The phase-stop mask last set (bit n = phase n); re-sent to the server when a game is joined. */
  phaseStopsMask?: number | null;

  invertVerticalCoordinate: boolean;
  /** Place battlefield cards anywhere instead of on the grid; positions are shared with every player. */
  battlefieldFreeform: boolean;
  minPlayersForMultiColumnLayout: number;

  doubleClickToPlay: boolean;
  clickPlaysAllSelected: boolean;
  playToStack: boolean;
  doNotDeleteArrowsInSubPhases: boolean;
  closeEmptyCardView: boolean;
  focusCardViewSearchBar: boolean;
  annotateTokens: boolean;
  showDragSelectionCount: boolean;
  autoTargetOnCast: boolean;
  /** Pay a cast or activation's cost automatically; off keeps every payment behind the cost dialogs. */
  payCostsAutomatically: boolean;
  /** Whether the cost panel suggests lands to tap for you ('ask') or hides auto-tap ('off'). */
  autoTapMode: AutoTapMode;
  /** How a card's pop-out (the radial menu) opens by hand; choices are asked on the card in every mode. */
  radialActivationMode: RadialActivationMode;
  showTotalSelectionCount: boolean;
  keepGameChatFocus: boolean;

  tapAnimation: boolean;
  arrowDrawAnimation: boolean;
  lifeCounterAnimations: boolean;
  battlefieldFlash: boolean;
  zoneChangeAnimation: boolean;
  combatAnimation: boolean;
  stackAnimation: boolean;
  screenAnimation: boolean;
  designationAnimation: boolean;
  animationsChosen: boolean;

  openDeckInNewTab: boolean;
  commanderSpellbookIntegration: CommanderSpellbookIntegration;

  replayRewindBufferingMs: number;

  notificationsEnabled: boolean;
  spectatorNotificationsEnabled: boolean;
  buddyConnectNotificationsEnabled: boolean;
  playBadge: PlayBadgeMode;

  chatMention: boolean;
  chatMentionColor: string;
  chatMentionForeground: boolean;
  chatMentionCompleter: boolean;
  chatHighlightWords: string;
  chatHighlightColor: string;
  chatHighlightForeground: boolean;
  ignoreUnregisteredUsers: boolean;
  ignoreUnregisteredUserMessages: boolean;
  ignoreNonBuddyUserMessages: boolean;
  ignoreAllPrivateMessages: boolean;
  showMessagePopups: boolean;
  showMentionPopups: boolean;
  roomHistory: boolean;
  useGameTime: boolean;

  messageMacros: readonly string[];

  soundEnabled: boolean;
  soundTheme: string;
  masterVolume: number;
  /** Imported sound files by sound name, stored as data URLs. */
  customSoundTheme: Record<string, string>;
}

export const APP_USER = '*app';

export type ZoneBackgroundZone = 'hand' | 'stack' | 'table' | 'playerInfo';

export interface ZoneBackground {
  cardName: string;
  cardProviderId: string;
  params: { marginPctL: number; marginPctR: number; verticalOffset: number; zoom: number };
}

export type ZoneBackgrounds = Readonly<Partial<Record<ZoneBackgroundZone, ZoneBackground>>>;

export enum ThemeMode {
  System = 'system',
  Light = 'light',
  Dark = 'dark',
}

/** The glow strength of the neon themes, set on <html data-neon-glow> while one of them is active. */
export enum NeonGlow {
  Off = 'off',
  Subtle = 'subtle',
  Medium = 'medium',
  Strong = 'strong',
}

export enum ThemeName {
  Midnight = 'midnight',
  Graphite = 'graphite',
  Carbon = 'carbon',
  Browser = 'browser',
  Crimson = 'crimson',
  Rose = 'rose',
  Ember = 'ember',
  Amber = 'amber',
  Gold = 'gold',
  Forest = 'forest',
  Emerald = 'emerald',
  Mint = 'mint',
  Teal = 'teal',
  Cyan = 'cyan',
  Ocean = 'ocean',
  Navy = 'navy',
  Sky = 'sky',
  Amethyst = 'amethyst',
  Lavender = 'lavender',
  Sakura = 'sakura',
  Coffee = 'coffee',
  Sand = 'sand',
  Slate = 'slate',
  Stone = 'stone',
  Grey = 'grey',
  HighContrast = 'high-contrast',
  Pastel = 'pastel',
  Jewel = 'jewel',
  Muted = 'muted',
  WarmNeutral = 'warm-neutral',
  CoolNeutral = 'cool-neutral',
  Sepia = 'sepia',
  Synthwave = 'synthwave',
  Solarized = 'solarized',
  Monochrome = 'monochrome',
  Cyberpunk = 'cyberpunk',
  Vaporwave = 'vaporwave',
  Outrun = 'outrun',
  Acid = 'acid',
  Electric = 'electric',
  HotPink = 'hot-pink',
  Ultraviolet = 'ultraviolet',
  ManaWhite = 'mana-white',
  ManaBlue = 'mana-blue',
  ManaBlack = 'mana-black',
  ManaRed = 'mana-red',
  ManaGreen = 'mana-green',
}

/** The themes whose palettes are written out in styles/tokens.css (and so paint before any script runs). */
export type StaticThemeName = ThemeName.Midnight | ThemeName.Graphite | ThemeName.Carbon;

export const STATIC_THEME_NAMES: readonly StaticThemeName[] = [
  ThemeName.Midnight,
  ThemeName.Graphite,
  ThemeName.Carbon,
];

/** The preset themes derived from a few seed colours at runtime (services/theme/presets.ts). */
export type PresetThemeName = Exclude<ThemeName, StaticThemeName | ThemeName.Browser>;

export const PRESET_THEME_NAMES: readonly PresetThemeName[] = Object.values(ThemeName).filter(
  (name): name is PresetThemeName =>
    name !== ThemeName.Browser && !(STATIC_THEME_NAMES as readonly ThemeName[]).includes(name),
);

export enum StartupTab {
  Server = 'server',
  ServerRoom = 'serverRoom',
  DeckStorage = 'deckStorage',
  Replays = 'replays',
}

export enum PlayBadgeMode {
  Mentions = 'mentions',
  All = 'all',
}

export type AutoTapMode = 'ask' | 'off';

export const AUTO_TAP_MODES: readonly AutoTapMode[] = ['ask', 'off'];

export const DEFAULT_AUTO_TAP_MODE: AutoTapMode = 'ask';

export function isAutoTapMode(value: unknown): value is AutoTapMode {
  return (AUTO_TAP_MODES as readonly unknown[]).includes(value);
}

/**
 * How the card pop-out (radial menu) opens (#686, #711). The mode only controls how the player opens it by hand:
 * mana and tap-ability choices are asked in it whatever the mode.
 */
export type RadialActivationMode = 'leftClick' | 'rightDrag' | 'middleDrag' | 'off';

/** Every mode, in the order the Settings select lists them. */
export const RADIAL_ACTIVATION_MODES: readonly RadialActivationMode[] = ['leftClick', 'rightDrag', 'middleDrag', 'off'];

export const DEFAULT_RADIAL_ACTIVATION_MODE: RadialActivationMode = 'leftClick';

export function isRadialActivationMode(value: unknown): value is RadialActivationMode {
  return (RADIAL_ACTIVATION_MODES as readonly unknown[]).includes(value);
}

export enum CommanderSpellbookIntegration {
  Disabled = 'disabled',
  Enabled = 'enabled',
  Automatic = 'automatic',
  Unprompted = 'unprompted',
}

export type Preferences = Omit<Setting, 'user' | 'version' | 'shortcuts'>;
export type PreferenceKey = keyof Preferences;

type KeysOfType<T, V> = { [K in keyof T]: T[K] extends V ? K : never }[keyof T];
export type BooleanPreferenceKey = KeysOfType<Preferences, boolean>;
export type NumberPreferenceKey = KeysOfType<Preferences, number>;
export type StringPreferenceKey = KeysOfType<Preferences, string>;

export const DEFAULT_SOUND_THEME = 'Default';
export const DEFAULT_CHAT_COLOR = 'A6120D';

export const CARD_COUNTER_COLOR_KEYS = [
  'cardCounterColorA',
  'cardCounterColorB',
  'cardCounterColorC',
  'cardCounterColorD',
  'cardCounterColorE',
  'cardCounterColorF',
] as const;

export const PREFERENCE_DEFAULTS: Readonly<Preferences> = Object.freeze({
  autoConnect: false,
  playmatSettings: DEFAULT_PLAYMAT_SETTINGS,
  startupTab: StartupTab.Server,
  startupServer: '',
  startupRoom: '',
  showStartupTips: true,

  notifyAboutMissingFeatures: true,

  language: '',

  clearDebugLogOnClose: false,

  themeMode: ThemeMode.System,
  themeName: ThemeName.Graphite,
  neonGlow: NeonGlow.Medium,

  showShortcutsInMenus: true,

  zoneBackgrounds: Object.freeze({}),

  bumpSetsWithCardsInDeckToTop: true,

  displayCardNames: true,
  autoRotateSidewaysLayoutCards: true,
  scaleCards: true,
  roundCardCorners: true,
  disableSeasonalEffects: false,
  maxFontSizeForCards: 12,

  verticalCardOverlapPercent: 33,
  cardViewInitialRowsMax: 14,
  cardViewExpandedRowsMax: 20,

  cardCounterColorA: 'FF6969',
  cardCounterColorB: 'FFFF69',
  cardCounterColorC: '69FF69',
  cardCounterColorD: '69FFFF',
  cardCounterColorE: '6969FF',
  cardCounterColorF: 'FF69FF',

  horizontalHand: true,
  leftJustifiedHand: false,
  startingHandSize: 7,
  handSortKey: null,
  phaseStopsMask: null,

  invertVerticalCoordinate: false,
  battlefieldFreeform: false,
  minPlayersForMultiColumnLayout: 4,

  doubleClickToPlay: true,
  clickPlaysAllSelected: true,
  playToStack: true,
  doNotDeleteArrowsInSubPhases: true,
  closeEmptyCardView: true,
  focusCardViewSearchBar: true,
  annotateTokens: false,
  showDragSelectionCount: true,
  autoTargetOnCast: true,
  payCostsAutomatically: true,
  autoTapMode: DEFAULT_AUTO_TAP_MODE,
  radialActivationMode: DEFAULT_RADIAL_ACTIVATION_MODE,
  showTotalSelectionCount: true,
  keepGameChatFocus: false,

  tapAnimation: true,
  arrowDrawAnimation: true,
  lifeCounterAnimations: true,
  battlefieldFlash: true,
  zoneChangeAnimation: true,
  combatAnimation: true,
  stackAnimation: true,
  screenAnimation: true,
  designationAnimation: true,
  animationsChosen: false,

  openDeckInNewTab: false,
  commanderSpellbookIntegration: CommanderSpellbookIntegration.Unprompted,

  replayRewindBufferingMs: 200,

  notificationsEnabled: true,
  spectatorNotificationsEnabled: false,
  buddyConnectNotificationsEnabled: true,
  playBadge: PlayBadgeMode.Mentions,

  chatMention: true,
  chatMentionColor: DEFAULT_CHAT_COLOR,
  chatMentionForeground: true,
  chatMentionCompleter: true,
  chatHighlightWords: '',
  chatHighlightColor: DEFAULT_CHAT_COLOR,
  chatHighlightForeground: true,
  ignoreUnregisteredUsers: false,
  ignoreUnregisteredUserMessages: false,
  ignoreNonBuddyUserMessages: false,
  ignoreAllPrivateMessages: false,
  showMessagePopups: true,
  showMentionPopups: true,
  roomHistory: true,
  useGameTime: false,

  messageMacros: Object.freeze([]),

  soundEnabled: false,
  soundTheme: DEFAULT_SOUND_THEME,
  masterVolume: 50,
  customSoundTheme: Object.freeze({}),
});

export const SETTINGS_VERSION = 11;
