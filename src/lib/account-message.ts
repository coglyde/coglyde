// Keep the whole multipart request below the default Vercel function limit.
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 4_000_000;
export const MAX_MESSAGE = 8000;
export const MAX_SUBJECT = 120;
export const FILE_TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", avif: "image/avif", pdf: "application/pdf",
};
export const FILE_ACCEPT = Object.keys(FILE_TYPES).map((ext) => "." + ext).join(",");
export const FILE_HINT = "Up to 5 photos or PDFs, 4 MB total. For larger files, paste a sharing link.";
export const SIZE_ERROR = "Files exceed 4 MB in total. Remove a file or paste a sharing link.";

export function fileType(filename: string) {
  const ext = filename.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  return ext && Object.hasOwn(FILE_TYPES, ext) ? FILE_TYPES[ext as keyof typeof FILE_TYPES] : null;
}

export function attachmentError(files: File[]) {
  if (files.length > MAX_FILES) return "Attach up to 5 files.";
  if (files.some((file) => !file.size)) return "One of the files is empty.";
  if (files.some((file) => !fileType(file.name))) return "Choose a JPG, PNG, WebP, HEIC, HEIF, AVIF or PDF file.";
  if (files.reduce((total, file) => total + file.size, 0) > MAX_FILE_BYTES) return SIZE_ERROR;
  return null;
}
