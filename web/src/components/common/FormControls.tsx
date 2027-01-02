import { ChevronDown, ChevronRight, Eye, EyeOff } from "lucide-react"
import { type ComponentProps, type ReactNode, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

export function FormSwitchCard({
  id,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
  className,
}: {
  id?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean | "true" | "false"
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
}) {
  const generatedId = useId()
  const switchId = id ?? generatedId

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2.5",
        className
      )}
    >
      <label
        htmlFor={switchId}
        className={cn("min-w-0 flex-1 space-y-0.5", !disabled && "cursor-pointer")}
      >
        <div className="text-xs font-medium text-foreground">{label}</div>
        {description && <p className="text-xs/relaxed text-muted-foreground">{description}</p>}
      </label>
      <Switch
        id={switchId}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

export function PasswordInput({ className, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(false)

  return (
    <div className="relative">
      <Input type={visible ? "text" : "password"} className={cn("pr-9", className)} {...props} />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-1/2 right-1 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? t("common.hidePassword") : t("common.showPassword")}
      >
        {visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </Button>
    </div>
  )
}

export function CollapsibleSection({
  title,
  badge,
  defaultOpen = false,
  children,
  className,
}: {
  title: string
  badge?: string
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className={cn("rounded-md border border-border bg-background/60", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-1.5">
          {open ? (
            <ChevronDown className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" />
          )}
          <span>{title}</span>
        </span>
        {badge && <span className="font-mono text-xs text-muted-foreground">{badge}</span>}
      </button>
      {open && <div className="space-y-3 border-t border-border p-3">{children}</div>}
    </div>
  )
}
