import { fetchPublicQuizResults } from '@/lib/api/server';
import { liveQuizCard, quizResultsCard } from '@/lib/og/link-cards';
import { linkCardImage } from '../../_card/link-card';

export const runtime = 'nodejs';

/**
 * The share card for a live quiz's final scores in the one Lawexa card (B2,
 * thread 44c7dd83): "Final scores · quiz", "Ada Okafor wins with 14 of 15",
 * and how many played. A game with no public results yet (not finished, or
 * unknown) gets the live quiz card.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ gameUuid: string }> }) {
  const { gameUuid } = await params;
  const results = await fetchPublicQuizResults(gameUuid);
  if (!results) return linkCardImage(liveQuizCard(), { fallback: true });
  return linkCardImage(
    quizResultsCard({
      quizTitle: results.quiz_title,
      winner: results.podium[0]?.name ?? null,
      topScore: results.top_score,
      questionCount: results.question_count,
      playerCount: results.player_count,
    }),
  );
}
