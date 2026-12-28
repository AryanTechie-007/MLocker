import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { loadUserLibraryGraph } from "@/lib/db/library-graph-data";
import {
  filterLibraryGraph,
  type GraphNodeType,
} from "@/lib/domain/library-graph";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const ALLOWED_NODE_TYPES = [
  "media",
  "genre",
  "tag",
  "collection",
  "smart_collection",
  "franchise",
  "journal",
  "release",
] as const;

const QuerySchema = z.object({
  nodeTypes: z.string().max(200).optional(),
  mediaType: z.string().max(32).optional(),
  q: z.string().max(120).optional(),
  maxNodes: z.coerce.number().int().min(10).max(300).optional(),
});

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      nodeTypes: url.searchParams.get("nodeTypes") ?? undefined,
      mediaType: url.searchParams.get("mediaType") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      maxNodes: url.searchParams.get("maxNodes") ?? undefined,
    });
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const allowedTypes = parsed.data.nodeTypes
      ? parsed.data.nodeTypes
          .split(",")
          .map((t) => t.trim())
          .filter((t): t is GraphNodeType =>
            (ALLOWED_NODE_TYPES as readonly string[]).includes(t)
          )
      : undefined;

    const { graph } = await loadUserLibraryGraph(userId);
    const filtered =
      allowedTypes || parsed.data.mediaType || parsed.data.q || parsed.data.maxNodes
        ? filterLibraryGraph(graph, {
            allowedTypes,
            mediaType: parsed.data.mediaType ?? null,
            query: parsed.data.q ?? "",
            maxNodes: parsed.data.maxNodes ?? 120,
          })
        : { nodes: graph.nodes, edges: graph.edges };

    return NextResponse.json({
      graph: filtered,
      stats: graph.stats,
    });
  } catch (err) {
    console.error("GET /api/graph error:", err);
    return internalErrorResponse("Failed to load library graph");
  }
}
