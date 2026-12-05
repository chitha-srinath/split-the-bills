import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  Globe2,
  Lock,
  MessageSquareShare,
  Sparkles,
  Zap,
} from "lucide-react";

export const Route = createFileRoute("/about")({
  component: AboutPage,
});

/** Exported without route wrapper for direct test rendering. */
export function AboutPageExport() {
  return <AboutPage />;
}

function AboutPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-12 py-6">
      {/* Hero */}
      <section className="text-center space-y-4">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1.5 text-xs font-bold text-primary backdrop-blur-md">
          <Sparkles className="size-3.5" />
          The Gen Z Bill Splitting Standard
        </div>
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl lg:text-6xl text-gradient">
          Splitting bills shouldn't split friendships.
        </h1>
        <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-lg">
          Splitly was born to kill awkward math at dinner tables, messy group chat spreadsheets, and
          forgotten IOUs. Fast, transparent, and built for global squads.
        </p>
      </section>

      {/* Bento Grid */}
      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {/* Bento 1: Speed */}
        <div className="bento-card p-6 flex flex-col justify-between">
          <div className="space-y-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Zap className="size-5" />
            </span>
            <h3 className="text-lg font-bold">Instant Fair Splits</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              No spreadsheets or login walls. Calculate equal splits or custom balances in seconds
              with zero friction.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs font-semibold text-emerald-500">
            <CheckCircle2 className="size-4" /> Live reactive math
          </div>
        </div>

        {/* Bento 2: Global Currencies */}
        <div className="bento-card p-6 flex flex-col justify-between">
          <div className="space-y-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-cyan-500/10 text-cyan-500">
              <Globe2 className="size-5" />
            </span>
            <h3 className="text-lg font-bold">Multi-Currency Global</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Traveling with friends? Switch between USD ($), EUR (€), GBP (£), INR (₹), and JPY (¥)
              instantly with locale-aware precision.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs font-semibold text-cyan-500">
            <CheckCircle2 className="size-4" /> Global ISO formatting
          </div>
        </div>

        {/* Bento 3: Social Sharing */}
        <div className="bento-card p-6 flex flex-col justify-between">
          <div className="space-y-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-violet-500/10 text-violet-500">
              <MessageSquareShare className="size-5" />
            </span>
            <h3 className="text-lg font-bold">1-Tap Chat Sharing</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Export clean, structured breakdowns straight to WhatsApp, iMessage, Discord, or
              Telegram so everyone knows their share.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs font-semibold text-violet-500">
            <CheckCircle2 className="size-4" /> Formatted for squads
          </div>
        </div>

        {/* Bento 4: Privacy & Security (Spans 2 cols on lg) */}
        <div className="bento-card p-6 sm:col-span-2 flex flex-col justify-between">
          <div className="space-y-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-amber-500/10 text-amber-500">
              <Lock className="size-5" />
            </span>
            <h3 className="text-lg font-bold">Zero Financial Intrusion</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Splitly does not link to your bank accounts or ask for sensitive payment credentials.
              We calculate who owes what, and you settle via your favorite payment app (Venmo, UPI,
              Revolut, Cash App, Zelle, PayPal).
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-2 pt-2 border-t border-border/50 text-xs text-muted-foreground">
            <span className="rounded-md bg-muted px-2.5 py-1 font-mono">React 19</span>
            <span className="rounded-md bg-muted px-2.5 py-1 font-mono">Vite</span>
            <span className="rounded-md bg-muted px-2.5 py-1 font-mono">TanStack Router</span>
            <span className="rounded-md bg-muted px-2.5 py-1 font-mono">Tailwind CSS v4</span>
            <span className="rounded-md bg-muted px-2.5 py-1 font-mono">Fastify API</span>
          </div>
        </div>

        {/* Bento 5: CTA */}
        <div className="bento-card p-6 bento-glow flex flex-col justify-between">
          <div className="space-y-2">
            <h3 className="text-lg font-bold">Ready to split?</h3>
            <p className="text-sm text-muted-foreground">
              Try a live split on our homepage or create a free squad account.
            </p>
          </div>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-md transition-all hover:-translate-y-0.5 hover:bg-primary/90 hover:no-underline"
          >
            Go to Splitly <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
