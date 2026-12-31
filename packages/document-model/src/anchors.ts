import * as Y from "yjs";
import {
  initProseMirrorDoc,
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
} from "@tiptap/y-tiptap";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { documentJSON, documentSchema, legacyProbe } from "./index.js";

// Only the server derives the block identity and offsets from its authorized durable document.
// The browser submits relative positions, never trusted block IDs, offsets or signatures.
export type DocumentAnchor = {
  schemaVersion: "2";
  start: Uint8Array;
  end: Uint8Array;
  blockId: string;
  fromOffset: number;
  toOffset: number;
};
export type ResolvedAnchor =
  { state: "anchored"; from: number; to: number; text: string } | { state: "orphaned" };
export function documentAnchorContext(document: Y.Doc) {
  documentJSON(document, legacyProbe(document));
  const fragment = document.getXmlFragment("default");
  const { doc, mapping } = initProseMirrorDoc(fragment, documentSchema);
  return { document, fragment, doc, mapping };
}
export type AnchorContext = ReturnType<typeof documentAnchorContext>;
const orphaned: ResolvedAnchor = { state: "orphaned" };
function range(context: AnchorContext, from: number, to: number, expectedBlock?: string) {
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to <= from ||
    to > context.doc.content.size ||
    to - from > 5000
  )
    return null;
  const start = context.doc.resolve(from),
    end = context.doc.resolve(to);
  if (!start.sameParent(end) || !start.parent.isTextblock || !start.parent.attrs.blockId) return null;
  const blockId = String(start.parent.attrs.blockId).toLowerCase();
  if (expectedBlock && blockId !== expectedBlock.toLowerCase()) return null;
  const text = context.doc.textBetween(from, to, "\n", "\ufffc");
  if (!text) return null;
  return {
    node: start.parent,
    blockId,
    fromOffset: start.parentOffset,
    toOffset: end.parentOffset,
    from,
    to,
    text,
  };
}
function relativeRange(context: AnchorContext, start: Uint8Array, end: Uint8Array, blockId?: string) {
  if (start.byteLength > 256 || end.byteLength > 256) return null;
  try {
    const from = relativePositionToAbsolutePosition(
      context.document,
      context.fragment,
      Y.decodeRelativePosition(start),
      context.mapping,
    );
    const to = relativePositionToAbsolutePosition(
      context.document,
      context.fragment,
      Y.decodeRelativePosition(end),
      context.mapping,
    );
    return from === null || to === null ? null : range(context, from, to, blockId);
  } catch {
    return null;
  }
}
export function captureDocumentAnchor(context: AnchorContext, from: number, to: number): DocumentAnchor {
  const selected = range(context, from, to);
  if (!selected) throw new Error("document_anchor_range");
  const boundary = (position: number, association: number) => {
    const relative = absolutePositionToRelativePosition(position, context.fragment, context.mapping);
    const absolute = Y.createAbsolutePositionFromRelativePosition(relative, context.document);
    if (!absolute) throw new Error("document_anchor_range");
    return Y.createRelativePositionFromTypeIndex(absolute.type, absolute.index, association);
  };
  const start = boundary(from, 0);
  const end = boundary(to, -1);
  return {
    schemaVersion: "2",
    start: Y.encodeRelativePosition(start),
    end: Y.encodeRelativePosition(end),
    blockId: selected.blockId,
    fromOffset: selected.fromOffset,
    toOffset: selected.toOffset,
  };
}
export function captureRelativeDocumentAnchor(context: AnchorContext, start: Uint8Array, end: Uint8Array) {
  const selected = relativeRange(context, start, end);
  if (!selected) throw new Error("document_anchor_range");
  return captureDocumentAnchor(context, selected.from, selected.to);
}
export function resolveDocumentAnchor(context: AnchorContext, anchor: DocumentAnchor): ResolvedAnchor {
  const selected = relativeRange(context, anchor.start, anchor.end, anchor.blockId);
  return selected
    ? { state: "anchored", from: selected.from, to: selected.to, text: selected.text }
    : orphaned;
}
// The before context must refer to an unchanged pre-update Y.Doc (one shared clone per update).
// Call atomically with EVERY durable content update. Tombstoned/orphaned threads are not passed
// here: later undo/restore must never silently resurrect a deleted selection.
export function reconcileDocumentAnchor(
  before: AnchorContext,
  after: AnchorContext,
  anchor: DocumentAnchor,
): DocumentAnchor | null {
  const old = relativeRange(before, anchor.start, anchor.end, anchor.blockId);
  if (!old) return null;
  const current = relativeRange(after, anchor.start, anchor.end, anchor.blockId);
  if (current) return captureDocumentAnchor(after, current.from, current.to);
  // Moving a ProseMirror block can recreate its Y.XmlElement. Its stable ID and exactly equal
  // content establish identity. This is NOT a search for similar text elsewhere in the page.
  let moved: { node: ProseMirrorNode; pos: number } | null = null;
  after.doc.descendants((node, pos) => {
    if (node.isTextblock && String(node.attrs.blockId).toLowerCase() === old.blockId) moved = { node, pos };
  });
  const target = moved as { node: ProseMirrorNode; pos: number } | null;
  if (!target || !target.node.content.eq(old.node.content)) return null;
  return captureDocumentAnchor(after, target.pos + 1 + old.fromOffset, target.pos + 1 + old.toOffset);
}
