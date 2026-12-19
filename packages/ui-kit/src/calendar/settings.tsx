import { type IanaZone, UTC } from '@synqroy/core';
import { createContext, type ReactNode, useContext } from 'react';

/** Viewer settings shared by every calendar component (prompt 03 §5). */
export interface CalendarSettings {
  /** The viewer's zone: everything is placed and formatted in it. */
  readonly zone: IanaZone;
  /** First day of the week, ISO numbering: 1 = Monday … 7 = Sunday. */
  readonly weekStart: number;
  /** `undefined` follows the locale. */
  readonly hourCycle?: 'h12' | 'h23' | undefined;
  /** Working hours in minutes past midnight, and working days (ISO numbers). */
  readonly workingHours: { readonly start: number; readonly end: number };
  readonly workingDays: readonly number[];
  /** Drag and keyboard move/resize step. */
  readonly snapMinutes: 5 | 15 | 30;
  readonly showWeekNumbers: boolean;
  /** Optional second time-zone column in the time grid. */
  readonly secondZone?: IanaZone | undefined;
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  zone: UTC,
  weekStart: 1,
  workingHours: { start: 9 * 60, end: 17 * 60 },
  workingDays: [1, 2, 3, 4, 5],
  snapMinutes: 15,
  showWeekNumbers: false,
};

const CalendarContext = createContext<CalendarSettings>(DEFAULT_CALENDAR_SETTINGS);

export interface CalendarProviderProps {
  readonly settings: Partial<CalendarSettings>;
  readonly children: ReactNode;
}

/** Provides viewer settings to the calendar components below it. */
export function CalendarProvider({ settings, children }: CalendarProviderProps): ReactNode {
  const parent = useContext(CalendarContext);
  return <CalendarContext value={{ ...parent, ...settings }}>{children}</CalendarContext>;
}

export function useCalendarSettings(): CalendarSettings {
  return useContext(CalendarContext);
}
