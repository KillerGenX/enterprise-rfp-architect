"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "emerald" | "dark" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  pill?: boolean;
}

export function TactileButton({
  variant = "outline",
  size = "md",
  pill = false,
  className,
  children,
  disabled,
  ...rest
}: TactileButtonProps) {
  const variants = {
    emerald:
      "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs border border-emerald-700/20 dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-zinc-950 font-semibold",
    dark: "bg-zinc-900 hover:bg-zinc-800 text-white shadow-xs dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 font-semibold",
    outline:
      "bg-white hover:bg-zinc-50 text-zinc-800 border border-zinc-200 dark:bg-[#1C1C1C] dark:hover:bg-[#242424] dark:text-zinc-200 dark:border-[#2E2E2E] font-medium",
    ghost:
      "bg-transparent hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:hover:bg-[#242424] dark:text-zinc-400 dark:hover:text-zinc-100 font-medium",
    danger:
      "bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 dark:text-rose-300 dark:border-rose-900 font-medium",
  };
  const sizes = {
    sm: "px-3 py-1.5 text-xs gap-1.5",
    md: "px-4 py-2 text-xs gap-2",
    lg: "px-5 py-2.5 text-sm gap-2",
  };

  return (
    <motion.button
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.12 }}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed select-none",
        pill ? "rounded-full" : "rounded-lg",
        variants[variant],
        sizes[size],
        className
      )}
      {...(rest as React.ComponentProps<typeof motion.button>)}
    >
      {children}
    </motion.button>
  );
}

export function BentoCard({
  className,
  interactive = false,
  children,
  onClick,
}: {
  className?: string;
  interactive?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <motion.div
      whileHover={interactive ? { y: -3, transition: { duration: 0.16 } } : undefined}
      onClick={onClick}
      className={cn(
        "rounded-2xl border border-zinc-200/90 dark:border-[#2A2A2A] bg-white dark:bg-[#1C1C1C] shadow-[0_1px_3px_rgba(0,0,0,0.03)]",
        interactive &&
          "cursor-pointer hover:border-emerald-500/50 dark:hover:border-emerald-500/50 hover:shadow-[0_8px_24px_rgba(16,185,129,0.08)] transition-shadow",
        className
      )}
    >
      {children}
    </motion.div>
  );
}

export function PillTabs<T extends string>({
  tabs,
  active,
  onChange,
  layoutGroup = "pill-tabs",
}: {
  tabs: { id: T; label: string; count?: number; icon?: React.ReactNode }[];
  active: T;
  onChange: (id: T) => void;
  layoutGroup?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-zinc-100/90 dark:bg-[#1C1C1C] p-1 border border-zinc-200/70 dark:border-[#2A2A2A] overflow-x-auto max-w-full">
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={cn(
              "relative inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
              isActive
                ? "text-white dark:text-zinc-950"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutGroup}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-emerald-400 shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {tab.icon}
              {tab.label}
              {tab.count !== undefined && (
                <span
                  className={cn(
                    "ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-mono",
                    isActive
                      ? "bg-white/20 dark:bg-black/20"
                      : "bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                  )}
                >
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function DisclosureRow({
  badge,
  badgeTone = "neutral",
  title,
  subtitle,
  rightMeta,
  children,
}: {
  badge?: string;
  badgeTone?: "emerald" | "amber" | "rose" | "neutral";
  title: string;
  subtitle?: string;
  rightMeta?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    amber: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    rose: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
    neutral: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
  };

  return (
    <div className="border-b border-zinc-100 dark:border-[#262626] last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-zinc-50/80 dark:hover:bg-[#222222] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          {badge && (
            <span
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold font-mono",
                tones[badgeTone]
              )}
            >
              {badge}
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {title}
            </div>
            {subtitle && (
              <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {rightMeta}
          <ChevronDown
            className={cn(
              "h-4 w-4 text-zinc-400 transition-transform duration-200",
              open && "rotate-180 text-emerald-600 dark:text-emerald-400"
            )}
          />
        </div>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-4 pt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 bg-zinc-50/50 dark:bg-[#161616]">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
