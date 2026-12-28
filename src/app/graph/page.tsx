"use client";

import { PageHeader } from "@/components/ui/PageHeader";
import LibraryGraphView from "@/components/LibraryGraphView";

export default function GraphPage() {
  return (
    <div className="page-shell">
      <PageHeader
        title="Library Graph"
        subtitle="Interconnected knowledge graph linking your titles, franchises, collections, genres, tags, journal notes, sessions, and upcoming releases — powering MLocker's local AI GraphRAG."
      />
      <LibraryGraphView />
    </div>
  );
}
