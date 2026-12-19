/**
 * @kalends/ui-kit: the design system every Kalends screen is built from (prompt 03).
 * Importing the package loads the global stylesheet (tokens + base layer); the built package also
 * ships it, with every component's styles, as `@kalends/ui-kit/styles.css`.
 */
import './styles/index.css';

export { I18nProvider, useI18n, type I18nProviderProps } from './i18n/I18nProvider.js';
export {
  createTranslator,
  EN_MESSAGES,
  type MessageKey,
  type Messages,
  type MessageValues,
  type Translate,
  type Translator,
} from './i18n/translator.js';
export {
  KalendsProvider,
  useAppearance,
  type Appearance,
  type KalendsProviderProps,
  type ThemePreference,
} from './theme/KalendsProvider.js';
export { getSystemTheme, subscribeSystemTheme } from './theme/system-theme.js';
export {
  COLOR_ROLES,
  DENSITIES,
  ITEM_COLOR_HEX,
  ITEM_COLOR_IDS,
  PUBLIC_TOKEN_NAMES,
  THEME_COLORS,
  THEME_NAMES,
  type ColorRole,
  type Density,
  type ItemColorId,
  type ThemeName,
} from './tokens/tokens.generated.js';
export { defined, cx } from './utils/props.js';

// Icons
export {
  availabilityGlyph,
  Icon,
  ICON_NAMES,
  priorityGlyph,
  shapeGlyph,
  typeGlyph,
  type IconName,
  type IconProps,
  type IconSize,
} from './icons/Icon.js';

// Forms (standard controls)
export {
  Button,
  IconButton,
  ToggleIconButton,
  type ButtonProps,
  type ButtonVariant,
  type IconButtonProps,
  type ToggleIconButtonProps,
} from './forms/Button.js';
export {
  Field,
  FieldHelp,
  FieldLabel,
  type FieldBaseProps,
  type FieldControlProps,
  type FieldProps,
} from './forms/Field.js';
export {
  NumberField,
  TextArea,
  TextField,
  type NumberFieldProps,
  type TextAreaProps,
  type TextFieldProps,
} from './forms/TextField.js';
export {
  ComboBox,
  Select,
  type ComboBoxProps,
  type Option,
  type SelectProps,
} from './forms/Select.js';
export {
  Checkbox,
  RadioGroup,
  SegmentedControl,
  Slider,
  Switch,
  type CheckboxProps,
  type RadioGroupProps,
  type RadioOption,
  type Segment,
  type SegmentedControlProps,
  type SliderProps,
  type SwitchProps,
} from './forms/Choices.js';
export { TagInput, type TagInputProps } from './forms/TagInput.js';
export {
  ColorSwatchPicker,
  colorNameKey,
  type ColorSwatchPickerProps,
} from './forms/ColorSwatchPicker.js';

// Overlays
export { AlertDialog, Dialog, type AlertDialogProps, type DialogProps } from './overlays/Dialog.js';
export {
  Popover,
  PopoverSurface,
  type DialogPopoverProps,
  type PopoverProps,
} from './overlays/Popover.js';
export { Tooltip, type TooltipProps } from './overlays/Tooltip.js';

// Feedback
export {
  createToastQueue,
  TOAST_TIMEOUT_MS,
  ToastRegion,
  type ToastContentData,
  type ToastQueue,
  type ToastRegionProps,
} from './feedback/Toast.js';
export {
  Banner,
  EmptyState,
  ErrorState,
  InlineMessage,
  ProgressBar,
  Skeleton,
  type BannerProps,
  type EmptyStateProps,
  type ErrorStateProps,
  type InlineMessageProps,
  type ProgressBarProps,
  type SkeletonProps,
} from './feedback/Messages.js';
export { Spinner, type SpinnerProps } from './feedback/Spinner.js';
export {
  detectPlatform,
  KeyboardShortcut,
  type KeyboardShortcutProps,
  type Platform,
} from './feedback/KeyboardShortcut.js';
export { TONE_ICON, type Tone } from './feedback/tone.js';

// Menus
export {
  MenuButton,
  MenuList,
  type MenuActionSpec,
  type MenuButtonProps,
  type MenuEntry,
  type MenuListProps,
  type MenuSectionSpec,
  type MenuSeparatorSpec,
} from './menus/Menu.js';
export {
  useContextMenu,
  type ContextMenuTargetProps,
  type UseContextMenu,
} from './menus/ContextMenu.js';

// Shell
export {
  AppShell,
  PRIMARY_SIDEBAR_LIMITS,
  PANEL_LIMITS,
  type AppShellProps,
  type PanelPosition,
  type SidebarLimits,
  type SidebarState,
} from './shell/AppShell.js';
export { TitleBar, type TitleBarProps } from './shell/TitleBar.js';
export {
  ActivityBar,
  type ActivityBarProps,
  type ActivityDrop,
  type ActivityItem,
} from './shell/ActivityBar.js';
export {
  ContainerBody,
  SidebarSection,
  SidebarTabs,
  SidebarView,
  type ContainerBodyProps,
  type SidebarSectionProps,
  type ViewHandle,
  type SidebarTab,
  type SidebarTabsProps,
  type SidebarViewProps,
} from './shell/Sidebar.js';
export { PanelBar, type PanelBarProps, type PanelTab } from './shell/PanelBar.js';
export { EditorTabs, type EditorTab, type EditorTabsProps } from './shell/EditorTabs.js';
export { MaskIcon } from './shell/MaskIcon.js';
export { type Dragged } from './shell/dnd.js';
export { StatusBar, type StatusBarProps, type StatusItem } from './shell/StatusBar.js';
export {
  Splitter,
  SPLITTER_LARGE_STEP,
  SPLITTER_STEP,
  type SplitterProps,
} from './shell/Splitter.js';
export { SplitPane, type SplitPaneProps } from './shell/SplitPane.js';
export {
  Panel,
  ScrollArea,
  Section,
  Toolbar,
  type PanelProps,
  type ScrollAreaProps,
  type SectionProps,
  type ToolbarProps,
} from './shell/Layout.js';
export { fitByPriority, type Measured } from './shell/fit.js';
export { SHELL_REGIONS, type ShellRegion } from './shell/regions.js';

// Tree
export { Tree, type TreeProps, type TreeRowAction } from './tree/Tree.js';
export {
  flattenTree,
  indexTree,
  isWithin,
  rangeIds,
  hiddenItemIds,
  toggleItem,
  toggleVisibility,
  typeaheadIndex,
  visibilityStates,
  type TreeDirectory,
  type TreeItem,
  type TreeItemState,
  type TreeNode,
  type TreeRow,
  type Visibility,
} from './tree/model.js';

// Pickers
export {
  createRanker,
  fuzzyMatch,
  foldText,
  rankItems,
  type FuzzyMatch,
  type MatchRange,
  type Rankable,
  type Ranked,
} from './pick/fuzzy.js';
export { Highlighted, PickSurface, type PickSurfaceProps } from './pick/PickSurface.js';
export {
  activeRow,
  moveActive,
  pickRows,
  type PickEntry,
  type PickRow,
  type PickRows,
} from './pick/model.js';
export {
  QuickPick,
  type MultipleQuickPickProps,
  type QuickPickProps,
  type SingleQuickPickProps,
} from './pick/QuickPick.js';
export {
  CommandPalette,
  type CommandPaletteProps,
  type PaletteCommand,
  type PaletteSearch,
} from './pick/CommandPalette.js';
export { PALETTE_PREFIX, parsePaletteInput, type PaletteMode } from './pick/palette-modes.js';

// Navigation
export { Tabs, type TabSpec, type TabsProps } from './navigation/Tabs.js';
export {
  Breadcrumbs,
  foldCrumbs,
  type BreadcrumbsProps,
  type Crumb,
} from './navigation/Breadcrumbs.js';

// Calendar
export { toCalendarEntry, type CalendarEntry, type EntryExtras } from './calendar/model.js';
export {
  CalendarProvider,
  DEFAULT_CALENDAR_SETTINGS,
  useCalendarSettings,
  type CalendarProviderProps,
  type CalendarSettings,
} from './calendar/settings.js';
export {
  dateFormat,
  entryDetails,
  entryTitle,
  formatEntryTime,
  formatTime,
  type FormatContext,
} from './calendar/format.js';
export { dayFrame, type DayFrame } from './calendar/layout/day.js';
export {
  layoutTimedEvents,
  type TimedLayout,
  type TimedLayoutOptions,
  type TimedOverflow,
  type TimedSegment,
} from './calendar/layout/timed.js';
export {
  layoutAllDayLane,
  type LaneBar,
  type LaneLayout,
  type LaneOptions,
} from './calendar/layout/all-day.js';
export { EventBlock, type EventBlockProps } from './calendar/EventBlock.js';
export { EventChip, type EventChipProps } from './calendar/EventChip.js';
export { EventRow, type EventRowProps } from './calendar/EventRow.js';
export { timedRange } from './calendar/model.js';
export {
  dayNumber,
  diffDays,
  fromDayNumber,
  isoWeekNumber,
  isoWeekday,
  monthWeeks,
  plusDays,
  plusMonths,
  startOfWeek,
} from './calendar/dates.js';
export {
  CALENDAR_VIEWS,
  clampNDays,
  dateGridTarget,
  logicalArrow,
  rangeTitle,
  stepDate,
  visibleRange,
  type CalendarView,
  type VisibleRange,
} from './calendar/views.js';
export { MoreEntries, type MoreEntriesProps } from './calendar/MoreEntries.js';
export { TimeGrid, type TimeGridProps, type TimeRange } from './calendar/TimeGrid.js';
export { useNow } from './calendar/useNow.js';
export { MonthGrid, type MonthGridProps } from './calendar/MonthGrid.js';
export { scheduleRows, type ScheduleRow } from './calendar/schedule.js';
export { ScheduleList, type ScheduleListProps } from './calendar/ScheduleList.js';
export { MiniMonth, heatLevel, type MiniMonthProps } from './calendar/MiniMonth.js';
export { MiniCalendar, type MiniCalendarProps } from './calendar/MiniCalendar.js';
export { YearView, type YearViewProps } from './calendar/YearView.js';
export { CalendarToolbar, type CalendarToolbarProps } from './calendar/CalendarToolbar.js';

// Editors
export { JsonSchemaForm, errorText, type JsonSchemaFormProps } from './editors/JsonSchemaForm.js';
export {
  isSupported,
  defaultValue,
  validate,
  type JsonValue,
  type JsonObject,
  type JsonSchema,
  type SchemaErrorCode,
  type SchemaError,
} from './editors/json-schema.js';
export { AlertsEditor, alertSummary, type AlertsEditorProps } from './editors/AlertsEditor.js';
export { RecurrenceEditor, type RecurrenceEditorProps } from './editors/RecurrenceEditor.js';
export { describeRecurrence, presetLabel, type Anchor } from './editors/recurrence-model.js';
export {
  RecurrenceScopeDialog,
  type RecurrenceScopeDialogProps,
} from './editors/RecurrenceScopeDialog.js';
export {
  planScopes,
  type EditScope,
  type ScopeFacts,
  type ScopePlan,
} from './editors/scope-model.js';
export { TemporalEditor, type TemporalEditorProps } from './editors/TemporalEditor.js';
export { temporalIssues, type TemporalIssue } from './editors/temporal-model.js';
export { DirectoryPicker, type DirectoryPickerProps } from './editors/DirectoryPicker.js';
export {
  StatusPicker,
  SemanticTypePicker,
  AvailabilityPicker,
  PriorityPicker,
  type StatusPickerProps,
} from './editors/Pickers.js';
export {
  TimeInput,
  ZonePicker,
  DateInput,
  zoneOffsetLabel,
  type TimeInputProps,
  type ZonePickerProps,
  type DateInputProps,
} from './editors/DateTime.js';
export {
  ACCESS_LEVELS,
  GRANT_DURATIONS,
  diffCapabilities,
  shortHash,
  type AccessLevel,
  type CapabilityDiff,
  type CapabilityGroup,
  type ExtensionIdentity,
  type ExtensionSource,
  type GrantDuration,
  type PermissionDecision,
  type ResolutionTrace,
  type TraceStep,
} from './trusted/model.js';
export { IdentityBlock, type IdentityBlockProps } from './trusted/IdentityBlock.js';
export {
  InstallConsentDialog,
  CapabilityList,
  type InstallConsentDialogProps,
} from './trusted/InstallConsentDialog.js';
export {
  PermissionRequestDialog,
  type PermissionDirectory,
  type PermissionRequestDialogProps,
} from './trusted/PermissionRequestDialog.js';
export { EscalationDialog, type EscalationDialogProps } from './trusted/EscalationDialog.js';
export {
  AccessTraceView,
  formatTrace,
  type AccessTraceViewProps,
} from './trusted/AccessTraceView.js';
export {
  ExtensionViewFrame,
  type ExtensionViewFrameProps,
  type FrameAction,
} from './trusted/ExtensionViewFrame.js';
// Dashboard (prompt 03 §5.3)
export { CounterStrip, type CounterStripProps } from './dashboard/CounterStrip.js';
export { TrackerCard, type TrackerCardProps } from './dashboard/TrackerCard.js';
export {
  COUNTER_KINDS,
  type CounterKind,
  type Counters,
  nextTrackerItem,
  type TrackerLinkedItem,
  trackerProgress,
} from './dashboard/model.js';
