import type { ChatImage } from "@riocomposer/sdk";

// Providers downscale anything larger anyway; sending less keeps IPC, session
// files and token usage small.
const MAX_SIDE = 2000;
const MAX_BYTES = 3.5 * 1024 * 1024;

export const IMAGE_TOKEN = /\[Image #(\d+)\]/g;
export const IMAGE_TOKEN_AT_END = /\[Image #\d+\]$/;

export const imageToken = (id: number) => `[Image #${id}]`;

export const imageFiles = (data: DataTransfer | null): File[] =>
  Array.from(data?.files ?? []).filter((file) =>
    file.type.startsWith("image/"),
  );

export const toDataUrl = (image: ChatImage) =>
  `data:${image.mimeType};base64,${image.data}`;

export const readImage = async (file: Blob): Promise<ChatImage> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_BYTES && isSupported(file.type)) {
    bitmap.close();
    return { data: await toBase64(file), mimeType: file.type };
  }
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob = await canvas.convertToBlob({ type: "image/png" });
  if (blob.size > MAX_BYTES) {
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  }
  return { data: await toBase64(blob), mimeType: blob.type };
};

const isSupported = (mimeType: string) =>
  ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mimeType);

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
