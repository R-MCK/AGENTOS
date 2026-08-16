import { forwardRef, type InputHTMLAttributes } from "react"

import { cn } from "@/lib/utils"

const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn("field-control", className)} {...props} />
})
Input.displayName = "Input"

export { Input }
