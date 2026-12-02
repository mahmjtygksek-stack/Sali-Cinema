/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from "react";
import { Keyboard, ArrowLeftRight, CornerDownLeft, Bookmark, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export const KeyboardNavigationGuide: React.FC = () => {
  const [isVisible, setIsVisible] = useState(true);

  // Auto-hide after 15 seconds to keep the screen ultra-clean
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(false);
    }, 8000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          id="keyboard-guide"
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 50, opacity: 0 }}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-black/35 border border-white/5 px-4 py-2 rounded-full shadow-xl flex items-center gap-3 text-[9px] text-white/45 backdrop-blur-sm"
        >
          <div className="flex items-center gap-1.5 border-r border-white/5 pr-3">
            <Keyboard size={13} className="text-emerald-400 animate-pulse" />
            <span className="font-bold text-white/70 font-sans tracking-wide">Sinema Modu Aktif</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="bg-white/5 text-white px-1 py-0.5 rounded border border-white/10 font-mono text-[9px]">↑↓←→</span>
              <span>Gezinme</span>
            </span>

            <span className="flex items-center gap-1">
              <span className="bg-white/5 text-white px-1 py-0.5 rounded border border-white/10 font-mono text-[9px]">Enter</span>
              <span>Detaylar</span>
            </span>

            <span className="flex items-center gap-1">
              <span className="bg-white/5 text-white px-1 py-0.5 rounded border border-white/10 font-mono text-[9px]">ESC</span>
              <span>Geri Dön</span>
            </span>

            <span className="flex items-center gap-1">
              <span className="bg-white/5 text-white px-1 py-0.5 rounded border border-white/10 font-mono text-[9px]">W</span>
              <span>Listeme Ekle</span>
            </span>
          </div>

          <button
            onClick={() => setIsVisible(false)}
            className="text-white/30 hover:text-white transition-colors pl-2 cursor-pointer"
            aria-label="Kapat"
          >
            <X size={12} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
