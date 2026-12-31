import { transaction, type PoolClient } from "@polka/db";
import { currentSequences } from "@polka/document-storage";
import { pageReaders, PAGE_READER_BATCH_LIMIT } from "@polka/identity-port";
import type { Actor } from "@polka/kernel";
import { BatchConflict, documentBatch } from "./batch.js";

type ConnectedDocument = {
  getConnections: () => { context: unknown; close: (event: { code: number; reason: string }) => void }[];
};
export type Message = { document: ConnectedDocument; id: string; actor: Actor };

type ReaderGroup = { document: object; id: string; actors: Actor[] };
type Access = Awaited<ReturnType<typeof pageReaders>>;
const readScope = {};
const checkAcrossPages = documentBatch<ReaderGroup, Map<ReaderGroup, Access>>(
  async (groups) => {
    const rights = await pageReaders(
      groups.flatMap((group) => group.actors),
      groups.flatMap((group) => group.actors.map(() => group.id)),
    );
    let offset = 0;
    const result = new Map<ReaderGroup, Access>();
    for (const group of groups) {
      result.set(group, rights.slice(offset, offset + group.actors.length));
      offset += group.actors.length;
    }
    return result;
  },
  (group) => group.actors.length,
  PAGE_READER_BATCH_LIMIT,
);

async function freshAccess(actors: Actor[], id: string, client?: PoolClient) {
  if (client) return pageReaders(actors, id, client);
  const group = { document: readScope, id, actors };
  const rights = (await checkAcrossPages(group)).get(group);
  if (!rights || rights.length !== actors.length) throw new Error("page_reader_batch_mismatch");
  return rights;
}

export async function guardRecipients(
  document: ConnectedDocument,
  id: string,
  client?: PoolClient,
  senders: Actor[] = [],
  capability: "read" | "edit_fields" = "read",
) {
  const connections = document.getConnections();
  const actors = [
    ...senders,
    ...connections.map((connection) => (connection.context as { actor: Actor }).actor),
  ];
  let readable = 0;
  let denied = false;
  try {
    for (let offset = 0; offset < actors.length; offset += PAGE_READER_BATCH_LIMIT) {
      const access = await freshAccess(actors.slice(offset, offset + PAGE_READER_BATCH_LIMIT), id, client);
      access.forEach((rights, index) => {
        const position = offset + index;
        if (position < senders.length) {
          if (!rights?.capabilities.includes(capability)) denied = true;
        } else if (rights) readable++;
        else connections[position - senders.length]!.close({ code: 1008, reason: "Access revoked" });
      });
    }
  } catch (error) {
    for (const connection of connections)
      connection.close({ code: 1011, reason: "Access check unavailable" });
    throw error;
  }
  if (denied || senders.some((actor) => actor.expiresAt <= Date.now()))
    throw new BatchConflict(new Error("Access revoked"));
  return readable;
}

export const guardMessage = documentBatch<Message, void>(async (items) => {
  const { document, id } = items[0]!;
  await guardRecipients(
    document,
    id,
    undefined,
    items.map((item) => item.actor),
  );
});

const confirmAcrossPages = documentBatch<{ id: string; actor: Actor; document: object }, Map<string, string>>(
  async (items) => {
    const ids = items.map((item) => item.id);
    return transaction(async (client) => {
      const access = await pageReaders(
        items.map((item) => item.actor),
        ids,
        client,
      );
      if (access.some((rights) => !rights)) throw new BatchConflict(new Error("Access revoked"));
      return currentSequences(client, [...new Set(ids)]);
    });
  },
);

export async function confirmSequence(item: Message) {
  const seq = (await confirmAcrossPages({ ...item, document: readScope })).get(item.id.toLowerCase());
  if (seq === undefined) throw new Error("document_sequence_missing");
  return seq;
}
