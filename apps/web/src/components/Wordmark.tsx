/** Hand-drawn wordmark. Keep the title independent of the fonts installed on the phone. */
export function Wordmark() {
  return (
    <svg className="wordmark" viewBox="0 0 428 145" aria-hidden="true" fill="currentColor">
      <g transform="translate(3 3) skewX(-4)">
        {/* 广 */}
        <path d="M45 3Q58 2 65 9Q69 14 63 22L57 22Q57 16 45 3Z
          M21 30Q51 27 79 21Q90 18 96 27L93 30Q66 29 28 39L23 36Z
          M20 25Q30 24 36 31L30 53Q23 81 3 94Q15 75 18 58Q23 36 20 25Z"/>
        {/* 西 */}
        <g transform="translate(100 0)">
          <path d="M5 17Q37 16 79 8Q89 6 95 14L92 18Q63 17 19 26Q11 26 5 17Z
            M10 37Q22 37 25 45L26 88L22 96Q14 93 14 80Q15 55 10 37Z
            M17 40Q54 35 78 30L83 28Q94 32 96 38L92 45L89 84Q87 95 80 96L73 84L78 81L81 39Q53 41 23 48Z
            M31 21L43 18Q46 24 43 42Q42 61 25 72Q35 53 33 34Z
            M54 18L66 16Q62 35 62 52Q62 57 71 53L76 59Q75 64 60 64Q53 64 53 56Z
            M22 81L72 76Q81 76 83 83L23 90Z"/>
        </g>
        {/* 烟 */}
        <g transform="translate(201 0)">
          <path d="M18 8Q24 4 31 13L27 41Q22 82 0 94C18 68 21 24 18 8Z
            M7 30Q15 40 11 51Q8 56 3 53Q0 50 3 43Z
            M36 26L43 33L25 47L24 43Z
            M22 59Q38 65 37 75Q34 82 29 76L21 64Z
            M39 19Q46 19 50 24L50 87L46 95Q39 91 40 81Z
            M44 22L87 13Q99 18 99 22L96 27L95 84Q94 93 87 96L80 83L84 79L85 24L48 30Z
            M51 44L76 38L83 43L79 46L54 51Z
            M62 28Q68 27 73 33Q70 36 70 44Q68 62 51 73Q61 56 62 42Z
            M67 52Q84 57 81 69Q77 73 73 66L64 57Z
            M47 80L79 75L87 82L46 89Z"/>
        </g>
        {/* 三 */}
        <g transform="translate(305 0)">
          <path d="M12 22Q38 22 70 14Q78 12 86 21L83 25Q58 25 27 32Q19 33 12 22Z
            M20 49Q34 49 64 42Q72 39 79 48L76 51L33 58Q26 59 20 49Z
            M2 80Q16 80 40 76L81 70Q93 67 101 80L97 83C69 80 47 84 20 90Q8 91 2 80Z"/>
        </g>
      </g>
      <g transform="translate(409 61)">
        <rect width="18" height="29" rx="4" fill="#bd3e24"/>
        <path fill="#ffdfab" d="M9 6C8 9 2 13 3 17Q4 21 8 18L6 23H12L10 18Q14 21 15 17C16 13 10 9 9 6Z"/>
      </g>
      <g transform="translate(211 124)">
        <path d="M-111 -1h74v2h-74zm148 0h74v2H37zM-123 0l5-3 5 3-5 3zm236 0 5-3 5 3-5 3Z" opacity=".75"/>
        <g transform="rotate(-13 -8 0)" fill="#093635">
          <rect x="-24" y="-17" width="26" height="34" rx="3" fill="#fff6dc" stroke="currentColor" strokeWidth="2"/>
          <path fillRule="evenodd" d="M-20 -3l5-11h3l5 11h-3l-1-3h-5l-1 3zm5-5h3l-1.5-4Z"/>
          <path d="M-14 -1Q-22 6 -18 8Q-16 9 -15 7L-16 11H-12L-13 7Q-10 10 -9 7Q-8 4 -14 -1Z"/>
        </g>
        <g transform="rotate(13 8 0)" fill="#093635">
          <rect x="-2" y="-17" width="26" height="34" rx="3" fill="#fff6dc" stroke="currentColor" strokeWidth="2"/>
          <path d="M2 -13Q11 -17 11 -11Q11 -9 9 -9Q12 -8 11 -5Q10 -2 2 -3L2 -6Q10 -4 8 -8L4 -8V-10Q12 -11 6 -12L2 -11Z"/>
          <path d="M6 -1Q-2 6 2 8Q4 9 5 7L4 11H8L7 7Q10 10 11 7Q12 4 6 -1Z"/>
        </g>
      </g>
    </svg>
  );
}
