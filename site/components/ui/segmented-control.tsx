"use client";

import { cn } from "@/lib/cn";

interface SegmentedControlProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

export function SegmentedControl({ label, value, options, onChange }: SegmentedControlProps) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded border border-rule bg-paper p-0.5">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-10 cursor-pointer rounded-[3px] px-3 text-sm sm:h-8 sm:px-2.5 transition-colors duration-100 motion-reduce:transition-none",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              selected ? "bg-ink text-paper" : "text-ink hover:bg-surface",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
