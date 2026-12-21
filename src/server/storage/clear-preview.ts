import { blobDriver } from "./blob";
import { clearPreviewFiles, PREVIEW_PREFIX } from "./preview";

// `pnpm storage:clear-preview`, run by hand against the shared Blob store.
async function main(): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Set BLOB_READ_WRITE_TOKEN in .env.local, copied from the project's Production environment variables in Vercel.");
  }
  const deleted = await clearPreviewFiles(blobDriver);
  console.log(`Deleted ${deleted} file${deleted === 1 ? "" : "s"} under ${PREVIEW_PREFIX}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
