import { useTranslation } from "react-i18next"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts"
import { formatBytes, formatBytesCompact } from "@/lib/format"
import { cn } from "@/lib/utils"

export interface TrendSeriesDescriptor {
  key: string
  id: number
  label: string
  color: string
  total: number
  isOther?: boolean
}

export interface TrendTooltipEntry {
  dataKey?: string | number | ((obj: unknown) => unknown)
  name?: string | number
  value?: number | string | ReadonlyArray<number | string>
  color?: string
}

export function TrendTooltip({
  active,
  payload,
  label,
  seriesMap,
  showTotal,
}: {
  active?: boolean
  payload?: ReadonlyArray<TrendTooltipEntry>
  label?: string
  seriesMap: Map<string, TrendSeriesDescriptor>
  showTotal: boolean
}) {
  const { t } = useTranslation()
  if (!active || !payload?.length) return null

  const items = payload
    .map((entry) => {
      const key = String(entry.dataKey ?? "")
      const meta = seriesMap.get(key)
      return {
        key,
        name: meta?.label ?? String(entry.name ?? key),
        color: meta?.color ?? entry.color ?? "var(--chart-1)",
        value: Number(entry.value ?? 0),
      }
    })
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)

  const sum = items.reduce((acc, cur) => acc + cur.value, 0)

  return (
    <div className="min-w-44 max-w-64 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <div className="mb-1.5 font-medium text-foreground tabular-nums">{label}</div>
      {items.length === 0 ? (
        <div className="text-muted-foreground">{t("dashboard.trend.noTrafficInBucket")}</div>
      ) : (
        <div className="space-y-1">
          {items.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 tabular-nums">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate text-muted-foreground">{item.name}</span>
              </div>
              <span className="shrink-0 font-medium text-foreground">
                {formatBytes(item.value)}
              </span>
            </div>
          ))}
          {showTotal && items.length > 1 && (
            <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-border/70 pt-1.5 font-medium tabular-nums">
              <span className="text-muted-foreground">{t("dashboard.total")}</span>
              <span className="text-foreground">{formatBytes(sum)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function TrendChartCanvas({
  chartType,
  isCluster,
  chartData,
  seriesDescriptors,
  visibleSeries,
  seriesMap,
  hiddenKeys,
  chartLoading,
  onToggleSeries,
}: {
  chartType: "line" | "bar"
  isCluster: boolean
  chartData: Array<Record<string, unknown>>
  seriesDescriptors: TrendSeriesDescriptor[]
  visibleSeries: TrendSeriesDescriptor[]
  seriesMap: Map<string, TrendSeriesDescriptor>
  hiddenKeys: Set<string>
  chartLoading: boolean
  onToggleSeries: (key: string) => void
}) {
  return (
    <>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%" debounce={180}>
          {chartType === "bar" ? (
            <BarChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatBytesCompact(Number(v))}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={72}
              />
              <RechartsTooltip
                cursor={{ fill: "var(--muted)", fillOpacity: 0.35 }}
                content={(props) => (
                  <TrendTooltip
                    active={props.active}
                    payload={props.payload as ReadonlyArray<TrendTooltipEntry> | undefined}
                    label={String(props.payload?.[0]?.payload?.bucket ?? props.label ?? "")}
                    seriesMap={seriesMap}
                    showTotal={visibleSeries.length > 1}
                  />
                )}
              />
              {visibleSeries.map((s, idx) => {
                const isTop = idx === visibleSeries.length - 1
                return (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId="traffic"
                    fill={s.color}
                    fillOpacity={s.isOther ? 0.55 : 0.9}
                    radius={isTop ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                    maxBarSize={28}
                  />
                )
              })}
            </BarChart>
          ) : isCluster ? (
            <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="fillDown" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="fillUp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatBytesCompact(Number(v))}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={72}
              />
              <RechartsTooltip
                content={(props) => (
                  <TrendTooltip
                    active={props.active}
                    payload={props.payload as ReadonlyArray<TrendTooltipEntry> | undefined}
                    label={String(props.payload?.[0]?.payload?.bucket ?? props.label ?? "")}
                    seriesMap={seriesMap}
                    showTotal={visibleSeries.length > 1}
                  />
                )}
              />
              {visibleSeries.map((s) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  fill={s.key === "download" ? "url(#fillDown)" : "url(#fillUp)"}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatBytesCompact(Number(v))}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={72}
              />
              <RechartsTooltip
                content={(props) => (
                  <TrendTooltip
                    active={props.active}
                    payload={props.payload as ReadonlyArray<TrendTooltipEntry> | undefined}
                    label={String(props.payload?.[0]?.payload?.bucket ?? props.label ?? "")}
                    seriesMap={seriesMap}
                    showTotal={visibleSeries.length > 1}
                  />
                )}
              />
              {visibleSeries.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={s.isOther ? 1.5 : 2}
                  strokeDasharray={s.isOther ? "4 3" : undefined}
                  dot={false}
                  activeDot={{ r: 3.5, strokeWidth: 0 }}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Fixed-height footer interactive legend strip (keeps chart canvas anchored across all tabs) */}
      <div className="flex min-h-6 flex-wrap items-center gap-1.5">
        {!chartLoading &&
          seriesDescriptors.map((item) => {
            const isHidden = hiddenKeys.has(item.key)
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onToggleSeries(item.key)}
                title={`${item.label} · ${formatBytes(item.total)}`}
                className={cn(
                  "inline-flex max-w-44 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-colors",
                  isHidden
                    ? "border-border/50 bg-transparent text-muted-foreground/50 line-through"
                    : "border-border/70 bg-muted/40 text-foreground hover:bg-muted/80"
                )}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: item.color,
                    opacity: isHidden ? 0.35 : 1,
                  }}
                />
                <span className="truncate">{item.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatBytesCompact(item.total)}
                </span>
              </button>
            )
          })}
      </div>
    </>
  )
}
