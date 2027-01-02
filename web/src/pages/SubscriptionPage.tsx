import { useQuery } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Download,
  ExternalLink,
  Link2Off,
  QrCode,
  RefreshCw,
  Server,
} from "lucide-react"
import { useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"
import { encode as encodeQR } from "uqr"
import { BrandMark } from "@/components/common/BrandMark"
import { CopyButton, EmptyState, TrafficProgress } from "@/components/common/CommonUI"
import { LanguageSwitcher, ThemeSwitcher } from "@/components/layout/AppShell"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError, api, queryKeys } from "@/lib/api"
import { daysUntil, formatBytes, formatDateTime } from "@/lib/format"
import { useTheme } from "@/lib/theme"
import type { PublicSubInfo } from "@/lib/types"
import { cn } from "@/lib/utils"

function getStatusBadge(status: PublicSubInfo["status"], t: TFunction) {
  switch (status) {
    case "disabled":
      return { label: t("users.statusDisabled"), className: "bg-muted text-muted-foreground" }
    case "expired":
      return { label: t("users.statusExpired"), className: "bg-destructive/15 text-destructive" }
    case "exhausted":
      return { label: t("users.statusExhausted"), className: "bg-destructive/15 text-destructive" }
    case "expiring":
      return { label: t("users.statusExpiring"), className: "bg-warning/15 text-warning" }
    default:
      return { label: t("users.statusActive"), className: "bg-success/15 text-success" }
  }
}

function SubQRCode({ value }: { value: string }) {
  const { size, path } = useMemo(() => {
    const qr = encodeQR(value, { border: 2 })
    const parts: string[] = []
    for (let y = 0; y < qr.data.length; y++) {
      const row = qr.data[y]
      for (let x = 0; x < row.length; x++) {
        if (row[x]) {
          parts.push(`M${x},${y}h1v1h-1z`)
        }
      }
    }
    return { size: qr.size, path: parts.join("") }
  }, [value])

  return (
    <div className="mx-auto w-fit rounded-xl border border-border bg-white p-3">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="size-52"
        role="img"
        aria-label={value}
        shapeRendering="crispEdges"
      >
        <path d={path} fill="#000000" />
      </svg>
    </div>
  )
}

function formatResetSchedule(info: PublicSubInfo, t: TFunction): string | null {
  const cycle = (info.traffic_reset_cycle || "").trim().toLowerCase()
  if (!cycle || cycle === "none") return null
  const day = info.traffic_reset_day && info.traffic_reset_day > 0 ? info.traffic_reset_day : 1
  if (cycle === "monthly") return t("subPage.resetMonthly", { day })
  if (cycle === "yearly") return t("subPage.resetYearly", { day })
  if (cycle === "weekly") return t("subPage.resetWeekly")
  if (cycle === "daily") return t("subPage.resetDaily")
  return null
}

export function SubscriptionPage() {
  const { t, i18n } = useTranslation()
  const subUrlId = useId()
  const { siteTitle } = useTheme()
  const brandTitle = siteTitle || t("meta.pageTitle")
  const location = useLocation()
  const [qrOpen, setQrOpen] = useState(false)

  const query = useQuery({
    queryKey: queryKeys.publicSub(location.pathname),
    queryFn: () => api.getPublicSub(location.pathname),
    retry: (failureCount, err) => {
      if (err instanceof ApiError && err.status === 404) return false
      return failureCount < 1
    },
  })

  const info = query.data
  const displayName = info ? info.display_name || info.username : ""
  const days = info ? daysUntil(info.expire_at) : null
  const onlineCount = info ? info.nodes.filter((n) => n.online).length : 0
  const remainingBytes =
    info && info.traffic_limit > 0 ? Math.max(0, info.traffic_limit - info.traffic_used) : null
  const isInactive = Boolean(
    info && (info.status === "disabled" || info.status === "expired" || info.status === "exhausted")
  )
  const resetText = info ? formatResetSchedule(info, t) : null
  const isNotFound = query.error instanceof ApiError && query.error.status === 404
  const clashImportURL = info
    ? `clash://install-config?url=${encodeURIComponent(info.raw_url || info.sub_url)}&name=${encodeURIComponent(`${siteTitle || "profile"}-${displayName}`)}`
    : ""

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Minimal standalone top bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BrandMark className="size-4" />
            </div>
            <span className="truncate text-base font-semibold tracking-tight">{brandTitle}</span>
            <Badge variant="secondary" className="text-xs font-normal">
              {t("subPage.badge")}
            </Badge>
          </div>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {query.isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-44 w-full rounded-xl" />
            <div className="grid gap-4 sm:grid-cols-3">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          </div>
        ) : query.isError || !info ? (
          <div className="mx-auto mt-12 max-w-md">
            <EmptyState
              icon={
                isNotFound ? (
                  <Link2Off className="size-5" />
                ) : (
                  <AlertTriangle className="size-5 text-destructive" />
                )
              }
              title={isNotFound ? t("subPage.notFoundTitle") : t("subPage.loadErrorTitle")}
              description={isNotFound ? t("subPage.notFoundDesc") : t("subPage.loadErrorDesc")}
              action={
                isNotFound ? (
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link to="/login" />}
                    nativeButton={false}
                  >
                    {t("subPage.backToLogin")}
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => query.refetch()}>
                    <RefreshCw className="mr-1.5 size-3.5" />
                    {t("common.retry")}
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Inactive warning banner */}
            {(info.status === "disabled" ||
              info.status === "expired" ||
              info.status === "exhausted") && (
              <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{t(`subPage.inactiveNotice.${info.status}`)}</span>
              </div>
            )}

            {/* Hero Summary & Quick Import Card */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <CardTitle className="text-xl tracking-tight">
                        {t("subPage.pageTitle", { username: displayName })}
                      </CardTitle>
                      {(() => {
                        const badge = getStatusBadge(info.status, t)
                        return (
                          <Badge variant="secondary" className={badge.className}>
                            {badge.label}
                          </Badge>
                        )
                      })()}
                    </div>
                    <CardDescription>{t("subPage.subtitle")}</CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor={subUrlId} className="text-xs text-muted-foreground">
                    {t("subPage.subUrlLabel")}
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id={subUrlId}
                      readOnly
                      value={info.sub_url}
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    <CopyButton
                      value={info.sub_url}
                      label={t("subPage.copyUrl")}
                      size="sm"
                      variant="outline"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isInactive ? (
                    <Button size="sm" disabled>
                      <ExternalLink className="mr-1.5 size-3.5" />
                      {t("subPage.importClient")}
                    </Button>
                  ) : (
                    <Button size="sm" render={<a href={clashImportURL} />} nativeButton={false}>
                      <ExternalLink className="mr-1.5 size-3.5" />
                      {t("subPage.importClient")}
                    </Button>
                  )}
                  {isInactive ? (
                    <Button size="sm" variant="outline" disabled>
                      <Download className="mr-1.5 size-3.5" />
                      {t("subPage.downloadYaml")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      render={<a href={info.download_url} download />}
                      nativeButton={false}
                    >
                      <Download className="mr-1.5 size-3.5" />
                      {t("subPage.downloadYaml")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isInactive}
                    onClick={() => setQrOpen(true)}
                  >
                    <QrCode className="mr-1.5 size-3.5" />
                    {t("subPage.qrCode")}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* 3 KPI Stat Cards */}
            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    {t("subPage.trafficTitle")}
                  </CardTitle>
                  <Activity className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent className="space-y-2">
                  <TrafficProgress used={info.traffic_used} limit={info.traffic_limit} />
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground tabular-nums">
                    <span>
                      {remainingBytes !== null
                        ? t("subPage.trafficRemaining", { amount: formatBytes(remainingBytes) })
                        : t("common.unlimited")}
                    </span>
                    <span>
                      {t("subPage.trafficUpload", { amount: formatBytes(info.upload_used) })} ·{" "}
                      {t("subPage.trafficDownload", { amount: formatBytes(info.download_used) })}
                    </span>
                  </div>
                  {resetText && (
                    <p className="text-xs text-muted-foreground tabular-nums">{resetText}</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    {t("subPage.expireTitle")}
                  </CardTitle>
                  <CalendarClock className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <div className="text-lg font-semibold tracking-tight tabular-nums">
                    {info.expire_at
                      ? formatDateTime(info.expire_at, i18n.language)
                      : t("common.neverExpires")}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {days === null
                      ? t("common.permanent")
                      : days <= 0
                        ? t("subPage.expiredHint")
                        : t("subPage.daysLeft", { days })}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">
                    {t("subPage.nodesTitle")}
                  </CardTitle>
                  <Server className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <div className="text-2xl font-semibold tracking-tight tabular-nums">
                    {info.nodes.length}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("subPage.nodesOnline", { online: onlineCount, total: info.nodes.length })}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Available Nodes & Protocols */}
            {info.nodes.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">
                    {t("subPage.nodeListTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-2">
                  {info.nodes.map((n, idx) => (
                    <div
                      key={`${n.name}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            n.online ? "bg-success" : "bg-muted-foreground/40"
                          )}
                          aria-hidden="true"
                        />
                        <span className="sr-only">
                          {n.online ? t("common.online") : t("common.offline")}
                        </span>
                        <span className="truncate text-sm font-medium text-foreground">
                          {n.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        {n.protocols.map((proto) => (
                          <Badge
                            key={proto}
                            variant="outline"
                            className="font-mono text-[10px] font-normal uppercase"
                          >
                            {proto}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </main>

      {info && (
        <Dialog open={qrOpen} onOpenChange={setQrOpen}>
          <DialogContent className="sm:max-w-xs">
            <DialogHeader>
              <DialogTitle>{t("subPage.qrCodeTitle")}</DialogTitle>
              <DialogDescription>{t("subPage.qrCodeDesc")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <SubQRCode value={info.sub_url} />
              <div className="flex justify-center">
                <CopyButton
                  value={info.sub_url}
                  label={t("subPage.copyUrl")}
                  size="sm"
                  variant="outline"
                />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
