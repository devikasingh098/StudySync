import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Check,
  Clock,
  FileText,
  Flame,
  Layers,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import heroStudyDesk from '../assets/images/hero_study_desk_1797780490650.jpg';
import focusCalmNotebook from '../assets/images/focus_calm_notebook_1797780487208.jpg';
import libraryLightBanner from '../assets/images/library_light_banner_1797780490895.jpg';
import { BrandMark, Button, SafeImg } from './ui.tsx';

export function LandingPage({
  onSignIn,
  authLoading,
  authError,
  authNotice,
}: {
  onSignIn: () => void;
  authLoading: boolean;
  authError: string | null;
  authNotice?: string | null;
}) {
  const [activeLens, setActiveLens] = useState<'timeline' | 'focus' | 'buddy'>('timeline');

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-[#30332F]">
      {/* Editorial Top Masthead */}
      <header className="sticky top-0 z-30 bg-[#FAF9F5]/95 border-b border-[#30332F]/12">
        <div className="max-w-[1260px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-[#30332F] whitespace-nowrap shrink-0"
          >
            <BrandMark className="w-6 h-6" />
            <span className="font-display text-xl font-semibold tracking-tight">STUDYSYNC</span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium text-[#6E706A]">
            <a href="#workspace" className="hover:text-[#30332F] transition-colors">
              Workspace
            </a>
            <a href="#system" className="hover:text-[#30332F] transition-colors">
              System
            </a>
            <a href="#method" className="hover:text-[#30332F] transition-colors">
              Method
            </a>
            <a href="#principles" className="hover:text-[#30332F] transition-colors">
              Principles
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={onSignIn}
              disabled={authLoading}
              className="hidden sm:inline-flex text-[13px] font-medium text-[#30332F]/75 hover:text-[#30332F] transition-colors"
            >
              Sign in
            </button>
            <Button onClick={onSignIn} disabled={authLoading} size="sm" variant="dark">
              {authLoading ? 'Signing in...' : 'Open workspace'}
            </Button>
          </div>
        </div>
      </header>

      {/* Graceful Sign-In Alerts (never raw Firebase errors) */}
      {authError && (
        <div className="max-w-[1260px] mx-auto px-5 sm:px-8 pt-4">
          <div className="bg-[#F5D4C4]/45 border border-[#B93D22]/25 text-[#7A2312] text-sm px-4 py-3 rounded-md">
            {authError}
          </div>
        </div>
      )}
      {authNotice && !authError && (
        <div className="max-w-[1260px] mx-auto px-5 sm:px-8 pt-4">
          <div className="bg-[#FFD978]/35 border border-[#30332F]/14 text-[#30332F] text-sm px-4 py-3 rounded-md">
            {authNotice}
          </div>
        </div>
      )}

      <main id="top">
        {/* Asymmetrical Editorial Broadsheet Hero */}
        <section className="max-w-[1260px] mx-auto px-5 sm:px-8 pt-12 sm:pt-16 pb-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-end">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E8654B]">
                Editorial academic workspace
              </p>

              <h1 className="font-display text-[clamp(2.85rem,6.2vw,5.1rem)] font-semibold tracking-[-0.03em] leading-[0.98] text-[#30332F] text-balance">
                Make <span className="italic font-normal text-[#E8654B]">today</span> count.
              </h1>

              <p className="text-base sm:text-lg text-[#6E706A] leading-[1.65] max-w-xl">
                A calm, high-craft desk for your entire semester. Plan conflict-free study timelines, track syllabus mastery, run honest Pomodoro sessions, and study beside a grounded AI companion.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button size="lg" onClick={onSignIn} disabled={authLoading} className="px-7">
                  {authLoading ? 'Opening Google Sign-In...' : 'Start studying free'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <a
                  href="#workspace"
                  className="inline-flex items-center gap-1.5 px-5 py-3 min-h-[46px] text-sm font-medium text-[#30332F] border border-[#30332F]/20 rounded-lg hover:bg-[#F3F0E8] transition-colors"
                >
                  Inspect workspace
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              </div>

              <div className="pt-6 border-t border-[#30332F]/12 grid grid-cols-3 gap-6 max-w-lg">
                <div>
                  <p className="font-display text-2xl font-semibold tabular-nums text-[#30332F]">12</p>
                  <p className="text-xs text-[#6E706A] mt-0.5">Focused tools</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-semibold tabular-nums text-[#30332F]">100%</p>
                  <p className="text-xs text-[#6E706A] mt-0.5">Real data saved</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-semibold tabular-nums text-[#30332F]">0</p>
                  <p className="text-xs text-[#6E706A] mt-0.5">Clutter or noise</p>
                </div>
              </div>
            </div>

            {/* Right Framed Editorial Photograph + Charcoal Anchor Caption */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="relative bg-[#30332F] p-2.5 sm:p-3 rounded-lg">
                <div className="aspect-[4/3] sm:aspect-[5/4] overflow-hidden rounded-sm bg-[#F3F0E8]">
                  <SafeImg
                    src={heroStudyDesk}
                    alt="Sunlit wooden study desk with an open weekly planner, coral pen, and mint notebook"
                    className="w-full h-full object-cover"
                    fallbackLabel="STUDYSYNC editorial desk"
                  />
                </div>
                <div className="px-2 pt-3 pb-1 flex items-center justify-between text-[#FAF9F5]">
                  <div>
                    <p className="font-display text-sm font-medium">Edition II · Desk Workspace</p>
                    <p className="text-[11px] text-[#FAF9F5]/60">Google Sign-In · Private account</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FFD978] tabular-nums">
                    <Flame className="w-3.5 h-3.5" /> Quiet focus
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Charcoal Showcase Band: Live Interactive Workspace Lens */}
        <section id="workspace" className="bg-[#30332F] text-[#FAF9F5] py-16 sm:py-22 border-y border-[#30332F]">
          <div className="max-w-[1260px] mx-auto px-5 sm:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-white/14 pb-6">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#FFD978] mb-2">
                  Inside STUDYSYNC
                </p>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-balance">
                  Designed like a planner you actually want to open.
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 bg-white/8 border border-white/12 rounded-lg w-fit">
                {[
                  { id: 'timeline' as const, label: 'Daily Timeline' },
                  { id: 'focus' as const, label: 'Focus Room' },
                  { id: 'buddy' as const, label: 'AI Study Buddy' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveLens(tab.id)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeLens === tab.id
                        ? 'bg-[#FAF9F5] text-[#30332F] font-semibold'
                        : 'text-[#FAF9F5]/70 hover:text-[#FAF9F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {activeLens === 'timeline' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-8 bg-[#FAF9F5] text-[#30332F] rounded-lg p-6 sm:p-8 space-y-5">
                  <div className="flex items-end justify-between border-b border-[#30332F]/12 pb-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-[#6E706A]">Sample schedule layout</p>
                      <h3 className="font-display text-2xl font-semibold mt-0.5">Today&apos;s timeline</h3>
                    </div>
                    <span className="text-xs text-[#6E706A]">New accounts start empty</span>
                  </div>
                  <div className="timeline-rail pl-8 space-y-5">
                    {[
                      { time: '09:00–10:15', title: 'Organic Chemistry Mechanisms', meta: 'Deep reading · 75m', dot: '#FF8066' },
                      { time: '11:30–12:30', title: 'Linear Algebra Problem Set 4', meta: 'Practice set · 60m', dot: '#FFD978' },
                      { time: '15:00–15:45', title: 'Modern History Source Review', meta: 'Active recall · 45m', dot: '#BCE5CC' },
                    ].map((item) => (
                      <div key={item.time} className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#30332F]/8 last:border-0 last:pb-0">
                        <span
                          className="w-3.5 h-3.5 rounded-full border-2 border-[#FAF9F5] absolute -left-[32px] top-1"
                          style={{ backgroundColor: item.dot }}
                        />
                        <div>
                          <p className="text-sm font-semibold text-[#30332F]">{item.title}</p>
                          <p className="text-xs text-[#6E706A] mt-0.5">{item.meta}</p>
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-[#30332F]/75">
                          {item.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-4 space-y-4">
                  <div className="bg-[#FFD978] text-[#30332F] rounded-lg p-6">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#30332F]/65">
                      Consistency anchor
                    </p>
                    <p className="font-display text-4xl font-semibold tabular-nums mt-2">
                      Daily goal
                    </p>
                    <p className="text-xs text-[#30332F]/75 mt-2 leading-relaxed">
                      Every streak, heatmap cell, and hour bar reflects real logged minutes—paused timer time never counts.
                    </p>
                  </div>
                  <div className="bg-[#BCE5CC] text-[#30332F] rounded-lg p-6">
                    <p className="font-display text-xl font-semibold">Conflict protection</p>
                    <p className="text-xs text-[#30332F]/75 mt-1.5 leading-relaxed">
                      Automatic overlap checks keep study blocks realistic across Day, Week, and Month views.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeLens === 'focus' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 flex justify-center py-6">
                  <div className="w-56 h-56 rounded-full border-[10px] border-white/12 relative flex items-center justify-center">
                    <div className="absolute inset-[-10px] rounded-full border-[10px] border-transparent border-t-[#FF8066] border-r-[#FF8066] rotate-45" />
                    <div className="text-center">
                      <p className="font-display text-5xl font-semibold tabular-nums">25:00</p>
                      <p className="text-xs text-[#FAF9F5]/60 mt-2">Focus session</p>
                    </div>
                  </div>
                </div>
                <div className="lg:col-span-7 space-y-5">
                  <h3 className="font-display text-3xl font-semibold tracking-tight">
                    Calm, timestamp-accurate deep work.
                  </h3>
                  <p className="text-sm sm:text-base text-[#FAF9F5]/75 leading-relaxed max-w-xl">
                    Built-in Pomodoro phases, local ambient sound synthesis (soft rain, brown noise, quiet room), interrupted-draft recovery, and duplicate-safe XP logging.
                  </p>
                  <Button onClick={onSignIn} size="md">
                    Enter Focus Room <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}

            {activeLens === 'buddy' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                <div className="lg:col-span-6 bg-[#F5D4C4] text-[#30332F] rounded-lg p-7 flex flex-col justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#30332F]/65 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Grounded AI
                    </p>
                    <h3 className="font-display text-3xl font-semibold mt-2 leading-tight">
                      Answers tied strictly to your saved notes.
                    </h3>
                  </div>
                  <p className="text-sm text-[#30332F]/80 mt-6 leading-relaxed">
                    Every response is clearly labelled AI-generated with Regenerate, Edit, Save to Note, Delete, and Report controls.
                  </p>
                </div>
                <div className="lg:col-span-6 bg-white/8 border border-white/14 rounded-lg p-7 flex flex-col justify-between space-y-4">
                  <div className="space-y-3 text-sm">
                    <p className="text-[#FAF9F5]/65 text-xs uppercase tracking-wider">Always optional</p>
                    <p className="text-[#FAF9F5]/90 leading-relaxed">
                      Even if AI quotas are paused, your subjects, planner, Kanban board, focus timer, notes, flashcards, manual quizzes, exams, and analytics stay 100% functional.
                    </p>
                  </div>
                  <div>
                    <Button variant="secondary" onClick={onSignIn}>
                      Try AI Study Buddy <ArrowRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Editorial Color-Block System Grid (NO repetitive white cards!) */}
        <section id="system" className="max-w-[1260px] mx-auto px-5 sm:px-8 py-20 space-y-12">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6E706A] mb-2">
              The twelve workspaces
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-[-0.025em] leading-[1.08]">
              Distinct rooms for every stage of learning.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 bg-[#F3F0E8] p-8 rounded-lg flex flex-col justify-between min-h-[240px]">
              <div className="flex items-start justify-between">
                <Calendar className="w-5 h-5 text-[#E8654B]" />
                <span className="font-display text-sm text-[#6E706A]">01</span>
              </div>
              <div className="pt-8">
                <h3 className="font-display text-2xl sm:text-3xl font-semibold">
                  Planner &amp; Kanban Tasks
                </h3>
                <p className="text-sm text-[#6E706A] mt-2 leading-relaxed max-w-lg">
                  Drag-and-drop sessions across Day, Week, and Month views with exam markers and overlap warnings. Move homework across To Do, In Progress, and Completed columns effortlessly.
                </p>
              </div>
            </div>

            <div className="md:col-span-5 bg-[#FFD978]/45 p-8 rounded-lg flex flex-col justify-between min-h-[240px]">
              <div className="flex items-start justify-between">
                <FileText className="w-5 h-5 text-[#30332F]" />
                <span className="font-display text-sm text-[#30332F]/60">02</span>
              </div>
              <div className="pt-8">
                <h3 className="font-display text-2xl font-semibold">Rich-Text Notes</h3>
                <p className="text-sm text-[#30332F]/75 mt-2 leading-relaxed">
                  Clean writing desk with headings, lists, pinned pages, file attachments, and one-click AI summaries, flashcards, or quizzes.
                </p>
              </div>
            </div>

            <div className="md:col-span-4 bg-[#BCE5CC]/48 p-8 rounded-lg flex flex-col justify-between min-h-[230px]">
              <div className="flex items-start justify-between">
                <Layers className="w-5 h-5 text-[#30332F]" />
                <span className="font-display text-sm text-[#30332F]/60">03</span>
              </div>
              <div className="pt-8">
                <h3 className="font-display text-2xl font-semibold">3D Flashcards</h3>
                <p className="text-sm text-[#30332F]/75 mt-2 leading-relaxed">
                  Active recall decks with keyboard flipping and mastery progress tracking.
                </p>
              </div>
            </div>

            <div className="md:col-span-4 bg-white border border-[#30332F]/14 p-8 rounded-lg flex flex-col justify-between min-h-[230px]">
              <div className="flex items-start justify-between">
                <Target className="w-5 h-5 text-[#E8654B]" />
                <span className="font-display text-sm text-[#6E706A]">04</span>
              </div>
              <div className="pt-8">
                <h3 className="font-display text-2xl font-semibold">Practice &amp; Exams</h3>
                <p className="text-sm text-[#6E706A] mt-2 leading-relaxed">
                  Server-graded MCQs with review explanations, live exam countdowns, and syllabus checklists.
                </p>
              </div>
            </div>

            <div className="md:col-span-4 bg-[#F5D4C4]/50 p-8 rounded-lg flex flex-col justify-between min-h-[230px]">
              <div className="flex items-start justify-between">
                <TrendingUp className="w-5 h-5 text-[#30332F]" />
                <span className="font-display text-sm text-[#30332F]/60">05</span>
              </div>
              <div className="pt-8">
                <h3 className="font-display text-2xl font-semibold">Goals &amp; Analytics</h3>
                <p className="text-sm text-[#30332F]/75 mt-2 leading-relaxed">
                  90-day consistency heatmap, weekly trends, subject balance, and verified XP milestones.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Full-bleed Stationery Editorial Interlude */}
        <section className="max-w-[1260px] mx-auto px-5 sm:px-8 pb-20">
          <div className="relative h-64 sm:h-80 rounded-lg overflow-hidden bg-[#F3F0E8]">
            <SafeImg
              src={focusCalmNotebook}
              alt="Overhead flat-lay of cream grid notebook, peach index cards, mint folder, brass pen, and ceramic hourglass"
              className="w-full h-full object-cover"
              fallbackLabel="Calm academic stationery flat-lay"
            />
          </div>
        </section>

        {/* Ruled Three-Step Method */}
        <section id="method" className="max-w-[1260px] mx-auto px-5 sm:px-8 py-16 border-t border-[#30332F]/12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6E706A] mb-2">
                How it flows
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                Three calm steps from syllabus to exam day.
              </h2>
            </div>

            <div className="lg:col-span-8 divide-y divide-[#30332F]/12 border-t border-[#30332F]/12 lg:border-t-0">
              {[
                {
                  num: 'I',
                  title: 'Build your learning profile',
                  desc: 'Add your subjects, topics, confidence levels, preferred study windows, and upcoming exam dates in a quick, skippable setup.',
                  icon: BookOpen,
                },
                {
                  num: 'II',
                  title: 'Plan & execute deep work',
                  desc: 'Schedule realistic blocks on your calendar, launch the Focus Room timer, capture lecture notes, and review active recall flashcards.',
                  icon: Clock,
                },
                {
                  num: 'III',
                  title: 'Measure honest progress',
                  desc: 'Watch streaks, syllabus percentages, quiz scores, and your 90-day heatmap update purely from real study sessions completed.',
                  icon: TrendingUp,
                },
              ].map((step) => (
                <div key={step.num} className="py-7 first:pt-0 grid grid-cols-[44px_1fr] gap-5 items-start">
                  <span className="font-display text-2xl italic text-[#E8654B]">{step.num}.</span>
                  <div>
                    <h3 className="font-display text-2xl font-semibold text-[#30332F]">{step.title}</h3>
                    <p className="text-sm text-[#6E706A] mt-2 leading-relaxed max-w-xl">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Principles Split with Library Photography */}
        <section id="principles" className="max-w-[1260px] mx-auto px-5 sm:px-8 py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 rounded-lg overflow-hidden bg-[#F3F0E8] min-h-[280px]">
              <SafeImg
                src={libraryLightBanner}
                alt="Sunlit university reading table with linen-bound textbooks in peach, sage, and butter yellow"
                className="w-full h-full object-cover"
                fallbackLabel="Sunlit university reading room"
              />
            </div>

            <div className="lg:col-span-6 bg-[#F3F0E8] rounded-lg p-8 sm:p-11 flex flex-col justify-center">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6E706A] mb-3">
                Built on trust
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-tight mb-5">
                Honest software for serious students.
              </h2>
              <ul className="space-y-3.5 text-sm text-[#30332F]/85">
                {[
                  'Private per-account workspace persisted safely in PostgreSQL.',
                  'Zero fake analytics — every chart reflects real work you log.',
                  'Full JSON data export available anytime from Settings.',
                  'Every AI answer is clearly labelled, editable, and optional.',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <Check className="w-4 h-4 text-[#2E7D54] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Editorial Closing CTA */}
        <section className="max-w-[1260px] mx-auto px-5 sm:px-8 py-16 sm:py-20">
          <div className="bg-[#FF8066] text-white rounded-lg px-8 sm:px-14 py-14 sm:py-16 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-xl">
              <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-[-0.025em] leading-[1.05]">
                Ready for a calmer, sharper semester?
              </h2>
              <p className="text-sm sm:text-base text-white/90 mt-3 leading-relaxed">
                Sign in with Google to open your clean study desk and organise every course in minutes.
              </p>
            </div>
            <button
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-lg bg-[#30332F] text-[#FAF9F5] text-sm font-semibold hover:bg-[#1D1F1C] transition-colors whitespace-nowrap shrink-0"
            >
              {authLoading ? 'Opening...' : 'Get started now'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#30332F]/12 py-10">
        <div className="max-w-[1260px] mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6E706A]">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-5 h-5" />
            <span className="font-display text-sm font-semibold text-[#30332F]">STUDYSYNC</span>
            <span aria-hidden="true">·</span>
            <span>Make today count.</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#workspace" className="hover:text-[#30332F]">Workspace</a>
            <a href="#system" className="hover:text-[#30332F]">System</a>
            <a href="#method" className="hover:text-[#30332F]">Method</a>
            <span>© {new Date().getFullYear()} STUDYSYNC</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
