import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Layers,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiJson } from '../../lib/firebase.ts';
import type { BootstrapPayload, FlashcardDeck, QuizAttempt, QuizItem } from '../../types.ts';
import { AiBadge, Button, ConfirmDialog, EmptyState, Modal, SectionHeader } from '../ui.tsx';

interface PracticeViewProps {
  data: BootstrapPayload;
  mode?: 'flashcards' | 'quizzes';
  onRefresh: () => Promise<void>;
  notify: (text: string, kind?: 'success' | 'error') => void;
  onReportAi: (target: {
    targetType: 'flashcard' | 'quiz_question';
    targetId: string;
    originalExcerpt: string;
  }) => void;
}

export function PracticeView({
  data,
  mode,
  onRefresh,
  notify,
  onReportAi,
}: PracticeViewProps) {
  const [tab, setTab] = useState<'flashcards' | 'quizzes'>(mode ?? 'flashcards');

  useEffect(() => {
    if (mode) {
      setTab(mode);
      setActiveDeckId(null);
      setActiveQuizId(null);
      setGradedAttempt(null);
    }
  }, [mode]);

  // Flashcards state
  const [activeDeckId, setActiveDeckId] = useState<number | null>(null);
  const [studyIndex, setStudyIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [deckModal, setDeckModal] = useState(false);
  const [deckTitle, setDeckTitle] = useState('');
  const [deckSubject, setDeckSubject] = useState('');
  const [cardModal, setCardModal] = useState(false);
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');
  const [deleteDeck, setDeleteDeck] = useState<FlashcardDeck | null>(null);

  // Quizzes state
  const [activeQuizId, setActiveQuizId] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [gradedAttempt, setGradedAttempt] = useState<{
    attempt: QuizAttempt;
    explanations: { questionId: number; explanation: string; correctIndex: number }[];
  } | null>(null);
  const [quizGenOpen, setQuizGenOpen] = useState(false);
  const [genTopic, setGenTopic] = useState('');
  const [genDiff, setGenDiff] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [genCount, setGenCount] = useState(5);
  const [genLoading, setGenLoading] = useState(false);
  const [manualQuizOpen, setManualQuizOpen] = useState(false);
  const [mqTitle, setMqTitle] = useState('');
  const [mqPrompt, setMqPrompt] = useState('');
  const [mqOpts, setMqOpts] = useState(['', '', '', '']);
  const [mqCorrect, setMqCorrect] = useState(0);
  const [mqExplain, setMqExplain] = useState('');
  const [deleteQuiz, setDeleteQuiz] = useState<QuizItem | null>(null);

  const activeDeck = activeDeckId ? data.decks.find((d) => d.id === activeDeckId) : null;
  const deckCards = activeDeck ? data.flashcards.filter((c) => c.deckId === activeDeck.id) : [];
  const currentCard = deckCards[studyIndex] ?? null;

  const activeQuiz = activeQuizId ? data.quizzes.find((q) => q.id === activeQuizId) : null;
  const quizQuestions = activeQuiz
    ? data.quizQuestions.filter((q) => q.quizId === activeQuiz.id)
    : [];

  const createDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deckTitle.trim()) return;
    try {
      const res = await apiJson<{ deck: FlashcardDeck }>('/api/decks', {
        method: 'POST',
        body: JSON.stringify({
          title: deckTitle.trim(),
          subjectId: deckSubject ? Number(deckSubject) : null,
        }),
      });
      setDeckTitle('');
      setDeckModal(false);
      await onRefresh();
      setActiveDeckId(res.deck.id);
      notify('Flashcard deck created.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create deck.', 'error');
    }
  };

  const addCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck || !cardFront.trim() || !cardBack.trim()) return;
    try {
      await apiJson(`/api/decks/${activeDeck.id}/cards`, {
        method: 'POST',
        body: JSON.stringify({ front: cardFront.trim(), back: cardBack.trim() }),
      });
      setCardFront('');
      setCardBack('');
      setCardModal(false);
      await onRefresh();
      notify('Card added.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add card.', 'error');
    }
  };

  const rateCard = async (cardId: number, masteryLevel: 'new' | 'learning' | 'known') => {
    try {
      await apiJson(`/api/cards/${cardId}`, {
        method: 'PATCH',
        body: JSON.stringify({ masteryLevel, reviewed: true }),
      });
      setFlipped(false);
      setStudyIndex((i) => (deckCards.length > 0 ? (i + 1) % deckCards.length : 0));
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update mastery.', 'error');
    }
  };

  const confirmDeleteDeck = async () => {
    if (!deleteDeck) return;
    try {
      await apiJson(`/api/decks/${deleteDeck.id}`, { method: 'DELETE' });
      if (activeDeckId === deleteDeck.id) setActiveDeckId(null);
      setDeleteDeck(null);
      await onRefresh();
      notify('Deck deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete deck.', 'error');
    }
  };

  const generateAiQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genTopic.trim()) return;
    setGenLoading(true);
    try {
      const gen = await apiJson<{
        title: string;
        questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
      }>('/api/ai/quiz/generate', {
        method: 'POST',
        body: JSON.stringify({ topic: genTopic.trim(), difficulty: genDiff, count: genCount }),
      });
      const saved = await apiJson<{ quiz: QuizItem }>('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title: gen.title || `${genTopic} quiz`,
          topic: genTopic.trim(),
          difficulty: genDiff,
          isAiGenerated: true,
          questions: gen.questions,
        }),
      });
      setGenTopic('');
      setQuizGenOpen(false);
      await onRefresh();
      setActiveQuizId(saved.quiz.id);
      setAnswers({});
      setGradedAttempt(null);
      notify('Quiz generated — review answers carefully.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate quiz.', 'error');
    } finally {
      setGenLoading(false);
    }
  };

  const createManualQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mqTitle.trim() || !mqPrompt.trim() || mqOpts.some((o) => !o.trim())) {
      notify('Fill in the quiz title, question, and all 4 options.', 'error');
      return;
    }
    try {
      const saved = await apiJson<{ quiz: QuizItem }>('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title: mqTitle.trim(),
          topic: mqTitle.trim(),
          difficulty: 'medium',
          isAiGenerated: false,
          questions: [
            {
              prompt: mqPrompt.trim(),
              options: mqOpts.map((o) => o.trim()),
              correctIndex: mqCorrect,
              explanation: mqExplain.trim(),
            },
          ],
        }),
      });
      setMqTitle('');
      setMqPrompt('');
      setMqOpts(['', '', '', '']);
      setMqExplain('');
      setManualQuizOpen(false);
      await onRefresh();
      setActiveQuizId(saved.quiz.id);
      notify('Quiz created.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create quiz.', 'error');
    }
  };

  const submitAttempt = async () => {
    if (!activeQuiz) return;
    try {
      const res = await apiJson<{
        attempt: QuizAttempt;
        explanations: { questionId: number; explanation: string; correctIndex: number }[];
      }>(`/api/quizzes/${activeQuiz.id}/attempts`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setGradedAttempt(res);
      notify(`Graded on server: ${Number(res.attempt.scorePercent).toFixed(0)}%`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit quiz.', 'error');
    }
  };

  const confirmDeleteQuiz = async () => {
    if (!deleteQuiz) return;
    try {
      await apiJson(`/api/quizzes/${deleteQuiz.id}`, { method: 'DELETE' });
      if (activeQuizId === deleteQuiz.id) setActiveQuizId(null);
      setDeleteQuiz(null);
      await onRefresh();
      notify('Quiz deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete quiz.', 'error');
    }
  };

  const isFlashcardsOnly = mode === 'flashcards';
  const isQuizzesOnly = mode === 'quizzes';

  return (
    <div className="space-y-6 view-enter">
      <SectionHeader
        eyebrow={isFlashcardsOnly ? 'Active recall' : isQuizzesOnly ? 'Self-testing' : 'Active recall & testing'}
        title={isFlashcardsOnly ? 'Flashcards' : isQuizzesOnly ? 'Practice & Quizzes' : 'Flashcards & Quizzes'}
        description={
          isFlashcardsOnly
            ? 'Flip through decks, track mastery levels, and build stronger memory over time.'
            : isQuizzesOnly
              ? 'Multiple-choice practice quizzes graded accurately on the server with review explanations.'
              : 'Active recall decks and server-graded practice quizzes.'
        }
        actions={
          <>
            {!mode && (
              <div className="flex items-center gap-1 bg-[#F3F0E8] p-1 rounded-lg border border-[#30332F]/10 mr-1">
                {(['flashcards', 'quizzes'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setTab(t);
                      setActiveDeckId(null);
                      setActiveQuizId(null);
                      setGradedAttempt(null);
                    }}
                    className={`px-3.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                      tab === t ? 'bg-white text-[#30332F] font-semibold shadow-sm' : 'text-[#6E706A]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            {tab === 'flashcards' && !activeDeck && (
              <Button onClick={() => setDeckModal(true)}>
                <Plus className="w-4 h-4" /> New deck
              </Button>
            )}
            {tab === 'quizzes' && !activeQuiz && (
              <>
                <Button variant="secondary" onClick={() => setManualQuizOpen(true)}>
                  <Plus className="w-4 h-4" /> Manual quiz
                </Button>
                <Button onClick={() => setQuizGenOpen(true)} disabled={!data.aiAvailable}>
                  <Sparkles className="w-4 h-4" /> Generate AI quiz
                </Button>
              </>
            )}
          </>
        }
      />

      {/* FLASHCARDS LIST */}
      {tab === 'flashcards' && !activeDeck && (
        <div className="space-y-4">
          {data.decks.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="No flashcard decks yet"
              description="Build decks manually or generate editable cards straight from your Notes library."
              action={<Button onClick={() => setDeckModal(true)}>Create first deck</Button>}
            />
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {data.decks.map((d) => {
                const cards = data.flashcards.filter((c) => c.deckId === d.id);
                const known = cards.filter((c) => c.masteryLevel === 'known').length;
                const learning = cards.filter((c) => c.masteryLevel === 'learning').length;
                const pct = cards.length > 0 ? Math.round((known / cards.length) * 100) : 0;
                const subj = data.subjects.find((s) => s.id === d.subjectId);
                return (
                  <article
                    key={d.id}
                    className="bg-white rounded-xl border border-[#30332F]/10 p-5 flex flex-col justify-between gap-5 hover:border-[#30332F]/22 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          {subj && (
                            <p className="text-xs text-[#6E706A] flex items-center gap-1.5 mb-1">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: subj.color || '#FF8066' }}
                              />
                              {subj.name}
                            </p>
                          )}
                          <h3 className="font-display text-xl font-semibold text-[#30332F] leading-snug">
                            {d.title}
                          </h3>
                        </div>
                        <button
                          onClick={() => setDeleteDeck(d)}
                          aria-label={`Delete ${d.title}`}
                          className="text-[#6E706A] hover:text-[#B91C1C] p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-[#6E706A] tabular-nums">
                          <span>
                            {cards.length} cards · {learning} learning
                          </span>
                          <span className="font-semibold text-[#30332F]">{pct}% mastered</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#F3F0E8] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#BCE5CC] transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="dark"
                      onClick={() => {
                        setActiveDeckId(d.id);
                        setStudyIndex(0);
                        setFlipped(false);
                      }}
                    >
                      Study deck
                    </Button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* FLASHCARD STUDY STAGE (fixed 3D flip classes matching index.css!) */}
      {tab === 'flashcards' && activeDeck && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={() => setActiveDeckId(null)}
              className="inline-flex items-center gap-1.5 text-sm text-[#6E706A] hover:text-[#30332F] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> All decks
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#6E706A] hidden sm:inline">
                {activeDeck.title}
              </span>
              <Button size="sm" variant="secondary" onClick={() => setCardModal(true)}>
                <Plus className="w-3.5 h-3.5" /> Add card
              </Button>
            </div>
          </div>

          {currentCard ? (
            <div className="max-w-2xl mx-auto space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#6E706A] tabular-nums">
                  <span>
                    Card {studyIndex + 1} of {deckCards.length} · Status: {currentCard.masteryLevel}
                  </span>
                  {currentCard.isAiGenerated && (
                    <AiBadge edited={currentCard.isEdited} reported={currentCard.isReported} />
                  )}
                </div>
                <div className="h-1 rounded-full bg-[#F3F0E8] overflow-hidden">
                  <div
                    className="h-full bg-[#FF8066] transition-all duration-300"
                    style={{ width: `${Math.round(((studyIndex + 1) / deckCards.length) * 100)}%` }}
                  />
                </div>
              </div>

              <div
                onClick={() => setFlipped((f) => !f)}
                className="flip-scene h-72 sm:h-80 cursor-pointer select-none"
                role="button"
                tabIndex={0}
                aria-label="Flip flashcard"
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setFlipped((f) => !f);
                  }
                }}
              >
                <div className={`flip-card ${flipped ? 'is-flipped' : ''}`}>
                  <div className="flip-face bg-white rounded-xl border border-[#30332F]/14 p-8 sm:p-10 flex flex-col items-center justify-center text-center shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6E706A] mb-4">
                      Prompt
                    </p>
                    <p className="font-display text-2xl sm:text-3xl text-[#30332F] leading-snug text-balance">
                      {currentCard.front}
                    </p>
                    <p className="text-xs text-[#6E706A] mt-7 inline-flex items-center gap-1.5">
                      <RotateCw className="w-3.5 h-3.5" /> Click or press Space to reveal
                    </p>
                  </div>
                  <div className="flip-face flip-back bg-[#30332F] text-[#FAF9F5] rounded-xl border border-[#30332F] p-8 sm:p-10 flex flex-col items-center justify-center text-center shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-[#FFD978] mb-4">
                      Answer
                    </p>
                    <p className="text-base sm:text-lg text-[#FAF9F5] leading-relaxed max-w-lg">
                      {currentCard.back}
                    </p>
                    <p className="text-xs text-[#FAF9F5]/55 mt-7">Rate how well you knew this below</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  onClick={() => {
                    setFlipped(false);
                    setStudyIndex((i) => (i - 1 + deckCards.length) % deckCards.length);
                  }}
                  aria-label="Previous card"
                  className="p-2 rounded-lg text-[#6E706A] hover:text-[#30332F] hover:bg-[#F3F0E8]"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void rateCard(currentCard.id, 'new')}>
                    Again
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="bg-[#FFD978]/35 border-[#30332F]/14 hover:bg-[#FFD978]/55"
                    onClick={() => void rateCard(currentCard.id, 'learning')}
                  >
                    Learning
                  </Button>
                  <Button size="sm" variant="dark" onClick={() => void rateCard(currentCard.id, 'known')}>
                    Got it
                  </Button>
                </div>

                <button
                  onClick={() => {
                    setFlipped(false);
                    setStudyIndex((i) => (i + 1) % deckCards.length);
                  }}
                  aria-label="Next card"
                  className="p-2 rounded-lg text-[#6E706A] hover:text-[#30332F] hover:bg-[#F3F0E8]"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              {currentCard.isAiGenerated && (
                <div className="flex justify-center">
                  <button
                    onClick={() =>
                      onReportAi({
                        targetType: 'flashcard',
                        targetId: String(currentCard.id),
                        originalExcerpt: `${currentCard.front} → ${currentCard.back}`,
                      })
                    }
                    className="text-xs text-[#6E706A] hover:text-[#B91C1C] inline-flex items-center gap-1"
                  >
                    <Flag className="w-3 h-3" /> Report card
                  </button>
                </div>
              )}
            </div>
          ) : (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="No cards in this deck"
              description="Add your first flashcard to start active recall practice."
              action={<Button onClick={() => setCardModal(true)}>Add a card</Button>}
            />
          )}
        </div>
      )}

      {/* QUIZZES LIST */}
      {tab === 'quizzes' && !activeQuiz && (
        <div className="space-y-6">
          {data.quizzes.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5" />}
              title="No quizzes yet"
              description="Build multiple-choice quizzes manually or generate a practice set with AI."
              action={<Button onClick={() => setManualQuizOpen(true)}>Create first quiz</Button>}
            />
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {data.quizzes.map((q) => {
                const count = data.quizQuestions.filter((x) => x.quizId === q.id).length;
                const attempts = data.quizAttempts.filter((a) => a.quizId === q.id);
                const latest = attempts[0];
                return (
                  <article
                    key={q.id}
                    className="bg-white rounded-xl border border-[#30332F]/10 p-5 flex flex-col justify-between gap-5 hover:border-[#30332F]/22 transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-[#30332F] leading-snug">
                          {q.title}
                        </h3>
                        <button
                          onClick={() => setDeleteQuiz(q)}
                          aria-label={`Delete ${q.title}`}
                          className="text-[#6E706A] hover:text-[#B91C1C] p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-[#6E706A] tabular-nums">
                        {count} questions · {q.difficulty}
                        {latest ? ` · Last score ${Number(latest.scorePercent).toFixed(0)}%` : ''}
                      </p>
                      {q.isAiGenerated && (
                        <div className="pt-1">
                          <AiBadge />
                        </div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="dark"
                      onClick={() => {
                        setActiveQuizId(q.id);
                        setAnswers({});
                        setGradedAttempt(null);
                      }}
                    >
                      Take quiz
                    </Button>
                  </article>
                );
              })}
            </div>
          )}

          {/* Recent Attempts Ledger */}
          {data.quizAttempts.length > 0 && (
            <section className="pt-2">
              <h3 className="font-display text-xl font-semibold text-[#30332F] pb-3 border-b border-[#30332F]/10">
                Recent attempts
              </h3>
              <div className="divide-y divide-[#30332F]/8">
                {data.quizAttempts.slice(0, 6).map((a) => {
                  const quiz = data.quizzes.find((q) => q.id === a.quizId);
                  const pct = Number(a.scorePercent);
                  return (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-[#30332F] truncate">{quiz?.title ?? 'Quiz'}</p>
                        <p className="text-xs text-[#6E706A] tabular-nums">
                          {a.correctCount} / {a.totalCount} correct
                        </p>
                      </div>
                      <span
                        className={`text-sm font-semibold tabular-nums ${
                          pct >= 75 ? 'text-[#22643F]' : pct >= 50 ? 'text-[#8A6200]' : 'text-[#B93D22]'
                        }`}
                      >
                        {pct.toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* QUIZ RUNNER */}
      {tab === 'quizzes' && activeQuiz && (
        <div className="space-y-5 max-w-2xl">
          <button
            onClick={() => {
              setActiveQuizId(null);
              setGradedAttempt(null);
            }}
            className="inline-flex items-center gap-1.5 text-sm text-[#6E706A] hover:text-[#30332F]"
          >
            <ArrowLeft className="w-4 h-4" /> All quizzes
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#30332F]/10">
            <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#30332F]">
              {activeQuiz.title}
            </h3>
            {activeQuiz.isAiGenerated && <AiBadge />}
          </div>

          {gradedAttempt && (
            <div className="p-5 rounded-xl bg-[#BCE5CC]/32 border border-[#30332F]/12 flex items-center justify-between">
              <div>
                <p className="font-display text-3xl font-semibold text-[#30332F] tabular-nums">
                  {Number(gradedAttempt.attempt.scorePercent).toFixed(0)}%
                </p>
                <p className="text-xs text-[#30332F]/75 tabular-nums mt-0.5">
                  {gradedAttempt.attempt.correctCount} of {gradedAttempt.attempt.totalCount} correct · Graded on server
                </p>
              </div>
              <Button
                size="sm"
                variant="dark"
                onClick={() => {
                  setAnswers({});
                  setGradedAttempt(null);
                }}
              >
                Retake
              </Button>
            </div>
          )}

          <div className="space-y-4">
            {quizQuestions.map((q, idx) => {
              const graded = gradedAttempt?.attempt.answersJson.find((a) => a.questionId === q.id);
              const exp = gradedAttempt?.explanations.find((e) => e.questionId === q.id);
              return (
                <div key={q.id} className="bg-white rounded-xl border border-[#30332F]/10 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-[#30332F] leading-relaxed">
                      <span className="tabular-nums text-[#6E706A] mr-1.5">{idx + 1}.</span>
                      {q.prompt}
                    </p>
                    {activeQuiz.isAiGenerated && (
                      <button
                        onClick={() =>
                          onReportAi({
                            targetType: 'quiz_question',
                            targetId: String(q.id),
                            originalExcerpt: q.prompt,
                          })
                        }
                        className="text-xs text-[#6E706A] hover:text-[#B91C1C] shrink-0 p-1"
                        aria-label="Report question"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {q.optionsJson.map((opt, optIdx) => {
                      const picked = answers[String(q.id)] === optIdx;
                      const isRight = graded && graded.correctIndex === optIdx;
                      const isWrongPick = graded && graded.selectedIndex === optIdx && !graded.isCorrect;
                      return (
                        <button
                          key={optIdx}
                          disabled={Boolean(gradedAttempt)}
                          onClick={() => setAnswers((prev) => ({ ...prev, [String(q.id)]: optIdx }))}
                          className={`w-full text-left px-4 py-2.5 rounded-lg border text-sm flex items-center justify-between transition-colors ${
                            isRight
                              ? 'bg-[#BCE5CC]/38 border-[#2E7D54]/50 text-[#1F4E35]'
                              : isWrongPick
                                ? 'bg-[#DC2626]/10 border-[#DC2626]/35 text-[#991B1B]'
                                : picked
                                  ? 'bg-[#30332F] border-[#30332F] text-[#FAF9F5]'
                                  : 'bg-[#FAF9F5] border-[#30332F]/8 text-[#30332F] hover:border-[#30332F]/25'
                          }`}
                        >
                          <span>{opt}</span>
                          {isRight && <CheckCircle2 className="w-4 h-4 text-[#2E7D54] shrink-0" />}
                          {isWrongPick && <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  {graded && exp?.explanation && (
                    <p className="text-xs text-[#30332F]/80 bg-[#F3F0E8]/75 p-3 rounded-lg leading-relaxed">
                      Explanation: {exp.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {!gradedAttempt && quizQuestions.length > 0 && (
            <Button size="lg" onClick={() => void submitAttempt()}>
              Submit answers for grading
            </Button>
          )}
        </div>
      )}

      {/* Modals */}
      <Modal open={deckModal} onClose={() => setDeckModal(false)} title="New flashcard deck">
        <form onSubmit={createDeck} className="space-y-4">
          <input
            value={deckTitle}
            onChange={(e) => setDeckTitle(e.target.value)}
            required
            placeholder="Deck title"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <select
            value={deckSubject}
            onChange={(e) => setDeckSubject(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          >
            <option value="">No subject</option>
            {data.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeckModal(false)}>Cancel</Button>
            <Button type="submit">Create deck</Button>
          </div>
        </form>
      </Modal>

      <Modal open={cardModal} onClose={() => setCardModal(false)} title="Add flashcard">
        <form onSubmit={addCard} className="space-y-4">
          <textarea
            value={cardFront}
            onChange={(e) => setCardFront(e.target.value)}
            required
            rows={2}
            placeholder="Question or term"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <textarea
            value={cardBack}
            onChange={(e) => setCardBack(e.target.value)}
            required
            rows={3}
            placeholder="Answer or definition"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCardModal(false)}>Cancel</Button>
            <Button type="submit">Add card</Button>
          </div>
        </form>
      </Modal>

      <Modal open={quizGenOpen} onClose={() => setQuizGenOpen(false)} title="Generate AI practice quiz">
        <form onSubmit={generateAiQuiz} className="space-y-4">
          <input
            value={genTopic}
            onChange={(e) => setGenTopic(e.target.value)}
            required
            placeholder="Topic (e.g. Mitosis and meiosis)"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={genDiff}
              onChange={(e) => setGenDiff(e.target.value as 'easy' | 'medium' | 'hard')}
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
            <input
              type="number"
              min={3}
              max={10}
              value={genCount}
              onChange={(e) => setGenCount(Number(e.target.value) || 5)}
              className="px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setQuizGenOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={genLoading}>
              {genLoading ? 'Generating...' : 'Generate quiz'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={manualQuizOpen} onClose={() => setManualQuizOpen(false)} title="Create manual quiz">
        <form onSubmit={createManualQuiz} className="space-y-3">
          <input
            value={mqTitle}
            onChange={(e) => setMqTitle(e.target.value)}
            required
            placeholder="Quiz title"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <textarea
            value={mqPrompt}
            onChange={(e) => setMqPrompt(e.target.value)}
            required
            rows={2}
            placeholder="Question prompt"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="space-y-2">
            {mqOpts.map((val, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={mqCorrect === i}
                  onChange={() => setMqCorrect(i)}
                  className="accent-[#FF8066]"
                />
                <input
                  value={val}
                  onChange={(e) => setMqOpts((prev) => prev.map((o, idx) => (idx === i ? e.target.value : o)))}
                  required
                  placeholder={`Option ${i + 1}`}
                  className="flex-1 px-3 py-1.5 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
                />
              </div>
            ))}
          </div>
          <input
            value={mqExplain}
            onChange={(e) => setMqExplain(e.target.value)}
            placeholder="Explanation (optional)"
            className="w-full px-3 py-2 text-sm bg-[#FAF9F5] border border-[#30332F]/14 rounded-lg"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setManualQuizOpen(false)}>Cancel</Button>
            <Button type="submit">Save quiz</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteDeck)}
        title="Delete deck?"
        message={`Delete "${deleteDeck?.title}" and all its flashcards?`}
        onConfirm={confirmDeleteDeck}
        onCancel={() => setDeleteDeck(null)}
      />
      <ConfirmDialog
        open={Boolean(deleteQuiz)}
        title="Delete quiz?"
        message={`Delete "${deleteQuiz?.title}" and all attempt history?`}
        onConfirm={confirmDeleteQuiz}
        onCancel={() => setDeleteQuiz(null)}
      />
    </div>
  );
}
