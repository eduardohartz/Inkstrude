export function InkstrudeLogo({ className = "" }: { className?: string }) {
    return (
        <svg
            viewBox="0 0 32 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={className}
        >
            {/* Pen nib body */}
            <path
                d="M22 4L28 10L16 26L8 28L10 20L22 4Z"
                fill="oklch(0.25 0.05 145)"
                stroke="oklch(0.65 0.18 145)"
                strokeWidth="1.5"
                strokeLinejoin="round"
            />
            {/* Nib tip */}
            <path
                d="M8 28L10 20L14 24L8 28Z"
                fill="oklch(0.65 0.18 145)"
            />
            {/* Nib slit */}
            <line
                x1="11"
                y1="23"
                x2="19"
                y2="11"
                stroke="oklch(0.45 0.10 145)"
                strokeWidth="1"
                strokeLinecap="round"
            />
            {/* Ink dot at tip */}
            <circle
                cx="8"
                cy="28"
                r="1.5"
                fill="oklch(0.85 0.05 145)"
            />
            {/* Vector path trace — a flowing bezier curve drawn by the pen */}
            <path
                d="M7 29Q3 25 5 20Q7 15 4 12"
                stroke="oklch(0.65 0.18 145)"
                strokeWidth="1.2"
                strokeLinecap="round"
                fill="none"
                strokeDasharray="2 2"
            />
        </svg>
    )
}
