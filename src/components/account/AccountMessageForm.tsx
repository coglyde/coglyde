"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, Paperclip, X } from "lucide-react";
import {
  attachmentError, FILE_ACCEPT, FILE_HINT, MAX_MESSAGE, MAX_SUBJECT, SIZE_ERROR,
} from "@/lib/account-message";
import type { ClientSite } from "@/lib/client-site";

type Props = {
  kind: "update" | "support";
  site: ClientSite;
  clientId?: string;
  senderEmail: string;
};

const inputStyle = "w-full rounded-xl border border-white/20 bg-white/[0.04] px-4 py-3 text-base text-white outline-none placeholder:text-white/50 focus:border-white/60 focus:ring-1 focus:ring-white/30";
const fallback = "We couldn’t send your message. Try again or email info@coglyde.com.";

export function AccountMessageForm({ kind, site, clientId, senderEmail }: Props) {
  const update = kind === "update";
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const requestId = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = status === "sending";

  // Keep one idempotency key through network retries of the same draft.
  function changed() {
    requestId.current = "";
    setError("");
  }

  function attach(selected: File[]) {
    const next = [...files, ...selected];
    const problem = attachmentError(next);
    if (problem) {
      setError(problem);
      return;
    }
    changed();
    setFiles(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !message.trim() || (!update && !subject.trim())) return;
    setStatus("sending");
    setError("");
    try {
      requestId.current ||= crypto.randomUUID();
      const data = new FormData();
      data.set("requestId", requestId.current);
      data.set("kind", kind);
      if (clientId) data.set("clientId", clientId);
      if (!update) data.set("subject", subject);
      data.set("message", message);
      for (const file of files) data.append("files", file);
      const response = await fetch("/api/contact", { method: "POST", body: data });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        setError(response.status === 413 ? SIZE_ERROR : result?.error || fallback);
        setStatus("idle");
        return;
      }
      changed();
      setMessage("");
      setSubject("");
      setFiles([]);
      setStatus("sent");
    } catch {
      setError(fallback);
      setStatus("idle");
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h2 className="text-2xl font-semibold text-white">{update ? "Website updates" : "Support"}</h2>
        <p className="text-white/70 [overflow-wrap:anywhere]">
          {update
            ? <>Send our team the changes you’d like for {site.url ? site.name : "your website"}.</>
            : <>Send us a question or email <a className="underline underline-offset-4" href="mailto:info@coglyde.com">info@coglyde.com</a>.</>}
        </p>
      </header>

      {status === "sent" ? (
        <div role="status" className="space-y-3 rounded-xl border border-white/15 p-5">
          <p className="flex items-center gap-2 font-medium text-white">
            <Check className="size-5 text-green-400" aria-hidden="true" />
            {update ? "Update request sent" : "Message sent"}
          </p>
          <p className="text-sm text-white/70 [overflow-wrap:anywhere]">
            We’ll follow up by email at {senderEmail}.
          </p>
          <button type="button" className="py-2 text-sm underline underline-offset-4" onClick={() => setStatus("idle")}>
            {update ? "Request another update" : "Send another message"}
          </button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={sending} className="min-w-0 space-y-5">
            {!update && (
              <label className="block space-y-2">
                <span className="text-sm font-medium text-white">Subject</span>
                <input className={inputStyle} required maxLength={MAX_SUBJECT} value={subject}
                  onChange={(e) => { changed(); setSubject(e.target.value); }} />
              </label>
            )}
            <label className="block space-y-2">
              <span className="text-sm font-medium text-white">{update ? "What should we change?" : "Message"}</span>
              <textarea
                required rows={6} maxLength={MAX_MESSAGE} value={message}
                onChange={(e) => { changed(); setMessage(e.target.value); }}
                placeholder={update ? "Include the page link, the new wording and any dates we should know." : "How can we help?"}
                className={`${inputStyle} block resize-y`}
              />
            </label>

            <div className="space-y-2">
              <input type="file" hidden ref={fileInput} multiple accept={FILE_ACCEPT}
                onChange={(e) => { attach(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              <button type="button" onClick={() => fileInput.current?.click()} aria-describedby="file-hint"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 px-4 text-sm font-medium text-white hover:bg-white/10">
                <Paperclip aria-hidden="true" className="size-4" /> Attach files
              </button>
              <p className="text-sm text-white/60" id="file-hint">{FILE_HINT}</p>
              {files.length > 0 && (
                <ul className="divide-y divide-white/10">
                  {files.map((file, index) => (
                    <li key={index} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{file.name}</span>
                      <span className="text-white/60">{Math.ceil(file.size / 1000)} KB</span>
                      <button type="button" aria-label={`Remove ${file.name}`}
                        onClick={() => { changed(); setFiles(files.filter((_, i) => i !== index)); }}
                        className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/10">
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-5">
              <p className="min-w-0 text-sm text-white/65 [overflow-wrap:anywhere]">
                {clientId ? "Sending as admin" : "Reply to"} · {senderEmail}
              </p>
              <button type="submit" disabled={sending || !message.trim() || (!update && !subject.trim())}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-black hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
                {sending ? "Sending…" : update ? "Send request" : "Send message"}
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {!update && <p className="text-sm text-white/60">Vancouver, BC · Monday to Friday, 9 am to 6 pm Pacific</p>}
    </div>
  );
}
