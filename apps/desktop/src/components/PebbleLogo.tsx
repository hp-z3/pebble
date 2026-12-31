import pebbleIcon from "../assets/pebble-icon.png";

interface PebbleLogoProps {
  className?: string;
  lit?: boolean;
}

/**
 * Playful sunny lemon-to-tangerine lightbulb-spark icon.
 * Matches the native macOS Dock icon seamlessly.
 */
export function PebbleLogo({ className = "w-7 h-7", lit = false }: PebbleLogoProps) {
  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      {lit && (
        <span className="pointer-events-none absolute -inset-1.5 rounded-full bg-amber-300/45 blur-md animate-pulse" />
      )}
      <img
        src={pebbleIcon}
        alt=""
        draggable={false}
        className={`relative w-full h-full object-contain drop-shadow-[0_1px_4px_rgba(245,158,11,0.28)] transition-transform duration-300 ${
          lit ? "brightness-105 scale-[1.05] rotate-[-4deg]" : "group-hover:scale-[1.06] group-hover:rotate-[4deg]"
        }`}
      />
    </span>
  );
}
