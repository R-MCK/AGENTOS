import type { HTMLAttributes, LabelHTMLAttributes } from "react"

import { cn } from "@/lib/utils"

function FieldGroup({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("field-group", className)} {...props} />
}

function Field({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("field", className)} {...props} />
}

function FieldLabel({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("field-label", className)} {...props} />
}

function FieldDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("field-description", className)} {...props} />
}

function FieldError({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("field-error", className)} role="alert" {...props} />
}

export { Field, FieldDescription, FieldError, FieldGroup, FieldLabel }
