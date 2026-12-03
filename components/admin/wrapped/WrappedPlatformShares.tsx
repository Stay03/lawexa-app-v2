'use client';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { percentText, type PlatformShares } from './wrapped-admin';

/** Shares per platform, most first, with the card formats each one used. */
export function WrappedPlatformShares({ shares }: { shares: PlatformShares }) {
  if (shares.rows.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No shares with a known platform yet.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Platform</TableHead>
              <TableHead>Card</TableHead>
              <TableHead className="text-right">Shares</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shares.rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell className="font-medium">{row.label}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {row.formats.length === 0
                    ? '—'
                    : row.formats.map((format) => `${format.label} ${format.count.toLocaleString()}`).join(', ')}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.count.toLocaleString()}
                  <span className="ml-1.5 text-xs text-muted-foreground">{percentText(row.ofKnown)}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {shares.allShares !== null && (
        <p className="text-xs text-muted-foreground">
          The platform is known for {shares.known.toLocaleString()} of the {shares.allShares.toLocaleString()} shares.
          The app began reporting it after the first shares.
        </p>
      )}
    </div>
  );
}
