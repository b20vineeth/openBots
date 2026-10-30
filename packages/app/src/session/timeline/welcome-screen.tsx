import type { JSX } from "solid-js"
import { BrandLockup } from "@openbots/ui/brand"

export interface WelcomeScreenProps {
  onSelectAction: (starterPrompt: string) => void
}

export function WelcomeScreen(props: WelcomeScreenProps): JSX.Element {
  const cards = [
    {
      title: "Ask a Question",
      description: "Get help with code, architecture, or debugging.",
      prompt: "How do I implement ",
      containerClass:
        "bg-blue-50/70 dark:bg-blue-950/20 border-blue-200/60 dark:border-blue-900/40 hover:bg-blue-100/70 dark:hover:bg-blue-900/30 hover:border-blue-300 dark:hover:border-blue-800/60",
      iconClass:
        "bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/50",
      icon: (
        <svg class="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
          />
        </svg>
      ),
    },
    {
      title: "Analyze Code",
      description: "Review, explain, or improve existing code.",
      prompt: "Explain and improve this code:\n\n",
      containerClass:
        "bg-purple-50/70 dark:bg-purple-950/20 border-purple-200/60 dark:border-purple-900/40 hover:bg-purple-100/70 dark:hover:bg-purple-900/30 hover:border-purple-300 dark:hover:border-purple-800/60",
      iconClass:
        "bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 border border-purple-200/80 dark:border-purple-800/50",
      icon: (
        <svg class="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
        </svg>
      ),
    },
    {
      title: "Run Commands",
      description: "Use approved terminal tools with project context.",
      prompt: "Run project build and test commands: ",
      containerClass:
        "bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/60 dark:border-emerald-900/40 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/30 hover:border-emerald-300 dark:hover:border-emerald-800/60",
      iconClass:
        "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/50",
      icon: (
        <svg class="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      ),
    },
    {
      title: "Work with Files",
      description: "Search and analyze files across authorized project folders.",
      prompt: "Search and inspect project files for: ",
      containerClass:
        "bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/60 dark:border-amber-900/40 hover:bg-amber-100/70 dark:hover:bg-amber-900/30 hover:border-amber-300 dark:hover:border-amber-800/60",
      iconClass:
        "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/50",
      icon: (
        <svg class="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
          />
        </svg>
      ),
    },
  ]

  return (
    <div
      data-component="welcome-screen"
      class="flex flex-col items-center justify-center px-4 py-6 max-w-[800px] mx-auto select-none"
    >
      {/* Brand Hero - Clean and Integrated without dark bordered wrapper */}
      <div class="flex flex-col items-center text-center mb-6">
        <div class="mb-3 flex items-center justify-center">
          <BrandLockup variant="icon" imageClass="size-11 drop-shadow-xs" />
        </div>
        <h2 class="text-xl font-bold tracking-tight text-text-strong mb-1">
          Welcome to OpenBots
        </h2>
        <p class="text-xs sm:text-sm text-text-muted max-w-[420px] leading-relaxed">
          Your AI coding assistant for real projects. Ask a question, analyze code, or work with your project files.
        </p>
      </div>

      {/* 4 Quick Action Cards - Pastel tinted, compact, crisp colorful icons */}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-[700px]">
        {cards.map((card) => (
          <button
            type="button"
            onClick={() => props.onSelectAction(card.prompt)}
            class={`group flex items-start gap-3 p-3 rounded-xl border transition-all duration-150 text-left cursor-pointer shadow-xs focus-visible:outline-2 focus-visible:outline-border-focus ${card.containerClass}`}
          >
            <div class={`p-2 rounded-lg shrink-0 transition-transform duration-150 group-hover:scale-105 ${card.iconClass}`}>
              {card.icon}
            </div>
            <div class="flex flex-col min-w-0 flex-1">
              <span class="text-[13px] font-semibold text-text-strong group-hover:text-accent transition-colors leading-tight mb-0.5">
                {card.title}
              </span>
              <span class="text-xs text-text-muted leading-snug line-clamp-1">
                {card.description}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}
