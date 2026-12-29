import React, { useRef } from 'react';
import type { CompanionActivity, CompanionReaction } from '../../lib/companion/state';

export type MascotReaction = CompanionReaction | null;

interface MascotProps {
  activity: CompanionActivity;
  compact?: boolean;
  reaction?: MascotReaction;
}

type Expression = 'content' | 'focused' | 'happy' | 'sleepy' | 'surprised';

const EXPRESSION: Record<CompanionActivity, Expression> = {
  idle: 'content',
  preparing: 'surprised',
  studying: 'focused',
  working: 'focused',
  reading: 'content',
  creating: 'focused',
  exercising: 'happy',
  resting: 'sleepy',
  paused: 'content',
  completed: 'happy'
};

function Star({ x, y, scale = 1, delay = 0 }: { x: number; y: number; scale?: number; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path
        className="mascot-sparkle"
        style={{ animationDelay: `${delay}ms` }}
        d="M0 -6 C1 -1 1 -1 6 0 C1 1 1 1 0 6 C-1 1 -1 1 -6 0 C-1 -1 -1 -1 0 -6 Z"
      />
    </g>
  );
}

function Z({ x, y, delay = 0 }: { x: number; y: number; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path className="mascot-zzz" style={{ animationDelay: `${delay}ms` }} d="M0 0 H7 L0 7 H7" />
    </g>
  );
}

/**
 * NUQTA's companion: a small ink-drop creature with leaf ears and the
 * brand's dot on its chest. The same body, ears and face render in every
 * state; only the pose, expression, props and held objects change, so the
 * character stays recognisable while the activity reads clearly.
 *
 * All motion is CSS (src/companion.css). This component owns geometry and
 * state, never a timer, so it is cheap to mount and test.
 */
export const Mascot: React.FC<MascotProps> = ({ activity, compact = false, reaction = null }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const reactionExpression =
    reaction === 'cheer' ? 'happy' : reaction === 'yawn' ? 'sleepy' : reaction === 'look' ? 'surprised' : null;
  const expression = reactionExpression ?? EXPRESSION[activity];
  const focused = expression === 'focused' || expression === 'surprised';
  const eyes = expression === 'sleepy' ? 'closed' : expression === 'happy' ? 'happy' : 'open';
  const mouth =
    reaction === 'cheer'
      ? 'cheer'
      : reaction === 'yawn'
        ? 'sleepy'
        : activity === 'completed'
          ? 'cheer'
          : activity === 'exercising'
            ? 'happy'
            : activity === 'preparing'
              ? 'surprised'
              : expression === 'sleepy'
                ? 'sleepy'
                : expression === 'focused'
                  ? 'focused'
                  : 'content';

  const held =
    activity === 'studying' || activity === 'creating'
      ? 'pencil'
      : activity === 'exercising'
        ? 'dumbbell'
        : activity === 'paused'
          ? 'mug'
          : null;

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const node = svgRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
    node.style.setProperty('--gaze-x', `${(x * 2.6).toFixed(2)}px`);
    node.style.setProperty('--gaze-y', `${(y * 2.1).toFixed(2)}px`);
  };

  const resetGaze = () => {
    const node = svgRef.current;
    if (!node) return;
    node.style.setProperty('--gaze-x', '0px');
    node.style.setProperty('--gaze-y', '0px');
  };

  return (
    <svg
      ref={svgRef}
      className={`mascot ${compact ? 'mascot--compact' : ''}`}
      data-activity={activity}
      data-reaction={reaction ?? undefined}
      viewBox={compact ? '16 2 100 122' : '0 0 132 140'}
      role="presentation"
      aria-hidden="true"
      focusable="false"
      onPointerMove={onPointerMove}
      onPointerLeave={resetGaze}
    >
      {!compact && <ellipse className="mascot-shadow" cx="66" cy="131" rx="37" ry="5.5" />}

      {!compact && (
        <g className="mascot-scene" data-scene={activity} aria-hidden="true">
          {activity === 'resting' && (
            <g className="mascot-scene-prop mascot-night-sky">
              <path
                className="mascot-moon"
                fillRule="evenodd"
                d="M16 8 A8 8 0 1 0 16 24 A8 8 0 1 0 16 8 Z M20 9 A6 6 0 1 0 20 21 A6 6 0 1 0 20 9 Z"
              />
              <circle className="mascot-moon-crater" cx="13" cy="13" r="1.1" />
              <circle className="mascot-moon-crater" cx="14" cy="18" r="0.8" />
              <path className="mascot-scene-star" d="M112 20 l1.2 3.2 3.2 1.2 -3.2 1.2 -1.2 3.2 -1.2 -3.2 -3.2 -1.2 3.2 -1.2 Z" />
              <path className="mascot-scene-star mascot-scene-star--small" d="M102 34 l0.8 2 2 0.8 -2 0.8 -0.8 2 -0.8 -2 -2 -0.8 2 -0.8 Z" />
            </g>
          )}
          {activity === 'studying' && (
            <g className="mascot-scene-prop mascot-book-stack">
              <rect className="mascot-book-spine mascot-book-spine--one" x="110" y="27" width="15" height="4" rx="1.5" />
              <rect className="mascot-book-spine mascot-book-spine--two" x="112" y="32" width="13" height="4" rx="1.5" />
              <rect className="mascot-book-spine mascot-book-spine--three" x="109" y="37" width="16" height="4" rx="1.5" />
              <path className="mascot-note-line" d="M113 28.5 H121 M114 33.5 H122 M112 38.5 H122" />
            </g>
          )}
          {activity === 'working' && (
            <g className="mascot-scene-prop mascot-plant" transform="translate(10 104)">
              <path className="mascot-plant-pot" d="M-5 7 H7 L5 16 H-3 Z" />
              <path className="mascot-plant-leaf" d="M1 7 C-7 3 -9 -3 -3 -7 C0 -2 1 3 1 7 Z" />
              <path className="mascot-plant-leaf mascot-plant-leaf--right" d="M1 7 C8 3 10 -2 5 -6 C2 -1 1 3 1 7 Z" />
            </g>
          )}
          {activity === 'reading' && (
            <>
              <g className="mascot-scene-prop mascot-tea" transform="translate(118 103)">
                <rect className="mascot-tea-cup" x="-5" y="-2" width="10" height="8" rx="2" />
                <path className="mascot-tea-handle" d="M5 1 Q9 1 9 4 Q9 6 5 5" />
                <path className="mascot-steam" d="M-2 -6 q2 -3 0 -6" />
                <path className="mascot-steam" d="M2 -6 q2 -3 0 -6" style={{ animationDelay: '700ms' }} />
              </g>
              <g className="mascot-scene-prop mascot-book-stack" transform="translate(0 4)">
                <rect className="mascot-book-spine mascot-book-spine--two" x="5" y="112" width="16" height="4" rx="1.5" />
                <rect className="mascot-book-spine mascot-book-spine--three" x="7" y="117" width="14" height="4" rx="1.5" />
              </g>
            </>
          )}
          {activity === 'creating' && (
            <g className="mascot-scene-prop mascot-palette" transform="translate(12 106)">
              <path className="mascot-palette-body" d="M-6 -5 C-12 -1 -10 7 -1 6 C3 6 1 2 5 2 C10 2 10 -5 4 -7 C0 -8 -3 -7 -6 -5 Z" />
              <circle className="mascot-paint-dot mascot-paint-dot-1" cx="-3" cy="-2" r="1.5" />
              <circle className="mascot-paint-dot mascot-paint-dot-2" cx="1" cy="1" r="1.5" />
              <circle className="mascot-paint-dot mascot-paint-dot-3" cx="5" cy="-3" r="1.5" />
            </g>
          )}
          {activity === 'exercising' && (
            <g className="mascot-scene-prop mascot-bottle" transform="translate(119 102)">
              <rect className="mascot-bottle-body" x="-3" y="-9" width="6" height="15" rx="2" />
              <rect className="mascot-bottle-cap" x="-2" y="-12" width="4" height="3" rx="1" />
              <path className="mascot-bottle-mark" d="M-1 -3 H1 M-1 1 H1" />
            </g>
          )}
          {activity === 'paused' && (
            <g className="mascot-scene-prop mascot-clock" transform="translate(18 26)">
              <circle className="mascot-clock-face" r="8" />
              <path className="mascot-clock-hand" d="M0 0 V-5 M0 0 H4" />
            </g>
          )}
        </g>
      )}
      <g className="mascot-bob">
        {activity === 'resting' && !compact && (
          <g className="mascot-prop mascot-cushion" data-on="true">
            <ellipse className="mascot-cushion-body" cx="66" cy="116" rx="47" ry="14" />
            <ellipse className="mascot-cushion-top" cx="66" cy="112" rx="38" ry="10" />
            <path className="mascot-cushion-tuft" d="M30 114 l-6 -4 M102 114 l6 -4" />
          </g>
        )}

        <g className="mascot-pose" key={activity}>
          <g className="mascot-breathe">
            <path className="mascot-ear" d="M47 34 C34 26 30 9 42 5 C54 1 59 19 55 32 Z" />
            <path className="mascot-ear-vein" d="M46 30 C43 20 44 12 47 8" />
            <path className="mascot-ear mascot-ear-right" d="M85 34 C98 26 102 9 90 5 C78 1 73 19 77 32 Z" />
            <path className="mascot-ear-vein" d="M86 30 C89 20 88 12 85 8" />

            <path
              className="mascot-tail"
              d="M105 104 C112 101 114 95 111 90 C107 94 104 99 103 103 Z"
            />
            <path
              className="mascot-body"
              d="M66 24 C94 24 112 43 112 72 C112 102 94 120 66 120 C38 120 20 102 20 72 C20 43 38 24 66 24 Z"
            />
            <path
              className="mascot-body-shade"
              d="M20 72 C20 102 38 120 66 120 C94 120 112 102 112 72 C104 98 88 110 66 110 C44 110 28 98 20 72 Z"
            />
            <ellipse className="mascot-body-highlight" cx="49" cy="46" rx="18" ry="12" />
            <ellipse className="mascot-belly" cx="66" cy="90" rx="30" ry="24" />

            <ellipse className="mascot-foot" cx="50" cy="120" rx="11" ry="5.5" />
            <ellipse className="mascot-foot" cx="82" cy="120" rx="11" ry="5.5" />

            <g className="mascot-dot" data-mouth={mouth}>
              <circle className="mascot-dot-ring" cx="66" cy="101" r="7.4" />
              <circle className="mascot-dot-core" cx="66" cy="101" r="4" />
              <circle className="mascot-dot-glint" cx="64.8" cy="99.7" r="1.1" />
            </g>

            <g className="mascot-face">
              {eyes === 'open' && (
                <g className="mascot-eyes">
                  <g className="mascot-eye">
                    <ellipse className="mascot-eye-white" cx="52" cy="68" rx="8.2" ry="9.6" />
                    <g className="mascot-pupils">
                      <g className="mascot-gaze">
                        <circle className="mascot-pupil" cx="52" cy="70" r="4.1" />
                        <circle className="mascot-glint" cx="49.6" cy="66.4" r="1.7" />
                      </g>
                    </g>
                  </g>
                  <g className="mascot-eye">
                    <ellipse className="mascot-eye-white" cx="80" cy="68" rx="8.2" ry="9.6" />
                    <g className="mascot-pupils">
                      <g className="mascot-gaze">
                        <circle className="mascot-pupil" cx="80" cy="70" r="4.1" />
                        <circle className="mascot-glint" cx="77.6" cy="66.4" r="1.7" />
                      </g>
                    </g>
                  </g>
                </g>
              )}
              {eyes === 'happy' && (
                <g className="mascot-eyes mascot-eyes-happy">
                  <path d="M43 68 Q52 60 61 68" />
                  <path d="M71 68 Q80 60 89 68" />
                </g>
              )}
              {eyes === 'closed' && (
                <g className="mascot-eyes mascot-eyes-closed">
                  <path d="M43 67 Q52 73 61 67" />
                  <path d="M71 67 Q80 73 89 67" />
                </g>
              )}

              {focused && (
                <g className="mascot-brows">
                  {expression === 'surprised' ? (
                    <>
                      <path d="M43 51 Q51 46 59 50" />
                      <path d="M89 51 Q81 46 73 50" />
                    </>
                  ) : (
                    <>
                      <path d="M44 54 Q51 51 58 53" />
                      <path d="M88 54 Q81 51 74 53" />
                    </>
                  )}
                </g>
              )}

              <ellipse className="mascot-cheek" cx="38" cy="80" rx="7" ry="3.6" />
              <ellipse className="mascot-cheek" cx="94" cy="80" rx="7" ry="3.6" />

              {mouth === 'content' && <path className="mascot-mouth" d="M58 88 Q66 93 74 88" />}
              {mouth === 'focused' && <path className="mascot-mouth" d="M61 89 Q66 87 71 89" />}
              {mouth === 'happy' && <path className="mascot-mouth" d="M58 87 Q66 96 74 87" />}
              {mouth === 'sleepy' && <path className="mascot-mouth" d="M62 89 Q66 91 70 89" />}
              {mouth === 'cheer' && <path className="mascot-mouth mascot-mouth-open" d="M57 86 Q66 101 75 86 Q66 92 57 86 Z" />}
              {mouth === 'surprised' && <ellipse className="mascot-mouth mascot-mouth-open" cx="66" cy="90" rx="3" ry="3.6" />}
            </g>
          </g>

          {!compact && (
            <g className="mascot-props mascot-props-back" key={`props-back-${activity}`}>
              {activity === 'studying' && (
                <>
                  <g className="mascot-prop" data-on="true">
                    <rect className="mascot-desk" x="6" y="104" width="120" height="7" rx="3.5" />
                    <rect className="mascot-desk-edge" x="14" y="111" width="104" height="3" rx="1.5" />
                    <rect className="mascot-desk-leg" x="22" y="114" width="3" height="10" rx="1.5" />
                    <rect className="mascot-desk-leg" x="107" y="114" width="3" height="10" rx="1.5" />
                  </g>
                  <g className="mascot-prop" data-on="true">
                    <circle className="mascot-lamp-glow" cx="17" cy="77" r="13" />
                    <path className="mascot-lamp-arm" d="M15 101 C15 89 16 81 20 75" />
                    <rect className="mascot-lamp-base" x="6" y="100" width="20" height="4" rx="2" />
                    <path className="mascot-lamp-shade" d="M6 75 L26 75 L21 64 L11 64 Z" />
                  </g>
                  <g className="mascot-prop" data-on="true" transform="translate(66 98) scale(1.16) translate(-66 -98) rotate(-4 66 98)">
                    <rect className="mascot-paper" x="47" y="92" width="38" height="12" rx="2" />
                    <path className="mascot-paper-line" d="M51 96 H62 M70 96 H81 M51 100 H60 M70 100 H81" />
                    <path className="mascot-paper-spine" d="M66 92 V104" />
                  </g>
                </>
              )}

              {activity === 'working' && (
                <g className="mascot-prop" data-on="true" transform="translate(66 100) scale(1.18) translate(-66 -100)">
                  <ellipse className="mascot-laptop-glow" cx="66" cy="98" rx="25" ry="12" />
                  <rect className="mascot-laptop-rim" x="45" y="87" width="42" height="3" rx="1.5" />
                  <rect className="mascot-laptop-screen-frame" x="47" y="89" width="38" height="15" rx="2.5" />
                  <rect className="mascot-laptop-screen" x="50" y="91.5" width="32" height="10" rx="1.5" />
                  <path className="mascot-laptop-glint" d="M52 92.5 Q56 91.5 60 92.5" />
                  <path className="mascot-laptop-code" d="M54 94.5 H64 M54 97 H70 M54 99.5 H61" />
                  <rect className="mascot-laptop-base" x="41" y="103" width="50" height="6" rx="2" />
                  <rect className="mascot-laptop-deck" x="45" y="108" width="42" height="2" rx="1" />
                  <rect className="mascot-laptop-notch" x="61" y="104" width="10" height="1.6" rx="0.8" />
                  <path className="mascot-laptop-keys" d="M48 107 H84 M52 109 H80" />
                </g>
              )}

              {activity === 'reading' && (
                <g className="mascot-prop" data-on="true" transform="translate(66 103) scale(1.22) translate(-66 -103)">
                  <path className="mascot-book-cover" d="M41 95 Q54 90 66 95 L66 114 Q54 109 41 112 Z" />
                  <path className="mascot-book-cover" d="M91 95 Q78 90 66 95 L66 114 Q78 109 91 112 Z" />
                  <path className="mascot-book-page" d="M44 96 Q55 92 66 96 L66 112 Q55 108 44 111 Z" />
                  <path className="mascot-book-page mascot-book-page-right" d="M66 96 Q77 92 88 96 L88 111 Q77 108 66 112 Z" />
                  <path className="mascot-book-line" d="M48 99 Q56 97 62 99 M48 103 Q56 101 62 103 M70 99 Q76 97 84 99 M70 103 Q76 101 84 103" />
                  <path className="mascot-book-spine" d="M66 96 V112" />
                  <path className="mascot-page-turn" d="M66 96 Q77 92 88 96 L88 111 Q77 108 66 112 Z" />
                </g>
              )}

              {activity === 'creating' && (
                <g className="mascot-prop" data-on="true" transform="translate(66 100) scale(1.18) translate(-66 -100) rotate(-6 66 100)">
                  <rect className="mascot-paper" x="43" y="94" width="46" height="13" rx="2" />
                  <path className="mascot-paper-line" d="M48 99 H58 M48 103 H62" />
                  <circle className="mascot-paint-dot mascot-paint-dot-1" cx="70" cy="99" r="2.2" />
                  <circle className="mascot-paint-dot mascot-paint-dot-2" cx="76" cy="101" r="2.2" />
                  <circle className="mascot-paint-dot mascot-paint-dot-3" cx="72" cy="104" r="2.2" />
                </g>
              )}

              {activity === 'exercising' && (
                <g className="mascot-prop" data-on="true">
                  <path className="mascot-headband" d="M41 40 Q66 31 91 40" />
                  <circle className="mascot-headband-knot" cx="91" cy="40" r="3" />
                  <g transform="translate(105 58)">
                    <path className="mascot-sweat" d="M0 -6 C4 0 5 3 5 5 A5 5 0 0 1 -5 5 C-5 3 -4 0 0 -6 Z" />
                  </g>
                </g>
              )}
            </g>
          )}

          <g className="mascot-arm-layer">
            <g className="mascot-arm-pos mascot-arm-left">
              <g className="mascot-arm-move">
                <path className="mascot-arm-outline" d="M30 78 C21 84 18 94 22 102" />
                <path className="mascot-arm" d="M30 78 C21 84 18 94 22 102" />
                <circle className="mascot-hand" cx="22" cy="102" r="6.6" />
              </g>
            </g>
            <g className="mascot-arm-pos mascot-arm-right">
              <g className="mascot-arm-move">
                <path className="mascot-arm-outline" d="M102 78 C111 84 114 94 110 102" />
                <path className="mascot-arm" d="M102 78 C111 84 114 94 110 102" />
                <circle className="mascot-hand" cx="110" cy="102" r="6.6" />
                {held && !compact && (
                  <g className={`mascot-held mascot-held--${held}`} transform="translate(110 102)">
                    {held === 'pencil' && (
                      <g transform="rotate(-125)">
                        <rect className="mascot-pencil-body" x="-2" y="-21" width="4" height="19" rx="1.2" />
                        <path className="mascot-pencil-tip" d="M-2 -21 L0 -26 L2 -21 Z" />
                        <rect className="mascot-pencil-eraser" x="-2" y="-3" width="4" height="3" rx="1.2" />
                      </g>
                    )}
                    {held === 'dumbbell' && (
                      <g transform="rotate(110)">
                        <rect className="mascot-dumbbell-bar" x="-16" y="-2" width="32" height="4" rx="2" />
                        <rect className="mascot-dumbbell-weight" x="-19" y="-9" width="5" height="18" rx="2" />
                        <rect className="mascot-dumbbell-weight" x="14" y="-9" width="5" height="18" rx="2" />
                      </g>
                    )}
                    {held === 'mug' && (
                      <g transform="rotate(-40) translate(-1 -7)">
                        <rect className="mascot-mug" x="-7" y="-8" width="14" height="13" rx="4" />
                        <path className="mascot-mug-handle" d="M7 -4 Q13 -4 13 0 Q13 4 7 4" />
                        <path className="mascot-steam" d="M-3 -12 q2 -3 0 -6" />
                        <path className="mascot-steam" d="M2 -12 q2 -3 0 -6" style={{ animationDelay: '700ms' }} />
                      </g>
                    )}
                  </g>
                )}
              </g>
            </g>
          </g>

          <g className="mascot-typing-layer" key={`typing-${activity}`}>
            <g className="mascot-typing-arm mascot-typing-left">
              <path className="mascot-arm-outline" d="M30 80 C38 90 46 99 55 103" />
              <path className="mascot-arm" d="M30 80 C38 90 46 99 55 103" />
              <circle className="mascot-hand" cx="55" cy="103" r="6.2" />
            </g>
            <g className="mascot-typing-arm mascot-typing-right">
              <path className="mascot-arm-outline" d="M102 80 C94 90 86 99 77 103" />
              <path className="mascot-arm" d="M102 80 C94 90 86 99 77 103" />
              <circle className="mascot-hand" cx="77" cy="103" r="6.2" />
            </g>
          </g>

          {!compact && (
            <g className="mascot-props mascot-props-front" key={`props-front-${activity}`}>
              {activity === 'resting' && (
                <g className="mascot-prop" data-on="true">
                  <path className="mascot-blanket" d="M24 102 C39 97 51 101 66 99 C81 97 93 101 108 102 L105 121 C82 127 50 127 27 121 Z" />
                  <path className="mascot-blanket-cuff" d="M27 103 C40 98 52 102 66 100 C80 98 92 102 105 103 L104 108 C90 104 80 108 66 106 C52 104 40 108 28 108 Z" />
                  <path className="mascot-blanket-fold" d="M44 108 Q46 114 44 121 M66 106 Q67 115 65 124 M90 108 Q90 114 91 121" />
                </g>
              )}

              {activity === 'paused' && (
                <g className="mascot-prop mascot-pause-badge" data-on="true">
                  <circle className="mascot-badge-disc" cx="104" cy="46" r="12" />
                  <rect className="mascot-badge-bar" x="100" y="41" width="2.6" height="10" rx="1.3" />
                  <rect className="mascot-badge-bar" x="105.4" y="41" width="2.6" height="10" rx="1.3" />
                </g>
              )}
            </g>
          )}
        </g>

        {!compact && (
          <g className="mascot-effects" key={`effects-${activity}`}>
            {(activity === 'completed' || activity === 'preparing') && (
              <>
                <Star x={24} y={52} scale={0.9} delay={0} />
                <Star x={108} y={46} scale={1.1} delay={180} />
                <Star x={104} y={94} scale={0.8} delay={360} />
                <Star x={27} y={98} scale={0.7} delay={540} />
              </>
            )}
            {activity === 'completed' && (
              <g className="mascot-confetti">
                <rect className="mascot-confetti-bit mascot-confetti-bit--one" x="34" y="40" width="2.4" height="4.4" rx="1" />
                <rect className="mascot-confetti-bit mascot-confetti-bit--two" x="96" y="36" width="2.4" height="4.4" rx="1" />
                <rect className="mascot-confetti-bit mascot-confetti-bit--three" x="112" y="66" width="2.4" height="4.4" rx="1" />
                <rect className="mascot-confetti-bit mascot-confetti-bit--four" x="20" y="74" width="2.4" height="4.4" rx="1" />
                <circle className="mascot-confetti-bit mascot-confetti-bit--five" cx="44" cy="28" r="1.5" />
                <circle className="mascot-confetti-bit mascot-confetti-bit--six" cx="88" cy="86" r="1.5" />
              </g>
            )}
            {activity === 'resting' && (
              <>
                <Z x={100} y={52} delay={0} />
                <Z x={110} y={40} delay={900} />
                <Z x={118} y={28} delay={1800} />
              </>
            )}
          </g>
        )}
      </g>
    </svg>
  );
};
