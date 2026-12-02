import { fetchQuizChallengeForMetadata, fetchQuizPreviewForMetadata } from '@/lib/api/server';
import { quizCard, siteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

const ATTEMPT = /^[A-Za-z0-9-]{8,64}$/;

/**
 * The share card for a quiz link (B2). With `?from={attempt}` (a challenge
 * link) it reads "Quiz · Ada challenged you" and the score to beat, from the
 * public challenge read; without it, the quiz's author and question count. A
 * quiz that does not open by link gets the site's card.
 */
export async function GET(request: Request, { params }: { params: Promise<{ quizUuid: string }> }) {
  const { quizUuid } = await params;
  // Only an id-shaped attempt is read, so random values cannot spend the shared
  // public-API limit (the page uses the same rule).
  const raw = new URL(request.url).searchParams.get('from');
  const from = raw && ATTEMPT.test(raw) ? raw : null;
  const quiz = await fetchQuizPreviewForMetadata(quizUuid);
  if (!quiz) return linkCardImage(siteCard('home'), { fallback: true });
  const challenge = from ? await fetchQuizChallengeForMetadata(quizUuid, from) : null;
  // A challenge link whose score could not be read is drawn without it, and not kept.
  return linkCardImage(quizCard({ title: quiz.title, author: quiz.author, questionCount: quiz.question_count }, challenge), {
    fallback: Boolean(from) && !challenge,
    canTurnPrivate: true,
  });
}
