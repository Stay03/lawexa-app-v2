import type { Metadata } from 'next';

import { SEO, getAppUrl } from '@/lib/constants/seo';
import { fetchQuizChallengeForMetadata, fetchQuizPreviewForMetadata } from '@/lib/api/server';
import { quizCard } from '@/lib/og/link-cards';
import { shareMetadata } from '@/lib/og/share-metadata';
import { QuizFrontScreen } from '@/v2/features/quiz/solo/front/QuizFrontScreen';

/**
 * v2 `/quiz/q/[quizUuid]` — server shell for one quiz's front.
 *
 * A quiz is SHARED BY ITS LINK, so a pasted address has to unfurl with the
 * quiz's own title, whoever opens it. The page is a server shell that owns
 * `generateMetadata` (read through the public preview, with no credentials)
 * and renders the `'use client'` screen. It sits OUTSIDE the `(practice)` and
 * `(solo)` route groups on purpose: anyone may open a quiz's front, and only
 * Start asks for an account (Arthur's option B, 21 October 2026).
 *
 * THE FIXED `q` PREFIX IS LOAD-BEARING: `app/v2/quiz/(practice)/[sessionUuid]`
 * catches any other `/quiz/{id}`, so a quiz cannot live at `/quiz/{uuid}`.
 *
 * Only a PUBLIC quiz is indexable. A `link` quiz unfurls for the people it is
 * sent to and asks search engines to stay out; a private or unknown one falls
 * back to the site card and `noindex`, never a broken card.
 */
interface QuizFrontPageProps {
  params: Promise<{ quizUuid: string }>;
  searchParams?: Promise<{ from?: string | string[] }>;
}

/** A challenge link's attempt (`?from=`), when it is one value of an id's characters. */
function challengeAttempt(from: string | string[] | undefined): string | null {
  return typeof from === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(from) ? from : null;
}

export async function generateMetadata({ params, searchParams }: QuizFrontPageProps): Promise<Metadata> {
  const { quizUuid } = await params;
  const from = challengeAttempt((await searchParams)?.from);
  const appUrl = getAppUrl().replace(/\/$/, '');
  const quiz = await fetchQuizPreviewForMetadata(quizUuid);

  if (!quiz) {
    return {
      title: { absolute: SEO.defaultTitle },
      description: SEO.defaultDescription,
      robots: { index: false, follow: false },
    };
  }

  const canonical = `${appUrl}/quiz/q/${quizUuid}`;
  const title = quiz.title;
  const length = `${quiz.question_count} ${quiz.question_count === 1 ? 'question' : 'questions'}`;
  const description =
    quiz.description ??
    (quiz.author ? `A ${length} quiz by ${quiz.author} on Lawexa.` : `A ${length} quiz on Lawexa.`);
  const indexable = quiz.visibility === 'public';
  // Read only for a quiz that opens by link, so an unknown quiz costs one request.
  const challenge = from ? await fetchQuizChallengeForMetadata(quizUuid, from) : null;
  // A challenge link (`?from=`) unfurls with the score to beat (B2, thread 44c7dd83).
  const card = quizCard({ title: quiz.title, author: quiz.author, questionCount: quiz.question_count }, challenge);
  const shareDescription = challenge
    ? `${challenge.name} scored ${challenge.points}/${challenge.maxPoints}. Can you beat it?`
    : description;

  return {
    title,
    description,
    alternates: { canonical },
    ...shareMetadata({
      card,
      image: `quiz/${quizUuid}${challenge && from ? `?from=${encodeURIComponent(from)}` : ''}`,
      path: `/quiz/q/${quizUuid}`,
      title,
      description: shareDescription,
    }),
    robots: { index: indexable, follow: indexable },
  };
}

/** Same router-cache lever and safety argument as `/quiz` beside it: the
 *  segment awaits only its metadata, and the screen's own reads re-check
 *  on their own schedule. */
export const unstable_dynamicStaleTime = 300;

export default async function V2QuizFrontPage({ params }: QuizFrontPageProps) {
  const { quizUuid } = await params;
  return <QuizFrontScreen quizUuid={quizUuid} />;
}
