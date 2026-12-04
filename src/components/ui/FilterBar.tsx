import React from "react";

interface FilterBarProps {
  primary: React.ReactNode;
  secondary?: React.ReactNode;
}

export function FilterBar({ primary, secondary }: FilterBarProps) {
  return (
    <div className="filter-toolbar">
      <div className="filter-toolbar-primary">{primary}</div>
      {secondary && <div className="filter-toolbar-secondary">{secondary}</div>}
    </div>
  );
}
