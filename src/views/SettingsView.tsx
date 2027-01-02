/** Three everyday decisions, with setup and maintenance off the first screen. */

import { useEffect, useId, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { useTheme, THEMES } from '../store/ThemeContext';
import { savePreferences } from '../services/direction';
import { clearToken, getDeviceId, getToken, outboxSize, requestPersistence, setMeta, setToken } from '../lib/db';
import { Section } from '../components/Section';
import { BackupStatus, refreshBackup, retryBackup, useBackupSnapshot } from '../components/BackupStatus';
import { syncDown } from '../lib/sync';
import { subscribeSession } from '../lib/entities';
import { pulseSetup } from '../pulse/provider';
import { chosenInterpreter, relay } from '../services/interpretationProviders';
import { SettingsPanel } from './SettingsPanel';
import { areaLabel, timeWords, windowWords } from './direction/words';
import type { Preferences } from '../direction/types';
import { CaptureSettings } from '../pulse/CaptureSettings';
import { NewslettersSettings } from '../components/NewslettersSettings';
import { CalendarSettings } from '../components/CalendarSettings';
import { GITHUB_OWNER, GITHUB_REPO, isJournalDeviceId, listJournal, verifyAccess } from '../lib/github';
import { Assistant } from './direction/Assistant';
import './direction/direction.css';
import { Fading } from './direction/Fading';
import type { DirectionGateway } from './direction/gateway';
import { Pill, PillGroup, Problem, Section as LkSection } from './direction/parts';
import { SettingsFile } from './direction/SettingsFile';
import { DirectionContext, useDirection, useSnapshot, useWrite } from './direction/useDirection';
import { WorkMorning } from './direction/WorkMorning';
import { ReplacedNotesLink, ReplacedNotesSheet } from './year/ReplacedNotes';
import './settings.css';

/**
 * What the keys actually do, read off `useKeyboardShortcuts`. A shortcut list
 * that is wrong is worse than none.
 */
const SHORTCUTS: { key: string; meaning: string }[] = [
  { key: 'n', meaning: 'now — the lake, and today under it.' },
  {
    key: 'd',
    meaning: 'direction — what the lights go by: areas, contexts, the work morning.',
  },
  { key: 'p', meaning: 'pulse — a note, from wherever you are. its history is a link in the same sheet.' },
  { key: 'r', meaning: 'read — the reading pane.' },
  { key: 'y', meaning: 'year — the long view.' },
  { key: 's', meaning: 'settings — you are here.' },
  { key: '0', meaning: 'back to now, today.' },
  { key: '←', meaning: 'previous day — in the pulse history.' },
  { key: '→', meaning: 'next day — there too.' },
];

/**
 * What the browser says about keeping this origin's data, asked live.
 *
 * 'unknown' is a browser that cannot answer at all, which is a different thing
 * from a refusal: an installed home-screen app is often granted persistence
 * without ever being asked, and a grant can be lost again later, so a value
 * cached at the moment the button was last clicked describes nothing.
 */
type PersistenceAnswer = 'granted' | 'denied' | 'unknown';

async function readPersistence(): Promise<PersistenceAnswer> {
  const storage: StorageManager | undefined = navigator.storage;
  if (!storage || typeof storage.persisted !== 'function') return 'unknown';
  try {
    return (await storage.persisted()) ? 'granted' : 'denied';
  } catch {
    return 'unknown';
  }
}

/** A part of the page. Its sections have names of their own. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="settings-group">
      <p id={id} className="lk-title">
        {title}
      </p>
      {children}
    </div>
  );
}

const WEEK_STARTS = [
  { day: 1, name: 'Monday' },
  { day: 6, name: 'Saturday' },
  { day: 7, name: 'Sunday' },
] as const;

/**
 * The first day of a week: for a weekly habit, its run, and every calendar. It is
 * kept in Direction's preferences, in the journal, and nowhere else.
 */
function WeekStart() {
  const { snapshot } = useDirection();
  const { failed, run } = useWrite();
  const chosen = snapshot.profile.preferences.weekStart ?? 1;
  return (
    <LkSection title="The week">
      <PillGroup legend="Begins on">
        {WEEK_STARTS.map(({ day, name }) => (
          <Pill key={day} type="radio" name="week-start" checked={chosen === day} onChange={() => void run(() => savePreferences({ weekStart: day }, 'journal'))}>
            {name}
          </Pill>
        ))}
      </PillGroup>
      {failed ? <Problem>That was not saved. Nothing has changed; try again.</Problem> : null}
    </LkSection>
  );
}

function daySummary(preferences: Preferences): string {
  const lens = preferences.workMorning;
  if (!lens?.enabled) return 'Week starts ' + WEEK_STARTS.find(day => day.day === (preferences.weekStart ?? 1))?.name;
  const { days, endMin } = lens.window;
  const label = areaLabel(preferences.labels, 'work');
  if (days?.length === 5 && [1, 2, 3, 4, 5].every(d => days.includes(d))) {
    return 'Weekdays · ' + label + ' until ' + timeWords(endMin);
  }
  return label + ' · ' + windowWords(lens.window);
}

function usePulseSummary() {
  const [summary, setSummary] = useState('Reading settings…');
  useEffect(() => {
    let live = true;
    const read = () => {
      void Promise.all([pulseSetup(), chosenInterpreter()]).then(([setup, selected]) => {
        if (!live) return;
        setSummary(setup.active === 'openai' ? 'OpenAI · Voice and notes' :
          setup.active === 'claude' ? 'Claude · Text only' :
          setup.paused ? 'AI paused' : selected === relay ? 'Connected note service' : 'No key saved');
      }, () => { if (live) setSummary('Could not read settings'); });
    };
    read();
    window.addEventListener('focus', read);
    return () => { live = false; window.removeEventListener('focus', read); };
  }, []);
  return [summary, setSummary] as const;
}

function JournalSummary({ tokenStored, children }: { tokenStored: boolean; children: React.ReactNode }) {
  const { rereadRecords } = useApp();
  const snap = useBackupSnapshot();
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, say] = useState('');
  useEffect(() => {
    let live = true;
    const check = () => {
      void refreshBackup().catch(() => undefined);
      void outboxSize().then(n => { if (live) setPending(n); }, () => { if (live) setPending(null); });
    };
    check();
    const stop = subscribeSession(check);
    const timer = window.setInterval(check, 5000);
    window.addEventListener('focus', check);
    return () => { live = false; stop(); window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, [tokenStored]);
  const when = snap.lastBackupAt === null ? null : new Date(snap.lastBackupAt);
  const stamp = when && Number.isFinite(when.getTime()) ? new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(when) : null;
  const problem = snap.health === 'failed' || snap.stateFailed;
  const line = snap.stateFailed ? 'Local copy needs attention' :
    snap.health === 'failed' ? 'Backup needs attention' :
    !tokenStored ? 'On this device only' : stamp ? 'Last backup ' + stamp : 'No confirmed backup yet';
  const count = pending === null ? 'Checking changes…' : pending > 0 ?
    pending + (pending === 1 ? ' change waiting' : ' changes waiting') : '';
  const sync = async () => {
    if (busy || !tokenStored) return;
    setBusy(true);
    say('');
    try {
      const result = await syncDown();
      if (!result) { say('Connect your journal first.'); return; }
      await rereadRecords();
      await retryBackup();
      const left = await outboxSize();
      setPending(left);
      say(left ? 'Some changes are still waiting.' : 'Journal checked. No changes waiting.');
    } catch {
      say('Could not finish syncing. Your changes are still on this device.');
    } finally { setBusy(false); }
  };
  return (
    <SettingsPanel id="backup" title="Sync & backup" warn={problem} summary={[line, count].filter(Boolean).join(' · ')}>
      <div className="settings-journal">
        {problem && <BackupStatus setUp={false} inPanel />}
        {(!problem || stamp) && <p className="lk-small">
          {tokenStored ? (stamp ? 'Last backup ' + stamp : 'No confirmed backup yet') : 'Your journal is on this device only.'}
        </p>}
        {count && <p className="lk-small">{count}</p>}
        {tokenStored && snap.health !== 'failed' && <button type="button" className="lk-link" disabled={busy || snap.retrying} onClick={() => void sync()}>
          {busy ? 'Syncing…' : 'Sync now'}
        </button>}
        {message && <p role="status" className="lk-small">{message}</p>}
      </div>
      {children}
    </SettingsPanel>
  );
}

export function SettingsView({ gateway }: { gateway: DirectionGateway }) {
  const { records, profile, updateProfile } = useApp();
  const [pulse, setPulse] = usePulseSummary();
  const { snapshot, failed, refresh } = useSnapshot(gateway);
  const screen = useMemo(() => (snapshot ? { gateway, snapshot, refresh } : null), [gateway, snapshot, refresh]);
  const { theme, setTheme } = useTheme();
  const [deviceId, setDeviceId] = useState('');
  const [savedDeviceId, setSavedDeviceId] = useState('');
  const [deviceSaved, setDeviceSaved] = useState(false);
  const [deviceProblem, setDeviceProblem] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [tokenStored, setTokenStored] = useState(false);
  const [accessMessage, setAccessMessage] = useState('');
  // A verify that failed must not read like one that passed.
  const [accessFailed, setAccessFailed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [persistence, setPersistence] = useState<PersistenceAnswer | null>(null);
  const [kcalTargetDraft, setKcalTargetDraft] = useState<string | null>(null);

  // The calorie target is drawn from the profile, and until that has been read
  // the field is blank over whatever it says. What is typed in it replaces that,
  // so nothing can be typed in it yet.
  const unread = records === 'loading' || records === 'failed';


  // The device id and whether a token is stored come from IndexedDB; the
  // persistence answer comes from the browser itself, live. Nothing here waits
  // on the network.
  useEffect(() => {
    let live = true;
    Promise.all([
      getDeviceId(),
      // Only ever the fact that one is stored. The token itself never reaches
      // component state, so it can never be rendered back.
      getToken().then(Boolean),
      readPersistence(),
    ]).then(
      ([id, stored, answer]) => {
        if (!live) return;
        setDeviceId(id);
        setSavedDeviceId(id);
        setTokenStored(stored);
        setPersistence(answer);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);

  /**
   * Save the calorie target, or clear it.
   *
   * Blank means off, and so does anything that is not a positive number: the
   * field is one box and there is no error state for it, because a target the
   * app could not read is the same as no target — the line simply stops
   * printing "of ...". Stored as a number so nothing downstream has to parse
   * a string the owner typed.
   */
  const handleKcalTargetSave = () => {
    if (kcalTargetDraft === null) return;
    const parsed = Number(kcalTargetDraft.trim());
    const next = kcalTargetDraft.trim().length > 0 && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    setKcalTargetDraft(null);
    updateProfile({ kcal_target: next });
  };


  /**
   * A second device writing under this id would append to the same journal
   * file, which is the one thing the per-device split exists to prevent. Best
   * effort only: offline, there is nothing to compare against, and the id is
   * saved either way.
   */
  const warnIfDeviceIdIsTaken = async (id: string) => {
    try {
      const token = await getToken();
      if (token === undefined || token.length === 0) return;
      const files = await listJournal(token);
      if (files.some(file => file.device === id)) {
        setDeviceProblem(
          'another device already writes that id. two devices sharing one journal file is what the per-device split exists to prevent.'
        );
      }
    } catch {
      // Nothing to compare against. Silence here is honest.
    }
  };

  const handleDeviceIdSave = async () => {
    const next = deviceId.trim();
    setDeviceSaved(false);
    // The id becomes the middle field of `YYYY-MM.<id>.jsonl`. A dot or a slash
    // in it writes a file the restore never reads, so the edited value is held
    // to the same closed alphabet the generated ones come from.
    if (!isJournalDeviceId(next)) {
      setDeviceProblem(
        'a device id is 8 characters from 0-9 and a-f. anything else names a journal file a restore never reads.'
      );
      return;
    }
    setDeviceProblem('');
    try {
      await setMeta('deviceId', next);
      setDeviceSaved(true);
      setSavedDeviceId(next);
    } catch (err) {
      console.error('Failed to save the device id:', err);
      setDeviceProblem('the device id could not be saved on this device');
      return;
    }
    if (next !== savedDeviceId) await warnIfDeviceIdIsTaken(next);
  };

  const handleTokenSave = async () => {
    const next = tokenDraft.trim();
    if (next.length === 0) return;
    try {
      await setToken(next);
      // Emptied on purpose: the field never shows what was entered, and the
      // placeholder is the only acknowledgement that something is stored.
      setTokenDraft('');
      setTokenStored(true);
      setAccessMessage('');
      setAccessFailed(false);
    } catch {
      // The reason is dropped rather than reported: it was raised while
      // handling the token, and nothing derived from it may be rendered.
      setAccessMessage('the token could not be saved on this device');
      setAccessFailed(true);
    }
  };

  const handleTokenClear = async () => {
    try {
      await clearToken();
      setTokenDraft('');
      setTokenStored(false);
      setAccessMessage('the token is no longer stored on this device');
      setAccessFailed(false);
    } catch {
      setAccessMessage('the token could not be removed from this device');
      setAccessFailed(true);
    }
  };

  const handleVerifyAccess = async () => {
    // Each click is a real request to GitHub. Without this the slower of two
    // answers wins, whichever question it was answering.
    if (verifying) return;
    setVerifying(true);
    setAccessMessage('');
    setAccessFailed(false);
    try {
      // Read straight from the store into a local, so it goes out of scope
      // with the call. A verify is a read-only probe: it writes nothing.
      const token = await getToken();
      if (token === undefined || token.length === 0) {
        setAccessMessage('no token is stored on this device yet');
        return;
      }
      const result = await verifyAccess(token);
      // The probe proves write access rather than asking GitHub to self-report
      // it, so this can claim the real thing. See github.ts for how.
      setAccessMessage(
        result.ok ? 'write access confirmed' : result.reason ?? 'access could not be confirmed'
      );
      setAccessFailed(!result.ok);
    } catch {
      setAccessMessage('access could not be checked');
      setAccessFailed(true);
    } finally {
      setVerifying(false);
    }
  };

  const handleRequestPersistence = async () => {
    try {
      await requestPersistence();
      // The browser's own answer, not what it said last time it was asked: a
      // grant can arrive without being asked for, and can be lost again.
      setPersistence(await readPersistence());
    } catch (err) {
      console.error('Failed to request persistent storage:', err);
    }
  };

  return (
    <div className="lkd-kit">
      <div className="lk lkd">
        <div className="lkd-body settings">
          <SettingsPanel id="day" title="My day" summary={snapshot ? daySummary(snapshot.profile.preferences) :
            failed ? 'Could not read your day' : 'Reading your day…'}>
            {screen === null ? (
              failed ? (
                <p role="alert" className="lk-text">
                  What is set up could not be read from this device, so it cannot be changed here. Nothing has been lost.{' '}
                  <button type="button" className="lk-link" onClick={() => void refresh()}>
                    Try again
                  </button>
                </p>
              ) : null
            ) : (
              <DirectionContext.Provider value={screen}>
                <WeekStart />
                <WorkMorning />
              </DirectionContext.Provider>
            )}
      <Section label="nutrition">
        <div className="text-xs text-text-muted leading-relaxed">
          a daily calorie target, printed beside today's total. nothing compares against it and
          nothing is said about the gap — it is a number next to a number. blank turns it off.
        </div>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={kcalTargetDraft ?? (profile?.kcal_target === null || profile?.kcal_target === undefined ? '' : String(profile.kcal_target))}
          readOnly={unread}
          onChange={e => setKcalTargetDraft(e.target.value)}
          onBlur={handleKcalTargetSave}
          placeholder={unread ? 'not read yet' : 'daily kcal target'}
          aria-label="daily kcal target"
          className="w-full px-2 py-1.5 text-sm tabular-nums rounded border border-border bg-transparent text-text focus:border-accent outline-none"
        />
      </Section>

          </SettingsPanel>
          <SettingsPanel id="pulse" title="Pulse" summary={pulse}>
            <CaptureSettings onSummary={setPulse} />
          </SettingsPanel>
          <JournalSummary tokenStored={tokenStored}>
          {screen === null ? null : (
              <DirectionContext.Provider value={screen}>
                <SettingsFile />
              </DirectionContext.Provider>
          )}

            <details className="settings-more">
              <summary>{tokenStored ? 'Journal connection' : 'Connect my journal'}</summary>
            <Section label="github backup">
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="password"
              value={tokenDraft}
              onChange={e => setTokenDraft(e.target.value)}
              aria-label="Journal access token"
              placeholder={tokenStored ? '•••••••• stored on this device' : 'github_pat_...'}
              // 'off' is ignored on a password field by both WebKit and
              // Chromium; 'new-password' is what actually stops the browser
              // offering to save the pat and refilling it later.
              autoComplete="new-password"
              spellCheck={false}
              className="flex-1 px-2 py-1.5 text-sm rounded border border-border bg-transparent text-text focus:border-accent outline-none"
            />
            <button
              onClick={handleTokenSave}
              className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-accent transition-colors"
            >
              save
            </button>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleVerifyAccess}
              disabled={verifying}
              className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-accent transition-colors disabled:opacity-50"
            >
              {verifying ? 'checking...' : 'verify access'}
            </button>
            {tokenStored && (
              <button
                onClick={handleTokenClear}
                className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-error transition-colors"
              >
                clear
              </button>
            )}
          </div>
          {accessMessage && (
            <div className={accessFailed ? 'text-xs text-error' : 'text-xs text-text-muted'}>{accessMessage}</div>
          )}
          <div className="text-xs text-text-muted">
            a fine-grained token for {GITHUB_OWNER}/{GITHUB_REPO} with contents
            read and write. it stays on this device, goes nowhere but github,
            and is never shown again once saved.
          </div>
        </div>

            </Section>
            </details>
          </JournalSummary>
          <SettingsPanel id="advanced" title="Advanced">
            {screen && (
              <DirectionContext.Provider value={screen}>
                <Fading />
                <Assistant />
              </DirectionContext.Provider>
            )}
      <Section label="appearance">
        <div className="grid grid-cols-3 gap-2">
          {THEMES.map(t => (
            <button
              key={t.name}
              onClick={() => setTheme(t.name)}
              className={`px-2 py-2 rounded border text-sm transition-colors ${
                theme === t.name
                  ? 'border-accent text-accent'
                  : 'border-border text-text-muted hover:text-text hover:border-border-focus'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

      </Section>
            <Section label="reading and calendar">
              <NewslettersSettings />
              <CalendarSettings />
            </Section>
          <Group title="This device">
            <Section label="device">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-text-secondary">device</span>
            {deviceSaved && <span className="text-xs text-text-muted">saved</span>}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={deviceId}
              onChange={e => { setDeviceId(e.target.value); setDeviceSaved(false); setDeviceProblem(''); }}
              aria-label="Device ID"
              placeholder="device id"
              className="flex-1 px-2 py-1.5 text-sm rounded border border-border bg-transparent text-text focus:border-accent outline-none"
            />
            <button
              onClick={handleDeviceIdSave}
              className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-accent transition-colors"
            >
              save
            </button>
          </div>
          {deviceProblem && <div className="text-xs text-error">{deviceProblem}</div>}
          <div className="text-xs text-text-muted">
            this id names your journal file in the data repo. changing it starts a
            new file from the next edit on - the old one stays where it is, with
            its history intact.
          </div>
        </div>

            </Section>
            <Section label="storage">
        <div className="space-y-2">
          <div className="space-y-3 text-xs text-text-muted">
            <div className="flex items-center justify-between gap-3">
              <span>
                {persistence === 'granted'
                  ? 'persistent storage granted - this browser will keep the local copy'
                  : persistence === 'denied'
                    ? 'persistent storage not granted - this browser may clear the local copy'
                    : persistence === 'unknown'
                      ? 'this browser cannot say whether it will keep the local copy'
                      : ''}
              </span>
              <button
                onClick={handleRequestPersistence}
                className="text-xs text-text-muted hover:text-accent transition-colors whitespace-nowrap"
              >
                ask again
              </button>
            </div>
            <p>
              the copy in this browser is the convenient one. the durable one is the
              journal in github - if this browser ever clears its data, that is what
              brings everything back.
            </p>
            <div className="space-y-1">
              <div className="text-text">install on iphone</div>
              <div>open meridian in safari, tap share, then "add to home screen".</div>
              <div>an installed app keeps its data far longer than a tab does.</div>
            </div>
          </div>
        </div>

            </Section>
      <Section label="shortcuts">
        <div className="space-y-1 text-xs">
          {SHORTCUTS.map(shortcut => (
            <div key={shortcut.key} className="grid grid-cols-[2rem_1fr] gap-3">
              <span className="text-text-muted">{shortcut.key}</span>
              <span className="text-text-secondary">{shortcut.meaning}</span>
            </div>
          ))}
        </div>
      </Section>
            <ReplacedNotesLink />
          </Group>
          </SettingsPanel>
        </div>
      </div>
      <ReplacedNotesSheet />
    </div>
  );
}
