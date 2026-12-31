import { createS3Storage, createClamAvScanner } from "@polka/file-storage";
import { processFile, cleanupOrphanUploads } from "@polka/file-storage/jobs";
import { processTemplateAsset, cleanupTemplateAssets } from "@polka/file-storage/template-assets";
export function fileWorker(env: NodeJS.ProcessEnv) {
  const store = createS3Storage(env),
    scanner = createClamAvScanner(env);
  return {
    close: () => store.close(),
    async process() {
      for (let i = 0; i < 5; i++) if (!(await processFile(store, scanner))) break;
      for (let i = 0; i < 5; i++) if (!(await processTemplateAsset(store, scanner))) break;
    },
    cleanup: async () => {
      await cleanupOrphanUploads(store);
      await cleanupTemplateAssets(store);
    },
  };
}
