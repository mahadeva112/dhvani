import { FlowArrow } from './FlowArrow';
import React from 'react';
import {
  Keyboard,
  AudioWaveform,
  Activity,
  KeyRound,
  Mic,
  AlignLeft,
  FolderOpen,
  SlidersHorizontal,
  Plus,
  Check,
  AlertCircle,
  Film,
  Music,
  Speech,
  Download,
  RefreshCw, ListVideo, ChevronDown, X } from 'lucide-react';
import { useMenuMotion } from './useMenuMotion';
import { queueLeft } from '../services/renderQueue';
import { BatchJob, ProcessingStatus } from '../types';
import { UpdateControl, UpdateLogo, openUpdates, updatesSupported, useUpdateState } from './UpdateControl';
import { AppSizeWindow, appSizeSummary, openAppSize, useAppSize, useAppSpacing } from './AppSize';
import { BigFilesWindow, bigFilesSummary, openBigFiles, useReadByPath } from './BigFilesWindow';
import { ALargeSmall, ClipboardList, Columns2, Copy, GraduationCap, HardDrive, NotebookPen, Package, Plug } from 'lucide-react';
import { openBatchWindow } from '../services/batchDub';
import { openStyleWindow } from '../services/ownStyles';
import { useMemory } from '../services/memory';
import { openMemory } from './MemoryWindow';
import { openFormatsWindow } from '../services/formatStore';
import { PresetShareWindow, openPresetShare, presetShareSummary } from './PresetShareWindow';
import { AiAppsWindow, aiAppsSummary, aiAppsSupported, openAiApps, useAiApps } from './AiAppsWindow';
import { CenteredPanel } from './CenteredPanel';
import { TaskIcons } from './TaskIcons';
import { STEP_HEADER_SLOT_ID } from './stepHeaderSlot';
import { ToolsHub, type ToolsHubItem } from './ToolsHub';
import { OPEN_TOOLS_EVENT } from './toolsReturn';
import { readOptions } from './SyncPanel';
import { SYNC_JOIN_PRESET_OPTIONS, SYNC_SCREEN_OPTIONS, type SyncJoinPreset, type SyncScreen } from '../services/syncService';
import { projectName } from '../services/projects';
import { projectGroups } from '../services/openProjects';
import type { CartesiaUsage, GatewayUsage } from '../services/usageService';

/** The dub language a new install starts on. */
export const DEFAULT_TARGET_LANGUAGE = 'Hindi';

export const DEFAULT_LANGUAGES = [
  { code: 'Assamese', label: 'Assamese (অসমীয়া)' },
  { code: 'Bengali', label: 'Bengali (বাংলা)' },
  { code: 'Gujarati', label: 'Gujarati (ગુજરાતી)' },
  { code: 'Hindi', label: 'Hindi (हिन्दी)' },
  { code: 'Kannada', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'Malayalam', label: 'Malayalam (മലയാളം)' },
  { code: 'Marathi', label: 'Marathi (मराठी)' },
  { code: 'Nepali', label: 'Nepali (नेपाली)' },
  { code: 'Odia', label: 'Odia (ଓଡ଼ିଆ)' },
  { code: 'Punjabi', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'Tamil', label: 'Tamil (தமிழ்)' },
  { code: 'Telugu', label: 'Telugu (తెలుగు)' },
];

/** Something running on the active job, for the status pill and the progress line. */
export interface HeaderActivity {
  /** One short word for the pill ("Dubbing"). */
  label: string;
  /** The longer story, shown on hover. */
  detail?: string;
  /** 0 to 1, or null when the work can't say how far it has got. */
  fraction: number | null;
}

/** The ElevenLabs plan's character allowance. */
export interface HeaderQuota {
  used: number;
  limit: number;
  tier?: string;
  resetUnix?: number;
  /** Extra credit (usage past the plan) is switched on for this account. */
  extraCredit?: boolean;
  /** What the extra credit has cost so far this period. */
  overage?: { amount: number; currency: string } | null;
}

export interface ProHeaderProps {
  activeJob: BatchJob | null;
  /** The step on screen and how to change it. */
  activeStep: number;
  onStepChange: (step: number) => void;
  /** The last step that may be opened (services/steps.ts openSteps), and why each later one can't be yet. */
  openUpTo?: number;
  lockedWhy?: Record<number, string>;
  /** Spoken language shown next to the file; empty means auto-detect. */
  sourceLanguage?: string;
  targetLanguage?: string;
  mediaDuration?: number;
  activity?: HeaderActivity | null;
  /** Lines reworded or retaken since the last sync: Sync shows how many. */
  syncPendingCount?: number;
  quota?: HeaderQuota | null;
  /** Cartesia credits used this month, and the LLM gateway's budget, for the balance popover. */
  cartesiaUsage?: CartesiaUsage | null;
  gatewayUsage?: GatewayUsage | null;
  /** When the balances were last fetched, and whether a fetch is running. */
  usageUpdatedAt?: number | null;
  usageLoading?: boolean;
  /** Fetches every balance again; also called when the popover opens. */
  onRefreshUsage?: () => void;
  /** The engine speaking the dub. ElevenLabs always transcribes. */
  voiceEngine?: 'elevenlabs' | 'cartesia';
  /** True when a Cartesia key is set up; shows Cartesia in the services panel. */
  cartesiaReady?: boolean;
  elevenLabsReady?: boolean;
  translationReady?: boolean;
  /** One line describing where translation runs. */
  translationSummary?: string | null;
  voiceSummary?: string | null;
  /** The voice the dub is spoken in, for Tools and settings. */
  voiceName?: string | null;
  translationStyleName?: string | null;
  onOpenSettings?: () => void;
  /** Opens the API & translation engine dialog. Hidden when keys are env-managed. */
  onOpenApiSettings?: () => void;
  onOpenCustomPrompt?: () => void;
  onOpenPhoneticKeyboard?: () => void;
  /** Dubs AI apps are making through Dhvani: the chip, shown left of the update control. */
  agentChip?: React.ReactNode;
  /** An AI app working inside this window: beside the project, where the header has room. */
  aiChip?: React.ReactNode;
  /** Opens Compare translations (Dhvani's and ElevenLabs' side by side); left out when there is nothing to compare. */
  onOpenCompareTranslations?: () => void;
  onOpenVoiceChanger?: () => void;
  /** Opens the standalone text-to-speech studio. */
  onOpenTextToSpeech?: () => void;
  onOpenPauseSensitivity?: () => void;
  /** Opens the Sync settings window: how each dub line is placed. */
  onOpenSyncSettings?: () => void;
  pauseSensitivity?: number;
  onResetSession?: () => void;
  /** Opens Your projects, the full list (the header's Projects button). */
  onOpenQueue?: () => void;
  /** Every saved project, for the project list under the name. */
  projects?: BatchJob[];
  /** Opens another project from the list under the project name. */
  onSelectProject?: (id: string) => void;
  /** The projects opened since Dhvani started, and the one open before this (Ctrl + `). */
  openProjects?: string[];
  previousProject?: string | null;
  /** Where an open project was left, or what is running on it. */
  projectState?: (id: string) => ProjectState;
  /** Takes a project out of the open ones; it stays in Your projects. */
  onCloseProject?: (id: string) => void;
}

/** What an open project's row says: its page and time, or its work and how far that is (null: no telling). */
export interface ProjectState {
  text: string;
  work?: { share: number | null };
  /** Its work ended while another project was open. */
  done?: boolean;
}
const NO_PROJECTS: string[] = [];

/** How far a project's work is, as a ring; turning when there is no telling. */
const WorkRing: React.FC<{ share: number | null }> = ({ share }) => (
  <svg viewBox="0 0 16 16" className={`w-3.5 h-3.5 shrink-0 ${share === null ? 'animate-spin' : ''}`} aria-hidden="true">
    <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" className="stroke-slate-700" />
    <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" pathLength={100} strokeDasharray={`${Math.round((share ?? 0.25) * 100)} 100`} transform="rotate(-90 8 8)" className="stroke-indigo-300" />
  </svg>
);

const formatClock = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** 61840 -> "62k", 5895000 -> "5.9M" */
const compact = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

/** Colour for a share left: red under 10%, amber under 25%. */
const shareTone = (share: number | null) =>
  share === null
    ? { bar: 'bg-slate-600', text: 'text-slate-100', border: 'border-edge' }
    : share < 0.1
      ? { bar: 'bg-rose-400', text: 'text-rose-300', border: 'border-rose-900/60' }
      : share < 0.25
        ? { bar: 'bg-amber-400', text: 'text-amber-300', border: 'border-amber-900/60' }
        : { bar: 'bg-emerald-400', text: 'text-slate-100', border: 'border-edge' };

const shortDate = (when: number | string) =>
  new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** A line-join preset's name, as Sync settings shows it. */
const presetName = (sync: { preset: SyncJoinPreset; screen?: SyncScreen }) =>
  [
    (SYNC_JOIN_PRESET_OPTIONS.find((p) => p.id === sync.preset)?.label ?? 'Custom').replace(' (recommended)', ''),
    sync.screen && sync.screen !== 'any' && SYNC_SCREEN_OPTIONS.find((s) => s.id === sync.screen)?.label,
  ].filter(Boolean).join(' · ');

const money = (n: number) => `$${Math.max(0, n).toFixed(2)}`;

const gatewayReset = (usage: GatewayUsage) =>
  usage.resetAt ? `Resets ${shortDate(usage.resetAt)}` : usage.resetPeriod ? `Resets ${usage.resetPeriod}` : undefined;

/** "Updated just now", "Updated 4 min ago". */
const updatedLabel = (at: number | null | undefined) => {
  if (!at) return '';
  const minutes = Math.floor((Date.now() - at) / 60000);
  return minutes < 1 ? 'Updated just now' : minutes < 60 ? `Updated ${minutes} min ago` : `Updated ${shortDate(at)}`;
};

/** One service in the balance popover. The border turns amber or red as its balance runs low. */
const UsageCard: React.FC<{
  name: string;
  role: string;
  chip?: string;
  ok: boolean;
  share: number | null;
  children: React.ReactNode;
}> = ({ name, role, chip, ok, share, children }) => (
  <div className={`p-3 rounded-xl border bg-slate-950/50 ${shareTone(share).border}`}>
    <div className="flex items-center gap-2 min-w-0">
      <span className={`w-2 h-2 rounded-full shrink-0 ${ok ? 'bg-emerald-400' : 'bg-slate-600'}`} />
      <span className="text-[13px] font-semibold text-slate-100 flex-1 truncate">{name}</span>
      {chip && (
        <span className="max-w-[9rem] truncate text-[10.5px] font-medium px-1.5 py-px rounded-md bg-slate-800 text-slate-400">
          {chip}
        </span>
      )}
    </div>
    <p className="text-[11px] text-slate-500 ml-4 mb-2 truncate">{role}</p>
    {children}
  </div>
);

/** A big remaining figure over a bar, with the exact numbers and the reset date beneath. */
const Balance: React.FC<{ value: string; unit: string; share: number; left: string; right?: string }> = ({
  value,
  unit,
  share,
  left,
  right,
}) => (
  <>
    <div className="flex items-baseline gap-1.5">
      <span className={`font-mono tabular-nums text-xl font-semibold ${shareTone(share).text}`}>{value}</span>
      <span className="text-xs text-slate-400">{unit}</span>
    </div>
    <div className="h-1.5 my-1.5 rounded-full bg-slate-800 overflow-hidden">
      <div className={`h-full rounded-full ${shareTone(share).bar}`} style={{ width: `${Math.min(1, share) * 100}%` }} />
    </div>
    <div className="flex justify-between gap-2 text-[11px] text-slate-500">
      <span className="font-mono tabular-nums">{left}</span>
      {right && <span className="whitespace-nowrap">{right}</span>}
    </div>
  </>
);

export const ProHeader: React.FC<ProHeaderProps> = ({
  agentChip,
  aiChip,
  activeJob,
  activeStep,
  onStepChange,
  openUpTo = 4,
  lockedWhy: lockReasons = {},
  sourceLanguage,
  targetLanguage,
  mediaDuration,
  activity = null,
  syncPendingCount = 0,
  quota = null,
  cartesiaUsage = null,
  gatewayUsage = null,
  usageUpdatedAt = null,
  usageLoading = false,
  onRefreshUsage,
  voiceEngine = 'elevenlabs',
  cartesiaReady = false,
  elevenLabsReady = true,
  translationReady = true,
  translationSummary,
  voiceSummary,
  voiceName,
  translationStyleName,
  onOpenSettings,
  onOpenApiSettings,
  onOpenCustomPrompt,
  onOpenPhoneticKeyboard,
  onOpenCompareTranslations,
  onOpenVoiceChanger,
  onOpenTextToSpeech,
  onOpenPauseSensitivity,
  onOpenSyncSettings,
  pauseSensitivity = 50,
  onResetSession,
  onOpenQueue,
  projects = [],
  onSelectProject,
  openProjects = NO_PROJECTS,
  previousProject = null,
  projectState,
  onCloseProject,
}) => {
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const [servicesOpen, setServicesOpen] = React.useState(false);
  const toolsRef = React.useRef<HTMLDivElement>(null);
  const closeTools = React.useCallback(() => setToolsOpen(false), []);
  // Back in a tool window opened from the list opens the list again.
  React.useEffect(() => {
    const reopen = () => {
      setServicesOpen(false);
      setToolsOpen(true);
    };
    window.addEventListener(OPEN_TOOLS_EVENT, reopen);
    return () => window.removeEventListener(OPEN_TOOLS_EVENT, reopen);
  }, []);
  const closeServices = React.useCallback(() => setServicesOpen(false), []);


  const hasCues = Boolean(activeJob && activeJob.segments.length > 0);
  const hasDub = Boolean(activeJob?.synthesizedAudioUrl || activeJob?.syncedAudioUrl);
  const hasSync = Boolean(activeJob?.syncedAudioUrl && activeJob?.syncReport);
  const servicesOk = elevenLabsReady && translationReady;
  /** What an engine is doing right now, e.g. "Transcription and voice", or "Off". */
  const roleOf = (engine: 'elevenlabs' | 'cartesia') => {
    // ElevenLabs always transcribes; the voice engine is the user's choice.
    const roles = [engine === 'elevenlabs' && 'Transcription', voiceEngine === engine && 'voice'].filter(Boolean) as string[];
    if (roles.length === 0) return 'Off';
    const text = roles.join(' and ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const quotaLeft = quota ? Math.max(0, quota.limit - quota.used) : null;
  const quotaShare = quota && quota.limit > 0 ? quotaLeft! / quota.limit : null;
  // Past the plan with extra credit on: work goes on, paid as it is used.
  const onExtraCredit = !!quota && quota.used >= quota.limit && !!quota.extraCredit;
  const overageText =
    quota?.overage && quota.overage.amount > 0
      ? `${quota.overage.currency.toUpperCase() === 'USD' ? '$' : quota.overage.currency.toUpperCase() + ' '}${quota.overage.amount.toFixed(2)}`
      : null;
  const extraCreditLine = onExtraCredit
    ? `Plan used up · extra credit on${overageText ? ` · ${overageText} so far` : ''}`
    : quota?.extraCredit && overageText
      ? `Extra credit on · ${overageText} so far`
      : null;
  const gatewayShare =
    gatewayUsage && typeof gatewayUsage.spent === 'number' && gatewayUsage.limit && gatewayUsage.limit > 0
      ? Math.max(0, gatewayUsage.limit - gatewayUsage.spent) / gatewayUsage.limit
      : null;
  // One small bar per service that reports a balance, so a low one shows without opening the popover.
  const pillBars = [
    elevenLabsReady && quotaShare !== null && { key: 'elevenlabs', share: quotaShare },
    gatewayShare !== null && { key: 'gateway', share: gatewayShare },
  ].filter(Boolean) as { key: string; share: number }[];

  // A dialog on screen blocks Ctrl+K.
  React.useEffect(() => {
    const blockingDialog = '[aria-modal="true"]:not([aria-label="Video edit"]):not([aria-label="Motion"])';
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      if (!toolsOpen && document.querySelector(blockingDialog)) return;
      e.preventDefault();
      setServicesOpen(false);
      setToolsOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toolsOpen]);

  /** The sync settings this project will use, read the way the Dub step reads them. */
  const sync = readOptions(activeJob?.syncOptions);
  const engineName = voiceEngine === 'cartesia' ? 'Cartesia' : 'ElevenLabs';
  const lineCount = activeJob?.segments.length ?? 0;
  const updateState = useUpdateState();
  const updateOffered = Boolean(updateState?.version) && ['available', 'downloading', 'unpacking', 'downloaded'].includes(updateState!.status);
  /** Where a newer version shows, now that the header has no Update button. */
  const updateSummary = !updateState
    ? null
    : updateState.status === 'downloading'
      ? `Downloading ${updateState.version} · ${Math.round(updateState.percent || 0)}%`
      : updateState.status === 'unpacking'
        ? `Getting ${updateState.version} ready`
      : updateState.status === 'downloaded'
        ? updateState.canInstall
          ? `${updateState.version} ready · restart to update`
          : `${updateState.version} downloaded`
        : updateOffered
          ? updateState.nativeBuild
            ? 'Apple Silicon version available'
            : `${updateState.version} available`
          : updateState.status === 'checking'
            ? 'Checking…'
            : updateState.status === 'not-available'
              ? `${updateState.currentVersion} · up to date`
              : `Version ${updateState.currentVersion}`;
  const appSize = useAppSize();
  const { apps: aiApps } = useAiApps();
  const appSpacing = useAppSpacing();
  const readByPath = useReadByPath();
  const memory = useMemory();
  const memorySummary = !memory.on ? 'Off' : memory.items.length ? `${memory.items.length} thing${memory.items.length === 1 ? '' : 's'} remembered` : 'Nothing told yet';
  const hubItems: ToolsHubItem[] = [
    onOpenPhoneticKeyboard && {
      id: 'keyboard',
      group: 'Studio',
      label: 'Phonetic keyboard',
      hint: 'Type Roman, get Indian script',
      summary: targetLanguage || DEFAULT_TARGET_LANGUAGE,
      icon: Keyboard,
      tone: 'indigo',
      onOpen: onOpenPhoneticKeyboard,
    },
    onOpenCompareTranslations && {
      id: 'compare-translations',
      group: 'Studio',
      label: 'Compare translations',
      hint: "Dhvani's and ElevenLabs' lines side by side; pick line by line",
      summary: 'No credits used',
      icon: Columns2,
      tone: 'indigo',
      onOpen: onOpenCompareTranslations,
    },
    {
      id: 'dub-many',
      group: 'Studio',
      label: 'Dub many',
      hint: 'Several files into several languages',
      summary: null,
      icon: Copy,
      tone: 'indigo',
      onOpen: openBatchWindow,
    },
    onOpenTextToSpeech && {
      id: 'tts',
      group: 'Studio',
      label: 'Text to speech',
      hint: 'Voice any text, compare both engines',
      summary: engineName,
      icon: Speech,
      tone: 'teal',
      onOpen: onOpenTextToSpeech,
    },
    onOpenVoiceChanger && {
      id: 'voice-changer',
      group: 'Studio',
      label: 'Voice changer',
      hint: 'Keep the delivery, swap the voice',
      summary: hasSync ? 'Synced dub ready' : null,
      icon: AudioWaveform,
      tone: 'pink',
      onOpen: onOpenVoiceChanger,
    },
    onOpenPauseSensitivity && {
      id: 'pauses',
      group: 'Studio',
      label: 'Pause detection',
      hint: 'How lines are split at pauses',
      summary: `${pauseSensitivity}${hasCues ? ` · ${lineCount} lines` : ''}`,
      icon: Activity,
      tone: 'amber',
      onOpen: onOpenPauseSensitivity,
    },
    onOpenApiSettings && {
      id: 'api',
      group: 'Settings',
      label: 'API settings',
      hint: 'ElevenLabs, Cartesia and your translation engine',
      summary: translationSummary,
      icon: KeyRound,
      tone: 'slate',
      onOpen: onOpenApiSettings,
    },
    onOpenSettings && {
      id: 'voice',
      group: 'Settings',
      label: 'Voice settings',
      hint: 'The voice engine and how the voice sounds',
      summary: [voiceName, voiceSummary].filter(Boolean).join(' · ') || null,
      icon: Mic,
      tone: 'blue',
      onOpen: onOpenSettings,
    },
    onOpenSyncSettings && {
      id: 'sync',
      group: 'Settings',
      label: 'Sync settings',
      hint: 'How each dub line is placed',
      summary: `${sync.voicing === 'continuous' ? 'Continuous read' : 'Line by line'} · ${presetName(sync)}`,
      icon: SlidersHorizontal,
      tone: 'violet',
      onOpen: onOpenSyncSettings,
    },
    onOpenCustomPrompt && {
      id: 'style',
      group: 'Settings',
      label: 'Translation style',
      hint: 'How translations are written: your own styles with their rules, a sample script, sentences and words',
      summary: translationStyleName,
      icon: AlignLeft,
      tone: 'emerald',
      onOpen: onOpenCustomPrompt,
    },
    {
      id: 'memory',
      group: 'Settings',
      label: 'Memory',
      hint: 'What Dhvani knows about how you work, from the translation to the export: tell it, change it, forget it',
      summary: memorySummary,
      icon: NotebookPen,
      tone: 'indigo',
      onOpen: openMemory,
    },
    {
      id: 'formats',
      group: 'Settings',
      label: 'Formats',
      hint: 'How a whole video is edited (captions, title, logo, colour), saved under one name and put on other videos',
      summary: null,
      icon: ClipboardList,
      tone: 'indigo',
      onOpen: () => openFormatsWindow(),
    },
    {
      id: 'learned',
      group: 'Settings',
      label: 'Learned from your scripts',
      hint: 'The lines and words you corrected, used in the next translation',
      summary: null,
      icon: GraduationCap,
      tone: 'emerald',
      onOpen: () => openStyleWindow('lines'),
    },
    {
      id: 'app-size',
      group: 'App',
      label: 'App size',
      hint: "Everything on screen smaller or bigger together, and how much room the gaps take (Roomy, Normal, Compact)",
      summary: appSizeSummary(appSize, appSpacing),
      icon: ALargeSmall,
      tone: 'slate',
      onOpen: openAppSize,
    },
    {
      id: 'big-files',
      group: 'App',
      label: 'Big files',
      hint: 'Read the sound of a long video where it is on this computer, instead of copying the whole file to Dhvani first (desktop app, beta)',
      summary: bigFilesSummary(readByPath),
      icon: HardDrive,
      tone: 'slate',
      onOpen: openBigFiles,
    },
    {
      id: 'render-queue',
      group: 'App',
      label: 'Render queue',
      hint: 'Videos waiting to be made, from any project and in any preset; Render all makes them one after another',
      summary: queueLeft() > 0 ? `${queueLeft()} waiting` : 'Empty',
      icon: ListVideo,
      tone: 'violet',
      onOpen: () => window.dispatchEvent(new CustomEvent('dhvani:open-render-queue')),
    },
    {
      id: 'presets',
      group: 'App',
      label: 'Presets',
      hint: 'Export your caption looks, text looks and settings to a file, or import a file someone sent you',
      summary: presetShareSummary(),
      icon: Package,
      tone: 'indigo',
      onOpen: () => openPresetShare(),
    },
    aiAppsSupported() && {
      id: 'ai-apps',
      group: 'App',
      label: 'Use from AI apps',
      hint: "Connect Dhvani's tools to Claude Desktop, Antigravity, Codex or Cursor (MCP)",
      summary: aiAppsSummary(aiApps),
      icon: Plug,
      tone: 'slate',
      onOpen: openAiApps,
    },
    updatesSupported() && {
      id: 'updates',
      group: 'App',
      label: updateOffered ? 'Update available' : 'Check for updates',
      hint: 'Look for a newer Dhvani and install it',
      summary: updateSummary,
      icon: RefreshCw,
      tone: updateOffered ? 'blue' : 'slate',
      // With a version already on offer, open it as it is rather than checking again.
      onOpen: () => openUpdates(!updateOffered),
    },
  ].filter(Boolean) as ToolsHubItem[];

  /** At the foot of the list: what is connected, and how much ElevenLabs has left. */
  const hubFooter = (
    <>
      {elevenLabsReady && quota && quotaShare !== null && (
        <div className="mb-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">ElevenLabs</span>
            <span className="text-slate-500">{onExtraCredit ? `Extra credit${overageText ? ` · ${overageText}` : ''}` : `${compact(quotaLeft!)} left`}</span>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-slate-800 overflow-hidden">
            <div className={`h-full rounded-full ${shareTone(quotaShare).bar}`} style={{ width: `${Math.min(1, quotaShare) * 100}%` }} />
          </div>
        </div>
      )}
      <div className="flex items-center gap-3 text-[11px] text-slate-500">
        {[
          { name: 'ElevenLabs', ok: elevenLabsReady },
          { name: 'Cartesia', ok: cartesiaReady },
          { name: 'Translation', ok: translationReady },
        ].map((s) => (
          <span key={s.name} className="flex items-center gap-1" title={s.ok ? `${s.name}: connected` : `${s.name}: not set up`}>
            <span className={`w-1.5 h-1.5 rounded-full ${s.ok ? 'bg-emerald-400' : 'bg-slate-600'}`} />
            {s.name}
          </span>
        ))}
      </div>
    </>
  );

  // Balances go stale between dubs; opening the popover fetches them again.
  React.useEffect(() => {
    if (servicesOpen) onRefreshUsage?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servicesOpen]);

  /**
   * Video edit's bar holds only what is used while editing (Mock A, user, 2026-12-23): the project, the steps,
   * Undo, Redo and ⋯, small icons and Export. The languages and length are in the name's tip, New dub is in its
   * menu, the balance is a dot, and only running work or an error is written out.
   */
  const editing = activeStep === 4;

  const statusPill = (() => {
    if (!activeJob) return null;
    if (activity) {
      return (
        // Just a spinner and one word; how far it is runs along the header's bottom edge, the rest is in the tip.
        <span
          role="status"
          title={[activity.detail ?? activity.label, activity.fraction !== null && activity.fraction > 0 ? `${Math.round(activity.fraction * 100)}%` : null].filter(Boolean).join(' · ')}
          className="inline-flex items-center gap-1.5 text-indigo-300/90 text-[12px] font-medium whitespace-nowrap"
        >
          <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-current border-r-transparent animate-spin" />
          {activity.label}
        </span>
      );
    }
    if (activeJob.status === ProcessingStatus.ERROR) {
      return (
        <span className="inline-flex items-center gap-1.5 text-rose-300 text-[12px] font-medium whitespace-nowrap" title={activeJob.errorMsg || undefined}>
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" /> Error
        </span>
      );
    }
    if (hasDub && !editing) {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-300/90 text-[12px] font-medium whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Dub ready
        </span>
      );
    }
    return null;
  })();

  // Each step opens once the one before it is done, and can't be opened while that one's work runs.
  const lockedWhy = (n: number) => lockReasons[n] || 'Finish the step before it first';
  const steps = [
    { n: 1, label: 'Source & voice', enabled: true },
    { n: 2, label: 'Review', enabled: openUpTo >= 2 },
    { n: 3, label: 'Dub', enabled: openUpTo >= 3 },
    { n: 4, label: 'Video edit', enabled: openUpTo >= 3 && !lockReasons[4] },
  ];

  // Ctrl + 1, 2, 3, 4 open a step, as the tabs do; not while a window is open over the page.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^[1234]$/.test(e.key)) return;
      if (document.querySelector('[aria-modal="true"]:not([aria-label="Video edit"]):not([aria-label="Motion"])')) return;
      const n = Number(e.key);
      if (!steps[n - 1].enabled) return;
      e.preventDefault();
      onStepChange(n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openUpTo, onStepChange, lockReasons[4]]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl + `: the project open before this one, and back again.
  React.useEffect(() => {
    if (!previousProject || !onSelectProject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Backquote' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat) return;
      if (document.querySelector('[aria-modal="true"]:not([aria-label="Video edit"])')) return;
      e.preventDefault();
      onSelectProject(previousProject);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previousProject, onSelectProject]);

  // The project name opens a short list of projects; All projects opens the full window.
  const [projectMenuOpen, setProjectMenuOpen] = React.useState(false);
  const projectMenuRef = React.useRef<HTMLDivElement>(null);
  const projectMenuMotion = useMenuMotion(projectMenuOpen);
  React.useEffect(() => {
    if (!projectMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!projectMenuRef.current?.contains(e.target as Node)) setProjectMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setProjectMenuOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [projectMenuOpen]);
  const listed = React.useMemo(() => projectGroups(projects, openProjects), [projects, openProjects]);
  const isVideoFile = (f?: File | null) => Boolean(f && (f.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi)$/i.test(f.name)));
  const ageOf = (at?: number) => {
    if (!at) return '';
    const min = Math.floor((Date.now() - at) / 60000);
    if (min < 1) return 'now';
    if (min < 60) return `${min} min`;
    if (min < 60 * 24) return `${Math.floor(min / 60)} h`;
    return shortDate(at);
  };
  const ghostIcon =
    'w-[30px] h-[30px] flex items-center justify-center rounded-[7px] text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors cursor-default shrink-0';
  /** A project in the name's menu: an open one says where it was left, or how far its work is. */
  const projectRow = (p: BatchJob, open: boolean) => {
    const current = p.id === activeJob?.id;
    const state = open ? projectState?.(p.id) : undefined;
    const Icon = isVideoFile(p.file) ? Film : Music;
    const canClose = open && !current && Boolean(onCloseProject);
    return (
      <div key={p.id} className={`group/row relative rounded-md ${current ? 'bg-white/[0.07] text-slate-100' : 'text-slate-300 hover:bg-white/[0.05]'}`}>
        <button
          type="button"
          role="menuitem"
          title={open && p.id === previousProject ? `${projectName(p)}\nCtrl + \` goes to it and back` : projectName(p)}
          onClick={() => {
            setProjectMenuOpen(false);
            if (!current) onSelectProject?.(p.id);
          }}
          className="w-full h-8 px-2 flex items-center gap-2 rounded-md text-left text-[12.5px] cursor-default"
        >
          {state?.work ? <WorkRing share={state.work.share} /> : <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
          <span className="truncate flex-1">{projectName(p)}</span>
          {current ? (
            <Check className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
          ) : (
            <span className={`flex items-center gap-2 text-[11px] shrink-0 ${canClose ? 'group-hover/row:pr-5 group-focus-within/row:pr-5' : ''} ${state?.done ? 'text-emerald-300' : 'text-slate-500'}`}>
              {state ? state.text : ageOf(p.updatedAt ?? p.createdAt)}
              {open && p.id === previousProject && <kbd className="font-sans text-slate-500">Ctrl + `</kbd>}
            </span>
          )}
        </button>
        {canClose && (
          <button
            type="button"
            onClick={() => onCloseProject?.(p.id)}
            title="Close. It stays in Your projects."
            aria-label={`Close ${projectName(p)}`}
            className="absolute right-1.5 top-1.5 w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/10 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 cursor-default"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  };
  const balanceShare = pillBars.length > 0 ? Math.min(...pillBars.map((b) => b.share)) : null;
  /** The dot alone on Video edit says how the balance is: extra credit pays past the plan, so only the gateway can then run low. */
  const dotShare = onExtraCredit ? gatewayShare : balanceShare;
  const balanceDot = !servicesOk ? 'bg-amber-400' : editing && dotShare !== null ? shareTone(dotShare).bar : 'bg-emerald-400';
  const balanceText = !servicesOk
    ? 'Needs setup'
    : onExtraCredit
      ? 'Extra credit'
      : elevenLabsReady && quotaLeft !== null
        ? `${compact(quotaLeft)} left`
        : 'Online';
  const balanceAsDot = editing && servicesOk;
  const languagesAndLength = `${sourceLanguage || 'Auto'} to ${targetLanguage || DEFAULT_TARGET_LANGUAGE}${mediaDuration ? ` · ${formatClock(mediaDuration)}` : ''}`;

  return (
    // Over whatever a page holds (z-45 at most) on every step: what hangs from the bar (the projects, the logo's
    // Restart, a step's menus) opens inside its layer. Windows over the whole page start at z-47.
    <header id="app-header" className="relative z-[46] w-full bg-[#0d0f14]/95 border-b border-edge/80 backdrop-blur-md select-none">
      {/* The steps sit in the middle while both sides fit. The right side is never narrower than its buttons, so when they need more the steps move left for them and nothing lies over the steps. */}
      <div className="h-11 pl-3 pr-2.5 sm:pl-4 grid items-center gap-x-3 grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)]">
        {/* Left: the logo, then the project in hand (its name opens the project list) */}
        {/* What stands after the name shows only while this side has room for it (its own width, not the window's) */}
        <div className="@container flex items-center gap-1.5 min-w-0">
          <UpdateLogo busy={Boolean(activity)} />

          {activeJob?.file ? (
            <>
              <div className="relative min-w-0" ref={projectMenuRef}>
                <button
                  type="button"
                  onClick={() => setProjectMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={projectMenuOpen}
                  title={editing ? `${activeJob.file.name}\n${languagesAndLength}\nOpen another project or start a new dub` : `${activeJob.file.name} · open another project`}
                  className={`h-[30px] max-w-full px-2 flex items-center gap-1.5 rounded-[7px] min-w-0 transition-colors cursor-default ${
                    projectMenuOpen ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="text-[13px] font-semibold text-slate-100 truncate max-w-[15rem]">{projectName(activeJob)}</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${projectMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {projectMenuMotion.shown && (
                  <div
                    role="menu"
                    onAnimationEnd={projectMenuMotion.onAnimationEnd}
                    className={`absolute left-0 top-[calc(100%+6px)] w-[19rem] p-1.5 rounded-[10px] border border-slate-700/70 bg-[#12151c] shadow-2xl shadow-black/50 ${projectMenuMotion.motion} origin-top-left`}
                  >
                    {listed.open.length > 0 && (
                      <>
                        <div className="px-2 pt-1 pb-1.5 text-[11px] text-slate-500">Open</div>
                        {listed.open.map((p) => projectRow(p, true))}
                      </>
                    )}
                    {listed.recent.length > 0 && (
                      <div className={`px-2 pb-1.5 text-[11px] text-slate-500 ${listed.open.length > 0 ? 'pt-2.5' : 'pt-1'}`}>
                        {listed.open.length > 0 ? 'Recent' : `Projects · ${projects.length}`}
                      </div>
                    )}
                    {listed.recent.map((p) => projectRow(p, false))}
                    {onOpenQueue && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProjectMenuOpen(false);
                          setToolsOpen(false);
                          setServicesOpen(false);
                          onOpenQueue();
                        }}
                        className="w-full h-8 mt-1 px-2 flex items-center gap-2 rounded-md border-t border-slate-800 text-[12.5px] text-indigo-300 hover:bg-white/[0.05] cursor-default"
                      >
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                        All projects
                      </button>
                    )}
                    {editing && onResetSession && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProjectMenuOpen(false);
                          onResetSession();
                        }}
                        className="w-full h-8 px-2 flex items-center gap-2 rounded-md text-[12.5px] text-indigo-300 hover:bg-white/[0.05] cursor-default"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        New dub
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!editing && (
                <span className="hidden @min-[22rem]:flex shrink-0 items-center gap-1.5 text-[12px] text-slate-500 whitespace-nowrap">
                  {sourceLanguage || 'Auto'}
                  <FlowArrow />
                  {targetLanguage || DEFAULT_TARGET_LANGUAGE}
                  {mediaDuration ? <span>· {formatClock(mediaDuration)}</span> : null}
                </span>
              )}
              {statusPill && (
                <>
                  <span className={`hidden ${editing ? '@min-[18rem]:block' : '@min-[30rem]:block'} w-px h-[18px] bg-slate-800 mx-1.5 shrink-0`} />
                  <span className={`hidden ${editing ? '@min-[18rem]:inline-flex' : '@min-[30rem]:inline-flex'} shrink-0 min-w-[6.25rem]`}>{statusPill}</span>
                </>
              )}
            </>
          ) : (
            <span className="hidden sm:block ml-2 text-[12.5px] text-slate-500 truncate">No media yet. Drop a file or paste a link.</span>
          )}
          {aiChip}
        </div>

        {/* Centre: the four steps as flat tabs; the one on screen is underlined */}
        <nav aria-label="Dubbing steps" className="h-11 flex items-stretch justify-self-center">
          {steps.map((s) => {
            const on = activeStep === s.n;
            return (
              <button
                key={s.n}
                type="button"
                role="tab"
                onClick={() => s.enabled && onStepChange(s.n)}
                disabled={!s.enabled}
                aria-selected={on}
                aria-current={on ? 'step' : undefined}
                aria-label={s.enabled ? undefined : `${s.label}, not available yet. ${lockedWhy(s.n)}.`}
                title={s.enabled ? `${s.label}  (Ctrl ${s.n})` : lockedWhy(s.n)}
                className={`relative flex items-center gap-1.5 px-2.5 lg:px-3.5 text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-default ${
                  on ? 'text-slate-50' : s.enabled ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600'
                }`}
              >
                {s.label}
                {s.n === 2 && hasCues && s.enabled && !editing && (
                  <span className="hidden lg:inline font-mono text-[11px] text-slate-500 tabular-nums min-w-[3ch]">{activeJob!.segments.length}</span>
                )}
                {s.n === 3 && hasSync && syncPendingCount > 0 && (
                  // On the tab's corner, taking no width: it comes and goes with every edit, and the tabs stay put.
                  <span
                    className="absolute top-[5px] right-0 min-w-[14px] px-[3px] rounded-full bg-amber-400/15 font-mono text-[10px] leading-[14px] text-center text-amber-300 tabular-nums"
                    title={`${syncPendingCount} line${syncPendingCount === 1 ? '' : 's'} changed since the last sync. Sync again to hear ${syncPendingCount === 1 ? 'it' : 'them'}.`}
                    aria-label={`${syncPendingCount} changed`}
                  >
                    {syncPendingCount > 99 ? '99+' : syncPendingCount}
                  </span>
                )}
                {on && <span className="absolute left-2.5 right-2.5 lg:left-3.5 lg:right-3.5 -bottom-px h-[2px] rounded-full bg-indigo-400" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>

        {/* Right: update, services, queue, tools, new dub */}
        <div className="flex items-center justify-end gap-1">
          {/* First, so nothing beside it moves when a job comes or goes */}
          <span className="flex items-center justify-end gap-1 max-[1180px]:min-w-[30px]">{agentChip}</span>
          {/* The step on screen puts its own buttons here (Review: Back, Translation, Tools), so they take no row of their own */}
          <div id={STEP_HEADER_SLOT_ID} className="contents" />
          {editing && <span className="w-px h-[18px] bg-slate-800 mx-1 shrink-0" aria-hidden="true" />}
          {/* The update window and notices; on Windows also a small chip while an update gets ready, then "Restart for X" (Tools → Check for updates otherwise). Desktop app only; a running dub or sync holds back the restart. */}
          <UpdateControl busy={Boolean(activity)} />
          <AppSizeWindow />
          <BigFilesWindow />
          <PresetShareWindow />
          <AiAppsWindow />

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setToolsOpen(false);
                setServicesOpen((o) => !o);
              }}
              aria-haspopup="dialog"
              aria-expanded={servicesOpen}
              className={`flex items-center gap-2 h-[30px] ${balanceAsDot ? 'w-[30px] justify-center shrink-0' : 'px-2.5'} rounded-[7px] text-[12px] whitespace-nowrap transition-colors cursor-default ${
                servicesOpen ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'
              }`}
              title={
                balanceAsDot
                  ? `${balanceText}. Open to see what each service has left.`
                  : servicesOk
                    ? 'Services connected. Open to see what each has left.'
                    : 'Something needs setting up'
              }
              aria-label={balanceAsDot ? `Balance and connections: ${balanceText}` : undefined}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${balanceDot}`} />
              {!balanceAsDot && (
                <span className={`hidden md:inline-block min-w-[4.75rem] text-left tabular-nums ${balanceText.endsWith(' left') ? 'font-mono' : ''} ${!servicesOk ? 'text-amber-300' : balanceShare !== null ? shareTone(balanceShare).text : 'text-slate-300'}`}>
                  {balanceText}
                </span>
              )}
              {!editing && (
                // Its track is there before the balance is known, so nothing moves when it is.
                <span className="hidden xl:block w-11 h-1 rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
                  {balanceShare !== null && <span className={`block h-full rounded-full ${shareTone(balanceShare).bar}`} style={{ width: `${Math.max(4, Math.min(1, balanceShare) * 100)}%` }} />}
                </span>
              )}
            </button>

            <CenteredPanel open={servicesOpen} onClose={closeServices} label="Balance and connections" className="max-w-[26rem] p-4 gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-semibold text-slate-100">Balance and connections</span>
                <span className="text-[11px] text-slate-500">{usageLoading ? 'Checking…' : updatedLabel(usageUpdatedAt)}</span>
              </div>

              <UsageCard
                name="ElevenLabs"
                role={roleOf('elevenlabs')}
                chip={elevenLabsReady && quota?.tier ? quota.tier.charAt(0).toUpperCase() + quota.tier.slice(1) : undefined}
                ok={elevenLabsReady}
                share={quotaShare}
              >
                {!elevenLabsReady ? (
                  <p className="text-[11.5px] text-amber-300">No key set up yet</p>
                ) : quota && quotaShare !== null ? (
                  <Balance
                    value={compact(quotaLeft!)}
                    unit="characters left"
                    share={quotaShare}
                    left={`${quotaLeft!.toLocaleString()} of ${quota.limit.toLocaleString()}`}
                    right={quota.resetUnix ? `Resets ${shortDate(quota.resetUnix * 1000)}` : undefined}
                  />
                ) : null}
                {elevenLabsReady && quota && quotaShare !== null && extraCreditLine && (
                  <p className="mt-1.5 text-[11px] text-emerald-300">{extraCreditLine}</p>
                )}
                {elevenLabsReady && quota && quotaShare !== null ? null : !elevenLabsReady ? null : (
                  <p className="text-[11.5px] text-slate-400">{usageLoading ? 'Checking…' : 'Connected'}</p>
                )}
              </UsageCard>

              {cartesiaReady && (
                <UsageCard name="Cartesia" role={roleOf('cartesia')} ok={roleOf('cartesia') !== 'Off'} share={null}>
                  {cartesiaUsage?.creditsUsed !== undefined ? (
                    <>
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono tabular-nums text-xl font-semibold text-slate-100">
                          {compact(cartesiaUsage.creditsUsed)}
                        </span>
                        <span className="text-xs text-slate-400">credits used this month</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {cartesiaUsage.creditsUsed.toLocaleString()} since{' '}
                        {cartesiaUsage.since ? shortDate(cartesiaUsage.since) : 'the 1st'}. Cartesia doesn't share the balance.
                      </p>
                    </>
                  ) : (
                    <p className="text-[11.5px] text-slate-400">
                      {cartesiaUsage?.needsAdminKey
                        ? 'Connected. Add a Cartesia admin key in API settings to see credits used.'
                        : cartesiaUsage?.error || (usageLoading ? 'Checking…' : 'Connected')}
                    </p>
                  )}
                </UsageCard>
              )}

              {gatewayUsage?.configured ? (
                <UsageCard
                  name="Your LLM gateway"
                  role="Translation"
                  chip={gatewayUsage.model || undefined}
                  ok={translationReady}
                  share={gatewayShare}
                >
                  {typeof gatewayUsage.spent === 'number' ? (
                    gatewayShare !== null ? (
                      <Balance
                        value={money(gatewayUsage.limit! - gatewayUsage.spent)}
                        unit={`of ${money(gatewayUsage.limit!)} budget left`}
                        share={gatewayShare}
                        left={`${money(gatewayUsage.spent)} spent`}
                        right={gatewayReset(gatewayUsage)}
                      />
                    ) : (
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono tabular-nums text-xl font-semibold text-slate-100">
                          {money(gatewayUsage.spent)}
                        </span>
                        <span className="text-xs text-slate-400">spent, no budget limit</span>
                      </div>
                    )
                  ) : (
                    <p className="text-[11.5px] text-slate-400">Connected. Your gateway doesn't share a budget.</p>
                  )}
                </UsageCard>
              ) : (
                <UsageCard
                  name="Translation"
                  role={translationReady ? translationSummary || 'Ready' : 'No engine set up yet'}
                  ok={translationReady}
                  share={null}
                >
                  <p className="text-[11.5px] text-slate-400">{translationReady ? 'Working' : 'Not set'}</p>
                </UsageCard>
              )}

              <div className="flex items-center gap-2">
                {onRefreshUsage && (
                  <button
                    type="button"
                    onClick={onRefreshUsage}
                    disabled={usageLoading}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-default disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${usageLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                )}
                {onOpenApiSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onOpenApiSettings();
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-default"
                  >
                    API settings
                  </button>
                )}
              </div>
            </CenteredPanel>
          </div>

          {!editing && <span className="hidden sm:block w-px h-[18px] bg-slate-800 mx-1 shrink-0" aria-hidden="true" />}

          {/* Archive and ClickUp, quiet icons. */}
          {activeJob?.file && <TaskIcons job={activeJob} />}

          {/* With a project open its name opens the projects; without one (and not on the first page, where the button sits under the drop area) a Projects button does. */}
          {onOpenQueue && !activeJob?.file && !(activeJob === null && activeStep === 1) && (
            <button
              type="button"
              onClick={() => {
                setToolsOpen(false);
                setServicesOpen(false);
                onOpenQueue();
              }}
              aria-haspopup="dialog"
              className="relative h-[30px] px-2.5 flex items-center gap-1.5 rounded-[7px] text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-default"
              title="Your projects"
              aria-label={projects.length > 0 ? `Your projects, ${projects.length}` : 'Your projects'}
            >
              <FolderOpen className="w-4 h-4" />
              <span className="hidden lg:inline">Projects</span>
              {projects.length > 0 && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {projects.length}
                </span>
              )}
            </button>
          )}

          <div className="relative" ref={toolsRef}>
            <button
              type="button"
              onClick={() => {
                setServicesOpen(false);
                setToolsOpen((o) => !o);
              }}
              aria-haspopup="dialog"
              aria-expanded={toolsOpen}
              className={`${ghostIcon} ${toolsOpen ? '!bg-white/[0.08] !text-slate-100' : ''}`}
              title="Tools and settings (Ctrl K)"
              aria-label="Tools and settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <ToolsHub open={toolsOpen} onClose={closeTools} items={hubItems} footer={hubFooter} />
          </div>

          {/* On Video edit it is in the project's menu, so Export is the one bright button */}
          {activeJob && onResetSession && !(editing && activeJob.file) && (
            <button
              type="button"
              onClick={onResetSession}
              className="ml-1.5 flex items-center gap-1.5 h-[30px] px-3 rounded-[7px] bg-slate-100 hover:bg-white text-slate-950 text-[12.5px] font-semibold whitespace-nowrap transition-colors cursor-default"
              title="Start a new dub"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span className="hidden sm:inline">New</span>
            </button>
          )}
        </div>
      </div>

      {/* Live progress along the bottom edge while anything runs */}
      {activity && (
        <div className="absolute left-0 right-0 -bottom-px h-0.5 overflow-hidden" aria-hidden="true">
          {activity.fraction === null ? (
            <div className="h-full w-1/3 bg-gradient-to-r from-indigo-500 to-cyan-400 animate-[dubsweep_1.4s_ease-in-out_infinite]" />
          ) : (
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-[width] duration-500"
              style={{ width: `${Math.max(2, activity.fraction * 100)}%` }}
            />
          )}
        </div>
      )}
    </header>
  );
};
