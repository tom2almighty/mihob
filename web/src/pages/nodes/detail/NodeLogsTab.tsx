import { Copy, Download, Pause, Play, RefreshCw, Search, Trash2, Unplug, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { EmptyState } from "@/components/common/CommonUI"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { api, getStoredToken, handleUnauthorizedResponse } from "@/lib/api"
import type { Node, NodeLogEvent } from "@/lib/types"
import { cn } from "@/lib/utils"

const MAX_LOG_LINES = 1000
const MAX_AUTO_RETRIES = 3

type StreamStatus = "idle" | "connecting" | "connected" | "disconnected" | "error"
type LogEntry = NodeLogEvent & { _id: number }

function levelClass(level: string): string {
  switch (level.toLowerCase()) {
    case "error":
      return "text-destructive"
    case "warning":
    case "warn":
      return "text-warning"
    case "debug":
      return "text-muted-foreground"
    default:
      return "text-primary"
  }
}

function formatLogTime(iso: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString(undefined, { hour12: false })
}

function formatLogsText(entries: LogEntry[]): string {
  return entries
    .map((item) => `${formatLogTime(item.time)} [${item.level.toUpperCase()}] ${item.payload}`)
    .join("\n")
}

export function NodeLogsTab({ node, active }: { node: Node; active: boolean }) {
  const { t } = useTranslation()
  const [level, setLevel] = useState<"debug" | "info" | "warning" | "error">("info")
  const [paused, setPaused] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<StreamStatus>("idle")
  const [reconnectSeq, setReconnectSeq] = useState(0)
  const [entriesWithId, setEntriesWithId] = useState<LogEntry[]>([])
  const [bufferedCount, setBufferedCount] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nextIdRef = useRef(1)
  const pausedRef = useRef(paused)
  const pendingBufferRef = useRef<LogEntry[]>([])

  pausedRef.current = paused

  useEffect(() => {
    void node.id
    setEntriesWithId([])
    pendingBufferRef.current = []
    setBufferedCount(0)
    setPaused(false)
    setAutoScroll(true)
  }, [node.id])

  useEffect(() => {
    void reconnectSeq
    if (!active || !node.online) {
      setStatus("idle")
      return
    }

    const controller = new AbortController()
    let retryTimer: number | null = null
    let retries = 0

    const connect = async () => {
      if (controller.signal.aborted) return
      const sentToken = getStoredToken()
      setStatus("connecting")
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
      let shouldRetry = false
      let hitUnauthorized = false

      try {
        const res = await fetch(api.getNodeLogsStreamUrl(node.id, level), {
          headers: sentToken ? { Authorization: `Bearer ${sentToken}` } : undefined,
          signal: controller.signal,
        })
        if (res.status === 401) {
          hitUnauthorized = true
          handleUnauthorizedResponse(sentToken)
          return
        }
        if (!res.ok || !res.body) {
          if (!controller.signal.aborted) {
            setStatus("error")
            shouldRetry = true
          }
          return
        }
        retries = 0
        setStatus("connected")
        reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""

        while (!controller.signal.aborted) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const parts = buffer.split("\n\n")
          buffer = parts.pop() ?? ""
          const batch: LogEntry[] = []
          for (const block of parts) {
            for (const line of block.split("\n")) {
              if (!line.startsWith("data:")) continue
              const jsonText = line.slice(5).trim()
              if (!jsonText) continue
              try {
                const ev = JSON.parse(jsonText) as NodeLogEvent
                batch.push({ ...ev, _id: nextIdRef.current++ })
              } catch {
                // ignore malformed SSE line
              }
            }
          }
          if (batch.length > 0) {
            if (pausedRef.current) {
              const merged = [...pendingBufferRef.current, ...batch]
              pendingBufferRef.current =
                merged.length > MAX_LOG_LINES ? merged.slice(merged.length - MAX_LOG_LINES) : merged
              setBufferedCount(pendingBufferRef.current.length)
            } else {
              setEntriesWithId((prev) => {
                const merged = [...prev, ...batch]
                return merged.length > MAX_LOG_LINES
                  ? merged.slice(merged.length - MAX_LOG_LINES)
                  : merged
              })
            }
          }
        }
        if (!controller.signal.aborted) {
          setStatus("disconnected")
          shouldRetry = true
        }
      } catch {
        if (!controller.signal.aborted) {
          setStatus("error")
          shouldRetry = true
        }
      } finally {
        if (reader) {
          void reader.cancel().catch(() => {})
        }
      }

      if (
        shouldRetry &&
        !hitUnauthorized &&
        !controller.signal.aborted &&
        retries < MAX_AUTO_RETRIES
      ) {
        const delayMs = 2000 * 2 ** retries
        retries++
        retryTimer = window.setTimeout(() => {
          void connect()
        }, delayMs)
      }
    }

    void connect()
    return () => {
      controller.abort()
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer)
      }
    }
  }, [active, node.id, node.online, level, reconnectSeq])

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      if (prev) {
        const flushed = pendingBufferRef.current
        pendingBufferRef.current = []
        setBufferedCount(0)
        if (flushed.length > 0) {
          setEntriesWithId((cur) => {
            const merged = [...cur, ...flushed]
            return merged.length > MAX_LOG_LINES
              ? merged.slice(merged.length - MAX_LOG_LINES)
              : merged
          })
        }
      }
      return !prev
    })
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return entriesWithId
    return entriesWithId.filter(
      (item) => item.payload.toLowerCase().includes(q) || item.level.toLowerCase().includes(q)
    )
  }, [entriesWithId, search])

  const lastEntryId = filtered.length > 0 ? filtered[filtered.length - 1]._id : 0
  useEffect(() => {
    if (!autoScroll || paused || !scrollRef.current || lastEntryId === 0) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [lastEntryId, autoScroll, paused])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distanceFromBottom <= 40
    if (nearBottom !== autoScroll) {
      setAutoScroll(nearBottom)
    }
  }

  const handleCopyLogs = async () => {
    const text = formatLogsText(filtered)
    if (!text) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement("textarea")
        ta.value = text
        ta.setAttribute("readonly", "")
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        document.body.appendChild(ta)
        ta.select()
        document.execCommand("copy")
        ta.remove()
      }
      toast.success(t("common.copySuccess"))
    } catch {
      toast.error(t("common.copyError"))
    }
  }

  const handleDownloadLogs = () => {
    const text = formatLogsText(filtered)
    if (!text) return
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${node.name || `node-${node.id}`}-${level}.log`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleClear = () => {
    setEntriesWithId([])
    pendingBufferRef.current = []
    setBufferedCount(0)
  }

  if (!node.online) {
    return (
      <EmptyState
        icon={<Unplug className="size-5" />}
        title={t("nodeDetail.offlineTitle")}
        description={t("nodeDetail.offlineDesc")}
      />
    )
  }

  const badgeLabel = paused
    ? bufferedCount > 0
      ? t("nodeDetail.logs.statusPausedBuffered", { count: bufferedCount })
      : t("nodeDetail.logs.statusPaused")
    : status === "connected"
      ? t("nodeDetail.logs.statusConnected")
      : status === "connecting"
        ? t("nodeDetail.logs.statusConnecting")
        : status === "error"
          ? t("nodeDetail.logs.statusError")
          : t("nodeDetail.logs.statusDisconnected")

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={level}
            onValueChange={(v) => setLevel((v as "debug" | "info" | "warning" | "error") || "info")}
          >
            <SelectTrigger size="sm" className="w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="debug">debug</SelectItem>
              <SelectItem value="info">info</SelectItem>
              <SelectItem value="warning">warning</SelectItem>
              <SelectItem value="error">error</SelectItem>
            </SelectContent>
          </Select>

          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("nodeDetail.logs.searchPlaceholder")}
              className="h-8 pr-8 pl-8 text-xs"
            />
            {search && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute top-1/2 right-1 size-6 -translate-y-1/2 text-muted-foreground"
                onClick={() => setSearch("")}
                aria-label={t("common.clearSearch")}
              >
                <X className="size-3" />
              </Button>
            )}
          </div>

          <Badge
            variant={status === "connected" && !paused ? "secondary" : "outline"}
            className={cn(
              "text-xs tabular-nums",
              status === "connected" && !paused && "bg-success/15 text-success",
              (status === "error" || status === "disconnected") &&
                !paused &&
                "border-destructive/40 text-destructive"
            )}
          >
            {badgeLabel}
          </Badge>

          {(status === "error" || status === "disconnected") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReconnectSeq((n) => n + 1)}
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              {t("nodeDetail.logs.reconnect")}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Switch size="sm" checked={autoScroll} onCheckedChange={setAutoScroll} />
            <span>{t("nodeDetail.logs.autoScroll")}</span>
          </label>
          <Button type="button" variant="outline" size="sm" onClick={togglePause}>
            {paused ? <Play className="mr-1.5 size-3.5" /> : <Pause className="mr-1.5 size-3.5" />}
            {paused ? t("nodeDetail.logs.resume") : t("nodeDetail.logs.pause")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filtered.length === 0}
            onClick={() => void handleCopyLogs()}
          >
            <Copy className="mr-1.5 size-3.5" />
            {t("common.copy")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filtered.length === 0}
            onClick={handleDownloadLogs}
          >
            <Download className="mr-1.5 size-3.5" />
            {t("nodeDetail.logs.download")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={entriesWithId.length === 0 && bufferedCount === 0}
            onClick={handleClear}
          >
            <Trash2 className="mr-1.5 size-3.5" />
            {t("nodeDetail.logs.clear")}
          </Button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-[min(560px,62vh)] overflow-y-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs/relaxed"
      >
        {filtered.length === 0 ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            {status === "connected" ? t("nodeDetail.logs.waiting") : t("nodeDetail.logs.empty")}
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((item) => (
              <div
                key={item._id}
                className="flex items-start gap-2 break-all rounded px-1.5 py-0.5 hover:bg-muted/60"
              >
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatLogTime(item.time)}
                </span>
                <span
                  className={cn("w-14 shrink-0 font-semibold uppercase", levelClass(item.level))}
                >
                  {item.level}
                </span>
                <span className="min-w-0 flex-1 text-foreground">{item.payload}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
