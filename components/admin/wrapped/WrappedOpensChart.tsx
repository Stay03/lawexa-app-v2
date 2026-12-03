'use client';

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { dayLabel, type DayOpens } from './wrapped-admin';

const chartConfig = {
  opens: { label: 'First opens', color: 'var(--chart-1)' },
} satisfies ChartConfig;

/** First opens per Lagos day, every day from the first open to the last. */
export function WrappedOpensChart({ days }: { days: DayOpens[] }) {
  if (days.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No opens recorded yet.</p>;
  }

  return (
    <ChartContainer config={chartConfig} className="h-[240px] w-full">
      <BarChart data={days} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={16}
          tickFormatter={(value) => dayLabel(String(value))}
        />
        <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} width={40} />
        <ChartTooltip
          content={
            <ChartTooltipContent labelFormatter={(_value, payload) => dayLabel(String(payload?.[0]?.payload?.date ?? _value))} />
          }
        />
        <Bar dataKey="opens" fill="var(--color-opens)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
