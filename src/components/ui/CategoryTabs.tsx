"use client";

import React from "react";

export interface CategoryTabItem<T extends string = string> {
  type: T;
  label: string;
  count?: number;
}

interface CategoryTabsProps<T extends string = string> {
  tabs: CategoryTabItem<T>[];
  activeType: T;
  onChange: (type: T) => void;
  ariaLabel?: string;
}

export function CategoryTabs<T extends string = string>({
  tabs,
  activeType,
  onChange,
  ariaLabel = "Media categories",
}: CategoryTabsProps<T>) {
  return (
    <nav className="category-tabs" aria-label={ariaLabel}>
      {tabs.map((tab) => {
        const isSelected = activeType === tab.type;
        return (
          <button
            key={tab.type}
            type="button"
            onClick={() => onChange(tab.type)}
            className="category-tab"
            data-active={isSelected ? "true" : "false"}
            aria-pressed={isSelected}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" && (
              <span className="category-tab-count">{tab.count}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
