import { blobDriver } from "../storage/blob";
import { uploadSeedPhotos } from "./seed-photos";

// `pnpm demo:upload-seed-photos`, run once per Blob store.
async function main(): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Set BLOB_READ_WRITE_TOKEN in .env.local, copied from the project's Production environment variables in Vercel.");
  }
  const { uploaded, present } = await uploadSeedPhotos(blobDriver);
  for (const path of uploaded) console.log(`Uploaded ${path}`);
  console.log(`${uploaded.length} uploaded, ${present.length} already there`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
