/**
 * Habits View — older records.
 *
 * The checklist as it was: one day, what was ticked on it, what was written. It
 * is on no menu and is opened by its address or from a day in the year. What a
 * day held is shown whatever the list says now, because a habit that has been
 * put away was still done on the days it was done.
 */

import { useMemo, useState, useCallback } from 'react';
import { useApp } from '../store/AppContext';
import { DateNavigation } from '../components/DateNavigation';
import { DayNote } from '../components/DayNote';
import { HabitGrid } from '../components/HabitGrid';
import { HabitStatsPopover } from '../components/HabitStatsPopover';
import { PacksSection } from '../components/PacksSection';
import { Section } from '../components/Section';
import { DailyInspiration } from '../components/DailyInspiration';
import { getHabitCompletionDates } from '../services/data';
import { calculateHabitStats } from '../utils/habitStats';
import type { HabitStats } from '../utils/habitStats';
import type { HabitDefinition, HabitId } from '../types';

interface HabitsViewProps {
  selectedDate: string;
  onPrevious: () => void;
  onNext: () => void;
  onDateSelect: (date: string) => void;
}

// Popover state
interface PopoverState {
  habitId: HabitId;
  habit: HabitDefinition;
  stats: HabitStats;
  position: { top: number; left: number };
}

export function HabitsView({ selectedDate, onPrevious, onNext, onDateSelect }: HabitsViewProps) {
  const {
    state,
    habitList,
    getHabitLabel,
    getDailyData,
    toggleHabit,
    toggleHoliday,
    getHabitStreak,
    addPack,
    archivePackById,
    logPackSession,
    removePackSession,
  } = useApp();

  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);

  const dayData = getDailyData(selectedDate);
  const habits = state.settings.habits;

  // Calculate streaks for all habits
  const habitStreaks = useMemo(() => {
    const streaks: Record<string, number> = {};
    for (const habit of habits) {
      streaks[habit.id] = getHabitStreak(habit.id, selectedDate);
    }
    return streaks;
  }, [habits, getHabitStreak, selectedDate]);

  const completedCount = habits.filter(habit => dayData.habits[habit.id]).length;
  // Ticked that day, and not on the list any more — or never stored, on a device
  // that used the ten the app came with. Said, and not offered as a control: a
  // tick taken off something that is on no list could not be put back.
  const alsoTicked = Object.keys(dayData.habits).filter(
    id => dayData.habits[id] && !habits.some(habit => habit.id === id)
  );

  // Handle opening habit stats popover
  const handleHabitStats = useCallback(async (habitId: HabitId, anchorRect: DOMRect) => {
    // If same habit clicked, close popover
    if (popover?.habitId === habitId) {
      setPopover(null);
      return;
    }

    const habit = habits.find(h => h.id === habitId);
    if (!habit) return;

    setLoadingStats(true);

    try {
      // Fetch completion dates from the local journal
      const completionDates = await getHabitCompletionDates(habitId);

      // Calculate stats using pure functions
      const stats = calculateHabitStats(completionDates);

      // Position popover below the habit row
      const position = {
        top: anchorRect.bottom + window.scrollY + 8,
        left: Math.max(16, Math.min(anchorRect.left, window.innerWidth - 296)),
      };

      setPopover({ habitId, habit, stats, position });
    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to load habit stats:', err);
    } finally {
      setLoadingStats(false);
    }
  }, [popover?.habitId, habits]);

  // Close popover
  const handleClosePopover = useCallback(() => {
    setPopover(null);
  }, []);

  return (
    <div className="space-y-6">
      <DateNavigation
        selectedDate={selectedDate}
        onPrevious={onPrevious}
        onNext={onNext}
        onDateSelect={onDateSelect}
      />

      {/* Daily inspiration (rest quote on holidays) */}
      <DailyInspiration selectedDate={selectedDate} isHoliday={dayData.isHoliday} />

      {/* Status line with holiday toggle */}
      {(habits.length > 0 || dayData.isHoliday) && (
        <div className="flex items-center justify-between text-xs text-text-muted">
          <div>
            {!dayData.isHoliday && (
              <>
                <span className="tabular-nums">{completedCount}/{habits.length}</span> habits completed
                {loadingStats && <span className="ml-2">...</span>}
              </>
            )}
            {dayData.isHoliday && (
              <span className="text-accent">rest day</span>
            )}
          </div>
          <button
            onClick={() => toggleHoliday(selectedDate)}
            className={`text-xs transition-colors ${
              dayData.isHoliday
                ? 'text-accent hover:text-accent-quiet'
                : 'text-text-muted hover:text-text-secondary'
            }`}
          >
            {dayData.isHoliday ? '○ rest day' : '+ rest day'}
          </button>
        </div>
      )}

      {/* Habits grid */}
      <HabitGrid
        habits={habits}
        completedHabits={dayData.habits}
        streaks={habitStreaks}
        isHoliday={dayData.isHoliday}
        onToggle={habitId => toggleHabit(selectedDate, habitId)}
        onHabitStats={handleHabitStats}
      />

      {alsoTicked.length > 0 && (
        <Section label={habits.length > 0 ? 'also recorded that day' : 'recorded that day'}>
          <ul className="space-y-1">
            {alsoTicked.map(id => (
              <li key={id} className="flex items-baseline gap-2 text-sm text-text">
                <span aria-hidden="true" className="text-accent">●</span>
                {getHabitLabel(id)}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* An empty list is one of two things, and only one of them is a decision. */}
      {habits.length === 0 && alsoTicked.length === 0 && (
        <p className="text-sm text-text-muted">
          {habitList === 'empty'
            ? 'no habits are on the list. what was ticked before is kept, on its own day.'
            : 'no habits have been recorded on this device.'}
        </p>
      )}

      {/* Habit Stats Popover */}
      {popover && (
        <div
          style={{
            position: 'absolute',
            top: popover.position.top,
            left: popover.position.left,
          }}
        >
          <HabitStatsPopover
            habit={popover.habit}
            stats={popover.stats}
            onClose={handleClosePopover}
          />
        </div>
      )}

      {/* Packs */}
      <PacksSection
        packs={state.packs}
        onLogSession={async (packId, date, note) => {
          await logPackSession({ packId, date, note });
        }}
        onRemoveSession={removePackSession}
        onCreatePack={async (label, total) => {
          await addPack({ label, total });
        }}
        onArchivePack={archivePackById}
      />

      {/* What was written that day. It reads the day itself. */}
      <DayNote date={selectedDate} />
    </div>
  );
}
