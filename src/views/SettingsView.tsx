/**
 * Settings — what is set up once and left alone.
 *
 * How it works, what goes in and out as a file, what it is connected to, and
 * what this device has to say for itself, in that order. It hangs off Direction
 * and is on no menu. The file it came from offered three personalities and a
 * list of ten habits to go back to; neither is here, and what was chosen or
 * written for them stays in the journal.
 */

import { useEffect, useId, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { useTheme, THEMES } from '../store/ThemeContext';
import { saveApiKey, loadApiKey, clearApiKey } from '../services/claude';
import { countPulseCodingWork } from '../services/data';
import { savePreferences } from '../services/direction';
import { clearToken, getDeviceId, getToken, requestPersistence, setMeta, setToken } from '../lib/db';
import { Section } from '../components/Section';
import { CaptureSettings } from '../pulse/CaptureSettings';
import { InterpretationSettings } from '../pulse/InterpretationSettings';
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

export function SettingsView({ gateway }: { gateway: DirectionGateway }) {
  const { records, profile, updateProfile } = useApp();
  const { snapshot, failed, refresh } = useSnapshot(gateway);
  const screen = useMemo(() => (snapshot ? { gateway, snapshot, refresh } : null), [gateway, snapshot, refresh]);
  const { theme, setTheme } = useTheme();
  const [apiKey, setApiKey] = useState('');
  const [apiKeyVisible, setApiKeyVisible] = useState(false);
  const [apiKeySaving, setApiKeySaving] = useState(false);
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

  // A read of the local store, so it costs nothing and needs no tap. Refreshed
  // on mount only: the catch-up runs in the background and this is a status
  // line, not a progress bar.
  const [codingStatus, setCodingStatus] = useState<{
    total: number;
    uncoded: number;
    staleRev: number;
  } | null>(null);
  useEffect(() => {
    countPulseCodingWork().then(
      work =>
        setCodingStatus({ total: work.total, uncoded: work.uncoded.count, staleRev: work.staleRev.count }),
      () => setCodingStatus(null)
    );
  }, []);

  // The calorie target is drawn from the profile, and until that has been read
  // the field is blank over whatever it says. What is typed in it replaces that,
  // so nothing can be typed in it yet.
  const unread = records === 'loading' || records === 'failed';

  useEffect(() => {
    loadApiKey().then(key => setApiKey(key));
  }, []);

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

  const handleSaveApiKey = async () => {
    setApiKeySaving(true);
    try {
      await saveApiKey(apiKey);
    } catch (err) {
      console.error('Failed to save API key:', err);
    } finally {
      setApiKeySaving(false);
    }
  };

  const handleClearApiKey = async () => {
    setApiKeySaving(true);
    try {
      await clearApiKey();
      setApiKey('');
    } catch (err) {
      console.error('Failed to clear API key:', err);
    } finally {
      setApiKeySaving(false);
    }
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
          <Group title="How it works">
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
                <Fading />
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
          </Group>

          {screen === null ? null : (
            <Group title="In and out">
              <DirectionContext.Provider value={screen}>
                <SettingsFile />
                <Assistant />
              </DirectionContext.Provider>
            </Group>
          )}

          <Group title="Connections">
            <Section label="github backup">
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="password"
              value={tokenDraft}
              onChange={e => setTokenDraft(e.target.value)}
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
            <CaptureSettings />
            <InterpretationSettings />
            <Section label="claude">
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type={apiKeyVisible ? 'text' : 'password'}
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              placeholder="sk-ant-..."
              className="flex-1 px-2 py-1.5 text-sm rounded border border-border bg-transparent text-text focus:border-accent outline-none"
            />
            <button
              onClick={() => setApiKeyVisible(!apiKeyVisible)}
              className="px-2 py-1.5 text-xs text-text-muted hover:text-text border border-border rounded"
            >
              {apiKeyVisible ? 'hide' : 'show'}
            </button>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleSaveApiKey}
              disabled={apiKeySaving}
              className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-accent transition-colors disabled:opacity-50"
            >
              {apiKeySaving ? 'saving...' : 'save key'}
            </button>
            {apiKey && (
              <button
                onClick={handleClearApiKey}
                disabled={apiKeySaving}
                className="px-3 py-1.5 text-sm rounded border border-border text-text-muted hover:text-error transition-colors disabled:opacity-50"
              >
                clear
              </button>
            )}
          </div>
          <div className="text-xs text-text-muted">
            get your key from{' '}
            <a
              href="https://console.anthropic.com/settings/keys"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              console.anthropic.com
            </a>
          </div>
        </div>

            </Section>
            <Section label="reading and calendar">
              <NewslettersSettings />
              <CalendarSettings />
            </Section>
          </Group>

          <Group title="This device">
      <Section label="coding">
        <div className="text-sm text-text tabular-nums">
          {codingStatus === null
            ? '—'
            : codingStatus.uncoded + codingStatus.staleRev === 0
              ? `${codingStatus.total} pulses · all coded and current`
              : `${codingStatus.total} pulses · ${codingStatus.uncoded + codingStatus.staleRev} still catching up`}
        </div>
        <div className="text-xs text-text-muted leading-relaxed">
          {codingStatus !== null && codingStatus.uncoded + codingStatus.staleRev > 0
            ? 'happens on its own, a few at a time, whenever the app is open. nothing to press.'
            : 'pulses are read by the coder in the background. nothing to press.'}
        </div>
      </Section>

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
        </div>
      </div>
      <ReplacedNotesSheet />
    </div>
  );
}
