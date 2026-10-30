import type { JSX } from "solid-js"
import { BrandLockup } from "@openbots/ui/brand"
import "./welcome-screen.css"

export interface WelcomeScreenProps {
  onSelectAction: (starterPrompt: string) => void
}

export function WelcomeScreen(props: WelcomeScreenProps): JSX.Element {
  const cards = [
    {
      title: "Ask a Question",
      description: "Get help with code, architecture, or debugging.",
      prompt: "How do I implement ",
      tone: "blue",
      icon: (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
        </svg>
      ),
    },
    {
      title: "Analyze Code",
      description: "Review, explain, or improve existing code.",
      prompt: "Explain and improve this code:\n\n",
      tone: "purple",
      icon: (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2Z" />
          <path d="m10 13-2 2 2 2" />
          <path d="m14 17 2-2-2-2" />
        </svg>
      ),
    },
    {
      title: "Run Commands",
      description: "Use approved terminal tools with project context.",
      prompt: "Run project build and test commands: ",
      tone: "green",
      icon: (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m4 17 6-6-6-6" />
          <path d="M12 19h8" />
        </svg>
      ),
    },
    {
      title: "Work with Files",
      description: "Search and analyze files across authorized project folders.",
      prompt: "Search and inspect project files for: ",
      tone: "amber",
      icon: (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 8 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        </svg>
      ),
    },
  ]

  return (
    <div
      data-component="welcome-screen"
      class="mx-auto flex w-full max-w-[900px] select-none flex-col items-center justify-center px-4 py-6"
    >
      <div class="mb-7 flex flex-col items-center text-center">
        <div class="mb-4 flex items-center justify-center">
          <BrandLockup variant="icon" imageClass="size-14 drop-shadow-xs" />
        </div>
        <h2 class="mb-1.5 text-[26px] leading-8 font-bold tracking-tight text-text-strong">
          Welcome to OpenBots
        </h2>
        <p class="mb-1 text-[13px] leading-5 font-medium text-text-muted">
          Your AI coding assistant for real projects.
        </p>
        <p class="max-w-[460px] text-[12px] leading-[18px] text-text-muted">
          Ask a question, analyze code, run commands, or work with your project files.
        </p>
      </div>

      <div class="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {cards.map((card) => (
          <button
            type="button"
            data-tone={card.tone}
            onClick={() => props.onSelectAction(card.prompt)}
            class="welcome-card group focus-visible:outline-2 focus-visible:outline-border-focus"
          >
            <span class="welcome-card__icon">{card.icon}</span>
            <span class="welcome-card__title">{card.title}</span>
            <span class="welcome-card__desc">{card.description}</span>
            <span class="welcome-card__arrow" aria-hidden="true">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
