'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Download, Loader2, RotateCw, Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { TemplateDeleteDialog } from '@/components/admin/templates/TemplateDeleteDialog';
import { TemplateStatusBadge } from '@/components/admin/templates/TemplatesTable';
import {
  approveBlocker,
  blanksIn,
  blanksLabel,
  changedFields,
  fieldsOf,
  OTHER_NAMES,
  otherNamesErrors,
  otherNamesOf,
  otherNamesProblems,
  previewSegments,
  templateTitle,
  type TemplateFields,
} from '@/components/admin/templates/template-model';
import { useCountries } from '@/lib/hooks/useAdminCases';
import { extractApiError } from '@/lib/utils/api-error';
import {
  useAdminTemplate,
  useAdminTemplateFacets,
  useDownloadTemplateSource,
  useTemplateAction,
  useUpdateTemplate,
} from '@/lib/hooks/useAdminTemplates';
import { useBreadcrumbStore } from '@/lib/stores/breadcrumbStore';
import type { AdminTemplateDetail } from '@/types/admin-templates';
import { TemplateDocument } from '@/v2/features/private-items/TemplateDocument';

const NO_COUNTRY = '_none';

/**
 * Review a draft, or edit a live template (Stay's go 4 November 2026, thread
 * 2b658111): the blanked text, editable, beside the labels Lawexa suggested,
 * editable, then "Approve, make live" or Delete. A file Lawexa could not read
 * says why, with Try again. The text is plain text (Backend): a blank is
 * capitals in square brackets, [PARTY A]; the admin adds one by typing it and
 * removes one by writing over it, and the list beside the text shows them.
 */
export default function AdminTemplateReviewPage({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = use(params);
  const template = useAdminTemplate(uuid);

  // The breadcrumb names the template, not its id.
  const { setOverride, clearOverride } = useBreadcrumbStore();
  const title = template.data ? templateTitle(template.data) : null;
  useEffect(() => {
    if (title) setOverride(uuid, title);
    return () => clearOverride(uuid);
  }, [title, uuid, setOverride, clearOverride]);

  if (template.isPending) return <ReviewSkeleton />;
  if (template.isError || !template.data) {
    return (
      <div className="space-y-4">
        <BackLink />
        <div className="rounded-lg border py-12 text-center text-muted-foreground">
          This template did not load. It may have been deleted.{' '}
          <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => void template.refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  // Keyed on the status, so a retry or a finished reading starts the form from the server's copy. A save
  // keeps the form (its fields then match what was saved), so "Approve, make live" can save and approve in one go.
  return <TemplateReview key={`${template.data.uuid}:${template.data.status}`} detail={template.data} />;
}

function TemplateReview({ detail }: { detail: AdminTemplateDetail }) {
  const router = useRouter();
  const saved = useMemo(() => fieldsOf(detail), [detail]);
  const originalSegments = useMemo(() => [{ type: 'text' as const, text: detail.original_text ?? '' }], [detail.original_text]);
  const [fields, setFields] = useState<TemplateFields>(saved);
  const [deleting, setDeleting] = useState(false);
  const facets = useAdminTemplateFacets();
  const countries = useCountries({ per_page: 300, sort: 'name', order: 'asc' });
  const update = useUpdateTemplate(detail.uuid);
  const approve = useTemplateAction(detail.uuid, 'approve');
  const unpublish = useTemplateAction(detail.uuid, 'unpublish');
  const retry = useTemplateAction(detail.uuid, 'retry');
  const download = useDownloadTemplateSource();

  const changes = changedFields(saved, fields);
  const dirty = Object.keys(changes).length > 0;
  const processing = detail.status === 'processing';
  const live = detail.status === 'live';
  const blocker = approveBlocker(detail.status, fields);
  const blanks = blanksIn(fields.text);
  const busy = update.isPending || approve.isPending || unpublish.isPending || retry.isPending;
  // The other names' problems stop every save, so the server is never sent a list it refuses.
  const otherNames = otherNamesOf(fields.other_names);
  const namesProblems = otherNamesProblems(otherNames);
  const namesRefused = update.error ? otherNamesErrors(extractApiError(update.error).errors) : [];
  const namesInvalid = namesProblems.length > 0;
  const set = <K extends keyof TemplateFields>(key: K, value: TemplateFields[K]) => setFields((current) => ({ ...current, [key]: value }));

  // Approve saves the edits first, so what goes live is what the admin sees.
  const makeLive = async () => {
    if (dirty) await update.mutateAsync(changes);
    approve.mutate();
  };

  const countryList = countries.data?.data ?? [];

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{templateTitle(detail)}</h1>
            <TemplateStatusBadge status={detail.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {detail.source ? `From ${detail.source.original_name}` : 'Drafted in chat'}
            {detail.uploaded_by ? `, ${detail.source ? 'uploaded' : 'sent'} by ${detail.uploaded_by.name}` : ''}
            {detail.reviewed_by && detail.reviewed_at
              ? ` · made live by ${detail.reviewed_by.name} on ${new Date(detail.reviewed_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* A template drafted in chat has no original file. */}
          {detail.source ? (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={download.isPending}
              onClick={() => download.mutate({ uuid: detail.uuid, name: templateTitle(detail) })}
            >
              <Download aria-hidden className="size-4" />
              Original file
            </Button>
          ) : null}
          <Button variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive" onClick={() => setDeleting(true)}>
            <Trash2 aria-hidden className="size-4" />
            Delete
          </Button>
        </div>
      </div>

      {detail.status === 'failed' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-400">
          <span>{detail.error || 'Lawexa could not read this file.'}</span>
          {/* A template drafted in chat has no file to read again (Backend refuses it, 409). */}
          {detail.source ? (
            <Button size="sm" variant="outline" className="gap-1.5" disabled={retry.isPending} onClick={() => retry.mutate()}>
              <RotateCw aria-hidden className="size-4" />
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      {processing ? (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/50 dark:text-blue-400">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          Lawexa is reading this file, blanking out names, dates and amounts and suggesting its labels. This usually takes under a minute.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* The text: the blanked template, editable, and what was read from the file. */}
        <Tabs defaultValue="template" className="min-w-0">
          <TabsList>
            <TabsTrigger value="template">Template</TabsTrigger>
            <TabsTrigger value="original">Original text</TabsTrigger>
          </TabsList>
          <TabsContent value="template" className="space-y-2">
            <Label htmlFor="template-text" className="sr-only">
              Template text
            </Label>
            <Textarea
              id="template-text"
              value={fields.text}
              onChange={(event) => set('text', event.target.value)}
              disabled={processing}
              className="min-h-[520px] font-sans text-sm leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">
              A blank is capitals in square brackets, like [PARTY A] or [DATE]. Type one to add it; write over one to remove it. The preview shows how the template reads.
            </p>
          </TabsContent>
          <TabsContent value="original">
            {/* What was read, drawn as the template is (its layout), with no blanks marked. */}
            {detail.original_text ? (
              <TemplateDocument segments={originalSegments} className="max-h-[560px] overflow-y-auto" />
            ) : (
              <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">Nothing was read from this file.</p>
            )}
          </TabsContent>
        </Tabs>

        {/* The labels Lawexa suggested, and the blanks in the text. */}
        <div className="space-y-5">
          <div className="space-y-4 rounded-lg border p-4">
            <p className="text-sm font-medium">Labels</p>
            <div className="space-y-1.5">
              <Label htmlFor="template-name">Name</Label>
              <Input id="template-name" value={fields.name} onChange={(event) => set('name', event.target.value)} disabled={processing} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-other-names">Other names</Label>
              <Textarea
                id="template-other-names"
                value={fields.other_names}
                onChange={(event) => {
                  set('other_names', event.target.value);
                  // A refusal was for the names as they were; editing them clears it.
                  if (namesRefused.length > 0) update.reset();
                }}
                disabled={processing}
                rows={3}
                placeholder={'FTSA\nFixed term agreement'}
                aria-describedby="template-other-names-help"
                aria-invalid={namesInvalid || namesRefused.length > 0}
                className="min-h-20 text-sm"
              />
              <p id="template-other-names-help" className="text-xs text-muted-foreground">
                One a line: short forms and other titles people search for. {otherNames.length} of {OTHER_NAMES.max}.
              </p>
              {[...new Set([...namesProblems, ...namesRefused])].map((problem) => (
                <p key={problem} role="alert" className="text-xs text-destructive">
                  {problem}
                </p>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-area">Practice area</Label>
              <Input
                id="template-area"
                list="template-area-options"
                value={fields.practice_area}
                onChange={(event) => set('practice_area', event.target.value)}
                disabled={processing}
              />
              <datalist id="template-area-options">
                {(facets.data?.practice_areas ?? []).map((area) => (
                  <option key={area} value={area} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-type">Document type</Label>
              <Input
                id="template-type"
                list="template-type-options"
                value={fields.document_type}
                onChange={(event) => set('document_type', event.target.value)}
                disabled={processing}
              />
              <datalist id="template-type-options">
                {(facets.data?.document_types ?? []).map((type) => (
                  <option key={type} value={type} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-country">Country</Label>
              <Select
                value={fields.country_id === null ? NO_COUNTRY : String(fields.country_id)}
                onValueChange={(value) => set('country_id', value === NO_COUNTRY ? null : Number(value))}
                disabled={processing}
              >
                <SelectTrigger id="template-country">
                  <SelectValue placeholder="Country" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_COUNTRY}>No country</SelectItem>
                  {/* The saved country stays a choice before the list has loaded. */}
                  {detail.country && !countryList.some((country) => country.id === detail.country?.id) ? (
                    <SelectItem value={String(detail.country.id)}>{detail.country.name}</SelectItem>
                  ) : null}
                  {countryList.map((country) => (
                    <SelectItem key={country.id} value={String(country.id)}>
                      {country.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border p-4">
            <p className="text-sm font-medium">{blanksLabel(blanks.length)}</p>
            {blanks.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {blanks.map((blank) => (
                  <li key={blank} className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs text-foreground">
                    {blank}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Lawexa found nothing to blank out. Add blanks in the text if the template needs them.</p>
            )}
          </div>

          <div className="space-y-2">
            {live ? (
              <>
                <Button className="w-full" disabled={!dirty || busy || namesInvalid} onClick={() => update.mutate(changes)}>
                  {update.isPending ? <Loader2 aria-hidden className="mr-2 size-4 animate-spin motion-reduce:animate-none" /> : null}
                  Save changes
                </Button>
                <Button variant="outline" className="w-full gap-1.5" disabled={busy} onClick={() => unpublish.mutate()}>
                  <Undo2 aria-hidden className="size-4" />
                  Make it a draft again
                </Button>
                <p className="text-xs text-muted-foreground">This template is live: Lawexa uses it when it drafts. Saved changes apply at once.</p>
              </>
            ) : (
              <>
                <Button className="w-full gap-1.5" disabled={blocker !== null || busy || namesInvalid} onClick={() => void makeLive()}>
                  {approve.isPending ? <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <CheckCircle2 aria-hidden className="size-4" />}
                  Approve, make live
                </Button>
                <Button variant="outline" className="w-full" disabled={!dirty || busy || processing || namesInvalid} onClick={() => update.mutate(changes)}>
                  Save as draft
                </Button>
                {blocker ? <p className="text-xs text-muted-foreground">{blocker}</p> : null}
                {!blocker && detail.status === 'draft' && detail.source ? (
                  <Button variant="ghost" size="sm" className="w-full gap-1.5 text-muted-foreground" disabled={busy} onClick={() => retry.mutate()}>
                    <RotateCw aria-hidden className="size-4" />
                    Read the file again
                  </Button>
                ) : null}
              </>
            )}
          </div>

          <TemplatePreview text={fields.text} />
        </div>
      </div>

      <TemplateDeleteDialog
        template={deleting ? { uuid: detail.uuid, name: templateTitle(detail), live } : null}
        onOpenChange={(open) => {
          if (!open) setDeleting(false);
        }}
        onDeleted={() => router.push('/admin/templates')}
      />
    </div>
  );
}

/**
 * The first lines of the text as the template will read, its layout drawn and
 * its blanks marked, so a missed or wrong blank stands out (the same page the
 * person's own templates use, TemplateDocument).
 */
function TemplatePreview({ text }: { text: string }) {
  const head = text.slice(0, 1200);
  const segments = useMemo(() => previewSegments(head), [head]);
  if (!head.trim()) return null;
  return (
    <div className="space-y-2 rounded-lg border p-4">
      <p className="text-sm font-medium">Preview</p>
      <TemplateDocument segments={segments} compact className="max-h-60 overflow-y-auto" />
      {text.length > head.length ? <p className="text-xs text-muted-foreground">…</p> : null}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/admin/templates" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden className="size-4" />
      Templates
    </Link>
  );
}

function ReviewSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-8 w-72" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[520px] w-full" />
        <Skeleton className="h-[360px] w-full" />
      </div>
    </div>
  );
}
