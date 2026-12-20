"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Mail, Lock, Loader2, ShieldCheck } from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import {
  SegmentedControl,
  FOCUS_EASE,
} from "@/components/ui/MotionPrimitives";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (email: string) => void;
  notify: (type: "success" | "error" | "info", msg: string) => void;
}

type AuthMode = "signin" | "signup";

export default function AuthModal({
  open,
  onClose,
  onSuccess,
  notify,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseClient();
    if (!sb) {
      notify("error", "Supabase is not configured.");
      return;
    }
    setLoading(true);
    try {
      if (mode === "signin") {
        const { data, error } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        onSuccess(data.user?.email || email.trim());
        onClose();
      } else {
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.session) {
          onSuccess(data.user?.email || email.trim());
          onClose();
        } else {
          notify("info", "Check your email to confirm your account.");
          setMode("signin");
        }
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: FOCUS_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{
            backgroundColor: "var(--scrim)",
            backdropFilter: "blur(4px)",
            WebkitBackdropFilter: "blur(4px)",
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            initial={{ scale: 0.965, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.975, opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: FOCUS_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel w-full max-w-[420px] rounded-[18px] p-6 sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2
                  id="auth-modal-title"
                  className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
                >
                  {mode === "signin" ? "Sign in" : "Create account"}
                </h2>
                <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                  Sync your company profile, product catalog, and encrypted API keys.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sign in dialog"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!isSupabaseConfigured ? (
              <div className="surface-recessed p-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Running in demo mode. Configure Supabase keys to enable account sign in and cloud sync.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex justify-start">
                  <SegmentedControl<AuthMode>
                    layoutGroup="auth-mode"
                    value={mode}
                    onChange={setMode}
                    className="w-full [&>button]:flex-1 [&>button]:justify-center"
                    options={[
                      { id: "signin", label: "Sign in" },
                      { id: "signup", label: "Create account" },
                    ]}
                  />
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <label
                      htmlFor="auth-email"
                      className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                    >
                      Work email
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="input-field h-10 w-full pl-9 pr-3 text-[13.5px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={6}
                        autoComplete={
                          mode === "signin" ? "current-password" : "new-password"
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="input-field h-10 w-full pl-9 pr-3 text-[13.5px]"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {mode === "signin" ? "Continue" : "Create account"}
                </button>

                <div className="flex items-center justify-center gap-1.5 pt-1 text-[11.5px] text-[var(--text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Protected by Supabase Auth &amp; row-level security</span>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
