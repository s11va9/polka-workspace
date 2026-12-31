type Pending<Input, Output> = {
  input: Input;
  resolve: (value: Output) => void;
  reject: (error: unknown) => void;
};

export function documentBatch<Input extends { document: object }, Output>(
  run: (items: Input[]) => Promise<Output>,
  size: (item: Input) => number = () => 0,
  limit = 262144,
) {
  type Item = Pending<Input, Output>;
  const queues = new WeakMap<object, { items: Item[]; bytes: number }>();
  const execute = async (items: Item[]) => {
    try {
      const result = await run(items.map((item) => item.input));
      for (const item of items) item.resolve(result);
    } catch (error) {
      if (items.length === 1 || !(error instanceof BatchConflict)) {
        for (const item of items) item.reject(error instanceof BatchConflict ? error.cause : error);
        return;
      }
      const middle = Math.floor(items.length / 2);
      await execute(items.slice(0, middle));
      await execute(items.slice(middle));
    }
  };
  return (input: Input) =>
    new Promise<Output>((resolve, reject) => {
      const bytes = size(input);
      const current = queues.get(input.document);
      const item = { input, resolve, reject };
      if (current && current.items.length < 64 && current.bytes + bytes <= limit) {
        current.items.push(item);
        current.bytes += bytes;
        return;
      }
      const batch = { items: [item], bytes };
      queues.set(input.document, batch);
      setImmediate(() => {
        if (queues.get(input.document) === batch) queues.delete(input.document);
        void execute(batch.items);
      });
    });
}

export class BatchConflict extends Error {
  constructor(cause: unknown) {
    super("document_batch_conflict", { cause });
  }
}
