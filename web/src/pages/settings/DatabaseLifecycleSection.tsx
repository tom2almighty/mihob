import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2, RotateCcw } from "lucide-react"
import { useEffect, useMemo } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { z } from "zod"
import { ErrorState } from "@/components/common/CommonUI"
import { FormSwitchCard } from "@/components/common/FormControls"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { NumberInput } from "@/components/ui/number-field"
import { Skeleton } from "@/components/ui/skeleton"
import { api, queryKeys } from "@/lib/api"
import type { SystemSettings } from "@/lib/types"

type PolicyFormValues = {
  domain_stats_enabled: boolean
  domain_stats_retention_days: number
  node_expire_delete_days: number
}

export function DatabaseLifecycleSection({
  settings,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  trafficRetentionDays,
}: {
  settings: SystemSettings | undefined
  isLoading: boolean
  isError: boolean
  errorMessage?: string
  onRetry: () => void
  trafficRetentionDays?: number
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const policySchema = useMemo(
    () =>
      z.object({
        domain_stats_enabled: z.boolean(),
        domain_stats_retention_days: z.coerce.number().int().min(1).max(365),
        node_expire_delete_days: z.coerce.number().int().min(0).max(3650),
      }),
    []
  )

  const policyForm = useForm<PolicyFormValues>({
    resolver: zodResolver(policySchema),
    defaultValues: {
      domain_stats_enabled: false,
      domain_stats_retention_days: 30,
      node_expire_delete_days: 0,
    },
  })

  useEffect(() => {
    if (!settings || policyForm.formState.isDirty) return
    policyForm.reset({
      domain_stats_enabled: Boolean(settings.domain_stats_enabled),
      domain_stats_retention_days: settings.domain_stats_retention_days ?? 30,
      node_expire_delete_days: settings.node_expire_delete_days ?? 0,
    })
  }, [settings, policyForm])

  const savePolicyMutation = useMutation({
    mutationFn: (v: PolicyFormValues) =>
      api.updateSettings({
        domain_stats_enabled: Boolean(v.domain_stats_enabled),
        domain_stats_retention_days: Math.max(1, Number(v.domain_stats_retention_days || 30)),
        node_expire_delete_days: Math.max(0, Number(v.node_expire_delete_days || 0)),
      }),
    onSuccess: (updated) => {
      policyForm.reset({
        domain_stats_enabled: Boolean(updated.domain_stats_enabled),
        domain_stats_retention_days: updated.domain_stats_retention_days ?? 30,
        node_expire_delete_days: updated.node_expire_delete_days ?? 0,
      })
      qc.setQueryData(queryKeys.settings, updated)
      qc.invalidateQueries({ queryKey: ["dashboard", "traffic-domains"] })
      toast.success(t("settings.toastSaved"))
    },
    onError: (err: Error) => toast.error(err.message),
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-foreground">
            {t("settings.lifecycleSectionTitle")}
          </h3>
          <p className="text-xs text-muted-foreground">{t("settings.lifecycleSectionDesc")}</p>
        </div>
        {trafficRetentionDays !== undefined && (
          <Badge variant="outline" className="font-mono text-xs font-normal tabular-nums">
            {t("settings.database.autoRetentionHint", {
              value:
                trafficRetentionDays > 0
                  ? t("settings.database.retentionDaysValue", {
                      days: trafficRetentionDays,
                    })
                  : t("settings.database.retentionForever"),
            })}
          </Badge>
        )}
      </div>

      {isError ? (
        <ErrorState message={errorMessage ?? ""} onRetry={onRetry} />
      ) : isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <Form {...policyForm}>
          <form
            noValidate
            onSubmit={policyForm.handleSubmit((v) => savePolicyMutation.mutate(v))}
            className="space-y-4"
          >
            <FormField
              control={policyForm.control}
              name="domain_stats_enabled"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <FormSwitchCard
                      label={t("settings.domainStatsEnabled")}
                      description={t("settings.domainStatsEnabledDesc")}
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                control={policyForm.control}
                name="node_expire_delete_days"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("settings.nodeExpireDeleteDays")}</FormLabel>
                    <FormControl>
                      <NumberInput
                        min={0}
                        max={3650}
                        step={1}
                        unit={t("settings.daysUnit")}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>{t("settings.nodeExpireDeleteDaysDesc")}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={policyForm.control}
                name="domain_stats_retention_days"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("settings.domainStatsRetentionDays")}</FormLabel>
                    <FormControl>
                      <NumberInput
                        min={1}
                        max={365}
                        step={1}
                        unit={t("settings.daysUnit")}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>{t("settings.domainStatsRetentionDaysDesc")}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div>
                {policyForm.formState.isDirty && (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {t("settings.unsavedChanges")}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                {policyForm.formState.isDirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => policyForm.reset()}
                    disabled={savePolicyMutation.isPending}
                  >
                    <RotateCcw className="mr-1.5 size-3.5" />
                    {t("settings.discardChanges")}
                  </Button>
                )}
                <Button type="submit" size="sm" disabled={savePolicyMutation.isPending}>
                  {savePolicyMutation.isPending && (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  )}
                  {t("settings.saveSettings")}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      )}
    </div>
  )
}
