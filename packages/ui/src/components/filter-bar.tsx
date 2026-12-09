"use client"

import { SearchIcon, XIcon } from "lucide-react"
import { LayoutGroup, motion } from "motion/react"
import type React from "react"
import { useId } from "react"
import { Button } from "@proply/ui/components/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@proply/ui/components/input-group"
import { cn } from "@proply/ui/lib/utils"

const TAB_SPRING = { type: "spring", stiffness: 520, damping: 42 } as const

export interface FilterTabOption {
  id: string
  label: string
  count?: number
}

export interface FilterBarProps {
  tabs?: FilterTabOption[]
  activeTab?: string
  onTabChange?: (id: string) => void
  search?: string
  onSearchChange?: (value: string) => void
  searchPlaceholder?: string
  filters?: React.ReactNode
  activeFilterCount?: number
  onClearFilters?: () => void
  trailing?: React.ReactNode
  className?: string
}

export function FilterBar({
  tabs,
  activeTab,
  onTabChange,
  search = "",
  onSearchChange,
  searchPlaceholder = "Search...",
  filters,
  activeFilterCount = 0,
  onClearFilters,
  trailing,
  className,
}: FilterBarProps): React.ReactElement {
  const groupId = useId()
  const hasActiveReset = activeFilterCount > 0 || search.trim().length > 0

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {tabs && tabs.length > 0 && onTabChange && (
        <LayoutGroup id={groupId}>
          <div
            className="flex items-center gap-1 overflow-x-auto border-b [scrollbar-width:none]"
            role="tablist"
          >
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab
              return (
                <button
                  aria-selected={isActive}
                  className={cn(
                    "relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  role="tab"
                  type="button"
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 font-medium text-[11px] leading-none tabular-nums",
                        isActive
                          ? "bg-foreground/8 text-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {tab.count}
                    </span>
                  )}
                  {isActive && (
                    <motion.span
                      className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-foreground"
                      layoutId="filter-bar-tab-indicator"
                      transition={TAB_SPRING}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {onSearchChange && (
          <InputGroup className="w-full sm:w-72">
            <InputGroupAddon align="inline-start">
              <SearchIcon className="size-4 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={searchPlaceholder}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={searchPlaceholder}
              size="sm"
              value={search}
            />
            {search.length > 0 && (
              <InputGroupAddon align="inline-end">
                <button
                  aria-label="Clear search"
                  className="flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onSearchChange("")}
                  type="button"
                >
                  <XIcon className="size-3.5" />
                </button>
              </InputGroupAddon>
            )}
          </InputGroup>
        )}

        {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}

        {hasActiveReset && onClearFilters && (
          <Button onClick={onClearFilters} size="sm" variant="ghost">
            <XIcon className="size-3.5" />
            Reset
          </Button>
        )}

        {trailing && <div className="ms-auto flex items-center gap-2">{trailing}</div>}
      </div>
    </div>
  )
}
