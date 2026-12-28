import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Calligraph } from "calligraph";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import QRCodeStyling from "qr-code-styling";
import { createUISFX } from "uisfx";
import { installKeyboardNavigation, isEditingText } from "./lib/keyboard-navigation.js";
import "@fontsource-variable/lora/wght.css";
import "@fontsource-variable/fredoka/wght.css";
import {
  Backspace,
  ArrowsLeftRight,
  Refresh,
  EditPencil,
  ArrowLeft,
  ArrowRight,
  ChartLineUp,
  CalendarIcon,
  Cloud,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  Check,
  DownloadSimple,
  ForkKnife,
  GearSix,
  Gauge,
  Heart,
  ImageSquare,
  IconContext,
  LockKey,
  MoonStars,
  PersonSimpleRun,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  SignOut,
  ShieldCheck,
  Trash,
  Translate,
  UploadSimple,
  Users,
  Warning,
  WechatLogo,
  X,
} from "./icons.jsx";
import {
  addMonths,
  calendarCells,
  formatKg,
  formatWeight,
  gramsToUnit,
  isMonthAfter,
  maximumWeightInput,
  normalizeWeightUnit,
  parseDateKey,
  recordsWithDeltas,
  startOfMonth,
  toDateKey,
  unitToGrams,
  weightUnitSymbol,
} from "./lib/calendar.js";
import { makeMarkdownExport } from "./lib/markdown.js";
import {
  browserLanguage,
  DEFAULT_LANGUAGE,
  formatLocaleDate,
  formatLocaleMonth,
  LANGUAGES,
  normalizeLanguage,
  tFor,
} from "./lib/i18n.js";
import {
  applySwipeDeletion,
  nextWeightInputValue,
  swipeDeleteCount as calculateSwipeDeleteCount,
} from "./lib/weight-input.js";
import AdminOverview from "./AdminOverview.jsx";
import AdminAnalytics from "./AdminAnalytics.jsx";
import AdminVisits, { AdminUserModal } from "./AdminVisits.jsx";
import { BehaviorTracking } from "./lib/behavior-tracking.jsx";

const THEMES = [
  { id: "rose", labelKey: "themeRose", color: "#f6d8df", accent: "#b94468" },
  { id: "mint", labelKey: "themeMint", color: "#dff1e7", accent: "#34785f" },
  { id: "sky", labelKey: "themeSky", color: "#dcecf5", accent: "#3b7396" },
  { id: "lilac", labelKey: "themeLilac", color: "#e9e1f5", accent: "#725991" },
  { id: "peach", labelKey: "themePeach", color: "#f4e2d6", accent: "#985b3d" },
];

const FONT_STYLES = [
  { id: "system", name: "SF Pro", labelKey: "fontSansLabel", adminLabel: "SF Pro" },
  { id: "serif", name: "Lora", labelKey: "fontSerifLabel", adminLabel: "Lora" },
  { id: "handwriting", name: "Fredoka", labelKey: "fontRoundedLabel", adminLabel: "Fredoka" },
  { id: "humanist", name: "Optima", labelKey: "fontHumanistLabel", adminLabel: "Optima" },
  { id: "cute", name: "Fredoka Medium", labelKey: "fontCuteLabel", adminLabel: "Fredoka Medium" },
  { id: "light", name: "Avenir Next", labelKey: "fontLightLabel", adminLabel: "Avenir Next" },
];

const ICON_CONTEXT_BY_FONT = {
  regular: { strokeWidth: 2 },
  handwriting: { strokeWidth: 3 },
  humanist: { strokeWidth: 1.5 },
  cute: { strokeWidth: 2 },
  light: { strokeWidth: 1.75 },
};

function iconContextForFont(fontStyle) {
  return ICON_CONTEXT_BY_FONT[fontStyle] || ICON_CONTEXT_BY_FONT.regular;
}

const WEIGHT_UNITS = [
  { id: "kg", labelKey: "unitKg", hintKey: "unitKgHint" },
  { id: "jin", labelKey: "unitJin", hintKey: "unitJinHint" },
  { id: "lb", labelKey: "unitLb", hintKey: "unitLbHint" },
  { id: "st", labelKey: "unitSt", hintKey: "unitStHint" },
];

const I18nContext = createContext({
  language: DEFAULT_LANGUAGE,
  setLanguage: () => undefined,
  t: (key, values) => tFor(DEFAULT_LANGUAGE, key, values),
});

function useI18n() {
  return useContext(I18nContext);
}

const SETTINGS_PAGE_ACTIVE = { opacity: 1, x: 0 };
const SETTINGS_PAGE_ENTER = { opacity: 0, x: 22 };
const SETTINGS_PAGE_RETURN_ENTER = { opacity: 0, x: -22 };
const SETTINGS_PAGE_EXIT_BACK = { opacity: 0, x: 22 };
const SETTINGS_PAGE_EXIT_FORWARD = { opacity: 0, x: -18 };
const SETTINGS_PAGE_TRANSITION = { duration: 0.24, ease: [0.22, 1, 0.36, 1] };
const SETTINGS_HISTORY_KEY = "weightCalendarSettingsView";
const SETTINGS_HISTORY_VIEWS = new Set(["settings", "ai", "sync", "donation", "about", "appearance"]);
const DEFAULT_PASSCODE_LENGTH = 4;
const PASSCODE_LENGTHS = [4, 6];
const LOCAL_DATA_KEY = "weight-calendar:local-data:v1";
const AI_REPORT_CACHE_PREFIX = "weight-calendar:ai-report:v1:";
const AI_REPORT_PLAN_DAYS = 84;
const MIN_TARGET_WEIGHT_GRAMS = 40_000;
const MIN_UNSAVED_TARGET_SEED_GRAMS = 60_000; // Preserve the existing initial slider value.
const MAX_TARGET_WEIGHT_GRAMS = 300_000;
const ABOUT_POSITION_REVEAL_INTERVAL_MS = 24;
const ABOUT_POSITION_REVEAL_DELAY_MS = 120;
const APP_ICON_PREFERENCE_PREFIX = "weight-calendar:app-icon:v1:";
const SETTINGS_SEEN_PREFIX = "weight-calendar:settings-seen:v1:";
const SYNC_TIP_HANDLED_PREFIX = "weight-calendar:sync-tip-handled:v1:";
const HOME_TIP_DISMISSED_PREFIX = "weight-calendar:home-tip-dismissed:v1:";
const MAX_CUSTOM_ICON_FILE_BYTES = 15 * 1024 * 1024;
const APP_ICON_CHOICES = [
  { id: "classic", labelKey: "iconClassic", src: "/app-icon.webp" },
  { id: "monochrome", labelKey: "iconMonochrome", src: "/app-icons/monochrome.webp" },
];

function settingsHistoryView(state = window.history.state) {
  const view = state?.[SETTINGS_HISTORY_KEY];
  return SETTINGS_HISTORY_VIEWS.has(view) ? view : null;
}

function pushSettingsHistoryView(view) {
  const currentState = window.history.state;
  const nextState = currentState && typeof currentState === "object" ? { ...currentState } : {};
  window.history.pushState({ ...nextState, [SETTINGS_HISTORY_KEY]: view }, "", window.location.href);
}

const uiSfx = createUISFX({
  pack: "zen",
  volume: 0.65,
  preferences: { key: "weight-calendar:sound" },
});

function playSfx(cue, options) {
  try {
    return uiSfx.play(cue, options);
  } catch {
    return null;
  }
}

function useInterfaceSounds() {
  useEffect(() => {
    const unlock = () => {
      void uiSfx.unlock();
    };
    const playControlSound = (event) => {
      const control = event.target instanceof Element ? event.target.closest("button") : null;
      if (control && !control.disabled) playSfx(control.dataset.sfx || "press");

      const summary = event.target instanceof Element ? event.target.closest("summary") : null;
      if (summary) playSfx(summary.parentElement?.open ? "collapse" : "expand");
    };

    document.addEventListener("pointerdown", unlock, true);
    document.addEventListener("keydown", unlock, true);
    document.addEventListener("click", playControlSound);
    return () => {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
      document.removeEventListener("click", playControlSound);
    };
  }, []);
}

function useNumericKeyboard({ value, onChange, disabled = false, onEnter, maxLength = 6, allowButtonActivation = false }) {
  useEffect(() => {
    if (disabled) return undefined;
    const handleKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || isEditingText(event.target)) return;
      const active = document.activeElement;
      if (event.key === "Enter" && allowButtonActivation && active?.matches("button")) return;
      if (event.key === "Enter" && (active?.matches('[role="dialog"]') || active?.closest('.pin-keypad'))) {
        event.preventDefault();
        if (!event.repeat && value.length === maxLength) {
          if (onEnter) onEnter();
          else onChange(value);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [disabled, maxLength, onChange, onEnter, value, allowButtonActivation]);
}

function localPreferenceKey(prefix, userId) {
  return `${prefix}${userId || "anonymous"}`;
}

function readLocalFlag(prefix, userId) {
  try {
    return window.localStorage.getItem(localPreferenceKey(prefix, userId)) === "1";
  } catch {
    return false;
  }
}

function writeLocalFlag(prefix, userId) {
  try {
    window.localStorage.setItem(localPreferenceKey(prefix, userId), "1");
  } catch {
    // The flag is only a convenience; the core experience still works without storage.
  }
}

function loadAppIconPreference(userId) {
  try {
    const raw = window.localStorage.getItem(localPreferenceKey(APP_ICON_PREFERENCE_PREFIX, userId));
    if (!raw) return { id: "classic" };
    const parsed = JSON.parse(raw);
    if (parsed?.id === "none") return { id: "none" };
    if (parsed?.id === "custom" && typeof parsed.src === "string" && parsed.src.startsWith("data:image/")) return parsed;
    if (APP_ICON_CHOICES.some((item) => item.id === parsed?.id)) return { id: parsed.id };
  } catch {
    // Fall through to the classic icon.
  }
  return { id: "classic" };
}

function saveAppIconPreference(userId, preference) {
  try {
    window.localStorage.setItem(
      localPreferenceKey(APP_ICON_PREFERENCE_PREFIX, userId),
      JSON.stringify(preference),
    );
    return true;
  } catch {
    return false;
  }
}

function appIconSource(preference) {
  if (preference?.id === "none") return null;
  if (preference?.id === "custom") return preference.src;
  return APP_ICON_CHOICES.find((item) => item.id === preference?.id)?.src || "/app-icon.webp";
}

function AppIcon({ className = "", source = "/app-icon.webp" }) {
  if (!source) return null;
  return <img className={className} src={source} alt="" aria-hidden="true" draggable="false" />;
}

function InteractiveAppIcon({ source }) {
  const { t } = useI18n();
  const [motionMode, setMotionMode] = useState("idle");
  const replayFrameRef = useRef(null);

  useEffect(() => {
    return () => window.cancelAnimationFrame(replayFrameRef.current);
  }, []);

  if (!source) return null;

  const replayMotion = () => {
    window.cancelAnimationFrame(replayFrameRef.current);
    setMotionMode("idle");
    replayFrameRef.current = window.requestAnimationFrame(() => {
      replayFrameRef.current = window.requestAnimationFrame(() => setMotionMode("bounce"));
    });
  };

  return (
    <button
      className="app-brand-icon-button"
      type="button"
      aria-label={t("replayIcon")}
      title={t("replayIconHint")}
      onClick={replayMotion}
    >
      <AppIcon className={`app-brand-icon app-brand-icon--${motionMode}`} source={source} />
    </button>
  );
}

function limitCharacters(value, maximum) {
  return Array.from(value).slice(0, maximum).join("");
}

async function api(path, options = {}) {
  const language = normalizeLanguage(document.documentElement.lang || DEFAULT_LANGUAGE);
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Accept-Language": language,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const type = response.headers.get("content-type") || "";
  const payload = type.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(payload?.message || tFor(language, "requestFailed"));
    error.code = payload?.code;
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.select();
  const copied = document.execCommand("copy");
  textArea.remove();
  if (!copied) throw new Error(tFor(document.documentElement.lang, "copyFailed"));
}

function createLocalUserId() {
  if (window.crypto?.randomUUID) return `local-${window.crypto.randomUUID()}`;
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeRecords(records) {
  if (!Array.isArray(records)) return [];
  const recordMap = new Map();
  records.forEach((record) => {
    if (!record || typeof record !== "object") return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(record.date))) return;
    const weightGrams = Number(record.weightGrams);
    if (!Number.isInteger(weightGrams) || weightGrams < 100 || weightGrams > 999000) return;
    recordMap.set(record.date, {
      date: record.date,
      weightGrams,
      updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
    });
  });
  return [...recordMap.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function dataWithInitialFromRecords(data) {
  const records = sanitizeRecords(data.records);
  const firstRecord = records[0];
  return {
    ...data,
    account: {
      ...data.account,
      initialWeightGrams: firstRecord?.weightGrams || null,
      initialDate: firstRecord?.date || null,
    },
    records,
  };
}

function makeLocalData() {
  const createdAt = new Date().toISOString();
  return {
    account: {
      userId: createLocalUserId(),
      syncEnabled: false,
      displayName: null,
      theme: "rose",
      fontStyle: "system",
      soundEnabled: true,
      language: browserLanguage(),
      unit: "kg",
      heightCm: null,
      bodyFatPercent: null,
      targetWeightGrams: null,
      targetBodyFatPercent: null,
      aiReport: null,
      phoneLast4Required: false,
      initialWeightGrams: null,
      initialDate: null,
      createdAt,
    },
    records: [],
  };
}

function normalizeCalendarData(data, { syncEnabled } = {}) {
  const fallback = makeLocalData();
  const account = data && typeof data === "object" && data.account && typeof data.account === "object"
    ? data.account
    : {};
  const normalizedSyncEnabled = typeof syncEnabled === "boolean"
    ? syncEnabled
    : account.syncEnabled !== false;
  return dataWithInitialFromRecords({
    account: {
      ...fallback.account,
      ...account,
      userId: typeof account.userId === "string" && account.userId ? account.userId : fallback.account.userId,
      syncEnabled: normalizedSyncEnabled,
      theme: THEMES.some((item) => item.id === account.theme) ? account.theme : fallback.account.theme,
      fontStyle: FONT_STYLES.some((item) => item.id === account.fontStyle) ? account.fontStyle : fallback.account.fontStyle,
      language: normalizeLanguage(account.language || fallback.account.language),
      unit: normalizeWeightUnit(account.unit || fallback.account.unit),
      soundEnabled: account.soundEnabled !== false,
      phoneLast4Required: Boolean(account.phoneLast4Required),
    },
    records: data?.records,
  });
}

function loadLocalData() {
  try {
    const raw = window.localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) return null;
    return normalizeCalendarData(JSON.parse(raw), { syncEnabled: false });
  } catch {
    return null;
  }
}

function saveLocalData(data) {
  try {
    window.localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(normalizeCalendarData(data, { syncEnabled: false })));
  } catch {
    // Local storage may be unavailable or full; the in-memory calendar still works for this session.
  }
}

let localStateQueue = Promise.resolve();

function reportLocalState(data) {
  const normalized = normalizeCalendarData(data, { syncEnabled: false });
  const clientUid = normalized.account.userId;
  localStateQueue = localStateQueue
    .catch(() => undefined)
    .then(() => api("/api/local/state", {
      method: "POST",
      body: JSON.stringify({ clientUid, clientData: normalized }),
    }))
    .catch(() => undefined);
  return localStateQueue;
}

function clearLocalData() {
  try {
    window.localStorage.removeItem(LOCAL_DATA_KEY);
  } catch {
    // Ignore storage cleanup failures.
  }
}

function cacheAiReport(account, report) {
  if (!account?.userId || !report) return;
  try {
    window.localStorage.setItem(`${AI_REPORT_CACHE_PREFIX}${account.userId}`, JSON.stringify(report));
  } catch {
    // Ignore report cache failures.
  }
}

function loadCachedAiReport(account) {
  if (!account?.userId) return null;
  try {
    const raw = window.localStorage.getItem(`${AI_REPORT_CACHE_PREFIX}${account.userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function calendarDataWithCachedReport(data) {
  const cachedReport = loadCachedAiReport(data.account);
  if (!cachedReport && !data.account.aiReport) return data;
  const aiReport = data.account.aiReport || cachedReport;
  if (data.account.aiReport) cacheAiReport(data.account, data.account.aiReport);
  return { ...data, account: { ...data.account, aiReport } };
}

function latestRecordTime(data) {
  const records = sanitizeRecords(data?.records);
  const latestRecord = records.reduce((latest, record) => {
    const parsedTime = Date.parse(record.updatedAt || record.date);
    const time = Number.isFinite(parsedTime) ? parsedTime : Date.parse(record.date);
    if (!latest || time > latest.time) return { time, record };
    return latest;
  }, null);
  return latestRecord?.record?.updatedAt || latestRecord?.record?.date || data?.account?.createdAt || "";
}

function buildAiInputSignature(data, fields = {}) {
  const account = data.account || {};
  const records = sanitizeRecords(data.records).map((record) => [record.date, record.weightGrams, record.updatedAt || ""]);
  const serialized = JSON.stringify({
    records,
    heightCm: fields.heightCm ?? account.heightCm ?? null,
    bodyFatPercent: fields.bodyFatPercent ?? account.bodyFatPercent ?? null,
    targetWeightGrams: fields.targetWeightGrams ?? account.targetWeightGrams ?? null,
    targetBodyFatPercent: fields.targetBodyFatPercent ?? account.targetBodyFatPercent ?? null,
    language: account.language || DEFAULT_LANGUAGE,
  });
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `ai-v1-${(hash >>> 0).toString(16).padStart(8, "0")}-${serialized.length}`;
}

function createAiReport(result, inputSignature) {
  return {
    analysis: result.analysis,
    goal: result.goal || null,
    heightCm: result.heightCm,
    bodyFatPercent: result.bodyFatPercent,
    inputSignature: result.inputSignature || inputSignature,
    generatedAt: result.generatedAt || new Date().toISOString(),
    remainingAnalysesToday: Number.isInteger(result.remainingAnalysesToday)
      ? result.remainingAnalysesToday
      : undefined,
  };
}

function aiLimitReachedToday(report) {
  if (report?.remainingAnalysesToday !== 0 || !report.generatedAt) return false;
  const dateKey = (value) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
  return dateKey(report.generatedAt) === dateKey(Date.now());
}

function makeDemoData() {
  const weights = [61000, 59900, 59700, 59400, 59100, 58400, 58100, 58000, 57300, 60000, 59800, 59700, 59600, 59500, 59100, 58900];
  const theme = THEMES[Math.floor(Math.random() * THEMES.length)].id;
  const fontStyle = FONT_STYLES[Math.floor(Math.random() * FONT_STYLES.length)].id;
  return {
    account: {
      userId: "demo-calendar",
      syncEnabled: false,
      theme,
      fontStyle,
      soundEnabled: true,
      language: browserLanguage(),
      unit: "kg",
      heightCm: null,
      bodyFatPercent: null,
      targetWeightGrams: null,
      targetBodyFatPercent: null,
      aiReport: null,
      initialWeightGrams: 60000,
      initialDate: "2026-07-01",
      createdAt: "2026-07-01T08:00:00+08:00",
    },
    records: weights.map((weightGrams, index) => ({
      date: `2026-07-${String(index + 1).padStart(2, "0")}`,
      weightGrams,
      updatedAt: "2026-07-16T08:00:00+08:00",
    })),
  };
}

function PasscodeLengthToggle({ length, onChange, disabled = false }) {
  const { t } = useI18n();
  const nextLength = length === 4 ? 6 : 4;
  const label = t("switchPasscodeLength", { count: nextLength });

  return (
    <button
      type="button"
      className="passcode-length-toggle"
      data-sfx="select"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(nextLength)}
    >
      <ArrowsLeftRight aria-hidden="true" />
      <span>{t("passcodeLengthLabel", { count: length })}</span>
    </button>
  );
}

function PasscodeTitle({ id, children, length, onLengthChange, disabled = false, secondaryAction = null }) {
  return (
    <div className="passcode-title-row">
      <h2 id={id}>{children}</h2>
      <div className="passcode-title-actions">
        {length && onLengthChange && (
          <PasscodeLengthToggle length={length} onChange={onLengthChange} disabled={disabled} />
        )}
        {secondaryAction && (
          <button
            type="button"
            className="auth-mode-switch"
            data-sfx="select"
            aria-label={secondaryAction.ariaLabel}
            disabled={disabled}
            onClick={secondaryAction.onClick}
          >
            {secondaryAction.label}
          </button>
        )}
      </div>
    </div>
  );
}

function AccessModeTabs({ mode, onChange, length, onLengthChange, disabled = false }) {
  const { t } = useI18n();
  const tabs = [
    { id: "register", label: t("setPasscodeTab"), ariaLabel: t("switchToRegister") },
    { id: "login", label: t("loginPasscodeTab"), ariaLabel: t("switchToLogin") },
  ];

  return (
    <div className="access-mode-row">
      <div className="access-mode-tabs" role="tablist" aria-label={t("authModeTabsLabel")}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className={mode === tab.id ? "is-active" : ""}
            aria-selected={mode === tab.id}
            aria-label={tab.ariaLabel}
            disabled={disabled}
            data-sfx="select"
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <PasscodeLengthToggle length={length} onChange={onLengthChange} disabled={disabled} />
    </div>
  );
}

function VisibleCodeInput({ value, error = false, label }) {
  return (
    <div className={`visible-code-input ${error ? "has-error" : ""}`} aria-label={label}>
      {Array.from({ length: 4 }, (_, index) => (
        <span key={index} className={index < value.length ? "filled" : ""}>
          {value[index] || ""}
        </span>
      ))}
    </div>
  );
}

function Keypad({ value, onChange, disabled = false, maxLength = 6 }) {
  const { t } = useI18n();
  const push = (digit) => {
    if (!disabled && value.length < maxLength) onChange(`${value}${digit}`);
  };

  return (
    <div className="pin-keypad" role="group" tabIndex={-1} aria-label={t("pinKeypad", { count: maxLength })}>
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
        <button data-sfx="typing" id={`pin-key-${digit}`} key={digit} type="button" onClick={() => push(digit)} disabled={disabled}>
          {digit}
        </button>
      ))}
      <span aria-hidden="true" />
      <button data-sfx="typing" id="pin-key-0" type="button" onClick={() => push(0)} disabled={disabled}>0</button>
      <button
        type="button"
        id="pin-key-delete"
        data-sfx="deselect"
        className="key-icon"
        aria-label={t("deleteDigit")}
        onClick={() => onChange(value.slice(0, -1))}
        disabled={disabled || value.length === 0}
      >
        <Backspace />
      </button>
    </div>
  );
}

function AccessDialogFrame({ children, panelClassName = "", labelledBy }) {
  return (
    <motion.div
      className="modal-layer"
      role="presentation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <motion.section
        className={`auth-panel ${panelClassName}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        initial={{ opacity: 0, y: 28, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 380, damping: 29, mass: 0.8 }}
      >
        {children}
      </motion.section>
    </motion.div>
  );
}

function AccessPanel({ onClose, onSuccess }) {
  const { language, t } = useI18n();
  const [stage, setStage] = useState("enter");
  const [authMode, setAuthMode] = useState("register");
  const [pin, setPin] = useState("");
  const [firstPin, setFirstPin] = useState("");
  const [phoneLast4, setPhoneLast4] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [createdData, setCreatedData] = useState(null);
  const [qrData, setQrData] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [passcodeLength, setPasscodeLength] = useState(DEFAULT_PASSCODE_LENGTH);
  const accountUrl = `${window.location.origin}/`;

  useEffect(() => {
    if (stage !== "created") return undefined;
    let active = true;
    setQrData("");
    const qrCode = new QRCodeStyling({
      width: 220,
      height: 220,
      type: "canvas",
      data: accountUrl,
      image: "/app-icon.webp",
      margin: 12,
      qrOptions: { errorCorrectionLevel: "H" },
      dotsOptions: { color: "#292529", type: "dots", roundSize: false },
      backgroundOptions: { color: "#fffafd" },
      cornersSquareOptions: { color: "#292529", type: "dot" },
      cornersDotOptions: { color: "#292529", type: "dot" },
      imageOptions: {
        crossOrigin: "anonymous",
        hideBackgroundDots: true,
        imageSize: 0.3,
        margin: 5,
      },
    });
    qrCode.getRawData("png")
      .then(async (blob) => {
        if (!(blob instanceof Blob)) throw new Error("QR image was not generated");
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        if (active && typeof dataUrl === "string") setQrData(dataUrl);
      })
      .catch(() => {
        if (active) setError(t("qrFailed"));
      });
    return () => {
      active = false;
    };
  }, [accountUrl, stage, t]);

  const checkPasscodeAvailability = async (candidate) => {
    setBusy(true);
    try {
      const data = await api("/api/accounts/check-passcode", {
        method: "POST",
        body: JSON.stringify({ passcode: candidate }),
      });
      if (!data.available) {
        playSfx("error");
        setError(t("passcodeUsed"));
        setPin("");
        return;
      }
      playSfx("forward");
      setFirstPin(candidate);
      setPin("");
      setStage("confirm");
    } catch (requestError) {
      if (requestError.code === "RATE_LIMITED") {
        playSfx("blocked");
        setError(t("rateLimited"));
      } else {
        playSfx("error");
        setError(requestError.message);
      }
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const submitLogin = async (candidatePasscode, candidatePhoneLast4 = null) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = { passcode: candidatePasscode };
      if (candidatePhoneLast4 !== null) body.phoneLast4 = candidatePhoneLast4;
      const data = await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify(body),
      });
      playSfx("unlock");
      onSuccess(data, candidatePasscode);
    } catch (requestError) {
      if (requestError.code === "PHONE_LAST4_REQUIRED") {
        playSfx("forward");
        setFirstPin(candidatePasscode);
        setPin("");
        setPhoneLast4("");
        setStage("loginPhone");
        return;
      }
      if (requestError.code === "INVALID_PHONE_LAST4") {
        playSfx("error");
        setError(t("phoneLast4Invalid"));
        setPhoneLast4("");
        return;
      }
      if (requestError.code === "INVALID_CREDENTIALS") {
        playSfx("error");
        setError(t("accountNotFound"));
        setPin("");
      } else if (requestError.code === "RATE_LIMITED") {
        playSfx("blocked");
        setError(t("rateLimited"));
        setPin("");
        setPhoneLast4("");
      } else {
        playSfx("error");
        setError(requestError.message);
        setPin("");
        setPhoneLast4("");
      }
    } finally {
      setBusy(false);
    }
  };

  const checkPin = async (candidate) => {
    if (candidate.length !== passcodeLength || busy) return;
    setError("");

    if (stage === "enter" && authMode === "register") {
      await checkPasscodeAvailability(candidate);
      return;
    }

    if (stage === "confirm") {
      if (candidate !== firstPin) {
        playSfx("error");
        setError(t("passcodeMismatch"));
        setPin("");
        return;
      }
      playSfx("forward");
      setPin("");
      setPhoneLast4("");
      setStage("phone");
      return;
    }

    await submitLogin(candidate);
  };

  const checkPhoneLast4 = async (candidate) => {
    if (candidate.length !== 4 || busy) return;
    setError("");

    if (stage === "phone") {
      playSfx("forward");
      setPhoneLast4(candidate);
      setStage("name");
      return;
    }

    if (stage === "loginPhone") {
      await submitLogin(firstPin, candidate);
    }
  };

  const createAccount = async () => {
    if (busy) return;
    if (phoneLast4.length !== 4) {
      setStage("phone");
      setError(t("phoneLast4Required"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/accounts", {
        method: "POST",
        body: JSON.stringify({
          passcode: firstPin,
          phoneLast4,
          displayName: displayName.trim(),
          language,
        }),
      });
      setCreatedData(data);
      playSfx("success");
      setStage("created");
    } catch (requestError) {
      if (requestError.code === "PASSCODE_EXISTS") {
        playSfx("error");
        setFirstPin("");
        setPhoneLast4("");
        setPin("");
        setStage("enter");
        setError(t("passcodeUsed"));
      } else if (requestError.code === "RATE_LIMITED") {
        playSfx("blocked");
        setError(t("rateLimited"));
      } else {
        playSfx("error");
        setError(requestError.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const updatePin = (nextPin) => {
    setPin(nextPin);
    setError("");
    if (nextPin.length === passcodeLength) void checkPin(nextPin);
  };

  const updatePhoneLast4 = (nextPhoneLast4) => {
    setPhoneLast4(nextPhoneLast4);
    setError("");
    if (nextPhoneLast4.length === 4) void checkPhoneLast4(nextPhoneLast4);
  };

  const changePasscodeLength = (nextLength) => {
    setPasscodeLength(nextLength);
    setPin("");
    setFirstPin("");
    setPhoneLast4("");
    setError("");
    if (stage !== "enter") setStage("enter");
  };

  const switchAuthMode = (nextMode) => {
    if (nextMode === authMode) return;
    setAuthMode(nextMode);
    setStage("enter");
    setPin("");
    setFirstPin("");
    setPhoneLast4("");
    setDisplayName("");
    setError("");
  };

  const phoneStage = stage === "phone" || stage === "loginPhone";
  useNumericKeyboard({
    value: phoneStage ? phoneLast4 : pin,
    onChange: phoneStage ? updatePhoneLast4 : updatePin,
    disabled: busy || !["enter", "confirm", "phone", "loginPhone"].includes(stage),
    maxLength: phoneStage ? 4 : passcodeLength,
  });

  if (stage === "created") {
    return (
      <AccessDialogFrame panelClassName="created-panel" labelledBy="created-title">
          <div className="auth-icon success" aria-hidden="true"><Check /></div>
          <h2 id="created-title">{t("accountCreated")}</h2>
          <p className="created-save-hint">{t("accountSaveHint")}</p>

          <div className="qr-card">
            {qrData
              ? <img id="account-qr" src={qrData} alt={t("qrAlt", { url: accountUrl })} />
              : <div className="qr-loading" aria-label={t("qrLoading")} />}
            <small>{accountUrl}</small>
          </div>

          <div className="account-details">
            <div className="account-detail"><span>{t("nickname")}</span><strong>{displayName.trim() || t("notFilled")}</strong></div>
            <div className="account-detail password-detail"><span>{t("passcode")}</span><strong>{firstPin}</strong></div>
            <div className="account-detail phone-detail"><span>{t("phoneLast4")}</span><strong>{phoneLast4}</strong></div>
          </div>
          <div className="auth-message" role={error ? "alert" : "status"}>{error}</div>
          <button data-sfx="complete" id="screenshot-confirm" type="button" className="primary-button screenshot-button" onClick={() => onSuccess(createdData, firstPin)}>
            <Check />{t("screenshotSaved")}
          </button>
      </AccessDialogFrame>
    );
  }

  if (stage === "name") {
    return (
      <AccessDialogFrame labelledBy="name-title">
          <button data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onClose}><X /></button>
          <div className="auth-icon" aria-hidden="true"><Users /></div>
          <h2 id="name-title">{t("yourName")}</h2>
          <label className="name-field">
            <input
              id="display-name"
              type="text"
              value={displayName}
              autoComplete="nickname"
              placeholder={t("nicknamePlaceholder")}
              autoFocus
              aria-label={t("nicknameOptional")}
              onChange={(event) => {
                playSfx("typing");
                setDisplayName(limitCharacters(event.target.value, 10));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  void createAccount();
                }
              }}
            />
          </label>
          <div className="access-actions">
            <button data-sfx="back" type="button" className="secondary-button" onClick={() => {
              setStage("phone");
              setPhoneLast4("");
              setError("");
            }} disabled={busy}>{t("previous")}</button>
            <button
              data-sfx="forward"
              id="confirm-name"
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void createAccount()}
            >{busy ? t("creating") : displayName.trim() ? t("continue") : t("skip")}</button>
          </div>
          {error && <div className="auth-message" role="alert">{error}</div>}
      </AccessDialogFrame>
    );
  }

  if (phoneStage) {
    const loginPhone = stage === "loginPhone";
    return (
      <AccessDialogFrame labelledBy="phone-last4-title">
          <button data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onClose}><X /></button>
          <div className="auth-icon plain" aria-hidden="true"><ShieldCheck /></div>
          <PasscodeTitle id="phone-last4-title">
            {loginPhone ? t("phoneLast4LoginTitle") : t("phoneLast4Title")}
          </PasscodeTitle>
          <p>{loginPhone ? t("phoneLast4LoginHelp") : t("phoneLast4Help")}</p>

          <VisibleCodeInput
            value={phoneLast4}
            error={Boolean(error)}
            label={t("enteredDigits", { count: phoneLast4.length })}
          />
          {(error || busy) && (
            <div className="auth-message" role={error ? "alert" : "status"}>
              {error || (busy ? t("verifying") : "")}
            </div>
          )}
          <Keypad value={phoneLast4} onChange={updatePhoneLast4} disabled={busy} maxLength={4} />
      </AccessDialogFrame>
    );
  }

  return (
    <AccessDialogFrame labelledBy="auth-title">
        <button data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onClose}>
          <X />
        </button>
        <div className="auth-icon plain" aria-hidden="true"><LockKey /></div>
        {stage === "enter" ? (
          <>
            <h2 id="auth-title" className="auth-hidden-title">
              {authMode === "register" ? t("setPasscode") : t("loginTitle")}
            </h2>
            <AccessModeTabs
              mode={authMode}
              onChange={switchAuthMode}
              length={passcodeLength}
              onLengthChange={changePasscodeLength}
              disabled={busy}
            />
          </>
        ) : (
          <PasscodeTitle
            id="auth-title"
            length={passcodeLength}
            onLengthChange={changePasscodeLength}
            disabled={busy}
          >
            {t("confirmPasscode")}
          </PasscodeTitle>
        )}
        {stage === "confirm" && <p>{t("confirmPasscodeHelp")}</p>}

        <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={t("enteredDigits", { count: pin.length })}>
          {Array.from({ length: passcodeLength }, (_, index) => (
            <span key={index} className={index < pin.length ? "filled" : ""} />
          ))}
        </div>
        {(error || busy || stage === "confirm") && (
          <div className="auth-message" role={error ? "alert" : "status"}>
            {error || (busy ? t(stage === "enter" && authMode === "register" ? "checkingPasscode" : "confirming") : t("samePasscode"))}
          </div>
        )}
        <Keypad value={pin} onChange={updatePin} disabled={busy} maxLength={passcodeLength} />
    </AccessDialogFrame>
  );
}

function WeightKeypad({ value, maximum, onChange, replaceOnNextInput, onInputStarted, disabled, decimalPlaces = 2, label }) {
  const { t } = useI18n();
  const push = (key) => {
    const nextValue = nextWeightInputValue(value, key, maximum, replaceOnNextInput, decimalPlaces);
    if (replaceOnNextInput) onInputStarted();
    onChange(nextValue);
  };

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "delete"];
  return (
    <div className="weight-keypad" role="group" tabIndex={-1} aria-label={label || t("weightKeypad")}>
      {keys.map((key) => (
        <button disabled={disabled || (key === "." && decimalPlaces === 0)} data-sfx={key === "delete" ? "deselect" : "typing"} id={`weight-key-${key === "." ? "decimal" : key}`} key={key} type="button" onClick={() => push(key)} aria-label={key === "delete" ? t("deleteDigit") : key}>
          {key === "delete" ? <Backspace /> : key}
        </button>
      ))}
    </div>
  );
}

function WeightSheet({ date, existingGrams, unit, busy, onCancel, onSave, target = false, numeric = null }) {
  const { language, t } = useI18n();
  const normalizedUnit = normalizeWeightUnit(unit);
  const unitSymbol = numeric ? numeric.unit : weightUnitSymbol(normalizedUnit);
  const maximumGrams = target ? MAX_TARGET_WEIGHT_GRAMS : 999000;
  const minimumGrams = target ? MIN_TARGET_WEIGHT_GRAMS : 100;
  const maximum = numeric ? numeric.maximum : maximumWeightInput(normalizedUnit, maximumGrams);
  const initialValue = numeric ? String(numeric.value) : (existingGrams ? formatWeight(existingGrams, normalizedUnit) : "");
  const [value, setValue] = useState(initialValue);
  const [replaceOnNextInput, setReplaceOnNextInput] = useState(Boolean(numeric || existingGrams));
  const [previewDeleteCount, setPreviewDeleteCount] = useState(0);
  const [displayGestureAxis, setDisplayGestureAxis] = useState(null);
  const displayGestureRef = useRef(null);
  const weightValueRef = useRef(null);
  const unitValue = Number(value);
  const isClearing = !target && !numeric && value !== "" && unitValue === 0;
  const weightGrams = unitToGrams(unitValue, normalizedUnit);
  const valid = value !== ""
    && Number.isFinite(unitValue)
    && unitValue <= maximum
    && (numeric ? unitValue >= numeric.minimum : (weightGrams <= maximumGrams && (isClearing || weightGrams >= minimumGrams)));
  const closeFromDrag = (_, info) => {
    if (info.offset.y > 92 || info.velocity.y > 680) {
      playSfx("swipe");
      onCancel();
    } else {
      playSfx("snap");
    }
  };
  const getSwipeDeleteCount = (offsetX, velocityX = 0) => {
    const width = weightValueRef.current?.getBoundingClientRect().width || 0;
    return calculateSwipeDeleteCount(value, offsetX, width, velocityX);
  };
  const previewKeptValue = previewDeleteCount > 0 ? value.slice(0, -previewDeleteCount) : value;
  const previewRemovedValue = previewDeleteCount > 0 ? value.slice(-previewDeleteCount) : "";
  const clearDisplayGesture = () => {
    displayGestureRef.current = null;
    setDisplayGestureAxis(null);
    setPreviewDeleteCount(0);
  };
  const startDisplayGesture = (event) => {
    if (busy || !value || event.button > 0) return;
    displayGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: event.timeStamp || performance.now(),
      velocityX: 0,
      axis: null,
      deleteCount: 0,
    };
    setDisplayGestureAxis(null);
    setPreviewDeleteCount(0);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Older browsers may skip pointer capture; the gesture still works while the pointer stays on the value.
    }
  };
  const updateDisplayGesture = (event) => {
    const gesture = displayGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;

    const offsetX = event.clientX - gesture.startX;
    const offsetY = event.clientY - gesture.startY;
    const absX = Math.abs(offsetX);
    const absY = Math.abs(offsetY);
    const now = event.timeStamp || performance.now();
    const elapsed = Math.max(now - gesture.lastTime, 1);
    gesture.velocityX = ((event.clientX - gesture.lastX) / elapsed) * 1000;
    gesture.lastX = event.clientX;
    gesture.lastTime = now;

    if (!gesture.axis) {
      if (Math.max(absX, absY) < 8) return;
      gesture.axis = absX > absY * 1.15 ? "x" : "y";
      setDisplayGestureAxis(gesture.axis);
      if (gesture.axis === "y") {
        setPreviewDeleteCount(0);
        return;
      }
    }

    if (gesture.axis !== "x") return;
    event.preventDefault();
    event.stopPropagation();
    const nextCount = getSwipeDeleteCount(offsetX, gesture.velocityX);
    gesture.deleteCount = nextCount;
    setPreviewDeleteCount((current) => current === nextCount ? current : nextCount);
  };
  const finishDisplayGesture = (event) => {
    const gesture = displayGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;

    if (gesture.axis === "x") {
      event.preventDefault();
      event.stopPropagation();
    }

    const offsetX = event.clientX - gesture.startX;
    const deleteCount = gesture.axis === "x"
      ? Math.max(gesture.deleteCount, getSwipeDeleteCount(offsetX, gesture.velocityX))
      : 0;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already have ended.
    }
    clearDisplayGesture();
    if (deleteCount === 0) {
      if (gesture.axis === "x" || offsetX < 0) playSfx("snap");
      return;
    }
    setReplaceOnNextInput(false);
    setValue((current) => applySwipeDeletion(current, deleteCount));
    playSfx("deselect");
  };

  return (
    <motion.div
      className="modal-layer align-end"
      role="presentation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <motion.section
        className="weight-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="weight-title"
        initial={{ y: "100%", scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: "105%", scale: 0.985 }}
        transition={{ type: "spring", stiffness: 360, damping: 30, mass: 0.82 }}
        drag={busy || displayGestureAxis === "x" ? false : "y"}
        dragDirectionLock
        dragConstraints={{ top: 0, bottom: 280 }}
        dragElastic={{ top: 0, bottom: 0.24 }}
        dragMomentum={false}
        dragSnapToOrigin
        onDragStart={() => {
          if (displayGestureAxis !== "x") playSfx("drag-start");
        }}
        onDragEnd={(event, info) => {
          closeFromDrag(event, info);
          setDisplayGestureAxis(null);
        }}
      >
        <button disabled={busy} data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onCancel}><X /></button>
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id="weight-title">
          {numeric ? numeric.label : (target ? t("targetWeight") : `${existingGrams ? t("editRecord") : t("record")}: ${formatLocaleDate(date, language, { short: true })}`)}
        </h2>
        <div className="weight-display" aria-live="polite">
          <motion.strong
            ref={weightValueRef}
            className={`weight-value ${previewDeleteCount ? "is-previewing-delete" : ""}`}
            data-gesture-axis={displayGestureAxis || undefined}
            aria-label={t("weightSwipeHint", { value: value || "0", unit: unitSymbol })}
            onPointerDown={startDisplayGesture}
            onPointerMove={updateDisplayGesture}
            onPointerUp={finishDisplayGesture}
            onPointerCancel={clearDisplayGesture}
          >
            <Calligraph
              className="weight-value-calligraph"
              variant="text"
              animation="snappy"
              drift={{ x: 0, y: 18 }}
              trend={1}
              initial
              autoSize={false}
            >{value || "0"}</Calligraph>
            {previewDeleteCount > 0 && (
              <span className="weight-delete-preview" aria-hidden="true">
                <span>{previewKeptValue}</span><mark>{previewRemovedValue}</mark>
              </span>
            )}
          </motion.strong>
          <span className="weight-unit">{unitSymbol}</span>
        </div>
        <WeightKeypad
          disabled={busy}
          value={value}
          maximum={maximum}
          decimalPlaces={numeric ? numeric.decimalPlaces : 2}
          label={numeric?.label}
          onChange={setValue}
          replaceOnNextInput={replaceOnNextInput}
          onInputStarted={() => setReplaceOnNextInput(false)}
        />
        <button
          type="button"
          id="weight-save"
          className="primary-button sheet-save"
          disabled={!valid || busy}
          onClick={() => onSave(numeric ? { numericValue: unitValue } : { date, weightGrams: isClearing ? 0 : weightGrams })}
        >
          {isClearing ? <Trash /> : <Check />}
          {busy ? (isClearing ? t("clearing") : t("saving")) : (isClearing ? t("clearDay") : t(target || numeric ? "save" : "saveWeight"))}
        </button>
      </motion.section>
    </motion.div>
  );
}

function ThemeOptions({ value, onChange }) {
  const { t } = useI18n();
  return (
    <div className="theme-options" aria-label={t("backgroundColor")}>
        {THEMES.map((theme) => (
          <button
            type="button"
            key={theme.id}
            id={`theme-${theme.id}`}
            data-sfx="select"
            aria-label={t(theme.labelKey)}
            aria-pressed={value === theme.id}
            onClick={() => onChange(theme.id)}
          >
            <span className="theme-swatch" style={{ background: theme.color }} />
            <b>{t(theme.labelKey)}</b>
            <AnimatePresence initial={false}>
              {value === theme.id && (
                <motion.span
                  key={`theme-check-${theme.id}`}
                  className="theme-check"
                  initial={{ opacity: 0, scale: 1.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.72 }}
                  transition={{ type: "spring", stiffness: 520, damping: 18, mass: 0.55 }}
                >
                  <Check />
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        ))}
    </div>
  );
}

function FontOptions({ value, unit, onChange }) {
  const { t } = useI18n();
  const unitSymbol = weightUnitSymbol(unit);
  return (
    <div className="font-options" aria-label={t("fontStyle")}>
      {FONT_STYLES.map((font) => (
        <button
          type="button"
          key={font.id}
          id={`font-${font.id}`}
          data-sfx="select"
          data-font={font.id}
          aria-pressed={value === font.id}
          onClick={() => onChange(font.id)}
        >
          <span><b>{font.name}</b><small>{t(font.labelKey)}</small></span>
          <strong>58.6 <small>{unitSymbol}</small></strong>
        </button>
      ))}
    </div>
  );
}

function DeleteAccountDialog({ displayName, busy, onCancel, onDelete, onSuccess }) {
  const { t } = useI18n();
  const [step, setStep] = useState("intro");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [passcodeLength, setPasscodeLength] = useState(DEFAULT_PASSCODE_LENGTH);
  const submittingRef = useRef(false);

  const updatePasscode = (nextPasscode) => {
    setPasscode(nextPasscode);
    setError("");
    if (step === "passcode" && nextPasscode.length === passcodeLength) {
      void confirmDelete(nextPasscode);
    }
  };

  const confirmDelete = async (candidate = passcode) => {
    if (candidate.length !== passcodeLength || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    try {
      await onDelete(candidate);
      setStep("success");
    } catch (requestError) {
      setPasscode("");
      setError(requestError.message);
    } finally {
      submittingRef.current = false;
    }
  };

  useNumericKeyboard({
    value: passcode,
    onChange: updatePasscode,
    disabled: busy || step !== "passcode",
    maxLength: passcodeLength,
  });

  if (step === "success") {
    return (
      <AccessDialogFrame panelClassName="delete-success-dialog" labelledBy="delete-success-title">
        <div className="auth-icon success" aria-hidden="true"><Check /></div>
        <h2 id="delete-success-title">{t("accountDeleted")}</h2>
        <p>{t("accountDeletedMessage")}</p>
        <button data-sfx="complete" id="delete-success-confirm" type="button" className="primary-button" onClick={onSuccess}>
          {t("confirm")}
        </button>
      </AccessDialogFrame>
    );
  }

  return (
    <div className="modal-layer" role="presentation">
      <section className="auth-panel danger-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title">
        <button data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onCancel}><X /></button>
        <div className="auth-icon danger" aria-hidden="true"><Warning /></div>
        {step === "intro" ? (
          <h2 id="delete-title">{t("deleteAccount")}</h2>
        ) : (
          <PasscodeTitle
            id="delete-title"
            length={passcodeLength}
            onLengthChange={(nextLength) => {
              setPasscodeLength(nextLength);
              setPasscode("");
              setError("");
            }}
            disabled={busy}
          >
            {t("deleteFinal")}
          </PasscodeTitle>
        )}
        {step === "intro" ? (
          <>
            <p>{t("deleteIntro", { name: displayName })}</p>
            <div className="danger-note">{t("deleteRetention")}</div>
            <div className="access-actions">
              <button data-sfx="cancel" type="button" className="secondary-button" onClick={onCancel}>{t("cancel")}</button>
              <button data-sfx="warning" id="delete-continue" type="button" className="danger-button" onClick={() => {
                setStep("passcode");
                setPasscode("");
                setError("");
              }}>{t("deleteContinue")}</button>
            </div>
          </>
        ) : (
          <>
            <p>{t("enterCurrentPasscode")}</p>
            <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={t("enteredDigits", { count: passcode.length })}>
              {Array.from({ length: passcodeLength }, (_, index) => (
                <span key={index} className={index < passcode.length ? "filled" : ""} />
              ))}
            </div>
            <div className="auth-message" role={error ? "alert" : "status"}>{error || (busy ? t("confirming") : "")}</div>
            <Keypad value={passcode} onChange={updatePasscode} disabled={busy} maxLength={passcodeLength} />
          </>
        )}
      </section>
    </div>
  );
}

function SecurityValue({ label, value, loading, emptyText }) {
  const text = loading ? "..." : (value || emptyText);
  return (
    <div className={`security-value ${!loading && !value ? "is-empty" : ""}`}>
      <span>{label}</span>
      <strong>{text}</strong>
    </div>
  );
}

function SecuritySettingsDialog({ busy, accountPasscode, phoneLast4Required, onCancel, onPasscodeChange, onPhoneLast4Change }) {
  const { t } = useI18n();
  const [mode, setMode] = useState(null);
  const [step, setStep] = useState("new");
  const [passcode, setPasscode] = useState("");
  const [newPasscode, setNewPasscode] = useState("");
  const [phoneLast4, setPhoneLast4] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [passcodeLength, setPasscodeLength] = useState(DEFAULT_PASSCODE_LENGTH);
  const [security, setSecurity] = useState({
    passcode: accountPasscode || null,
    phoneLast4: null,
    phoneLast4Required,
  });
  const [securityBusy, setSecurityBusy] = useState(true);
  const [securityError, setSecurityError] = useState("");
  const submittingRef = useRef(false);

  useEffect(() => {
    let active = true;
    setSecurityBusy(true);
    setSecurityError("");
    api("/api/account/security")
      .then((details) => {
        if (!active) return;
        setSecurity({
          passcode: details.passcode || accountPasscode || null,
          phoneLast4: details.phoneLast4 || null,
          phoneLast4Required: Boolean(details.phoneLast4Required),
        });
      })
      .catch((requestError) => {
        if (!active) return;
        setSecurity((current) => ({
          ...current,
          passcode: accountPasscode || current.passcode,
          phoneLast4Required,
        }));
        setSecurityError(requestError.message);
        playSfx("error");
      })
      .finally(() => {
        if (active) setSecurityBusy(false);
      });
    return () => {
      active = false;
    };
  }, [accountPasscode, phoneLast4Required]);

  const startEdit = (nextMode) => {
    if (busy || securityBusy) return;
    setMode(nextMode);
    setStep("new");
    setPasscode("");
    setNewPasscode("");
    setPhoneLast4("");
    setError("");
    setMessage("");
  };

  const submitPasscodeChange = async (candidate) => {
    if (candidate.length !== passcodeLength || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      await onPasscodeChange(candidate);
      setSecurity((current) => ({ ...current, passcode: candidate }));
      setPasscode("");
      setNewPasscode("");
      setStep("new");
      setMode(null);
      setMessage(t("passcodeChanged"));
    } catch (requestError) {
      setStep("new");
      setNewPasscode("");
      setPasscode("");
      setError(requestError.message);
    } finally {
      submittingRef.current = false;
    }
  };

  const submitPhoneLast4Change = async (candidate) => {
    if (candidate.length !== 4 || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      await onPhoneLast4Change(candidate);
      setSecurity((current) => ({
        ...current,
        phoneLast4: candidate,
        phoneLast4Required: true,
      }));
      setPhoneLast4("");
      setMode(null);
      setMessage(t("phoneLast4Changed"));
    } catch (requestError) {
      setPhoneLast4("");
      setError(requestError.message);
    } finally {
      submittingRef.current = false;
    }
  };

  const updatePasscode = (nextPasscode) => {
    setPasscode(nextPasscode);
    setError("");
    setMessage("");
    if (nextPasscode.length !== passcodeLength) return;
    if (step === "new") {
      setNewPasscode(nextPasscode);
      setPasscode("");
      setStep("confirm");
      playSfx("forward");
      return;
    }
    if (nextPasscode !== newPasscode) {
      setPasscode("");
      setError(t("newPasscodeMismatch"));
      playSfx("error");
      return;
    }
    void submitPasscodeChange(nextPasscode);
  };

  const updatePhoneLast4 = (nextPhoneLast4) => {
    setPhoneLast4(nextPhoneLast4);
    setError("");
    setMessage("");
    if (nextPhoneLast4.length === 4) void submitPhoneLast4Change(nextPhoneLast4);
  };

  useNumericKeyboard({
    value: mode === "phone" ? phoneLast4 : passcode,
    onChange: mode === "phone" ? updatePhoneLast4 : updatePasscode,
    disabled: !mode || busy || securityBusy,
    maxLength: mode === "phone" ? 4 : passcodeLength,
  });

  return (
    <AccessDialogFrame panelClassName="security-dialog" labelledBy="security-settings-title">
      <button data-sfx="close" type="button" className="close-button" aria-label={t("close")} onClick={onCancel}><X /></button>
      <div className="auth-icon plain" aria-hidden="true"><ShieldCheck /></div>
      <div className="security-dialog-title">
        <h2 id="security-settings-title">{t("securitySettingsTitle")}</h2>
      </div>

      <div className="security-current-values">
        <SecurityValue
          label={t("loginPasscode")}
          value={security.passcode}
          loading={securityBusy && !security.passcode}
          emptyText={t("securityUnavailable")}
        />
        <SecurityValue
          label={t("phoneLast4")}
          value={security.phoneLast4}
          loading={securityBusy && security.phoneLast4Required && !security.phoneLast4}
          emptyText={security.phoneLast4Required ? t("securityUnavailable") : t("notSet")}
        />
      </div>
      {securityError && <div className="security-reveal-message" role="alert">{securityError}</div>}

      <div className="security-action-buttons">
        <button
          type="button"
          className="secondary-button"
          data-sfx="open"
          aria-pressed={mode === "passcode"}
          disabled={busy || securityBusy}
          onClick={() => startEdit("passcode")}
        >
          {t("newPasscodeTitle")}
        </button>
        <button
          type="button"
          className="secondary-button"
          data-sfx="open"
          aria-pressed={mode === "phone"}
          disabled={busy || securityBusy}
          onClick={() => startEdit("phone")}
        >
          {t("securityPhoneTab")}
        </button>
      </div>

      {message && !mode && <div className="auth-message security-idle-message" role="status">{message}</div>}

      {mode && (
        <div className="security-edit-panel">
          {mode === "passcode" ? (
          <>
            <PasscodeTitle
              id="security-passcode-title"
              length={passcodeLength}
              onLengthChange={(nextLength) => {
                setPasscodeLength(nextLength);
                setStep("new");
                setPasscode("");
                setNewPasscode("");
                setError("");
                setMessage("");
              }}
              disabled={busy || securityBusy}
            >
              {t(step === "new" ? "newPasscodeTitle" : "confirmNewPasscode")}
            </PasscodeTitle>
            <p>{t(step === "new" ? "newPasscodeIntro" : "confirmNewPasscodeIntro", { count: passcodeLength })}</p>
            <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={t("enteredDigits", { count: passcode.length })}>
              {Array.from({ length: passcodeLength }, (_, index) => (
                <span key={index} className={index < passcode.length ? "filled" : ""} />
              ))}
            </div>
            <div className="auth-message" role={error ? "alert" : "status"}>{error || message || (busy ? t("saving") : "")}</div>
            <Keypad value={passcode} onChange={updatePasscode} disabled={busy || securityBusy} maxLength={passcodeLength} />
          </>
          ) : (
          <>
            <div className="security-input-heading">
              <h3 id="security-phone-title">{t("newPhoneLast4Title")}</h3>
            </div>
            <p>{t("newPhoneLast4Intro")}</p>
            <VisibleCodeInput
              value={phoneLast4}
              error={Boolean(error)}
              label={t("enteredDigits", { count: phoneLast4.length })}
            />
            <div className="auth-message" role={error ? "alert" : "status"}>{error || message || (busy ? t("saving") : "")}</div>
            <Keypad value={phoneLast4} onChange={updatePhoneLast4} disabled={busy || securityBusy} maxLength={4} />
          </>
          )}
        </div>
      )}
    </AccessDialogFrame>
  );
}

function formatSyncTime(value, language, t) {
  if (!value) return t("noRecord");
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function hasLocalSyncContent(data) {
  return sanitizeRecords(data.records).length > 0
    || Boolean(data.account.aiReport)
    || Boolean(data.account.heightCm)
    || Boolean(data.account.bodyFatPercent)
    || Boolean(data.account.targetWeightGrams)
    || Boolean(data.account.targetBodyFatPercent);
}

function CloudSyncPage({
  data,
  busy,
  accountPasscode,
  onBack,
  onCreateCloudAccount,
  onLoginCloudAccount,
  onMergeCloudData,
  onCloudConnected,
  onPasscodeChange,
  onPhoneLast4Change,
  onLogout,
  onDelete,
}) {
  const { language, t } = useI18n();
  const syncEnabled = data.account.syncEnabled !== false;
  const [mode, setMode] = useState(syncEnabled ? "overview" : "intro");
  const [step, setStep] = useState("new");
  const [passcode, setPasscode] = useState("");
  const [newPasscode, setNewPasscode] = useState("");
  const [phoneLast4, setPhoneLast4] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [passcodeLength, setPasscodeLength] = useState(accountPasscode?.length && PASSCODE_LENGTHS.includes(accountPasscode.length) ? accountPasscode.length : DEFAULT_PASSCODE_LENGTH);
  const [pendingCloud, setPendingCloud] = useState(null);
  const [pendingCloudPasscode, setPendingCloudPasscode] = useState("");
  const [pendingLocalData, setPendingLocalData] = useState(null);
  const [security, setSecurity] = useState({
    passcode: accountPasscode || null,
    phoneLast4: null,
    phoneLast4Required: Boolean(data.account.phoneLast4Required),
  });
  const [securityBusy, setSecurityBusy] = useState(syncEnabled);
  const [securityError, setSecurityError] = useState("");
  const [isLeaving, setIsLeaving] = useState(false);
  const submittingRef = useRef(false);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  useEffect(() => {
    if (!syncEnabled) {
      setSecurityBusy(false);
      return undefined;
    }
    let active = true;
    setSecurityBusy(true);
    setSecurityError("");
    api("/api/account/security")
      .then((details) => {
        if (!active) return;
        setSecurity({
          passcode: details.passcode || accountPasscode || null,
          phoneLast4: details.phoneLast4 || null,
          phoneLast4Required: Boolean(details.phoneLast4Required),
        });
        if (details.passcode?.length && PASSCODE_LENGTHS.includes(details.passcode.length)) {
          setPasscodeLength(details.passcode.length);
        }
      })
      .catch((requestError) => {
        if (!active) return;
        setSecurityError(requestError.message);
        playSfx("error");
      })
      .finally(() => {
        if (active) setSecurityBusy(false);
      });
    return () => {
      active = false;
    };
  }, [accountPasscode, data.account.phoneLast4Required, syncEnabled]);

  const resetInput = () => {
    setStep("new");
    setPasscode("");
    setNewPasscode("");
    setPhoneLast4("");
    setError("");
  };

  const goBack = () => {
    if (isLeaving) return;
    setIsLeaving(true);
  };

  const startMode = (nextMode) => {
    resetInput();
    setMessage("");
    setPendingCloud(null);
    setPendingCloudPasscode("");
    setPendingLocalData(null);
    setMode(nextMode);
  };

  const checkPasscodeAvailability = async (candidate) => {
    const result = await api("/api/accounts/check-passcode", {
      method: "POST",
      body: JSON.stringify({ passcode: candidate }),
    });
    if (!result.available) throw new Error(t("passcodeUsed"));
  };

  const finishCloudConnection = (cloudData, passcodeValue) => {
    cacheAiReport(cloudData.account, cloudData.account.aiReport);
    clearLocalData();
    onCloudConnected(cloudData, passcodeValue);
  };

  const completeCloudLogin = async (cloudData, passcodeValue) => {
    const cloudHasData = sanitizeRecords(cloudData.records).length > 0;
    const localHasData = hasLocalSyncContent(data);
    const differentIdentity = cloudData.account.userId !== data.account.userId;
    if (localHasData && differentIdentity && cloudHasData) {
      setPendingCloud(cloudData);
      setPendingCloudPasscode(passcodeValue);
      setPendingLocalData(data);
      setMode("merge");
      setMessage("");
      playSfx("forward");
      return;
    }
    if (localHasData) {
      const merged = await onMergeCloudData(data, "local");
      finishCloudConnection(merged, passcodeValue);
      return;
    }
    finishCloudConnection(cloudData, passcodeValue);
  };

  const submitCreatePasscode = async (candidate) => {
    if (candidate.length !== passcodeLength || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      if (step === "new") {
        await checkPasscodeAvailability(candidate);
        setNewPasscode(candidate);
        setPasscode("");
        setStep("confirm");
        playSfx("forward");
        return;
      }
      if (candidate !== newPasscode) {
        setPasscode("");
        setError(t("newPasscodeMismatch"));
        playSfx("error");
        return;
      }
      const cloudData = await onCreateCloudAccount(candidate, data);
      finishCloudConnection(cloudData, candidate);
    } catch (requestError) {
      setPasscode("");
      setNewPasscode("");
      setStep("new");
      setError(requestError.message);
      playSfx("error");
    } finally {
      submittingRef.current = false;
    }
  };

  const submitLoginPasscode = async (candidate, candidatePhoneLast4 = null) => {
    if (candidate.length !== passcodeLength || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      const cloudData = await onLoginCloudAccount(candidate, candidatePhoneLast4);
      await completeCloudLogin(cloudData, candidate);
    } catch (requestError) {
      if (requestError.code === "PHONE_LAST4_REQUIRED") {
        setPendingCloudPasscode(candidate);
        setPasscode("");
        setPhoneLast4("");
        setMode("loginPhone");
        playSfx("forward");
      } else if (requestError.code === "INVALID_PHONE_LAST4") {
        setPhoneLast4("");
        setError(t("phoneLast4Invalid"));
        playSfx("error");
      } else {
        setPasscode("");
        setPhoneLast4("");
        setError(requestError.code === "INVALID_CREDENTIALS" ? t("accountNotFound") : requestError.message);
        playSfx("error");
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const submitMerge = async (precedence) => {
    if (!pendingCloud || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    try {
      const merged = await onMergeCloudData(pendingLocalData || data, precedence);
      finishCloudConnection(merged, pendingCloudPasscode);
    } catch (requestError) {
      setError(requestError.message);
      playSfx("error");
    } finally {
      submittingRef.current = false;
    }
  };

  const submitPasscodeChange = async (candidate) => {
    if (candidate.length !== passcodeLength || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      if (step === "new") {
        setNewPasscode(candidate);
        setPasscode("");
        setStep("confirm");
        playSfx("forward");
        return;
      }
      if (candidate !== newPasscode) {
        setPasscode("");
        setError(t("newPasscodeMismatch"));
        playSfx("error");
        return;
      }
      await onPasscodeChange(candidate);
      setSecurity((current) => ({ ...current, passcode: candidate }));
      setMessage(t("passcodeChanged"));
      startMode("overview");
    } catch (requestError) {
      setPasscode("");
      setNewPasscode("");
      setStep("new");
      setError(requestError.message);
      playSfx("error");
    } finally {
      submittingRef.current = false;
    }
  };

  const submitPhoneLast4Change = async (candidate) => {
    if (candidate.length !== 4 || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      await onPhoneLast4Change(candidate);
      setSecurity((current) => ({ ...current, phoneLast4: candidate, phoneLast4Required: true }));
      setPhoneLast4("");
      setMessage(t("phoneLast4Changed"));
      startMode("overview");
    } catch (requestError) {
      setPhoneLast4("");
      setError(requestError.message);
      playSfx("error");
    } finally {
      submittingRef.current = false;
    }
  };

  const submitDelete = async (candidate) => {
    if (!candidate || busy || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setMessage("");
    try {
      await onDelete(candidate);
    } catch (requestError) {
      setPasscode("");
      setError(requestError.message);
      playSfx("error");
    } finally {
      submittingRef.current = false;
    }
  };

  const updatePasscode = (nextPasscode) => {
    setPasscode(nextPasscode);
    setError("");
    setMessage("");
    if (mode === "create" && nextPasscode.length === passcodeLength) void submitCreatePasscode(nextPasscode);
    if (mode === "login" && nextPasscode.length === passcodeLength) void submitLoginPasscode(nextPasscode);
    if (mode === "passcode" && nextPasscode.length === passcodeLength) void submitPasscodeChange(nextPasscode);
    if (mode === "delete") {
      const expectedLength = security.passcode?.length || accountPasscode?.length || passcodeLength;
      if (nextPasscode.length === expectedLength) void submitDelete(nextPasscode);
    }
  };

  const updatePhoneLast4 = (nextPhoneLast4) => {
    setPhoneLast4(nextPhoneLast4);
    setError("");
    setMessage("");
    if (nextPhoneLast4.length !== 4) return;
    if (mode === "loginPhone") void submitLoginPasscode(pendingCloudPasscode, nextPhoneLast4);
    if (mode === "phone") void submitPhoneLast4Change(nextPhoneLast4);
  };

  const keyboardMode = ["create", "login", "loginPhone", "passcode", "phone", "delete"].includes(mode);
  const keyboardValue = mode === "loginPhone" || mode === "phone" ? phoneLast4 : passcode;
  const keyboardMaxLength = mode === "loginPhone" || mode === "phone"
    ? 4
    : mode === "delete"
      ? (security.passcode?.length || accountPasscode?.length || passcodeLength)
      : passcodeLength;

  useNumericKeyboard({
    value: keyboardValue,
    onChange: mode === "loginPhone" || mode === "phone" ? updatePhoneLast4 : updatePasscode,
    disabled: !keyboardMode || busy || securityBusy,
    maxLength: keyboardMaxLength,
  });

  const localLatest = formatSyncTime(latestRecordTime(pendingLocalData || data), language, t);
  const cloudLatest = formatSyncTime(latestRecordTime(pendingCloud), language, t);
  const closeKeyboard = () => {
    if (busy) return;
    startMode(syncEnabled ? "overview" : "intro");
  };

  return (
    <motion.main
      className="settings-shell cloud-sync-shell"
      data-analytics-page="cloud-sync"
      data-theme={data.account.theme || "rose"}
      data-font={data.account.fontStyle || "system"}
      data-page-leaving={isLeaving}
      initial={SETTINGS_PAGE_ENTER}
      animate={isLeaving ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => { if (isLeaving) onBack(); }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={t("backSettings")} disabled={isLeaving} onClick={goBack}><ArrowLeft /></button>
        <div><strong>{t("cloudSync")}</strong></div>
      </header>

      <div className="cloud-sync-content">
        <section className="settings-section cloud-sync-card">
          <div className="ai-section-heading">
            <span><Cloud /></span>
            <div>
              <h2>{syncEnabled ? t("cloudSyncEnabled") : t("cloudSyncLocalTitle")}</h2>
              <p>{syncEnabled ? t("cloudSyncReady") : t("cloudSyncLocalLead")}</p>
            </div>
          </div>

          {!syncEnabled && mode === "intro" && (
            <>
              <ul className="cloud-sync-benefits">
                <li>{t("cloudSyncRisk")}</li>
                <li>{t("cloudSyncNeverLost")}</li>
                <li>{t("cloudSyncCrossDevice")}</li>
              </ul>
              <div className="cloud-sync-actions">
                <button type="button" className="primary-button" data-sfx="open" onClick={() => startMode("create")}>
                  {t("enableCloudSync")}
                </button>
                <button type="button" className="secondary-button" data-sfx="open" onClick={() => startMode("login")}>
                  {t("loginCloudCalendar")}
                </button>
              </div>
            </>
          )}

          {mode === "merge" && pendingCloud && (
            <div className="cloud-sync-merge">
              <h3>{t("mergeDataTitle")}</h3>
              <p>{t("mergeDataIntro")}</p>
              <div className="merge-time-grid">
                <div><span>{t("localLatestRecord")}</span><strong>{localLatest}</strong></div>
                <div><span>{t("cloudLatestRecord")}</span><strong>{cloudLatest}</strong></div>
              </div>
              <div className="cloud-sync-actions">
                <button type="button" className="primary-button" disabled={busy} onClick={() => submitMerge("local")}>
                  {t("mergeLocalFirst")}
                </button>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => submitMerge("cloud")}>
                  {t("mergeCloudFirst")}
                </button>
              </div>
              <div className="auth-message" role={error ? "alert" : "status"}>{error || (busy ? t("saving") : "")}</div>
            </div>
          )}

          {syncEnabled && mode === "overview" && (
            <>
              <div className="security-current-values">
                <SecurityValue label={t("loginPasscode")} value={security.passcode} loading={securityBusy && !security.passcode} emptyText={t("securityUnavailable")} />
                <SecurityValue label={t("phoneLast4")} value={security.phoneLast4} loading={securityBusy && security.phoneLast4Required && !security.phoneLast4} emptyText={security.phoneLast4Required ? t("securityUnavailable") : t("notSet")} />
              </div>
              {securityError && <div className="security-reveal-message" role="alert">{securityError}</div>}
              <div className="security-action-buttons">
                <button type="button" className="secondary-button" disabled={busy || securityBusy} onClick={() => startMode("passcode")}>{t("newPasscodeTitle")}</button>
                <button type="button" className="secondary-button" disabled={busy || securityBusy} onClick={() => startMode("phone")}>{t("securityPhoneTab")}</button>
              </div>
              {message && <div className="auth-message security-idle-message" role="status">{message}</div>}
              <div className="cloud-account-actions">
                <button type="button" className="settings-row" data-sfx="lock" onClick={onLogout}>
                  <span className="settings-row-icon"><SignOut /></span>
                  <span><strong>{t("logoutCloud")}</strong></span>
                  <CaretRight />
                </button>
                <button type="button" className="settings-row danger-row" data-sfx="warning" onClick={() => startMode("delete")}>
                  <span className="settings-row-icon"><Trash /></span>
                  <span><strong>{t("deleteCloudAccount")}</strong></span>
                  <CaretRight />
                </button>
              </div>
            </>
          )}

        </section>
      </div>

      <AnimatePresence>
        {keyboardMode && (
          <AccessDialogFrame panelClassName="cloud-keypad-dialog" labelledBy="cloud-keypad-title">
            <button
              data-sfx="close"
              type="button"
              className="close-button"
              aria-label={t("close")}
              disabled={busy}
              onClick={closeKeyboard}
            >
              <X />
            </button>

            {(mode === "create" || mode === "login" || mode === "passcode") && (
              <div className="cloud-sync-step cloud-sync-step-dialog">
                <PasscodeTitle
                  id="cloud-keypad-title"
                  length={passcodeLength}
                  onLengthChange={(nextLength) => {
                    setPasscodeLength(nextLength);
                    resetInput();
                  }}
                  disabled={busy}
                >
                  {mode === "login"
                    ? t("syncLoginTitle")
                    : t(step === "new"
                      ? (mode === "create" ? "cloudPasscodeTitle" : "newPasscodeTitle")
                      : "confirmNewPasscode")}
                </PasscodeTitle>
                <p>{mode === "login"
                  ? t("syncLoginIntro")
                  : t(step === "new"
                    ? (mode === "create" ? "cloudPasscodeIntro" : "newPasscodeIntro")
                    : "confirmNewPasscodeIntro")}</p>
                <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={t("enteredDigits", { count: passcode.length })}>
                  {Array.from({ length: passcodeLength }, (_, index) => (
                    <span key={index} className={index < passcode.length ? "filled" : ""} />
                  ))}
                </div>
                <div className="auth-message" role={error ? "alert" : "status"}>
                  {error || (busy ? t(mode === "login" ? "verifying" : "saving") : (step === "confirm" ? t("samePasscode") : ""))}
                </div>
                <Keypad value={passcode} onChange={updatePasscode} disabled={busy} maxLength={passcodeLength} />
              </div>
            )}

            {(mode === "loginPhone" || mode === "phone") && (
              <div className="cloud-sync-step cloud-sync-step-dialog">
                <div className="security-input-heading"><h2 id="cloud-keypad-title">{t(mode === "loginPhone" ? "phoneLast4LoginTitle" : "newPhoneLast4Title")}</h2></div>
                <p>{t(mode === "loginPhone" ? "phoneLast4LoginHelp" : "newPhoneLast4Intro")}</p>
                <VisibleCodeInput value={phoneLast4} error={Boolean(error)} label={t("enteredDigits", { count: phoneLast4.length })} />
                <div className="auth-message" role={error ? "alert" : "status"}>{error || (busy ? t(mode === "loginPhone" ? "verifying" : "saving") : "")}</div>
                <Keypad value={phoneLast4} onChange={updatePhoneLast4} disabled={busy} maxLength={4} />
              </div>
            )}

            {mode === "delete" && (
              <div className="cloud-sync-step cloud-sync-step-dialog">
                <div className="security-input-heading"><h2 id="cloud-keypad-title">{t("deleteCloudAccount")}</h2></div>
                <p className="danger-note">{t("deleteCloudKeepsLocal")}</p>
                <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={t("enteredDigits", { count: passcode.length })}>
                  {Array.from({ length: keyboardMaxLength }, (_, index) => (
                    <span key={index} className={index < passcode.length ? "filled" : ""} />
                  ))}
                </div>
                <div className="auth-message" role={error ? "alert" : "status"}>{error || (busy ? t("deleting") : t("enterCurrentPasscode"))}</div>
                <Keypad value={passcode} onChange={updatePasscode} disabled={busy || securityBusy} maxLength={keyboardMaxLength} />
              </div>
            )}
          </AccessDialogFrame>
        )}
      </AnimatePresence>
    </motion.main>
  );
}

function bodyFatEstimate(value, t) {
  if (value < 16) return t("lean");
  if (value <= 28) return t("moderate");
  return t("high");
}

function PreciseProfileRow({ id, label, value, displayValue = value, symbol, minimum, maximum, onChange, onEdit }) {
  const sliderValue = Math.min(maximum, Math.max(minimum, Math.round(value)));
  const pointerRef = useRef(null);
  const updateInteger = (nextValue) => {
    onChange(Math.min(maximum, Math.max(minimum, Math.round(nextValue))));
  };
  const start = (event) => {
    if (event.button > 0) return;
    event.preventDefault();
    event.stopPropagation();
    pointerRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, vertical: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  };
  const move = (event) => {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId || pointer.vertical) return;
    const dx = Math.abs(event.clientX - pointer.x), dy = Math.abs(event.clientY - pointer.y);
    if (!pointer.dragging) {
      if (dy > 8 && dy > dx * 1.15) { pointer.vertical = true; return; }
      if (dx < 6) return;
      pointer.dragging = true;
    }
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left - 8) / Math.max(1, bounds.width - 16)));
    updateInteger(minimum + fraction * (maximum - minimum));
  };
  const end = (event) => {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    pointerRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
    if (!pointer.dragging && !pointer.vertical) onEdit();
  };
  return (
    <div className="profile-slider profile-slider-target" onClick={onEdit}>
      <button type="button" className="profile-target-trigger" onClick={(event) => { event.stopPropagation(); onEdit(); }} aria-label={label + " " + displayValue + " " + symbol}>
        <b>{label}</b><strong>{displayValue}<small>{symbol}</small></strong>
      </button>
      <input id={id} type="range" min={minimum} max={maximum} step={1} value={sliderValue}
        aria-label={label} aria-valuetext={displayValue + " " + symbol}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={() => { pointerRef.current = null; }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onEdit(); } }}
        onChange={(event) => { if (!pointerRef.current) { playSfx("volume-change"); updateInteger(Number(event.target.value)); } }}
      />
    </div>
  );
}

function TargetWeightRow({ label, grams, unit, onChange, onEdit }) {
  return <PreciseProfileRow id="target-weight-slider" label={label} value={gramsToUnit(grams, unit)}
    displayValue={formatWeight(grams, unit)} symbol={weightUnitSymbol(unit)}
    minimum={Math.ceil(gramsToUnit(MIN_TARGET_WEIGHT_GRAMS, unit))}
    maximum={Math.floor(gramsToUnit(MAX_TARGET_WEIGHT_GRAMS, unit))}
    onChange={(next) => onChange(unitToGrams(next, unit))} onEdit={onEdit} />;
}

function dateKeyToUtcTime(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function WeightTrendChart({ records, unit }) {
  const { language, t } = useI18n();
  const normalizedUnit = normalizeWeightUnit(unit);
  const unitSymbol = weightUnitSymbol(normalizedUnit);
  const today = toDateKey(new Date());
  const endTime = dateKeyToUtcTime(today);
  const dayMs = 24 * 60 * 60 * 1000;
  const startTime = endTime - (29 * dayMs);
  const startDateKey = new Date(startTime).toISOString().slice(0, 10);
  const recentRecords = useMemo(
    () => records
      .filter((record) => {
        const time = dateKeyToUtcTime(record.date);
        return time >= startTime && time <= endTime;
      })
      .sort((left, right) => left.date.localeCompare(right.date)),
    [endTime, records, startTime],
  );
  const [selectedDate, setSelectedDate] = useState(recentRecords.at(-1)?.date || "");

  useEffect(() => {
    if (!recentRecords.some((record) => record.date === selectedDate)) {
      setSelectedDate(recentRecords.at(-1)?.date || "");
    }
  }, [recentRecords, selectedDate]);

  if (recentRecords.length === 0) {
    return (
      <section className="weight-trend-card" aria-labelledby="weight-trend-title">
        <header><div><h2 id="weight-trend-title">{t("thirtyDayTrend")}</h2></div><ChartLineUp /></header>
        <p className="weight-trend-empty">{t("trendEmpty")}</p>
      </section>
    );
  }

  const width = 560;
  const height = 220;
  const left = 24;
  const right = 16;
  const top = 18;
  const baseline = 184;
  const plotWidth = width - left - right;
  const values = recentRecords.map((record) => record.weightGrams);
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const padding = Math.max((dataMax - dataMin) * 0.14, 500);
  const rangeMin = Math.max(0, dataMin - padding);
  const rangeMax = dataMax + padding;
  const plotHeight = baseline - top;
  const points = recentRecords.map((record) => {
    const dayOffset = (dateKeyToUtcTime(record.date) - startTime) / dayMs;
    return {
      ...record,
      x: left + (dayOffset / 29) * plotWidth,
      y: top + ((rangeMax - record.weightGrams) / (rangeMax - rangeMin)) * plotHeight,
    };
  });
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  const areaPath = `${linePath} L ${points.at(-1).x.toFixed(2)} ${baseline} L ${points[0].x.toFixed(2)} ${baseline} Z`;
  const selected = recentRecords.find((record) => record.date === selectedDate) || recentRecords.at(-1);
  const selectPoint = (date) => {
    setSelectedDate(date);
    playSfx("select");
  };

  return (
    <section className="weight-trend-card" aria-labelledby="weight-trend-title">
      <header>
        <div>
          <h2 id="weight-trend-title">{t("thirtyDayTrend")}</h2>
          <p>{t("trendRange", {
            min: formatWeight(dataMin, normalizedUnit),
            max: formatWeight(dataMax, normalizedUnit),
            unit: unitSymbol,
          })}</p>
        </div>
        <ChartLineUp />
      </header>
      <div className="weight-trend-readout" aria-live="polite">
        <span>{formatLocaleDate(selected.date, language)}</span>
        <strong>{formatWeight(selected.weightGrams, normalizedUnit)} <small>{unitSymbol}</small></strong>
      </div>
      <div className="weight-trend-plot">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("trendChartLabel")}>
          {[0, 0.5, 1].map((ratio) => {
            const y = top + (plotHeight * ratio);
            return <line key={ratio} className="trend-grid-line" x1={left} y1={y} x2={width - right} y2={y} />;
          })}
          <line className="trend-axis-line" x1={left} y1={baseline} x2={width - right} y2={baseline} />
          <motion.path
            className="trend-area"
            d={areaPath}
            initial={{ opacity: 0, scaleY: 0 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformBox: "view-box", transformOrigin: `0px ${baseline}px` }}
          />
          <motion.path
            className="trend-line"
            d={linePath}
            initial={{ opacity: 0, pathLength: 0, scaleY: 0 }}
            animate={{ opacity: 1, pathLength: 1, scaleY: 1 }}
            transition={{ opacity: { duration: 0.15 }, scaleY: { duration: 0.72, ease: [0.22, 1, 0.36, 1] }, pathLength: { duration: 1.05, delay: 0.14, ease: "easeOut" } }}
            style={{ transformBox: "view-box", transformOrigin: `0px ${baseline}px` }}
          />
          {points.map((point, index) => (
            <motion.g
              key={point.date}
              className={`trend-point ${selected.date === point.date ? "is-selected" : ""}`}
              role="button"
              tabIndex="0"
              aria-label={`${formatLocaleDate(point.date, language)}, ${formatWeight(point.weightGrams, normalizedUnit)} ${unitSymbol}`}
              onClick={() => selectPoint(point.date)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  selectPoint(point.date);
                }
              }}
              initial={{ opacity: 0, y: baseline - point.y }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.46, delay: 0.22 + (index * 0.025), ease: [0.22, 1, 0.36, 1] }}
            >
              <circle className="trend-point-hit" cx={point.x} cy={point.y} r="14" />
              <circle className="trend-point-ring" cx={point.x} cy={point.y} r="7" />
              <circle className="trend-point-dot" cx={point.x} cy={point.y} r="3.5" />
            </motion.g>
          ))}
          <text className="trend-date-label" x={left} y={height - 8}>{formatLocaleDate(startDateKey, language, { short: true })}</text>
          <text className="trend-date-label" x={width - right} y={height - 8} textAnchor="end">{formatLocaleDate(today, language, { short: true })}</text>
        </svg>
      </div>
    </section>
  );
}

function AIGoalCard({ goal, unit }) {
  const { t } = useI18n();
  if (!goal) return null;
  const normalizedUnit = normalizeWeightUnit(unit);
  const unitSymbol = weightUnitSymbol(normalizedUnit);
  const calorieLabel = goal.direction === "deficit"
    ? t("dailyCalorieDeficit", { value: goal.dailyCalorieAbsKcal })
    : goal.direction === "surplus"
      ? t("dailyCalorieSurplus", { value: goal.dailyCalorieAbsKcal })
      : t("dailyCalorieMaintain");
  const weightChange = Math.abs(goal.weightChangeKg || 0) < 0.05
    ? t("goalWeightStable")
    : goal.weightChangeKg < 0
      ? t("goalWeightReduce", { value: formatWeight(Math.abs(goal.weightChangeKg * 1000), normalizedUnit), unit: unitSymbol })
      : t("goalWeightIncrease", { value: formatWeight(Math.abs(goal.weightChangeKg * 1000), normalizedUnit), unit: unitSymbol });
  const bodyFatChange = typeof goal.bodyFatChangePercent === "number"
    ? (Math.abs(goal.bodyFatChangePercent) < 0.05
      ? t("goalBodyFatStable")
      : goal.bodyFatChangePercent < 0
        ? t("goalBodyFatReduce", { value: Math.abs(goal.bodyFatChangePercent).toFixed(1) })
        : t("goalBodyFatIncrease", { value: Math.abs(goal.bodyFatChangePercent).toFixed(1) }))
    : t("notSet");

  return (
    <section className="ai-goal-card" aria-labelledby="ai-goal-title">
      <header>
        <div>
          <h2 id="ai-goal-title">{t("goalPace")}</h2>
          <p>{t("goalPaceSubtitle", { count: goal.planDays || AI_REPORT_PLAN_DAYS })}</p>
        </div>
        <span>{calorieLabel}</span>
      </header>
      <div className="ai-goal-metrics">
        <div><span>{t("targetWeight")}</span><strong>{formatWeight((goal.targetWeightKg || 0) * 1000, normalizedUnit)} <small>{unitSymbol}</small></strong></div>
        <div><span>{t("targetBodyFat")}</span><strong>{goal.targetBodyFatPercent}<small>%</small></strong></div>
        <div><span>{t("weightGoalChange")}</span><strong>{weightChange}</strong></div>
        <div><span>{t("bodyFatGoalChange")}</span><strong>{bodyFatChange}</strong></div>
      </div>
    </section>
  );
}

function SoftBlurText({ text, as = "span", className = "", delay = 0 }) {
  const Component = as;
  const characters = Array.from(String(text || ""));
  return (
    <Component className={`soft-blur-text ${className}`.trim()} aria-label={String(text || "")}>
      {characters.map((character, index) => (
        <motion.span
          // Position is part of the visual sequence, so it is the most stable key for repeated glyphs.
          key={`${index}-${character}`}
          className="soft-blur-character"
          aria-hidden="true"
          initial={{ opacity: 0, y: 9.28, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{
            duration: 0.648,
            delay: delay + index * 0.015,
            ease: [0.22, 1, 0.36, 1],
          }}
        >
          {character === " " ? "\u00a0" : character}
        </motion.span>
      ))}
    </Component>
  );
}

function AIAnalysisPage({ data, onBack, onAnalyze }) {
  const { t } = useI18n();
  const normalizedUnit = normalizeWeightUnit(data.account.unit);
  const unitSymbol = weightUnitSymbol(normalizedUnit);
  const sortedRecords = useMemo(() => sanitizeRecords(data.records), [data.records]);
  const latestWeightGrams = sortedRecords.at(-1)?.weightGrams || data.account.initialWeightGrams || 60000;
  const [heightCm, setHeightCm] = useState(data.account.heightCm || data.account.aiReport?.heightCm || 170);
  const [bodyFatPercent, setBodyFatPercent] = useState(data.account.bodyFatPercent || data.account.aiReport?.bodyFatPercent || 22);
  const [targetWeightGrams, setTargetWeightGrams] = useState(() => Math.min(
    MAX_TARGET_WEIGHT_GRAMS,
    Math.max(
      MIN_TARGET_WEIGHT_GRAMS,
      data.account.targetWeightGrams
        || data.account.aiReport?.goal?.targetWeightKg * 1000
        || Math.max(MIN_UNSAVED_TARGET_SEED_GRAMS, latestWeightGrams - 3000),
    ),
  ));
  const [targetBodyFatPercent, setTargetBodyFatPercent] = useState(
    data.account.targetBodyFatPercent
    || data.account.aiReport?.goal?.targetBodyFatPercent
    || Math.max(3, (data.account.bodyFatPercent || 22) - 3),
  );
  const [report, setReport] = useState(() => data.account.aiReport || null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [limitReached, setLimitReached] = useState(() => aiLimitReachedToday(data.account.aiReport));
  const [isLeaving, setIsLeaving] = useState(false);
  const [preciseField, setPreciseField] = useState(null);
  const inputSignature = useMemo(
    () => buildAiInputSignature(data, { heightCm, bodyFatPercent, targetWeightGrams, targetBodyFatPercent }),
    [bodyFatPercent, data, heightCm, targetBodyFatPercent, targetWeightGrams],
  );
  const analysis = report?.analysis || null;
  const goal = report?.goal || null;
  const hasReport = Boolean(analysis);
  const reportIsCurrent = hasReport && report?.inputSignature === inputSignature;

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  useEffect(() => {
    setReport(data.account.aiReport || null);
    setLimitReached(aiLimitReachedToday(data.account.aiReport));
  }, [data.account.aiReport]);

  const analyze = async () => {
    if (busy || reportIsCurrent || limitReached) return;
    setBusy(true);
    setError("");
    const processing = playSfx("processing");
    try {
      const result = await onAnalyze({
        heightCm,
        bodyFatPercent,
        targetWeightGrams,
        targetBodyFatPercent,
        inputSignature,
      });
      const nextReport = result.account?.aiReport || result.report || createAiReport(result, inputSignature);
      setReport(nextReport);
      setLimitReached(aiLimitReachedToday(nextReport));
      playSfx("complete");
    } catch (requestError) {
      if (requestError.code === "AI_DAILY_LIMIT") {
        setLimitReached(true);
        setError("");
      } else {
        setError(requestError.message);
      }
      playSfx("error");
    } finally {
      processing?.stop();
      setBusy(false);
    }
  };

  const sections = analysis ? [
    { key: "diet", title: t("diet"), icon: <ForkKnife />, items: analysis.diet || [] },
    { key: "exercise", title: t("exercise"), icon: <PersonSimpleRun />, items: analysis.exercise || [] },
    { key: "sleep", title: t("sleep"), icon: <MoonStars />, items: analysis.sleep || [] },
  ] : [];
  const analyzeButton = (
    <button
      id="run-ai-analysis"
      type="button"
      className={`${!hasReport || !reportIsCurrent ? "primary-button" : "secondary-button"} ai-analyze-button`}
      onClick={analyze}
      disabled={busy || reportIsCurrent || limitReached}
    >
      <Sparkle />{limitReached ? t("aiLimitReached") : (busy ? t("analyzing") : (hasReport ? t("updateAiReport") : t("generateAiReport")))}
    </button>
  );
  const analyzeControls = (
    <div className="ai-analyze-controls">
      {analyzeButton}
      {reportIsCurrent && !limitReached && <small>{t("aiNoChanges")}</small>}
    </div>
  );

  return (
    <motion.main
      className="settings-shell ai-analysis-shell"
      data-analytics-page="ai-analysis"
      data-theme={data.account.theme || "rose"}
      data-font={data.account.fontStyle || "system"}
      data-page-leaving={isLeaving}
      initial={SETTINGS_PAGE_ENTER}
      animate={isLeaving ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => { if (isLeaving) onBack(); }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={t("backCalendar")} disabled={isLeaving} onClick={() => setIsLeaving(true)}><ArrowLeft /></button>
        <div><strong>{t("aiTitle")}</strong></div>
      </header>

      <div className="ai-analysis-content">
        <section className="settings-section ai-profile-card" aria-labelledby="ai-profile-title">
          <div className="ai-section-heading">
            <span><Sparkle /></span>
            <div><h2 id="ai-profile-title">{t("aiProfile")}</h2></div>
          </div>
          <div className="profile-sliders">
            <PreciseProfileRow id="height-slider" label={t("height")} value={heightCm} minimum={120} maximum={230} symbol="cm" onChange={setHeightCm} onEdit={() => { if (!busy) setPreciseField("height"); }} />
            <PreciseProfileRow
              id="body-fat-slider"
              label={`${t("bodyFat")} · ${bodyFatEstimate(bodyFatPercent, t)}`}
              value={bodyFatPercent}
              minimum={3}
              maximum={60}
              symbol="%"
              onChange={setBodyFatPercent}
              onEdit={() => { if (!busy) setPreciseField("bodyFat"); }}
            />
            <TargetWeightRow
              label={t("targetWeight")}
              grams={targetWeightGrams}
              unit={normalizedUnit}
              onChange={setTargetWeightGrams}
              onEdit={() => { if (!busy) setPreciseField("targetWeight"); }}
            />
            <PreciseProfileRow
              id="target-body-fat-slider"
              label={t("targetBodyFat")}
              value={targetBodyFatPercent}
              minimum={3}
              maximum={60}
              symbol="%"
              onChange={setTargetBodyFatPercent}
              onEdit={() => { if (!busy) setPreciseField("targetBodyFat"); }}
            />
          </div>
          {!hasReport && analyzeControls}
          <div className="ai-error" role={error ? "alert" : "status"}>{error}</div>
        </section>

        {analysis && (
          <motion.section key={report?.generatedAt || report?.inputSignature} className="ai-result" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <SoftBlurText as="p" className="ai-summary" text={analysis.summary} />
            {analysis.status && <SoftBlurText as="p" className="ai-status" text={analysis.status} delay={0.08} />}
            <AIGoalCard goal={goal} unit={data.account.unit} />
            <WeightTrendChart records={data.records} unit={data.account.unit} />
            <div className="ai-advice-grid">
              {sections.map((section, sectionIndex) => (
                <article key={section.key}>
                  <header><span>{section.icon}</span><h2><SoftBlurText text={section.title} delay={0.12 + sectionIndex * 0.06} /></h2></header>
                  <ul>{section.items.map((item, itemIndex) => (
                    <li key={item}><SoftBlurText text={item} delay={0.16 + sectionIndex * 0.06 + itemIndex * 0.04} /></li>
                  ))}</ul>
                </article>
              ))}
            </div>
            <p className="ai-disclaimer">{t("aiDisclaimer")}</p>
            {analyzeControls}
            <div className="ai-error" role={error ? "alert" : "status"}>{error}</div>
          </motion.section>
        )}
      </div>
      <AnimatePresence>
        {preciseField === "targetWeight" && (
          <WeightSheet key="targetWeight" target existingGrams={targetWeightGrams} unit={normalizedUnit} busy={false}
            onCancel={() => setPreciseField(null)}
            onSave={({ weightGrams }) => { setTargetWeightGrams(weightGrams); setPreciseField(null); }}
          />
        )}
        {preciseField && preciseField !== "targetWeight" && (
          <WeightSheet key={preciseField} numeric={preciseField === "height"
              ? { label: t("height"), value: heightCm, unit: "cm", minimum: 120, maximum: 230, decimalPlaces: 0 }
              : { label: t(preciseField), value: preciseField === "bodyFat" ? bodyFatPercent : targetBodyFatPercent, unit: "%", minimum: 3, maximum: 60, decimalPlaces: 1 }}
            busy={false} onCancel={() => setPreciseField(null)}
            onSave={({ numericValue }) => {
              if (preciseField === "height") setHeightCm(numericValue);
              else if (preciseField === "bodyFat") setBodyFatPercent(numericValue);
              else setTargetBodyFatPercent(numericValue);
              setPreciseField(null);
            }}
          />
        )}
      </AnimatePresence>
    </motion.main>
  );
}

function DonationPage({ data, onBack }) {
  const { t } = useI18n();
  const [method, setMethod] = useState("wechat");
  const [copyStatus, setCopyStatus] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [thanksCopy] = useState(
    () => {
      const copies = t("donationThanks");
      return copies[Math.floor(Math.random() * copies.length)];
    },
  );
  const [visibleThanksLength, setVisibleThanksLength] = useState(0);
  const isWechat = method === "wechat";

  useEffect(() => {
    setQrFailed(false);
  }, [method]);

  useEffect(() => {
    const characters = Array.from(thanksCopy);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisibleThanksLength(characters.length);
      return undefined;
    }
    setVisibleThanksLength(0);
    let intervalId;
    const startId = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setVisibleThanksLength((length) => {
          if (length >= characters.length) {
            window.clearInterval(intervalId);
            return length;
          }
          return length + 1;
        });
      }, 32);
    }, 160);
    return () => {
      window.clearTimeout(startId);
      window.clearInterval(intervalId);
    };
  }, [thanksCopy]);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  const copyAuthorWechat = async () => {
    try {
      await copyText("yanghaoleng");
      setCopyStatus(t("wechatCopied"));
      playSfx("success");
    } catch {
      setCopyStatus(t("wechatCopyFailed"));
      playSfx("error");
    }
  };

  return (
    <motion.main
      className="settings-shell donation-shell"
      data-analytics-page="donation"
      data-theme={data.account.theme || "rose"}
      data-font={data.account.fontStyle || "system"}
      data-page-leaving={isLeaving}
      initial={SETTINGS_PAGE_ENTER}
      animate={isLeaving ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => { if (isLeaving) onBack(); }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={t("backSettings")} disabled={isLeaving} onClick={() => setIsLeaving(true)}><ArrowLeft /></button>
        <div><strong>{t("donateAuthor")}</strong></div>
      </header>

      <div className="donation-page-content">
        <section className="settings-section donation-card" aria-labelledby="donation-message">
          <span className="donation-heart" aria-hidden="true"><Heart /></span>
          <p id="donation-message" className="donation-intro">{t("donationIntro")}</p>
          <Calligraph
            as="p"
            className="donation-thanks-copy"
            variant="text"
            animation="smooth"
            drift={{ x: 0, y: 12 }}
            trend={1}
            autoSize={false}
            style={{ display: "flex", flexWrap: "wrap" }}
          >{Array.from(thanksCopy).slice(0, visibleThanksLength).join("")}</Calligraph>

          <div className="donation-tabs" role="tablist" aria-label={t("donationMethod")}>
            <button
              id="donation-tab-wechat"
              data-sfx="select"
              type="button"
              role="tab"
              aria-selected={isWechat}
              aria-controls="donation-qr-panel"
              className={isWechat ? "is-selected" : ""}
              onClick={() => setMethod("wechat")}
            ><WechatLogo />{t("wechat")}</button>
            <button
              id="donation-tab-alipay"
              data-sfx="select"
              type="button"
              role="tab"
              aria-selected={!isWechat}
              aria-controls="donation-qr-panel"
              className={!isWechat ? "is-selected" : ""}
              onClick={() => setMethod("alipay")}
            ><span className="alipay-mark" aria-hidden="true">支</span>{t("alipay")}</button>
          </div>

          <div
            id="donation-qr-panel"
            className="donation-qr-panel"
            role="tabpanel"
            aria-labelledby={isWechat ? "donation-tab-wechat" : "donation-tab-alipay"}
          >
            {!qrFailed ? (
              <img
                key={method}
                src={`${import.meta.env.BASE_URL}donate/${isWechat ? "wechat-appreciation-code.jpg" : "alipay-qr.webp"}`}
                alt={isWechat ? t("wechatQrAlt") : t("alipayQrAlt")}
                onError={() => setQrFailed(true)}
                draggable="false"
              />
            ) : (
              <p className="donation-qr-error" role="alert">{t("donationQrFailed")}</p>
            )}
          </div>
          <p className="donation-contact">
            {t("contactIntro")}
            <button data-sfx="copy" type="button" onClick={copyAuthorWechat}>{t("copyWechat")}</button>
          </p>
          <p className="donation-copy-status" role="status" aria-live="polite">{copyStatus}</p>
        </section>
      </div>
    </motion.main>
  );
}

function ContactCopyButton({ label, value, onCopy }) {
  const pressStartedAtRef = useRef(null);
  const longPressCopiedRef = useRef(false);

  const copyValue = () => {
    longPressCopiedRef.current = true;
    void onCopy(label, value);
  };

  const startLongPress = () => {
    longPressCopiedRef.current = false;
    pressStartedAtRef.current = window.performance.now();
  };

  const finishLongPress = () => {
    if (pressStartedAtRef.current !== null
      && window.performance.now() - pressStartedAtRef.current >= 480
      && !longPressCopiedRef.current) {
      copyValue();
    }
    pressStartedAtRef.current = null;
  };

  return (
    <button
      className="about-contact-button"
      data-sfx="copy"
      type="button"
      aria-label={`${label}：${value}`}
      onPointerDown={startLongPress}
      onPointerUp={finishLongPress}
      onPointerCancel={() => { pressStartedAtRef.current = null; }}
      onPointerLeave={() => { pressStartedAtRef.current = null; }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!longPressCopiedRef.current) copyValue();
      }}
      onClick={() => {
        if (longPressCopiedRef.current) {
          longPressCopiedRef.current = false;
          return;
        }
        void onCopy(label, value);
      }}
    >
      <span>{label}</span>
      <strong>{value}</strong>
    </button>
  );
}

function AboutPage({ data, onBack, standalone = false }) {
  const { language, t } = useI18n();
  const [isLeaving, setIsLeaving] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [visiblePositionLength, setVisiblePositionLength] = useState(0);
  const theme = data?.account?.theme || "rose";
  const fontStyle = data?.account?.fontStyle || "system";
  const positionCopy = t("productPositionText");

  useEffect(() => {
    const characters = Array.from(positionCopy);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisiblePositionLength(characters.length);
      return undefined;
    }
    setVisiblePositionLength(0);
    let intervalId;
    const startId = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setVisiblePositionLength((length) => {
          if (length >= characters.length) {
            window.clearInterval(intervalId);
            return length;
          }
          return length + 1;
        });
      }, ABOUT_POSITION_REVEAL_INTERVAL_MS);
    }, ABOUT_POSITION_REVEAL_DELAY_MS);
    return () => {
      window.clearTimeout(startId);
      window.clearInterval(intervalId);
    };
  }, [positionCopy]);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  const copyContact = async (label, value) => {
    try {
      await copyText(value);
      setCopyStatus(t("contactCopied", { label }));
      playSfx("success");
    } catch {
      setCopyStatus(t("copyFailed"));
      playSfx("error");
    }
  };

  const leave = () => {
    if (standalone) {
      window.location.assign("/");
      return;
    }
    setIsLeaving(true);
  };

  return (
    <motion.main
      className="settings-shell about-shell"
      data-analytics-page="about"
      data-theme={theme}
      data-font={fontStyle}
      data-page-leaving={isLeaving}
      initial={SETTINGS_PAGE_ENTER}
      animate={isLeaving ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => { if (isLeaving) onBack?.(); }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={standalone ? t("backCalendar") : t("backSettings")} disabled={isLeaving} onClick={leave}><ArrowLeft /></button>
        <div><strong>{t("aboutPrivacy")}</strong></div>
      </header>

      <div className="about-page-content">
        <section className="settings-section about-section about-positioning" aria-label={t("aboutPrivacy")}>
          {positionCopy.split("\n").map((paragraph, index, paragraphs) => {
            const paragraphStart = paragraphs.slice(0, index).reduce((length, item) => length + Array.from(item).length + 1, 0);
            const visibleLength = Math.max(0, visiblePositionLength - paragraphStart);
            const visibleParagraph = Array.from(paragraph).slice(0, visibleLength).join("");
            return (
              <Calligraph
                as="p"
                className="about-position-copy"
                key={`${language}-${index}`}
                variant="text"
                animation="smooth"
                drift={{ x: 0, y: 12 }}
                trend={1}
                autoSize={false}
                style={{ display: "flex", flexWrap: "wrap" }}
              >{visibleParagraph}</Calligraph>
            );
          })}
        </section>
        <section className="settings-section about-section" aria-labelledby="about-highlights-title">
          <h2 id="about-highlights-title">{t("productHighlights")}</h2>
          <ul className="about-highlights">
            <li>{t("highlightSync")}</li>
            <li>{t("highlightExport")}</li>
            <li>{t("highlightDaily")}</li>
            <li>{t("highlightFocused")}</li>
            <li>{t("highlightPlatform")}</li>
          </ul>
          <div className="about-thanks">
            <Heart aria-hidden="true" />
            <p><strong>{t("specialThanks")}</strong><span>{t("jennieThanks")}</span></p>
          </div>
        </section>

        <section className="settings-section about-section privacy-section" aria-labelledby="privacy-title">
          <div className="about-section-heading">
            <ShieldCheck aria-hidden="true" />
            <h2 id="privacy-title">{t("privacy")}</h2>
          </div>
          <p className="privacy-promise">{t("privacyPromise")}</p>
          <h3>{t("storedData")}</h3>
          <ul>
            <li>{t("storedAccount")}</li>
            <li>{t("storedRecords")}</li>
            <li>{t("storedTechnical")}</li>
            <li>{t("storedAi")}</li>
          </ul>
          <h3>{t("deletionTitle")}</h3>
          <p>{t("deletionText")}</p>
          <div className="about-contact-list">
            <ContactCopyButton label={t("wechat")} value="yanghaoleng" onCopy={copyContact} />
            <ContactCopyButton label={t("email")} value="yanghaoleng@icloud.com" onCopy={copyContact} />
          </div>
          <p className="about-contact-status" role="status" aria-live="polite">{copyStatus}</p>
          <a className="about-author-link" href="https://www.mikeywa.icu" target="_blank" rel="noreferrer">
            <span>{t("authorHomepage")}</span>
            <strong>mikeywa.icu</strong>
          </a>
        </section>
      </div>
    </motion.main>
  );
}

function LanguageOptions({ value, busy, onChange }) {
  const { t } = useI18n();
  return (
    <div className="language-options" role="radiogroup" aria-label={t("language")}>
      {LANGUAGES.map((item) => (
        <button
          key={item.id}
          id={`language-${item.id}`}
          type="button"
          role="radio"
          aria-checked={value === item.id}
          className={value === item.id ? "is-selected" : ""}
          disabled={busy}
          onClick={() => onChange(item.id)}
        >{item.label}</button>
      ))}
    </div>
  );
}

function UnitOptions({ value, busy, onChange }) {
  const { t } = useI18n();
  return (
    <div className="unit-options" role="radiogroup" aria-label={t("unit")}>
      {WEIGHT_UNITS.map((item) => (
        <button
          key={item.id}
          id={`unit-${item.id}`}
          type="button"
          role="radio"
          aria-checked={value === item.id}
          className={value === item.id ? "is-selected" : ""}
          disabled={busy}
          onClick={() => onChange(item.id)}
        >
          <strong>{t(item.labelKey)}</strong>
          <small>{t(item.hintKey)}</small>
        </button>
      ))}
    </div>
  );
}

function drawCroppedIcon(canvas, image, zoom, offsetX, offsetY, size = 512) {
  if (!canvas || !image?.naturalWidth || !image?.naturalHeight) return;
  const safeZoom = Math.min(3, Math.max(1, Number(zoom) || 1));
  const sourceSide = Math.min(image.naturalWidth, image.naturalHeight) / safeZoom;
  const centerX = image.naturalWidth / 2
    + (Number(offsetX) / 100) * Math.max(0, (image.naturalWidth - sourceSide) / 2);
  const centerY = image.naturalHeight / 2
    + (Number(offsetY) / 100) * Math.max(0, (image.naturalHeight - sourceSide) / 2);
  const sourceX = Math.min(image.naturalWidth - sourceSide, Math.max(0, centerX - sourceSide / 2));
  const sourceY = Math.min(image.naturalHeight - sourceSide, Math.max(0, centerY - sourceSide / 2));
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, size, size);
  context.drawImage(image, sourceX, sourceY, sourceSide, sourceSide, 0, 0, size, size);
}

function SettingsTipKit({ kind, appIconPreference, onPrimary, onDismiss }) {
  const { t } = useI18n();
  const isSync = kind === "sync";
  const homeIconSource = isSync ? null : appIconSource(appIconPreference);
  const showIcon = isSync || Boolean(homeIconSource);
  return (
    <motion.section
      key={kind}
      className={`settings-tip-kit ${showIcon ? "" : "is-iconless"}`}
      initial={{ opacity: 0, y: -12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 380, damping: 28 }}
      aria-label={t(isSync ? "syncTipTitle" : "homeTipTitle")}
    >
      {showIcon && (
        <span className={`settings-tip-icon ${isSync ? "" : "has-app-icon"}`}>
          {isSync ? <Warning /> : <AppIcon source={homeIconSource} />}
        </span>
      )}
      <div>
        <strong>{t(isSync ? "syncTipTitle" : "homeTipTitle")}</strong>
        <p>{t(isSync ? "syncTipText" : "homeTipText")}</p>
        <div className="settings-tip-actions">
          <button type="button" className="tip-primary-action" onClick={onPrimary}>
            {t(isSync ? "goEnableSync" : "seeHomeSetup")}<ArrowRight />
          </button>
          <button type="button" className="tip-dismiss-action" onClick={onDismiss}>{t("doNotRemind")}</button>
        </div>
      </div>
    </motion.section>
  );
}

function AppearancePage({ data, preference, onChange, onBack, focusInstall = false }) {
  const { t } = useI18n();
  const [isLeaving, setIsLeaving] = useState(false);
  const [cropSource, setCropSource] = useState("");
  const [cropReady, setCropReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [error, setError] = useState("");
  const cropImageRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const installRef = useRef(null);

  useLayoutEffect(() => {
    const positionPage = () => {
      if (focusInstall && installRef.current) {
        installRef.current.scrollIntoView({ block: "start", behavior: "auto" });
      } else {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
    };
    positionPage();
    const frame = window.requestAnimationFrame(positionPage);
    return () => window.cancelAnimationFrame(frame);
  }, [focusInstall]);

  useEffect(() => {
    if (!cropSource) {
      cropImageRef.current = null;
      setCropReady(false);
      return undefined;
    }
    let active = true;
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      cropImageRef.current = image;
      setCropReady(true);
    };
    image.onerror = () => {
      if (!active) return;
      setError(t("iconReadFailed"));
      setCropSource("");
    };
    image.src = cropSource;
    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
    };
  }, [cropSource, t]);

  useEffect(() => {
    if (!cropReady) return;
    drawCroppedIcon(previewCanvasRef.current, cropImageRef.current, zoom, offsetX, offsetY, 512);
  }, [cropReady, offsetX, offsetY, zoom]);

  const selectPreference = (nextPreference) => {
    setError("");
    if (!onChange(nextPreference)) setError(t("iconSaveFailed"));
  };

  const chooseFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > MAX_CUSTOM_ICON_FILE_BYTES) {
      setError(t("iconFileInvalid"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
      setError("");
      setCropSource(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => setError(t("iconReadFailed"));
    reader.readAsDataURL(file);
  };

  const saveCrop = () => {
    if (!cropImageRef.current) return;
    const output = document.createElement("canvas");
    drawCroppedIcon(output, cropImageRef.current, zoom, offsetX, offsetY, 512);
    const source = output.toDataURL("image/webp", 0.86);
    if (onChange({ id: "custom", src: source })) {
      setCropSource("");
      setError("");
      playSfx("success");
    } else {
      setError(t("iconSaveFailed"));
    }
  };

  return (
    <motion.main
      className="settings-shell appearance-shell"
      data-theme={data.account.theme || "rose"}
      data-font={data.account.fontStyle || "system"}
      data-page-leaving={isLeaving}
      initial={SETTINGS_PAGE_ENTER}
      animate={isLeaving ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => { if (isLeaving) onBack(); }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={t("backSettings")} disabled={isLeaving} onClick={() => setIsLeaving(true)}><ArrowLeft /></button>
        <div><strong>{t("personalAppearance")}</strong></div>
      </header>

      <div className="appearance-content">
        <section className="settings-section appearance-card" aria-labelledby="app-icon-title">
          <div className="appearance-heading">
            <div><h2 id="app-icon-title">{t("customAppIcon")}</h2><p>{t("customAppIconHint")}</p></div>
            <ImageSquare aria-hidden="true" />
          </div>
          <div className="app-icon-options" role="radiogroup" aria-label={t("customAppIcon")}>
            {APP_ICON_CHOICES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={preference?.id === item.id}
                className={preference?.id === item.id ? "is-selected" : ""}
                onClick={() => selectPreference({ id: item.id })}
              >
                <img src={item.src} alt="" />
                <span>{t(item.labelKey)}</span>
              </button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={preference?.id === "none"}
              className={`app-icon-none ${preference?.id === "none" ? "is-selected" : ""}`}
              onClick={() => selectPreference({ id: "none" })}
            >
              <span className="app-icon-none-preview"><X /></span>
              <span>{t("iconNone")}</span>
            </button>
            <button type="button" className="app-icon-upload" onClick={() => fileInputRef.current?.click()}>
              <span className="app-icon-upload-preview">
                {preference?.id === "custom" ? <img src={preference.src} alt="" /> : <UploadSimple />}
              </span>
              <span>{t(preference?.id === "custom" ? "replaceCustomIcon" : "uploadCustomIcon")}</span>
            </button>
          </div>
          <input ref={fileInputRef} className="visually-hidden" type="file" accept="image/*" onChange={chooseFile} />
          <p className="appearance-local-note">{t("iconLocalOnly")}</p>
          <div className="appearance-error" role={error ? "alert" : "status"}>{error}</div>

          {cropSource && (
            <motion.div className="icon-cropper" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <canvas ref={previewCanvasRef} aria-label={t("cropPreview")} />
              <div className="icon-crop-controls">
                <label><span>{t("cropZoom")}</span><input type="range" min="1" max="3" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
                <label><span>{t("cropHorizontal")}</span><input type="range" min="-100" max="100" value={offsetX} onChange={(event) => setOffsetX(Number(event.target.value))} /></label>
                <label><span>{t("cropVertical")}</span><input type="range" min="-100" max="100" value={offsetY} onChange={(event) => setOffsetY(Number(event.target.value))} /></label>
              </div>
              <div className="icon-crop-actions">
                <button type="button" className="secondary-button" onClick={() => setCropSource("")}>{t("cancel")}</button>
                <button type="button" className="primary-button" disabled={!cropReady} onClick={saveCrop}>{t("useThisIcon")}</button>
              </div>
            </motion.div>
          )}
        </section>

        <section ref={installRef} id="add-to-home-screen" className="settings-section install-tip-section" aria-labelledby="install-tip-title">
          <div className="appearance-heading">
            <div><h2 id="install-tip-title">{t("addToHomeTitle")}</h2><p>{t("addToHomeLead")}</p></div>
            <UploadSimple aria-hidden="true" />
          </div>
          <ol>
            <li>{t("addToHomeStep1")}</li>
            <li>{t("addToHomeStep2")}</li>
            <li>{t("addToHomeStep3")}</li>
          </ol>
          <p>{t("addToHomeIconNote")}</p>
        </section>
      </div>
    </motion.main>
  );
}

function SettingsPage({
  data,
  view,
  busy,
  notice,
  accountPasscode,
  onBack,
  onNavigate,
  onThemeChange,
  onFontChange,
  onSoundChange,
  onUnitChange,
  onLanguageChange,
  onDisplayNameChange,
  onPasscodeChange,
  onPhoneLast4Change,
  onAnalyze,
  onExport,
  onLogout,
  onDelete,
  onCreateCloudAccount,
  onLoginCloudAccount,
  onMergeCloudData,
  onCloudConnected,
  appIconPreference,
  onAppIconChange,
}) {
  const { t } = useI18n();
  const [nickname, setNickname] = useState(data.account.displayName || "");
  const [isLeaving, setIsLeaving] = useState(false);
  const [pendingView, setPendingView] = useState(null);
  const settingsScrollRef = useRef(0);
  const previousViewRef = useRef(view);
  const [appearanceTarget, setAppearanceTarget] = useState(null);
  const [syncTipHandled, setSyncTipHandled] = useState(
    () => readLocalFlag(SYNC_TIP_HANDLED_PREFIX, data.account.userId),
  );
  const [homeTipDismissed, setHomeTipDismissed] = useState(
    () => readLocalFlag(HOME_TIP_DISMISSED_PREFIX, data.account.userId),
  );
  const soundEnabled = data.account.soundEnabled !== false;
  const normalizedNickname = nickname.trim();
  const returningFromChild = view === "settings" && previousViewRef.current !== "settings";

  useEffect(() => {
    setNickname(data.account.displayName || "");
  }, [data.account.displayName]);

  useEffect(() => {
    setSyncTipHandled(readLocalFlag(SYNC_TIP_HANDLED_PREFIX, data.account.userId));
    setHomeTipDismissed(readLocalFlag(HOME_TIP_DISMISSED_PREFIX, data.account.userId));
  }, [data.account.userId]);

  useLayoutEffect(() => {
    if (!returningFromChild) return undefined;
    const restoreScroll = () => {
      window.scrollTo({ top: settingsScrollRef.current, left: 0, behavior: "auto" });
    };
    restoreScroll();
    const frame = window.requestAnimationFrame(restoreScroll);
    return () => window.cancelAnimationFrame(frame);
  }, [returningFromChild]);

  useEffect(() => {
    previousViewRef.current = view;
  }, [view]);

  const toggleSounds = () => {
    onSoundChange(!soundEnabled);
  };

  const leaveSettings = (destination) => {
    if (isLeaving) return;
    if (destination !== "calendar") settingsScrollRef.current = window.scrollY;
    setPendingView(destination);
    setIsLeaving(true);
  };

  const finishSettingsExit = () => {
    if (!isLeaving) return;
    if (pendingView === "calendar") {
      onBack();
      return;
    }
    onNavigate(pendingView);
    setPendingView(null);
    setIsLeaving(false);
  };

  if (view === "ai") {
    return <AIAnalysisPage data={data} onBack={onBack} onAnalyze={onAnalyze} />;
  }

  if (view === "sync") {
    return (
      <CloudSyncPage
        data={data}
        busy={busy}
        accountPasscode={accountPasscode}
        onBack={onBack}
        onCreateCloudAccount={onCreateCloudAccount}
        onLoginCloudAccount={onLoginCloudAccount}
        onMergeCloudData={onMergeCloudData}
        onCloudConnected={onCloudConnected}
        onPasscodeChange={onPasscodeChange}
        onPhoneLast4Change={onPhoneLast4Change}
        onLogout={onLogout}
        onDelete={onDelete}
      />
    );
  }

  if (view === "donation") {
    return <DonationPage data={data} onBack={onBack} />;
  }

  if (view === "about") {
    return <AboutPage data={data} onBack={onBack} />;
  }

  if (view === "appearance") {
    return (
      <AppearancePage
        data={data}
        preference={appIconPreference}
        onChange={onAppIconChange}
        onBack={onBack}
        focusInstall={appearanceTarget === "install"}
      />
    );
  }

  const showSyncTip = data.account.syncEnabled === false && !syncTipHandled;
  const showHomeTip = !showSyncTip && !homeTipDismissed;
  const handleSyncTip = (openSync) => {
    writeLocalFlag(SYNC_TIP_HANDLED_PREFIX, data.account.userId);
    setSyncTipHandled(true);
    if (openSync) leaveSettings("sync");
  };
  const handleHomeTip = (openInstructions) => {
    writeLocalFlag(HOME_TIP_DISMISSED_PREFIX, data.account.userId);
    setHomeTipDismissed(true);
    if (openInstructions) {
      setAppearanceTarget("install");
      leaveSettings("appearance");
    }
  };

  return (
    <motion.main
      className="settings-shell"
      data-analytics-page="settings"
      data-theme={data.account.theme || "rose"}
      data-font={data.account.fontStyle || "system"}
      data-page-leaving={isLeaving}
      initial={returningFromChild ? SETTINGS_PAGE_RETURN_ENTER : SETTINGS_PAGE_ENTER}
      animate={isLeaving ? (pendingView === "calendar" ? SETTINGS_PAGE_EXIT_BACK : SETTINGS_PAGE_EXIT_FORWARD) : SETTINGS_PAGE_ACTIVE}
      transition={SETTINGS_PAGE_TRANSITION}
      onAnimationComplete={() => {
        finishSettingsExit();
      }}
    >
      <header className="settings-header">
        <button data-sfx="back" type="button" className="icon-button" aria-label={t("backCalendar")} disabled={isLeaving} onClick={() => leaveSettings("calendar")}><ArrowLeft /></button>
        <div><strong>{t("settings")}</strong></div>
      </header>

      <div className="settings-content">
        <AnimatePresence mode="wait">
          {showSyncTip ? (
            <SettingsTipKit key="sync" kind="sync" appIconPreference={appIconPreference} onPrimary={() => handleSyncTip(true)} onDismiss={() => handleSyncTip(false)} />
          ) : showHomeTip ? (
            <SettingsTipKit key="home" kind="home" appIconPreference={appIconPreference} onPrimary={() => handleHomeTip(true)} onDismiss={() => handleHomeTip(false)} />
          ) : null}
        </AnimatePresence>
        <section className="settings-section settings-group" aria-label={t("styleSettings")}>
          <div className="settings-subsection">
            <h3>{t("backgroundColor")}</h3>
            <ThemeOptions value={data.account.theme} onChange={onThemeChange} />
          </div>
          <div className="settings-subsection">
            <h3>{t("fontStyle")}</h3>
            <FontOptions value={data.account.fontStyle || "system"} unit={data.account.unit} onChange={onFontChange} />
          </div>
          <div className="settings-subsection unit-section">
            <div className="settings-subsection-heading">
              <h3>{t("unit")}</h3>
              <Gauge aria-hidden="true" />
            </div>
            <UnitOptions value={normalizeWeightUnit(data.account.unit)} busy={busy} onChange={onUnitChange} />
          </div>
          <div className="settings-subsection language-section">
            <div className="settings-subsection-heading">
              <h3>{t("language")}</h3>
              <Translate aria-hidden="true" />
            </div>
            <LanguageOptions value={data.account.language || DEFAULT_LANGUAGE} busy={busy} onChange={onLanguageChange} />
          </div>
          <div className="settings-subsection appearance-entry-section">
            <button data-sfx="open" id="settings-appearance" type="button" className="settings-row" onClick={() => {
              setAppearanceTarget(null);
              leaveSettings("appearance");
            }}>
              <span className={`settings-row-icon current-app-icon ${appIconSource(appIconPreference) ? "" : "is-empty"}`}>
                {appIconSource(appIconPreference)
                  ? <AppIcon source={appIconSource(appIconPreference)} />
                  : <X />}
              </span>
              <span><strong>{t("personalAppearance")}</strong></span>
              <CaretRight />
            </button>
          </div>
          <div className="settings-subsection">
            <h3>{t("sound")}</h3>
            <button
              id="settings-sound"
              type="button"
              className="settings-row"
              aria-pressed={soundEnabled}
              onClick={toggleSounds}
            >
              <span className="settings-row-icon">{soundEnabled ? <SpeakerHigh /> : <SpeakerSlash />}</span>
              <span><strong>{t("operationSounds")}</strong></span>
              <span className={`settings-toggle ${soundEnabled ? "is-on" : ""}`} aria-hidden="true"><i /></span>
            </button>
          </div>
        </section>

        <section className="settings-section settings-group" aria-label={t("account")}>
          <label className="nickname-settings-field">
            <span>{t("nickname")}</span>
            <div>
              <input
                id="settings-nickname"
                type="text"
                value={nickname}
                maxLength={10}
                placeholder={t("notFilled")}
                autoComplete="nickname"
                onChange={(event) => {
                  playSfx("typing");
                  setNickname(limitCharacters(event.target.value, 10));
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && normalizedNickname !== (data.account.displayName || "")) {
                    event.preventDefault();
                    void onDisplayNameChange(nickname);
                  }
                }}
                disabled={busy}
              />
              <button
                data-sfx="success"
                id="settings-nickname-save"
                type="button"
                className="secondary-button"
                disabled={busy || normalizedNickname === (data.account.displayName || "")}
                onClick={() => onDisplayNameChange(nickname)}
              >{busy ? t("saving") : t("save")}</button>
            </div>
          </label>
          <div className="settings-row-stack account-row-stack">
            <button data-sfx="complete" id="settings-export" type="button" className="settings-row" onClick={onExport}>
              <span className="settings-row-icon"><DownloadSimple /></span>
              <span><strong>{t("exportData")}</strong><small>{t("exportHint", { count: data.records.length })}</small></span>
              <CaretRight />
            </button>
            <button data-sfx="open" data-analytics-target="cloud-sync" id="settings-cloud-sync" type="button" className="settings-row" onClick={() => leaveSettings("sync")}>
              <span className="settings-row-icon"><Cloud /></span>
              <span><strong>{t("cloudSync")}</strong></span>
              <CaretRight />
            </button>
          </div>
        </section>

        <section className="settings-section settings-group" aria-label={t("supportAndAbout")}>
          <div className="settings-row-stack support-row-stack">
            <button data-sfx="open" data-analytics-target="donation" id="settings-donation" type="button" className="settings-row" onClick={() => leaveSettings("donation")}>
              <span className="settings-row-icon"><Heart /></span>
              <span><strong>{t("donateAuthor")}</strong></span>
              <CaretRight />
            </button>
            <button data-sfx="open" data-analytics-target="about" id="settings-about" type="button" className="settings-row" onClick={() => leaveSettings("about")}>
              <span className="settings-row-icon"><ShieldCheck /></span>
              <span><strong>{t("aboutPrivacy")}</strong></span>
              <CaretRight />
            </button>
          </div>
        </section>

      </div>

      <div className="toast" role="status" aria-live="polite" data-visible={Boolean(notice)}>{notice}</div>
    </motion.main>
  );
}

function ScaleDay({ cell, record, unit, todayKey, onSelect, recentlyUpdated, animateTodayPrompt }) {
  const { language, t } = useI18n();
  const [blocked, setBlocked] = useState(false);
  if (!cell) return <div className="day-cell empty" aria-hidden="true" />;
  const unavailable = cell.key > todayKey;
  const delta = record?.deltaGrams || 0;
  const unitSymbol = weightUnitSymbol(unit);
  const isTodayPrompt = animateTodayPrompt && cell.key === todayKey && !record;
  const changeLabel = record?.isFirstRecord
    ? t("start")
    : delta === 0
      ? `${t("comparedSame")} ${formatWeight(Math.abs(delta), unit)} ${unitSymbol}`
      : `${t(delta > 0 ? "comparedIncrease" : "comparedDecrease")} ${formatWeight(Math.abs(delta), unit)} ${unitSymbol}`;
  const label = record
    ? `${formatLocaleDate(cell.key, language)}, ${formatWeight(record.weightGrams, unit)} ${unitSymbol}, ${changeLabel}`
    : `${formatLocaleDate(cell.key, language)}, ${unavailable ? t("unavailable") : t("noRecord")}`;

  const selectDate = () => {
    if (!unavailable) {
      onSelect(cell.key);
      return;
    }
    setBlocked(false);
    window.requestAnimationFrame(() => setBlocked(true));
  };

  return (
    <button
      id={`day-${cell.key}`}
      type="button"
      className={`day-cell ${record ? "recorded" : ""} ${unavailable ? "is-unavailable" : ""} ${blocked ? "is-blocked" : ""} ${recentlyUpdated ? "is-just-saved" : ""} ${isTodayPrompt ? "is-today-prompt" : ""}`}
      data-unit={normalizeWeightUnit(unit)}
      aria-disabled={unavailable}
      data-sfx={unavailable ? "blocked" : "open"}
      onClick={selectDate}
      onAnimationEnd={() => setBlocked(false)}
      aria-label={label}
    >
      <span className="scale-face">
        {record ? (
          <>
            <Calligraph as="strong" variant="number" animation="bouncy" initial={recentlyUpdated} autoSize={false}>{formatWeight(record.weightGrams, unit)}</Calligraph>
            <span className={`delta ${delta > 0 ? "rise" : delta < 0 ? "fall" : "same"}`}>
              {delta > 0 && <CaretUp weight="bold" />}
              {delta < 0 && <CaretDown weight="bold" />}
              <Calligraph variant={record.isFirstRecord ? "text" : "number"} animation="bouncy" initial={recentlyUpdated} autoSize={false}>
                {record.isFirstRecord ? t("start") : `${formatWeight(Math.abs(delta), unit)}${unitSymbol}`}
              </Calligraph>
            </span>
          </>
        ) : (
          <Gauge className="empty-gauge" />
        )}
      </span>
      <b className="day-number">{String(cell.day).padStart(2, "0")}</b>
    </button>
  );
}

function CalendarApp({
  initialData,
  demo = false,
  mode = demo ? "demo" : "cloud",
  accountPasscode = "",
  onOpenAccount,
  onLogout,
  onDeleted,
  onPasscodeChanged,
  onLocalDataChange,
  onCloudConnected,
}) {
  const { language, setLanguage, t } = useI18n();
  const isDemo = demo || mode === "demo";
  const [data, setData] = useState(() => calendarDataWithCachedReport(normalizeCalendarData(initialData, { syncEnabled: mode === "cloud" })));
  const isCloud = !isDemo && data.account.syncEnabled !== false;
  const isLocal = !isDemo && !isCloud;
  const [appIconPreference, setAppIconPreference] = useState(
    () => loadAppIconPreference(initialData?.account?.userId),
  );
  const [showSettingsDot, setShowSettingsDot] = useState(false);
  const [month, setMonth] = useState(() => isDemo ? new Date(2026, 6, 1) : startOfMonth(new Date()));
  const [monthDirection, setMonthDirection] = useState(1);
  const [selectedDate, setSelectedDate] = useState(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [feedbackDate, setFeedbackDate] = useState(null);
  const [settingsView, setSettingsView] = useState(() => isDemo ? null : settingsHistoryView());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [animateTodayPrompt, setAnimateTodayPrompt] = useState(true);
  const [demoCtaAttention, setDemoCtaAttention] = useState(false);
  const pendingSaveRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const todayKey = toDateKey(new Date());
  const effectiveTodayKey = isDemo ? "2026-07-31" : todayKey;
  const needsInitial = !data.account.initialWeightGrams || !data.account.initialDate;
  const records = useMemo(() => recordsWithDeltas(data.records), [data.records]);
  const recordMap = useMemo(() => new Map(records.map((item) => [item.date, item])), [records]);
  const cells = useMemo(() => {
    const monthCells = calendarCells(month);
    return monthCells.length === 42
      ? monthCells
      : [...monthCells, ...Array.from({ length: 42 - monthCells.length }, () => null)];
  }, [month]);
  const selectedRecord = selectedDate ? recordMap.get(selectedDate) : null;
  const currentMonth = startOfMonth(parseDateKey(effectiveTodayKey));
  const currentTheme = THEMES.find((item) => item.id === data.account.theme) || THEMES[0];
  const selectedAppIconSource = appIconSource(appIconPreference);
  const currentUnit = normalizeWeightUnit(data.account.unit);
  const currentUnitSymbol = weightUnitSymbol(currentUnit);
  const canGoNext = isDemo || isMonthAfter(currentMonth, month);
  const isViewingCurrentMonth = month.getFullYear() === currentMonth.getFullYear()
    && month.getMonth() === currentMonth.getMonth();
  const titleDisplayName = data.account.displayName
    && ["zh-CN", "zh-HK", "zh-TW", "ja", "ko"].includes(language)
    && /[A-Za-z]$/.test(data.account.displayName)
      ? `${data.account.displayName} `
      : data.account.displayName;
  const calendarTitle = isDemo
    ? t("appName")
    : titleDisplayName
      ? t("namedCalendar", { name: titleDisplayName })
      : isLocal
        ? t("anonymousCalendar")
        : t("myCalendar");
  const showSettings = settingsView !== null;

  useEffect(() => {
    if (isDemo) return undefined;
    const handleHistoryNavigation = (event) => {
      setSettingsView(settingsHistoryView(event.state));
    };
    window.addEventListener("popstate", handleHistoryNavigation);
    return () => window.removeEventListener("popstate", handleHistoryNavigation);
  }, [isDemo]);

  useEffect(() => {
    const accountLanguage = normalizeLanguage(data.account.language || language);
    if (accountLanguage !== language) setLanguage(accountLanguage);
  }, [data.account.language, language, setLanguage]);

  useEffect(() => {
    setAppIconPreference(loadAppIconPreference(data.account.userId));
  }, [data.account.userId]);

  useEffect(() => {
    if (!isLocal || readLocalFlag(SETTINGS_SEEN_PREFIX, data.account.userId)) {
      setShowSettingsDot(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setShowSettingsDot(true), 2000);
    return () => window.clearTimeout(timer);
  }, [data.account.userId, isLocal]);

  useEffect(() => {
    if (!isLocal || settingsView === null) return;
    writeLocalFlag(SETTINGS_SEEN_PREFIX, data.account.userId);
    setShowSettingsDot(false);
  }, [data.account.userId, isLocal, settingsView]);

  useEffect(() => {
    const favicon = document.querySelector('link[data-dynamic-favicon]');
    const appleTouchIcon = document.querySelector('link[data-dynamic-apple-touch-icon]');
    const browserIconSource = selectedAppIconSource || "/app-icon.webp";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", currentTheme.color);
    document.documentElement.style.backgroundColor = currentTheme.color;
    document.body.style.backgroundColor = currentTheme.color;
    favicon?.setAttribute("href", browserIconSource);
    favicon?.setAttribute("type", browserIconSource.startsWith("data:image/png") ? "image/png" : "image/webp");
    appleTouchIcon?.setAttribute("href", browserIconSource);
  }, [currentTheme, selectedAppIconSource]);

  useEffect(() => {
    document.body.classList.toggle("calendar-screen", !showSettings);
    return () => document.body.classList.remove("calendar-screen");
  }, [showSettings]);

  useEffect(() => {
    uiSfx.setEnabled(data.account.soundEnabled !== false);
  }, [data.account.soundEnabled]);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnimateTodayPrompt(false), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isDemo) return undefined;
    const timer = window.setTimeout(() => setDemoCtaAttention(true), 5000);
    return () => window.clearTimeout(timer);
  }, [isDemo]);

  useEffect(() => () => {
    window.clearTimeout(feedbackTimerRef.current);
    window.clearTimeout(noticeTimerRef.current);
  }, []);

  const applyLocalData = (nextData) => {
    const normalized = calendarDataWithCachedReport(normalizeCalendarData(nextData, { syncEnabled: false }));
    setData(normalized);
    onLocalDataChange?.(normalized);
    return normalized;
  };

  const applyCloudData = (nextData) => {
    const normalized = calendarDataWithCachedReport(normalizeCalendarData(nextData, { syncEnabled: true }));
    setData(normalized);
    if (normalized.account.aiReport) cacheAiReport(normalized.account, normalized.account.aiReport);
    return normalized;
  };

  const changeAppIcon = (preference) => {
    const saved = saveAppIconPreference(data.account.userId, preference);
    if (saved) setAppIconPreference(preference);
    return saved;
  };

  const openCalendarSubpage = (view) => {
    if (view === "settings") {
      writeLocalFlag(SETTINGS_SEEN_PREFIX, data.account.userId);
      setShowSettingsDot(false);
    }
    pushSettingsHistoryView(view);
    setSettingsView(view);
  };

  const finishSheetExit = () => {
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    setSelectedDate(null);
    if (!pending) return;
    const nextData = pending.persistLocal
      ? applyLocalData(pending.nextData)
      : calendarDataWithCachedReport(pending.nextData);
    if (!pending.persistLocal) setData(nextData);
    setMonth(startOfMonth(parseDateKey(pending.date)));
    setFeedbackDate(pending.date);
    setNotice(pending.clearing ? t("dayCleared") : t("saved"));
    const savedRecord = pending.clearing
      ? null
      : recordsWithDeltas(pending.nextData.records).find((record) => record.date === pending.date);
    const resultCue = pending.clearing
      ? "delete"
      : savedRecord?.deltaGrams > 0
        ? "toggle-on"
        : savedRecord?.deltaGrams < 0
          ? "toggle-off"
          : "success";
    playSfx(resultCue);
    window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedbackDate(null), 1100);
    window.setTimeout(() => setNotice(""), 1800);
  };

  const openWeightSheet = (date) => {
    setSelectedDate(date);
    setSheetVisible(true);
  };

  const changeMonth = (direction) => {
    if (direction > 0 && !canGoNext) {
      playSfx("blocked");
      return false;
    }
    setMonthDirection(direction);
    setMonth((current) => addMonths(current, direction));
    return true;
  };

  const goToToday = () => {
    setMonthDirection(month < currentMonth ? 1 : -1);
    setMonth(currentMonth);
  };

  const finishMonthSwipe = (_, info) => {
    if (info.offset.x < -54 || info.velocity.x < -520) {
      if (changeMonth(1)) playSfx("swipe");
      return;
    }
    if (info.offset.x > 54 || info.velocity.x > 520) {
      changeMonth(-1);
      playSfx("swipe");
      return;
    }
    playSfx("snap");
  };

  const saveWeight = async ({ date, weightGrams }) => {
    setBusy(true);
    setNotice("");
    try {
      if (isDemo || isLocal) {
        const remainingRecords = data.records.filter((item) => item.date !== date);
        const nextRecords = weightGrams === 0
          ? remainingRecords
          : [...remainingRecords, { date, weightGrams, updatedAt: new Date().toISOString() }];
        const sortedRecords = [...nextRecords].sort((left, right) => left.date.localeCompare(right.date));
        const firstRecord = sortedRecords[0];
        pendingSaveRef.current = {
          date,
          clearing: weightGrams === 0,
          nextData: {
	            ...data,
	            account: {
	              ...data.account,
	              initialWeightGrams: firstRecord?.weightGrams || null,
	              initialDate: firstRecord?.date || null,
	            },
	            records: sortedRecords,
	          },
          persistLocal: isLocal,
	        };
      } else {
        const nextData = await api(weightGrams === 0 ? "/api/records" : needsInitial ? "/api/profile" : "/api/records", {
          method: "PUT",
          body: JSON.stringify({ date, weightGrams }),
        });
        pendingSaveRef.current = { date, nextData, clearing: weightGrams === 0 };
      }
      setSheetVisible(false);
    } catch (error) {
      playSfx("error");
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const changeTheme = async (theme) => {
    const nextLocalData = { ...data, account: { ...data.account, theme } };
    if (isLocal) {
      applyLocalData(nextLocalData);
      return;
    }
    setData(nextLocalData);
    if (isCloud) {
      try {
        applyCloudData(await api("/api/theme", { method: "PUT", body: JSON.stringify({ theme }) }));
      } catch (error) {
        playSfx("error");
        setNotice(error.message);
      }
    }
  };

  const changeFont = async (fontStyle) => {
    const nextLocalData = { ...data, account: { ...data.account, fontStyle } };
    if (isLocal) {
      applyLocalData(nextLocalData);
      return;
    }
    setData(nextLocalData);
    if (isCloud) {
      try {
        applyCloudData(await api("/api/font", { method: "PUT", body: JSON.stringify({ fontStyle }) }));
      } catch (error) {
        playSfx("error");
        setNotice(error.message);
      }
    }
  };

  const changeSound = async (soundEnabled) => {
    const previousSoundEnabled = data.account.soundEnabled !== false;
    if (soundEnabled) {
      uiSfx.setEnabled(true);
      playSfx("toggle-on");
    } else {
      playSfx("toggle-off");
      uiSfx.setEnabled(false);
    }
    const nextLocalData = { ...data, account: { ...data.account, soundEnabled } };
    if (isLocal) {
      applyLocalData(nextLocalData);
      return;
    }
    setData(nextLocalData);
    if (isCloud) {
      try {
        applyCloudData(await api("/api/sound", {
          method: "PUT",
          body: JSON.stringify({ soundEnabled }),
        }));
      } catch (error) {
        uiSfx.setEnabled(previousSoundEnabled);
        setData((current) => ({
          ...current,
          account: { ...current.account, soundEnabled: previousSoundEnabled },
        }));
        playSfx("error");
        setNotice(error.message);
      }
    }
  };

  const changeLanguage = async (nextLanguage) => {
    const normalized = normalizeLanguage(nextLanguage);
    const previous = normalizeLanguage(data.account.language || language);
    setLanguage(normalized);
    const nextLocalData = { ...data, account: { ...data.account, language: normalized } };
    if (isLocal) {
      applyLocalData(nextLocalData);
      setNotice(tFor(normalized, "languageSaved"));
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setNotice(""), 1800);
      return;
    }
    setData(nextLocalData);
    if (!isCloud) return;
    try {
      applyCloudData(await api("/api/language", {
        method: "PUT",
        body: JSON.stringify({ language: normalized }),
      }));
      setNotice(tFor(normalized, "languageSaved"));
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setNotice(""), 1800);
    } catch (error) {
      setLanguage(previous);
      setData((current) => ({ ...current, account: { ...current.account, language: previous } }));
      playSfx("error");
      setNotice(error.message);
    }
  };

  const changeUnit = async (nextUnit) => {
    const normalized = normalizeWeightUnit(nextUnit);
    const previous = normalizeWeightUnit(data.account.unit);
    const nextLocalData = { ...data, account: { ...data.account, unit: normalized } };
    if (isLocal) {
      applyLocalData(nextLocalData);
      setNotice(t("unitSaved"));
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setNotice(""), 1800);
      return;
    }
    setData(nextLocalData);
    if (!isCloud) return;
    try {
      applyCloudData(await api("/api/unit", {
        method: "PUT",
        body: JSON.stringify({ unit: normalized }),
      }));
      setNotice(t("unitSaved"));
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setNotice(""), 1800);
    } catch (error) {
      setData((current) => ({ ...current, account: { ...current.account, unit: previous } }));
      playSfx("error");
      setNotice(error.message);
    }
  };

  const changeDisplayName = async (displayName) => {
    setBusy(true);
    setNotice("");
    try {
      if (isLocal) {
        applyLocalData({ ...data, account: { ...data.account, displayName: displayName.trim() || null } });
      } else if (isCloud) {
        applyCloudData(await api("/api/display-name", {
          method: "PUT",
          body: JSON.stringify({ displayName }),
        }));
      }
      setNotice(t("nicknameSaved"));
      playSfx("success");
      window.setTimeout(() => setNotice(""), 1800);
    } catch (error) {
      playSfx("error");
      setNotice(error.message);
      window.setTimeout(() => setNotice(""), 2400);
    } finally {
      setBusy(false);
    }
  };

  const changePasscode = async (newPasscode) => {
    setBusy(true);
    setNotice("");
    try {
      const nextData = await api("/api/passcode", {
        method: "PUT",
        body: JSON.stringify({ newPasscode }),
      });
      applyCloudData(nextData);
      onPasscodeChanged?.(newPasscode);
      playSfx("success");
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const changePhoneLast4 = async (phoneLast4) => {
    setBusy(true);
    setNotice("");
    try {
      const nextData = await api("/api/phone-last4", {
        method: "PUT",
        body: JSON.stringify({ phoneLast4 }),
      });
      applyCloudData(nextData);
      playSfx("success");
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const createCloudAccount = async (passcode, clientData) => {
    setBusy(true);
    setNotice("");
    try {
      const cloudData = await api("/api/accounts", {
        method: "POST",
        body: JSON.stringify({
          passcode,
          displayName: clientData?.account?.displayName || null,
          language: clientData?.account?.language || language,
          clientData,
        }),
      });
      onPasscodeChanged?.(passcode);
      return calendarDataWithCachedReport(normalizeCalendarData(cloudData, { syncEnabled: true }));
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const loginCloudAccount = async (passcode, phoneLast4 = null) => {
    setBusy(true);
    setNotice("");
    try {
      const cloudData = await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ passcode, phoneLast4 }),
      });
      onPasscodeChanged?.(passcode);
      return calendarDataWithCachedReport(normalizeCalendarData(cloudData, { syncEnabled: true }));
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const mergeCloudData = async (clientData, precedence) => {
    setBusy(true);
    setNotice("");
    try {
      const merged = await api("/api/sync/merge", {
        method: "PUT",
        body: JSON.stringify({ clientData, precedence }),
      });
      return calendarDataWithCachedReport(normalizeCalendarData(merged, { syncEnabled: true }));
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const finishCloudConnected = (cloudData, passcodeValue) => {
    const nextData = applyCloudData(cloudData);
    onPasscodeChanged?.(passcodeValue);
    onCloudConnected?.(nextData, passcodeValue);
    playSfx("success");
  };

  const analyzeWeight = async ({ heightCm, bodyFatPercent, targetWeightGrams, targetBodyFatPercent, inputSignature }) => {
    const payload = {
      heightCm,
      bodyFatPercent,
      targetWeightGrams,
      targetBodyFatPercent,
      inputSignature,
    };
    const result = await api(isCloud ? "/api/ai-analysis" : "/api/ai-analysis/local", {
      method: "POST",
      body: JSON.stringify(isCloud ? payload : {
        ...payload,
        language,
        clientData: data,
      }),
    });
    const baseReport = result.account?.aiReport || createAiReport(result, inputSignature);
    const report = Number.isInteger(result.remainingAnalysesToday)
      ? { ...baseReport, remainingAnalysesToday: result.remainingAnalysesToday }
      : baseReport;
    const nextData = {
      ...data,
      account: {
        ...data.account,
        ...result.account,
        heightCm,
        bodyFatPercent,
        targetWeightGrams,
        targetBodyFatPercent,
        aiReport: report,
      },
    };
    cacheAiReport(nextData.account, report);
    if (isLocal) {
      applyLocalData(nextData);
    } else {
      applyCloudData(nextData);
    }
    return { ...result, account: { ...nextData.account }, report };
  };

  const exportData = async () => {
    try {
      if (!isDemo && data.account.syncEnabled) {
        const res = await fetch("/api/export", { credentials: "include" });
        if (!res.ok) throw new Error(t("exportFailed"));
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${t("appName")}-${todayKey}.zip`;
        anchor.click();
        URL.revokeObjectURL(url);
      } else {
        const markdown = makeMarkdownExport(data, {
          demo: isDemo,
          todayKey,
          toolUrl: `${window.location.origin}/`,
          passcode: accountPasscode,
          language,
          unit: currentUnit,
          includeDeltas: false,
        });
        const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
        const filename = `${t("appName")}${isDemo ? "-Demo" : ""}-${todayKey}.md`;
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
      }
      setNotice(t("exportDone"));
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setNotice(""), 3000);
    } catch (error) {
      playSfx("error");
      setNotice(error.message);
    }
  };

  const deleteAccount = async (passcode) => {
    setBusy(true);
    try {
      await api("/api/account", {
        method: "DELETE",
        body: JSON.stringify({ passcode }),
      });
      const localCopy = normalizeCalendarData({
        ...data,
        account: {
          ...data.account,
          syncEnabled: false,
          phoneLast4Required: false,
        },
      }, { syncEnabled: false });
      playSfx("delete");
      onDeleted?.(localCopy);
    } catch (error) {
      playSfx("error");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  if (showSettings && !isDemo) {
    return (
      <IconContext.Provider value={iconContextForFont(data.account.fontStyle)}>
        <SettingsPage
          data={data}
          view={settingsView}
          busy={busy}
          notice={notice}
          accountPasscode={accountPasscode}
          onBack={() => window.history.back()}
          onNavigate={(view) => {
            pushSettingsHistoryView(view);
            setSettingsView(view);
          }}
          onThemeChange={changeTheme}
          onFontChange={changeFont}
          onSoundChange={changeSound}
          onUnitChange={changeUnit}
          onLanguageChange={changeLanguage}
          onDisplayNameChange={changeDisplayName}
          onPasscodeChange={changePasscode}
          onPhoneLast4Change={changePhoneLast4}
          onAnalyze={analyzeWeight}
          onExport={exportData}
          onLogout={() => onLogout?.(data)}
          onDelete={deleteAccount}
          onCreateCloudAccount={createCloudAccount}
          onLoginCloudAccount={loginCloudAccount}
          onMergeCloudData={mergeCloudData}
          onCloudConnected={finishCloudConnected}
          appIconPreference={appIconPreference}
          onAppIconChange={changeAppIcon}
        />
      </IconContext.Provider>
    );
  }

  return (
    <IconContext.Provider value={iconContextForFont(data.account.fontStyle)}>
      <main className={`app-shell ${isDemo ? "is-demo" : ""}`} data-analytics-page="calendar" data-theme={data.account.theme || "rose"} data-font={data.account.fontStyle || "system"}>
      <header className="app-header">
        <div className="app-brand">
          <InteractiveAppIcon source={selectedAppIconSource} />
          <div className="app-title"><strong>{calendarTitle}</strong><span>{todayKey.replaceAll("-", ".")}</span></div>
        </div>
        <div className="header-actions">
          {!isDemo && data.records.length > 0 && (
            <motion.button
              data-sfx="open"
              data-analytics-target="ai-analysis"
              id="ai-analysis-button"
              type="button"
              className="icon-button header-ai-button"
              aria-label={t("aiTitle")}
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: "spring", stiffness: 480, damping: 22 }}
              onClick={() => openCalendarSubpage("ai")}
            ><ChartLineUp /></motion.button>
          )}
          {!isDemo && (
            <button
              data-sfx="open"
              data-analytics-target="settings"
              id="settings-button"
              type="button"
              className={`icon-button settings-button-with-dot ${showSettingsDot ? "has-notification" : ""}`}
              aria-label={t("openSettings")}
              onClick={() => openCalendarSubpage("settings")}
            >
              <GearSix />
              {showSettingsDot && (
                <motion.span
                  className="settings-notification-dot"
                  aria-hidden="true"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 560, damping: 18 }}
                />
              )}
            </button>
          )}
        </div>
      </header>

      <section className="calendar-panel" aria-label={t("weightCalendarLabel")}>
        <div className="calendar-summary">
          <div><span>{t("initialWeight")}</span><strong>{data.account.initialWeightGrams ? formatWeight(data.account.initialWeightGrams, currentUnit) : t("notSet")}</strong>{data.account.initialWeightGrams && <small>{currentUnitSymbol}</small>}</div>
          <div className="month-control">
            <button data-sfx="back" type="button" aria-label={t("previousMonth")} onClick={() => changeMonth(-1)}><CaretLeft /></button>
            <strong>{formatLocaleMonth(month, language)}</strong>
            <button data-sfx="forward" type="button" aria-label={t("nextMonth")} disabled={!canGoNext} onClick={() => changeMonth(1)}><CaretRight /></button>
          </div>
        </div>
        <div className="calendar-month-stack">
          <AnimatePresence initial={false} mode="sync" custom={monthDirection}>
            <motion.div
              key={`${month.getFullYear()}-${month.getMonth()}`}
              className="calendar-month-content"
              custom={monthDirection}
              variants={{
                enter: (direction) => ({ opacity: 0, x: direction > 0 ? 28 : -28, y: 0 }),
                center: { opacity: 1, x: 0, y: 0 },
                exit: (direction) => ({ opacity: 0, x: direction > 0 ? -28 : 28, y: 0 }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.12}
              dragMomentum={false}
              onDragStart={() => playSfx("drag-start")}
              onDragEnd={finishMonthSwipe}
            >
              <div className="weekday-row">{t("weekdays").map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
              <div className="calendar-grid">
                {cells.map((cell, index) => (
                  <ScaleDay
                    key={cell?.key || `blank-${index}`}
                    cell={cell}
                    record={cell ? recordMap.get(cell.key) : null}
                    unit={currentUnit}
                    todayKey={effectiveTodayKey}
                    onSelect={openWeightSheet}
                    recentlyUpdated={Boolean(cell && cell.key === feedbackDate)}
                    animateTodayPrompt={animateTodayPrompt}
                  />
                ))}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      <div className="toast" role="status" aria-live="polite" data-visible={Boolean(notice)}>{notice}</div>

      <AnimatePresence>
        {!isViewingCurrentMonth && (
          <motion.button
            key="today-button"
            data-sfx="back"
            type="button"
            className="today-button"
            initial={{ opacity: 0, scale: 0.9, x: "-50%" }}
            animate={{ opacity: 1, scale: 1, x: "-50%" }}
            exit={{ opacity: 0, scale: 0.92, x: "-50%" }}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={goToToday}
          >{t("returnToday")}</motion.button>
        )}
      </AnimatePresence>

      {isDemo && (
        <div className="demo-access-gradient">
          <motion.div
            className="demo-access-button-motion"
            initial={{ opacity: 0, y: 44 }}
            animate={demoCtaAttention ? { opacity: 1, y: [0, -6, 0] } : { opacity: 1, y: 0 }}
            transition={demoCtaAttention
              ? { duration: 0.56, times: [0, 0.42, 1], repeat: Infinity, repeatDelay: 3.5, ease: [0.22, 1, 0.36, 1] }
              : { duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
          >
            <button data-sfx="open" id="open-my-calendar" type="button" className="primary-button demo-access-button" onClick={onOpenAccount}>
              {t("openMyCalendar")}<ArrowRight />
            </button>
          </motion.div>
        </div>
      )}

      <AnimatePresence onExitComplete={finishSheetExit}>
        {sheetVisible && (
          <WeightSheet
            key={`record-${selectedDate || todayKey}`}
            date={selectedDate || todayKey}
            existingGrams={selectedRecord?.weightGrams}
            unit={currentUnit}
            busy={busy}
            onCancel={() => setSheetVisible(false)}
            onSave={saveWeight}
          />
        )}
      </AnimatePresence>
      </main>
    </IconContext.Provider>
  );
}

function useVisitTracking(path) {
  useEffect(() => {
    void api("/api/visits", {
      method: "POST",
      body: JSON.stringify({ path }),
    }).catch(() => undefined);
  }, [path]);
}

function formatAdminTime(value) {
  if (!value) return "暂无";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

const CN_CITY_NAMES = {
  beijing: "北京", shanghai: "上海", guangzhou: "广州", shenzhen: "深圳",
  chengdu: "成都", chongqing: "重庆", hangzhou: "杭州", wuhan: "武汉",
  xian: "西安", nanjing: "南京", suzhou: "苏州", tianjin: "天津",
  changsha: "长沙", zhengzhou: "郑州", qingdao: "青岛", dalian: "大连",
  xiamen: "厦门", fuzhou: "福州", kunming: "昆明", guiyang: "贵阳",
  nanning: "南宁", harbin: "哈尔滨", shenyang: "沈阳", changchun: "长春",
  shijiazhuang: "石家庄", taiyuan: "太原", hefei: "合肥", nanchang: "南昌",
  jinan: "济南", lanzhou: "兰州", xining: "西宁", yinchuan: "银川",
  urumqi: "乌鲁木齐", huhehaote: "呼和浩特", lasa: "拉萨",
  "hong kong": "香港", macau: "澳门", taipei: "台北",
  ningbo: "宁波", wuxi: "无锡", foshan: "佛山", dongguan: "东莞",
  zhuhai: "珠海", haikou: "海口", sanya: "三亚",
};

function formatVisitLocation(visit) {
  const countryCode = String(visit.countryCode || "").trim().toUpperCase();
  const flag = /^[A-Z]{2}$/.test(countryCode)
    ? [...countryCode].map((letter) => String.fromCodePoint(127397 + letter.charCodeAt(0))).join("")
    : "";
  let country = visit.country;
  let city = visit.city;
  if (countryCode === "CN") {
    country = "中国";
    if (city) {
      const normalizedCity = String(city).trim().toLowerCase();
      if (CN_CITY_NAMES[normalizedCity]) city = CN_CITY_NAMES[normalizedCity];
    }
  }
  const parts = [flag, country, city]
    .filter(Boolean)
    .filter((part, index, values) => values.indexOf(part) === index);
  return parts.join(" ") || "暂未识别";
}

function formatAdminBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function AdminSnapshots({ users, snapshots = [], policy = {}, action, notice, onCreateSnapshot, onRestore }) {
  const [selectedUserId, setSelectedUserId] = useState(() => String(users[0]?.id || ""));
  const [selectedSnapshotId, setSelectedSnapshotId] = useState(() => snapshots[0]?.id || "");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!users.some((user) => String(user.id) === selectedUserId)) {
      setSelectedUserId(String(users[0]?.id || ""));
    }
  }, [selectedUserId, users]);

  useEffect(() => {
    if (!snapshots.some((snapshot) => snapshot.id === selectedSnapshotId)) {
      setSelectedSnapshotId(snapshots[0]?.id || "");
    }
  }, [selectedSnapshotId, snapshots]);

  const selectedUser = users.find((user) => String(user.id) === selectedUserId);
  const kindLabels = { daily: "自动", manual: "手动", "pre-restore": "恢复前" };
  const busy = Boolean(action);
  const canRestore = Boolean(selectedUser && selectedSnapshotId && !busy);

  const restore = async () => {
    if (!canRestore) return;
    await onRestore(Number(selectedUserId), selectedSnapshotId);
    setConfirming(false);
  };

  return (
    <section className="admin-section admin-snapshot-section">
      <div className="admin-section-title">
        <h2>数据库快照</h2>
        <span>{snapshots.length} 份，共 {formatAdminBytes(policy.totalSizeBytes)}</span>
      </div>
      <p className="admin-security-note">
        每天自动保存一份，默认保留 {policy.retentionDays || 365} 天。恢复只替换该用户的资料和体重记录，密码与登录态不变。
      </p>
      <div className="admin-snapshot-controls">
        <label>
          <span>选择用户</span>
          <select
            value={selectedUserId}
            onChange={(event) => {
              setSelectedUserId(event.target.value);
              setConfirming(false);
            }}
            disabled={!users.length || busy}
          >
            {users.map((user) => (
              <option key={user.id} value={user.id}>{user.displayName || "未设置昵称"} #{user.id}</option>
            ))}
          </select>
        </label>
        <label>
          <span>选择快照</span>
          <select
            value={selectedSnapshotId}
            onChange={(event) => {
              setSelectedSnapshotId(event.target.value);
              setConfirming(false);
            }}
            disabled={!snapshots.length || busy}
          >
            {snapshots.length ? snapshots.map((snapshot) => (
              <option key={snapshot.id} value={snapshot.id}>
                {snapshot.date} {kindLabels[snapshot.kind] || snapshot.kind} {formatAdminBytes(snapshot.sizeBytes)}
              </option>
            )) : <option value="">暂无快照</option>}
          </select>
        </label>
        <div className="admin-snapshot-actions">
          <button
            data-sfx="retry"
            type="button"
            className="admin-secondary"
            onClick={onCreateSnapshot}
            disabled={busy}
          >
            <Cloud aria-hidden="true"/> {action === "create" ? "正在创建" : "立即创建快照"}
          </button>
          <button
            data-sfx="warning"
            type="button"
            className="admin-restore-button"
            onClick={() => setConfirming(true)}
            disabled={!canRestore}
          >
            <ArrowsLeftRight aria-hidden="true"/> 恢复选中用户
          </button>
        </div>
      </div>
      {confirming && selectedUser && (
        <div className="admin-restore-confirm" role="alert">
          <p>
            将 <strong>{selectedUser.displayName || `#${selectedUser.id}`}</strong> 恢复到所选快照。当前资料会先自动保存，仍可再恢复。
          </p>
          <div>
            <button type="button" className="admin-secondary" onClick={() => setConfirming(false)} disabled={busy}>取消</button>
            <button type="button" className="admin-restore-confirm-button" onClick={restore} disabled={busy}>
              {action === "restore" ? "正在恢复" : "确认恢复"}
            </button>
          </div>
        </div>
      )}
      {notice && <p className={`admin-snapshot-notice ${notice.type === "error" ? "is-error" : ""}`} role="status">{notice.text}</p>}
    </section>
  );
}

function AdminRecords({ records }) {
  const [expanded, setExpanded] = useState(false);
  const orderedRecords = useMemo(
    () => [...records].sort((left, right) => right.date.localeCompare(left.date)),
    [records],
  );
  const canCollapse = orderedRecords.length > 5;
  const visibleRecords = expanded ? orderedRecords : orderedRecords.slice(0, 5);

  if (!records.length) return <p className="admin-empty">还没有体重记录</p>;
  return (
    <div className="admin-records">
      <div className="admin-table-wrap admin-records-table">
        <table>
          <thead><tr><th>日期</th><th>体重</th><th>最后更新</th></tr></thead>
          <tbody>
            {visibleRecords.map((record) => (
              <tr key={`${record.date}-${record.updatedAt}`}>
                <td>{record.date}</td>
                <td>{formatKg(record.weightGrams)} kg</td>
                <td>{formatAdminTime(record.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canCollapse && (
        <div className="admin-records-footer">
          <button
            type="button"
            className="admin-records-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "收起至最近 5 条" : `展开全部 ${orderedRecords.length} 条`}
          </button>
        </div>
      )}
    </div>
  );
}

function AdminRemarkEditor({ user, kind, onSaved }) {
  const [value, setValue] = useState(user.remarkName || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = value.trim() !== (user.remarkName || "");
  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/admin/user-remark", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: kind, id: user.id, remarkName: value.trim() || null }),
      });
      onSaved(value.trim() || null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="admin-remark-editor">
      <dt>备注名</dt>
      <dd>
        <input
          type="text"
          value={value}
          placeholder="留空则显示昵称或用户 ID"
          maxLength={20}
          aria-label="备注名"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") void save(); }}
        />
        <button type="button" className="admin-secondary" onClick={() => void save()} disabled={saving || !dirty}>{saving ? "保存中" : "保存"}</button>
        {error && <span className="admin-remark-error" role="alert">{error}</span>}
      </dd>
    </div>
  );
}

function AdminUserBody({ user, local = false, onRemarkSaved }) {
  return (
    <div className="admin-user-body">
      <dl className="admin-meta">
        <AdminRemarkEditor
          user={user}
          kind={local ? "local" : "account"}
          onSaved={(remarkName) => onRemarkSaved && onRemarkSaved(local ? "local" : "account", user.id, remarkName)}
        />
        <div><dt>初始日期</dt><dd>{user.initialDate || "未设置"}</dd></div>
        <div><dt>初始体重</dt><dd>{user.initialWeightGrams ? `${formatKg(user.initialWeightGrams)} kg` : "未设置"}</dd></div>
        <div><dt>背景</dt><dd>{tFor("zh-CN", THEMES.find((theme) => theme.id === user.theme)?.labelKey) || user.theme}</dd></div>
        <div><dt>字体</dt><dd>{FONT_STYLES.find((font) => font.id === user.fontStyle)?.adminLabel || "黑体"}</dd></div>
        <div><dt>{local ? "云端同步" : "后四位验证"}</dt><dd>{local ? "未开启" : (user.phoneLast4Required ? "已启用" : "未启用")}</dd></div>
        <div><dt>身高</dt><dd>{user.heightCm ? `${user.heightCm} cm` : "未填写"}</dd></div>
        <div><dt>估算体脂</dt><dd>{user.bodyFatPercent ? `${user.bodyFatPercent}%` : "未填写"}</dd></div>
        <div><dt>{local ? "最近上报" : "创建时间"}</dt><dd>{formatAdminTime(local ? user.updatedAt : user.createdAt)}</dd></div>
      </dl>
      <AdminRecords records={user.records} />
    </div>
  );
}

function AdminUser({ user, archived = false }) {
  return (
    <details className={`admin-user ${archived ? "is-archived" : ""}`}>
      <summary>
        <span><strong>{user.displayName || "未设置昵称"}</strong><small>#{archived ? user.originalUserId : user.id}</small></span>
        <span className="admin-password"><small>密码</small><b>{user.passcode || "旧账户不可恢复"}</b></span>
        <span><strong>{user.phoneLast4Required ? "已启用" : "未启用"}</strong><small>后四位验证</small></span>
        <span><strong>{user.records.length}</strong><small>条记录</small></span>
        {archived && <span><strong>{formatAdminTime(user.archivedAt)}</strong><small>注销时间</small></span>}
      </summary>
      <AdminUserBody user={user} />
    </details>
  );
}

function compareAdminValues(left, right) {
  if (left === right) return 0;
  if (left == null || left === "") return 1;
  if (right == null || right === "") return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "zh-CN", { numeric: true, sensitivity: "base" });
}

function AdminSortHeader({ label, sortKey, activeKey, direction, onSort }) {
  const active = sortKey === activeKey;
  const nextDirection = active && direction === "asc" ? "降序" : "升序";
  return (
    <th aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : undefined}>
      <button
        type="button"
        className={`admin-sort-button ${active ? "is-active" : ""}`}
        aria-label={`按${label}${nextDirection}排序`}
        onClick={() => onSort(sortKey)}
      >
        <span>{label}</span>
        {active && <span className="admin-sort-direction" aria-hidden="true">{direction === "asc" ? <CaretUp aria-hidden="true"/> : <CaretDown aria-hidden="true"/>}</span>}
      </button>
    </th>
  );
}

function adminDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function userDisplayLabel(user) {
  const remark = String(user?.remarkName || "").trim();
  const nickname = String(user?.displayName || "").trim();
  return remark ? `${remark}（${nickname || `#${user?.id}`}）` : (nickname || `#${user?.id}`);
}

function AdminInlineRemark({ user, kind, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(user.remarkName || "");
  const save = async () => {
    const remarkName = value.trim() || null;
    await api("/api/admin/user-remark", { method: "PUT", body: JSON.stringify({ type: kind, id: user.id, remarkName }) });
    onSaved(remarkName);
    setEditing(false);
  };
  if (editing) return <span className="admin-inline-remark" onClick={(event) => event.stopPropagation()}><input autoFocus value={value} maxLength={20} aria-label="备注名" onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void save(); if (event.key === "Escape") setEditing(false); }} /><button type="button" onClick={() => void save()} aria-label="保存备注名" title="保存备注名"><Check aria-hidden="true"/></button></span>;
  return <span className="admin-inline-remark"><span>{userDisplayLabel(user)}</span><button type="button" aria-label="编辑备注名" onClick={(event) => { event.stopPropagation(); setEditing(true); }} title="编辑备注名"><EditPencil aria-hidden="true"/></button></span>;
}

function formatAdminRelativeTime(value) {
  const timestamp = Date.parse(value || "");
  if (Number.isNaN(timestamp)) return "暂无";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 172800) return "昨天";
  if (seconds < 259200) return "前天";
  return formatAdminTime(value);
}

function AdminDayDivider({ label, columns }) {
  return <tr className="admin-day-divider"><td colSpan={columns}><span>{label}</span></td></tr>;
}

function AdminUserTable({ users, today, query = "", onOpenDetail, onRemarkSaved }) {
  const [sort, setSort] = useState({ key: "lastActive", direction: "desc" });
  const sortedUsers = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;
    const keyword = query.trim().toLocaleLowerCase("zh-CN");
    return users
      .filter((user) => !keyword || [user.displayName, user.remarkName, user.id, user.userId].some((value) => String(value || "").toLocaleLowerCase("zh-CN").includes(keyword)))
      .map((user, index) => ({ user, index }))
      .sort((left, right) => {
        const leftUser = left.user;
        const rightUser = right.user;
        const groupDiff = (leftUser.__kind === "account" ? 0 : 1) - (rightUser.__kind === "account" ? 0 : 1);
        if (groupDiff !== 0) return groupDiff;
        let compared = 0;
        if (sort.key === "identity") {
          compared = compareAdminValues(
            `${userDisplayLabel(leftUser)} ${leftUser.id}`,
            `${userDisplayLabel(rightUser)} ${rightUser.id}`
          );
        } else if (sort.key === "lastActive") {
          compared = compareAdminValues(leftUser.lastActive, rightUser.lastActive);
        } else if (sort.key === "records") {
          compared = (leftUser.records?.length || 0) - (rightUser.records?.length || 0);
        }
        return compared * direction || left.index - right.index;
      })
      .map(({ user }) => user);
  }, [query, sort, users, today]);

  const changeSort = (key) => {
    setSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: "asc" });
  };

  if (!sortedUsers.length) return <p className="admin-empty">{query ? "没有匹配的用户" : "暂无用户"}</p>;
  const grouped = [];
  for (const user of sortedUsers) {
    const kind = user.__kind === "account" ? "account" : "local";
    const last = grouped[grouped.length - 1];
    if (!last || last.kind !== kind) grouped.push({ kind, users: [user] });
    else last.users.push(user);
  }
  return (
    <div className="admin-table-wrap admin-user-table">
      <table>
        <thead>
          <tr>
            <AdminSortHeader label="昵称和 #ID" sortKey="identity" activeKey={sort.key} direction={sort.direction} onSort={changeSort} />
            <AdminSortHeader label="最新活跃时间" sortKey="lastActive" activeKey={sort.key} direction={sort.direction} onSort={changeSort} />
            <AdminSortHeader label="记录数" sortKey="records" activeKey={sort.key} direction={sort.direction} onSort={changeSort} />
          </tr>
        </thead>
        <tbody>
          {grouped.map((group) => {
            const groupLocal = group.kind === "local";
            return (
              <Fragment key={group.kind}>
                <tr className="admin-user-group-divider">
                  <td colSpan={3}><span>{groupLocal ? "未注册用户" : "注册用户"} · {group.users.length} 人</span></td>
                </tr>
                {group.users.map((user) => {
                  return (
                    <Fragment key={user.id}>
                      <tr className="admin-user-table-row" tabIndex={0}
                        onClick={() => onOpenDetail({ key: `${groupLocal ? "local" : "account"}:${user.id}`, kind: groupLocal ? "local" : "account", userId: user.id, displayName: user.displayName, remarkName: user.remarkName })}
                        onKeyDown={event => { if (event.target===event.currentTarget && ["Enter"," "].includes(event.key)) { event.preventDefault(); event.currentTarget.click(); } }}>
                        <td>
                          <span className="admin-user-row-toggle">
                            <span className="admin-user-name"><AdminInlineRemark user={user} kind={groupLocal ? "local" : "account"} onSaved={(remarkName) => onRemarkSaved(groupLocal ? "local" : "account", user.id, remarkName)} /></span>
                            <span className="admin-user-id">{groupLocal ? `L#${user.id}` : `#${user.id}`}</span>
                          </span>
                        </td>
                        <td className="admin-user-last-active">{formatAdminRelativeTime(user.lastActive)}</td>
                        <td><strong>{user.records?.length || 0}</strong></td>
                      </tr>
                    </Fragment>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AdminRecoveryLookup() {
  const [open,setOpen] = useState(false);
  const [identifier,setIdentifier] = useState("");
  const [tail,setTail] = useState("");
  const [result,setResult] = useState(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const requestRef = useRef(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  const reset = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setIdentifier(""); setTail(""); setResult(null); setError(""); setBusy(false);
  };

  const search = async event => {
    event.preventDefault();
    if (busy || !identifier.trim() || !/^\d{4}$/.test(tail)) return;
    const controller=new AbortController();
    requestRef.current=controller;
    const payload={identifier:identifier.trim(),phoneLast4:tail};
    setTail(""); setError(""); setResult(null); setBusy(true);
    try {
      const response=await api("/api/admin/recovery-lookup", {
        method:"POST", body:JSON.stringify(payload), signal:controller.signal, cache:"no-store"
      });
      if (!controller.signal.aborted) setResult(response.candidates || []);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || "暂时无法查找，请稍后重试");
    } finally {
      if (requestRef.current===controller) { requestRef.current=null; setBusy(false); }
    }
  };

  return <div className="admin-recovery-lookup">
    <button type="button" className="admin-secondary admin-recovery-toggle" aria-expanded={open}
      aria-controls="admin-recovery-lookup-panel" onClick={()=>{if(open) reset();setOpen(!open);}}>
      <ShieldCheck aria-hidden="true" /><span>按手机尾号查找账户</span>{open?<CaretUp aria-hidden="true"/>:<CaretDown aria-hidden="true"/>}
    </button>
    {open && <section id="admin-recovery-lookup-panel" className="admin-recovery-panel" aria-label="查找账户">
      <p>填写用户提供的准确手机后四位及已知昵称、备注名或 #账户编号；未设置尾号的账户无法这样查找。</p>
      <form className="admin-recovery-form" onSubmit={search} autoComplete="off">
        <label>已知昵称／#账户编号<input type="text" value={identifier} maxLength={50} placeholder="准确昵称、备注名或 #编号" onChange={e=>setIdentifier(e.target.value)} autoComplete="off" spellCheck={false}/></label>
        <label>手机后四位<input type="text" value={tail} inputMode="numeric" maxLength={4} placeholder="4 位数字" onChange={e=>setTail(e.target.value.replace(/[^0-9]/g,"").slice(0,4))} autoComplete="off" spellCheck={false}/></label>
        <button className="admin-primary" type="submit" disabled={busy || !identifier.trim() || !/^\d{4}$/.test(tail)}>{busy?"查找中…":"查找账户"}</button>
      </form>
      {error && <p role="alert" className="admin-recovery-error">{error}</p>}
      {result && <div className="admin-recovery-results" role="status">
        {result.length?<><p>可能匹配的账户</p><ul>{result.map(item=><li key={item.id}><strong>{item.maskedName}</strong><span>#{item.id}</span></li>)}</ul></>:<p>未匹配到已设置尾号的现存账户。</p>}
      </div>}
      <p className="admin-recovery-note">仅帮助定位账户，不是身份验证，也不会显示密码或直接重置。找回账户需要先确认本人身份。</p>
    </section>}
  </div>;
}

function AdminDashboard({
  data,
  onRefresh,
  refreshing,
  snapshotAction,
  snapshotNotice,
  onCreateSnapshot,
  onRestore,
  onRemarkSaved,
}) {
  const today = adminDay(data.generatedAt);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const closeUserDetail = () => setSelectedUser(null);
  return (
    <section className="admin-operations" id="overview-operations" aria-labelledby="operations-heading">
      <header className="admin-header admin-operations-header">
        <div><h2 id="operations-heading">用户管理与运维</h2></div>
        <div className="admin-header-actions">
          <input className="admin-header-search" type="search" value={searchQuery} placeholder="搜索用户" aria-label="搜索昵称、备注名或用户 ID" onChange={(event) => setSearchQuery(event.target.value)} />
          <button data-sfx="retry" type="button" className="admin-secondary admin-icon-only" onClick={onRefresh} disabled={refreshing || !!snapshotAction} aria-label={refreshing?"刷新中":"刷新用户数据"} title="刷新用户数据"><Refresh aria-hidden="true"/></button>
        </div>
      </header>

      <AdminVisits activeUsers={data.activeUsers} localUsers={data.localUsers} onRemarkSaved={onRemarkSaved} onOpenDetail={setSelectedUser} />

      <section className="admin-section">
        <div className="admin-section-title"><h2>用户</h2><span>{data.activeUsers.length + (data.localUsers?.length || 0)} 人</span></div>
        <p className="admin-security-note">注册用户与未注册用户统一管理。点击任意用户，在弹窗中查看资料、行为和个性化设置。</p>
        <AdminRecoveryLookup />
        <div className="admin-users">
          <AdminUserTable
            users={[
              ...(data.activeUsers || []).map((user) => ({ ...user, __kind: "account" })),
              ...(data.localUsers || []).map((user) => ({ ...user, __kind: "local" })),
            ]}
            today={today}
            query={searchQuery}
            onOpenDetail={setSelectedUser}
            onRemarkSaved={onRemarkSaved}
          />
        </div>
      </section>

      <AdminAnalytics analytics={data.analytics} />

      <AdminSnapshots
        users={data.activeUsers}
        snapshots={data.snapshots}
        policy={data.snapshotPolicy}
        action={snapshotAction}
        notice={snapshotNotice}
        onCreateSnapshot={onCreateSnapshot}
        onRestore={onRestore}
      />

      <p className="admin-updated">最后更新：{formatAdminTime(data.generatedAt)}</p>
      {selectedUser && <AdminUserModal detail={selectedUser} activeUsers={data.activeUsers} localUsers={data.localUsers} onClose={closeUserDetail} onRemarkSaved={onRemarkSaved} />}
    </section>
  );
}

const recentWeight = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
function AdminRecentActivity({data, error}) {
  const [expanded, setExpanded] = useState(false);
  const events = Array.isArray(data?.events) ? data.events.slice(0,30).filter(e =>
    (e.kind === "weight_recorded" || e.kind === "target_set") &&
    Number.isFinite(e.weightKg) && typeof e.subject === "string" && e.subject &&
    (e.source === "record_date" ? e.kind === "weight_recorded" && /^\d{4}-\d{2}-\d{2}$/.test(e.recordDate || "") : Number.isFinite(Date.parse(e.occurredAt)))) : [];
  const visible = expanded ? events : events.slice(0,8);
  return <section id="overview-recent" className="admin-section overview-section recent-activity" aria-labelledby="recent-heading">
    <div className="admin-section-title"><h2 id="recent-heading"><Sparkle aria-hidden="true" />最近用户动态</h2>{data && events.length > 8 && <button type="button" className="admin-secondary recent-expand" aria-expanded={expanded} aria-controls="recent-events" onClick={() => setExpanded(v => !v)}>{expanded ? "收起" : "查看全部"}<CaretDown aria-hidden="true" /></button>}</div>
    {error ? <p role="status">{error}</p> : !data ? <p role="status">正在读取最近动态…</p> : <>
      {visible.length ? <ol className="recent-events" id="recent-events">
        {visible.map((event, i) => <li key={event.id || i} style={{"--event-index": Math.min(i,7)}}>
          <span className={`recent-icon ${event.kind === "weight_recorded" ? "is-weight" : "is-target"}`}>{event.kind === "weight_recorded" ? <Gauge aria-hidden="true" /> : <ChartLineUp aria-hidden="true" />}</span>
          <div className="recent-summary"><span>{event.subject}</span><small>{event.kind === "weight_recorded" ? (event.source === "record_date" ? "历史体重" : "记录体重") : "设置目标"}</small>{event.kind === "weight_recorded" && event.recordDate && event.source !== "record_date" && <small>记录日 {event.recordDate}</small>}</div>
          <strong>{recentWeight.format(event.weightKg)}<small> kg</small></strong>
          <time dateTime={event.occurredAt || event.recordDate}>{event.source === "record_date" ? `记录日 ${event.recordDate}` : `${event.source === "sync_observed" ? "同步 " : ""}${formatAdminTime(event.occurredAt)}`}</time>
        </li>)}
      </ol> : <p>暂无可核验的新动态。</p>}
      {data.historyNote && <p className="recent-history-note">{data.historyNote}</p>}
    </>}
  </section>;
}

const LOADING_ICONS = [Gauge, CalendarIcon, ChartLineUp, Sparkle];

function LoadingFeatureIcon() {
  return <div className="loading-feature-icon" aria-hidden="true">
    {LOADING_ICONS.map((Icon, index) => <span key={index} style={{ "--loading-icon-index": index }}>
      <Icon size={32} strokeWidth={1.8} />
    </span>)}
  </div>;
}

function AdminSectionNav({sections}) {
  const [current,setCurrent]=useState(sections[0]?.[0]);
  const ref=useRef(null);
  const ids=sections.map(([id])=>id).join("|");
  useEffect(()=>{
    let frame=0;
    const update=()=>{
      frame=0;
      const nav=ref.current;
      const threshold=(nav?.getBoundingClientRect().bottom || 0)+36;
      const candidates=ids.split("|").map(id=>document.getElementById(id)).filter(Boolean);
      const reached=candidates.filter(el=>el.getBoundingClientRect().top<=threshold);
      const active=(reached.at(-1)||candidates[0])?.id;
      if(active) setCurrent(active);
    };
    const onScroll=()=>{ if(!frame) frame=requestAnimationFrame(update); };
    onScroll();window.addEventListener("scroll",onScroll,{passive:true});window.addEventListener("resize",onScroll);
    return()=>{window.removeEventListener("scroll",onScroll);window.removeEventListener("resize",onScroll);if(frame)cancelAnimationFrame(frame);};
  },[ids]);
  useEffect(()=>{
    const nav=ref.current, link=nav?.querySelector('[aria-current="location"]');
    if (!nav||!link||nav.scrollWidth<=nav.clientWidth) return;
    if (link.offsetLeft < nav.scrollLeft || link.offsetLeft+link.offsetWidth > nav.scrollLeft+nav.clientWidth)
      nav.scrollTo({left:Math.max(0,link.offsetLeft-10),behavior:"auto"});
  },[current]);
  return <nav className="overview-nav" ref={ref} aria-label="概览目录">{sections.map(([id,label,Icon])=>
    <a key={id} href={`#${id}`} aria-current={current===id?"location":undefined} onClick={()=>setCurrent(id)}><Icon aria-hidden="true"/><span>{label}</span></a>)}</nav>;
}

function AdminSummaryStrip({overview}) {
  const visits=overview?.pageVisits;
  const ai=overview?.aiAnalytics?.accounts;
  const number=new Intl.NumberFormat("zh-CN");
  const rows=[
    ...(visits?[["今日页面访问", visits.today, "次 · 今日未结束"],["近7天页面访问", visits.rolling7d,"次 · 滚动168小时"]]:[]),
    ...(ai?.status==="ok"?[["注册账户",ai.total,"个 · 现存账户"],["AI报告留存",`${ai.rate}%`,`${ai.withReport} 个注册账户`]]:[])
  ];
  if(!rows.length)return null;
  return <dl className="admin-summary-strip" aria-label="关键指标">{rows.map(([label,value,note])=><div key={label}><dt>{label}</dt><dd>{typeof value==="number"?number.format(value):value}</dd><small>{note}</small></div>)}</dl>;
}

function AdminApp() {
  const [status, setStatus] = useState("loading");
  const [password, setPassword] = useState("");
  const [dashboard, setDashboard] = useState(null);
  const [overview, setOverview] = useState(null);
  const [recent, setRecent] = useState(null);
  const [recentError, setRecentError] = useState("");
  const [opsError, setOpsError] = useState("");
  const [opsBusy, setOpsBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const authEpoch = useRef(0);
  const lock = () => {
    authEpoch.current++;
    setOverview(null); setDashboard(null); setRecent(null);
    setRecentError(""); setOpsError(""); setSnapshotNotice(null); setSnapshotAction(""); setOpsBusy(false);
    setStatus("locked");
  };

  const handleRemarkSaved = (type, userId, remarkName) => {
    setDashboard((current) => {
      if (!current) return current;
      const listKey = type === "local" ? "localUsers" : "activeUsers";
      const nextUsers = (current[listKey] || []).map((user) =>
        user.id === userId ? { ...user, remarkName } : user
      );
      return { ...current, [listKey]: nextUsers };
    });
  };
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshotAction, setSnapshotAction] = useState("");
  const [snapshotNotice, setSnapshotNotice] = useState(null);
  useVisitTracking("/data");

  useEffect(() => {
    // Safari may mark mouse/programmatically focused controls :focus-visible.
    // Distinguish true keyboard navigation from pointer/escape before styles apply.
    const root = document.documentElement;
    const usePointer = () => { root.dataset.adminInput = "pointer"; };
    const onKeyboard = event => {
      if (event.key === "Escape") usePointer();
      else if (event.key === "Tab" || (!isEditingText(event.target) &&
        ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter"," "].includes(event.key))) {
        root.dataset.adminInput = "keyboard";
      }
    };
    document.addEventListener("pointerdown", usePointer, true);
    document.addEventListener("keydown", onKeyboard, true);
    return () => {
      document.removeEventListener("pointerdown", usePointer, true);
      document.removeEventListener("keydown", onKeyboard, true);
      delete root.dataset.adminInput;
    };
  }, []);

  useEffect(() => {
    document.title = "数据后台 | 体重日历";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#ffffff");
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.appendChild(robots);
    }
    robots.content = "noindex,nofollow,noarchive";
  }, []);

  const loadOverview = async () => {
    const epoch = authEpoch.current;
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/admin/overview");
      if (epoch !== authEpoch.current) return;
      setOverview(result);
      setStatus("ready");
    } catch (requestError) {
      if (epoch !== authEpoch.current) return;
      if (requestError.status === 401) {
        lock();
      } else {
        setError("无法读取用户概览，请重试。");
        setStatus("overview-error");
      }
    } finally {
      setBusy(false);
    }
  };

  const loadDashboard = async (signal) => {
    const epoch = authEpoch.current;
    setOpsBusy(true);
    setOpsError("");
    try {
      const result = await api("/api/admin/dashboard", { signal });
      if (signal?.aborted || epoch !== authEpoch.current) return;
      setDashboard(result);
    } catch (requestError) {
      if (signal?.aborted || epoch !== authEpoch.current) return;
      if (requestError.status === 401) lock();
      else setOpsError("无法读取用户管理与运维，请重试。");
    } finally {
      if (!signal?.aborted && epoch === authEpoch.current) setOpsBusy(false);
    }
  };

  useEffect(() => {
    if (status !== "ready") return undefined;
    const controller = new AbortController();
    const epoch = authEpoch.current;
    setRecentError("");
    api("/api/admin/recent-activity", { signal: controller.signal, cache: "no-store" })
      .then(result => {
        if (!controller.signal.aborted && epoch === authEpoch.current) setRecent(result);
      })
      .catch(requestError => {
        if (controller.signal.aborted || epoch !== authEpoch.current) return;
        if (requestError.status === 401) lock();
        else setRecentError("暂时无法读取最近动态。");
      });
    void loadDashboard(controller.signal);
    return () => controller.abort();
  }, [status, revision]);

  useEffect(() => {
    void loadOverview();
  }, []);

  const login = async (candidate) => {
    if (candidate.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/admin/session", {
        method: "POST",
        body: JSON.stringify({ password: candidate, view: "overview" }),
      });
      setOverview(result);
      playSfx("unlock");
      setPassword("");
      setStatus("ready");
    } catch (requestError) {
      playSfx("error");
      setError(requestError.message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const updatePassword = (nextPassword) => {
    setPassword(nextPassword);
    setError("");
    if (nextPassword.length === 6) void login(nextPassword);
  };

  useNumericKeyboard({
    value: password,
    onChange: updatePassword,
    disabled: busy || status !== "locked",
    allowButtonActivation: true,
  });

  const createSnapshot = async () => {
    if (snapshotAction) return;
    const epoch = authEpoch.current;
    setSnapshotAction("create");
    setSnapshotNotice(null);
    try {
      const result = await api("/api/admin/snapshots", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (epoch !== authEpoch.current) return;
      setDashboard(result.dashboard);
      setSnapshotNotice({ type: "success", text: `已创建 ${result.snapshot.date} 的手动快照。` });
      playSfx("save");
    } catch (requestError) {
      if (epoch !== authEpoch.current) return;
      if (requestError.status === 401) { lock(); return; }
      setSnapshotNotice({ type: "error", text: requestError.message });
      playSfx("error");
    } finally {
      if (epoch === authEpoch.current) setSnapshotAction("");
    }
  };

  const restoreSnapshot = async (userId, snapshotId) => {
    if (snapshotAction) return;
    const user = dashboard?.activeUsers.find((item) => item.id === userId);
    const epoch = authEpoch.current;
    setSnapshotAction("restore");
    setSnapshotNotice(null);
    try {
      const result = await api("/api/admin/restore", {
        method: "POST",
        body: JSON.stringify({ userId, snapshotId, confirmation: "恢复" }),
      });
      if (epoch !== authEpoch.current) return;
      setDashboard(result.dashboard);
      setSnapshotNotice({
        type: "success",
        text: `${user?.displayName || `#${userId}`} 已恢复 ${result.restore.restoredRecordCount} 条体重记录，恢复前数据已自动保存。`,
      });
      playSfx("save");
    } catch (requestError) {
      if (epoch !== authEpoch.current) return;
      if (requestError.status === 401) { lock(); return; }
      setSnapshotNotice({ type: "error", text: requestError.message });
      playSfx("error");
    } finally {
      if (epoch === authEpoch.current) setSnapshotAction("");
    }
  };

  const logout = async () => {
    lock();
    setBusy(true);
    try {
      await api("/api/admin/session", { method: "DELETE" });
    } catch { setError("未能确认退出，请稍后重试。"); }
    finally { setBusy(false); }
  };

  if (status === "loading") {
    return <main className="admin-login"><div className="admin-login-card admin-loading" role="status"><LoadingFeatureIcon /><p>正在读取后台...</p></div></main>;
  }

  if (status === "overview-error") {
    return <main className="admin-login"><div className="admin-login-card">
      <h1>数据后台</h1><p role="alert">{error}</p>
      <button type="button" className="admin-secondary" onClick={loadOverview}>重试</button>
    </div></main>;
  }

  if (status === "ready") {
    const sections = [["overview-recent", "最近动态", Sparkle], ["overview-body", "身体数据", Gauge],
      ...(overview?.weightTrends ? [["overview-trends", "体重趋势", ChartLineUp]] : []),
      ["overview-usage", "使用与留存", Users],
      ...(overview?.aiAnalytics ? [["overview-ai", "AI 分析", Sparkle]] : []),
      ...(overview?.passcodeHabits ? [["overview-password-habits", "密码习惯", LockKey]] : []),
      ...(overview?.trafficBreakdown ? [["overview-traffic", "设备与地区", Cloud]] : []),
      ["overview-style", "样式偏好", Heart], ["overview-operations", "用户管理与运维", GearSix]];
    return <main className="admin-shell admin-overview admin-integrated" aria-label="数据后台">
      <header className="admin-header overview-header">
        <div><span>体重日历 {overview?.asOf && <>· <time dateTime={overview.asOf}>{overview.asOf}</time></>}</span><h1>数据看板</h1></div>
        <div className="admin-header-actions overview-actions">
          <button type="button" className="admin-secondary admin-icon-only" disabled={busy || !!snapshotAction} onClick={() => { void loadOverview(); setRevision(v => v + 1); }} aria-label={busy?"刷新中":"刷新"} title="刷新"><Refresh aria-hidden="true" /></button>
          <button type="button" className="admin-secondary admin-icon-only" onClick={logout} aria-label="退出" title="退出"><SignOut aria-hidden="true" /></button>
        </div>
      </header>
      <AdminSectionNav sections={sections} />
      <AdminSummaryStrip overview={overview} />
      <AdminRecentActivity data={recent} error={recentError} />
      <AdminOverview data={overview} error={error} />
      {dashboard && opsError && <p className="overview-context" role="alert">{opsError}</p>}
      {dashboard ? <AdminDashboard data={dashboard} onRefresh={() => void loadDashboard()}
        refreshing={opsBusy} snapshotAction={snapshotAction} snapshotNotice={snapshotNotice}
        onCreateSnapshot={createSnapshot} onRestore={restoreSnapshot} onRemarkSaved={handleRemarkSaved} />
        : <section className="admin-section overview-section" id="overview-operations" aria-labelledby="operations-heading"><h2 id="operations-heading">用户管理与运维</h2>{opsError ? <p role="alert">{opsError} <button type="button" className="admin-secondary" onClick={() => void loadDashboard()}>重试</button></p> : <p>正在读取运维工具...</p>}</section>}
    </main>;
  }

  return (
    <main className="admin-login" aria-label="数据后台密码验证">
      <div className="admin-login-card admin-login-keypad">
        <div className={`pin-dots ${error ? "has-error" : ""}`} aria-label={`已输入 ${password.length} 位`}>
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className={index < password.length ? "filled" : ""} />
          ))}
        </div>
        <Keypad value={password} onChange={updatePassword} disabled={busy} />
        <div className="admin-login-error" role={error ? "alert" : "status"}>{error || (busy ? "正在验证..." : "")}</div>
      </div>
    </main>
  );
}

function CalendarRoot() {
  const [screen, setScreen] = useState("loading");
  const [accountData, setAccountData] = useState(null);
  const [accountPasscode, setAccountPasscode] = useState("");
  const [localData, setLocalData] = useState(() => loadLocalData());
  const [demoData, setDemoData] = useState(() => makeDemoData());
  useVisitTracking("/");

  useEffect(() => {
    let active = true;

    api("/api/me")
      .then((data) => {
        if (!active) return;
        setAccountData(calendarDataWithCachedReport(normalizeCalendarData(data, { syncEnabled: true })));
        setScreen("account");
      })
      .catch(() => {
        if (!active) return;
        const savedLocalData = loadLocalData();
        if (savedLocalData) {
          setLocalData(savedLocalData);
          void reportLocalState(savedLocalData);
          setScreen("local");
        } else {
          setScreen("demo");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const resetToDemo = () => {
    setAccountData(null);
    setAccountPasscode("");
    setLocalData(null);
    setDemoData(makeDemoData());
    setScreen("demo");
  };

  const persistLocalData = (nextData) => {
    const normalized = calendarDataWithCachedReport(normalizeCalendarData(nextData, { syncEnabled: false }));
    saveLocalData(normalized);
    void reportLocalState(normalized);
    setLocalData(normalized);
    return normalized;
  };

  const openLocalCalendar = () => {
    const savedLocalData = loadLocalData();
    const nextData = savedLocalData || makeLocalData();
    persistLocalData(nextData);
    setAccountData(null);
    setAccountPasscode("");
    setScreen("local");
  };

  const finishCloudConnection = (cloudData, passcode) => {
    const normalized = calendarDataWithCachedReport(normalizeCalendarData(cloudData, { syncEnabled: true }));
    if (normalized.account.aiReport) cacheAiReport(normalized.account, normalized.account.aiReport);
    clearLocalData();
    setLocalData(null);
    setAccountData(normalized);
    setAccountPasscode(passcode || "");
    setScreen("account");
  };

  const convertCloudDataToLocal = (cloudData) => {
    const localCopy = persistLocalData({
      ...cloudData,
      account: {
        ...cloudData.account,
        syncEnabled: false,
        phoneLast4Required: false,
      },
    });
    setAccountData(null);
    setAccountPasscode("");
    setScreen("local");
    return localCopy;
  };

  const logout = async (dataToKeep = null) => {
    try {
      await api("/api/sessions", { method: "DELETE" });
    } finally {
      if (dataToKeep) {
        convertCloudDataToLocal(dataToKeep);
      } else if (localData) {
        setAccountData(null);
        setAccountPasscode("");
        setScreen("local");
      } else {
        resetToDemo();
      }
    }
  };

  const handleDeleted = (localCopy) => {
    if (localCopy) {
      convertCloudDataToLocal(localCopy);
    } else {
      resetToDemo();
    }
  };

  if (screen === "loading") {
    return (
      <main className="loading-screen" data-theme={demoData.account.theme} data-font={demoData.account.fontStyle} role="status">
        <LoadingFeatureIcon />
        <p>正在打开你的日历...</p>
      </main>
    );
  }

  if (screen === "account" && accountData) {
    return (
      <>
        <BehaviorTracking enabled />
        <CalendarApp
          key={`account-${accountData.account.userId}`}
          initialData={accountData}
          mode="cloud"
          accountPasscode={accountPasscode}
          onLogout={logout}
          onDeleted={handleDeleted}
          onPasscodeChanged={setAccountPasscode}
          onCloudConnected={finishCloudConnection}
        />
      </>
    );
  }

  if (screen === "local" && localData) {
    return (
      <>
        <BehaviorTracking enabled clientUid={localData.account.userId} />
        <CalendarApp
          key={`local-${localData.account.userId}`}
          initialData={localData}
          mode="local"
          accountPasscode=""
          onLogout={logout}
          onDeleted={handleDeleted}
          onPasscodeChanged={setAccountPasscode}
          onLocalDataChange={persistLocalData}
          onCloudConnected={finishCloudConnection}
        />
      </>
    );
  }

  return (
    <IconContext.Provider value={iconContextForFont(demoData.account.fontStyle)}>
      <div className="app-root" data-theme={demoData.account.theme} data-font={demoData.account.fontStyle}>
        <CalendarApp
          key={`demo-${demoData.account.theme}-${demoData.account.fontStyle}`}
          initialData={demoData}
          demo
          onOpenAccount={openLocalCalendar}
        />
      </div>
    </IconContext.Provider>
  );
}

function PublicAboutPage() {
  useVisitTracking("/about");
  return <AboutPage standalone />;
}

function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(browserLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem("weight-calendar:language", language);
    } catch {
      // The interface still works when browser storage is disabled.
    }
    if (window.location.pathname.replace(/\/+$/, "") === "/data") return;
    const pagePath = window.location.pathname.replace(/\/+$/, "") || "/";
    const title = pagePath === "/about"
      ? `${tFor(language, "aboutPrivacy")} | ${tFor(language, "appName")}`
      : tFor(language, "seoTitle");
    const description = tFor(language, "seoDescription");
    const canonicalUrl = `https://wcal.mikeywa.site${pagePath === "/about" ? "/about" : "/"}`;
    document.title = title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
    document.querySelector('meta[property="og:description"]')?.setAttribute("content", description);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute("content", title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute("content", description);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", canonicalUrl);
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", canonicalUrl);
  }, [language]);

  const value = useMemo(() => ({
    language,
    setLanguage: setLanguageState,
    t: (key, values) => tFor(language, key, values),
  }), [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export default function App() {
  useInterfaceSounds();
  useEffect(() => installKeyboardNavigation(), []);
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return (
    <IconContext.Provider value={ICON_CONTEXT_BY_FONT.regular}>
      <MotionConfig reducedMotion="user">
        <I18nProvider>
          {path === "/data" ? <AdminApp /> : path === "/about" ? <PublicAboutPage /> : <CalendarRoot />}
        </I18nProvider>
      </MotionConfig>
    </IconContext.Provider>
  );
}
