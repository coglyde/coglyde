import { discover, marketplaceOrigin } from "./market";
import type { Policy } from "./policy";

// A deployment can opt in one dedicated wallet without modifying the JSON
// policy that defines its chat pricing, monthly tiers and credit grants.
export function transcriptionModel(client: string, policy: Policy): Policy["transcription"] {
  if (!process.env["GATEWAY_BUYER_KEY_" + client]) return undefined;
  const setting = process.env["GATEWAY_TRANSCRIPTION_" + client];
  if (setting === undefined) return policy.transcription;
  return setting === "venice-whisper-1" ? setting : undefined;
}

// The caller supplies canonical mono 16 kHz signed PCM, without metadata.
// Counting samples bounds the cost without trusting a client-provided duration.
export const maxAudioBytes = 44 + 120 * 32000;
export function minutesOfAudio(wav: Buffer) {
  const n = wav.length;
  if (
    n <= 44 ||
    n > maxAudioBytes ||
    n % 2 ||
    wav.toString("latin1", 0, 4) !== "RIFF" ||
    wav.readUInt32LE(4) !== n - 8 ||
    wav.toString("latin1", 8, 16) !== "WAVEfmt " ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt32LE(24) !== 16000 ||
    wav.readUInt32LE(28) !== 32000 ||
    wav.readUInt16LE(32) !== 2 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString("latin1", 36, 40) !== "data" ||
    wav.readUInt32LE(40) !== n - 44
  )
    return 0;
  return Math.ceil((n - 44) / (32000 * 60));
}

export type AudioRoute = {
  model: NonNullable<Policy["transcription"]>;
  minutes: number;
  offer: { provider_id: "venice" };
  listPrice: null;
  estimatedMicro: number;
};

const isPrice = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) > 0;

export async function audioRoute(
  model: AudioRoute["model"],
  minutes: number,
): Promise<AudioRoute | null> {
  const market = await discover("/api/markets/" + model);
  if (market?.model !== model || !Array.isArray(market.offers)) return null;
  const perMinute: number[] = market.offers
    .filter(
      (offer: Record<string, unknown> | null) =>
        offer?.provider_id === "venice" &&
        offer.available === true &&
        offer.healthy === true &&
        offer.trusted === true &&
        offer.media_unit === "minute" &&
        isPrice(offer.media_unit_price) &&
        isPrice(offer.direct_media_unit_price),
    )
    // Prices move between this quote and the request, so hold the list price.
    // The charge is the actual cost, and the client's request cap bounds both.
    .map((offer: { media_unit_price: number; direct_media_unit_price: number }) =>
      Math.max(offer.media_unit_price, offer.direct_media_unit_price),
    );
  if (!perMinute.length) return null;
  return {
    model,
    minutes,
    offer: { provider_id: "venice" },
    listPrice: null,
    estimatedMicro: Math.min(...perMinute) * minutes,
  };
}

export function transcribe(
  route: AudioRoute,
  wav: Uint8Array<ArrayBuffer>,
  key: string,
) {
  const form = new FormData();
  form.set("model", route.model);
  form.set("response_format", "json");
  form.set("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
  return fetch(marketplaceOrigin() + "/v1/audio/transcriptions", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: "Bearer " + key },
    body: form,
  });
}
