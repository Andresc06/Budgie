'use client';

import { useState, useTransition } from 'react';
import { previewPayloadAction } from './actions';

/** Shows the exact words and numbers that would leave this computer for Gemini, without sending anything. */
export function PayloadPreview() {
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div>
        <button className="btn btn-sm" type="button" disabled={pending} onClick={() => start(async () => setText(await previewPayloadAction('')))}>
          {pending ? 'Preparing…' : text ? 'Refresh preview' : 'Preview what would be sent'}
        </button>
        {text && <button className="btn btn-sm" type="button" onClick={() => setText(null)} style={{ marginLeft: 8 }}>Hide</button>}
      </div>
      {text && (
        <>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>This is the whole message, exactly as it would be sent. Nothing was sent to anyone.</p>
          <pre style={{ margin: 0, maxHeight: 320, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{text}</pre>
        </>
      )}
    </div>
  );
}
