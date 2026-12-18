import { put } from "@vercel/blob";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * Saves an uploaded photo and returns its public URL: Vercel Blob when
 * BLOB_READ_WRITE_TOKEN is set, otherwise public/uploads in development.
 */
export async function savePhoto(file: File, folder: string): Promise<string> {
  const ext = TYPES[file.type];
  if (!ext) throw new Error("Photos need to be JPG, PNG, or WebP.");
  if (file.size > 4 * 1024 * 1024) throw new Error("That photo is too big. Try one under 4 MB.");
  const name = `${folder}/${randomUUID()}.${ext}`;

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blob = await put(name, file, { access: "public", contentType: file.type });
    return blob.url;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Photo storage isn't set up yet (BLOB_READ_WRITE_TOKEN is missing).");
  }
  const dest = path.join(process.cwd(), "public", "uploads", name);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(await file.arrayBuffer()));
  return `/uploads/${name}`;
}

/** Reads a photo input from a form: a new file, the "remove" box, or neither (keep the current one). */
export async function photoFromForm(form: FormData, name: string, folder: string, current: string | null): Promise<string | null> {
  if (form.get(`${name}__remove`) === "on") return null;
  const file = form.get(name);
  if (file instanceof File && file.size > 0) return savePhoto(file, folder);
  return current;
}
