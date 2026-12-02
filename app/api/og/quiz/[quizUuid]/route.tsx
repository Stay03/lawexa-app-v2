import { fetchQuizChallengeForMetadata, fetchQuizPreviewForMetadata } from '@/lib/api/server';
import { quizCard, siteCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a quiz link (B2). With `?from={attempt}` (a challenge
 * link) it reads "Quiz · Ada challenged you" and the score to beat, from the
 * public challenge read; without it, the quiz's author and question count. A
 * quiz that does not open by link gets the site's card.
 */
export async function GET(request: Request, { params }: { params: Promise<{ quizUuid: string }> }) {
  const { quizUuid } = await params;
  const from = new URL(request.url).searchParams.get('from');
  const [quiz, challenge] = await Promise.all([
    fetchQuizPreviewForMetadata(quizUuid),
    from ? fetchQuizChallengeForMetadata(quizUuid, from) : Promise.resolve(null),
  ]);
  if (!quiz) return linkCardImage(siteCard('home'));
  return linkCardImage(quizCard({ title: quiz.title, author: quiz.author, questionCount: quiz.question_count }, challenge));
}
