import { useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { apiJson } from '../lib/firebase.ts';
import type { UserPreferences, UserProfile } from '../types.ts';
import { BrandMark, Button, SUBJECT_COLORS, todayIso } from './ui.tsx';

const DAY_OPTS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface DraftSubject {
  name: string;
  color: string;
  weeklyTargetHours: number;
  difficulty: 'easy' | 'medium' | 'hard';
  confidenceLevel: number;
  selfReportedFlag: 'strength' | 'balanced' | 'needs_focus';
  topicsText: string;
}

interface DraftExam {
  title: string;
  subjectName: string;
  examDate: string;
}

export function OnboardingFlow({
  user,
  preferences,
  onComplete,
  onSkip,
}: {
  user: UserProfile;
  preferences: UserPreferences;
  onComplete: () => Promise<void>;
  onSkip: () => Promise<void>;
}) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [institution, setInstitution] = useState(user.institution || '');
  const [major, setMajor] = useState(user.major || '');
  const [academicYear, setAcademicYear] = useState(user.academicYear || '');
  const [dailyGoalHours, setDailyGoalHours] = useState(Math.max(0.5, preferences.dailyStudyGoalMin / 60));
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || preferences.timezone || 'UTC',
  );

  // Step 2: Subjects & topics
  const [draftSubjects, setDraftSubjects] = useState<DraftSubject[]>([
    {
      name: '',
      color: SUBJECT_COLORS[0].hex,
      weeklyTargetHours: 3,
      difficulty: 'medium',
      confidenceLevel: 3,
      selfReportedFlag: 'balanced',
      topicsText: '',
    },
  ]);

  // Step 3: Preferred study windows
  const [days, setDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('18:00');
  const [peakFocus, setPeakFocus] = useState('morning');
  const [studyStyle, setStudyStyle] = useState('Pomodoro focused blocks');

  // Step 4: Exams & strengths/weaknesses
  const [draftExams, setDraftExams] = useState<DraftExam[]>([]);
  const [strengthsText, setStrengthsText] = useState('');
  const [weaknessesText, setWeaknessesText] = useState('');
  const [primaryGoalText, setPrimaryGoalText] = useState('');

  const addSubjectRow = () => {
    setDraftSubjects((prev) => [
      ...prev,
      {
        name: '',
        color: SUBJECT_COLORS[prev.length % SUBJECT_COLORS.length].hex,
        weeklyTargetHours: 3,
        difficulty: 'medium',
        confidenceLevel: 3,
        selfReportedFlag: 'balanced',
        topicsText: '',
      },
    ]);
  };

  const toggleDay = (d: string) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  const handleFinish = async () => {
    setSaving(true);
    setError(null);
    try {
      const cleanSubjects = draftSubjects
        .filter((s) => s.name.trim().length > 0)
        .map((s) => ({
          name: s.name.trim(),
          color: s.color,
          weeklyTargetHours: Math.max(0.5, Number(s.weeklyTargetHours) || 3),
          difficulty: s.difficulty,
          confidenceLevel: s.confidenceLevel,
          selfReportedFlag: s.selfReportedFlag,
          topics: s.topicsText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20),
        }));
      const cleanExams = draftExams.filter((e) => e.title.trim() && e.subjectName.trim() && e.examDate);
      const dailyMin = Math.round(Math.max(0.5, Math.min(14, dailyGoalHours)) * 60);

      await apiJson('/api/onboarding/complete', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim() || user.displayName,
          institution: institution.trim() || null,
          major: major.trim() || null,
          academicYear: academicYear.trim() || null,
          dailyStudyGoalMin: dailyMin,
          weeklyStudyGoalMin: dailyMin * Math.max(1, days.length),
          timezone,
          studyStyle,
          strengthsText: strengthsText.trim() || null,
          weaknessesText: weaknessesText.trim() || null,
          primaryGoalText: primaryGoalText.trim() || null,
          preferredWindows: {
            days: days.length > 0 ? days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            startTime,
            endTime,
            peakFocus,
          },
          subjects: cleanSubjects,
          exams: cleanExams,
        }),
      });
      await onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your learning profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = async () => {
    setSaving(true);
    try {
      await apiJson('/api/onboarding', {
        method: 'PATCH',
        body: JSON.stringify({ onboardingStatus: 'skipped' }),
      });
      await onSkip();
    } finally {
      setSaving(false);
    }
  };

  const STEP_META = [
    { n: 1, title: 'Your profile', note: 'Name, school, daily goal & streak timezone.' },
    { n: 2, title: 'Subjects', note: 'Courses, weekly hours & topics.' },
    { n: 3, title: 'Study rhythm', note: 'Preferred windows & peak focus style.' },
    { n: 4, title: 'Exams & goals', note: 'Key dates, strengths & focus areas.' },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F5] flex flex-col lg:flex-row">
      {/* Left Charcoal Editorial Narrative Rail */}
      <aside className="lg:w-[340px] xl:w-[380px] shrink-0 bg-[#30332F] text-[#FAF9F5] p-6 sm:p-10 flex flex-col justify-between gap-8">
        <div className="space-y-8">
          <div className="inline-flex items-center gap-2.5">
            <BrandMark className="w-6 h-6" />
            <span className="font-display text-lg font-semibold tracking-tight">STUDYSYNC</span>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#FFD978]">
              Step {step} of 4
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.08]">
              Build your study desk.
            </h1>
            <p className="text-sm text-[#FAF9F5]/65 leading-relaxed">
              Takes about a minute. Everything stays private and editable anytime in Settings.
            </p>
          </div>

          <ol className="hidden lg:block space-y-4 pt-2 border-t border-white/12">
            {STEP_META.map((item) => {
              const active = item.n === step;
              const done = item.n < step;
              return (
                <li key={item.n} className="flex items-start gap-3">
                  <span
                    className={`w-6 h-6 rounded-sm text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5 ${
                      active
                        ? 'bg-[#FF8066] text-white'
                        : done
                          ? 'bg-[#BCE5CC] text-[#30332F]'
                          : 'bg-white/10 text-[#FAF9F5]/55'
                    }`}
                  >
                    {item.n}
                  </span>
                  <div>
                    <p className={`text-sm font-medium ${active ? 'text-[#FAF9F5]' : 'text-[#FAF9F5]/65'}`}>
                      {item.title}
                    </p>
                    <p className="text-xs text-[#FAF9F5]/45 mt-0.5">{item.note}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <button
          onClick={handleSkip}
          disabled={saving}
          className="text-left text-xs text-[#FAF9F5]/60 hover:text-[#FAF9F5] underline underline-offset-4 transition-colors w-fit"
        >
          Skip setup for now
        </button>
      </aside>

      {/* Right Warm Paper Form Sheet */}
      <main className="flex-1 flex flex-col justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-2xl mx-auto">
          <div className="grid grid-cols-4 gap-2 mb-8 lg:hidden">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className={`h-1.5 rounded-full transition-colors ${
                  n <= step ? 'bg-[#FF8066]' : 'bg-[#30332F]/12'
                }`}
              />
            ))}
          </div>

        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#30332F]">
                Tell us about your studies
              </h1>
              <p className="text-sm text-[#30332F]/65 mt-1">
                Everything starts blank—this helps shape your goals, streak timezone, and optional AI timetables.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Display name</label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Daily study goal (hours)</label>
                <input
                  type="number"
                  min={0.5}
                  max={12}
                  step={0.5}
                  value={dailyGoalHours}
                  onChange={(e) => setDailyGoalHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">School or university (optional)</label>
                <input
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="e.g. State University"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Major / track (optional)</label>
                <input
                  value={major}
                  onChange={(e) => setMajor(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Year / grade (optional)</label>
                <input
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="e.g. Year 2"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Timezone (for streaks)</label>
                <input
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#30332F]">Add your current subjects</h1>
              <p className="text-sm text-[#30332F]/65 mt-1">
                Optional—you can add, edit, or delete subjects anytime later. Comma-separate starter topics.
              </p>
            </div>
            <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
              {draftSubjects.map((s, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-[#FAF9F5] border border-[#30332F]/8 space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      value={s.name}
                      onChange={(e) => {
                        const next = [...draftSubjects];
                        next[idx] = { ...s, name: e.target.value };
                        setDraftSubjects(next);
                      }}
                      placeholder="Subject name (e.g. Organic Chemistry)"
                      className="flex-1 px-3 py-2 text-sm bg-white border border-[#30332F]/15 rounded-lg"
                    />
                    {draftSubjects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDraftSubjects((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-[#30332F]/45 hover:text-[#B91C1C]"
                        aria-label="Remove subject"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {SUBJECT_COLORS.slice(0, 6).map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={`Color ${c.label}`}
                        onClick={() => {
                          const next = [...draftSubjects];
                          next[idx] = { ...s, color: c.hex };
                          setDraftSubjects(next);
                        }}
                        className={`w-6 h-6 rounded-full border-2 ${
                          s.color === c.hex ? 'border-[#30332F]' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                    <select
                      value={s.selfReportedFlag}
                      onChange={(e) => {
                        const next = [...draftSubjects];
                        next[idx] = {
                          ...s,
                          selfReportedFlag: e.target.value as DraftSubject['selfReportedFlag'],
                        };
                        setDraftSubjects(next);
                      }}
                      className="ml-auto px-2.5 py-1.5 text-xs bg-white border border-[#30332F]/15 rounded-lg"
                    >
                      <option value="strength">Strength</option>
                      <option value="balanced">Balanced</option>
                      <option value="needs_focus">Needs focus</option>
                    </select>
                    <input
                      type="number"
                      min={0.5}
                      max={30}
                      step={0.5}
                      value={s.weeklyTargetHours}
                      onChange={(e) => {
                        const next = [...draftSubjects];
                        next[idx] = { ...s, weeklyTargetHours: Number(e.target.value) };
                        setDraftSubjects(next);
                      }}
                      className="w-20 px-2.5 py-1.5 text-xs bg-white border border-[#30332F]/15 rounded-lg tabular-nums"
                      aria-label="Weekly target hours"
                    />
                    <span className="text-xs text-[#30332F]/55">h/wk</span>
                  </div>
                  <input
                    value={s.topicsText}
                    onChange={(e) => {
                      const next = [...draftSubjects];
                      next[idx] = { ...s, topicsText: e.target.value };
                      setDraftSubjects(next);
                    }}
                    placeholder="Starter topics, comma-separated (optional)"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#30332F]/15 rounded-lg"
                  />
                </div>
              ))}
            </div>
            <Button variant="secondary" size="sm" type="button" onClick={addSubjectRow}>
              <Plus className="w-3.5 h-3.5" />
              Add another subject
            </Button>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#30332F]">Preferred study hours</h1>
              <p className="text-sm text-[#30332F]/65 mt-1">
                Used when drafting conflict-free schedules inside the Smart Planner.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/75 mb-2">Study days</label>
              <div className="flex flex-wrap gap-2">
                {DAY_OPTS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDay(d)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      days.includes(d)
                        ? 'bg-[#30332F] text-white border-[#30332F]'
                        : 'bg-[#FAF9F5] text-[#30332F]/70 border-[#30332F]/12'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Earliest start</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Latest end</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Peak energy</label>
                <select
                  value={peakFocus}
                  onChange={(e) => setPeakFocus(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                >
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                  <option value="evening">Evening</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Preferred study approach</label>
              <input
                value={studyStyle}
                onChange={(e) => setStudyStyle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
              />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#30332F]">Exams &amp; focus notes</h1>
              <p className="text-sm text-[#30332F]/65 mt-1">
                Optional context to keep upcoming exams front-of-mind.
              </p>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Main goal this term (optional)</label>
                <input
                  value={primaryGoalText}
                  onChange={(e) => setPrimaryGoalText(e.target.value)}
                  placeholder="e.g. Stay consistent with daily revision before midterms"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Your strengths (optional)</label>
                  <textarea
                    rows={2}
                    value={strengthsText}
                    onChange={(e) => setStrengthsText(e.target.value)}
                    placeholder="e.g. Visual diagrams, essays"
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#30332F]/75 mb-1">Tricky areas (optional)</label>
                  <textarea
                    rows={2}
                    value={weaknessesText}
                    onChange={(e) => setWeaknessesText(e.target.value)}
                    placeholder="e.g. Memorizing formulas, proofs"
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#30332F]/75">Upcoming exams (optional)</label>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={() =>
                    setDraftExams((prev) => [
                      ...prev,
                      {
                        title: '',
                        subjectName: draftSubjects[0]?.name || '',
                        examDate: todayIso(),
                      },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add exam
                </Button>
              </div>
              {draftExams.map((ex, i) => (
                <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    value={ex.title}
                    onChange={(e) => {
                      const next = [...draftExams];
                      next[i] = { ...ex, title: e.target.value };
                      setDraftExams(next);
                    }}
                    placeholder="Exam title"
                    className="sm:col-span-5 px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                  />
                  <input
                    value={ex.subjectName}
                    onChange={(e) => {
                      const next = [...draftExams];
                      next[i] = { ...ex, subjectName: e.target.value };
                      setDraftExams(next);
                    }}
                    placeholder="Subject"
                    className="sm:col-span-3 px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg"
                  />
                  <input
                    type="date"
                    value={ex.examDate}
                    onChange={(e) => {
                      const next = [...draftExams];
                      next[i] = { ...ex, examDate: e.target.value };
                      setDraftExams(next);
                    }}
                    className="sm:col-span-3 px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/15 rounded-lg tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftExams((prev) => prev.filter((_, idx) => idx !== i))}
                    className="sm:col-span-1 p-2 text-[#30332F]/45 hover:text-[#B91C1C]"
                    aria-label="Remove exam"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="mt-5 px-4 py-2.5 rounded-lg bg-[#DC2626]/10 text-[#991B1B] text-xs">
            {error}
          </div>
        )}

        <div className="mt-8 pt-5 border-t border-[#30332F]/10 flex items-center justify-between gap-3">
          {step > 1 ? (
            <Button variant="secondary" onClick={() => setStep(step - 1)} disabled={saving}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
          ) : (
            <div />
          )}

          {step < 4 ? (
            <Button onClick={() => setStep(step + 1)}>
              Continue
              <ArrowRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button onClick={handleFinish} disabled={saving}>
              {saving ? 'Saving workspace...' : 'Finish setup'}
            </Button>
          )}
        </div>
        </div>
      </main>
    </div>
  );
}
