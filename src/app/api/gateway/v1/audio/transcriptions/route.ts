import {
  authenticate,
  db,
  errorResponse,
  finish,
  GatewayError,
  reserve,
  upstreamKey,
} from "@/lib/gateway/ledger";
import { settledReceipt } from "@/lib/gateway/market";
import { nonce, readBytes } from "@/lib/gateway/http";
import {
  audioRoute,
  maxAudioBytes,
  minutesOfAudio,
  transcribe,
  transcriptionModel,
} from "@/lib/gateway/transcription";

async function access(request: Request) {
  const client = await authenticate(request);
  const model = transcriptionModel(client.id, client.policy);
  if (!model)
    throw new GatewayError(403, "Transcription unavailable");
  return { client, model };
}

// Capability check before microphone access. No recording or wallet hold.
export async function GET(request: Request) {
  try {
    const { model } = await access(request);
    return Response.json(
      { model },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  let id: string | undefined;
  try {
    const { client, model } = await access(request);
    const key = upstreamKey(client.id);
    const requestKey = nonce(request);
    if (request.headers.get("content-type") !== "audio/wav")
      throw new GatewayError(415, "Expected audio/wav");
    const wav = await readBytes(request, maxAudioBytes);
    const minutes = minutesOfAudio(wav);
    if (!minutes) throw new GatewayError(400, "Invalid PCM recording");
    const route = await audioRoute(model, minutes);
    if (!route) throw new GatewayError(503, "No eligible speech offer");
    const hold = await reserve(client.id, client.policy, route, requestKey);
    if (!hold) throw new GatewayError(503, "Reservation unavailable");
    id = hold;
    const response = await transcribe(route, wav, key);
    const reference =
      response.headers.get("x-request-id") ??
      response.headers.get("x-si-trace-id");
    if (reference)
      await db()`UPDATE gateway_requests SET upstream_reference = ${reference} WHERE id = ${id}`;
    const result = await response.json().catch(() => null);
    const raw = response.headers.get("x-si-buyer-cost-micro");
    let cost =
      raw && /^\d+$/.test(raw) ? Number(raw) : result?.usage?.buyer_cost_micro;
    const refused = [400, 401, 402, 403, 404, 413, 415, 422, 429].includes(
      response.status,
    );
    if (!Number.isSafeInteger(cost) && !refused && reference) {
      const receipt = await settledReceipt(model, route.offer.provider_id, reference, key);
      cost = receipt?.cost;
    }
    const { charge } = await finish(
      id,
      Number.isSafeInteger(cost) && cost >= 0
        ? cost
        : refused
          ? null
          : undefined,
    );
    if (!response.ok || typeof result?.text !== "string") {
      // The marketplace's error code holds no audio or transcript.
      console.warn("Transcription refused", response.status, result?.error?.code);
      throw new GatewayError(502, "Could not transcribe recording");
    }
    return Response.json(
      {
        id,
        model,
        text: result.text,
        billing: {
          currency: "USD",
          charge_micro: charge,
          status: charge === null ? "pending" : "settled",
        },
      },
      { headers: { "Cache-Control": "no-store", "X-Coglyde-Request-Id": id } },
    );
  } catch (error) {
    return errorResponse(error, id);
  }
}
