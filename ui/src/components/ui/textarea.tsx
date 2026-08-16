import type { TextareaHTMLAttributes } from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("field-control field-textarea", className)} {...props} />
}

export { Textarea }
