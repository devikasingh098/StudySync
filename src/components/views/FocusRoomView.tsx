import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Pause,
  Play,
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload } from '../../types.ts';
import { Button, formatMinutes, Modal, SectionHeader } from '../ui.tsx';

interface FocusRoomViewProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
}

type TimerPhase = 'focus' | 'short_break' | 'long_break';
type AmbientKind = 'none' | 'rain' | 'brown' | 'cafe';

interface DraftFocusState {
  clientSessionKey: string;
  title: string;
  subjectId: number | null;
  plannedMin: number;
  activeSeconds: number;
  pausedSeconds: number;
  savedAt: number;
}

const DRAFT_KEY = 'studysync_focus_draft_v1';

function createKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `focus-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function FocusRoomView({ data, onRefresh, notify }: FocusRoomViewProps) {
  const { preferences, subjects } = data;

  const [phase, setPhase] = useState<TimerPhase>('focus');
  const [focusMin, setFocusMin] = useState(preferences.pomodoroMin || 25);
  const [shortBreakMin, setShortBreakMin] = useState(preferences.shortBreakMin || 5);
  const [longBreakMin, setLongBreakMin] = useState(preferences.longBreakMin || 15);
  const [subjectId, setSubjectId] = useState<string>('');
  const [sessionTitle, setSessionTitle] = useState('Focused study session');
  const [ambient, setAmbient] = useState<AmbientKind>(preferences.ambientSound || 'none');

  const [running, setRunning] = useState(false);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [pausedSeconds, setPausedSeconds] = useState(0);
  const [sessionKey, setSessionKey] = useState(() => createKey());
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logOutcome, setLogOutcome] = useState<'partial' | 'completed'>('completed');
  const [logNote, setLogNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recoveredDraft, setRecoveredDraft] = useState<DraftFocusState | null>(null);

  const runStartTsRef = useRef<number | null>(null);
  const pauseStartTsRef = useRef<number | null>(null);
  const baseActiveRef = useRef<number>(0);
  const basePausedRef = useRef<number>(0);

  // Web Audio ambient generator (never autoplays — only created when user clicks Start/selects while running)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noiseSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const phaseTargetSeconds =
    phase === 'focus'
      ? focusMin * 60
      : phase === 'short_break'
        ? shortBreakMin * 60
        : longBreakMin * 60;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DraftFocusState;
        if (parsed && parsed.activeSeconds >= 60) {
          setRecoveredDraft(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (phase !== 'focus' || activeSeconds < 30) return;
    try {
      const draft: DraftFocusState = {
        clientSessionKey: sessionKey,
        title: sessionTitle,
        subjectId: subjectId ? Number(subjectId) : null,
        plannedMin: focusMin,
        activeSeconds,
        pausedSeconds,
        savedAt: Date.now(),
      };
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [phase, activeSeconds, pausedSeconds, sessionKey, sessionTitle, subjectId, focusMin]);

  const stopAmbientAudio = () => {
    try {
      noiseSourceRef.current?.stop();
      noiseSourceRef.current?.disconnect();
      noiseSourceRef.current = null;
      gainNodeRef.current?.disconnect();
      gainNodeRef.current = null;
    } catch {
      // ignore
    }
  };

  const startAmbientAudio = (kind: AmbientKind) => {
    stopAmbientAudio();
    if (kind === 'none') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume();

      const length = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const output = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === 'brown') {
          output[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = output[i];
          output[i] *= 2.8;
        } else if (kind === 'rain') {
          output[i] = white * 0.45 + lastOut * 0.55;
          lastOut = output[i];
        } else {
          output[i] = (lastOut + 0.04 * white) / 1.04;
          lastOut = output[i];
          output[i] *= 1.6;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = kind === 'rain' ? 1400 : kind === 'cafe' ? 520 : 320;

      const gain = ctx.createGain();
      gain.gain.value = kind === 'rain' ? 0.14 : 0.22;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      noiseSourceRef.current = source;
      gainNodeRef.current = gain;
    } catch {
      // gracefully ignore audio API restrictions
    }
  };

  useEffect(() => {
    return () => {
      stopAmbientAudio();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (runStartTsRef.current !== null) {
        const elapsed = baseActiveRef.current + Math.floor((Date.now() - runStartTsRef.current) / 1000);
        setActiveSeconds(elapsed);
        if (elapsed >= phaseTargetSeconds) {
          setRunning(false);
          runStartTsRef.current = null;
          baseActiveRef.current = phaseTargetSeconds;
          setActiveSeconds(phaseTargetSeconds);
          stopAmbientAudio();
          if (phase === 'focus') {
            setLogOutcome('completed');
            setLogModalOpen(true);
          } else {
            notify('Break complete — ready for your next focus block.');
          }
        }
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [running, phaseTargetSeconds, phase, notify]);

  const handleStart = () => {
    if (pauseStartTsRef.current !== null) {
      const pDelta = Math.floor((Date.now() - pauseStartTsRef.current) / 1000);
      basePausedRef.current += pDelta;
      setPausedSeconds(basePausedRef.current);
      pauseStartTsRef.current = null;
    }
    baseActiveRef.current = activeSeconds;
    runStartTsRef.current = Date.now();
    setRunning(true);
    if (ambient !== 'none') startAmbientAudio(ambient);
  };

  const handlePause = () => {
    if (runStartTsRef.current !== null) {
      baseActiveRef.current += Math.floor((Date.now() - runStartTsRef.current) / 1000);
      setActiveSeconds(baseActiveRef.current);
      runStartTsRef.current = null;
    }
    pauseStartTsRef.current = Date.now();
    setRunning(false);
    stopAmbientAudio();
  };

  const handleReset = () => {
    setRunning(false);
    stopAmbientAudio();
    runStartTsRef.current = null;
    pauseStartTsRef.current = null;
    baseActiveRef.current = 0;
    basePausedRef.current = 0;
    setActiveSeconds(0);
    setPausedSeconds(0);
    setSessionKey(createKey());
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const handleAmbientChange = (kind: AmbientKind) => {
    setAmbient(kind);
    if (running) {
      if (kind === 'none') stopAmbientAudio();
      else startAmbientAudio(kind);
    }
  };

  const openEarlyLog = () => {
    if (running) handlePause();
    const activeMin = Math.floor(activeSeconds / 60);
    if (activeMin < 5) {
      notify('Sessions need at least 5 active minutes before logging.', 'error');
      return;
    }
    setLogOutcome(activeSeconds >= phaseTargetSeconds ? 'completed' : 'partial');
    setLogModalOpen(true);
  };

  const submitFocusLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const actualDurationMin = Math.max(5, Math.round(activeSeconds / 60));
    setSubmitting(true);
    try {
      const res = await apiJson<{ xpEarned: number; duplicate: boolean }>('/api/sessions/focus-log', {
        method: 'POST',
        body: JSON.stringify({
          clientSessionKey: sessionKey,
          subjectId: subjectId ? Number(subjectId) : null,
          title: sessionTitle.trim() || 'Focused study session',
          description: logNote.trim() || null,
          plannedDurationMin: focusMin,
          actualDurationMin,
          pausedDurationMin: Math.round(pausedSeconds / 60),
          outcome: logOutcome,
        }),
      });
      notify(
        res.duplicate
          ? 'Session was already saved — no duplicate XP added.'
          : `Logged ${actualDurationMin}m focus (+${res.xpEarned} XP).`,
      );
      setLogModalOpen(false);
      setLogNote('');
      handleReset();
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save session.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const remaining = Math.max(0, phaseTargetSeconds - activeSeconds);
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const progress = phaseTargetSeconds > 0 ? Math.min(1, activeSeconds / phaseTargetSeconds) : 0;
  const r = 122;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - progress);

  const selectedSubject = subjectId ? subjects.find((s) => String(s.id) === subjectId) : null;
  const todayLogs = data.sessions.filter((s) => s.source === 'focus_timer').slice(-6).reverse();
  const focusMinutesToday = data.analytics.todayMinutes;
  const dailyGoalMin = preferences.dailyStudyGoalMin || 180;
  const dailyPct = Math.min(100, Math.round((focusMinutesToday / dailyGoalMin) * 100));

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow="Deep work studio"
        title="Focus Room"
        description="Distraction-free Pomodoro sessions with accurate active-time tracking and paused minutes excluded."
        actions={
          <div className="text-right tabular-nums">
            <p className="text-xs text-[#6E706A]">Today&apos;s goal progress</p>
            <p className="text-sm font-semibold text-[#30332F]">
              {formatMinutes(focusMinutesToday)} / {formatMinutes(dailyGoalMin)} ({dailyPct}%)
            </p>
          </div>
        }
      />

      {recoveredDraft && (
        <div className="bg-[#FFD978]/32 border border-[#30332F]/12 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-[#30332F]">
            <p className="font-semibold">Recovered interrupted focus session</p>
            <p className="text-xs text-[#30332F]/70 mt-0.5 tabular-nums">
              &ldquo;{recoveredDraft.title}&rdquo; · {formatMinutes(Math.floor(recoveredDraft.activeSeconds / 60))} active elapsed
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="dark"
              onClick={() => {
                setSessionKey(recoveredDraft.clientSessionKey);
                setSessionTitle(recoveredDraft.title);
                setSubjectId(recoveredDraft.subjectId ? String(recoveredDraft.subjectId) : '');
                setFocusMin(recoveredDraft.plannedMin);
                setActiveSeconds(recoveredDraft.activeSeconds);
                setPausedSeconds(recoveredDraft.pausedSeconds);
                baseActiveRef.current = recoveredDraft.activeSeconds;
                basePausedRef.current = recoveredDraft.pausedSeconds;
                setPhase('focus');
                setRecoveredDraft(null);
              }}
            >
              Resume
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setRecoveredDraft(null);
                try {
                  sessionStorage.removeItem(DRAFT_KEY);
                } catch {
                  // ignore
                }
              }}
            >
              Discard
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Dramatic Timer Stage */}
        <section className="lg:col-span-8 bg-[#30332F] text-[#FAF9F5] rounded-xl p-6 sm:p-10 flex flex-col items-center relative overflow-hidden">
          {/* Phase selector */}
          <div className="flex items-center gap-1 bg-white/8 p-1 rounded-lg border border-white/10 mb-8">
            {[
              { id: 'focus' as const, label: 'Focus' },
              { id: 'short_break' as const, label: 'Short break' },
              { id: 'long_break' as const, label: 'Long break' },
            ].map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  if (running) handlePause();
                  setPhase(p.id);
                  baseActiveRef.current = 0;
                  setActiveSeconds(0);
                }}
                className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  phase === p.id
                    ? 'bg-[#FAF9F5] text-[#30332F] font-semibold'
                    : 'text-[#FAF9F5]/65 hover:text-[#FAF9F5]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Current intention line */}
          <div className="flex items-center gap-2 text-xs text-[#FAF9F5]/70 mb-5 max-w-md text-center">
            {selectedSubject && (
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: selectedSubject.color || '#FF8066' }}
              />
            )}
            <span className="truncate font-medium">
              {phase === 'focus'
                ? `${selectedSubject ? `${selectedSubject.name} · ` : ''}${sessionTitle || 'Focused study session'}`
                : phase === 'short_break'
                  ? 'Step away from your desk and rest your eyes'
                  : 'Long restorative break before the next block'}
            </span>
          </div>

          {/* Ring Timer */}
          <div
            className={`relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center rounded-full ${
              running ? 'timer-breath' : ''
            }`}
          >
            <svg viewBox="0 0 280 280" className="w-full h-full -rotate-90">
              <circle cx="140" cy="140" r={r} fill="none" stroke="rgba(250,249,245,0.1)" strokeWidth="8" />
              <circle
                cx="140"
                cy="140"
                r={r}
                fill="none"
                stroke={phase === 'focus' ? '#FF8066' : '#BCE5CC'}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-display text-6xl sm:text-7xl font-semibold text-[#FAF9F5] tabular-nums tracking-tight leading-none">
                {mm}:{ss}
              </span>
              <span className="text-xs text-[#FAF9F5]/60 mt-3 tabular-nums">
                {Math.floor(activeSeconds / 60)}m active · {Math.floor(pausedSeconds / 60)}m paused
              </span>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3 mt-9">
            {running ? (
              <button
                onClick={handlePause}
                className="inline-flex items-center justify-center gap-2 px-7 py-3 min-h-[46px] rounded-lg text-sm font-semibold bg-[#FAF9F5] text-[#30332F] hover:bg-[#F3F0E8] transition-colors active:scale-[0.98]"
              >
                <Pause className="w-4 h-4" /> Pause session
              </button>
            ) : (
              <Button size="lg" onClick={handleStart} className="px-8">
                <Play className="w-4 h-4" /> {activeSeconds > 0 ? 'Resume session' : 'Start focus'}
              </Button>
            )}
            {phase === 'focus' && activeSeconds > 0 && (
              <button
                onClick={openEarlyLog}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] rounded-lg text-sm font-medium bg-white/10 text-[#FAF9F5] border border-white/18 hover:bg-white/18 transition-colors"
              >
                <Save className="w-4 h-4" /> Log elapsed
              </button>
            )}
            <button
              onClick={handleReset}
              aria-label="Reset timer"
              className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] rounded-lg text-sm font-medium text-[#FAF9F5]/65 hover:text-[#FAF9F5] hover:bg-white/8 transition-colors"
            >
              <RotateCcw className="w-4 h-4" /> Reset
            </button>
          </div>
        </section>

        {/* Right Companion Column */}
        <div className="lg:col-span-4 space-y-5">
          {/* Session setup */}
          <section className="bg-white rounded-xl border border-[#30332F]/10 p-5 space-y-4">
            <h3 className="font-display text-lg font-semibold text-[#30332F]">Session setup</h3>
            <div>
              <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Intention</label>
              <input
                value={sessionTitle}
                onChange={(e) => setSessionTitle(e.target.value)}
                placeholder="What are you focusing on?"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg text-[#30332F] focus:outline-none focus:border-[#FF8066]/60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E706A] mb-1.5">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg text-[#30332F] focus:outline-none focus:border-[#FF8066]/60"
              >
                <option value="">General study</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2.5 pt-1">
              {[
                { label: 'Focus', val: focusMin, set: setFocusMin, min: 5, max: 120, fallback: 25 },
                { label: 'Short', val: shortBreakMin, set: setShortBreakMin, min: 1, max: 30, fallback: 5 },
                { label: 'Long', val: longBreakMin, set: setLongBreakMin, min: 5, max: 60, fallback: 15 },
              ].map((cfg) => (
                <div key={cfg.label}>
                  <label className="block text-[11px] font-medium text-[#6E706A] mb-1">
                    {cfg.label} (m)
                  </label>
                  <input
                    type="number"
                    min={cfg.min}
                    max={cfg.max}
                    disabled={running}
                    value={cfg.val}
                    onChange={(e) =>
                      cfg.set(Math.min(cfg.max, Math.max(cfg.min, Number(e.target.value) || cfg.fallback)))
                    }
                    className="w-full px-2.5 py-1.5 text-sm bg-[#FAF9F5] border border-[#30332F]/12 rounded-lg tabular-nums text-[#30332F] disabled:opacity-50"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Ambient Audio */}
          <section className="bg-[#F3F0E8]/80 rounded-xl border border-[#30332F]/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#30332F]">Ambient sound</h3>
              {ambient === 'none' ? (
                <VolumeX className="w-4 h-4 text-[#6E706A]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#FF8066]" />
              )}
            </div>
            <p className="text-xs text-[#6E706A] leading-relaxed">
              Synthesized locally in your browser — plays only while your timer is running.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: 'none', label: 'Off' },
                { id: 'rain', label: 'Soft rain' },
                { id: 'brown', label: 'Brown noise' },
                { id: 'cafe', label: 'Quiet room' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => handleAmbientChange(opt.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    ambient === opt.id
                      ? 'bg-[#30332F] border-[#30332F] text-[#FAF9F5]'
                      : 'bg-white border-[#30332F]/10 text-[#30332F]/75 hover:border-[#30332F]/25'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Honest accounting rules */}
          <section className="px-1 space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6E706A]">
              Session accounting
            </h4>
            <ul className="text-xs text-[#6E706A] space-y-1.5 leading-relaxed">
              <li>Paused minutes are excluded from study hours.</li>
              <li>Partial early saves require 5+ active minutes (up to 15 XP).</li>
              <li>Completed sessions earn 1 XP/min + 15 bonus (300 XP daily cap).</li>
              <li>Duplicate submissions are blocked automatically.</li>
            </ul>
          </section>
        </div>
      </div>

      {/* Recent focus logs ledger */}
      {todayLogs.length > 0 && (
        <section className="pt-2">
          <div className="flex items-center justify-between pb-3 border-b border-[#30332F]/10">
            <h3 className="font-display text-xl font-semibold text-[#30332F]">Recent focus logs</h3>
            <span className="text-xs text-[#6E706A] tabular-nums">{todayLogs.length} latest</span>
          </div>
          <div className="divide-y divide-[#30332F]/8">
            {todayLogs.map((s) => {
              const subj = subjects.find((x) => x.id === s.subjectId);
              return (
                <div key={s.id} className="py-3.5 flex items-center justify-between gap-4 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: subj?.color || '#FF8066' }}
                    />
                    <div className="min-w-0">
                      <p className="font-medium text-[#30332F] truncate">{s.title}</p>
                      <p className="text-xs text-[#6E706A] tabular-nums mt-0.5">
                        {s.date}
                        {subj ? ` · ${subj.name}` : ''}
                        {' · '}
                        {s.sessionOutcome}
                        {s.pausedDurationMin > 0 ? ` · ${s.pausedDurationMin}m paused` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#30332F] tabular-nums shrink-0">
                    <Clock className="w-3.5 h-3.5 text-[#6E706A]" />
                    {formatMinutes(s.actualDurationMin)}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <Modal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        title={logOutcome === 'completed' ? 'Focus session complete' : 'Log partial focus session'}
        subtitle={`${Math.max(5, Math.round(activeSeconds / 60))} active minute(s) · ${Math.round(pausedSeconds / 60)}m paused excluded`}
      >
        <form onSubmit={submitFocusLog} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#6E706A] mb-1.5">
              Reflection note (optional)
            </label>
            <textarea
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              rows={3}
              placeholder="What did you finish or want to revisit next?"
              className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg focus:outline-none focus:border-[#FF8066]/60"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setLogModalOpen(false)}>
              Back to timer
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save focus log'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
