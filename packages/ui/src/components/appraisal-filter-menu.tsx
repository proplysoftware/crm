"use client"

import type React from "react"
import type { AppraisalOption } from "@proply/ui/components/appraisal-option-select"
import { Button } from "@proply/ui/components/button"
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@proply/ui/components/menu"

const ALL_VALUE = "__all__"

export interface AppraisalFilterMenuProps<T extends string> {
  label: string
  allLabel: string
  value: T | null
  options: ReadonlyArray<AppraisalOption<T>>
  onValueChange: (value: T | null) => void
  icon?: React.ReactNode
}

export function AppraisalFilterMenu<T extends string>({
  label,
  allLabel,
  value,
  options,
  onValueChange,
  icon,
}: AppraisalFilterMenuProps<T>): React.ReactElement {
  const selected = options.find((option) => option.value === value) ?? null
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant={selected ? "secondary" : "outline"} />}>
        {icon}
        {selected ? selected.label : allLabel}
      </MenuTrigger>
      <MenuPopup align="start" className="max-h-80 w-60 overflow-y-auto">
        <MenuGroup>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          <MenuRadioGroup
            onValueChange={(next) => {
              const match = options.find((option) => option.value === next)
              onValueChange(match ? match.value : null)
            }}
            value={selected ? selected.value : ALL_VALUE}
          >
            <MenuRadioItem value={ALL_VALUE}>{allLabel}</MenuRadioItem>
            {options.map((option) => (
              <MenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  )
}
