/**
 * components/Home/Tracking/entry-dialog/call-block-note.tsx — The line on a phone call block
 *
 * On an iPhone Calls row, on the Activity block made from it, and on a block
 * that shares a call's minutes (`lib/phone-sync/call-blocks.ts`): says where the call came from and opens it
 * in Data → Transcripts → Phone calls, with any words heard during it.
 */
"use client"

import { openCallTranscript } from "@/lib/ambient/transcript-nav"
import { callTranscriptFocus, isCallEntry } from "@/lib/phone-sync/call-blocks"
import type { TimeEntry } from "@/lib/time-entries"

export function CallBlockNote({ entry, onOpen }: { entry: TimeEntry; onOpen?: () => void }) {
  const shares = Boolean(entry.callId) && !isCallEntry(entry)
  if (!isCallEntry(entry) && !shares) return null
  return (
    <div className="trk-section text-xs trk-call-note" data-testid="call-block-note">
      <p>
        {shares
          ? "A phone call happened during these minutes, so this block also carries the phone call pen. Its details are on the call's own row in iPhone Calls."
          : "Logged from the iPhone call history. The call's details are in Notes. Deleting or retiming this call changes its other side too."}
      </p>
      <button
        type="button"
        className="trk-entry-key"
        data-no95=""
        title="Open this call in Data → Transcripts → Phone calls"
        onClick={() => {
          onOpen?.()
          openCallTranscript(callTranscriptFocus(entry))
        }}
      >
        Open transcript
      </button>
    </div>
  )
}
