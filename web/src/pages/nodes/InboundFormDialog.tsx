import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Loader2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { TagInput } from "@/components/common/TagInput"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, queryKeys } from "@/lib/api"
import { type Inbound, PROTOCOL_LABELS, type Protocol } from "@/lib/types"
import { InboundAdvancedTab } from "./InboundAdvancedTab"
import {
  InboundProtocolFields,
  NEEDS_CERT_ALWAYS,
  SUPPORTS_OPTIONAL_TLS,
  SUPPORTS_REALITY,
} from "./InboundProtocolFields"
import {
  buildInboundPayload,
  DEFAULT_INBOUND_VALUES,
  inboundToFormValues,
} from "./inboundFormUtils"
import { createInboundSchema, type InboundFormValues } from "./inboundSchema"

type InboundTab = "basic" | "security" | "transport" | "advanced"

export function InboundFormView({
  nodeId,
  nodeName,
  nodeOutbounds = [],
  inbound,
  onBack,
}: {
  nodeId: number
  nodeName: string
  nodeOutbounds?: string[]
  inbound: Inbound | null
  onBack: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const isEdit = Boolean(inbound)
  const [keygenLoading, setKeygenLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<InboundTab>("basic")

  const inboundSchema = useMemo(() => createInboundSchema(t), [t])

  const certsQuery = useQuery({
    queryKey: queryKeys.certificates,
    queryFn: api.listCertificates,
  })

  const allInboundsQuery = useQuery({
    queryKey: queryKeys.allInbounds,
    queryFn: ({ signal }) => api.listAllInbounds(signal),
  })

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const inb of allInboundsQuery.data ?? []) {
      for (const tg of inb.tags ?? []) {
        if (tg.trim()) set.add(tg.trim())
      }
    }
    return Array.from(set)
  }, [allInboundsQuery.data])

  const form = useForm<InboundFormValues>({
    resolver: zodResolver(inboundSchema),
    defaultValues: DEFAULT_INBOUND_VALUES,
  })

  useEffect(() => {
    setActiveTab("basic")
    form.reset(inbound ? inboundToFormValues(inbound) : DEFAULT_INBOUND_VALUES)
  }, [inbound, form])

  const generateReality = async () => {
    setKeygenLoading(true)
    try {
      const res = await api.keygen("reality")
      form.setValue("reality_private_key", res.private_key)
      form.setValue("reality_public_key", res.public_key)
      if (!form.getValues("reality_short_ids")) {
        form.setValue("reality_short_ids", res.short_id)
      }
      toast.success(t("nodes.inbound.toastRealityGenerated"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("nodes.inbound.toastKeygenFailed"))
    } finally {
      setKeygenLoading(false)
    }
  }

  const generateSSKey = async () => {
    setKeygenLoading(true)
    try {
      const is256 = (form.getValues("ss_cipher") || "").includes("256")
      const res = await api.keygen(is256 ? "ss2022_256" : "ss2022_128")
      form.setValue("ss_server_password", res.password)
      toast.success(t("nodes.inbound.toastSSGenerated"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("nodes.inbound.toastKeygenFailed"))
    } finally {
      setKeygenLoading(false)
    }
  }

  const generateSecret = async (field: "snell_psk" | "sudoku_key") => {
    setKeygenLoading(true)
    try {
      const res = await api.keygen(field)
      form.setValue(field, res.password)
      toast.success(t("nodes.inbound.toastSecretGenerated"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("nodes.inbound.toastKeygenFailed"))
    } finally {
      setKeygenLoading(false)
    }
  }

  const generateSudokuV2 = async () => {
    setKeygenLoading(true)
    try {
      const res = await api.keygen("sudoku_v2")
      form.setValue("sudoku_key", res.private_key)
      form.setValue("sudoku_server_public_key", res.public_key)
      toast.success(t("nodes.inbound.toastSudokuV2Generated"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("nodes.inbound.toastKeygenFailed"))
    } finally {
      setKeygenLoading(false)
    }
  }

  const mutation = useMutation({
    mutationFn: (v: InboundFormValues) => {
      const payload = buildInboundPayload(v)
      return isEdit && inbound
        ? api.updateInbound(inbound.id, payload)
        : api.createInbound(nodeId, payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.inbounds(nodeId) })
      qc.invalidateQueries({ queryKey: queryKeys.allInbounds })
      qc.invalidateQueries({ queryKey: queryKeys.relayRoutes })
      qc.invalidateQueries({ queryKey: queryKeys.nodes })
      qc.invalidateQueries({ queryKey: queryKeys.users })
      toast.success(isEdit ? t("nodes.inbound.toastUpdated") : t("nodes.inbound.toastCreated"))
      onBack()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const handleInvalid = (errors: Record<string, { message?: string } | undefined>) => {
    const basicFields = new Set(["name", "port", "listen", "protocol", "tag", "tags"])
    const securityFields = new Set([
      "sudoku_padding_rate",
      "sudoku_conns",
      "sudoku_version",
      "snell_version",
      "client_port",
      "client_endpoint_apis",
      "alter_id",
      "security",
    ])
    const transportFields = new Set([
      "xhttp_max_receive_buffer_per_stream",
      "naive_udp_over_tcp_version",
      "naive_insecure_concurrency",
      "naive_idle_timeout",
      "naive_tunnel_timeout",
      "up_mbps",
      "down_mbps",
      "cwnd",
      "max_idle_time",
      "mieru_tcp_idle_timeout",
      "trusttunnel_max_connections",
      "trusttunnel_min_streams",
      "trusttunnel_max_streams",
    ])
    const advancedFields = new Set(["routing_mark", "extra_server_yaml", "extra_client_yaml"])

    const keys = Object.keys(errors)
    if (keys.some((k) => basicFields.has(k))) {
      setActiveTab("basic")
    } else if (keys.some((k) => securityFields.has(k))) {
      setActiveTab("security")
    } else if (keys.some((k) => transportFields.has(k))) {
      setActiveTab("transport")
    } else if (keys.some((k) => advancedFields.has(k))) {
      setActiveTab("advanced")
    }
    const firstMsg = keys.map((k) => errors[k]?.message).find((m): m is string => Boolean(m))
    if (firstMsg) {
      toast.error(firstMsg)
    }
  }

  return (
    <>
      <DialogHeader className="shrink-0 border-b border-border px-6 pt-4 pr-20 pb-3.5">
        <div className="mb-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={onBack}
          >
            <ArrowLeft className="mr-1 size-3.5" />
            {t("nodes.inbound.backToList")}
          </Button>
        </div>
        <DialogTitle>
          {isEdit ? t("nodes.inbound.dialogEditTitle") : t("nodes.inbound.dialogAddTitle")}
        </DialogTitle>
        <DialogDescription>{t("nodes.inbound.dialogDesc")}</DialogDescription>
      </DialogHeader>

      <Form {...form}>
        <form
          id="inbound-form"
          noValidate
          onSubmit={form.handleSubmit((v) => mutation.mutate(v), handleInvalid)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as InboundTab)}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <div className="shrink-0 border-b border-border px-6 py-2.5">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="basic">{t("nodes.inbound.tabBasic")}</TabsTrigger>
                <TabsTrigger value="security">{t("nodes.inbound.tabSecurity")}</TabsTrigger>
                <TabsTrigger value="transport">{t("nodes.inbound.tabTransport")}</TabsTrigger>
                <TabsTrigger value="advanced">{t("nodes.inbound.tabAdvanced")}</TabsTrigger>
              </TabsList>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              <div className="group-data-[expanded=true]/dialog:mx-auto group-data-[expanded=true]/dialog:w-full group-data-[expanded=true]/dialog:max-w-4xl">
                <TabsContent value="basic" keepMounted className="mt-0 space-y-4">
                  <div className="grid items-start gap-4 sm:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="protocol"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("nodes.inbound.protocol")}</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={(val) => {
                              if (!val) return
                              const proto = val as Protocol
                              field.onChange(proto)
                              if (!isEdit) {
                                form.setValue("tag", PROTOCOL_LABELS[proto])
                                form.setValue("name", `${proto}-${form.getValues("port")}`)
                              }
                              if (
                                NEEDS_CERT_ALWAYS.includes(proto) ||
                                SUPPORTS_OPTIONAL_TLS.includes(proto)
                              ) {
                                form.setValue("security", "tls")
                              } else if (SUPPORTS_REALITY.includes(proto)) {
                                form.setValue("security", "reality")
                              } else {
                                form.setValue("security", "none")
                              }
                            }}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {(Object.keys(PROTOCOL_LABELS) as Protocol[]).map((p) => (
                                <SelectItem key={p} value={p}>
                                  {PROTOCOL_LABELS[p]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="port"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("nodes.inbound.port")}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min={1}
                              max={65535}
                              className="tabular-nums"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid items-start gap-4 sm:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("nodes.inbound.name")}</FormLabel>
                          <FormControl>
                            <Input placeholder="vless-443" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="tag"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("nodes.inbound.tag")}</FormLabel>
                          <FormControl>
                            <Input placeholder={t("nodes.inbound.tagPlaceholder")} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="proxy_name"
                    render={({ field }) => {
                      const tagVal = form.watch("tag")?.trim()
                      const protoVal = form.watch("protocol")
                      const defaultPreview = tagVal
                        ? `${nodeName} · ${tagVal}`
                        : `${nodeName} · ${protoVal.toUpperCase()}`
                      return (
                        <FormItem>
                          <FormLabel>{t("nodes.inbound.proxyName")}</FormLabel>
                          <FormControl>
                            <Input placeholder={defaultPreview} {...field} />
                          </FormControl>
                          <FormDescription>
                            {t("nodes.inbound.proxyNameDesc", { preview: defaultPreview })}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )
                    }}
                  />

                  <FormField
                    control={form.control}
                    name="tags"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("nodes.inbound.tags")}</FormLabel>
                        <FormControl>
                          <TagInput
                            value={field.value ?? []}
                            onChange={field.onChange}
                            suggestions={tagSuggestions}
                            placeholder={t("nodes.inbound.tagsPlaceholder")}
                          />
                        </FormControl>
                        <FormDescription>{t("nodes.inbound.tagsDesc")}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="relay_only"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
                        <div className="space-y-0.5">
                          <FormLabel>{t("nodes.inbound.relayOnly")}</FormLabel>
                          <FormDescription>{t("nodes.inbound.relayOnlyDesc")}</FormDescription>
                        </div>
                        <FormControl>
                          <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="enabled"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between rounded-md border border-border p-3">
                        <FormLabel>{t("nodes.inbound.enabled")}</FormLabel>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </TabsContent>

                <TabsContent value="security" keepMounted className="mt-0">
                  <InboundProtocolFields
                    form={form}
                    certs={certsQuery.data ?? []}
                    section="security"
                    keygenLoading={keygenLoading}
                    onGenerateReality={generateReality}
                    onGenerateSSKey={generateSSKey}
                    onGenerateSecret={generateSecret}
                    onGenerateSudokuV2={generateSudokuV2}
                  />
                </TabsContent>

                <TabsContent value="transport" keepMounted className="mt-0">
                  <InboundProtocolFields
                    form={form}
                    certs={certsQuery.data ?? []}
                    section="transport"
                    keygenLoading={keygenLoading}
                    onGenerateReality={generateReality}
                    onGenerateSSKey={generateSSKey}
                    onGenerateSecret={generateSecret}
                    onGenerateSudokuV2={generateSudokuV2}
                  />
                </TabsContent>

                <TabsContent value="advanced" keepMounted className="mt-0">
                  <InboundAdvancedTab
                    key={inbound?.id ?? "new"}
                    nodeId={nodeId}
                    nodeOutbounds={nodeOutbounds}
                    form={form}
                    buildPayload={buildInboundPayload}
                  />
                </TabsContent>
              </div>
            </div>
          </Tabs>
        </form>
      </Form>

      <DialogFooter>
        <Button variant="outline" onClick={onBack} disabled={mutation.isPending}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" form="inbound-form" disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
          {isEdit ? t("nodes.inbound.saveAndPush") : t("nodes.inbound.createAndPush")}
        </Button>
      </DialogFooter>
    </>
  )
}
