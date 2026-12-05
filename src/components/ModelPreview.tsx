function ModelPreview() {
  return (
    <svg
      viewBox="0 0 560 460"
      role="img"
      aria-labelledby="model-title model-description"
      className="h-auto w-full"
    >
      <title id="model-title">Concept illustration of a mounting block</title>
      <desc id="model-description">
        A lime-green box with a circular opening, illustrated in perspective
        against a dark design grid. Dimension guides show a width of 50
        millimeters and a height of 20 millimeters. This is a concept illustration.
      </desc>
      <defs>
        <radialGradient id="model-glow">
          <stop stopColor="#36543a" stopOpacity="0.75" />
          <stop offset="1" stopColor="#17221c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="model-top" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#e5ffb6" />
          <stop offset="1" stopColor="#c8f17b" />
        </linearGradient>
        <linearGradient id="model-left" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#b0d76d" />
          <stop offset="1" stopColor="#87af48" />
        </linearGradient>
        <linearGradient id="model-right" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#98c359" />
          <stop offset="1" stopColor="#587f32" />
        </linearGradient>
        <clipPath id="model-hole">
          <ellipse cx="280" cy="186" rx="68" ry="38" />
        </clipPath>
      </defs>

      <rect width="560" height="460" fill="#17221c" />
      <ellipse cx="280" cy="200" rx="270" ry="220" fill="url(#model-glow)" />
      <g fill="none" stroke="#60816b" strokeWidth="0.6" opacity="0.28">
        <path d="M -70 300 L 280 98 L 630 300 M -70 344 L 280 142 L 630 344 M -70 388 L 280 186 L 630 388 M -70 432 L 280 230 L 630 432 M -70 476 L 280 274 L 630 476 M -70 520 L 280 318 L 630 520" />
        <path d="M 14 49 L 630 405 M -24 71 L 592 427 M -62 93 L 554 449 M -100 115 L 516 471 M -138 137 L 478 493 M -176 159 L 440 515" />
        <path d="M 546 49 L -70 405 M 584 71 L -32 427 M 622 93 L 6 449 M 660 115 L 44 471 M 698 137 L 82 493 M 736 159 L 120 515" />
      </g>
      <ellipse cx="280" cy="354" rx="170" ry="38" fill="#0c150f" opacity="0.65" />

      <g transform="translate(0 -15)">
        <path d="M 105 186 L 280 287 L 280 398 L 105 297 Z" fill="url(#model-left)" stroke="#a8d46d" strokeWidth="1.1" />
        <path d="M 280 287 L 455 186 L 455 297 L 280 398 Z" fill="url(#model-right)" stroke="#86b050" strokeWidth="1.1" />
        <path d="M 105 186 L 280 85 L 455 186 L 280 287 Z" fill="url(#model-top)" stroke="#e4ffb7" strokeWidth="1.1" />
        <path d="M 105 187 L 280 288 L 455 187 M 280 288 V 397" fill="none" stroke="#dcffab" strokeWidth="1.2" opacity="0.75" />

        <ellipse cx="280" cy="186" rx="68" ry="38" fill="#435d2c" />
        <g clipPath="url(#model-hole)">
          <path d="M 212 186 L 212 230 L 348 230 L 348 186" fill="#739746" />
          <ellipse cx="280" cy="222" rx="68" ry="38" fill="#1a2c1a" />
        </g>
        <ellipse cx="280" cy="186" rx="68" ry="38" fill="none" stroke="#9cc566" strokeWidth="1.5" />
        <path d="M 217 200 A 68 38 0 0 0 343 200" fill="none" stroke="#e3fab4" strokeWidth="1.8" />

        <g fill="none" stroke="#b5c4af" strokeWidth="1" opacity="0.65">
          <path d="M 93 318 L 93 347 M 268 418 L 268 447 M 93 337 L 268 438" />
          <path d="M 88 329 L 98 345 M 263 430 L 273 446" />
          <path d="M 469 179 L 493 165 M 469 294 L 493 280 M 486 169 L 486 284" />
          <path d="M 480 172 L 492 166 M 480 287 L 492 281" />
        </g>
        <g fontFamily="ui-monospace, monospace" fontSize="12" fill="#d5e5ca">
          <text x="147" y="407" transform="rotate(30 147 407)">50 mm</text>
          <text x="506" y="235" transform="rotate(-90 506 235)">20 mm</text>
        </g>
      </g>

      <g transform="translate(42 387)" strokeWidth="1.2" fontFamily="ui-monospace, monospace" fontSize="9">
        <path d="M 0 24 L 21 36 M 0 24 L 0 0 M 0 24 L -18 34" stroke="#8fa487" />
        <text x="24" y="39" fill="#b7c9ae">X</text>
        <text x="-3" y="-7" fill="#b7c9ae">Y</text>
        <text x="-28" y="39" fill="#b7c9ae">Z</text>
      </g>
      <g transform="translate(410 50)" fill="none" stroke="#8eab78" strokeWidth="0.8" opacity="0.6">
        <path d="M 0 0 H 35 M 17.5 -17.5 V 17.5" />
        <circle cx="17.5" cy="0" r="9" />
      </g>
    </svg>
  )
}

export default ModelPreview
