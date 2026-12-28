import { useState } from 'react';
import { ExternalLink, Maximize2, MessageCircle, Minimize2, X } from 'lucide-react';

const CHAT_URL = 'https://tataspareparts.onrender.com/chat';

export function FloatingChatWidget() {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="no-print print:hidden">
      {open && (
        <div
          role="dialog"
          aria-label="PTS Chat"
          className={`fixed z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all ${
            expanded
              ? 'inset-2 sm:inset-4'
              : 'inset-x-2 top-2 bottom-2 sm:left-auto sm:top-4 sm:bottom-24 sm:right-6 sm:w-[460px] lg:w-[520px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#1e40af] text-white shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold leading-tight truncate">PTS Chat</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? 'Shrink chat window' : 'Expand chat window'}
                title={expanded ? 'Shrink' : 'Expand'}
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
              >
                {expanded ? (
                  <Minimize2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              <a
                href={CHAT_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open chat in a new tab"
                title="Open in new tab"
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setExpanded(false);
                }}
                aria-label="Close chat"
                title="Close"
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <iframe
            src={CHAT_URL}
            title="PTS Chat"
            className="flex-1 w-full min-h-0 bg-white border-0"
            allow="clipboard-write; microphone"
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close PTS Chat' : 'Open PTS Chat'}
        aria-expanded={open}
        title={open ? 'Close PTS Chat' : 'Open PTS Chat'}
        className={`fixed bottom-14 right-4 sm:bottom-8 sm:right-6 z-40 items-center justify-center w-14 h-14 rounded-full bg-[#1e40af] hover:bg-[#1e3a8a] active:scale-95 text-white shadow-lg transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#1e40af] cursor-pointer ${
          open ? 'hidden sm:inline-flex' : 'inline-flex'
        }`}
      >
        {open ? (
          <X className="w-6 h-6" aria-hidden="true" />
        ) : (
          <MessageCircle className="w-6 h-6" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
