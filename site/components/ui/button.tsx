import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export function Button({ className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-9 min-w-9 cursor-pointer items-center justify-center gap-1.5 rounded border border-rule bg-paper px-3 text-sm text-ink",
        "transition-colors duration-100 hover:bg-surface active:bg-rule",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:text-ink-hint disabled:hover:bg-paper",
        "motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}
