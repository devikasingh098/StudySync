import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { BootstrapPayload } from '../../types.ts';
import { EmptyState, formatMinutes, SectionHeader } from '../ui.tsx';

interface AnalyticsViewProps {
  data: BootstrapPayload;
}

const HEATMAP_COLORS = [
  '#EDEAE2',
  '#BCE5CC',
  '#7FC19C',
  '#FFD978',
  '#FF8066',
];

const TOOLTIP_STYLE = {
  backgroundColor: '#30332F',
  border: 'none',
  borderRadius: '8px',
  color: '#FAF9F5',
  fontSize: '12px',
};

export function AnalyticsView({ data }: AnalyticsViewProps) {
  const { analytics } = data;
  const hasAnyData =
    analytics.totalMinutes > 0 || analytics.tasksCompleted > 0 || analytics.quizAttemptsCount > 0;

  if (!hasAnyData) {
    return (
      <div className="space-y-6 view-enter">
        <SectionHeader
          eyebrow="Honest metrics"
          title="Analytics"
          description="Trends computed strictly from your logged study sessions, completed tasks, and graded quizzes."
        />
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="No study data yet"
          description="Complete your first focus session, task, or practice quiz to see trends, subject balance, and your 90-day consistency heatmap."
        />
      </div>
    );
  }

  const taskPieData = [
    { name: 'Completed', value: analytics.tasksCompleted, color: '#BCE5CC' },
    { name: 'In progress', value: analytics.tasksInProgress, color: '#FFD978' },
    { name: 'Not started', value: analytics.tasksNotStarted, color: '#F5D4C4' },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-7 view-enter">
      <SectionHeader
        eyebrow="Honest metrics"
        title="Analytics"
        description="Trends computed directly from your logged study sessions, completed tasks, and graded quizzes."
      />

      {/* Editorial Hairline KPI Ledger */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#30332F]/10 bg-white rounded-xl border border-[#30332F]/10">
        <StatCell
          label="Total logged"
          value={formatMinutes(analytics.totalMinutes)}
          sub={`${formatMinutes(analytics.monthlyMinutes)} this month`}
        />
        <StatCell
          label="Current streak"
          value={`${analytics.currentStreak}d`}
          sub={`Longest ${analytics.longestStreak}d`}
        />
        <StatCell
          label="Goal completion"
          value={`${analytics.goalCompletionRate}%`}
          sub={`${analytics.tasksCompleted} tasks done`}
        />
        <StatCell
          label="Avg quiz score"
          value={analytics.avgQuizScore !== null ? `${analytics.avgQuizScore}%` : '—'}
          sub={`${analytics.quizAttemptsCount} attempt(s)`}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-[#30332F]/10 p-6">
          <h3 className="font-display text-lg font-semibold text-[#30332F] mb-5">Weekly study hours</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.weeklyActivity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DC" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6E706A' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#6E706A' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${val} hrs`, 'Studied']} />
                <Bar dataKey="hours" fill="#FF8066" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-[#30332F]/10 p-6">
          <h3 className="font-display text-lg font-semibold text-[#30332F] mb-5">Monthly study trend</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DC" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6E706A' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#6E706A' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${val} hrs`, 'Studied']} />
                <Line type="monotone" dataKey="hours" stroke="#30332F" strokeWidth={2.5} dot={{ fill: '#FF8066', r: 4, strokeWidth: 0 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-[#30332F]/10 p-6">
          <h3 className="font-display text-lg font-semibold text-[#30332F] mb-5">Time by subject</h3>
          {analytics.subjectDistribution.length === 0 ? (
            <p className="text-sm text-[#6E706A] py-16 text-center">No logged subject time yet.</p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.subjectDistribution} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DC" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#6E706A' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={104} tick={{ fontSize: 11, fill: '#30332F' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${val} hrs`, 'Logged']} />
                  <Bar dataKey="hours" radius={[0, 4, 4, 0]}>
                    {analytics.subjectDistribution.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color || '#FF8066'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-[#30332F]/10 p-6">
          <h3 className="font-display text-lg font-semibold text-[#30332F] mb-5">Task breakdown</h3>
          {taskPieData.length === 0 ? (
            <p className="text-sm text-[#6E706A] py-16 text-center">No tasks tracked yet.</p>
          ) : (
            <div className="h-60 flex items-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={taskPieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2}>
                    {taskPieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-2.5 pr-2 shrink-0">
                {taskPieData.map((d) => (
                  <div key={d.name} className="flex items-center gap-2 text-xs text-[#30332F]">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: d.color }} />
                    <span>{d.name}</span>
                    <span className="font-semibold tabular-nums ml-auto pl-2">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 90-day Consistency Heatmap using valid .heatmap-grid CSS */}
      <section className="bg-white rounded-xl border border-[#30332F]/10 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <h3 className="font-display text-lg font-semibold text-[#30332F]">90-day consistency heatmap</h3>
          <div className="flex items-center gap-1.5 text-[11px] text-[#6E706A]">
            <span>Less</span>
            {HEATMAP_COLORS.map((hex) => (
              <span key={hex} className="w-3 h-3 rounded-[3px]" style={{ backgroundColor: hex }} />
            ))}
            <span>More</span>
          </div>
        </div>
        <div className="heatmap-grid">
          {analytics.heatmap.map((cell) => (
            <div
              key={cell.date}
              title={`${cell.date}: ${cell.minutes}m studied`}
              className="aspect-square rounded-[3px]"
              style={{ backgroundColor: HEATMAP_COLORS[cell.level] }}
            />
          ))}
        </div>
      </section>

      {/* Topic Coverage & Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {analytics.topicCoverage.length > 0 && (
          <section className="bg-white rounded-xl border border-[#30332F]/10 p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-[#30332F]">Syllabus coverage</h3>
            <div className="space-y-3.5">
              {analytics.topicCoverage.map((tc) => (
                <div key={tc.subjectId} className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#30332F]">
                    <span className="font-medium">{tc.name}</span>
                    <span className="tabular-nums text-[#6E706A]">
                      {tc.completed}/{tc.total} ({tc.percent}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F3F0E8] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${tc.percent}%`, backgroundColor: tc.color || '#FF8066' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {analytics.recommendations.length > 0 && (
          <section className="bg-[#F5D4C4]/36 rounded-xl border border-[#30332F]/10 p-6 space-y-3.5">
            <h3 className="font-display text-lg font-semibold text-[#30332F]">Rule-based insights</h3>
            <div className="divide-y divide-[#30332F]/10">
              {analytics.recommendations.map((rec, i) => (
                <div key={i} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-semibold text-[#30332F]">{rec.title}</p>
                  <p className="text-xs text-[#30332F]/75 mt-0.5 leading-relaxed">{rec.detail}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function StatCell({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="p-5 sm:p-6">
      <p className="text-xs text-[#6E706A] font-medium">{label}</p>
      <p className="font-display text-3xl font-semibold text-[#30332F] tabular-nums mt-1.5 leading-none">
        {value}
      </p>
      <p className="text-xs text-[#6E706A] mt-2 tabular-nums">{sub}</p>
    </div>
  );
}
